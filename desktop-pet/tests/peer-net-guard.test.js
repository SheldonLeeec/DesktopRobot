'use strict';
/* 房间消息的准入边界：序号窗口按连接隔离、同一身份只允许一个活动端点、
   本地人数上限要能说清楚、已读心跳不能跨房生效。
   这几条都是「两个客户端各自都正常、一起用就出错」的类型，
   单机双开很难复现，所以用 vm + 假传输锁住。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const P = require('../peer-proto');
const D = require('../peer-discovery');

const SELF_FP = 'S'.repeat(22);
const PEER_FP = 'F'.repeat(22);

function makeClient() {
  let now = 0;
  const timers = new Map();
  let seq = 0;
  const created = [];
  const sentFrames = [];
  const logs = [];

  function setTimeoutFake(fn, ms) {
    const id = ++seq;
    timers.set(id, { fn: fn, at: now + Math.max(0, Number(ms) || 0) });
    return id;
  }
  function clearTimeoutFake(id) { timers.delete(id); }
  function setIntervalFake() { return ++seq; }
  function clearIntervalFake() {}

  function advance(ms) {
    const end = now + Math.max(0, Number(ms) || 0);
    for (;;) {
      let next = null;
      for (const [id, t] of timers) {
        if (t.at <= end && (!next || t.at < next.t.at)) next = { id, t };
      }
      if (!next) break;
      now = next.t.at;
      timers.delete(next.id);
      next.t.fn();
    }
    now = end;
  }

  const api = {
    onAnchor() {}, onPeerCmd() {}, onApp() {}, peerReady() {},
    sendPeerLog(line) { logs.push(String(line)); },
    sendPeerFrame(frame) { sentFrames.push(frame); },
    sendPeerConnectResult() {},
    async peerCommand(action, arg) {
      if (action === 'identity') return { ok: true, fp: SELF_FP, pub: 'PUB'.padEnd(43, 'x') };
      if (action === 'sign') return 'SIG'.padEnd(86, 'x');
      if (action === 'verify') return { ok: true, fp: (arg && arg.pub ? PEER_FP : '') };
      if (action === 'friends-met') return { ok: true };
      return { ok: true };
    }
  };

  function joinRoomImpl(config, roomId) {
    const room = {
      config: config, roomId: roomId, left: false, sent: [], act: null,
      onPeerJoin: null, onPeerLeave: null
    };
    room.makeAction = function () {
      room.act = {
        onMessage: null,
        send(env, target) { room.sent.push({ env: env, target: target }); return Promise.resolve(); }
      };
      return room.act;
    };
    room.leave = function () { room.left = true; };
    created.push(room);
    return room;
  }

  const Q = {
    proto: P, discovery: D, S: {},
    mascot: { getEl: () => ({ dataset: {} }) },
    motion: { actions: {} }
  };
  const window = {
    __QC: Q,
    petAPI: api,
    screen: { availWidth: 1920, availHeight: 1080 },
    Trystero: { joinRoom: joinRoomImpl, getRelaySockets: () => ({}) },
    addEventListener() {}
  };
  const context = {
    window: window,
    document: { hidden: false },
    console: console,
    performance: { now: () => now },
    setTimeout: setTimeoutFake,
    clearTimeout: clearTimeoutFake,
    setInterval: setIntervalFake,
    clearInterval: clearIntervalFake
  };

  vm.runInNewContext(fs.readFileSync(require.resolve('../renderer/peer-net.js'), 'utf8'), context);
  const S = window.__peerDebug;
  const tick = () => new Promise((r) => setImmediate(r));

  function connect(extra) {
    return Q.peer.command(Object.assign({
      action: 'connect',
      roomId: 'R'.repeat(22),
      secret: 'secret',
      roomEpoch: 'epoch-1',
      nick: '我',
      maxPeople: 4,
      relayUrls: ''
    }, extra || {}));
  }

  return { Q, S, api, created, sentFrames, logs, connect, advance, tick };
}

function env(type, sessionId, seq, payload, extra) {
  return Object.assign({
    v: P.VERSION,
    type: type,
    roomEpoch: 'epoch-1',
    sessionId: sessionId,
    seq: seq,
    payload: payload || {}
  }, extra || {});
}

function hello(sessionId, seq) {
  return env('hello', sessionId || 'remote-1', seq || 1, {
    fp: PEER_FP,
    pub: 'PEER'.padEnd(43, 'p'),
    sig: 'SIG'.padEnd(86, 's'),
    nick: '朋友',
    joinedAt: Date.now()
  });
}

test('未认证连接不能借别人的 sessionId 挤掉已验证成员的序号', async () => {
  const c = makeClient();
  c.connect();
  const room = c.created[0];
  room.onPeerJoin('p1');
  await c.tick();
  room.act.onMessage(hello('remote-1', 1), { peerId: 'p1' });
  await c.tick();
  await c.tick();
  assert.equal(c.S.verified.has('p1'), true);

  /* 同房间的恶意连接：抄 p1 的 sessionId，用一个大 seq 把窗口顶到 100 */
  room.onPeerJoin('evil');
  await c.tick();
  room.act.onMessage(env('state', 'remote-1', 100, { nx: 0.1, ny: 0.1, st: 'idle' }), { peerId: 'evil' });
  await c.tick();

  /* p1 的下一条正常状态必须还能进表 */
  room.act.onMessage(env('state', 'remote-1', 2, { nx: 0.42, ny: 0.9, st: 'idle' }), { peerId: 'p1' });
  await c.tick();
  const snap = c.S.table.snapshot('p1');
  assert.ok(snap, 'p1 还在表里');
  assert.ok(Math.abs(snap.nx - 0.42) < 1e-6, 'p1 的状态没有被别人的序号挤掉');
});

test('同一安装指纹只允许一个活动端点：新鲜连接不让位，过期连接让位给重连', async () => {
  const c = makeClient();
  c.connect();
  const room = c.created[0];

  room.onPeerJoin('p1');
  await c.tick();
  room.act.onMessage(hello('remote-1', 1), { peerId: 'p1' });
  await c.tick();
  await c.tick();
  assert.equal(c.S.peerIds.get(PEER_FP), 'p1');

  /* 转发的 hello：同一个指纹、另一条连接。p1 刚说过话，不能被顶掉 */
  room.onPeerJoin('p2');
  await c.tick();
  room.act.onMessage(hello('remote-2', 1), { peerId: 'p2' });
  await c.tick();
  await c.tick();
  assert.equal(c.S.verified.has('p2'), false, '活跃身份不能被后来的连接抢占');
  assert.equal(c.S.peerIds.get(PEER_FP), 'p1');

  /* p1 静默 9 秒后再来一条连接：这是重连，不是重放，应该原子换过去 */
  c.advance(9000);
  room.act.onMessage(hello('remote-3', 1), { peerId: 'p2' });
  await c.tick();
  await c.tick();
  assert.equal(c.S.verified.has('p2'), true, '旧连接过期后新连接应该接管');
  assert.equal(c.S.peerIds.get(PEER_FP), 'p2');
  assert.equal(c.S.table.has('p1'), false, '旧端点要收干净，不能留幽灵成员');
});

test('本地人数上限比房间小的时候，要说明原因而不是静默丢人', async () => {
  const c = makeClient();
  c.connect({ maxPeople: 2 });          // 本机只允许 1 个远端
  const room = c.created[0];

  room.onPeerJoin('p1');
  await c.tick();
  assert.equal(c.S.table.has('p1'), true);

  room.onPeerJoin('p2');
  await c.tick();
  assert.equal(c.S.table.has('p2'), false);
  const hint = c.S.chatLog.filter((m) => m.sys && /房间人数超过/.test(m.text));
  assert.equal(hint.length, 1, '要有一条能行动的提示');
  assert.match(hint[0].text, /2 人/);

  /* 再来一个人不能重复刷同一句 */
  room.onPeerJoin('p3');
  await c.tick();
  assert.equal(c.S.chatLog.filter((m) => m.sys && /房间人数超过/.test(m.text)).length, 1);
});

test('切房后迟到的已读心跳不能清掉新房间的未读', async () => {
  const c = makeClient();
  c.connect();
  const room = c.created[0];
  room.onPeerJoin('p1');
  await c.tick();
  room.act.onMessage(hello('remote-1', 1), { peerId: 'p1' });
  await c.tick();
  await c.tick();

  room.act.onMessage(env('chat', 'remote-1', 2, { text: '在吗', mid: 'm1' }, { eventId: 'm1' }), { peerId: 'p1' });
  await c.tick();
  assert.equal(c.S.unread, 1, '没在看聊天时应该累计未读');

  const stale = c.Q.peer.command({ action: 'chat-reading', on: true, roomId: 'OTHER'.repeat(1) });
  assert.equal(stale.ok, false, '别的房间的心跳要被忽略');
  assert.equal(c.S.unread, 1, '未读不能被旧心跳清掉');

  const ok = c.Q.peer.command({ action: 'chat-reading', on: true, roomId: c.S.roomId });
  assert.equal(ok.ok, true);
  assert.equal(c.S.unread, 0);
});

test('图片落盘期间切房：迟到的结果不能出现在新房间的聊天里', async () => {
  const c = makeClient();
  c.connect();
  const room = c.created[0];
  room.onPeerJoin('p1');
  await c.tick();
  room.act.onMessage(hello('remote-1', 1), { peerId: 'p1' });
  await c.tick();
  await c.tick();

  /* 把落盘卡住，模拟「拼完片、还没写回聊天」的那一小段时间 */
  let release = null;
  const original = c.api.peerCommand;
  c.api.peerCommand = (a, q) => a === 'image-in'
    ? new Promise((r) => { release = r; })
    : original(a, q);

  room.act.onMessage(env('img', 'remote-1', 2, {
    iid: 'img-abc123', idx: 0, n: 1, m: 'image/png', d: 'AAAA'
  }, { eventId: 'img-abc123-0' }), { peerId: 'p1' });
  await c.tick();
  assert.ok(release, '应该已经在等落盘');

  /* 落盘还没回来，人已经进了另一间房 */
  c.connect({ roomId: 'B'.repeat(22) });
  release({ ok: true, w: 10, h: 10, thumb: '' });
  await c.tick();
  await c.tick();

  assert.equal(c.S.chatLog.filter((m) => m.img).length, 0, 'A 房的照片不能漂到 B 房');
});

test('房主标识随帧下发：邀请码里的创建者指纹要能到面板', async () => {
  const c = makeClient();
  c.connect({ ownerFp: PEER_FP });
  const room = c.created[0];
  room.onPeerJoin('p1');
  await c.tick();
  room.act.onMessage(hello('remote-1', 1), { peerId: 'p1' });
  await c.tick();
  await c.tick();

  c.advance(70);
  await c.tick();
  const frame = c.sentFrames[c.sentFrames.length - 1];
  assert.equal(frame.ownerFp, PEER_FP, '房主指纹要随帧下发');
  assert.equal(frame.selfFp, SELF_FP, '本机指纹也要下发，才能判断「你也是房主」');
  assert.equal(frame.peers[0].owner, true, '房主本人的成员行要带 owner 标记');
});
