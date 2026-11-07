(function (root) {
  function clampPoint(p, vp, scale) {
    const a = vp.area, b = vp.bounds;
    const left = a.x - b.x, top = a.y - b.y;
    const half = Math.min(60 * scale, a.width / 2);
    const head = Math.min(100 * scale, a.height - 34);
    return { x: Math.max(left + half, Math.min(left + a.width - half, p.x)),
      y: Math.max(top + head, Math.min(top + a.height - 34, p.y)) };
  }
  function encode(p, vp) {
    return { x: (p.x - vp.area.x + vp.bounds.x) / vp.area.width,
      y: (p.y - vp.area.y + vp.bounds.y) / vp.area.height };
  }
  function decode(p, vp, scale) {
    return clampPoint({x: vp.area.x - vp.bounds.x + p.x * vp.area.width,
      y: vp.area.y - vp.bounds.y + p.y * vp.area.height}, vp, scale);
  }
  const api = { clampPoint, encode, decode };
  if (typeof module !== 'undefined') module.exports = api;
  else root.PeerLayout = api;
})(typeof window !== 'undefined' ? window : globalThis);
