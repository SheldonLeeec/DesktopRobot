'use strict';
/* ============================================================
 * 表演舞台：动画要「飞出屏幕」时，把透明窗口临时向上长高
 * ------------------------------------------------------------
 * 关键约定：
 *   1. 只改 y 和 height，x 与 width 不动 —— 底边严格不动。
 *      渲染层把机器人从 top 定位改成 bottom 定位后，
 *      窗口向上长高时它在屏幕上的位置零变化，不需要任何补偿。
 *   2. 尺寸一律按 **CSS px** 对外（动画所在的坐标系），
 *      主进程内部再乘 zoom 换成 DIP，调用方不用知道 1.5 倍缩放。
 *   3. 申请量对齐 2 CSS px（1.5 倍下 = 3 DIP），
 *      保证 y / height / CSS 高度全是整数，不会因为取整 1px 抖动。
 * ============================================================ */

const FLAT_CSS = 120;   // 低于这个高度就不值得扩窗，改用「缩成光点」的扁平版
const CAP_DIP = 1200;   // 单次最多往上扩多少 DIP

/* 纯函数：算这次能扩多高。不碰窗口，方便单测。
   bounds: 窗口当前 bounds（DIP）
   pet:    { top } 机器人头顶距窗口顶的距离（DIP，含配饰）
   area:   显示器 workArea（DIP）
   want:   期望的 CSS 高度（mode=fit 时用）
   mode:   'fit' | 'max'
   返回：  { granted(DIP), css, mode:'full'|'flat', headroom, max } */
function planStage({ bounds, pet, area, zoom, want, mode, capDip = CAP_DIP, flatCss = FLAT_CSS }) {
  const z = Number(zoom) > 0 ? Number(zoom) : 1;
  const unit = Math.max(1, Math.round(z * 2));          // 2 CSS px → 3 DIP
  const headroom = Math.max(0, Math.round((bounds.y + (pet && pet.top || 0)) - area.y));
  const max = Math.min(headroom, capDip);
  const askCss = Number(want);
  // Infinity 当作「能扩多少扩多少」；NaN / 负数当作 0
  const asked = mode === 'max'
    ? max
    : (askCss > 0 ? Math.min(askCss * z, max) : 0);
  const raw = Math.min(asked, max);
  let granted = Math.floor(raw / unit) * unit;
  if (!Number.isFinite(granted) || granted < 0) granted = 0;
  const css = granted / z;
  return { granted, css, mode: css >= flatCss ? 'full' : 'flat', headroom, max };
}

/* 状态机：acquire / release(TTL 兜底) / restore
   getWin  : () => BrowserWindow
   screen  : electron.screen（测试里可注入假的）
   petBox  : { top } 或 () => { top }
   onReset : ({id, why}) => void，窗口收回来后通知渲染层 */
function createStage({ getWin, screen, petBox, zoom, onReset, ttl = 12000 }) {
  let cur = null;
  const winOf = () => (typeof getWin === 'function' ? getWin() : getWin);
  const boxOf = () => (typeof petBox === 'function' ? petBox() : petBox) || { top: 0 };

  function notify(id, why) {
    try { onReset && onReset({ id, why }); } catch (e) { /* 通知失败不影响收窗 */ }
  }

  function release(why, silent) {
    const c = cur;
    if (!c) return false;
    cur = null;
    clearTimeout(c.timer);
    const w = winOf();
    if (w && !w.isDestroyed()) {
      w.setBounds({ x: c.base.x, y: c.base.y, width: c.base.width, height: c.base.height });
      try { w.webContents.invalidate(); } catch (e) {}
    }
    if (!silent) notify(c.id, why);
    return true;
  }

  const restore = (why) => release(why || 'restore', false);

  function touch(c, ms) {
    clearTimeout(c.timer);
    c.timer = setTimeout(() => release('timeout'), Math.max(200, Number(ms) || ttl));
  }

  function acquire(req = {}) {
    const w = winOf();
    if (!w || w.isDestroyed()) return { ok: false, reason: 'no-window' };

    const id = String(req.id || 'stage').slice(0, 32);
    const wantCss = Number(req.want) || 0;
    const mode = req.mode === 'max' ? 'max' : 'fit';

    // 连着播两个史诗时高度差不多就复用，别来回 resize
    if (cur && (mode === 'max' || Math.abs(wantCss - cur.css) < 16)) {
      touch(cur, req.ttl);
      return { ok: true, id: cur.id, granted: cur.granted, css: cur.css, mode: 'full', reused: true };
    }
    if (cur) release('reacquire', true);

    const b = w.getBounds();
    const pet = boxOf();
    const area = screen.getDisplayNearestPoint({
      x: Math.round(b.x + (pet.left || 0)),
      y: Math.round(b.y + (pet.top || 0))
    }).workArea;

    const plan = planStage({ bounds: b, pet, area, zoom, want: wantCss, mode });
    if (!plan.granted || plan.mode === 'flat') {
      return { ok: true, id, granted: 0, css: 0, mode: 'flat', reason: plan.granted ? 'too-small' : 'no-headroom' };
    }

    cur = {
      id,
      css: plan.css,
      granted: plan.granted,
      base: { x: b.x, y: b.y, width: b.width, height: b.height },
      timer: null
    };
    // 一次原子 setBounds：底边不动
    const want = { x: b.x, y: b.y - plan.granted, width: b.width, height: b.height + plan.granted };
    w.setBounds(want);
    // Windows 在 1.5 倍缩放下会各自取整，y 和 height 可能差 1px —— 读回来校正一次，
    // 否则机器人会跟着窗口底边抖 1px（底边定位时这个误差是直接可见的）。
    const got = w.getBounds();
    const drift = (got.y + got.height) - (b.y + b.height);
    if (drift) {
      w.setBounds({ x: got.x, y: got.y - drift, width: got.width, height: got.height });
    }
    try { w.webContents.invalidate(); } catch (e) {}
    touch(cur, req.ttl);
    return { ok: true, id, granted: plan.granted, css: plan.css, mode: 'full' };
  }

  return {
    acquire,
    restore,
    active: () => !!cur,
    granted: () => (cur ? cur.granted : 0),
    css: () => (cur ? cur.css : 0)
  };
}

module.exports = { planStage, createStage, FLAT_CSS, CAP_DIP };
