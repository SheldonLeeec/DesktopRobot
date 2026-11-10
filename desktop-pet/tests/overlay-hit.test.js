const { test } = require('node:test');
const assert = require('node:assert/strict');
const { shouldTakeOver } = require('../overlay-hit');

const R = [{ x: 100, y: 200, w: 60, h: 80 }];

test('光标在命中盒内才接管', () => {
  assert.equal(shouldTakeOver({ cursor: { x: 130, y: 240 }, rects: R, now: 1e6 }), true);
  assert.equal(shouldTakeOver({ cursor: { x: 10, y: 10 }, rects: R, now: 1e6 }), false);
});

test('命中盒外扩 6px', () => {
  assert.equal(shouldTakeOver({ cursor: { x: 95, y: 240 }, rects: R, now: 1e6 }), true);
  assert.equal(shouldTakeOver({ cursor: { x: 90, y: 240 }, rects: R, now: 1e6 }), false);
});

/* 核心：拖动期间哪怕光标甩出命中盒，也绝不能释放。
   Windows 上一旦释放穿透，pointermove/pointerup 就再也到不了页面。 */
test('拖动中永远接管，即使光标已经离开命中盒', () => {
  assert.equal(shouldTakeOver({ cursor: { x: 5000, y: 5000 }, rects: R, dragging: true, now: 1e6 }), true);
  assert.equal(shouldTakeOver({ cursor: { x: 5000, y: 5000 }, rects: [], dragging: true, now: 1e6 }), true);
});

test('刚接管过的 1.5 秒内不释放（命中盒上报有滞后）', () => {
  assert.equal(shouldTakeOver({ cursor: { x: 5000, y: 5000 }, rects: R, lastTakeoverAt: 1e6, now: 1e6 + 1400 }), true);
  assert.equal(shouldTakeOver({ cursor: { x: 5000, y: 5000 }, rects: R, lastTakeoverAt: 1e6, now: 1e6 + 1600 }), false);
});

test('没有命中盒或坐标非法时保持穿透', () => {
  assert.equal(shouldTakeOver({ cursor: { x: 130, y: 240 }, rects: [], now: 1e6 }), false);
  assert.equal(shouldTakeOver({ cursor: null, rects: R, now: 1e6 }), false);
  assert.equal(shouldTakeOver({}), false);
});

/* 抬升节流：全屏透明窗口每次抬升都会重建分层窗口，快照高频时会闪 */
test('抬升只在刚显示或超过 3 秒时执行', () => {
  const { shouldRaise } = require('../overlay-hit');
  assert.equal(shouldRaise(false, 0, 1e6), true, '刚显示必须抬');
  assert.equal(shouldRaise(true, 1e6, 1e6 + 1000), false, '1 秒内不重复抬');
  assert.equal(shouldRaise(true, 1e6, 1e6 + 3100), true, '超过 3 秒可以再抬');
  assert.equal(shouldRaise(true, 0, 1e6), true, '从未抬过则抬');
});

/* 渲染层心跳停止多久才去探活。探太勤会和卡死的渲染层互相拖累，
   探太慢又会漏掉「刚开始卡」的那段时间。 */
test('心跳超过 2.5 秒才探活，且 5 秒内不重复探', () => {
  const { probeDue } = require('../overlay-hit');
  assert.equal(probeDue(-1, 0, 1e6), false, '从未上报过（age=-1）不探');
  assert.equal(probeDue(1200, 0, 1e6), false, '1.2 秒是正常间隔');
  assert.equal(probeDue(2600, 0, 1e6), true, '2.6 秒没心跳要探');
  assert.equal(probeDue(2600, 1e6, 1e6 + 2000), false, '2 秒内不重复探');
  assert.equal(probeDue(2600, 1e6, 1e6 + 6000), true, '超过 5 秒可以再探');
});

/* 缓存说「已经设过了」，但系统那边被重置时，必须能强制重发一次。
   没有这条，窗口会一直穿透到重启 —— 表现就是「看得见、悬停正常、
   按下去没有任何 pointerdown」。 */
test('force 无视缓存，强制把状态写进系统', () => {
  const { applyIgnore } = require('../overlay-hit');
  const calls = [];
  let native = true;
  const w = { isDestroyed: () => false, setIgnoreMouseEvents: (v) => { native = v; calls.push(v); } };
  assert.equal(applyIgnore(w, false), true);
  assert.equal(native, false);
  assert.equal(applyIgnore(w, false), false, '缓存相同不重复调用');
  native = true;                                   // 模拟系统被外部重置
  assert.equal(applyIgnore(w, false), false, '这正是修复前的死锁：永远不再下发');
  assert.equal(applyIgnore(w, false, true), true, 'force 必须真的调用系统接口');
  assert.equal(native, false);
  /* 强制路径先写反值再写目标值：休眠唤醒后 Electron 内部标记可能与真实样式
     脱钩，只写目标值会被内部判成「没变化」而跳过。 */
  assert.deepEqual(calls.slice(1), [true, false], '先反后正，保证 native 真的迁移');
});

/* 锁屏/唤醒后 mousemove 转发可能失效，渲染层的 peer:mouse 发不出来；
   主进程的轮询必须自己决定「强制重发」，否则又会卡死在穿透状态。 */
test('desiredIgnore：进入宠物强制一次，悬停每 3 秒兜底', () => {
  const { desiredIgnore } = require('../overlay-hit');
  assert.deepEqual(desiredIgnore(true, false, 0, 1e6), { ignore: false, force: true }, '刚进入必须强制');
  assert.deepEqual(desiredIgnore(true, true, 1e6, 1e6 + 1000), { ignore: false, force: false }, '1 秒内不重复');
  assert.deepEqual(desiredIgnore(true, true, 1e6, 1e6 + 3100), { ignore: false, force: true }, '超过 3 秒兜底一次');
  assert.deepEqual(desiredIgnore(false, true, 1e6, 1e6 + 100), { ignore: true, force: false }, '离开就恢复穿透');
});
