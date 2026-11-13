/* overlay-mouse：覆盖层穿透状态的唯一出口。
 *
 * 这里的每一条都对应一次真实故障：
 *   - 一次鼠标进入要重建三次分层窗口 → 按下那一下被吃掉（「必须很慢才拖得动」）
 *   - 空闲时每 3 秒重写一次 → 鼠标和拖动一直闪
 *   - 拖动中被写成穿透 → pointerup 收不到，拖动断在半路
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createOverlayMouse } = require('../overlay-mouse');

function setup(initial) {
  let native = initial === undefined ? true : initial;
  const calls = [];
  const win = {
    _qcIgnore: initial === undefined ? true : initial,
    isDestroyed: () => false,
    setIgnoreMouseEvents: (v) => { native = v; win._qcIgnore = v; calls.push(v); }
  };
  const queue = [];
  const m = createOverlayMouse({
    getWin: () => win,
    log: () => {},
    defer: (fn) => { queue.push(fn); }
  });
  const tick = () => { while (queue.length) queue.shift()(); };
  return { m, win, calls, tick, native: () => native };
}

test('同一轮的多个请求只写一次系统接口', () => {
  const { m, calls, tick } = setup(false);
  m.set(true, 'a');
  m.set(true, 'b');
  m.force(true, 'c');
  tick();
  assert.deepEqual(calls, [true], '三次请求合并成一次原生写入');
});

test('状态没变就一次都不写（空闲时的周期性重写是拖动卡顿的元凶）', () => {
  const { m, calls, tick } = setup(false);
  m.set(false, 'hover');
  tick();
  for (let i = 0; i < 50; i++) { m.set(false, 'poll'); tick(); }
  assert.deepEqual(calls, [], '已经是「不穿透」就不要再碰系统');
  assert.equal(m.state().writes, 0, '一次原生写入都没有');
});

test('force 无视缓存，用于系统状态确实不可信的场合', () => {
  const { m, calls, tick, win } = setup(false);
  m.set(false, 'x'); tick();
  win._qcIgnore = true;                 // 模拟系统被外部重置
  m.set(false, 'poll'); tick();
  assert.deepEqual(calls, [], '缓存以为设过了，普通 set 不会重写');
  m.force(false, 'repair'); tick();
  assert.deepEqual(calls, [false], 'force 必须真的写一次');
});

test('拖动期间绝不把窗口改回穿透', () => {
  const { m, calls, tick } = setup(false);
  m.beginDrag('test');                  // 已经是 false，不该写
  assert.deepEqual(calls, []);
  m.set(true, 'poll');                  // 轮询误判成「离开宠物」
  tick();
  assert.deepEqual(calls, [], '拖动中写穿透 = 直接扯断这次拖动');
  assert.equal(m.state().blocked, 1);
  m.endDrag('test');
  tick();
  assert.deepEqual(calls, [true], '松手之后才允许恢复穿透');
});

test('拖动开始时如果缓存是穿透，立刻同步写成接管', () => {
  const { m, calls } = setup(true);
  m.beginDrag('test');
  assert.deepEqual(calls, [false], '不等 tick，拖动开始就要拿到鼠标');
});

test('写失败不能污染缓存，下次还能重试', () => {
  let boom = 1;
  const win = {
    _qcIgnore: true,
    isDestroyed: () => false,
    setIgnoreMouseEvents: () => { if (boom--) throw Error('native'); }
  };
  const queue = [];
  const m = createOverlayMouse({ getWin: () => win, defer: (fn) => queue.push(fn), log: () => {} });
  m.force(false, 'a'); queue.shift()();
  assert.equal(win._qcIgnore, true, '失败时缓存保持原值');
  assert.equal(m.state().failed, 1);
  m.force(false, 'b'); queue.shift()();
  assert.equal(win._qcIgnore, false, '重试成功');
});

test('窗口被重建后缓存自动失效，第一帧就会重新下发', () => {
  let cur = null;
  const queue = [];
  const m = createOverlayMouse({ getWin: () => cur, defer: (fn) => queue.push(fn), log: () => {} });
  cur = { _qcIgnore: undefined, isDestroyed: () => false, setIgnoreMouseEvents: () => {} };
  let wrote = 0;
  cur.setIgnoreMouseEvents = () => { wrote++; };
  m.set(false, 'x'); queue.shift()();
  assert.equal(wrote, 1);
  /* 新窗口：_qcIgnore 是 undefined，缓存与本窗口无关 */
  cur = { _qcIgnore: undefined, isDestroyed: () => false, setIgnoreMouseEvents: () => { wrote++; } };
  m.force(false, 'x'); queue.shift()();
  assert.equal(wrote, 2, '新窗口必须重新写一次');
});

test('窗口销毁后所有写入变成空操作，不会抛异常', () => {
  const queue = [];
  const m = createOverlayMouse({
    getWin: () => ({ isDestroyed: () => true, setIgnoreMouseEvents: () => { throw Error('should not'); } }),
    defer: (fn) => queue.push(fn),
    log: () => {}
  });
  m.force(false, 'x');
  queue.shift()();
  assert.equal(m.state().writes, 0);
});

/* 系统那边可能还挂着 WS_EX_TRANSPARENT，而我们缓存里写着「已经取消穿透」。
   这时再写一次 false 等于什么都没发生 —— 必须让它真的经历一次状态迁移。
   这是「鼠标移上去有反应、按下去一条事件都没有」的唯一解。 */
test('toggle 会先写反值再写目标值', () => {
  const { m, calls, tick } = setup(false);
  m.set(false, 'hover'); tick();
  assert.deepEqual(calls, [], '状态本来就对，不该写');
  calls.length = 0;
  m.force(false, 'native-repair', { toggle: true });
  tick();
  assert.deepEqual(calls, [true, false], '一次完整的迁移：穿透 → 取消穿透');
  assert.equal(m.state().toggled, 1);
});

test('拖动中不做 toggle（不能为了修复把拖动扯断）', () => {
  const { m, calls, tick } = setup(false);
  m.beginDrag('test');
  calls.length = 0;
  m.force(false, 'repair', { toggle: true });
  tick();
  assert.deepEqual(calls, [], '拖动中一次都不写');
});
