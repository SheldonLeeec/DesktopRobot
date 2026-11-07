/* ============================================================
 * 状态快照差异
 * ------------------------------------------------------------
 * 两份快照之间「变了什么」比快照本身更有用：
 * 打开浏览器前后各抓一次，差异会直接指出是层级、命中盒、
 * 还是渲染层的拖动状态变了。
 *
 * 时间戳、心跳年龄这类每次必然变化的字段要排除，
 * 否则差异会被噪声淹没。
 * ============================================================ */
'use strict';

const NOISE = new Set(['t', 'age', 'at', 'mouseSentAgo', 'takeAgo', 'seq', 'now', 'tag']);

function brief(v) {
  if (v === undefined) return '(无)';
  if (v === null) return 'null';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  const t = String(s);
  return t.length > 140 ? t.slice(0, 140) + '…' : t;
}

function diffState(prev, next, limit) {
  const max = limit == null ? 24 : Number(limit);
  const out = [];
  const walk = (path, a, b) => {
    if (out.length >= max) return;
    if (a === b) return;
    const ta = a === null ? 'null' : typeof a;
    const tb = b === null ? 'null' : typeof b;
    if (ta !== tb || ta !== 'object') {
      out.push(path + ': ' + brief(a) + ' → ' + brief(b));
      return;
    }
    if (Array.isArray(a) || Array.isArray(b)) {
      if (JSON.stringify(a) !== JSON.stringify(b)) {
        out.push(path + ': ' + brief(a) + ' → ' + brief(b));
      }
      return;
    }
    const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
    for (const k of keys) {
      if (NOISE.has(k)) continue;
      walk(path ? path + '.' + k : k, a ? a[k] : undefined, b ? b[k] : undefined);
    }
  };
  walk('', prev || {}, next || {});
  return out;
}

module.exports = { diffState };
