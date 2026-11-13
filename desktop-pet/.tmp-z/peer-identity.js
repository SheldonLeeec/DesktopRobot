/* ============================================================
 * 联机身份（只在主进程）
 * ------------------------------------------------------------
 * - Ed25519 安装密钥：私钥只在主进程，优先 safeStorage 加密落盘
 * - safeStorage 不可用时不写明文，改为「本次运行有效」的临时身份
 *   （代价：重开就变新访客，持久授权自然失效，符合最小惊讶）
 * - 指纹 = base64url(sha256(公钥原始 32 字节))[0..21]，约 128 bit
 * - 邀请码 v2：QC2.<房间钥匙>.<口令>.<协调者指纹>
 *   房间钥匙只用来推导 rendezvous id，口令才参与信令加密，
 *   这样诊断里露出 roomId 也不会泄露口令。
 * ============================================================ */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const B64URL = /^[A-Za-z0-9_-]+$/;

function b64u(buf) {
  return Buffer.from(buf).toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
function unb64u(s) {
  const t = String(s || '');
  if (!B64URL.test(t)) throw new Error('bad-base64url');
  return Buffer.from(t, 'base64url');
}

function sha256(buf) { return crypto.createHash('sha256').update(buf).digest(); }

function fingerprintOf(pubB64u) {
  return b64u(sha256(unb64u(pubB64u))).slice(0, 22);
}

function newRoomKey() { return b64u(crypto.randomBytes(16)); }   // 22 字符
function newSecret() { return b64u(crypto.randomBytes(16)); }
function newEpoch() { return b64u(crypto.randomBytes(8)); }
function newSessionId() { return b64u(crypto.randomBytes(9)); }
function newEventId() { return b64u(crypto.randomBytes(9)); }
function newNonce() { return b64u(crypto.randomBytes(16)); }

/* 房间钥匙 → rendezvous id。用哈希，别把钥匙本身当 topic */
function deriveRoomId(roomKey) {
  return b64u(sha256(Buffer.from('qc-room|' + String(roomKey), 'utf8'))).slice(0, 22);
}

/* 房间世代：同一把钥匙永远算出同一个值，重启不会把成员全踢掉。
   真要轮换就建新房间（换钥匙），不要在协议里偷偷换 epoch。 */
function deriveEpoch(roomKey) {
  return b64u(sha256(Buffer.from('qc-epoch|' + String(roomKey), 'utf8'))).slice(0, 11);
}

/* ---------------- 邀请码 ---------------- */

function makeInvite(parts) {
  const roomKey = String(parts.roomKey || '');
  const secret = String(parts.secret || '');
  const fp = String(parts.coordinatorFp || '');
  if (!B64URL.test(roomKey) || roomKey.length !== 22) throw new Error('bad-room-key');
  if (!B64URL.test(secret) || secret.length !== 22) throw new Error('bad-secret');
  if (!B64URL.test(fp) || fp.length !== 22) throw new Error('bad-fingerprint');
  return ['QC2', roomKey, secret, fp].join('.');
}

/**
 * 解析邀请码。reason 是稳定字符串：
 *   legacy（旧 QC1） / version / format / room / secret / fp
 * 调用方按 reason 决定提示文案，不要在这里写中文。
 */
function parseInvite(text) {
  /* 面板传的是 { invite }，开机自动进房传的是裸字符串；两种都在这里认，
     免得上游哪条链路忘了拆包就变成 "[object Object]"。 */
  const raw = (text && typeof text === 'object')
    ? (text.invite != null ? text.invite : (text.text != null ? text.text : ''))
    : text;
  /* 从微信/QQ 复制过来常带零宽空格、智能引号、前后一句说明。
     先把看不见的字符清掉，再尽量从整段文字里把码摘出来。
     结尾的 (?![\w-]) 是故意的：多复制一个字符时宁可报错，
     也不能悄悄截断成一个「看起来合法」的错误房间。 */
  let t = String(raw == null ? '' : raw)
    .replace(/[\s\u200B-\u200D\uFEFF\u2060]/g, '')
    .replace(/[“”‘’"'`]/g, '');
  if (!t) return { ok: false, reason: 'format' };
  const m = t.match(/QC2\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22}(?![A-Za-z0-9_-])/);
  if (m) t = m[0];
  if (/^QC1[-.]/i.test(t)) return { ok: false, reason: 'legacy' };

  const parts = t.split('.');
  if (parts.length !== 4) return { ok: false, reason: 'format' };
  if (parts[0] !== 'QC2') return { ok: false, reason: 'version' };
  if (!B64URL.test(parts[1]) || parts[1].length !== 22) return { ok: false, reason: 'room' };
  if (!B64URL.test(parts[2]) || parts[2].length !== 22) return { ok: false, reason: 'secret' };
  if (!B64URL.test(parts[3]) || parts[3].length !== 22) return { ok: false, reason: 'fp' };

  return {
    ok: true,
    roomKey: parts[1],
    secret: parts[2],
    coordinatorFp: parts[3],
    roomId: deriveRoomId(parts[1]),
    version: 2
  };
}

/* ---------------- challenge ---------------- */

/**
 * 双方必须算出完全相同的字节串。按指纹字典序排列，
 * 这样谁发起、谁应答都不影响结果。
 */
function canonicalChallenge(o) {
  const aFp = String(o.aFp || '');
  const bFp = String(o.bFp || '');
  const left = aFp <= bFp;
  return [
    'QC2-CHALLENGE',
    String(o.roomEpoch || ''),
    String(o.sessionId || ''),
    left ? aFp : bFp,
    left ? o.aNonce : o.bNonce,
    left ? bFp : aFp,
    left ? o.bNonce : o.aNonce
  ].join('\n');
}

/* ---------------- 身份 ---------------- */

class PeerIdentity {
  /**
   * @param {object} opts
   * @param {string} opts.dir        userData 目录
   * @param {object} [opts.safeStorage]  Electron safeStorage；测试可注入假的
   */
  constructor(opts) {
    const o = opts || {};
    this.dir = o.dir;
    this.safeStorage = o.safeStorage || null;
    this.file = path.join(this.dir, 'peer-identity.json');
    this.jwk = null;
    this.privateKey = null;
    this.publicKey = null;
    this.pub = '';
    this.fp = '';
    this.persistent = false;
    this.createdAt = 0;
  }

  async _canCrypt() {
    const s = this.safeStorage;
    if (!s) return false;
    try {
      // Electron 45 起推荐异步 API；老的同步接口只作为兜底
      if (typeof s.isAsyncEncryptionAvailable === 'function') {
        return !!(await s.isAsyncEncryptionAvailable());
      }
      return !!s.isEncryptionAvailable();
    } catch (e) {
      return false;
    }
  }

  _adopt(jwk) {
    if (!jwk || jwk.kty !== 'OKP' || jwk.crv !== 'Ed25519' || !jwk.x || !jwk.d) {
      throw new Error('bad-jwk');
    }
    const pubJwk = { kty: 'OKP', crv: 'Ed25519', x: jwk.x };
    this.jwk = jwk;
    this.privateKey = crypto.createPrivateKey({ key: jwk, format: 'jwk' });
    this.publicKey = crypto.createPublicKey({ key: pubJwk, format: 'jwk' });
    this.pub = jwk.x;
    this.fp = fingerprintOf(jwk.x);
  }

  /* Electron 45 的 decryptStringAsync 返回的是 { shouldReEncrypt, result }，
     不是字符串；旧版/其他平台可能返回 string 或 Buffer。
     以前直接把返回值丢给 JSON.parse，对象会变成 "[object Object]"，
     于是每次启动都判定「解不开」→ 重建身份 → 好友表 owner 对不上全部作废。
     这里统一收口，三种形状都认；同步接口作为兜底（实测在这版仍可用）。 */
  async _decrypt(buf) {
    const s = this.safeStorage;
    if (!s) return null;
    const asText = (v) => {
      if (typeof v === 'string') return v;
      if (Buffer.isBuffer(v) || v instanceof Uint8Array) return Buffer.from(v).toString('utf8');
      if (v && typeof v.result === 'string') return v.result;
      if (v && (Buffer.isBuffer(v.result) || v.result instanceof Uint8Array)) {
        return Buffer.from(v.result).toString('utf8');
      }
      return null;
    };
    if (typeof s.decryptStringAsync === 'function') {
      try {
        const t = asText(await s.decryptStringAsync(buf));
        if (t) return t;
      } catch (e) {}
    }
    try { return asText(s.decryptString(buf)); } catch (e) { return null; }
  }

  /* 加密侧同理：异步接口可能回 Uint8Array 或 { result }，
     直接 .toString('base64') 会得到逗号串，写进去就再也解不开了。 */
  async _encrypt(text) {
    const s = this.safeStorage;
    if (!s) return null;
    const asBuf = (v) => {
      if (Buffer.isBuffer(v)) return v;
      if (v instanceof Uint8Array) return Buffer.from(v);
      if (v && (Buffer.isBuffer(v.result) || v.result instanceof Uint8Array)) return Buffer.from(v.result);
      return null;
    };
    if (typeof s.encryptStringAsync === 'function') {
      try {
        const b = asBuf(await s.encryptStringAsync(text));
        if (b) return b;
      } catch (e) {}
    }
    try { return asBuf(s.encryptString(text)); } catch (e) { return null; }
  }

  /* 读不到、解不开、格式不对，一律当「没有」，重新生成 */
  async _read() {
    let raw;
    try { raw = fs.readFileSync(this.file, 'utf8'); } catch (e) { return false; }
    try {
      const o = JSON.parse(raw);
      if (!o || o.v !== 1 || !o.enc || typeof o.priv !== 'string') return false;
      if (!(await this._canCrypt())) return false;     // 换机/换账户后解不开，当新安装
      const buf = Buffer.from(o.priv, 'base64');
      const json = await this._decrypt(buf);
      if (!json) return false;
      const jwk = JSON.parse(json);
      this._adopt(jwk);
      this.persistent = true;
      this.createdAt = Number(o.createdAt) || 0;
      return true;
    } catch (e) {
      return false;
    }
  }

  async _create() {
    const pair = crypto.generateKeyPairSync('ed25519');
    const jwk = pair.privateKey.export({ format: 'jwk' });
    this._adopt(jwk);
    this.createdAt = Date.now();
    this.persistent = false;

    if (await this._canCrypt()) {
      try {
        const enc = await this._encrypt(JSON.stringify(jwk));
        if (!enc) throw new Error('encrypt-failed');
        fs.mkdirSync(this.dir, { recursive: true });
        const body = JSON.stringify({
          v: 1, enc: true, priv: enc.toString('base64'), pub: this.pub, createdAt: this.createdAt
        }, null, 2);

        /* 原子写 + 不覆盖已有身份：多开时两个实例同时启动，
           后写的不能把先写的私钥踩掉，否则下次启动就换身份、好友全部失效。
           文件存在但解不开时先留一份 .broken-*，绝不静默销毁。 */
        const tmp = this.file + '.' + process.pid + '.tmp';
        fs.writeFileSync(tmp, body, 'utf8');
        if (fs.existsSync(this.file)) {
          let adopted = false;
          try { adopted = await this._read(); } catch (e) { adopted = false; }
          if (adopted) {
            try { fs.unlinkSync(tmp); } catch (e) {}
            return this;      // 用另一个实例已经写好的身份，而不是覆盖
          }
          try { fs.copyFileSync(this.file, this.file + '.broken-' + Date.now()); } catch (e) {}
        }
        try {
          fs.renameSync(tmp, this.file);
        } catch (e) {
          try { fs.unlinkSync(tmp); } catch (_) {}
          throw e;
        }
        this.persistent = true;
      } catch (e) {
        // 写不进去就只保留内存身份；绝不退回明文
        this.persistent = false;
      }
    }
    return this;
  }

  async loadOrCreate() {
    if (!(await this._read())) await this._create();
    return this;
  }

  info() {
    return {
      fp: this.fp,
      pub: this.pub,
      persistent: this.persistent,
      createdAt: this.createdAt
    };
  }

  sign(canonical) {
    return b64u(crypto.sign(null, Buffer.from(String(canonical), 'utf8'), this.privateKey));
  }

  /* 静态方法：验证任意成员的签名（不需要对方私钥） */
  static verify(pubB64u, canonical, sigB64u) {
    try {
      const key = crypto.createPublicKey({
        key: { kty: 'OKP', crv: 'Ed25519', x: String(pubB64u) },
        format: 'jwk'
      });
      return crypto.verify(
        null,
        Buffer.from(String(canonical), 'utf8'),
        key,
        unb64u(sigB64u)
      );
    } catch (e) {
      return false;
    }
  }
}

module.exports = {
  PeerIdentity,
  fingerprintOf,
  deriveRoomId,
  deriveEpoch,
  makeInvite,
  parseInvite,
  canonicalChallenge,
  newRoomKey,
  newSecret,
  newEpoch,
  newSessionId,
  newEventId,
  newNonce,
  b64u,
  unb64u
};
