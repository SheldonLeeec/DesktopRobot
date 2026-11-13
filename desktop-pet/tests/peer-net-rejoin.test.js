'use strict';
/* 房间发现的重连与 hello 重试，靠 vm + 假传输/假时钟验证。
   这些逻辑一旦退化成「5 秒把人删掉」或「一直重连」，线上表现就是
   “明明在线却看不到人” / “聊天记录被重连清空”，必须锁住。 */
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
  const rooms = [];

  function setTimeoutFake(fn, ms) {
    const id = ++seq;
    timers.set(id, { fn: fn, at: now + Math.max(0, Number(ms) || 0) });
    return id;
  }
  function clearTimeoutFake(id) { timers.delete(id); }
  /* 位姿/换装/扫描的 setInterval 不需要跑：测试只关心 setTimeout 排的重连与重试 */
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
    onAnchor() {},
    onPeerCmd() {},
    onApp() {},
    peerReady() {},
    sendPeerLog(line) { logs.push(String(line)); },
    sendPeerFrame(frame) { sentFrames.push(frame); },
    sendPeerConnectResult() {},
    async peerCommand(action, arg) {
      if (action === 'identity') return { ok: true, fp: SELF_FP, pub: 'PUB'.padEnd(43, 'x') };
      if (action === 'sign') return 'SIG'.padEnd(86, 'x');
      if (action === 'verify') return { ok: true, fp: (arg && arg.pub ? PEER_FP : '') };
      if (action === 'friends-met') return { ok: true };
      if (action === 'chat-log-put' || action === 'chat-log-recall' || action === 'chat-log-hide') {
        return { ok: true };
      }
      return { ok: false };
    }
  };

  function joinRoomImpl(config, roomId, opts) {
    const room = {
      config: config,
      roomId: roomId,
      opts: opts,
      left: false,
      sent: [],
      act: null,
      onPeerJoin: null,
      onPeerLeave: null
    };
    room.makeAction = function () {
      const act = {
        onMessage: null,
        send: function (env, target) {
          room.sent.push({ env: env, target: target });
          return Promise.resolve();
        }
      };
      room.act = act;
      return act;
    };
    room.leave = function () { room.left = true; };
    created.push(room);
    rooms.push(room);
    return room;
  }

  const Q = {
    proto: P,
    discovery: D,
    mascot: { getEl: () => ({ dataset: {} }) },
    S: {},
    motion: { actions: {} }
  };
  const window = {
    __QC: Q,
    petAPI: api,
    screen: { availWidth: 1920, availHeight: 1080 },
    Trystero: {
      joinRoom: joinRoomImpl,
      getRelaySockets: () => ({})
    },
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

  const source = fs.readFileSync(require.resolve('../renderer/peer-net.js'), 'utf8');
  vm.runInNewContext(source, context);
  const S = window.__peerDebug;
  const tick = () => new Promise((r) => setImmediate(r));

  function connect() {
    return Q.peer.command({
      action: 'connect',
      roomId: 'R'.repeat(22),
      secret: 'secret',
      roomEpoch: 'epoch-1',
      nick: '我',
      maxPeople: 4,
      relayUrls: ''
    });
  }

  return { Q, S, window, api, created, rooms, sentFrames, logs, connect, advance, tick, timers };
}

function helloEnv(sessionId, seq, extra) {
  return Object.assign({
    v: P.VERSION,
    type: 'hello',
    roomEpoch: 'epoch-1',
    sessionId: sessionId || 'remote-session',
    seq: seq || 1,
    payload: {
      fp: PEER_FP,
      pub: 'PEER'.padEnd(43, 'p'),
      sig: 'SIG'.padEnd(86, 's'),
      nick: '朋友',
      joinedAt: Date.now()
    }
  }, extra || {});
}

test('默认用 6 个内置中继；6 秒没看到人就重建一次信令', async () => {
  const c = makeClient();
  const r = c.connect();
  assert.equal(r.ok, true);
  assert.equal(c.created.length, 1);
  assert.deepEqual(c.created[0].config.relayConfig.urls, D.DEFAULT_RELAY_URLS);

  const sid = c.S.sessionId;
  const chatBefore = c.S.chatLog.length;
  c.advance(6600);
  assert.equal(c.created.length, 2, '6 秒没人应重连一次');
  assert.equal(c.created[0].left, true, '重连前必须 leave，否则 Trystero 返回旧房间');
  assert.equal(c.S.sessionId, sid, '重连不能换会话');
  assert.equal(c.S.chatLog.length, chatBefore, '重连不能清空聊天记录');
  assert.equal(c.S.on, true);
});

test('重连后只要有人进来就立刻停，不再继续排', async () => {
  const c = makeClient();
  c.connect();
  c.advance(6600);
  assert.equal(c.created.length, 2);

  /* 旧传输的迟到回调必须被代号拦掉 */
  c.created[0].onPeerJoin('stale');
  assert.equal(c.S.table.list().length, 0, '旧传输的 onJoin 不能写进新表');

  c.created[1].onPeerJoin('p1');
  await c.tick();
  assert.equal(c.S.table.list().length, 1);

  c.advance(60000);
  assert.equal(c.created.length, 2, '有人之后不能再重连');
});

test('切房/退房立刻取消重连', async () => {
  const c = makeClient();
  c.connect();
  c.advance(3000);
  c.Q.peer.command({ action: 'leave' });
  assert.equal(c.S.on, false);
  c.advance(60000);
  assert.equal(c.created.length, 1, '退房后不能再建信令');
});

test('hello 在 2/5.5 秒补发；验签后不再发，也不把人删掉', async () => {
  const c = makeClient();
  c.connect();
  const room = c.created[0];
  room.onPeerJoin('p1');
  await c.tick();
  const hellos = () => room.sent.filter((x) => x.env.type === 'hello').length;
  assert.equal(hellos(), 1, '进连接时先发一次 hello');

  c.advance(2100);
  await c.tick();
  assert.equal(hellos(), 2, '2 秒补发一次');

  c.advance(3500);
  await c.tick();
  assert.equal(hellos(), 3, '5.5 秒再补发一次');

  room.act.onMessage(helloEnv('remote-1', 1), { peerId: 'p1' });
  await c.tick();
  await c.tick();
  assert.equal(c.S.verified.has('p1'), true);

  c.advance(30000);
  await c.tick();
  assert.equal(hellos(), 3, '验签后不能再补发');
  assert.equal(c.S.table.has('p1'), true, '不能 5 秒后把人删掉');
});

test('重复 hello 只刷新成员表，不再刷“加入了房间”', async () => {
  const c = makeClient();
  c.connect();
  const room = c.created[0];
  room.onPeerJoin('p1');
  await c.tick();

  room.act.onMessage(helloEnv('remote-1', 1), { peerId: 'p1' });
  await c.tick();
  await c.tick();
  const count = () => c.S.chatLog.filter((m) => m.text === '朋友 加入了房间').length;
  assert.equal(count(), 1);

  room.act.onMessage(helloEnv('remote-1', 2), { peerId: 'p1' });
  await c.tick();
  await c.tick();
  assert.equal(count(), 1, '重复 hello 不能刷屏');
});

test('首条 hello 早于 onPeerJoin 时也能进表并验签', async () => {
  const c = makeClient();
  c.connect();
  const room = c.created[0];
  /* 不调用 room.onPeerJoin，直接投 hello */
  room.act.onMessage(helloEnv('remote-2', 1), { peerId: 'pX' });
  await c.tick();
  await c.tick();
  assert.equal(c.S.table.has('pX'), true);
  assert.equal(c.S.verified.has('pX'), true);
});

test('重连时旧传输的 onMessage 也被代号拦住', async () => {
  const c = makeClient();
  c.connect();
  c.advance(6600);
  assert.equal(c.created.length, 2);
  c.created[0].act.onMessage(helloEnv('remote-old', 1), { peerId: 'old' });
  await c.tick();
  assert.equal(c.S.table.list().length, 0);
});

test('验签尚未返回时对端离开，迟到成功不能复活成员', async () => {
 const c=makeClient();c.connect();const room=c.created[0];
 let resolve;const original=c.api.peerCommand;
 c.api.peerCommand=(a,q)=>a==='verify'?new Promise(r=>{resolve=r;}):original(a,q);
 room.onPeerJoin('p1');room.act.onMessage(helloEnv('late-hello',1),{peerId:'p1'});
 room.onPeerLeave('p1');resolve({ok:true,fp:PEER_FP});await c.tick();
 assert.equal(c.S.verified.has('p1'),false);assert.equal(c.S.table.has('p1'),false);
});
test('旧验签拒绝不能删除重新连接后已验证的同ID成员', async () => {
 const c=makeClient();c.connect();const room=c.created[0];
 let reject;const original=c.api.peerCommand;let first=true;
 c.api.peerCommand=(a,q)=>a==='verify'&&first?(first=false,new Promise((r,j)=>{reject=j;})):original(a,q);
 room.onPeerJoin('p1');room.act.onMessage(helloEnv('old-check',1),{peerId:'p1'});
 room.onPeerLeave('p1');room.onPeerJoin('p1');room.act.onMessage(helloEnv('new-check',1),{peerId:'p1'});await c.tick();
 assert.equal(c.S.verified.has('p1'),true);reject(new Error('old transport'));await c.tick();
 assert.equal(c.S.verified.has('p1'),true);
});
