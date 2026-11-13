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
  if (last && now - last < 260) return true;
  const x = Number(s.cursor && s.cursor.x);
  const y = Number(s.cursor && s.cursor.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  const rects = Array.isArray(s.rects) ? s.rects : [];
  /* 滞回：已经在接管时用更大的外扩（10px）才释放。
     进入 6px / 退出 10px，光标沿着命中边界移动时不会一直开开关关 ——
     每一次切换都是一次分层窗口重建，用户看到的就是「鼠标和拖动不停闪」。 */
  const pad = s.pad == null ? (s.taking ? 10 : 6) : Number(s.pad);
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

/* 这一轮该把窗口设成什么。
   注意这里**不带时间兜底**：以前悬停期间每 3 秒强制重发一次，本意是
   「怕系统把状态重置了」，实测代价是每 3 秒重建一次全屏分层窗口 ——
   指针事件在重建瞬间会丢，用户看到的就是「拖动一直闪、必须很慢才拖得动」。
   真正的脱钩由 shouldRepair 按证据判定，不由时间猜。 */
function desiredIgnore(take) {
  return { ignore: !take, force: false };
}

/* 需不需要强制重写一次系统状态？只认证据：
   光标确实停在宠物命中盒里，但渲染层一次 hover 都没报上来 ——
   说明 forward 的 mousemove 根本没送到页面，系统那边还挂着穿透位。
   这比「每 N 秒无脑重发」精确得多，正常使用时一次都不会触发。 */
function shouldRepair(state) {
  const s = state || {};
  if (s.dragging) return false;
  if (!s.take) return false;
  if (s.hoverAcked) return false;
  const since = Number(s.insideSince) || 0;
  if (!since) return false;
  const wait = s.waitMs == null ? 1200 : Number(s.waitMs);
  if (Number(s.now) - since < wait) return false;
  /* 冷却：渲染层真死了的时候别每 60ms 写一次 */
  const last = Number(s.lastRepairAt) || 0;
  const gap = s.gapMs == null ? 2000 : Number(s.gapMs);
  return !last || Number(s.now) - last >= gap;
}

// Cache only a successfully applied native state; failed calls must be retryable.
//
// force=true 时无视缓存，直接把状态写进系统。缓存只是「我们以为的状态」，
// 一旦系统那边被谁重置（窗口重建、休眠唤醒、Electron 重新加回分层样式），
// 缓存会永远认为「已经设过了」，之后再也不下发 —— 窗口就一直穿透，
// 表现为「宠物看得见、鼠标能悬停、但按下去没有 pointerdown」，只有重启才恢复。
//
// 更狠的一种：系统休眠/锁屏回来，Electron 自己的 ignore 标记也会跟真实窗口样式
// 脱钩。这时只调 setIgnoreMouseEvents(false) 会被内部判成「没变化」直接跳过，
// 我们这边以为写成功了，系统那边 WS_EX_TRANSPARENT 还挂着。所以强制路径
// 先写一次反值、再写目标值，保证 native 一定发生状态迁移。
function applyIgnore(window, ignore, force) {
  if (!window || window.isDestroyed()) return false;
  if (!force && window._qcIgnore === ignore) return false;
  /* 只写目标值。以前这里先写一次反值再写目标值，确能压住「内部标记脱钩」，
     但每次都会重建全屏分层窗口，代价高到拖累整个系统；那个场景现在改成
     解锁后直接重建窗口，不再需要这里做 toggle。 */
  window.setIgnoreMouseEvents(ignore, { forward: true });
  window._qcIgnore = ignore;
  return true;
}

module.exports = { shouldTakeOver, shouldRaise, probeDue, applyIgnore, desiredIgnore, shouldRepair };
