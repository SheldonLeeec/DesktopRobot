/* ============================================================
 * 好友面板的「上次开在哪」计算（纯函数，不碰 Electron）
 * ------------------------------------------------------------
 * 只做两件事：
 *   1. 在当前的显示器列表里挑一个：优先上次那块屏，屏没了就按
 *      上次的坐标找最近的，再不行才用桌宠所在的那块。
 *   2. 把窗口尺寸和坐标夹进这块屏的工作区，别让标题栏跑到屏幕外。
 *
 * 为什么单独拿出来：多屏 + 缩放 + 拔掉副屏的组合太多，
 * 放在 main.js 里只能靠人肉点，抽出来就能用单测覆盖。
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.__QC = root.__QC || {}).peerPanelPlace = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function num(v, def) {
    if (v === null || v === undefined || v === '') return def;
    const n = Number(v);
    return Number.isFinite(n) ? n : def;
  }

  function areaOf(d) {
    if (!d) return null;
    const a = d.workArea || d.bounds;
    if (!a || !Number.isFinite(Number(a.width)) || !Number.isFinite(Number(a.height))) return null;
    return {
      x: num(a.x, 0),
      y: num(a.y, 0),
      width: num(a.width, 0),
      height: num(a.height, 0)
    };
  }

  function contains(a, p) {
    return !!a && !!p && p.x >= a.x && p.x <= a.x + a.width && p.y >= a.y && p.y <= a.y + a.height;
  }

  function distTo(a, p) {
    if (!a || !p) return Infinity;
    const cx = a.x + a.width / 2;
    const cy = a.y + a.height / 2;
    return Math.hypot(cx - p.x, cy - p.y);
  }

  /**
   * 选显示器。
   * @param {Array} displays screen.getAllDisplays() 的结果
   * @param {Object} saved { displayId, x, y }
   * @param {Object} anchor 桌宠坐标 { x, y }
   */
  function pickDisplay(displays, saved, anchor) {
    const list = Array.isArray(displays) ? displays.filter((d) => areaOf(d)) : [];
    if (!list.length) return null;

    /* 1. 上次那块屏还在就原样用。屏幕 id 是 Electron 给的，
          重启一般不变，但换驱动/换接口时可能变，所以后面还有兜底。 */
    if (saved && saved.displayId != null) {
      const hit = list.find((d) => String(d.id) === String(saved.displayId));
      if (hit) return hit;
    }

    /* 2. id 对不上：按上次窗口的坐标找最近的一块。
          拔掉副屏后，原来的 x=2000 会落到主屏右侧之外，
          这时「最近」= 主屏，窗口会被下面的 fitPanel 夹回来。 */
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      let best = null;
      let bestD = Infinity;
      for (const d of list) {
        const dd = distTo(areaOf(d), { x: saved.x, y: saved.y });
        if (dd < bestD) { bestD = dd; best = d; }
      }
      if (best) return best;
    }

    /* 3. 第一次打开：桌宠在哪块屏就开在哪块。 */
    if (anchor) {
      for (const d of list) if (contains(areaOf(d), anchor)) return d;
      let best = null;
      let bestD = Infinity;
      for (const d of list) {
        const dd = distTo(areaOf(d), anchor);
        if (dd < bestD) { bestD = dd; best = d; }
      }
      if (best) return best;
    }

    return list[0];
  }

  function clamp(v, lo, hi) {
    const top = Math.max(lo, hi);
    return Math.min(Math.max(v, lo), top);
  }

  /**
   * 读出来的 JSON 归一化。老版本只存了宽高（没有 x/y/displayId），
   * 这里给 null，让 fitPanel 走「第一次打开」的分支。
   */
  function normalizePlacement(raw) {
    const o = (raw && typeof raw === 'object') ? raw : {};
    const out = {
      width: Math.round(num(o.width, 620)),
      height: Math.round(num(o.height, 700)),
      displayId: null,
      x: null,
      y: null
    };
    if (Number.isFinite(Number(o.displayId)) && o.displayId !== null && o.displayId !== '') {
      out.displayId = Number(o.displayId);
    }
    if (Number.isFinite(Number(o.x)) && Number.isFinite(Number(o.y)) &&
        o.x !== null && o.y !== null && o.x !== '' && o.y !== '') {
      out.x = Math.round(Number(o.x));
      out.y = Math.round(Number(o.y));
    }
    return out;
  }

  /** 关窗 / 拖动结束时，把真实 bounds 和所在屏幕写成下次能读的格式 */
  function placementFromBounds(bounds, display) {
    const b = bounds || {};
    return {
      width: Math.round(num(b.width, 620)),
      height: Math.round(num(b.height, 700)),
      x: Math.round(num(b.x, 0)),
      y: Math.round(num(b.y, 0)),
      displayId: display && Number.isFinite(Number(display.id)) ? Number(display.id) : 0
    };
  }

  /**
   * 把尺寸和坐标夹进工作区。
   * saved 没有 x/y 时按 anchor 贴在桌宠上方；anchor 为空就居中。
   * 返回的 width/height 已经包含「小屏要缩小」的处理。
   */
  function fitPanel(saved, area, anchor) {
    const a = area || { x: 0, y: 0, width: 1280, height: 800 };
    const maxW = Math.max(460, a.width - 16);
    const maxH = Math.max(420, a.height - 16);
    const width = Math.round(Math.min(1100, maxW, Math.max(460, num(saved && saved.width, 620))));
    const height = Math.round(Math.min(1000, maxH, Math.max(420, num(saved && saved.height, 700))));

    const loX = a.x + 8;
    const hiX = a.x + a.width - width - 8;
    const loY = a.y + 8;
    const hiY = a.y + a.height - height - 8;

    let x;
    let y;
    if (saved && Number.isFinite(num(saved.x, NaN)) && Number.isFinite(num(saved.y, NaN))) {
      x = Math.round(num(saved.x, loX));
      y = Math.round(num(saved.y, loY));
    } else if (anchor && Number.isFinite(num(anchor.x, NaN)) && Number.isFinite(num(anchor.y, NaN))) {
      x = Math.round(num(anchor.x, loX) - width + 90);
      y = Math.round(num(anchor.y, loY) - height - 24);
    } else {
      x = a.x + Math.round((a.width - width) / 2);
      y = a.y + Math.round((a.height - height) / 2);
    }

    return {
      x: clamp(x, loX, hiX),
      y: clamp(y, loY, hiY),
      width: width,
      height: height
    };
  }

  return { pickDisplay, fitPanel, normalizePlacement, placementFromBounds };
});
