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
module.exports={wearInsets};
