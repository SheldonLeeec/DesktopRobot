/* ============================================================
 * 场景实现：只产出「道具 DOM + 关键帧」，不自己管调度
 * ------------------------------------------------------------
 * 坐标约定：ctx.x / ctx.y 是脚底中点在覆盖层里的 CSS 坐标。
 * .qc-bot 的基础变换是 scale(--peer-s)，原点在底边中点，
 * 所以关键帧的「静止帧」永远是 translate3d(0,0,0) scale(s)。
 * ============================================================ */
(function () {
  const Q = (window.__QC = window.__QC || {});
  const TAU = Math.PI * 2;

  function el(cls, css) {
    const n = document.createElement('span');
    n.className = cls;
    if (css) n.style.cssText = css;
    return n;
  }

  function portalProp(x, y, s) {
    const n = el('qc-peer-portal');
    n.style.left = x + 'px';
    n.style.top = (y - 26 * s) + 'px';
    n.style.setProperty('--portal-s', String(s));
    n.innerHTML =
      '<i class="ring r1"></i><i class="ring r2"></i><i class="ring r3"></i>' +
      '<i class="core"></i>' +
      '<i class="spark p1"></i><i class="spark p2"></i><i class="spark p3"></i>' +
      '<i class="spark p4"></i><i class="spark p5"></i><i class="spark p6"></i>';
    return n;
  }

  function doorProp(x, y, s) {
    const n = el('qc-peer-door');
    n.style.left = x + 'px';
    n.style.top = y + 'px';
    n.style.setProperty('--door-s', String(s));
    n.innerHTML = '<i class="frame"></i><i class="panel"></i><i class="knob"></i><i class="glow"></i>';
    return n;
  }

  function dustProp(x, y, s) {
    const n = el('qc-peer-dust');
    n.style.left = x + 'px';
    n.style.top = y + 'px';
    n.style.setProperty('--dust-s', String(s));
    let html = '';
    for (let i = 0; i < 7; i++) {
      const ang = (i / 7) * TAU + 0.4;
      const dx = Math.cos(ang) * (16 + (i % 3) * 9);
      const dy = -6 - Math.abs(Math.sin(ang)) * 14;
      html += '<i style="--i:' + i + ';--dx:' + dx.toFixed(0) + 'px;--dy:' + dy.toFixed(0) + 'px"></i>';
    }
    n.innerHTML = html;
    return n;
  }

  function rest(s) { return 'translate3d(0,0,0) scale(' + s + ')'; }

  /* 从最近的屏幕边进来。屏幕上沿不算：从天花板掉下来不像「走进来」 */
  /* 只从左右两侧走进来。
     最初按「最近的一条边」选，但桌宠基本都待在屏幕底部，
     离底边常常只有几十像素 —— 那点位移看起来不是走路，是从任务栏里冒出来。
     横向走过来才有「人从旁边过来」的感觉。 */
  function edgeStart(x, y, w, h) {
    const dl = x;
    const dr = w - x;
    return dl <= dr ? { x: -48, y: y, side: 'left' } : { x: w + 48, y: y, side: 'right' };
  }

  function cursorProp(x, y) {
    const n = el('qc-peer-cursor');
    n.style.left = (x + 34) + 'px';
    n.style.top = (y - 54) + 'px';
    n.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M4 2l15.5 8.2-6.9 1.9-3.1 7.1z" fill="#ffffff" stroke="#11151d" stroke-width="1.4" stroke-linejoin="round"/>' +
      '</svg>';
    return n;
  }

  function ringProp(x, y) {
    const n = el('qc-peer-ring');
    n.style.left = x + 'px';
    n.style.top = y + 'px';
    n.innerHTML = '<i></i><i></i><i></i>';
    return n;
  }

  const SCENES = {
    entrance_portal(ctx) {
      const s = ctx.scale;
      return {
        prop: portalProp(ctx.x, ctx.y, s),
        duration: 1600,
        keyframes: [
          { transform: 'translate3d(0,0,0) scale(' + (s * 0.12) + ') rotate(-18deg)', opacity: 0, filter: 'blur(4px)' },
          { transform: 'translate3d(0,0,0) scale(' + (s * 1.12) + ') rotate(3deg)', opacity: 1, filter: 'blur(0)', offset: 0.7 },
          { transform: rest(s), opacity: 1, filter: 'blur(0)' }
        ],
        reducedKeyframes: rest(s)
      };
    },

    entrance_door(ctx) {
      const s = ctx.scale;
      return {
        prop: doorProp(ctx.x, ctx.y, s),
        duration: 1900,
        keyframes: [
          { transform: 'translate3d(0,' + (-4 * s) + 'px,0) scale(' + (s * 0.55) + ')', opacity: 0 },
          { transform: 'translate3d(0,' + (-4 * s) + 'px,0) scale(' + (s * 0.96) + ')', opacity: 1, offset: 0.55 },
          { transform: 'translate3d(0,0,0) scale(' + (s * 1.04) + ')', opacity: 1, offset: 0.82 },
          { transform: rest(s), opacity: 1 }
        ],
        reducedKeyframes: rest(s)
      };
    },

    entrance_edge(ctx) {
      const s = ctx.scale;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const from = edgeStart(ctx.x, ctx.y, w, h);
      const steps = 10;
      const kf = [];
      for (let i = 0; i <= steps; i++) {
        const k = i / steps;
        const dx = (1 - k) * (from.x - ctx.x);
        const dy = (1 - k) * (from.y - ctx.y);
        const bob = Math.sin(k * TAU * 3) * 3.2 * s;
        kf.push({
          transform: 'translate3d(' + dx.toFixed(1) + 'px,' + (dy + bob).toFixed(1) + 'px,0) scale(' + s + ')',
          opacity: i === 0 ? 0 : 1,
          offset: k
        });
      }
      const dist = Math.hypot(from.x - ctx.x, from.y - ctx.y);
      return {
        prop: dustProp(ctx.x, ctx.y, s),
        /* 0.55px/ms ≈ 每秒 2.7 个身位，比小跑慢、比踱步快。
           下限 1100ms：太短的走路会像被弹出来。 */
        duration: Math.max(1100, Math.min(2600, dist / 0.55)),
        keyframes: kf,
        reducedKeyframes: rest(s),
        cleanup() { delete ctx.bot.dataset.walk; }
      };
    },

    entrance_fade(ctx) {
      const s = ctx.scale;
      return {
        duration: 260,
        keyframes: [
          { transform: rest(s), opacity: 0 },
          { transform: rest(s), opacity: 1 }
        ],
        reducedKeyframes: rest(s)
      };
    },

    exit_fade(ctx) {
      const s = ctx.scale;
      return {
        duration: 620,
        easing: 'ease-in',
        keyframes: [
          { transform: rest(s), opacity: 1 },
          { transform: 'translate3d(0,' + (14 * s) + 'px,0) scale(' + (s * 0.55) + ')', opacity: 0 }
        ],
        reducedKeyframes: 'translate3d(0,0,0) scale(' + s + ')'
      };
    },

    /* 双人：只做「自己这一半」，另一半由对方端的同名场景负责。
       共享特效（星芒/球）由调用方画在 world 层，不在这里。 */
    duo_wave(ctx) {
      const s = ctx.scale;
      return {
        duration: 1400,
        keyframes: [
          { transform: rest(s) },
          { transform: 'translate3d(0,' + (-6 * s) + 'px,0) scale(' + s + ')', offset: 0.25 },
          { transform: rest(s), offset: 0.5 },
          { transform: 'translate3d(0,' + (-6 * s) + 'px,0) scale(' + s + ')', offset: 0.75 },
          { transform: rest(s) }
        ],
        reducedKeyframes: rest(s)
      };
    },

    duo_highfive(ctx) {
      const s = ctx.scale;
      return {
        duration: 2200,
        keyframes: [
          { transform: rest(s) },
          { transform: 'translate3d(0,' + (-10 * s) + 'px,0) scale(' + (s * 1.04) + ')', offset: 0.22 },
          { transform: rest(s), offset: 0.46 },
          { transform: 'translate3d(0,' + (-4 * s) + 'px,0) scale(' + s + ')', offset: 0.62 },
          { transform: rest(s) }
        ],
        reducedKeyframes: rest(s)
      };
    },

    duo_passball(ctx) {
      const s = ctx.scale;
      return {
        duration: 2800,
        keyframes: [
          { transform: rest(s) },
          { transform: 'translate3d(0,0,0) scale(' + (s * 0.94) + ')', offset: 0.2 },
          { transform: 'translate3d(0,' + (-8 * s) + 'px,0) scale(' + (s * 1.06) + ')', offset: 0.55 },
          { transform: rest(s) }
        ],
        reducedKeyframes: rest(s)
      };
    },

    duo_dance(ctx) {
      const s = ctx.scale;
      const kf = [];
      for (let i = 0; i <= 8; i++) {
        const k = i / 8;
        const lift = Math.abs(Math.sin(k * TAU * 2)) * 6 * s;
        const tilt = Math.sin(k * TAU * 2) * 4;
        kf.push({
          transform: 'translate3d(0,' + (-lift).toFixed(1) + 'px,0) scale(' + s + ') rotate(' + tilt.toFixed(1) + 'deg)',
          offset: k
        });
      }
      return { duration: 3600, keyframes: kf, reducedKeyframes: rest(s) };
    },

    /* ---------------- L1 恶作剧：纯视觉，不碰系统 ---------------- */

    prank_fakecursor(ctx) {
      const s = ctx.scale;
      return {
        prop: cursorProp(ctx.x, ctx.y),
        duration: 1800,
        keyframes: [
          { transform: rest(s) },
          { transform: 'translate3d(0,' + (-9 * s) + 'px,0) scale(' + s + ')', offset: 0.16 },
          { transform: rest(s), offset: 0.3 },
          { transform: 'translate3d(0,' + (-6 * s) + 'px,0) scale(' + (s * 0.96) + ')', offset: 0.44 },
          { transform: rest(s), offset: 0.58 },
          { transform: rest(s), offset: 1 }
        ],
        reducedKeyframes: rest(s)
      };
    },

    prank_giant(ctx) {
      const s = ctx.scale;
      return {
        prop: ringProp(ctx.x, ctx.y),
        duration: 1800,
        keyframes: [
          { transform: rest(s) },
          { transform: 'translate3d(0,0,0) scale(' + (s * 3) + ')', offset: 0.18 },
          { transform: 'translate3d(0,' + (-8 * s) + 'px,0) scale(' + (s * 3.1) + ')', offset: 0.32 },
          { transform: 'translate3d(0,0,0) scale(' + (s * 2.92) + ')', offset: 0.46 },
          { transform: 'translate3d(0,' + (-8 * s) + 'px,0) scale(' + (s * 3.1) + ')', offset: 0.6 },
          { transform: 'translate3d(0,0,0) scale(' + (s * 2.92) + ')', offset: 0.74 },
          { transform: rest(s) }
        ],
        reducedKeyframes: rest(s)
      };
    },

    prank_runby(ctx) {
      const s = ctx.scale;
      const w = window.innerWidth;
      const far = ctx.x < w / 2 ? w * 0.62 : -w * 0.62;
      return {
        prop: dustProp(ctx.x, ctx.y, s),
        duration: 1600,
        keyframes: [
          { transform: rest(s) },
          { transform: 'translate3d(0,' + (-5 * s) + 'px,0) scale(' + s + ')', offset: 0.12 },
          { transform: 'translate3d(' + far.toFixed(0) + 'px,' + (-5 * s) + 'px,0) scale(' + s + ')', offset: 0.46 },
          { transform: 'translate3d(' + far.toFixed(0) + 'px,0,0) scale(' + s + ')', offset: 0.56 },
          { transform: rest(s) }
        ],
        reducedKeyframes: rest(s)
      };
    },

    prank_peek(ctx) {
      const s = ctx.scale;
      const w = window.innerWidth;
      const dir = ctx.x < w / 2 ? -1 : 1;
      return {
        duration: 1400,
        keyframes: [
          { transform: rest(s) },
          { transform: 'translate3d(' + (dir * 38) + 'px,' + (-4 * s) + 'px,0) scale(' + s + ')', offset: 0.18 },
          { transform: 'translate3d(' + (dir * 38) + 'px,0,0) scale(' + s + ')', offset: 0.34 },
          { transform: 'translate3d(' + (dir * 44) + 'px,' + (-3 * s) + 'px,0) scale(' + s + ')', offset: 0.5 },
          { transform: 'translate3d(' + (dir * 38) + 'px,0,0) scale(' + s + ')', offset: 0.66 },
          { transform: rest(s) }
        ],
        reducedKeyframes: rest(s)
      };
    }
  };


  // Bounded, character-scale vignettes. Props and actor share the same duration.
  function spectacle(ctx, kind, ms) {
    const s = ctx.scale || 1;
    const prop = el('qc-peer-spectacle ' + kind);
    const x = Math.max(80*s, Math.min(window.innerWidth-80*s,ctx.x));
    const y = Math.max(140*s, Math.min(window.innerHeight-12*s,ctx.y));
    prop.style.cssText = 'left:'+x+'px;top:'+y+'px;--s:'+s+';--ms:'+ms+'ms';
    prop.innerHTML = '<i class="halo"></i><i class="trail"></i><i class="symbol">'+
      ({comet:'✦',beam:'◇',bloom:'❀',gift:'🎁',constellation:'✧'}[kind])+'</i>'+
      Array.from({length:8},(_,i)=>'<i class="mote" style="--i:'+i+';--a:'+(i*45)+'deg"></i>').join('');
    const lift=Math.min(85*s,Math.max(0,ctx.y-65*s));
    const dx=ctx.x<window.innerWidth/2?Math.min(60*s,window.innerWidth-ctx.x-40*s):-Math.min(60*s,ctx.x-40*s);
    const frames = kind==='comet' ? [
      {transform:'translate('+dx+'px,'+(-lift)+'px) scale('+s*.6+') rotate(-16deg)',opacity:0},
      {transform:'translate(0,-12px) scale('+s+') rotate(4deg)',opacity:1,offset:.55},
      {transform:'translate(0,2px) scale('+s*1.05+','+s*.93+')',offset:.72},
      {transform:rest(s),opacity:1}
    ] : kind==='beam' ? [
      {transform:'scale('+s+',0.04)',opacity:0},
      {transform:'scale('+s+','+s+')',opacity:.6,offset:.48},
      {transform:'translateY(-5px) scale('+s+')',opacity:1,offset:.7},
      {transform:rest(s),opacity:1}
    ] : kind==='bloom' ? [
      {transform:'translateY(8px) scale('+s*.7+')',opacity:0},
      {transform:'translateY(-10px) scale('+s+')',opacity:1,offset:.55},
      {transform:'translateY(1px) scale('+s*1.04+','+s*.96+')',offset:.75},
      {transform:rest(s),opacity:1}
    ] : [
      {transform:rest(s)},
      {transform:'translateY(2px) scale('+s*1.03+','+s*.94+')',offset:.18},
      {transform:'translateY(-6px) scale('+s+') rotate(-5deg)',offset:.4},
      {transform:'translateY(-3px) scale('+s+') rotate(5deg)',offset:.65},
      {transform:rest(s)}
    ];
    return {prop,duration:ms,keyframes:frames,reducedKeyframes:rest(s)};
  }
  for(const [name,kind,ms] of [
    ['entrance_comet','comet',2200],['entrance_beam','beam',2000],['entrance_bloom','bloom',2400],
    ['duo_gift','gift',2800],['duo_constellation','constellation',3200]
  ]) SCENES[name]=ctx=>spectacle(ctx,kind,ms);

  Q.peerScenes = {
    build(name, ctx) {
      const fn = SCENES[name];
      if (!fn) return null;
      const built = fn(ctx);
      // 边缘走入时给机器人挂上走路姿态，收尾时由 cleanup 摘掉
      if (name === 'entrance_edge' && ctx.bot) ctx.bot.dataset.walk = '1';
      return built;
    },
    has(name) { return !!SCENES[name]; }
  };
})();
