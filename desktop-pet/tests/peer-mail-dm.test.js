const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Friends } = require('../peer-friends');
const { Mailbox } = require('../peer-mailbox');
const { MailInbox } = require('../peer-mail-inbox');
const { MailDm } = require('../peer-mail-dm');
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
    encryptString(s) { return Buffer.from('E:' + Buffer.from(s, 'utf8').toString('base64'), 'utf8'); },
    decryptString(b) {
      const s = b.toString('utf8');
      if (s.slice(0, 2) !== 'E:') throw new Error('bad');
      return Buffer.from(s.slice(2), 'base64').toString('utf8');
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

/* 假 Dm：只实现 MailDm 用到的四个方法，不改真 Dm 的内部状态机。 */
class FakeDm {
  constructor(friends) {
    this.friends = friends;
    this.rows = new Map();
    this.calls = [];
  }
  row(fp) {
    if (!this.rows.has(fp)) this.rows.set(fp, { msgs: [] });
    return this.rows.get(fp);
  }
  has(fp, id) { return this.row(fp).msgs.some((m) => m.id === id); }
  sendText(fp, text, opt) {
    if (!this.friends.rows.has(fp)) return { ok: false, reason: 'not-friend' };
    // 真 Dm 会 trim 后拒绝空文本；假实现也要一致，否则桥的边界测不出来
    if (!String(text == null ? '' : text).trim()) return { ok: false, reason: 'empty' };
    const id = 'm' + crypto.randomBytes(6).toString('hex');
    this.row(fp).msgs.push({
      id, at: Date.now(), self: true, text: String(text),
      emoji: !!(opt && opt.emoji), st: 'queued'
    });
    this.calls.push({ op: 'send', fp, id });
    return { ok: true, id };
  }
  receive(fp, m) {
    this.calls.push({ op: 'recv', fp, type: m.type });
    if (m.type === 'dm') {
      if (this.has(fp, m.data.mid)) return true;
      this.row(fp).msgs.push({
        id: m.data.mid, at: m.data.at, self: false, text: m.data.text, unread: true
      });
      return true;
    }
    if (m.type === 'dma') {
      const msg = this.row(fp).msgs.find((x) => x.id === m.data.mid);
      if (msg && msg.self) msg.st = 'sent';
      return true;
    }
    return false;
  }
}

function mkPeer(name) {
  const id = makeIdentity();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-mdm-'));
  const safe = fakeSafe();
  const opened = Mailbox.open({ dir, safe, ownerFp: id.fp, crypto: fakeCrypto });
  assert.equal(opened.ok, true, opened.reason);
  const friends = new Friends({
    identity: id, safe, transport: () => {},
    file: path.join(dir, 'f.json'), version: '0.28.0', nick: name
  });
  const inbox = new MailInbox({ friends, mailbox: opened.mailbox, identity: id });
  const dm = new FakeDm(friends);
  const bridge = new MailDm({
    dm, friends, mailbox: opened.mailbox, identity: id, inbox
  });
  return {
    id, dir, mailbox: opened.mailbox, friends, inbox, dm, bridge, name,
    /** 直接建立一段带信箱地址的好友关系 */
    befriend(other, relationId) {
      const secret = crypto.randomBytes(32).toString('base64url');
      const r = friends.adoptRelation({
        fp: other.id.fp,
        pub: other.id.pub,
        nick: other.name,
        secret,
        relationId: relationId || crypto.randomBytes(8).toString('base64url'),
        boxPub: other.mailbox.identity.boxPub,
        state: 'accepted'
      });
      assert.equal(r.ok, true, r.reason);
      return r.row;
    },
    cleanup() {
      try { opened.mailbox.close(); } catch (_) {}
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
    }
  };
}

test('P2P 没确认时补一封 mail，msgId 与 Dm 一致', (t) => {
  const a = mkPeer('A');
  const b = mkPeer('B');
  t.after(() => { a.cleanup(); b.cleanup(); });
  a.befriend(b);

  const r = a.bridge.send(b.id.fp, '离线也要收到');
  assert.equal(r.ok, true);
  assert.equal(r.via, 'mail');

  const queued = a.mailbox.state.outbox.filter((x) => x.type === 'dm');
  assert.equal(queued.length, 1);
  assert.equal(queued[0].envelope.data.msgId, r.id, '两路必须用同一个 msgId');
});

test('mail 到达：交给 Dm 入库，重复投递不产生第二条', (t) => {
  const a = mkPeer('A');
  const b = mkPeer('B');
  t.after(() => { a.cleanup(); b.cleanup(); });
  a.befriend(b);
  b.befriend(a);

  const r = a.bridge.send(b.id.fp, '你好');
  const env = a.mailbox.state.outbox.find((x) => x.type === 'dm').envelope;

  const first = b.bridge.ingest(env);
  assert.equal(first.ok, true, first.reason);
  assert.equal(b.dm.row(a.id.fp).msgs.length, 1);

  const again = b.bridge.ingest(env);
  assert.equal(again.ok, true);
  assert.equal(b.dm.row(a.id.fp).msgs.length, 1, '重复投递不能变成两条');
  assert.ok(r);
});

test('回执：received 把发送方的 queued 改成 sent', (t) => {
  const a = mkPeer('A');
  const b = mkPeer('B');
  t.after(() => { a.cleanup(); b.cleanup(); });
  a.befriend(b);
  b.befriend(a);

  const r = a.bridge.send(b.id.fp, '收到请回');
  const env = a.mailbox.state.outbox.find((x) => x.type === 'dm').envelope;
  b.bridge.ingest(env);

  const q = b.bridge.queueReceipt(a.id.fp, [env.data.msgId]);
  assert.equal(q.ok, true);
  const back = b.mailbox.state.outbox.find((x) => x.type === 'received').envelope;

  const ar = a.bridge.applyReceipt(back);
  assert.equal(ar.ok, true);
  assert.equal(ar.applied, 1);
  const msg = a.dm.row(b.id.fp).msgs.find((x) => x.id === r.id);
  assert.equal(msg.st, 'sent');
});

test('老好友没有信箱地址：只走 P2P，不假装发了 mail', (t) => {
  const a = mkPeer('A');
  const b = mkPeer('B');
  t.after(() => { a.cleanup(); b.cleanup(); });

  // 同房加的老好友：没有 boxPub / relationId
  const secret = crypto.randomBytes(32).toString('base64url');
  const add = a.friends.adoptRelation({
    fp: b.id.fp, pub: b.id.pub, nick: 'B', secret, state: 'accepted'
  });
  assert.equal(add.ok, true);

  const r = a.bridge.send(b.id.fp, 'hi');
  assert.equal(r.ok, true);
  assert.equal(r.via, 'p2p');
  assert.equal(r.mail, 'no-mailbox');
  assert.equal(a.mailbox.state.outbox.filter((x) => x.type === 'dm').length, 0);
});

test('非好友的 mail dm：拒收，且不回流执', (t) => {
  const a = mkPeer('A');
  const b = mkPeer('B');
  t.after(() => { a.cleanup(); b.cleanup(); });
  a.befriend(b);
  b.befriend(a);

  const r = a.bridge.send(b.id.fp, 'x');
  const env = a.mailbox.state.outbox.find((x) => x.type === 'dm').envelope;

  // 把 B 的好友行删掉，模拟关系已断
  b.friends.dropLocal(a.id.fp);
  const ing = b.bridge.ingest(env);
  assert.equal(ing.ok, false);
  assert.equal(ing.reason, 'not-friend');
  assert.ok(r);
});

test('空文本：Dm 先拒，桥不写 outbox', (t) => {
  const a = mkPeer('A');
  const b = mkPeer('B');
  t.after(() => { a.cleanup(); b.cleanup(); });
  a.befriend(b);

  const r = a.bridge.send(b.id.fp, '   ');
  assert.equal(r.ok, false);
  assert.equal(a.mailbox.state.outbox.length, 0);
});

test('seq 单调递增，epoch 首次生成后不变', (t) => {
  const a = mkPeer('A');
  const b = mkPeer('B');
  t.after(() => { a.cleanup(); b.cleanup(); });
  a.befriend(b);

  const r1 = a.bridge.send(b.id.fp, 'one');
  const r2 = a.bridge.send(b.id.fp, 'two');
  const rows = a.mailbox.state.outbox.filter((x) => x.type === 'dm');
  assert.equal(rows[0].envelope.data.seq, 1);
  assert.equal(rows[1].envelope.data.seq, 2);
  assert.equal(rows[0].envelope.data.senderEpoch, rows[1].envelope.data.senderEpoch);
  assert.equal(a.mailbox.state.seq[b.id.fp], 2);
  assert.ok(r1 && r2);
});
