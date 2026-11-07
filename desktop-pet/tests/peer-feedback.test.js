const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const P = require('../peer-proto');
function client() {
  const sent = [], timers = [];
  const Q = { proto: P, mascot: { getEl: () => ({ dataset: {} }) }, S: {}, motion: { actions: {} } };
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
  S.table = { has: () => true, apply: () => ({fp: 'friend', nick: '朋友'}), list: () => [] };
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
