const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Mailbox, FILE, LOCK } = require('../peer-mailbox');

const OWNER = 'A'.repeat(22);
const OTHER = 'B'.repeat(22);

/* 只用于测试的假 crypto：pub = sha256(priv)，只要 64 hex 就能过校验。
   真实现由 peer-mail.bundle.cjs 注入（secp256k1 x-only）。 */
const fakeCrypto = {
  generateBox() {
    const priv = crypto.randomBytes(32);
    return { priv, pub: crypto.createHash('sha256').update(priv).digest('hex') };
  },
  boxFromSeed(seed) {
    return { priv: Buffer.from(seed), pub: crypto.createHash('sha256').update(seed).digest('hex') };
  }
};

function fakeSafe(opts) {
  const o = opts || {};
  let available = o.available !== false;
  let failDecrypt = false;
  return {
    isEncryptionAvailable: () => available,
    setAvailable: (v) => { available = v; },
    setFailDecrypt: (v) => { failDecrypt = v; },
    encryptString(s) {
      if (!available) throw new Error('no storage');
      return Buffer.from('ENC1:' + Buffer.from(s, 'utf8').toString('base64'), 'utf8');
    },
    decryptString(b) {
      if (!available) throw new Error('no storage');
      if (failDecrypt) throw new Error('dpapi key lost');
      const s = b.toString('utf8');
      if (s.slice(0, 5) !== 'ENC1:') throw new Error('bad ciphertext');
      return Buffer.from(s.slice(5), 'base64').toString('utf8');
    }
  };
}

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'qc-mailbox-'));
}

function open(dir, safe, owner) {
  return Mailbox.open({
    dir,
    safe: safe || fakeSafe(),
    ownerFp: owner || OWNER,
    crypto: fakeCrypto
  });
}

test('首次打开：生成 box、落盘、可读', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const r = open(dir);
  assert.equal(r.ok, true);
  assert.match(r.box.pub, /^[0-9a-f]{64}$/);
  assert.equal(r.mailbox.identity.boxGeneration, 1);
  assert.equal(r.mailbox.identity.revision, 1);
  assert.ok(fs.existsSync(path.join(dir, FILE)));
  r.mailbox.close();
  assert.equal(fs.existsSync(path.join(dir, LOCK)), false, 'close 要释放锁');
});

test('重启后是同一把钥匙、同一份状态', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const a = open(dir);
  const pub = a.box.pub;
  a.mailbox.nextRevision();
  a.mailbox.close();

  const b = open(dir);
  assert.equal(b.ok, true);
  assert.equal(b.box.pub, pub);
  assert.equal(b.mailbox.identity.revision, 2);
  b.mailbox.close();
});

test('safeStorage 不可用：拒绝且不创建文件（不退化成明文）', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const r = open(dir, fakeSafe({ available: false }));
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'nostorage');
  assert.equal(fs.existsSync(path.join(dir, FILE)), false);
  assert.equal(fs.existsSync(path.join(dir, LOCK)), false);
});

test('双开：另一个存活进程持锁时拒绝', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  // 用父进程 pid 冒充「另一个还活着的实例」
  fs.writeFileSync(path.join(dir, LOCK), JSON.stringify({ pid: process.ppid, at: Date.now() }));
  const r = open(dir);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'locked');
  assert.equal(fs.existsSync(path.join(dir, FILE)), false, '被锁时不能建文件');
});

test('死锁残留：接管并正常打开', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  fs.writeFileSync(path.join(dir, LOCK), JSON.stringify({ pid: 999999, at: 1 }));
  const r = open(dir);
  assert.equal(r.ok, true);
  r.mailbox.close();
});

test('文件损坏：备份 .bad 并重建，不抛错', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const a = open(dir);
  a.mailbox.close();

  const file = path.join(dir, FILE);
  fs.writeFileSync(file, '{"owner":"' + OWNER + '","data":"not-base64!!"}');

  const b = open(dir);
  assert.equal(b.ok, true);
  const bads = fs.readdirSync(dir).filter((n) => n.indexOf(FILE + '.bad.') === 0);
  assert.equal(bads.length, 1, '必须留一份 .bad');
  b.mailbox.close();
});

test('解密失败：拒绝，不备份不重建（不能把「解不开」当「空文件」）', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const a = open(dir);
  const pub = a.box.pub;
  a.mailbox.close();
  const file = path.join(dir, FILE);
  const before = fs.readFileSync(file, 'utf8');

  const safe = fakeSafe();
  safe.setFailDecrypt(true);
  const b = open(dir, safe);

  assert.equal(b.ok, false);
  assert.equal(b.reason, 'decrypt-failed');
  assert.equal(fs.readFileSync(file, 'utf8'), before, '原密文必须原样保留');
  const bads = fs.readdirSync(dir).filter((n) => n.indexOf(FILE + '.bad.') === 0);
  assert.equal(bads.length, 0, '解密失败不能产生 .bad（那等于销毁用户身份）');

  // 换回能解密的 safe，原身份还能用
  const c = open(dir, fakeSafe());
  assert.equal(c.ok, true);
  assert.equal(c.box.pub, pub);
  c.mailbox.close();
});

test('owner 不匹配：拒绝，不覆盖别人的信箱', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const a = open(dir, fakeSafe(), OWNER);
  const pub = a.box.pub;
  a.mailbox.close();

  const b = open(dir, fakeSafe(), OTHER);
  assert.equal(b.ok, false);
  assert.equal(b.reason, 'owner-mismatch');

  // 原文件还能被原 owner 打开
  const c = open(dir, fakeSafe(), OWNER);
  assert.equal(c.ok, true);
  assert.equal(c.box.pub, pub);
  c.mailbox.close();
});

test('revision 连续 +1，失败时回滚', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const r = open(dir);
  const mb = r.mailbox;
  assert.equal(mb.identity.revision, 1);
  for (let i = 2; i <= 50; i++) assert.equal(mb.nextRevision(), i);

  // 让 safe 失效，nextRevision 必须回滚
  const safe = fakeSafe();
  const r2dir = tmpDir();
  const r2 = Mailbox.open({ dir: r2dir, safe, ownerFp: OWNER, crypto: fakeCrypto });
  const before = r2.mailbox.identity.revision;
  safe.setAvailable(false);
  assert.throws(() => r2.mailbox.nextRevision(), /nostorage|write-failed/);
  assert.equal(r2.mailbox.identity.revision, before, '失败后 revision 不能前进');
  r2.mailbox.close();
  fs.rmSync(r2dir, { recursive: true, force: true });
  mb.close();
});

test('update：mutate 抛错时状态回滚', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const r = open(dir);
  const mb = r.mailbox;
  const before = JSON.stringify(mb.state);
  assert.throws(() => mb.update((s) => {
    s.boxGeneration = 99;
    throw new Error('boom');
  }), /write-failed/);
  assert.equal(JSON.stringify(mb.state), before);
  assert.equal(mb.identity.boxGeneration, 1);
  mb.close();
});

test('恢复日志：beginOp / pendingOps / endOp', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const r = open(dir);
  const mb = r.mailbox;
  mb.beginOp({ id: 'op-1', kind: 'accept' });
  mb.beginOp({ id: 'op-2', kind: 'remove' });
  assert.deepEqual(mb.pendingOps().map((x) => x.id), ['op-1', 'op-2']);
  assert.equal(mb.endOp('op-1'), true);
  assert.deepEqual(mb.pendingOps().map((x) => x.id), ['op-2']);
  assert.equal(mb.endOp('nope'), false);
  mb.close();
});

test('落盘内容里不出现明文私钥', (t) => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const r = open(dir);
  const privB64 = Buffer.from(r.mailbox.state.boxPriv, 'base64').toString('base64');
  r.mailbox.close();

  const raw = fs.readFileSync(path.join(dir, FILE), 'utf8');
  assert.equal(raw.indexOf(privB64) < 0, true, '文件里不能有 base64 私钥');
  assert.equal(raw.indexOf('"boxPriv"') < 0, true, '文件里不能有明文字段名');
});

test('trimState：seen 超 200 条按 lastVerifiedAt 淘汰最旧', () => {
  const { trimState } = require('../peer-mailbox');
  const s = {
    seen: {}, cursor: {}, outbox: [], inbox: [], rotCache: [], recoveryLog: [],
    v: 1, owner: OWNER, boxPriv: 'x', boxPub: 'a'.repeat(64), boxGeneration: 1, revision: 1
  };
  for (let i = 0; i < 250; i++) {
    s.seen['fp' + i] = { generation: 1, revision: 1, lastVerifiedAt: i };
  }
  trimState(s);
  assert.equal(Object.keys(s.seen).length, 200);
  assert.equal(s.seen.fp0, undefined, '最旧的应被淘汰');
  assert.ok(s.seen.fp249, '最新的要留下');
});
