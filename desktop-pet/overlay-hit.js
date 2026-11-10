/* 覆盖层「要不要接管鼠标」的纯判定。
 *
 * 抽出来是为了能被穷举测试：这部分的任何误判都会让整个窗口变穿透，
 * 而 Windows 上一旦穿透，后续 pointermove/pointerup 就再也到不了页面，
 * 拖动会直接断在半路（用户看到的就是「快拖一下就卡死」）。
 *
 * 三条不变量：
 *   1. 正在拖动时永远接管，哪怕光标已经甩出命中盒；
 *   2. 刚接管过的 1.5 秒内不释放，给命中盒上报留出滞后期；
 *   3. 其余情况按命中盒判断，命中盒外扩 6px。
 */
'use strict';

function shouldTakeOver(state) {
  const s = state || {};
  if (s.dragging) return true;
  const now = Number(s.now) || 0;
  const last = Number(s.lastTakeoverAt) || 0;
  if (last && now - last < 1500) return true;
  const x = Number(s.cursor && s.cursor.x);
  const y = Number(s.cursor && s.cursor.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  const rects = Array.isArray(s.rects) ? s.rects : [];
  const pad = s.pad == null ? 6 : Number(s.pad);
  for (const r of rects) {
    if (!r) continue;
    if (x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad) return true;
  }
  return false;
}

/* 抬升窗口（setAlwaysOnTop/moveTop）要不要执行。
   全屏透明窗口每次抬升都会让 Windows 重建分层窗口，快照 10–20Hz 时
   远端就会「一闪一闪」，所以只在刚显示或间隔超过 3 秒时才抬。 */
function shouldRaise(wasVisible, lastRaisedAt, now, gapMs) {
  if (!wasVisible) return true;
  const last = Number(lastRaisedAt) || 0;
  const gap = gapMs == null ? 3000 : Number(gapMs);
  return now - last > gap;
}

/* 命中盒停止上报多久算「渲染层可疑」，以及多久探一次。
   渲染层每 800ms 必发一次心跳（pumpHitRects(true)），所以 age 持续
   超过 2.5 秒就说明它没在跑；这时才去探活，避免无谓开销。 */
function probeDue(age, lastProbeAt, now, staleMs, gapMs) {
  const stale = staleMs == null ? 2500 : Number(staleMs);
  const gap = gapMs == null ? 5000 : Number(gapMs);
  if (!(Number(age) >= stale)) return false;
  const last = Number(lastProbeAt) || 0;
  return Number(now) - last > gap;
}

// Cache only a successfully applied native state; failed calls must be retryable.
//
// force=true 时无视缓存，直接把状态写进系统。缓存只是「我们以为的状态」，
// 一旦系统那边被谁重置（窗口重建、Electron 重新加回分层样式、外部工具），
// 缓存会永远认为「已经设过了」，之后再也不下发 —— 窗口就一直穿透，
// 表现为「宠物看得见、鼠标能悬停、但按下去没有 pointerdown」，只有重启才恢复。
// 鼠标真正进入宠物时强制下发一次，是唯一不需要高频轮询、又能自愈的时机。
function applyIgnore(window, ignore, force) {
  if (!window || window.isDestroyed()) return false;
  if (!force && window._qcIgnore === ignore) return false;
  window.setIgnoreMouseEvents(ignore, { forward: true });
  window._qcIgnore = ignore;
  return true;
}

module.exports = { shouldTakeOver, shouldRaise, probeDue, applyIgnore };
