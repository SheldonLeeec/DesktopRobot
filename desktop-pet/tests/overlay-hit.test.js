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
