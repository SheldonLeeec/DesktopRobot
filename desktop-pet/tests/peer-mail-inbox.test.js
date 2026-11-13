const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Friends } = require('../peer-friends');
const { Mailbox } = require('../peer-mailbox');
const { MailInbox } = require('../peer-mail-inbox');
const C = require('../peer-mail-canon');
const { fingerprintOf } = require('../peer-identity');

const fakeCrypto = {
  generateBox() {
    const priv = crypto.randomBytes(32);
    return { priv, pub: crypto.createHash('sha256').update(priv).digest('hex') };
  },
  boxFromSeed(seed) {
    return { priv: Buffer.from(seed), pub: crypto.createHash('sha256').update(seed).digest('hex') };
  }
};

function fakeSafe() {
  return {
    isEncryptionAvailable: () => true,
    encryptString(s) { return Buffer.from('ENC1:' + Buffer.from(s, 'utf8').toString('base64'), 'utf8'); },
    decryptString(b) {
      const s = b.toString('utf8');
      if (s.slice(0, 5) !== 'ENC1:') throw new Error('bad');
      return Buffer.from(s.slice(5), 'base64').toString('utf8');
    }
  };
}

function makeIdentity() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const pub = publicKey.export({ format: 'jwk' }).x;
  return {
    pub,
    fp: fingerprintOf(pub),
    persistent: true,
    sign(c) { return crypto.sign(null, Buffer.from(c, 'utf8'), privateKey).toString('base64url'); }
  };
}

function mkPeer(name) {
  const id = makeIdentity();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-inbox-'));
  const safe = fakeSafe();
  const opened = Mailbox.open({ dir, safe, ownerFp: id.fp, crypto: fakeCrypto });
  assert.equal(opened.ok, true, opened.reason);
  const friends = new Friends({
    identity: id,
    safe,
    transport: () => {},
    file: path.join(dir, 'friends.json'),
    version: '0.28.0',
    nick: name
  });
  const inbox = new MailInbox({ friends, mailbox: opened.mailbox, identity: id });
  return {
    id, dir, mailbox: opened.mailbox, friends, inbox,
    profile: { fp: id.fp, pub: id.pub, boxPub: opened.mailbox.identity.boxPub, nick: name },
    cleanup() {
      try { opened.mailbox.close(); } catch (_) {}
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
    }
  };
}

function resign(env, identity) {
  const e = Object.assign({}, env);
  delete e.sig;
  e.sig = identity.sign(C.canonicalMail(e));
  return e;
}

test('完整流程：A 申请 → B 收件箱 → 同意 → A 建立关系', (t) => {
  const a = mkPeer('A');
  const b = mkPeer('B');
  t.after(() => { a.cleanup(); b.cleanup(); });

  const req = a.inbox.request(b.profile);
  assert.equal(req.ok, true);

  const ing = b.inbox.ingest(req.envelope, { senderBox: a.mailbox.identity.boxPub });
  assert.equal(ing.ok, true, ing.reason);
  assert.equal(b.inbox.list().length, 1);
  assert.equal(b.inbox.list()[0].nick, 'A');

  const item = b.inbox.list()[0];
  const d = b.inbox.decide(item.id, true);
  assert.equal(d.ok, true, d.reason);
  assert.equal(b.friends.rows.has(a.id.fp), true, 'B 侧要建立关系');
  assert.equal(b.friends.relationOf(a.id.fp), d.relationId);

  const accept = b.mailbox.state.outbox.find((x) => x.type === 'accept');
  assert.ok(accept, 'B 要生成 accept');
  const ai = a.inbox.ingest(accept.envelope);
  assert.equal(ai.ok, true, ai.reason);
  assert.equal(a.friends.rows.has(b.id.fp), true, 'A 侧收到 accept 后建立关系');
  assert.equal(a.friends.relationOf(b.id.fp), d.relationId);
});

test('重复投递：同一封信只处理一次', (t) => {
  const a = mkPeer('A');
  const b = mkPeer('B');
  t.after(() => { a.cleanup(); b.cleanup(); });

  const req = a.inbox.request(b.profile);
  const meta = { senderBox: a.mailbox.identity.boxPub };
  assert.equal(b.inbox.ingest(req.envelope, meta).ok, true);
  const again = b.inbox.ingest(req.envelope, meta);
  assert.equal(again.ok, true);
  assert.equal(again.dup, true);
  assert.equal(b.inbox.list().length, 1);
});

test('过期申请：收下就拒，不弹给用户', (t) => {
  const a = mkPeer('A');
  const b = mkPeer('B');
  t.after(() => { a.cleanup(); b.cleanup(); });

  const req = a.inbox.request(b.profile);
  const old = resign(Object.assign({}, req.envelope, {
    at: Date.now() - 8 * 86400000,
    exp: Date.now() - 86400000
  }), a.id);

  const r = b.inbox.ingest(old, { senderBox: a.mailbox.identity.boxPub });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'expired');
  assert.equal(b.inbox.list().length, 0);
});

test('篡改署名：签名不符直接丢', (t) => {
  const a = mkPeer('A');
  const b = mkPeer('B');
  t.after(() => { a.cleanup(); b.cleanup(); });

  const req = a.inbox.request(b.profile);
  const bad = Object.assign({}, req.envelope, { data: Object.assign({}, req.envelope.data, { nick: '冒充' }) });
  const r = b.inbox.ingest(bad, { senderBox: a.mailbox.identity.boxPub });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'sig');
});

test('拒绝：不发关系，回 decline，发起方标记 declined', (t) => {
  const a = mkPeer('A');
  const b = mkPeer('B');
  t.after(() => { a.cleanup(); b.cleanup(); });

  const req = a.inbox.request(b.profile);
  b.inbox.ingest(req.envelope, { senderBox: a.mailbox.identity.boxPub });
  const d = b.inbox.decide(b.inbox.list()[0].id, false);
  assert.equal(d.ok, true);
  assert.equal(b.friends.rows.has(a.id.fp), false);

  const dec = b.mailbox.state.outbox.find((x) => x.type === 'decline');
  assert.ok(dec);
  assert.equal(a.inbox.ingest(dec.envelope).ok, true);
  const row = a.mailbox.state.outbox.find((x) => x.type === 'offer');
  assert.equal(row.state, 'declined');
});

test('删除：旧 relationId 的 remove 不能作用于新关系', (t) => {
  const a = mkPeer('A');
  const b = mkPeer('B');
  t.after(() => { a.cleanup(); b.cleanup(); });

  const req = a.inbox.request(b.profile);
  b.inbox.ingest(req.envelope, { senderBox: a.mailbox.identity.boxPub });
  const d = b.inbox.decide(b.inbox.list()[0].id, true);
  a.inbox.ingest(b.mailbox.state.outbox.find((x) => x.type === 'accept').envelope);
  assert.equal(a.friends.rows.has(b.id.fp), true);

  // B 发一条旧 relationId 的 remove
  const stale = a.inbox.compose('remove', {
    relationId: 'old-relation', reasonCode: 'removed'
  }, { to: b.id.fp, toBox: b.mailbox.identity.boxPub, relationId: 'old-relation' });
  // 方向反过来：由 B 发给 A 才符合场景，这里直接构造 B 的信封
  const fromB = b.inbox.compose('remove', {
    relationId: 'old-relation', reasonCode: 'removed'
  }, { to: a.id.fp, toBox: a.mailbox.identity.boxPub, relationId: 'old-relation' });

  const r = a.inbox.ingest(fromB);
  assert.equal(r.ok, true);
  assert.equal(r.stale, true);
  assert.equal(a.friends.rows.has(b.id.fp), true, '旧 remove 不能删掉新关系');

  const right = b.inbox.compose('remove', {
    relationId: d.relationId, reasonCode: 'removed'
  }, { to: a.id.fp, toBox: a.mailbox.identity.boxPub, relationId: d.relationId });
  const r2 = a.inbox.ingest(right);
  assert.equal(r2.removed, true);
  assert.equal(a.friends.rows.has(b.id.fp), false);
  assert.ok(stale);
});

test('黑名单：拉黑后不再收这个人的申请，也不进列表', (t) => {
  const a = mkPeer('A');
  const b = mkPeer('B');
  t.after(() => { a.cleanup(); b.cleanup(); });

  const req = a.inbox.request(b.profile);
  b.inbox.block(a.id.fp);
  const r = b.inbox.ingest(req.envelope, { senderBox: a.mailbox.identity.boxPub });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'blocked');
  assert.equal(b.inbox.list().length, 0);
});

test('accept 先到：暂存，不凭空建关系', (t) => {
  const a = mkPeer('A');
  const b = mkPeer('B');
  t.after(() => { a.cleanup(); b.cleanup(); });

  const req = a.inbox.request(b.profile);
  b.inbox.ingest(req.envelope, { senderBox: a.mailbox.identity.boxPub });
  const d = b.inbox.decide(b.inbox.list()[0].id, true);
  const accept = b.mailbox.state.outbox.find((x) => x.type === 'accept').envelope;

  // 清掉 A 的 outbox，模拟 offer 记录还没落盘
  a.mailbox.state.outbox = [];
  a.mailbox.save();

  const r = a.inbox.ingest(accept);
  assert.equal(r.ok, true);
  assert.equal(r.pending, true);
  assert.equal(a.friends.rows.has(b.id.fp), false, '没有 offer 记录时不能建关系');
  assert.ok(Array.isArray(a.mailbox.state.pendingAccept));
  assert.equal(a.mailbox.state.pendingAccept.length, 1);
  assert.ok(d);
});

test('好友已存在：重复 offer 不重复建关系', (t) => {
  const a = mkPeer('A');
  const b = mkPeer('B');
  t.after(() => { a.cleanup(); b.cleanup(); });

  const req = a.inbox.request(b.profile);
  b.inbox.ingest(req.envelope, { senderBox: a.mailbox.identity.boxPub });
  b.inbox.decide(b.inbox.list()[0].id, true);

  const r = b.inbox.ingest(req.envelope, { senderBox: a.mailbox.identity.boxPub });
  assert.equal(r.ok, true);
  assert.equal(r.dup, true);
});

test('自己发给自己的信：to 不匹配直接丢', (t) => {
  const a = mkPeer('A');
  const b = mkPeer('B');
  t.after(() => { a.cleanup(); b.cleanup(); });

  const req = a.inbox.request(b.profile);
  const r = a.inbox.ingest(req.envelope);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'not-for-me');
});

test('outbox：没有 transport 时 flush 明确失败', async (t) => {
  const a = mkPeer('A');
  const b = mkPeer('B');
  t.after(() => { a.cleanup(); b.cleanup(); });

  a.inbox.request(b.profile);
  const r = await a.inbox.flush();
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no-transport');
});
