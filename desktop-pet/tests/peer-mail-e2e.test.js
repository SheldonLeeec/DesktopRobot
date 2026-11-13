/* 端到端：发布绑定 → 按信箱号查到 → 发申请 → 对方收件箱出现 → 同意。
   全程走本地假中继，没有外网。 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const WebSocket = require('ws');

const { startRelay } = require('./fake-relay');
const { MailService } = require('../peer-mail-service');
const M = require('../peer-mail-crypto');
const B = require('../peer-mail-binding');
const C = require('../peer-mail-canon');
const S = require('../peer-shortid');
const R = require('../peer-mail-rotate');
const { fingerprintOf } = require('../peer-identity');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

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

class MiniFriends {
  constructor(nick) { this.nick = nick; this.rows = new Map(); this.adopted = []; }
  adoptRelation(q) {
    if (this.rows.has(q.fp)) return { ok: true, reason: 'exists' };
    const row = { fp: q.fp, pub: q.pub, nick: q.nick, secret: q.secret, state: 'accepted', relationId: q.relationId, boxPub: q.boxPub };
    this.rows.set(q.fp, row);
    this.adopted.push(row);
    return { ok: true, row };
  }
  dropLocal(fp) { this.rows.delete(fp); return true; }
  relationOf(fp) { return this.rows.get(fp) || null; }
}

const stubDm = { sendText() { return { ok: false, reason: 'not-used' }; } };

function mkPeer(nick, opts) {
  const o = opts || {};
  const identity = makeIdentity();
  const friends = new MiniFriends(nick);
  const svc = new MailService({
    dir: fs.mkdtempSync(path.join(os.tmpdir(), 'qc-mb-')),
    safe: fakeSafe(),
    identity,
    friends,
    dm: stubDm,
    relays: o.relays || [],
    discoverable: o.discoverable === true,
    acceptRequests: true,
    WebSocketImpl: WebSocket
  });
  return { identity, friends, svc, nick };
}

async function waitFor(fn, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (fn()) return true;
    await wait(40);
  }
  throw new Error('timeout: ' + label);
}

test('发布绑定 → 按信箱号查到 → 发申请 → 对方收到 → 同意', async (t) => {
  const relay = await startRelay({});
  t.after(() => relay.close());

  const a = mkPeer('小星', { relays: [relay.url], discoverable: true });
  const b = mkPeer('阿满', { relays: [relay.url] });
  t.after(() => Promise.all([a.svc.stop(), b.svc.stop()]));

  await a.svc.start();
  await b.svc.start();
  await waitFor(() => a.svc.bindingAt > 0, 3000, 'binding published');
  assert.equal(a.svc.state, 'ready');

  /* B 只知道 A 的 13 位信箱号 */
  const look = await b.svc.lookup(a.svc.shortId);
  assert.equal(look.ok, true, 'lookup 应该成功：' + JSON.stringify(look));
  assert.equal(look.candidates.length, 1, '应该查到一个身份');
  const c = look.candidates[0];
  assert.equal(c.fp, a.identity.fp, '查到的指纹要和 A 的身份一致');
  assert.equal(c.boxPub, a.svc.boxPub);
  assert.equal(c.binding.shortId, a.svc.shortId);

  /* 发申请，走中继 */
  const req = b.svc.inbox.request({
    fp: c.fp, pub: c.pub, boxPub: c.boxPub, binding: c.binding
  });
  assert.equal(req.ok, true, 'request 应该成功：' + JSON.stringify(req));
  await b.svc.inbox.flush();

  await waitFor(() => a.svc.inbox.list().length === 1, 4000, 'A received request');
  const item = a.svc.inbox.list()[0];
  assert.equal(item.nick, '阿满', '收到的昵称应该是申请人自己的');
  assert.equal(item.from, b.identity.fp);

  /* 同意：A 生成好友行，并把 accept 发回 B */
  const dec = a.svc.inbox.decide(item.id, true);
  assert.equal(dec.ok, true, 'decide 应该成功：' + JSON.stringify(dec));
  await a.svc.inbox.flush();
  assert.equal(a.friends.rows.has(b.identity.fp), true, '同意后本地要有好友行');

  await waitFor(() => b.friends.rows.has(a.identity.fp), 4000, 'B got accept');
  const row = b.friends.rows.get(a.identity.fp);
  assert.equal(row.boxPub, a.svc.boxPub, '接受方要把自己的信箱公钥带给对方');
});

test('关掉可发现性后发布撤销，查不到该信箱号', async (t) => {
  const relay = await startRelay({});
  t.after(() => relay.close());

  const a = mkPeer('小星', { relays: [relay.url], discoverable: true });
  const b = mkPeer('阿满', { relays: [relay.url] });
  t.after(() => Promise.all([a.svc.stop(), b.svc.stop()]));

  await a.svc.start();
  await b.svc.start();
  await waitFor(() => a.svc.bindingAt > 0, 3000, 'published');
  assert.equal((await b.svc.lookup(a.svc.shortId)).candidates.length, 1);

  await a.svc.applyFlags({ discoverable: false });
  await wait(300);
  const after = await b.svc.lookup(a.svc.shortId);
  assert.equal(after.ok, true);
  assert.equal(after.candidates.length, 0, '撤销后不应再被查到');
});

test('换钥：好友收到 key-update 并改新地址，旧箱仍能解密', async (t) => {
  const relay = await startRelay({});
  t.after(() => relay.close());

  const a = mkPeer('小星', { relays: [relay.url], discoverable: true });
  const b = mkPeer('阿满', { relays: [relay.url] });
  t.after(() => Promise.all([a.svc.stop(), b.svc.stop()]));

  await a.svc.start();
  await b.svc.start();
  await waitFor(() => a.svc.bindingAt > 0, 3000, 'published');

  /* 先成为好友 */
  const look = await b.svc.lookup(a.svc.shortId);
  const c = look.candidates[0];
  b.svc.inbox.request({ fp: c.fp, pub: c.pub, boxPub: c.boxPub, myBinding: b.svc.ownBinding() });
  await b.svc.inbox.flush();
  await waitFor(() => a.svc.inbox.list().length === 1, 4000, 'request');
  a.svc.inbox.decide(a.svc.inbox.list()[0].id, true);
  await a.svc.inbox.flush();
  await waitFor(() => b.friends.rows.has(a.identity.fp), 4000, 'friend');

  const oldPub = a.svc.boxPub;
  const oldGen = a.svc.mailbox.state.boxGeneration;
  assert.equal(oldGen, 1);

  const r = await a.svc.rotate();
  assert.equal(r.ok, true, 'rotate 应该成功：' + JSON.stringify(r));
  assert.equal(r.generation, 2);
  assert.notEqual(a.svc.boxPub, oldPub, '换钥后当前箱必须变');
  assert.equal(a.svc.status().oldBoxes, 1, '旧箱要保留一段时间');

  /* 好友自动换到新地址 */
  await waitFor(() => (b.friends.rows.get(a.identity.fp) || {}).boxPub === a.svc.boxPub, 4000, 'key-update');
  assert.equal(b.friends.rows.get(a.identity.fp).boxGeneration, 2);

  /* 目录也指向新箱 */
  const again = await b.svc.lookup(a.svc.shortId);
  assert.equal(again.candidates[0].boxPub, a.svc.boxPub);

  /* 旧箱仍然能解密：直接构造一封发给旧地址的信 */
  const env = b.svc.inbox.compose('key-ack', { rotationId: 'r1', result: 'ok' }, {
    to: a.identity.fp,
    toBox: oldPub,
    relationId: b.friends.rows.get(a.identity.fp).relationId
  });
  const wrapped = M.wrapDM({
    content: JSON.stringify(env),
    senderPriv: Buffer.from(b.svc.mailbox.state.boxPriv, 'base64'),
    recipientBox: oldPub
  }).event;
  const handled = a.svc.handleEvent(wrapped);
  assert.equal(handled.ok, true, '旧箱应该还能解密：' + JSON.stringify(handled));
});

test('名片链接：不查目录，导入方自己验签；改一字节就失效', async (t) => {
  const a = mkPeer('小星', {});
  const b = mkPeer('阿满', {});
  t.after(() => Promise.all([a.svc.stop(), b.svc.stop()]));
  await a.svc.start();
  await b.svc.start();

  const card = await a.svc.command('card-link');
  assert.equal(card.ok, true, JSON.stringify(card));
  assert.equal(card.link.indexOf('qc://add?b=') === 0, true, '名片链接前缀不对：' + card.link.slice(0, 20));
  assert.ok(card.link.length < 700, '名片链接要能贴进输入框');

  const imp = await b.svc.command('import-card', { text: card.link });
  assert.equal(imp.ok, true, JSON.stringify(imp));
  assert.equal(imp.candidate.fp, a.identity.fp);
  assert.equal(imp.candidate.boxPub, a.svc.boxPub);

  const bad = card.link.slice(0, -3) + 'AA';
  const rejected = await b.svc.command('import-card', { text: bad });
  assert.equal(rejected.ok, false, '篡改后的名片必须被拒');
});


test('连续换钥两次：好友跟到第 3 代', async (t) => {
  const relay = await startRelay({});
  t.after(() => relay.close());
  const a = mkPeer('小星', { relays: [relay.url], discoverable: true });
  const b = mkPeer('阿满', { relays: [relay.url] });
  t.after(() => Promise.all([a.svc.stop(), b.svc.stop()]));
  await a.svc.start();
  await b.svc.start();
  await waitFor(() => a.svc.bindingAt > 0, 3000, 'published');

  const c = (await b.svc.lookup(a.svc.shortId)).candidates[0];
  b.svc.inbox.request({ fp: c.fp, pub: c.pub, boxPub: c.boxPub, myBinding: b.svc.ownBinding() });
  await b.svc.inbox.flush();
  await waitFor(() => a.svc.inbox.list().length === 1, 4000, 'request');
  a.svc.inbox.decide(a.svc.inbox.list()[0].id, true);
  await a.svc.inbox.flush();
  await waitFor(() => b.friends.rows.has(a.identity.fp), 4000, 'friend');

  const r1 = await a.svc.rotate();
  assert.equal(r1.ok, true, JSON.stringify(r1));
  await waitFor(() => (b.friends.rows.get(a.identity.fp) || {}).boxGeneration === 2, 4000, 'gen2');

  const r2 = await a.svc.rotate();
  assert.equal(r2.ok, true, JSON.stringify(r2));
  assert.equal(r2.generation, 3);
  await waitFor(() => (b.friends.rows.get(a.identity.fp) || {}).boxGeneration === 3, 4000, 'gen3');
  assert.equal(b.friends.rows.get(a.identity.fp).boxPub, a.svc.boxPub);
  assert.equal(a.svc.status().oldBoxes, 2, '两把旧钥匙都要保留在过渡期');
});

test('同一代出现两个不同信箱：查目录时必须标冲突，不能自动选', async (t) => {
  const relay = await startRelay({});
  t.after(() => relay.close());
  const a = mkPeer('小星', { relays: [relay.url] });
  const b = mkPeer('阿满', { relays: [relay.url] });
  t.after(() => Promise.all([a.svc.stop(), b.svc.stop()]));
  await a.svc.start();
  await b.svc.start();

  const victim = makeIdentity();
  const box1 = M.generateBox();
  const box2 = M.generateBox();
  const sid = S.fromEdPub(victim.pub).shortId;

  const publish = async (box) => {
    const binding = B.sign(B.build({
      identity: victim,
      box: { pub: box.pub },
      boxGeneration: 1,
      revision: 7,
      relayHints: [],
      capabilities: ['mail-v1'],
      now: Date.now()
    }), victim);
    const ev = M.signEvent({
      kind: 30078,
      created_at: Math.floor(Date.now() / 1000),
      tags: [['d', binding.shortId], ['t', 'qc-bind-v1']],
      content: C.stableStringify(binding)
    }, box.priv);
    return a.svc.transport.publish(ev);
  };
  assert.equal((await publish(box1)).ok, true);
  assert.equal((await publish(box2)).ok, true);

  const r = await b.svc.lookup(sid);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.candidates.length, 1, '同一 edPub 只返回一个候选');
  assert.equal(r.candidates[0].conflict, true, '同代两个信箱必须标冲突');
});


/* 建一对已经互为好友的实例，给失败路径复用 */
async function pair(relay) {
  const a = mkPeer('小星', { relays: [relay.url], discoverable: true });
  const b = mkPeer('阿满', { relays: [relay.url] });
  await a.svc.start();
  await b.svc.start();
  await waitFor(() => a.svc.bindingAt > 0, 3000, 'pair published');
  const c = (await b.svc.lookup(a.svc.shortId)).candidates[0];
  b.svc.inbox.request({ fp: c.fp, pub: c.pub, boxPub: c.boxPub, myBinding: b.svc.ownBinding() });
  await b.svc.inbox.flush();
  await waitFor(() => a.svc.inbox.list().length === 1, 4000, 'pair request');
  a.svc.inbox.decide(a.svc.inbox.list()[0].id, true);
  await a.svc.inbox.flush();
  await waitFor(() => b.friends.rows.has(a.identity.fp), 4000, 'pair friend');
  return { a, b };
}

test('换钥声明发不出去：旧钥匙保持有效，不产生 pendingRotation', async (t) => {
  const relay = await startRelay({});
  t.after(() => relay.close());
  const { a, b } = await pair(relay);
  t.after(() => Promise.all([a.svc.stop(), b.svc.stop()]));

  const before = a.svc.boxPub;
  const orig = a.svc.transport.publish.bind(a.svc.transport);
  let calls = 0;
  a.svc.transport.publish = async () => { calls++; return { ok: false, acked: 0 }; };
  const r = await a.svc.rotate();
  a.svc.transport.publish = orig;

  assert.equal(r.ok, false);
  assert.equal(r.reason, 'rot-publish');
  assert.equal(calls, 1, 'rot 发不出去就不该继续发绑定');
  assert.equal(a.svc.boxPub, before, '旧钥匙必须保持当前');
  assert.equal(a.svc.mailbox.state.pendingRotation, undefined);
});

test('rot 已发、绑定失败：再点一次复用同一把新钥匙，不产生同代分叉', async (t) => {
  const relay = await startRelay({});
  t.after(() => relay.close());
  const { a, b } = await pair(relay);
  t.after(() => Promise.all([a.svc.stop(), b.svc.stop()]));

  const before = a.svc.boxPub;
  const orig = a.svc._publishSignedBinding.bind(a.svc);
  a.svc._publishSignedBinding = async () => ({ ok: false, reason: 'test' });
  const r1 = await a.svc.rotate();
  a.svc._publishSignedBinding = orig;

  assert.equal(r1.ok, false);
  assert.equal(r1.reason, 'binding-publish');
  assert.equal(a.svc.boxPub, before, '绑定没发出去就不该切钥匙');
  const pending = a.svc.mailbox.state.pendingRotation;
  assert.ok(pending && pending.newBoxPub, '必须留下待重试的新钥匙');

  const r2 = await a.svc.rotate();
  assert.equal(r2.ok, true, JSON.stringify(r2));
  assert.equal(r2.generation, 2);
  assert.equal(a.svc.boxPub, pending.newBoxPub, '重试必须复用同一把，不能生成第三把');
  assert.equal(a.svc.mailbox.state.pendingRotation, undefined);
});

test('伪造的换钥通知：改一个字节就拒，好友地址不变', async (t) => {
  const relay = await startRelay({});
  t.after(() => relay.close());
  const { a, b } = await pair(relay);
  t.after(() => Promise.all([a.svc.stop(), b.svc.stop()]));

  const st = a.svc.mailbox.state;
  const plan = R.planRotation({
    identity: a.identity,
    oldBox: { priv: Buffer.from(st.boxPriv, 'base64'), pub: st.boxPub },
    oldGeneration: st.boxGeneration,
    bindingRevision: st.revision + 1,
    prev: null,
    recovery: false,
    relayHints: []
  });
  const bad = Object.assign({}, plan.rot, { newBox: M.generateBox().pub });
  const rel = b.friends.rows.get(a.identity.fp).relationId;
  const env = a.svc.inbox.compose('key-update', { rotation: bad }, {
    to: b.identity.fp, toBox: b.svc.boxPub, relationId: rel
  });
  const wrapped = M.wrapDM({
    content: JSON.stringify(env),
    senderPriv: Buffer.from(st.boxPriv, 'base64'),
    recipientBox: b.svc.boxPub
  }).event;

  const before = b.friends.rows.get(a.identity.fp).boxPub;
  const h = b.svc.handleEvent(wrapped);
  assert.equal(h.ok, false, '伪造的通知必须被拒：' + JSON.stringify(h));
  assert.equal(b.friends.rows.get(a.identity.fp).boxPub, before, '拒绝后不能改好友地址');
});
