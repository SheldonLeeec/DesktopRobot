'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startRelay } = require('./fake-relay');
const M = require('../peer-mail-crypto');
const { MailTransport } = require('../peer-mail-transport');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function makeTransport(url, box) {
  return new MailTransport({
    box,
    relays: [url],
    signEvent: (ev) => M.signEvent(ev, box.priv),
    opts: { minBackoff: 40, maxBackoff: 120, connectMs: 4000, eoseMs: 4000 }
  });
}

function makeEvent(box, to, text) {
  return M.wrapDM({
    content: text,
    senderPriv: box.priv,
    recipientBox: to.pub,
    at: Math.floor(Date.now() / 1000)
  }).event;
}

test('EOSE 之后订阅仍然活着：后发布的事件能收到', async (t) => {
  const relay = await startRelay({});
  t.after(() => relay.close());
  const box = M.generateBox();
  const sender = M.generateBox();

  const tr = makeTransport(relay.url, box);
  await tr.start();

  const got = [];
  const close = tr.subscribe({ kinds: [1059], '#p': [box.pub] }, (ev) => got.push(ev));
  t.after(() => { close(); return tr.stop(); });

  /* 等首屏 EOSE：旧实现会在这里 CLOSE，后面的推送就全丢了 */
  await wait(250);
  assert.equal(got.length, 0);

  const ev = makeEvent(sender, box, 'after-eose');
  const r = await tr.publish(ev);
  assert.equal(r.ok, true, '至少一个中继应确认');

  await wait(300);
  assert.equal(got.length, 1, 'EOSE 之后必须还能收到，实际收到 ' + got.length);
  assert.equal(got[0].id, ev.id);
});

test('断线重连后自动重发订阅，不需要上层重新 subscribe', async (t) => {
  const relay = await startRelay({});
  t.after(() => relay.close());
  const box = M.generateBox();
  const sender = M.generateBox();

  const tr = makeTransport(relay.url, box);
  await tr.start();
  const got = [];
  const close = tr.subscribe({ kinds: [1059], '#p': [box.pub] }, (ev) => got.push(ev));
  t.after(() => { close(); return tr.stop(); });

  await wait(200);
  relay.dropAll();
  /* 等退避重连真正完成 */
  await wait(500);

  const ev = makeEvent(sender, box, 'after-reconnect');
  await tr.publish(ev);
  await wait(350);

  assert.equal(got.length, 1, '重连后订阅要自动恢复，实际收到 ' + got.length);
  assert.equal(got[0].id, ev.id);
});
