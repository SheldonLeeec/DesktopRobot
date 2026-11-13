const { test } = require('node:test');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { startRelay } = require('./fake-relay');
const { MailTransport } = require('../peer-mail-transport');
const M = require('../peer-mail-crypto');

const BOX = M.generateBox();

function signEvent(ev) {
  return M.signEvent(ev, BOX.priv);
}

function makeMail(id) {
  return M.signEvent({
    kind: 4013,
    created_at: M.nowSec(),
    tags: [['p', BOX.pub]],
    content: 'mail-' + id
  }, BOX.priv);
}

function makeTransport(relays, opts) {
  return new MailTransport(Object.assign({
    box: BOX,
    relays,
    signEvent,
    WebSocketImpl: WebSocket,
    opts: { connectMs: 3000, okMs: 3000, eoseMs: 3000, authMs: 3000 }
  }, opts || {}));
}

test('发布：单个中继 ack=1，事件进库', async (t) => {
  const relay = await startRelay();
  const tr = makeTransport([relay.url]);
  t.after(async () => { await tr.stop(); await relay.close(); });

  const ev = makeMail('a');
  const r = await tr.publish(ev);
  assert.equal(r.ok, true);
  assert.equal(r.acked, 1);
  assert.equal(relay.events.some((x) => x.id === ev.id), true);
});

test('查询：能拉回已发布事件，EOSE 完整', async (t) => {
  const relay = await startRelay();
  const tr = makeTransport([relay.url]);
  t.after(async () => { await tr.stop(); await relay.close(); });

  const ev = makeMail('b');
  await tr.publish(ev);
  const r = await tr.query({ kinds: [4013], '#p': [BOX.pub] });
  assert.equal(r.incomplete, false);
  assert.equal(r.events.some((x) => x.id === ev.id), true);
});

test('AUTH：要求认证的中继，客户端自动签 22242 后重试成功', async (t) => {
  const relay = await startRelay({ requireAuth: true });
  const tr = makeTransport([relay.url]);
  t.after(async () => { await tr.stop(); await relay.close(); });

  const ev = makeMail('auth');
  const r = await tr.publish(ev);
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(relay.stats.auths >= 1, true);
  assert.equal(relay.events.some((x) => x.id === ev.id), true);

  // 状态里应记录已认证
  const st = tr.status()[0];
  assert.equal(st.authed, true);
});

test('多中继：一个挂一个通，仍算成功', async (t) => {
  const relay = await startRelay();
  const tr = makeTransport(['ws://127.0.0.1:1', relay.url]);
  t.after(async () => { await tr.stop(); await relay.close(); });

  const ev = makeMail('multi');
  const r = await tr.publish(ev);
  assert.equal(r.ok, true);
  assert.equal(r.acked, 1);
  assert.equal(r.errors.length, 1);
});

test('全部不可达：acked=0，不假装成功', async (t) => {
  const tr = makeTransport(['ws://127.0.0.1:1']);
  t.after(async () => { await tr.stop(); });
  const r = await tr.publish(makeMail('none'));
  assert.equal(r.ok, false);
  assert.equal(r.acked, 0);
});

test('丢弃：中继不回 OK 时按超时失败，不挂死', async (t) => {
  const relay = await startRelay({ dropRate: 1 });
  const tr = makeTransport([relay.url]);
  t.after(async () => { await tr.stop(); await relay.close(); });

  const r = await tr.publish(makeMail('drop'));
  assert.equal(r.ok, false);
  assert.equal(r.acked, 0);
  assert.equal(r.errors[0].reason, 'ok-timeout');
});

test('查询合并：多个中继去重', async (t) => {
  const a = await startRelay();
  const b = await startRelay();
  const trA = makeTransport([a.url]);
  const trB = makeTransport([b.url]);
  const tr = makeTransport([a.url, b.url]);
  t.after(async () => {
    await tr.stop(); await trA.stop(); await trB.stop();
    await a.close(); await b.close();
  });

  const ev = makeMail('dup');
  await trA.publish(ev);
  await trB.publish(ev);

  const r = await tr.query({ kinds: [4013] });
  assert.equal(r.events.filter((x) => x.id === ev.id).length, 1);
});

test('没有中继时 publish/query 明确失败', async (t) => {
  const tr = makeTransport([]);
  t.after(async () => { await tr.stop(); });
  const p = await tr.publish(makeMail('x'));
  assert.equal(p.ok, false);
  assert.equal(p.errors[0].reason, 'no-relay');
  const q = await tr.query({ kinds: [4013] });
  assert.equal(q.incomplete, true);
});
