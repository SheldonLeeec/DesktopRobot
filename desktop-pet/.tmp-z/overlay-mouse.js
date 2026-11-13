/* 访客覆盖层「鼠标状态」的唯一出口。
 *
 * 背景（有日志证据）：修复前，同一个穿透状态会被好几条路径各自下发一次，
 * 而且每次下发前都会把缓存清空，于是**光标不动、远离所有宠物**时，
 * 日志里仍然每 3–5 秒刷一条 ignore=true。每一次 setIgnoreMouseEvents
 * 都会让 Windows 重建整块全屏分层窗口，重建瞬间的指针事件会被丢掉：
 *   - 鼠标在宠物上时表现为「手形和拖动一直闪」
 *   - 恰好按在那一下，就是「按下去没反应，只能非常慢地拖」
 *
 * 所以这里只做三件事，别的一概不管：
 *   1. 合并：同一轮里所有调用者只产生一次原生写入
 *   2. 幂等：状态没变就不写（缓存只在我们成功写完后才更新）
 *   3. 拖动锁：拖动期间绝不把窗口改回穿透
 *
 * 缓存挂在窗口对象上（win._qcIgnore）：窗口重建后自动失效，
 * 不会出现「新窗口穿透着、缓存却以为已经接管」这种死锁。
 */
'use strict';

function createOverlayMouse(opts) {
  const o = opts || {};
  const getWin = o.getWin || (() => null);
  const log = o.log || (() => {});
  const now = o.now || (() => Date.now());
  const defer = o.defer || ((fn) => setTimeout(fn, 0));

  let want = true;          // 期望的「穿透」状态
  let dragging = false;     // 覆盖层是否正握着指针
  let timer = null;
  let pendingForce = false;
  let pendingToggle = false;
  let pendingReason = '';
  let lastApplied = null;   // 最近一次真正写进系统的值
  let lastWriteAt = 0;
  const stats = { applied: 0, skipped: 0, blocked: 0, failed: 0, toggled: 0 };
  const recent = [];        // 最近几次真实写入，诊断用

  function alive() {
    const w = getWin();
    return w && !w.isDestroyed() ? w : null;
  }

  function applyNow(force, reason, toggle) {
    const win = alive();
    if (!win) return false;
    /* 拖动期间绝不写「穿透」。Windows 上一旦把窗口设成穿透，
       后续 pointermove/pointerup 就再也到不了页面，拖动会断在半路 ——
       用户看到的就是「拖到一半突然没了」。 */
    if (dragging && want === true) { stats.blocked++; return false; }
    /* 拖动期间也不做任何「重复写入」：即使缓存已经是不穿透，
       SetWindowLong 仍会触发一次 WM_STYLECHANGED，可能重建分层窗口、
       打断指针捕获。拖动开始那一下已经确保过了，中途一次都不用再写。 */
    if (dragging && win._qcIgnore === false) { stats.skipped++; return false; }
    if (!force && win._qcIgnore === want) { stats.skipped++; return false; }
    /* toggle：先写一次反值再写目标值。
       只有一个场景需要它 —— 缓存说「已经取消穿透」，系统那边却还挂着
       WS_EX_TRANSPARENT（窗口重建 / 隐藏后重新显示 / 外部工具都可能造成）。
       这时再写一次目标值等于什么都没做，必须让它真的经历一次状态迁移。
       两次调用在同一个任务里连续完成，中间不可能插进一次真实按键。 */
    if (toggle && want === false && !dragging) {
      try { win.setIgnoreMouseEvents(true, { forward: true }); stats.toggled++; } catch (e) {}
    }
    try {
      win.setIgnoreMouseEvents(want, { forward: true });
    } catch (e) {
      /* 写失败不能污染缓存：下次还要能重试 */
      stats.failed++;
      log('write-failed ' + String((e && e.message) || e).slice(0, 80));
      return false;
    }
    win._qcIgnore = want;
    lastApplied = want;
    lastWriteAt = now();
    stats.applied++;
    recent.push({ at: lastWriteAt, ignore: want, force: !!force, toggle: !!toggle, reason: reason || '' });
    if (recent.length > 10) recent.shift();
    log('ignore=' + want + (force ? ' (force)' : '') + (toggle ? ' (toggle)' : '') + (reason ? ' ' + reason : ''));
    return true;
  }

  function flush() {
    timer = null;
    const force = pendingForce;
    const toggle = pendingToggle;
    pendingForce = false;
    pendingToggle = false;
    const reason = pendingReason;
    pendingReason = '';
    return applyNow(force, reason, toggle);
  }

  function schedule(reason, force, toggle) {
    if (force) pendingForce = true;
    if (toggle) pendingToggle = true;
    if (reason) pendingReason = reason;
    if (timer) return false;
    timer = defer(flush);
    return true;
  }

  function set(ignore, reason) {
    const v = ignore === true;
    if (want === v && !pendingForce) return false;
    want = v;
    return schedule(reason, false);
  }

  /* 强制下发：只给「系统状态确实不可信」的场合用
     （锁屏回来、窗口重建、显示器变化、光标在宠物上却收不到事件）。
     opts.toggle = true 时做一次「反值 → 目标值」，压住缓存与系统脱钩。 */
  function force(ignore, reason, opts) {
    want = ignore === true;
    return schedule(reason, true, !!(opts && opts.toggle));
  }

  /* 按当前期望值重写一次；需要让它真的发生状态迁移时带上 toggle。 */
  function reassert(reason, toggle) {
    return schedule(reason, true, toggle === true);
  }

  /* 作废缓存但按当前期望值重写一次：窗口对象可能换了，缓存无从判断。 */
  function invalidate(reason) {
    const win = alive();
    if (win) win._qcIgnore = undefined;
    return schedule(reason, true);
  }

  function beginDrag(reason) {
    dragging = true;
    want = false;
    if (timer) { clearTimeout(timer); timer = null; pendingForce = false; pendingReason = ''; }
    /* 拖动开始必须立刻确保「不穿透」，这一下不能等下一个 tick：
       渲染层已经拿着 pointer capture 了，晚一步就可能漏掉 pointermove。 */
    return applyNow(false, reason || 'drag-start');
  }

  function endDrag(reason) {
    dragging = false;
    return schedule(reason || 'drag-end', false);
  }

  function syncNow(reason, forceWrite, toggle) {
    if (timer) { clearTimeout(timer); timer = null; }
    pendingForce = false;
    pendingToggle = false;
    pendingReason = '';
    return applyNow(forceWrite === true, reason, toggle === true);
  }

  function state() {
    const win = alive();
    return {
      want: want,
      applied: win ? win._qcIgnore : null,
      dragging: dragging,
      pending: !!timer,
      writes: stats.applied,
      skipped: stats.skipped,
      blocked: stats.blocked,
      failed: stats.failed,
      toggled: stats.toggled,
      lastWriteAt: lastWriteAt,
      recent: recent.slice(-4)
    };
  }

  return {
    set, force, ensure: (reason) => schedule(reason, false),
    invalidate, beginDrag, endDrag, syncNow, reassert,
    invalidateCacheOnly: () => { const w = alive(); if (w) w._qcIgnore = undefined; },
    isDragging: () => dragging,
    state
  };
}

module.exports = { createOverlayMouse };
