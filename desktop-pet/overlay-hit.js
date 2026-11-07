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

module.exports = { shouldTakeOver };
