'use strict';
/* 好友通道的 boot 节奏：身份没就绪时不能空等 15 秒。
   用假时钟锁住 0.5/1/1.5… 秒退避与“成功后退回 15 秒”。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const P = require('../peer-proto');
const D = require('../peer-discovery');

function makeClient(responses) {
  let now = 0;
  let seq = 0;
  const timers = new Map();
  const calls = [];
  const rooms = [];
  const listeners = new Map();

  function setTimeoutFake(fn, ms) {
    const id = ++seq;
    timers.set(id, { fn: fn, at: now + Math.max(0, Number(ms) || 0) });
    return id;
  }
  function clearTimeoutFake(id) { timers.delete(id); }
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
    async peerCommand(action, arg) {
      calls.push({ action: action, arg: arg, at: now });
      if (action === 'friends-boot') {
        const r = responses.length ? responses.shift() : { ok: true };
        return typeof r === 'function' ? r() : r;
      }
      return { ok: true };
    }
  };

  const Q = { proto: P, discovery: D };
  const window = {
    __QC: Q,
    petAPI: api,
    Trystero: {
      joinRoom(config, room) {
        const channel = {
          room: room,
          config: config,
          makeAction() { return { onMessage: null, send: () => Promise.resolve() }; },
          leave() {},
          onPeerJoin: null
        };
        rooms.push(channel);
        return channel;
      }
    },
    addEventListener(ev, fn) { listeners.set(ev, fn); }
  };

  const source = fs.readFileSync(require.resolve('../renderer/friend-net.js'), 'utf8');
  vm.runInNewContext(source, {
    window: window,
    console: console,
    setTimeout: setTimeoutFake,
    clearTimeout: clearTimeoutFake,
    setInterval: () => ++seq,
    clearInterval: () => {},
    Promise: Promise
  });

  const tick = () => new Promise((r) => setImmediate(r));
  return { calls, rooms, advance, tick, listeners, window };
}

test('身份未就绪时 0.5/1/1.5 秒快速重试，成功后退回 15 秒', async () => {
  const c = makeClient([{ ok: false }, { ok: false }, { ok: true }]);
  c.advance(400);
  await c.tick();
  assert.deepEqual(c.calls.map((x) => x.action), ['friends-boot']);
  assert.equal(c.calls[0].at, 400);

  c.advance(500);
  await c.tick();
  assert.equal(c.calls.length, 2);
  assert.equal(c.calls[1].at, 900);

  c.advance(1000);
  await c.tick();
  assert.equal(c.calls.length, 3);
  assert.equal(c.calls[2].at, 1900);

  /* 第三次成功：下一次应该是 15 秒后，而不是立刻又打 */
  c.advance(1000);
  await c.tick();
  assert.equal(c.calls.length, 3);
  c.advance(14000);
  await c.tick();
  assert.equal(c.calls.length, 4);
  assert.equal(c.calls[3].at, 16900);
});

test('上一拍还没返回时，online 事件不会重复发 friends-boot', async () => {
  let release;
  const pending = new Promise((r) => { release = r; });
  const c = makeClient([() => pending, { ok: true }]);

  c.advance(400);
  await c.tick();
  assert.equal(c.calls.length, 1);

  /* 网络恢复：排一次 800ms 后的 boot；此时上一拍还挂着 */
  c.listeners.get('online')();
  c.advance(800);
  await c.tick();
  assert.equal(c.calls.length, 1, 'in-flight 期间不能重复 sync');

  release({ ok: true });
  await c.tick();
  await c.tick();
  c.advance(15000);
  await c.tick();
  assert.equal(c.calls.length, 2, '上一拍结束后才允许下一拍');
});

test('boot 成功时对每个好友通道都补一次 presence', async () => {
  const c = makeClient([{ ok: true }]);
  c.window.__friendTransport({
    action: 'friends-sync',
    channels: [
      { fp: 'A'.repeat(22), secret: 'SECRET_A', room: 'room-a' },
      { fp: 'B'.repeat(22), secret: 'SECRET_B', room: 'room-b' }
    ],
    relayUrls: ''
  });

  c.advance(400);
  await c.tick();
  const pulses = c.calls.filter((x) => x.action === 'friends-pulse');
  assert.equal(pulses.length, 2);
  assert.deepEqual(pulses.map((x) => x.arg.fp).sort(), ['A'.repeat(22), 'B'.repeat(22)]);
});

test('好友网络设置变更会重建通道，旧连接回调不能再进入主进程', async () => {
 const c=makeClient([]), fp='A'.repeat(22);
 const sync=(relayUrls)=>c.window.__friendTransport({action:'friends-sync',channels:[{fp,secret:'secret',room:'room'}],relayUrls});
 sync('wss://one.example');
 const old=c.rooms[0];
 sync('wss://one.example');assert.equal(c.rooms.length,1);
 sync('wss://two.example');assert.equal(c.rooms.length,2);
 const before=c.calls.length;old.onPeerJoin();assert.equal(c.calls.length,before);
 c.rooms[1].onPeerJoin();assert.equal(c.calls.at(-1).action,'friends-pulse');
});
