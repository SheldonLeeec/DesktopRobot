const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Friends } = require('../peer-friends');
const { Mailbox } = require('../peer-mailbox');
const { MailInbox } = require('../peer-mail-inbox');
const { MailService } = require('../peer-mail-service');
const M = require('../peer-mail-crypto');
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
    pub, fp: fingerprintOf(pub), persistent: true,
    sign(c) { return crypto.sign(null, Buffer.from(c, 'utf8'), privateKey).toString('base64url'); }
  };
}

class FakeDm {
  constructor(friends) { this.friends = friends; this.rows = new Map(); }
  row(fp) { if (!this.rows.has(fp)) this.rows.set(fp, { msgs: [] }); return this.rows.get(fp); }
  has(fp, id) { return this.row(fp).msgs.some((m) => m.id === id); }
  sendText() { return { ok: false, reason: 'not-used' }; }
  receive(fp, m) {
    if (m.type === 'dm') {
      if (this.has(fp, m.data.mid)) return true;
      this.row(fp).msgs.push({ id: m.data.mid, text: m.data.text, self: false, unread: true });
      return true;
    }
    if (m.type === 'dma') {
      const x = this.row(fp).msgs.find((v) => v.id === m.data.mid);
      if (x && x.self) x.st = 'sent';
      return true;
    }
    return false;
  }
}

function mkPeer(name) {
  const id = makeIdentity();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-svc-'));
  const safe = fakeSafe();
  /* 必须用真的 secp256k1 box：假公钥不在曲线上，gift wrap 会解不开。
     这一层要真正走 NIP-44/NIP-59，不能用哈希冒充公钥。 */
  const opened = Mailbox.open({ dir, safe, ownerFp: id.fp, crypto: M });
  assert.equal(opened.ok, true, opened.reason);
  const friends = new Friends({
    identity: id, safe, transport: () => {},
    file: path.join(dir, 'f.json'), version: '0.28.0', nick: name
  });
  const inbox = new MailInbox({ friends, mailbox: opened.mailbox, identity: id });
  const dm = new FakeDm(friends);
  return {
    id, dir, safe, mailbox: opened.mailbox, friends, inbox, dm, name,
    cleanup() {
      try { opened.mailbox.close(); } catch (_) {}
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
    }
  };
}

function wrapFor(sender, recipientBox, env) {
  return M.wrapDM({
    content: JSON.stringify(env),
    senderPriv: Buffer.from(sender.mailbox.state.boxPriv, 'base64'),
    recipientBox
  }).event;
}

test('没有中继：degraded，但本地信箱可用', async (t) => {
  const b = mkPeer('B');
  t.after(() => b.cleanup());

  const svc = new MailService({
    dir: b.dir, safe: b.safe, identity: b.id, friends: b.friends, dm: b.dm,
    mailbox: b.mailbox, relays: []
  });
  t.after(() => svc.stop());

  const r = await svc.start();
  assert.equal(r.ok, true);
  assert.equal(r.state, 'degraded');
  assert.equal(r.reason, 'no-relay');
  assert.equal(svc.status().state, 'degraded');
  assert.match(svc.status().shortId, /^[0-9A-Z]{13}$/);
});

test('status：短 ID、box 公钥、计数都在', async (t) => {
  const b = mkPeer('B');
  const svc = new MailService({
    dir: b.dir, safe: b.safe, identity: b.id, friends: b.friends, dm: b.dm,
    mailbox: b.mailbox, relays: []
  });
  t.after(async () => { await svc.stop(); b.cleanup(); });
  await svc.start();

  const st = svc.status();
  assert.equal(st.boxPub, b.mailbox.identity.boxPub);
  assert.deepEqual(st.counts, { inbox: 0, outbox: 0, blocked: 0, cards: 0 });
  assert.equal(Array.isArray(st.relays), true);
});

test('handleEvent：解封 offer 后进收件箱', async (t) => {
  const a = mkPeer('A');
  const b = mkPeer('B');
  const svc = new MailService({
    dir: b.dir, safe: b.safe, identity: b.id, friends: b.friends, dm: b.dm,
    mailbox: b.mailbox, relays: []
  });
  t.after(async () => { await svc.stop(); a.cleanup(); b.cleanup(); });
  await svc.start();

  const req = a.inbox.request({ fp: b.id.fp, pub: b.id.pub, boxPub: svc.boxPub });
  const event = wrapFor(a, svc.boxPub, req.envelope);

  const r = svc.handleEvent(event);
  assert.equal(r.ok, true, r.reason);
  const list = await svc.command('inbox');
  assert.equal(list.list.length, 1);
  assert.equal(list.list[0].nick, 'A');
});

test('handleEvent：投错箱（p 不是我）直接拒', async (t) => {
  const a = mkPeer('A');
  const b = mkPeer('B');
  const svc = new MailService({
    dir: b.dir, safe: b.safe, identity: b.id, friends: b.friends, dm: b.dm,
    mailbox: b.mailbox, relays: []
  });
  t.after(async () => { await svc.stop(); a.cleanup(); b.cleanup(); });
  await svc.start();

  const other = M.generateBox();
  const req = a.inbox.request({ fp: b.id.fp, pub: b.id.pub, boxPub: other.pub });
  const event = M.wrapDM({
    content: JSON.stringify(req.envelope),
    senderPriv: Buffer.from(a.mailbox.state.boxPriv, 'base64'),
    recipientBox: other.pub
  }).event;

  const r = svc.handleEvent(event);
  assert.equal(r.ok, false);
});

test('command：decide 同意后建立关系并生成 accept', async (t) => {
  const a = mkPeer('A');
  const b = mkPeer('B');
  const svc = new MailService({
    dir: b.dir, safe: b.safe, identity: b.id, friends: b.friends, dm: b.dm,
    mailbox: b.mailbox, relays: []
  });
  t.after(async () => { await svc.stop(); a.cleanup(); b.cleanup(); });
  await svc.start();

  const req = a.inbox.request({ fp: b.id.fp, pub: b.id.pub, boxPub: svc.boxPub });
  svc.handleEvent(wrapFor(a, svc.boxPub, req.envelope));
  const list = await svc.command('inbox');

  const d = await svc.command('decide', { id: list.list[0].id, accept: true });
  assert.equal(d.ok, true, d.reason);
  assert.equal(b.friends.rows.has(a.id.fp), true);
  assert.equal(b.mailbox.state.outbox.filter((x) => x.type === 'accept').length, 1);
});

test('command：未知 action 一律拒绝', async (t) => {
  const b = mkPeer('B');
  const svc = new MailService({
    dir: b.dir, safe: b.safe, identity: b.id, friends: b.friends, dm: b.dm,
    mailbox: b.mailbox, relays: []
  });
  t.after(async () => { await svc.stop(); b.cleanup(); });
  await svc.start();

  const r = await svc.command('publish-anything', {});
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'bad-action');
});

test('stop：幂等，重复调用不抛', async (t) => {
  const b = mkPeer('B');
  const svc = new MailService({
    dir: b.dir, safe: b.safe, identity: b.id, friends: b.friends, dm: b.dm,
    mailbox: b.mailbox, relays: []
  });
  await svc.start();
  await svc.stop();
  await svc.stop();
  assert.equal(svc.status().state, 'stopped');
  b.cleanup();
});
