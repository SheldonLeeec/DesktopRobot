const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const P = require('../peer-proto');
const D = require('../peer-discovery');
function client() {
  const sent = [], timers = [];
  const Q = { proto: P, discovery: D, mascot: { getEl: () => ({ dataset: {} }) }, S: {}, motion: { actions: {} } };
  const api = { onAnchor() {}, onPeerCmd() {}, sendPeerLog() {}, sendPeerFrame() {}, peerCommand: async () => ({ ok: false, why: 'degraded' }) };
  const window = { __QC: Q, petAPI: api, screen: {} };
  const context = { window, performance, console, document: {}, setTimeout: (f, ms) => { timers.push({f, ms}); return timers.length; }, clearTimeout() {} };
  let source = fs.readFileSync(require.resolve('../renderer/peer-net.js'), 'utf8');
  source = source.replace('window.__peerDebug = S;', 'window.__peerDebug = S; window.receive = onMessage; window.pump = pumpState;');
  vm.runInNewContext(source, context);
  const S = window.__peerDebug;
  S.on = true; S.roomEpoch = 'epoch-test'; S.sessionId = 'session-test';
  S.net = { send: env => { sent.push(env); return Promise.resolve(); } };
  S.peerIds.set('friend', 'peer'); S.verified.add('peer');
  S.table = {
    has: () => true,
    apply: () => ({fp: 'friend', nick: '朋友'}),
    list: () => [],
    snapshot: () => ({fp: 'friend', nick: '朋友', caps: ['ack']})
  };
  return { Q, S, window, sent, timers };
}
test('sender also queues high-five; verified receipt is surfaced once', () => {
  const c = client();
  assert.equal(c.Q.peer.command({action: 'duo', id: 'duo_highfive'}).ok, true);
  assert.equal(c.S.events[0].k, 'duo');
  assert.equal(c.S.events[0].fp, 'friend');
  const req = c.sent[0];
  const ack = {v:P.VERSION, type:'ack', sessionId:'remote-session', roomEpoch:'epoch-test', seq:1,
    payload:{ ref:req.eventId, ok:true, kind:'duo' }};
  c.window.receive(ack, 'peer');
  assert.match(c.S.chatLog.at(-1).text, /播放队列/);
  const count = c.S.chatLog.length;
  c.window.receive({...ack, seq:2}, 'peer');
  assert.equal(c.S.chatLog.length, count);
});
test('no peers is a visible failure; no false sent success', () => {
  const c = client(); c.S.verified.clear();
  assert.equal(c.Q.peer.command({action:'pat'}).ok, false);
  assert.equal(c.sent.length, 0);
  assert.match(c.S.chatLog.at(-1).text, /未发送/);
});
test('prank receiver returns local authorization failure in ack', async () => {
  const c = client();
  c.window.receive({v:P.VERSION,type:'prank',sessionId:'remote-session',roomEpoch:'epoch-test',seq:1,eventId:'request-1',payload:{kind:'steal',level:3}},'peer');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(c.sent[0].type, 'ack');
  assert.equal(c.sent[0].payload.ok, false);
  assert.equal(c.sent[0].payload.why, 'degraded');
});
test('state pump sends changed anchors in both axes', () => {
  const c = client(); c.S.anchor = {nx:0.1,ny:0.2}; c.S.lastPoseAt = -1000;
  c.window.pump();
  c.S.anchor = {nx:0.8,ny:0.7}; c.S.lastPoseAt = -1000;
  c.window.pump();
  assert.equal(c.sent.at(-1).payload.nx, 0.8);
  assert.equal(c.sent.at(-1).payload.ny, 0.7);
});

/* 双端真实转发：发起方 -> 接收方自动回 ack -> 发起方销账。
   之前的用例只手工注入过 ack，没验证「接收方到底会不会把 ack 发出去」。 */
test('two peers: receiver sends ack and sender never reports a timeout', () => {
  const A = client(), B = client();
  const ok = A.Q.peer.command({ action: 'duo', id: 'duo_highfive' });
  assert.equal(ok.ok, true);
  const req = A.sent[0];
  assert.equal(req.type, 'duo');
  assert.ok(req.eventId);

  /* B 收到互动，应自动回一条定向 ack */
  B.window.receive(req, 'peer');
  assert.equal(B.sent.length, 1, '接收方必须回 ack');
  const ack = B.sent[0];
  assert.equal(ack.type, 'ack');
  assert.equal(ack.payload.ref, req.eventId);
  assert.equal(ack.payload.ok, true);
  assert.equal(ack.to, 'friend');

  /* A 收到 ack，应销掉等待并给出确定结果 */
  A.window.receive(ack, 'peer');
  assert.match(A.S.chatLog.at(-1).text, /播放队列/);

  /* 即便 12 秒定时器到点，也不能再报「未收到回执」 */
  const before = A.S.chatLog.length;
  for (const t of A.timers) if (t.ms === 12000) t.f();
  assert.equal(A.S.chatLog.length, before, '销账后超时不应重复报警');
});

/* 0.22.4：老版本对端根本不认识 eventId，不该干等 12 秒再报「结果未知」 */
test('legacy peer: interaction still sent, actionable hint instead of timeout', () => {
  const c = client();
  c.S.table.snapshot = () => ({ fp: 'friend', nick: '朋友', caps: [] });
  assert.equal(c.Q.peer.command({ action: 'duo', id: 'duo_highfive' }).ok, true);
  assert.equal(c.sent[0].type, 'duo', '互动本身照发，不能因为不回执就不发');
  assert.ok(c.S.events.some(e => e.k === 'duo'), '本机也要播');
  assert.match(c.S.chatLog.at(-1).text, /立即检查/);

  const before = c.S.chatLog.length;
  for (const t of c.timers) if (t.ms === 12000) t.f();
  assert.equal(c.S.chatLog.length, before, '不该再有 12 秒超时报警');

  /* 一分钟内重复点互动，提示不刷屏 */
  c.Q.peer.command({ action: 'pat' });
  assert.equal(c.S.chatLog.length, before, '同一类提示应节流');
});

test('peer that actually acked is treated as ack-capable even without declaring caps', () => {
  const A = client(), B = client();
  A.S.table.snapshot = () => ({ fp: 'friend', nick: '朋友', caps: [] });  // 0.22.3 的写法
  A.Q.peer.command({ action: 'duo', id: 'duo_highfive' });
  B.window.receive(A.sent[0], 'peer');
  A.window.receive(B.sent[0], 'peer');
  assert.ok(A.S.ackSeen.has('friend'));

  A.Q.peer.command({ action: 'pat' });
  assert.ok(A.timers.some(t => t.ms === 12000), '第二次起应正常等回执');
});

test('timeout hint tells the user to rejoin instead of a vague "unknown"', () => {
  const c = client();
  c.Q.peer.command({ action: 'pat' });
  for (const t of c.timers) if (t.ms === 12000) t.f();
  assert.match(c.S.chatLog.at(-1).text, /重新进房/);
  assert.doesNotMatch(c.S.chatLog.at(-1).text, /使用旧版本/);
});
