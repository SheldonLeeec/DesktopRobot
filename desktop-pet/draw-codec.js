/* ============================================================
 * 你画我猜 · 笔迹编解码（M3）
 * ------------------------------------------------------------
 * 坐标归一化到 0..1000，和窗口大小、缩放都无关。
 * 一条消息最多 30 个点（peer-proto 的 scan 数组上限是 64，
 * 但每批 30 是硬约束，留出外层数组的余量）。
 * 只做数据，不碰 canvas。
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.__QC = root.__QC || {}).drawCodec = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MAX_POINTS_PER_MSG = 30;
  const MAX_STROKES = 200;
  const MAX_POINTS_PER_STROKE = 2048;
  const MAX_COORD = 1000;

  function q(v) {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) return 0;
    return n < 0 ? 0 : (n > MAX_COORD ? MAX_COORD : n);
  }

  function point(x, y) {
    return [q(x), q(y)];
  }

  function normalize(strokes) {
    return (Array.isArray(strokes) ? strokes : []).slice(0, MAX_STROKES).map((s) => ({
      sid: String(s.sid || '').slice(0, 24),
      fp: String(s.fp || '').slice(0, 22),
      c: q(s.c),
      w: Math.max(1, Math.min(8, Math.round(Number(s.w) || 2))),
      pts: (Array.isArray(s.pts) ? s.pts : []).slice(0, MAX_POINTS_PER_STROKE)
        .map((p) => (Array.isArray(p) ? point(p[0], p[1]) : point(p && p.x, p && p.y)))
    }));
  }

  /* op: { op:'add'|'undo'|'clear', sid, fp, c, w, pts }
     返回 true 表示画面需要重绘。 */
  function applyOp(strokes, op) {
    if (!Array.isArray(strokes) || !op) return false;
    if (op.op === 'clear') {
      if (!strokes.length) return false;
      strokes.length = 0;
      return true;
    }
    if (op.op === 'undo') {
      const sid = String(op.sid || '');
      for (let i = strokes.length - 1; i >= 0; i--) {
        if (sid && strokes[i].sid !== sid) continue;
        if (!sid && op.fp && strokes[i].fp !== op.fp) continue;
        strokes.splice(i, 1);
        return true;
      }
      return false;
    }
    if (op.op === 'add') {
      const sid = String(op.sid || '').slice(0, 24);
      if (!sid) return false;
      const pts = (Array.isArray(op.pts) ? op.pts : []).slice(0, MAX_POINTS_PER_MSG)
        .map((p) => (Array.isArray(p) ? point(p[0], p[1]) : point(p && p.x, p && p.y)));
      if (!pts.length) return false;
      let s = null;
      for (let i = strokes.length - 1; i >= 0; i--) {
        if (strokes[i].sid === sid) { s = strokes[i]; break; }
      }
      if (!s) {
        if (strokes.length >= MAX_STROKES) return false;
        s = {
          sid: sid,
          fp: String(op.fp || '').slice(0, 22),
          c: q(op.c),
          w: Math.max(1, Math.min(8, Math.round(Number(op.w) || 2))),
          pts: []
        };
        strokes.push(s);
      }
      for (const p of pts) {
        if (s.pts.length >= MAX_POINTS_PER_STROKE) break;
        s.pts.push(p);
      }
      return true;
    }
    return false;
  }

  /* 把一条笔画拆成若干批，用于中途加入时的快照。
     每批不超过 maxPts 个点，避免单条 draw 消息超过 2048 字节。 */
  function chunks(strokes, maxPts) {
    const cap = Math.max(1, Math.min(MAX_POINTS_PER_MSG, Number(maxPts) || 24));
    const out = [];
    for (const s of normalize(strokes)) {
      if (!s.pts.length) continue;
      let i = 0;
      while (i < s.pts.length) {
        const pts = s.pts.slice(i, i + cap);
        out.push({ sid: s.sid, fp: s.fp, c: s.c, w: s.w, pts: pts, idx: i, n: s.pts.length });
        i += cap;
      }
    }
    return out;
  }

  /* 快照分片：按 sid 拼回一条笔画，idx 是这一片在整条笔画里的起点。
     乱序到达也能放对位置；idx=0 表示从头开始，先清掉旧点。 */
  function appendChunk(strokes, chunk) {
    const list = normalize(strokes);
    const sid = String(chunk && chunk.sid || '').slice(0, 24);
    if (!sid) return list;
    const idx = Math.max(0, Math.floor(Number(chunk.idx) || 0));
    const pts = (Array.isArray(chunk.pts) ? chunk.pts : [])
      .slice(0, MAX_POINTS_PER_MSG)
      .map((p) => (Array.isArray(p) ? point(p[0], p[1]) : point(p && p.x, p && p.y)));
    let s = list.find((x) => x.sid === sid);
    if (!s) {
      s = { sid: sid, fp: String(chunk.fp || ''), c: q(chunk.c), w: Math.max(1, Math.min(8, Math.round(Number(chunk.w) || 2))), pts: [] };
      list.push(s);
    }
    if (idx === 0) s.pts = [];
    for (let i = 0; i < pts.length; i++) {
      const at = idx + i;
      if (at >= MAX_POINTS_PER_STROKE) break;
      /* 中间缺片时用上一个点把空洞填平：数组保持稠密，画的时候
         最多多一段直线，不会把后面的点挤到错误位置，也不会画 undefined。 */
      while (s.pts.length < at) s.pts.push(s.pts.length ? s.pts[s.pts.length - 1] : pts[i]);
      s.pts[at] = pts[i];
    }
    s.pts = s.pts.filter(Boolean);
    return list.slice(-MAX_STROKES);
  }

  function pointCount(strokes) {
    let n = 0;
    for (const s of (Array.isArray(strokes) ? strokes : [])) n += (s.pts || []).length;
    return n;
  }

  return {
    MAX_POINTS_PER_MSG, MAX_STROKES, MAX_POINTS_PER_STROKE, MAX_COORD,
    q, point, normalize, applyOp, chunks, appendChunk, pointCount
  };
});
