// Extra CSS pixels occupied by clothing outside the 50 × 52 robot.
// Measured against the shared SVG anchors, with 1 px for breathing/strokes.
const longOutfits=new Set(['astronaut','diving','wizard','detective','doctor','firefighter','dragon','royal','pajamas','explorer']);
function wearInsets(wear) {
  const w=wear&&typeof wear==='object'?wear:{};
  const hasProp=!!w.prop&&w.prop!=='none';
  return {
    top:w.hat==='party'?4:(w.hat==='witch'||w.ears==='bunny')?2:0,
    right:hasProp?13:0,
    bottom:Math.max(longOutfits.has(w.outfit)?13:(w.outfit&&w.outfit!=='none')||(w.neck&&w.neck!=='none')?7:0,hasProp?5:0,(w.hat==='astronaut'||w.hat==='diver')?4:0),
    left:0
  };
}

/* Robot box in window DIPs. Scaling is around the bottom center:
   left/top move inward, bottom stays put, accessories scale with the bot. */
function petBox(scale, wear, base) {
  const b = base || {};
  const x = b.x == null ? 300 : b.x;
  const y = b.y == null ? 210 : b.y;
  const w = b.w == null ? 50 : b.w;
  const h = b.h == null ? 52 : b.h;
  const zoom = b.zoom == null ? 1.5 : b.zoom;
  const s = Math.max(0.7, Math.min(1, Number(scale) || 1));
  const ins = wearInsets(wear);
  const vw = w * s;
  const vh = h * s;
  const left = x + (w - vw) / 2;
  const top = y + (h - vh);
  return {
    left: Math.round(left * zoom),
    top: Math.round((top - ins.top * s) * zoom),
    right: Math.round((left + vw + ins.right * s) * zoom),
    bottom: Math.round((y + h + ins.bottom * s) * zoom)
  };
}
module.exports={wearInsets,petBox};
