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

/* 滞回：已经接管时外扩到 10px 才释放。光标沿着边界移动时不会来回切，
   每一次切换都是一次分层窗口重建，正是「鼠标和拖动一直闪」的来源。 */
test('接管后要跨出更远才释放（6px 进入 / 10px 退出）', () => {
  assert.equal(shouldTakeOver({ cursor: { x: 94, y: 240 }, rects: R, taking: false, now: 1e6 }), true, '6px 内算进入');
  assert.equal(shouldTakeOver({ cursor: { x: 91, y: 240 }, rects: R, taking: false, now: 1e6 }), false, '9px 不算进入');
  assert.equal(shouldTakeOver({ cursor: { x: 91, y: 240 }, rects: R, taking: true, now: 1e6 }), true, '已接管时 9px 仍保持');
  assert.equal(shouldTakeOver({ cursor: { x: 89, y: 240 }, rects: R, taking: true, now: 1e6 }), false, '超过 10px 才释放');
});

/* 核心：拖动期间哪怕光标甩出命中盒，也绝不能释放。
   Windows 上一旦释放穿透，pointermove/pointerup 就再也到不了页面。 */
test('拖动中永远接管，即使光标已经离开命中盒', () => {
  assert.equal(shouldTakeOver({ cursor: { x: 5000, y: 5000 }, rects: R, dragging: true, now: 1e6 }), true);
  assert.equal(shouldTakeOver({ cursor: { x: 5000, y: 5000 }, rects: [], dragging: true, now: 1e6 }), true);
});

test('接管后只多保持 260ms（再长整块屏幕都会吃点击）', () => {
  assert.equal(shouldTakeOver({ cursor: { x: 5000, y: 5000 }, rects: R, lastTakeoverAt: 1e6, now: 1e6 + 200 }), true);
  assert.equal(shouldTakeOver({ cursor: { x: 5000, y: 5000 }, rects: R, lastTakeoverAt: 1e6, now: 1e6 + 400 }), false);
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
  /* 强制路径只写目标值：不再先写反值，避免每次重建全屏分层窗口拖累系统。
     休眠唤醒那种「写了也不生效」的场景，改成直接重建窗口。 */
  assert.deepEqual(calls.slice(1), [false], '强制路径只写一次目标值');
});

/* 锁屏/唤醒后 mousemove 转发可能失效，渲染层的 peer:mouse 发不出来。
   但「每 3 秒无脑强制重发」会把全屏分层窗口一直重建，指针事件在重建瞬间丢失，
   这本身就是拖动卡顿的来源 —— 所以这里只给目标状态，强制与否由证据决定。 */
test('desiredIgnore 只给目标状态，不做时间兜底', () => {
  const { desiredIgnore } = require('../overlay-hit');
  assert.deepEqual(desiredIgnore(true), { ignore: false, force: false });
  assert.deepEqual(desiredIgnore(false), { ignore: true, force: false });
  assert.deepEqual(desiredIgnore(undefined), { ignore: true, force: false });
});

/* 唯一值得强制重写的证据：光标确实停在宠物命中盒里，
   渲染层却一次 hover 都没报上来（forward 的 mousemove 根本没到页面）。 */
test('shouldRepair：只在「光标在宠物上却没有 hover 回执」时修复', () => {
  const { shouldRepair } = require('../overlay-hit');
  const base = { take: true, dragging: false, hoverAcked: false, insideSince: 1e6, now: 1e6 + 1300 };
  assert.equal(shouldRepair(base), true, '1.3 秒没有 hover 回执要修');
  assert.equal(shouldRepair(Object.assign({}, base, { now: 1e6 + 300 })), false, '刚进入先给渲染层时间');
  assert.equal(shouldRepair(Object.assign({}, base, { hoverAcked: true })), false, '有回执说明是通的');
  assert.equal(shouldRepair(Object.assign({}, base, { take: false })), false, '光标不在宠物上不用修');
  assert.equal(shouldRepair(Object.assign({}, base, { dragging: true })), false, '拖动中绝不碰系统状态');
  assert.equal(shouldRepair(Object.assign({}, base, { lastRepairAt: 1e6 + 1000 })), false, '2 秒内不重复修');
  assert.equal(shouldRepair(Object.assign({}, base, { lastRepairAt: 1e6 - 2500 })), true, '冷却结束还能再修');
  assert.equal(shouldRepair({}), false);
});
