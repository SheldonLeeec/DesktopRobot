(function (root) {
  /* 机器人贴图的基础包围盒（scale = 1 时）。实际尺寸由调用方通过 box 传入，
     拿不到时用这个兜底：它只比真实贴图大一点点，不会像以前那样
     硬留 60/100 的空白，导致四周出现一圈「看不见的边框」。 */
  const BASE_BOX = { w: 50, h: 52 };
  const NAME_GAP = 34;   // 脚下名字牌要留在屏幕内，所以底部留这么多

  function clampPoint(p, vp, scale, box) {
    const a = vp.area, b = vp.bounds;
    const left = a.x - b.x, top = a.y - b.y;
    const s = Number(scale) || 1;
    const bw = Number(box && box.w) > 0 ? Number(box.w) : BASE_BOX.w * s;
    const bh = Number(box && box.h) > 0 ? Number(box.h) : BASE_BOX.h * s;
    /* 只按贴图自己的尺寸留边：左右各半个身位，上方一个身位（锚点在脚下）。
       以前写死 60*scale / 100*scale，1.5 倍缩放时左侧能空出 90px，
       用户看到的就是「四周有一圈拖不进去的边框」。 */
    const half = Math.min(bw / 2 + 2, a.width / 2);
    const head = Math.min(bh + 2, Math.max(a.height - NAME_GAP, 1));
    const foot = Math.min(NAME_GAP, Math.max(a.height - head, 0));
    return {
      x: Math.max(left + half, Math.min(left + a.width - half, p.x)),
      y: Math.max(top + head, Math.min(top + a.height - foot, p.y))
    };
  }
  function encode(p, vp) {
    return { x: (p.x - vp.area.x + vp.bounds.x) / vp.area.width,
      y: (p.y - vp.area.y + vp.bounds.y) / vp.area.height };
  }
  function decode(p, vp, scale, box) {
    return clampPoint({x: vp.area.x - vp.bounds.x + p.x * vp.area.width,
      y: vp.area.y - vp.bounds.y + p.y * vp.area.height}, vp, scale, box);
  }
  const api = { clampPoint, encode, decode, BASE_BOX, NAME_GAP };
  if (typeof module !== 'undefined') module.exports = api;
  else root.PeerLayout = api;
})(typeof window !== 'undefined' ? window : globalThis);
