/* ============================================================
 * 文本信箱：box 钥匙、加密存储、单实例锁、恢复日志
 * ------------------------------------------------------------
 * 只负责「我这台机器的信箱身份和落盘」，不碰网络、不碰业务状态。
 *
 * 设计要点（docs/peer-online-plan.md §20.11 / §21.4）：
 *   - 整文件 safeStorage 加密，绑定安装指纹 owner；解不开就停，
 *     绝不退化成明文，也不把「解不开」当成「空文件」重建。
 *   - 写入用 tmp + rename，崩溃只会看到旧文件或新文件。
 *   - 同 userData 第二个实例拿不到锁，只能读，不能写。
 *   - crypto 由调用方注入（主进程传 peer-mail.bundle.cjs），
 *     这样这一层能在没有 nostr-tools 的测试环境里跑。
 * ============================================================ */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const FILE = 'peer-mailbox-v1.enc';
const LOCK = 'peer-mailbox.lock';
const VERSION = 1;
const LIMITS = Object.freeze({
  seen: 200,
  outbox: 100,
  inbox: 50,
  rotPerId: 32,
  recoveryLog: 50
});

function fail(reason, detail) {
  const e = new Error(reason);
  e.code = 'QC_MAILBOX';
  e.reason = reason;
  if (detail !== undefined) e.detail = detail;
  return e;
}

function emptyState(ownerFp, box) {
  return {
    v: VERSION,
    owner: ownerFp,
    boxPriv: Buffer.from(box.priv).toString('base64'),
    boxPub: box.pub,
    boxGeneration: 1,
    revision: 1,
    createdAt: Date.now(),
    seen: {},
    seenMail: [],
    cursor: {},
    outbox: [],
    inbox: [],
    rotCache: {},
    recoveryLog: []
  };
}

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/* data 字段必须是规整的 base64。不是的话说明文件被截断/改坏，
   和「合法密文但解不开」是两件事：前者可以备份重建，后者必须停。 */
function looksBase64(s) {
  return typeof s === 'string' && s.length > 0 &&
    s.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(s);
}

const MAGIC = 'QCMB1:';

/* 只做形状校验：密钥长度、版本、owner 由调用方再核。
   任何一项不对都返回 false，由 open() 决定是备份重建还是拒绝。 */
function validState(s) {
  if (!isPlainObject(s)) return false;
  if (s.v !== VERSION) return false;
  if (typeof s.owner !== 'string' || !s.owner) return false;
  if (typeof s.boxPriv !== 'string' || !s.boxPriv) return false;
  try {
    if (Buffer.from(s.boxPriv, 'base64').length !== 32) return false;
  } catch (_) { return false; }
  if (typeof s.boxPub !== 'string' || !/^[0-9a-f]{64}$/.test(s.boxPub)) return false;
  if (!Number.isSafeInteger(s.boxGeneration) || s.boxGeneration < 1) return false;
  if (!Number.isSafeInteger(s.revision) || s.revision < 1) return false;
  if (!isPlainObject(s.seen) || !isPlainObject(s.cursor) || !isPlainObject(s.rotCache)) return false;
  if (!Array.isArray(s.outbox) || !Array.isArray(s.inbox) || !Array.isArray(s.recoveryLog)) return false;
  // seenMail 是后加的：旧文件没有也接受，读的时候当空数组
  if (s.seenMail !== undefined && !Array.isArray(s.seenMail)) return false;
  return true;
}

function trimState(s) {
  const seenKeys = Object.keys(s.seen);
  if (seenKeys.length > LIMITS.seen) {
    seenKeys.sort((a, b) => (Number(s.seen[a] && s.seen[a].lastVerifiedAt) || 0) -
      (Number(s.seen[b] && s.seen[b].lastVerifiedAt) || 0));
    for (const k of seenKeys.slice(0, seenKeys.length - LIMITS.seen)) delete s.seen[k];
  }
  if (!Array.isArray(s.seenMail)) s.seenMail = [];
  if (s.seenMail.length > 2000) s.seenMail = s.seenMail.slice(s.seenMail.length - 2000);
  if (s.outbox.length > LIMITS.outbox) s.outbox = s.outbox.slice(s.outbox.length - LIMITS.outbox);
  if (s.inbox.length > LIMITS.inbox) s.inbox = s.inbox.slice(s.inbox.length - LIMITS.inbox);
  if (s.recoveryLog.length > LIMITS.recoveryLog) {
    s.recoveryLog = s.recoveryLog.slice(s.recoveryLog.length - LIMITS.recoveryLog);
  }
  for (const k of Object.keys(s.rotCache)) {
    const list = s.rotCache[k];
    if (Array.isArray(list) && list.length > LIMITS.rotPerId) {
      s.rotCache[k] = list.slice(list.length - LIMITS.rotPerId);
    }
  }
  return s;
}

/* ---------- 单实例锁 ---------- */

function pidAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // EPERM 说明进程存在但没权限发信号，也算活着
    return !!(e && e.code === 'EPERM');
  }
}

function acquireLock(dir) {
  const file = path.join(dir, LOCK);
  const body = JSON.stringify({ pid: process.pid, at: Date.now() });
  try {
    const fd = fs.openSync(file, 'wx');
    fs.writeSync(fd, body);
    fs.closeSync(fd);
    return { ok: true, file };
  } catch (e) {
    if (!e || e.code !== 'EEXIST') throw fail('lock-failed');
    let old = null;
    try { old = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { old = null; }
    if (old && pidAlive(Number(old.pid)) && Number(old.pid) !== process.pid) {
      return { ok: false, reason: 'locked', pid: Number(old.pid) };
    }
    // 旧锁是死的（崩溃残留）或内容损坏：接管
    try {
      fs.unlinkSync(file);
      const fd = fs.openSync(file, 'wx');
      fs.writeSync(fd, body);
      fs.closeSync(fd);
      return { ok: true, file };
    } catch (_) {
      return { ok: false, reason: 'locked' };
    }
  }
}

function releaseLock(file) {
  if (!file) return;
  try {
    const old = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Number(old.pid) === process.pid) fs.unlinkSync(file);
  } catch (_) { /* 已经没了 */ }
}

/* ---------- Mailbox ---------- */

class Mailbox {
  constructor(opts) {
    this.dir = opts.dir;
    this.safe = opts.safe;
    this.crypto = opts.crypto;
    this.file = path.join(opts.dir, FILE);
    this.lockFile = opts.lockFile || '';
    this.state = opts.state;
    this.ownerFp = opts.ownerFp;
    this.closed = false;
  }

  /* 打开或创建。返回 {ok, box?, reason?}；reason 是给 UI 的稳定标识。 */
  static open({ dir, safe, ownerFp, crypto: cryptoApi }) {
    if (!dir) throw fail('no-dir');
    if (!safe || typeof safe.encryptString !== 'function') throw fail('no-safe');
    if (!cryptoApi || typeof cryptoApi.boxFromSeed !== 'function') throw fail('no-crypto');
    fs.mkdirSync(dir, { recursive: true });

    const lock = acquireLock(dir);
    if (!lock.ok) return { ok: false, reason: lock.reason, pid: lock.pid };

    const file = path.join(dir, FILE);
    let state = null;
    let hadFile = false;

    if (fs.existsSync(file)) {
      hadFile = true;
      let raw = null;
      let rawBroken = false;
      try {
        raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch (_) {
        rawBroken = true;
      }

      if (rawBroken || !raw || typeof raw.data !== 'string' || !looksBase64(raw.data)) {
        // 文件本身坏了（截断、非法 JSON、data 不是 base64）：备份后重建
        const bad = file + '.bad.' + Date.now();
        try { fs.renameSync(file, bad); } catch (_) {}
        state = null;
      } else if (raw.owner !== ownerFp) {
        releaseLock(lock.file);
        return { ok: false, reason: 'owner-mismatch' };
      } else {
        let plain = null;
        try {
          plain = safe.decryptString(Buffer.from(raw.data, 'base64'));
        } catch (_) {
          /* 合法 base64 但解不开 ≠ 空文件。可能是换了 Windows 用户、
             DPAPI 密钥丢了，这时候**必须停**：重建会把唯一一份密文覆盖掉，
             等于销毁用户身份。原文件保留，让用户有机会换回原账户。 */
          releaseLock(lock.file);
          return { ok: false, reason: 'decrypt-failed' };
        }
        try {
          const body = typeof plain === 'string' && plain.slice(0, MAGIC.length) === MAGIC
            ? plain.slice(MAGIC.length)
            : plain;
          const parsed = JSON.parse(body);
          if (!validState(parsed)) throw fail('shape');
          if (parsed.owner !== ownerFp) {
            releaseLock(lock.file);
            return { ok: false, reason: 'owner-mismatch' };
          }
          state = parsed;
        } catch (_) {
          // 能解密但内容不合法（被改过 / 旧格式 / magic 不对）：备份后重建
          const bad = file + '.bad.' + Date.now();
          try { fs.renameSync(file, bad); } catch (_) {}
          state = null;
        }
      }
    }

    if (!state) {
      if (!safe.isEncryptionAvailable || !safe.isEncryptionAvailable()) {
        releaseLock(lock.file);
        return { ok: false, reason: 'nostorage' };
      }
      let box;
      try {
        box = cryptoApi.generateBox();
      } catch (_) {
        releaseLock(lock.file);
        return { ok: false, reason: 'no-crypto' };
      }
      state = emptyState(ownerFp, box);
      // 首次生成必须立刻落盘：失败就不要把「有信箱」表现给用户
      try {
        const body = JSON.stringify({
          owner: ownerFp,
          data: safe.encryptString(MAGIC + JSON.stringify(state)).toString('base64')
        });
        const tmp = file + '.tmp';
        fs.writeFileSync(tmp, body);
        fs.renameSync(tmp, file);
      } catch (e) {
        releaseLock(lock.file);
        return { ok: false, reason: 'write-failed' };
      }
    }

    let box;
    try {
      box = cryptoApi.boxFromSeed(Buffer.from(state.boxPriv, 'base64'));
    } catch (_) {
      releaseLock(lock.file);
      return { ok: false, reason: 'bad-key' };
    }
    if (box.pub !== state.boxPub) {
      // 私钥与公钥对不上：文件被动过，拒绝而不是覆盖
      releaseLock(lock.file);
      return { ok: false, reason: 'key-mismatch' };
    }

    const mb = new Mailbox({ dir, safe, crypto: cryptoApi, state, ownerFp, lockFile: lock.file });
    mb.hadFile = hadFile;
    return { ok: true, box, mailbox: mb };
  }

  get identity() {
    return {
      boxPub: this.state.boxPub,
      boxGeneration: this.state.boxGeneration,
      revision: this.state.revision
    };
  }

  get(key) {
    return this.state[key];
  }

  /* 原子 +1：Node 单线程，同步函数不会被打断；
     写盘用 tmp+rename，崩溃只会看到旧值或新值。 */
  nextRevision() {
    this._assertOpen();
    const next = this.state.revision + 1;
    if (!Number.isSafeInteger(next)) throw fail('revision-overflow');
    this.state.revision = next;
    try {
      this.save();
    } catch (e) {
      this.state.revision = next - 1;
      throw fail('write-failed');
    }
    return next;
  }

  /* 通用变更：mutate 里改 state，成功后落盘；失败回滚到调用前的快照。
     快照只在内存里做 JSON 克隆，信箱状态不到几百 KB，成本可接受。 */
  update(mutate) {
    this._assertOpen();
    const before = JSON.stringify(this.state);
    try {
      mutate(this.state);
      trimState(this.state);
      this.save();
    } catch (e) {
      this.state = JSON.parse(before);
      if (e && e.code === 'QC_MAILBOX') throw e;
      /* 保留根因：磁盘满、只读目录、safeStorage 失效要能区分，
         否则日志里只剩一句 write-failed，排查时看不出是哪种。 */
      throw fail('write-failed', e && e.message ? e.message : String(e));
    }
    return { ok: true, revision: this.state.revision };
  }

  save() {
    this._assertOpen();
    if (!this.safe.isEncryptionAvailable || !this.safe.isEncryptionAvailable()) {
      throw fail('nostorage');
    }
    const body = JSON.stringify({
      owner: this.ownerFp,
      data: this.safe.encryptString(MAGIC + JSON.stringify(this.state)).toString('base64')
    });
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, body);
    fs.renameSync(tmp, this.file);
  }

  /* 恢复日志：S6 的跨文件事务用它。
     这里只做「开始/完成/列出未完成」，不替业务决定重放逻辑。 */
  beginOp(op) {
    if (!op || typeof op.id !== 'string' || !op.id) throw fail('op-id');
    this.state.recoveryLog.push({
      id: op.id,
      kind: String(op.kind || ''),
      at: Date.now(),
      done: false
    });
    this.state.recoveryLog = this.state.recoveryLog.slice(-LIMITS.recoveryLog);
    this.save();
    return op.id;
  }

  endOp(id) {
    const i = this.state.recoveryLog.findIndex((x) => x.id === id);
    if (i < 0) return false;
    const removed = this.state.recoveryLog.splice(i, 1)[0];
    try {
      this.save();
    } catch (_) {
      this.state.recoveryLog.splice(i, 0, removed);
      return false;
    }
    return true;
  }

  pendingOps() {
    return this.state.recoveryLog.filter((x) => !x.done);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    releaseLock(this.lockFile);
    this.lockFile = '';
  }

  _assertOpen() {
    if (this.closed) throw fail('closed');
  }
}

module.exports = { Mailbox, emptyState, validState, trimState, LIMITS, FILE, LOCK };
