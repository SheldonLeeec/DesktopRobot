const { test } = require('node:test');
const assert = require('node:assert/strict');
const { FocusEngine } = require('../focus-engine');

function setup(saved) {
  let now = 1800000000000;
  const e = new FocusEngine(saved, () => now);
  return { e, advance: (ms) => (now += ms) };
}

test('正计时从 0 往上走，永远不会自己结束', () => {
  const { e, advance } = setup();
  e.command('start', { countUp: true });
  assert.equal(e.data.current.countUp, true);
  assert.equal(e.elapsedOf(), 0);

  advance(5000);
  assert.equal(e.elapsedOf(), 5000);

  advance(3 * 3600 * 1000);
  assert.equal(e.tick(), false, '正计时不该被 tick 结算');
  assert.ok(e.data.current, '三小时后还在跑');
  assert.equal(e.data.completed, 0);
});

test('暂停的时间不算；结束后记一条部分专注', () => {
  const { e, advance } = setup();
  e.command('start', { countUp: true });
  advance(90 * 1000);
  e.command('pause');
  advance(3600 * 1000);
  assert.equal(e.elapsedOf(), 90000);
  e.command('resume');
  advance(30 * 1000);
  assert.equal(e.elapsedOf(), 120000);

  e.command('stop');
  assert.equal(e.data.sessions.length, 1);
  assert.equal(e.data.sessions[0].minutes, 2);
  assert.equal(e.data.sessions[0].partial, true);
  assert.equal(e.data.sessions[0].planned, 0);
  assert.equal(e.data.completed, 0, '正计时不算一个番茄');
});

test('正在跑的倒计时不会被正计时顶掉', () => {
  const { e } = setup();
  e.command('start', { min: 25 });
  const id = e.data.current.id;
  e.command('start', { countUp: true });
  assert.equal(e.data.current.id, id);
  assert.equal(e.data.current.countUp, undefined);
});

test('不足一分钟不记账', () => {
  const { e, advance } = setup();
  e.command('start', { countUp: true });
  advance(59000);
  e.command('stop');
  assert.equal(e.data.sessions.length, 0);
});
