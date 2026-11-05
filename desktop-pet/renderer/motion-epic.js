/* Seven character-scale vignettes. The native stage is a space budget, not an art scale.
   Props keep their aspect ratio; body and attached props share a single timeline. */
(() => {
  const Q = window.__QC;
  if (!Q || !Q.motion) return;

  const svg = (body, box) => '<svg viewBox="' + box + '" preserveAspectRatio="xMidYMid meet" width="100%" height="100%">' + body + '</svg>';
  const rep = (n, fn) => { let s = ''; for (let i = 0; i < n; i++) s += fn(i); return s; };
  const seed = (i, n, salt) => ((i * 37 + (salt || 0) * 17) % n);

  /* ---------------- 火箭 ---------------- */
  const rocket = {
    name: '火箭升空', tier: 'epic', ms: 9000, fallback: 'space',
    pose: 'rocket', expression: 'wonder', effect: 'stars',
    line: '倒计时结束，出发！', sayMs: 1000,
    stage: { mode: 'max' },
    scene: () => ({
      back:
        '<span class="sky"></span>' +
        '<span class="stars">' + rep(12, (i) =>
          `<i style="--x:${seed(i, 88, 1)}%;--y:${seed(i, 62, 2)}%;--d:${(i % 5) * 420}ms;--s:${1 + (i % 3)}px"></i>`) + '</span>' +
        '<span class="ground"></span>' +
        '<span class="clouds">' + rep(3, (i) =>
          `<i style="--x:${18 + i * 26}%;--y:${12 + i * 9}%;--s:${.7 + i * .22};--d:${i * 260}ms"></i>`) + '</span>',
      front:
        '<span class="rig"><span class="booster">' + svg(
          '<path d="M17 33 5 48v12l17-6M47 33l12 15v12l-17-6" fill="#ec8b74" stroke="#ffe0be" stroke-width="1"/>' +
          '<path d="M16 50h32l-3 11H19Z" fill="#ccd9e6"/><path d="M20 51h9v7h-7Z" fill="#f4f8fa"/>' +
          '<path d="M19 55h26v6H19Z" fill="#6c87a8"/><path d="M14 28h5v24h-5ZM45 28h5v24h-5Z" fill="#f2c08a"/>' +
          '<path d="M8 45V27l4-9 4 9v18M48 45V27l4-9 4 9v18" fill="#e1eaf2" stroke="#a8bbd1"/>', '0 0 64 65') +
        '</span><i class="flame"></i><span class="chute">' + svg(
          '<path d="M5 35 48 73 91 35M26 35 48 73 70 35" fill="none" stroke="#e5d9c8" stroke-width="1.2"/>' +
          '<path d="M5 35Q11 3 48 3T91 35Q81 29 70 35Q59 29 48 35Q37 29 26 35Q15 29 5 35Z" fill="#f3a48b" stroke="#ffe2bf" stroke-width="1"/>' +
          '<path d="M26 35Q29 9 48 3Q67 9 70 35Q59 29 48 35Q37 29 26 35Z" fill="#ffe5bb"/>' +
          '<path d="M48 4v30" stroke="#df997d" fill="none"/>', '0 0 96 76') + '</span></span>' +
        '<span class="dust">' + rep(8, (i) =>
          `<i style="--i:${i}"></i>`) + '</span>' +
        '<span class="count"><b>3</b><b>2</b><b>1</b></span>'
    })
  };

  /* ---------------- 暴雨 ---------------- */
  const storm = {
    name: '暴雨', tier: 'epic', ms: 6000, fallback: 'rain',
    pose: 'sway', expression: 'determined', effect: 'rain',
    line: '云压下来了，快躲到伞下。', sayMs: 1200,
    stage: { mode: 'fit', want: 220 },
    scene: () => ({
      back:
        '<span class="sky"></span>' +
        '<span class="clouds">' + rep(5, (i) =>
          `<i class="c${i}" style="--i:${i};--x:${[-8, 24, 56, 8, 62][i]}%;--y:${[2, -6, 0, 20, 16][i]}%;--s:${[1.5, 1.1, 1.7, .8, 1.05][i]};--d:${i * 180}ms"></i>`) + '</span>',
      front:
        '<span class="rain far" data-n="12">' + rep(12, (i) =>
          `<i style="--x:${seed(i, 100, 3)}%;--d:${(i % 6) * 130}ms;--dur:${1.5 + (i % 3) * .2}s;--h:${12 + (i % 4) * 3}px;--w:1px"></i>`) + '</span>' +
        '<span class="rain mid">' + rep(10, (i) =>
          `<i style="--x:${seed(i + 4, 100, 5)}%;--d:${(i % 5) * 110}ms;--dur:${.95 + (i % 3) * .12}s;--h:${18 + (i % 3) * 4}px;--w:1.5px"></i>`) + '</span>' +
        '<span class="rain near">' + rep(6, (i) =>
          `<i style="--x:${seed(i + 9, 100, 7)}%;--d:${(i % 4) * 90}ms;--dur:.62s;--h:${26 + (i % 3) * 6}px;--w:2.5px"></i>`) + '</span>' +
        '<span class="shelter">' + svg('<path d="M45 32l23 35q5 8 10 1" fill="none" stroke="#b6d9df" stroke-width="2.2" stroke-linecap="round"/><path d="M3 36Q10 5 45 5T87 36Q77 29 66 36Q55 29 45 36Q34 29 24 36Q13 29 3 36Z" fill="#7fc9c7" stroke="#c6eee1" stroke-width="1"/><path d="M24 36Q27 11 45 5Q63 11 66 36Q55 29 45 36Q34 29 24 36Z" fill="#b6e2d5"/>', '0 0 90 78') + '</span>' +
        '<span class="flash"></span>' +
        '<span class="ripple r1"></span><span class="ripple r2"></span>' +
        '<span class="leaves">' + rep(4, (i) =>
          `<i style="--d:${400 + i * 620}ms;--y:${18 + i * 16}%"></i>`) + '</span>'
    })
  };

  /* ---------------- 地底探险 ---------------- */
  const mine = {
    name: '地底探险', tier: 'epic', ms: 7000, fallback: 'stretch',
    pose: 'dig', expression: 'curious', effect: 'glint',
    line: '地下会藏着什么呢？', sayMs: 1200,
    stage: { mode: 'fit', want: 260 },
    scene: () => ({
      back:
        '<span class="ground"></span>' +
        '<span class="crack">' + rep(3, (i) => `<i style="--i:${i}"></i>`) + '</span>' +
        '<span class="hole"></span>',
      front:
        '<span class="tool">' + svg('<path d="M9 3h10v8q-5 7-10 0Z" fill="none" stroke="#bd9769" stroke-width="3"/><path d="M14 13v22" stroke="#cead7d" stroke-width="3"/><path d="M6 32h16v10l-8 6-8-6Z" fill="#bfd3dd" stroke="#8da8bc"/><path d="M14 34v10" stroke="#e9f2f7"/>', '0 0 27 49') + '</span>' +
        '<span class="treasure">' + svg('<path d="m12 1 11 9-4 13-7 4-9-6L1 9Z" fill="#6edbc6" stroke="#c5fff0"/><path d="M1 9h22L12 27 6 9l6-8 6 8-6 18" fill="none" stroke="#d7fff0" stroke-width=".8"/><path d="M2 9 12 1 6 9Z" fill="#f2fff8"/>', '0 0 24 28') + '</span>' +
        '<span class="clods">' + rep(8, (i) => `<i style="--i:${i}"></i>`) + '</span>' +
        '<span class="dust">' + rep(8, (i) => `<i style="--i:${i}"></i>`) + '</span>'
    })
  };

  /* ---------------- 流星许愿 ---------------- */
  const meteor = {
    name: '流星许愿', tier: 'epic', ms: 7000, fallback: 'magic',
    pose: 'wish', expression: 'wish', effect: 'stars',
    line: '看到流星，替我许个愿吧。', sayMs: 900,
    stage: { mode: 'max' },
    scene: () => ({
      back:
        '<span class="sky"></span>' +
        '<span class="milky"></span><span class="moon">' + svg('<path d="M22 2a14 14 0 1 0 6 22A15 15 0 0 1 22 2Z" fill="#ffe7b1"/>', '0 0 32 32') + '</span>' +
        '<span class="stars">' + rep(16, (i) =>
          `<i style="--x:${seed(i, 96, 2)}%;--y:${seed(i, 70, 4)}%;--d:${(i % 7) * 320}ms;--s:${1 + (i % 3)}px"></i>`) + '</span>',
      front:
        '<span class="showers">' + rep(4, (i) =>
          `<i style="--x:${16 + i * 14}%;--y:${-6 + i * 4}%;--d:${1500 + i * 700}ms"></i>`) + '</span>' +
        '<span class="wish"></span>' +
        '<span class="burst">' + rep(10, (i) => `<i style="--a:${i * 36}deg;--d:${5700 + (i % 3) * 40}ms"></i>`) + '</span>'
    })
  };

  /* ---------------- 深海下潜 ---------------- */
  const deepsea = {
    name: '深海下潜', tier: 'epic', ms: 8000, fallback: 'dive',
    pose: 'float', expression: 'wonder', effect: 'bubbles',
    line: '咕噜——这里比想象中安静。', sayMs: 1200,
    stage: { mode: 'fit', want: 300 },
    scene: () => ({
      back:
        '<span class="water"></span>' +
        '<span class="surface"></span>' +
        '<span class="beams">' + rep(2, (i) => `<i style="--i:${i}"></i>`) + '</span>' +
        '<span class="caustics">' + rep(2, (i) => `<i style="--i:${i}"></i>`) + '</span>' +
        '<span class="jelly"><i class="cap"></i>' + rep(4, (i) => `<i class="tent" style="--i:${i}"></i>`) + '</span>' +
        '<span class="fish">' + rep(5, (i) =>
          `<i style="--y:${12 + (i % 5) * 14}%;--d:${2400 + i * 420}ms;--s:${.7 + (i % 3) * .25}">` +
          svg('<path d="M2 6c5-6 12-6 17 0-5 6-12 6-17 0Z" fill="#9fd6e8" opacity=".55"/><path d="M2 6 0 1v10Z" fill="#9fd6e8" opacity=".55"/>', '0 0 20 12') +
          '</i>') + '</span>',
      front:
        '<span class="bubbles">' + rep(14, (i) =>
          `<i style="--x:${seed(i, 92, 6)}%;--d:${(i % 7) * 420}ms;--s:${2 + (i % 4)}px"></i>`) + '</span>'
    })
  };

  /* ---------------- 极光雪原 ---------------- */
  const aurora = {
    name: '极光雪原', tier: 'epic', ms: 8000, fallback: 'light',
    pose: 'hug', expression: 'smile', effect: 'fireflies',
    line: '抬头看，天在发光。', sayMs: 1200,
    stage: { mode: 'max' },
    scene: () => ({
      back:
        '<span class="sky"></span>' +
        rep(3, (i) => '<span class="aurora a' + (i + 1) + '">' + svg(
          '<path d="M-10 30C20 75 35 5 65 34S110 70 130 35S160 2 190 38" fill="none" stroke="' + ['#77edbe','#91d3ff','#c2a9f3'][i] + '" stroke-width="13" opacity=".45"/>' +
          '<path d="M-10 30C20 75 35 5 65 34S110 70 130 35S160 2 190 38" fill="none" stroke="#d0fff3" stroke-width="1.5" opacity=".5"/>', '0 0 180 90') + '</span>') +
        '<span class="mtn">' + svg('<path d="M0 40 18 14 33 32 52 8 72 30 86 18 100 40Z" fill="#0b1430"/>', '0 0 100 40') + '</span>' +
        '<span class="mtn near">' + svg('<path d="M0 40 26 20 46 36 70 22 100 40Z" fill="#131f42"/>', '0 0 100 40') + '</span>' +
        '<span class="snowfield"></span>',
      front:
        '<span class="flakes">' + rep(24, (i) =>
          `<i class="f${i % 3}" style="--x:${seed(i, 98, 8)}%;--d:${(i % 9) * 320}ms"></i>`) + '</span>' +
        '<span class="breath b1"></span><span class="breath b2"></span>'
    })
  };

  /* ---------------- 烟花庆典 ---------------- */
  const fireworks = {
    name: '烟花庆典', tier: 'epic', ms: 8000, fallback: 'dance',
    pose: 'cheer', expression: 'happy', effect: 'stars',
    line: '为今天的小小进步，放一场烟花。', sayMs: 1000,
    stage: { mode: 'max' },
    scene: () => ({
      back:
        '<span class="sky"></span>' +
        '<span class="stars">' + rep(8, (i) =>
          `<i style="--x:${seed(i, 94, 9)}%;--y:${seed(i, 46, 10)}%;--d:${(i % 4) * 400}ms"></i>`) + '</span>' +
        '<span class="city">' + svg(
          '<path d="M0 60V38h9v22M13 60V30h11v30M28 60V42h8v18M40 60V24h12v36M56 60V36h9v24M69 60V28h12v32M85 60V40h15v20Z" fill="#0a1226"/>' +
          '<g fill="#ffd98a" opacity=".55"><rect x="15" y="34" width="2" height="3"/><rect x="21" y="34" width="2" height="3"/><rect x="43" y="30" width="2" height="3"/><rect x="49" y="30" width="2" height="3"/><rect x="72" y="34" width="2" height="3"/><rect x="78" y="40" width="2" height="3"/><rect x="90" y="46" width="2" height="3"/></g>',
          '0 0 100 60') + '</span>',
      front:
        rep(3, (i) => `<span class="shot s${i}"><i class="trail"></i><span class="peony">` +
          rep(12, (k) => `<i style="--a:${k * 30}deg"></i>`) + '</span></span>') +

        '<span class="heart">' + rep(8, (i) => `<i style="--a:${i * 45}deg"></i>`) + '<b>♥</b></span>'
    })
  };

  /* ---------------- 雨后彩虹 ---------------- */
  const rainbowArc = (() => {
    const cols = ['#ff9d8a', '#ffbe79', '#ffe08a', '#a9e5a0', '#8fd8e8', '#9fb8f0', '#c8a8e8'];
    return rep(7, (i) => {
      const r = 88 - i * 5;
      return `<path d="M${95 - r} 104A${r} ${r} 0 0 1 ${95 + r} 104" fill="none" stroke="${cols[i]}" stroke-width="5.4" stroke-linecap="round" opacity=".92"/>`;
    });
  })();

  const rainbow = {
    name: '雨后彩虹', tier: 'epic', ms: 6500, fallback: 'light',
    pose: 'gaze', expression: 'wonder', effect: 'stars',
    line: '雨停了，抬头看。', sayMs: 1100,
    stage: { mode: 'max' },
    scene: () => ({
      back:
        '<span class="sky"></span>' +
        '<span class="sun"></span>' +
        '<span class="clouds">' + rep(4, (i) =>
          `<i class="c${i}" style="--i:${i};--x:${[7, 31, 57, 79][i]}%;--y:${[7, -1, 11, 3][i]}%;--s:${[1.15, .85, 1.3, .95][i]};--d:${i * 150}ms"></i>`) + '</span>' +
        '<span class="drizzle">' + rep(4, (i) =>
          `<i style="--x:${seed(i, 84, 3) + 6}%;--d:${i * 140}ms"></i>`) + '</span>' +
        '<span class="bow">' + svg(rainbowArc, '0 0 190 108') + '</span>' +
        '<span class="puddle"></span>',
      front:
        '<span class="glints">' + rep(5, (i) =>
          `<i style="--x:${[26, 42, 55, 68, 82][i]}%;--y:${[56, 34, 24, 34, 56][i]}%;--d:${3400 + i * 110}ms;--s:${2 + (i % 3)}px"></i>`) + '</span>' +
        '<span class="drips">' + rep(3, (i) =>
          `<i style="--x:${[20, 54, 76][i]}%;--d:${260 + i * 380}ms"></i>`) + '</span>'
    })
  };

  /* ---------------- 纸飞机 ---------------- */
  const paperplane = {
    name: '纸飞机', tier: 'epic', ms: 6000, fallback: 'scout',
    pose: 'throw', expression: 'happy', effect: 'stars',
    line: '折好了——飞吧！', sayMs: 900,
    stage: { mode: 'fit', want: 240 },
    scene: () => ({
      back:
        '<span class="sky"></span>' +
        '<span class="clouds">' + rep(2, (i) =>
          `<i style="--x:${[16, 73][i]}%;--y:${[24, 15][i]}%;--s:${[1, .72][i]}"></i>`) + '</span>' +
        '<span class="breeze">' + rep(3, (i) =>
          `<i style="--i:${i};--y:${[32, 50, 66][i]}%"></i>`) + '</span>' +
        '<span class="swirls"><i class="w0"></i><i class="w1"></i></span>' +
        '<span class="puffs">' + rep(6, (i) =>
          `<i style="--x:${[50, 61, 68, 60, 48, 41][i]}%;--y:${[64, 48, 30, 17, 27, 42][i]}%;--d:${1000 + i * 260}ms"></i>`) + '</span>' +
        '<span class="birds">' + rep(3, (i) =>
          `<i style="--i:${i};--y:${[26, 35, 45][i]}%"></i>`) + '</span>' +
        '<span class="hill"></span>',
      front:
        '<span class="plane">' + svg('<path d="M2 12 30 2 18 22 13 15Z" fill="#f7fbff" stroke="#b9cfe6" stroke-width="1"/><path d="M30 2 13 15 12 24 17 20Z" fill="#dfeaf7"/><path d="M30 2 13 15" stroke="#9fbad6" stroke-width=".8"/>', '0 0 32 26') + '</span>' +
        '<span class="specks">' + rep(4, (i) =>
          `<i style="--x:${[36, 64, 72, 44][i]}%;--y:${[50, 26, 54, 70][i]}%;--d:${1500 + i * 520}ms"></i>`) + '</span>'
    })
  };

  /* ---------------- 生日蛋糕 ---------------- */
  const CAKE = '<ellipse cx="48" cy="80" rx="40" ry="6" fill="#c08fb0" opacity=".45"/>' +
    '<path d="M14 78V48q0-6 6-6h56q6 0 6 6v30Z" fill="#eec2a4"/>' +
    '<path d="M14 52q6 5 12 0 6-5 12 0 6 5 12 0 6-5 12 0 6 5 12 0 6-5 12 0v-6q0-6-6-6H20q-6 0-6 6Z" fill="#fff6ec"/>' +
    '<path d="M24 46V26q0-5 5-5h38q5 0 5 5v20Z" fill="#e8a98f"/>' +
    '<path d="M24 28q5 5 10 0 5-5 10 0 5 5 10 0 5-5 10 0 5 5 10 0v-4q0-5-5-5H29q-5 0-5 5Z" fill="#ffe6d6"/>' +
    '<g fill="#e58fa2"><circle cx="30" cy="62" r="1.6"/><circle cx="48" cy="68" r="1.6"/><circle cx="66" cy="60" r="1.6"/><circle cx="40" cy="58" r="1.3"/><circle cx="58" cy="64" r="1.3"/></g>' +
    '<g fill="#a9dcc4"><circle cx="38" cy="70" r="1.4"/><circle cx="56" cy="58" r="1.4"/><circle cx="72" cy="68" r="1.2"/></g>' +
    '<g fill="#ffd98a"><rect x="34" y="12" width="4" height="14" rx="1.6"/><rect x="46" y="9" width="4" height="17" rx="1.6"/><rect x="58" y="13" width="4" height="13" rx="1.6"/></g>' +
    '<g stroke="#7b5a4e" stroke-width="1"><path d="M36 12v-3M48 9V6M60 13v-3"/></g>';

  const birthday = {
    name: '生日蛋糕', tier: 'epic', ms: 7500, fallback: 'sweet',
    pose: 'blow', expression: 'happy', effect: 'glint',
    line: '今天也值得庆祝一下。', sayMs: 1100,
    stage: { mode: 'fit', want: 210 },
    scene: () => ({
      back:
        '<span class="warm"></span>' +
        '<span class="table"></span>',
      front:
        '<span class="cake">' + svg(CAKE, '0 0 96 86') + '</span>' +
        '<span class="flames"><i class="f0"></i><i class="f1"></i><i class="f2"></i></span>' +
        '<span class="smoke">' + rep(3, (i) => `<i class="m${i}"></i>`) + '</span>' +
        '<span class="confetti">' + rep(12, (i) =>
          `<i style="--a:${i * 30}deg;--r:${26 + (i % 4) * 10}px;--s:${2 + (i % 3)}px;--d:${(i % 4) * 90}ms"></i>`) + '</span>' +
        '<span class="sparks">' + rep(4, (i) =>
          `<i style="--x:${[27, 41, 60, 74][i]}%;--y:${[58, 40, 38, 56][i]}%;--d:${2800 + i * 760}ms"></i>`) + '</span>'
    })
  };

  /* ---------------- 热可可 ---------------- */
  const CUP = '<ellipse cx="27" cy="42" rx="24" ry="4" fill="#4a2f2255"/>' +
    '<path d="M6 14h36v14a18 18 0 0 1-36 0Z" fill="#f4e3cf"/>' +
    '<path d="M6 14h36v5H6Z" fill="#fff8ef"/>' +
    '<path d="M42 18h6a7 7 0 0 1 0 14h-6" fill="none" stroke="#f4e3cf" stroke-width="4"/>' +
    '<ellipse cx="24" cy="15" rx="16" ry="4" fill="#7a4a33"/>' +
    '<g fill="#fff6ea"><rect x="15" y="12" width="6" height="4" rx="1.4"/><rect x="25" y="14" width="5" height="3.4" rx="1.2"/></g>' +
    '<path d="M14 26h20" stroke="#e8d2bb" stroke-width="2" stroke-linecap="round"/>';

  const cocoa = {
    name: '热可可', tier: 'epic', ms: 7000, fallback: 'read',
    pose: 'sip', expression: 'smile', effect: 'fireflies',
    line: '先喝口热的，再继续。', sayMs: 1100,
    stage: { mode: 'fit', want: 190 },
    scene: () => ({
      back:
        '<span class="warm"></span>' +
        '<span class="lamp"></span>' +
        '<span class="table"></span>',
      front:
        '<span class="cup">' + svg(CUP, '0 0 54 46') + '</span>' +
        '<span class="steam">' + rep(3, (i) => `<i style="--i:${i}"></i>`) + '</span>' +
        '<span class="hearts">' + rep(3, (i) => `<i style="--i:${i}"></i>`) + '</span>'
    })
  };

  /* ---------------- 樱花飘落 ---------------- */
  const blossom = (x, y) => rep(5, (k) => {
    const a = k * Math.PI * 2 / 5;
    return `<circle cx="${(x + Math.cos(a) * 4.4).toFixed(1)}" cy="${(y + Math.sin(a) * 4.4).toFixed(1)}" r="3.4" fill="#ffd7e4"/>`;
  }) + `<circle cx="${x}" cy="${y}" r="1.8" fill="#ffb6cb"/>`;

  const BRANCH = '<path d="M-4 6C18 10 34 22 58 24S96 18 122 30" fill="none" stroke="#c79c86" stroke-width="5" stroke-linecap="round"/>' +
    '<path d="M30 16C34 32 44 40 60 46M78 22C82 36 92 42 106 46" fill="none" stroke="#c79c86" stroke-width="3" stroke-linecap="round"/>' +
    blossom(28, 16) + blossom(58, 24) + blossom(98, 32) + blossom(46, 46);

  const sakura = {
    name: '樱花飘落', tier: 'epic', ms: 7500, fallback: 'bloom',
    pose: 'catch', expression: 'smile', effect: 'petals',
    line: '春天落在手心里了。', sayMs: 1100,
    stage: { mode: 'max' },
    scene: () => ({
      back:
        '<span class="sky"></span>' +
        '<span class="hill"></span>' +
        '<span class="branch">' + svg(BRANCH, '0 0 120 100') + '</span>' +
        '<span class="petals">' + rep(20, (i) =>
          `<i style="--x:${(i * 53) % 90 + 5}%;--s:${5 + (i % 3)}px;--d:${i * 430}ms;--dur:${5.2 + (i % 4) * .7}s"></i>`) + '</span>',
      front:
        '<span class="near">' + rep(7, (i) =>
          `<i style="--x:${(i * 41) % 88 + 8}%;--s:${7 + (i % 2) * 2}px;--d:${900 + i * 1100}ms;--dur:${6 + (i % 3)}s"></i>`) + '</span>' +
        '<span class="ground-petals">' + rep(4, (i) =>
          `<i style="--x:${[26, 40, 62, 78][i]}%;--s:${4 + (i % 2)}px"></i>`) + '</span>' +
        '<span class="one">' + svg('<path d="M7 1C11 4 11 9 7 13 3 9 3 4 7 1Z" fill="#ffc6d9"/><path d="M7 3v8" stroke="#ff9fbb" stroke-width=".7"/>', '0 0 14 14') + '</span>' +
        '<span class="puff">' + rep(3, (i) => `<i style="--i:${i}"></i>`) + '</span>' +
        '<span class="specks">' + rep(3, (i) =>
          `<i style="--x:${[30, 62, 76][i]}%;--y:${[38, 28, 52][i]}%;--d:${2400 + i * 900}ms"></i>`) + '</span>'
    })
  };

  Q.motion.define({ rocket, storm, mine, meteor, deepsea, aurora, fireworks, rainbow, paperplane, birthday, cocoa, sakura }, `
    /* All scenes share the robot's ground plane (y=52) and centre (x=25).
       Scene dimensions stay in character units, independent of native window size. */
    .qc-bot[data-tier="epic"]{--scene-w:min(232px,calc(50px + 2 * min(var(--stage-l,90px),var(--stage-r,90px))));--scene-h:min(380px,calc(var(--stage-h,210px) + 52px));--flight:max(12px,calc(var(--scene-h) - 148px));}
    .qc-epic[data-id]{left:calc(25px - var(--scene-w) / 2);top:auto;bottom:-8px;width:var(--scene-w);height:calc(var(--scene-h) + 8px);overflow:hidden;font-size:0;line-height:0;animation:ep-envelope var(--act-ms) linear both;}
    .qc-epic span{position:absolute;}
    .qc-epic .stars,.qc-epic .clouds,.qc-epic .count,.qc-epic .dust,.qc-epic .rain,.qc-epic .leaves,.qc-epic .crack,.qc-epic .clods,.qc-epic .showers,.qc-epic .bubbles,.qc-epic .beams,.qc-epic .caustics,.qc-epic .fish,.qc-epic .flakes,
    .qc-epic .flames,.qc-epic .smoke,.qc-epic .confetti,.qc-epic .sparks,.qc-epic .steam,.qc-epic .hearts,
    .qc-epic .petals,.qc-epic .near,.qc-epic .ground-petals,.qc-epic .drizzle,.qc-epic .glints,.qc-epic .drips,
    .qc-epic .breeze,.qc-epic .swirls,.qc-epic .birds,.qc-epic .puffs{inset:0;}
    .qc-bot[data-tier="epic"] .qc-bot-head,.qc-bot[data-tier="epic"] .qc-bot-prop{animation:none;}
    .qc-bot[data-tier="epic"] .qc-bot-body{transition:none;}
    .qc-bot[data-preparing] *, .qc-bot[data-preparing] *::before,.qc-bot[data-preparing] *::after{animation-play-state:paused!important;}
    @keyframes ep-envelope{0%{opacity:0}6%,90%{opacity:1}100%{opacity:0}}
    .qc-epic .sky,.qc-epic .water{inset:0;background:radial-gradient(ellipse at 50% 55%,#45608733 0%,#47608b18 35%,transparent 70%);}
    .qc-epic .stars i{left:calc(10% + var(--x) * .8);top:calc(8% + var(--y) * .8);width:var(--s,2px);height:var(--s,2px);border-radius:50%;background:#e2edff;box-shadow:0 0 5px #b6d6ff;animation:ep-twinkle 2s ease-in-out var(--d,0ms) infinite alternate;}
    @keyframes ep-twinkle{from{opacity:.25;transform:scale(.7)}to{opacity:.85;transform:scale(1.1)}}
    .qc-epic .ground{left:18%;right:18%;bottom:4px;height:10px;border-radius:50%;background:radial-gradient(ellipse,#7585ae55,transparent 70%);}
    .qc-epic svg{display:block;overflow:visible;}

    /* Rocket and pilot use precisely the same clock, easing and ground pivot.
       The booster disappears at separation; the parachute opens on that carrier. */
    .qc-epic[data-id="rocket"] .rig{left:calc(50% - 25px);bottom:8px;width:50px;height:52px;transform-origin:50% 100%;animation:ep-rise var(--act-ms) linear both;}
    .qc-bot[data-pose="rocket"] .qc-bot-body{animation:ep-rise var(--act-ms) linear both;}
    @keyframes ep-rise{
      0%,17%{transform:none}20%{transform:translateY(2px) scale(1.04,.94);animation-timing-function:cubic-bezier(.55,0,.8,.4)}
      42%{transform:translateY(calc(-1 * var(--flight)));animation-timing-function:ease-out}
      49%{transform:translateY(calc(-1 * var(--flight) - 6px))}
      55%{transform:translateY(calc(-1 * var(--flight))) rotate(-3deg);animation-timing-function:ease-in-out}
      66%{transform:translate(8px,calc(-.68 * var(--flight))) rotate(4deg);animation-timing-function:ease-in-out}
      77%{transform:translate(-6px,calc(-.32 * var(--flight))) rotate(-3deg);animation-timing-function:ease-in-out}
      87%{transform:none}90%{transform:translateY(1px) scale(1.06,.92)}94%{transform:scale(.98,1.03)}100%{transform:none}}
    .qc-epic[data-id="rocket"] .booster{left:-7px;bottom:-4px;width:64px;height:65px;animation:ep-booster var(--act-ms) linear both;filter:drop-shadow(0 2px 3px #15223b55);}
    @keyframes ep-booster{0%{opacity:0;transform:translateY(12px)}7%,40%{opacity:1;transform:none}46%,100%{opacity:0;transform:translateY(30px) rotate(12deg)}}
    .qc-epic[data-id="rocket"] .flame{left:15px;bottom:-24px;width:20px;height:27px;transform-origin:50% 0;border-radius:0 0 60% 60%;background:radial-gradient(ellipse at 50% 0,#fff8df 15%,#ffd36a 38%,#ff8c53 62%,transparent 74%);animation:ep-flame var(--act-ms) linear both;}
    @keyframes ep-flame{0%,18%{opacity:0;transform:scaleY(.2)}22%{opacity:1;transform:scaleY(.7)}28%{transform:scaleY(1.2)}31%{transform:scaleY(.9)}36%{transform:scaleY(1.4)}40%{opacity:1}44%,100%{opacity:0}}
    .qc-epic[data-id="rocket"] .chute{left:-23px;bottom:32px;width:96px;height:76px;transform-origin:50% 100%;animation:ep-chute var(--act-ms) ease-in-out both;filter:drop-shadow(0 2px 3px #14243a33);}
    @keyframes ep-chute{0%,45%{opacity:0;transform:scale(.15,.08)}49%{opacity:1;transform:scale(.75,.7)}54%,86%{opacity:1;transform:scale(1)}90%{opacity:1;transform:translate(12px,10px) rotate(14deg) scale(.9,.65)}98%,100%{opacity:0;transform:translate(30px,38px) rotate(28deg) scale(.7,.08)}}
    .qc-epic[data-id="rocket"] .count b{left:calc(50% - 14px);bottom:85px;width:28px;height:28px;font:600 23px/28px system-ui;color:#ffe3a1;text-align:center;animation:ep-count var(--act-ms) linear both;}
    .qc-epic[data-id="rocket"] .count b:nth-child(2){animation-name:ep-count-two}
    .qc-epic[data-id="rocket"] .count b:nth-child(3){animation-name:ep-count-one}
    @keyframes ep-count{0%,6%{opacity:0;transform:translateY(4px) scale(.8)}2%,4%{opacity:1;transform:none}7%,100%{opacity:0}}
    @keyframes ep-count-two{0%,6%,12%,100%{opacity:0;transform:translateY(4px) scale(.8)}8%,10%{opacity:1;transform:none}}
    @keyframes ep-count-one{0%,12%,18%,100%{opacity:0;transform:translateY(4px) scale(.8)}14%,16%{opacity:1;transform:none}}
    .qc-epic[data-id="rocket"] .clouds i{left:var(--x);top:var(--y);width:42px;height:16px;border-radius:50%;background:#bdcfe522;filter:blur(3px);animation:ep-cloud-pass var(--act-ms) linear both;}
    @keyframes ep-cloud-pass{0%,20%{opacity:0;transform:translateY(-10px)}30%{opacity:1}60%,100%{opacity:0;transform:translateY(90px)}}
    .qc-epic .dust i,.qc-epic .clods i{left:50%;bottom:10px;width:5px;height:4px;background:#d3c0a3;border-radius:50%;animation:ep-dust var(--act-ms) ease-out both;--dx:calc((var(--i) - 3.5) * 12px);}
    @keyframes ep-dust{0%,86%{opacity:0;transform:translate(0,0) scale(.5)}89%{opacity:.65;transform:translate(calc(var(--dx) * .6),-7px)}100%{opacity:0;transform:translate(var(--dx),0) scale(.2)}}

    /* A cloud bank gathers first, then rain arrives above a real shelter. */
    .qc-epic[data-id="storm"] .sky{background:radial-gradient(ellipse at 50% 38%,#7593b744,transparent 68%);}
    .qc-epic[data-id="storm"] .clouds i{left:calc(50% - 76px + var(--i) * 25px);top:22px;width:68px;height:30px;border-radius:50%;background:linear-gradient(#8395b4,#4a5d7b);box-shadow:inset 0 2px 2px #ffffff25,0 6px 8px #23395722;animation:ep-cloud-gather var(--act-ms) ease-in-out both;}
    .qc-epic[data-id="storm"] .clouds i::before{content:"";position:absolute;left:12px;top:-10px;width:36px;height:28px;border-radius:50%;background:inherit;}
    @keyframes ep-cloud-gather{0%{opacity:0;transform:translateX(calc((var(--i) - 2) * 20px)) scale(.6)}18%,73%{opacity:.95;transform:translateY(calc(var(--i) * 2px))}100%{opacity:0;transform:translateX(calc((var(--i) - 2) * 30px)) scale(.8)}}
    .qc-epic[data-id="storm"] .rain{inset:52px 18px 10px;animation:ep-rain-envelope var(--act-ms) linear both;mask-image:linear-gradient(#000, #000 65%,transparent);}
    @keyframes ep-rain-envelope{0%,18%{opacity:0}27%,67%{opacity:.7}82%,100%{opacity:0}}
    .qc-epic[data-id="storm"] .rain i{left:var(--x);top:-32px;width:var(--w);height:var(--h);border-radius:2px;background:linear-gradient(transparent,#c0e3ff);animation:ep-drop var(--dur) linear var(--d) infinite;}
    @keyframes ep-drop{from{transform:translate(0,0)}to{transform:translate(-14px,var(--scene-h))}}
    .qc-epic[data-id="storm"] .rain.near{opacity:.45;clip-path:polygon(0 0,100% 0,100% 100%,80% 100%,72% 65%,28% 65%,20% 100%,0 100%);}
    .qc-epic[data-id="storm"] .shelter{left:calc(50% - 45px);bottom:24px;width:90px;height:78px;transform-origin:50% 90%;animation:ep-shelter var(--act-ms) ease-in-out both;filter:drop-shadow(0 2px 3px #162d4b33);}
    @keyframes ep-shelter{0%,9%{opacity:0;transform:scale(.2,.8) rotate(12deg)}19%,35%{opacity:1;transform:rotate(-4deg)}52%{transform:rotate(4deg)}70%{opacity:1;transform:rotate(-2deg)}88%,100%{opacity:0;transform:scale(.15,.85) rotate(12deg)}}
    .qc-bot[data-performance="storm"] .qc-bot-prop{opacity:0;}
    .qc-epic[data-id="storm"] .flash{left:40%;top:48px;width:12px;height:30px;clip-path:polygon(35% 0,100% 0,60% 40%,100% 40%,5% 100%,35% 55%,0 55%);background:#ffe2a2;animation:ep-flash var(--act-ms) linear both;}
    @keyframes ep-flash{0%,34%,37%,100%{opacity:0}35%,36%{opacity:.85}}
    .qc-epic[data-id="storm"] .ripple{left:calc(50% - 42px);bottom:8px;width:84px;height:9px;border:1px solid #9bd4ec88;border-radius:50%;animation:ep-puddle var(--act-ms) ease-in-out both;}
    .qc-epic[data-id="storm"] .r2{width:42px;left:calc(50% - 21px);bottom:10px;}
    @keyframes ep-puddle{0%,23%{opacity:0;transform:scale(.3)}50%,75%{opacity:.7;transform:scale(1)}100%{opacity:0;transform:scale(1.1)}}
    .qc-epic[data-id="storm"] .leaves i{left:12%;top:var(--y);width:6px;height:3px;border-radius:0 80%;background:#b6bd87;animation:ep-leaf 2.2s linear var(--d) both;}
    @keyframes ep-leaf{0%{opacity:0;transform:translateX(0)}20%{opacity:.6}100%{opacity:0;transform:translate(140px,40px) rotate(210deg)}}
    .qc-bot[data-performance="storm"] .qc-bot-body{animation:ep-storm-body var(--act-ms) ease-in-out both;}
    @keyframes ep-storm-body{0%,100%{transform:none}20%{transform:translateX(3px) rotate(-4deg)}35%{transform:translateY(2px) scale(1.03,.94)}51%{transform:translateX(-2px) rotate(3deg)}72%{transform:translateY(1px)}88%{transform:translateY(-2px) rotate(-3deg)}}

    /* Digging is a surface gag: shovel strikes, hole opens, treasure comes back.
       No fake underground cross-section above the character's feet. */
    .qc-epic[data-id="mine"] .ground{background:radial-gradient(ellipse,#ae93646b,transparent 72%);height:18px;left:15%;right:15%;}
    .qc-epic[data-id="mine"] .hole{left:calc(50% - 30px);bottom:5px;width:60px;height:13px;border-radius:50%;background:radial-gradient(ellipse,#171b27 35%,#49382d 75%);border:2px solid #a88b61;box-shadow:0 2px 0 #674f3a;animation:ep-hole var(--act-ms) ease-in-out both;}
    @keyframes ep-hole{0%,23%{opacity:0;transform:scale(.1)}34%,85%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(.4)}}
    .qc-epic[data-id="mine"] .crack i{left:50%;bottom:12px;width:33px;height:1px;background:#967549;transform-origin:0 50%;transform:rotate(calc((var(--i) - 1) * 25deg));animation:ep-crack var(--act-ms) linear both;}
    @keyframes ep-crack{0%,15%{opacity:0}26%,35%{opacity:.7}43%,100%{opacity:0}}
    .qc-epic[data-id="mine"] .clods i,.qc-epic[data-id="mine"] .dust i{background:#ae8b60;animation-name:ep-clod;}
    @keyframes ep-clod{0%,19%{opacity:0;transform:none}24%{opacity:.9;transform:translate(calc(var(--dx) * .65),-27px)}34%{opacity:0;transform:translate(var(--dx),0)}37%{opacity:0;transform:none}42%{opacity:.7;transform:translate(calc(var(--dx) * .65),-18px)}53%,100%{opacity:0;transform:translate(var(--dx),0)}}
    .qc-epic[data-id="mine"] .tool{left:calc(50% + 12px);bottom:9px;width:27px;height:49px;transform-origin:8px 23px;animation:ep-tool var(--act-ms) ease-in-out both;}
    @keyframes ep-tool{0%{opacity:0;transform:rotate(12deg)}9%{opacity:1;transform:rotate(25deg)}18%{transform:rotate(-28deg) translateY(-4px)}23%{transform:rotate(25deg) translateY(3px)}32%{transform:rotate(-30deg) translateY(-3px)}38%{opacity:1;transform:rotate(26deg) translateY(3px)}44%,100%{opacity:0;transform:translateY(16px)}}
    .qc-bot[data-performance="mine"] .qc-bot-prop{opacity:0;}
    .qc-bot[data-pose="dig"] .qc-bot-body{animation:ep-digger var(--act-ms) ease-in-out both;}
    @keyframes ep-digger{0%,100%{transform:none;opacity:1;clip-path:inset(-60px -60px -60px)}18%{transform:rotate(-7deg)}23%{transform:translateY(2px) rotate(6deg)}32%{transform:rotate(-8deg)}38%{transform:translateY(2px) rotate(7deg)}44%{transform:translateY(10px) scale(.95);opacity:1;clip-path:inset(-60px -60px 10px)}50%,62%{transform:translateY(36px) scale(.85);opacity:0;clip-path:inset(-60px -60px 45px)}68%{transform:translateY(10px);opacity:1;clip-path:inset(-60px -60px 10px)}76%{transform:translateY(-9px);clip-path:inset(-60px -60px -60px)}82%{transform:scale(1.06,.93)}90%{transform:none}}
    .qc-epic[data-id="mine"] .treasure{left:calc(50% - 12px);bottom:57px;width:24px;height:28px;filter:drop-shadow(0 0 7px #7ce8d477);animation:ep-treasure var(--act-ms) ease-in-out both;}
    @keyframes ep-treasure{0%,63%{opacity:0;transform:translateY(52px) scale(.3)}75%{opacity:1;transform:translateY(-7px) rotate(-8deg)}84%{transform:rotate(5deg)}93%{opacity:1;transform:none}100%{opacity:0;transform:translateY(8px) scale(.6)}}

    /* A shared night sky, with a distinct visual story for each performance. */
    .qc-epic[data-id="meteor"] .sky{background:radial-gradient(ellipse,#44397988,#1b244e44 48%,transparent 72%);}
    .qc-epic[data-id="meteor"] .milky{inset:10% 10% 35%;border-radius:50%;background:linear-gradient(125deg,transparent 30%,#c9aeff22 50%,transparent 65%);filter:blur(8px);}
    .qc-epic[data-id="meteor"] .moon{left:22%;top:20%;width:30px;height:30px;filter:drop-shadow(0 0 8px #ffe7ab55);animation:ep-moon var(--act-ms) ease-in-out both;}
    @keyframes ep-moon{0%{opacity:0;transform:translateY(8px)}22%,85%{opacity:1;transform:none}100%{opacity:0}}
    .qc-epic[data-id="meteor"] .showers i{left:var(--x);top:calc(22% + var(--y));width:46px;height:2px;border-radius:50%;background:linear-gradient(90deg,transparent,#d7e4ff,#fff);animation:ep-shoot 1.1s ease-in var(--d) both;}
    @keyframes ep-shoot{0%{opacity:0;transform:translate(-30px,-20px) rotate(38deg) scaleX(.2)}25%{opacity:1}100%{opacity:0;transform:translate(48px,42px) rotate(38deg)}}
    .qc-epic[data-id="meteor"] .wish{left:calc(50% - 22px);bottom:31px;width:44px;height:44px;border-radius:50%;background:radial-gradient(#ffedb977,transparent 70%);animation:ep-wish var(--act-ms) ease both;}
    @keyframes ep-wish{0%,59%{opacity:0;transform:scale(.2)}78%{opacity:1;transform:scale(1.2)}100%{opacity:0;transform:scale(.6)}}
    .qc-epic[data-id="meteor"] .burst i{left:50%;bottom:50px;width:2px;height:7px;border-radius:50%;background:#ffeab1;animation:ep-wish-ray .9s ease-out var(--d) both;}
    @keyframes ep-wish-ray{0%{opacity:0;transform:rotate(var(--a)) translateY(-10px)}20%{opacity:.9}100%{opacity:0;transform:rotate(var(--a)) translateY(-42px) scale(.3)}}
    .qc-bot[data-pose="wish"] .qc-bot-body{animation:ep-wish-body var(--act-ms) ease-in-out both;}
    @keyframes ep-wish-body{0%,100%{transform:none}20%,40%{transform:rotate(-6deg) translateY(-2px)}56%,80%{transform:translateY(2px) scale(1.02,.96)}90%{transform:translateY(-2px)}}
    .qc-bot[data-expression="wish"] .qc-bot-eye{height:4px;width:9px;border-radius:6px 6px 0 0;background:#fff4d5;transform:translateY(2px);}

    .qc-epic[data-id="deepsea"] .water{background:radial-gradient(ellipse at 50% 62%,#167c8d66,#143f6044 45%,transparent 72%);}
    .qc-epic[data-id="deepsea"] .surface{left:15%;right:15%;bottom:70%;height:6px;border-radius:50%;background:linear-gradient(90deg,transparent,#bcefff88,transparent);animation:ep-surface var(--act-ms) ease-in-out both;}
    @keyframes ep-surface{0%{opacity:0;transform:translateY(70px)}20%,75%{opacity:.8;transform:none}100%{opacity:0;transform:translateY(70px)}}
    .qc-epic[data-id="deepsea"] .beams i{left:calc(25% + var(--i) * 32%);top:26%;width:18%;height:58%;background:linear-gradient(#b9f0ff22,transparent);transform:skewX(-14deg);}
    .qc-epic[data-id="deepsea"] .caustics i{left:calc(15% + var(--i) * 45%);bottom:18%;width:60px;height:30px;background:radial-gradient(ellipse,#acece922,transparent 65%);animation:ep-twinkle 3s ease-in-out infinite alternate;}
    .qc-epic[data-id="deepsea"] .jelly{left:18%;top:42%;width:29px;height:40px;animation:ep-jelly var(--act-ms) ease-in-out both;}
    .qc-epic[data-id="deepsea"] .cap{width:29px;height:21px;border-radius:50% 50% 35% 35%;background:radial-gradient(at 35% 20%,#f3dcffbb,#be9cde55);border-top:1px solid #f3dcff;}
    .qc-epic[data-id="deepsea"] .tent{top:19px;left:calc(5px + var(--i) * 6px);width:1.5px;height:19px;border-radius:50%;background:linear-gradient(#cfb0e4aa,transparent);transform-origin:50% 0;animation:ep-tent 1s ease-in-out infinite alternate;}
    @keyframes ep-tent{from{transform:rotate(-9deg)}to{transform:rotate(12deg)}}
    @keyframes ep-jelly{0%,15%{opacity:0;transform:translate(-8px,20px)}32%{opacity:.85;transform:translate(5px,0)}62%{transform:translate(12px,8px)}90%,100%{opacity:0;transform:translate(24px,-12px)}}
    .qc-epic[data-id="deepsea"] .fish i{left:8%;top:calc(30% + var(--y) * .5);width:22px;height:13px;animation:ep-fish 3.2s linear var(--d) both;}
    @keyframes ep-fish{0%{opacity:0;transform:translateX(0) scale(var(--s))}20%,75%{opacity:.8}100%{opacity:0;transform:translateX(calc(var(--scene-w) * .7)) scale(var(--s))}}
    .qc-epic[data-id="deepsea"] .bubbles i{left:var(--x);bottom:12px;width:var(--s);height:var(--s);border:1px solid #c7efffaa;border-radius:50%;animation:ep-bubble 2.8s linear var(--d) infinite;}
    @keyframes ep-bubble{0%{opacity:0;transform:none}20%{opacity:.7}100%{opacity:0;transform:translate(8px,calc(var(--scene-h) * -.65))}}
    .qc-bot[data-performance="deepsea"] .qc-bot-body{animation:ep-swim var(--act-ms) ease-in-out both;}
    @keyframes ep-swim{0%,100%{transform:none}18%{transform:translate(0,-12px) rotate(-8deg)}36%{transform:translate(12px,-25px) rotate(8deg)}57%{transform:translate(-6px,-19px) rotate(-6deg)}76%{transform:translate(4px,-12px) rotate(4deg)}92%{transform:translateY(1px) scale(1.03,.96)}}

    .qc-epic[data-id="aurora"] .sky{background:radial-gradient(ellipse,#233b5d88,transparent 72%);}
    .qc-epic[data-id="aurora"] .aurora{left:12%;width:76%;top:20%;height:36%;filter:blur(1.5px) drop-shadow(0 4px 7px #82ecc244);transform-origin:50% 0;animation:ep-aurora var(--act-ms) ease-in-out both;}
    .qc-epic[data-id="aurora"] .a2{top:28%;left:20%;width:65%;transform-origin:20% 0;}
    .qc-epic[data-id="aurora"] .a3{top:35%;left:10%;width:80%;transform-origin:80% 0;}
    @keyframes ep-aurora{0%{opacity:0;transform:skewX(-16deg) scaleY(.4)}28%{opacity:1;transform:skewX(12deg)}65%{opacity:.8;transform:skewX(-10deg) scaleY(1.2)}90%{opacity:.5;transform:skewX(8deg)}100%{opacity:0;transform:scaleY(.6)}}
    .qc-epic[data-id="aurora"] .mtn{left:8%;right:8%;bottom:10px;height:62px;opacity:.8;}
    .qc-epic[data-id="aurora"] .mtn.near{left:2%;right:2%;height:38px;opacity:.7;}
    .qc-epic[data-id="aurora"] .snowfield{left:14%;right:14%;bottom:6px;height:9px;border-radius:50%;background:radial-gradient(ellipse,#d5e9f766,transparent 72%);}
    .qc-epic[data-id="aurora"] .flakes i{left:var(--x);top:12%;width:2px;height:2px;border-radius:50%;background:#e4f2ff;animation:ep-snow 3s linear var(--d) infinite;}
    .qc-epic[data-id="aurora"] .flakes .f0{width:3px;height:3px;filter:blur(.3px)}
    @keyframes ep-snow{0%{opacity:0;transform:none}20%{opacity:.7}100%{opacity:0;transform:translate(-14px,calc(var(--scene-h) * .75))}}
    .qc-epic[data-id="aurora"] .breath{left:calc(50% + 8px);bottom:29px;width:20px;height:9px;border-radius:50%;background:radial-gradient(ellipse,#e6f5ff66,transparent 70%);animation:ep-breath var(--act-ms) ease-out both;}
    .qc-epic[data-id="aurora"] .b2{bottom:31px;left:calc(50% - 5px);}
    @keyframes ep-breath{0%,35%{opacity:0;transform:none}42%{opacity:.7}58%,100%{opacity:0;transform:translate(23px,-12px) scale(1.8)}}
    .qc-bot[data-performance="aurora"] .qc-bot-body{animation:ep-hug var(--act-ms) ease-in-out both;}
    @keyframes ep-hug{0%,100%{transform:none}20%{transform:scale(.98,1.03) rotate(-5deg)}37%{transform:scale(1.03,.96) rotate(2deg)}43%{transform:rotate(-2deg)}49%{transform:rotate(2deg)}64%,83%{transform:translateY(-1px) rotate(-4deg)}}

    .qc-epic[data-id="fireworks"] .city{left:15%;right:15%;bottom:9px;height:46px;opacity:.65;}
    .qc-epic[data-id="fireworks"] .shot{left:var(--x);bottom:var(--height);width:0;height:0;}
    .qc-epic[data-id="fireworks"] .s0{--t:.7s;--x:28%;--height:64%;--color:#ffcf88;}
    .qc-epic[data-id="fireworks"] .s1{--t:2.4s;--x:73%;--height:73%;--color:#d2b0ff;}
    .qc-epic[data-id="fireworks"] .s2{--t:4.1s;--x:52%;--height:58%;--color:#a1e8ed;}
    .qc-epic[data-id="fireworks"] .trail{left:0;bottom:0;width:2px;height:20px;border-radius:50%;background:linear-gradient(#fff, var(--color),transparent);animation:ep-trail .7s cubic-bezier(.15,.55,.35,1) var(--t) both;}
    @keyframes ep-trail{0%{opacity:0;transform:translateY(calc(var(--scene-h) * .48)) scaleY(.3)}20%{opacity:1}85%{opacity:1}100%{opacity:0;transform:translateY(20px)}}
    .qc-epic[data-id="fireworks"] .peony i{left:0;top:0;width:2.5px;height:12px;border-radius:50%;background:linear-gradient(#fff,var(--color));box-shadow:0 0 5px var(--color);animation:ep-ray 1.35s cubic-bezier(.12,.65,.3,1) calc(var(--t) + .68s) both;}
    @keyframes ep-ray{0%{opacity:0;transform:rotate(var(--a)) translateY(0) scaleY(.3)}12%{opacity:1}55%{opacity:.9;transform:rotate(var(--a)) translateY(-27px)}100%{opacity:0;transform:translateY(9px) rotate(var(--a)) translateY(-38px) scale(.4)}}
    .qc-epic[data-id="fireworks"] .heart{left:50%;bottom:70%;width:0;height:0;animation:ep-heart var(--act-ms) ease-in-out both;}
    .qc-epic[data-id="fireworks"] .heart i{left:0;top:0;width:2px;height:3px;background:#ffd5bd;transform:rotate(var(--a)) translateY(-30px);border-radius:50%;}
    .qc-epic[data-id="fireworks"] .heart b{left:-13px;top:-14px;width:26px;font:22px/28px system-ui;text-align:center;color:#ffb5cc;text-shadow:0 0 10px #f58daf88;}
    @keyframes ep-heart{0%,78%{opacity:0;transform:scale(.4)}86%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(1.2)}}
    .qc-bot[data-pose="cheer"] .qc-bot-body{animation:ep-cheer var(--act-ms) ease-in-out both;}
    @keyframes ep-cheer{0%,100%{transform:none}16%{transform:scale(1.04,.94)}22%{transform:translateY(-8px) rotate(-5deg)}29%{transform:scale(1.04,.94)}43%{transform:rotate(5deg)}56%{transform:translateY(-5px) rotate(-5deg)}65%{transform:none}84%{transform:translateY(-5px)}91%{transform:scale(1.04,.94)}}

    /* ---- 雨后彩虹：云先散开，太阳露头，弧线从左边长出来 ---- */
    .qc-epic[data-id="rainbow"] .sky{inset:0;background:
      radial-gradient(ellipse at 50% 84%,#ffe6ae4d,transparent 58%),
      radial-gradient(ellipse at 50% 16%,#a8c8f01f,transparent 64%);}
    .qc-epic[data-id="rainbow"] .sun{left:15%;top:15%;width:20px;height:20px;border-radius:50%;
      background:radial-gradient(circle,#fff8dd 28%,#ffd98a 60%,#ffbe6b00 74%);
      box-shadow:0 0 16px 5px #ffd98a4d;animation:ep-rb-sun var(--act-ms) ease-out both;}
    .qc-epic[data-id="rainbow"] .sun::before{content:"";position:absolute;inset:-9px;border-radius:50%;
      background:conic-gradient(from 0deg,#ffe3a12b 0 5deg,transparent 5deg 45deg);animation:ep-rb-rays 12s linear infinite;}
    @keyframes ep-rb-sun{0%{opacity:0;transform:scale(.4)}16%,88%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(1.15)}}
    @keyframes ep-rb-rays{to{transform:rotate(360deg)}}
    .qc-epic[data-id="rainbow"] .clouds i{left:var(--x);top:var(--y);width:46px;height:22px;border-radius:50%;
      background:#8496b4;filter:blur(2.5px);opacity:0;transform:scale(var(--s));
      animation:ep-rb-cloud var(--act-ms) ease-in-out var(--d) both;}
    .qc-epic[data-id="rainbow"] .clouds i::before{content:"";position:absolute;left:9px;top:-8px;width:26px;height:20px;border-radius:50%;background:inherit;}
    @keyframes ep-rb-cloud{
      0%{opacity:0;transform:translateY(4px) scale(var(--s))}
      12%{opacity:.9}
      38%{opacity:.6;transform:translate(calc((var(--i) - 1.5) * 13px),0) scale(var(--s))}
      68%{opacity:.2;transform:translate(calc((var(--i) - 1.5) * 30px),-4px) scale(calc(var(--s) * 1.06))}
      84%,100%{opacity:0;transform:translate(calc((var(--i) - 1.5) * 38px),-6px) scale(calc(var(--s) * 1.06))}}
    .qc-epic[data-id="rainbow"] .drizzle i{left:var(--x);top:16%;width:1px;height:9px;border-radius:1px;
      background:linear-gradient(transparent,#c3ddff);opacity:0;animation:ep-rb-drizzle 1.1s linear var(--d) 3 both;}
    @keyframes ep-rb-drizzle{0%{opacity:0;transform:translateY(-8px)}25%{opacity:.6}100%{opacity:0;transform:translateY(70px)}}
    .qc-epic[data-id="rainbow"] .bow{left:3%;right:3%;bottom:12px;height:104px;
      filter:drop-shadow(0 0 6px #ffffff2b);animation:ep-rb-bow var(--act-ms) ease-out both;
      -webkit-mask-image:linear-gradient(90deg,#000 0 38%,transparent 72%);
      mask-image:linear-gradient(90deg,#000 0 38%,transparent 72%);
      -webkit-mask-size:250% 100%;mask-size:250% 100%;
      -webkit-mask-repeat:no-repeat;mask-repeat:no-repeat;}
    @keyframes ep-rb-bow{
      0%,22%{opacity:0;-webkit-mask-position:100% 0;mask-position:100% 0;transform:translateY(5px)}
      28%{opacity:.9}
      62%,88%{opacity:.95;-webkit-mask-position:0 0;mask-position:0 0;transform:none}
      100%{opacity:0;-webkit-mask-position:0 0;mask-position:0 0;transform:translateY(-4px)}}
    .qc-epic[data-id="rainbow"] .puddle{left:16%;right:16%;bottom:4px;height:12px;border-radius:50%;
      background:radial-gradient(ellipse,#9ed3ef44,#7fb0d02b 46%,transparent 74%);
      box-shadow:inset 0 0 8px #cfeaff1f;animation:ep-rb-puddle var(--act-ms) ease-in-out both;}
    @keyframes ep-rb-puddle{0%,16%{opacity:0;transform:scaleX(.6)}42%,92%{opacity:1;transform:scaleX(1)}100%{opacity:0}}
    .qc-epic[data-id="rainbow"] .glints i{left:var(--x);top:var(--y);width:var(--s);height:var(--s);border-radius:50%;
      background:#fff7d4;box-shadow:0 0 7px #ffe9a3;opacity:0;animation:ep-rb-glint 1.8s ease-in-out var(--d) infinite;}
    @keyframes ep-rb-glint{0%,100%{opacity:0;transform:scale(.4)}45%{opacity:.9;transform:scale(1.15)}}
    .qc-epic[data-id="rainbow"] .drips i{left:var(--x);top:8%;width:1.5px;height:7px;border-radius:2px;
      background:linear-gradient(transparent,#d7ebff);opacity:0;animation:ep-rb-drip 1.9s linear var(--d) 3;}
    @keyframes ep-rb-drip{0%{opacity:0;transform:translateY(-8px)}18%{opacity:.7}100%{opacity:0;transform:translateY(130px)}}
    .qc-bot[data-pose="gaze"] .qc-bot-body{animation:ep-rb-gaze var(--act-ms) ease-in-out both;}
    @keyframes ep-rb-gaze{0%,100%{transform:none}
      9%{transform:translateY(2px) scale(1.02,.97)}
      20%{transform:translateY(-3px) rotate(-5deg)}
      34%{transform:translateY(-4px) rotate(-2deg)}
      48%{transform:translateY(-3px) rotate(4deg)}
      62%{transform:translateY(-4px) rotate(1deg)}
      74%{transform:translateY(-7px) rotate(-4deg)}
      80%{transform:translateY(1px) scale(1.05,.93)}
      86%{transform:translateY(-2px) scale(.98,1.03)}
      93%{transform:translateY(1px)}}

    /* ---- 纸飞机：折好就扔，绕一圈再落回头顶 ---- */
    .qc-epic[data-id="paperplane"] .sky{inset:0;background:
      radial-gradient(ellipse 62% 46% at 50% 34%,#8fb8e08a,transparent 78%),
      radial-gradient(ellipse at 50% 80%,#cbe4ff4d,transparent 64%);}
    .qc-epic[data-id="paperplane"] .clouds i{left:var(--x);top:var(--y);width:56px;height:18px;border-radius:50%;
      background:#ffffff9e;filter:blur(3.5px);transform:scale(var(--s));}
    .qc-epic[data-id="paperplane"] .clouds i::before{content:"";position:absolute;left:12px;top:-9px;width:28px;height:16px;border-radius:50%;background:inherit;}
    .qc-epic[data-id="paperplane"] .swirls i{width:104px;height:34px;border-top:1.5px solid #b9d2eab8;
      border-radius:50%;left:-10%;animation:ep-pp-swirl 7s linear infinite;}
    .qc-epic[data-id="paperplane"] .swirls .w0{top:38%;transform:rotate(-7deg);}
    .qc-epic[data-id="paperplane"] .swirls .w1{top:52%;width:78px;animation-delay:-3.4s;transform:rotate(5deg);}
    @keyframes ep-pp-swirl{0%{opacity:0;translate:-20px 0}18%{opacity:.55}80%{opacity:.4}100%{opacity:0;translate:250px 0}}
    .qc-epic[data-id="paperplane"] .birds i{left:-12%;top:var(--y);width:18px;height:9px;opacity:0;
      background:no-repeat center/100% 100% url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 14 7'%3E%3Cpath d='M1 6q3-5 6 0 3-5 6 0' fill='none' stroke='%2395b4d2' stroke-width='1.2' stroke-linecap='round'/%3E%3C/svg%3E");
      animation:ep-pp-bird 7s linear calc(var(--i) * 1.6s) infinite;}
    @keyframes ep-pp-bird{0%{opacity:0;transform:translateX(0)}16%,82%{opacity:.6}100%{opacity:0;transform:translateX(330px)}}
    .qc-epic[data-id="paperplane"] .breeze i{left:-24%;top:var(--y);width:62%;height:1.5px;
      background:linear-gradient(90deg,transparent,#b9d2ea99,transparent);
      animation:ep-pp-breeze 3.8s linear calc(var(--i) * 900ms) infinite;}
    @keyframes ep-pp-breeze{0%{opacity:0;transform:translateX(-20px)}22%{opacity:.75}100%{opacity:0;transform:translateX(230px)}}
    .qc-epic[data-id="paperplane"] .hill{left:8%;right:8%;bottom:4px;height:14px;border-radius:50%;
      background:radial-gradient(ellipse,#8fb0c84d,transparent 72%);}
    .qc-epic[data-id="paperplane"] .puffs i{left:var(--x);top:var(--y);width:4px;height:4px;border-radius:50%;
      background:#ffffff;box-shadow:0 0 6px #cfe4ffcc;opacity:0;animation:ep-pp-puff 1.1s ease-out var(--d) both;}
    @keyframes ep-pp-puff{0%{opacity:0;transform:scale(.4)}20%{opacity:.55}100%{opacity:0;transform:translate(-6px,-8px) scale(1.4)}}
    .qc-epic[data-id="paperplane"] .plane{left:calc(50% - 21px);bottom:54px;width:42px;height:34px;
      transform-origin:50% 60%;opacity:0;filter:drop-shadow(0 2px 4px #2c3f5e44);
      animation:ep-pp-plane var(--act-ms) linear both;}
    @keyframes ep-pp-plane{
      0%,7%{opacity:0;transform:translate(0,10px) rotate(-24deg) scale(.35)}
      11%{opacity:1;transform:translate(2px,4px) rotate(-10deg) scale(.9)}
      16%{opacity:1;transform:translate(6px,-4px) rotate(16deg) scale(1)}
      34%{transform:translate(58px,-76px) rotate(26deg)}
      50%{transform:translate(30px,-96px) rotate(-14deg)}
      66%{transform:translate(-42px,-72px) rotate(-30deg)}
      79%{transform:translate(-28px,-26px) rotate(14deg)}
      88%{transform:translate(-4px,0) rotate(0deg)}
      92%{opacity:1;transform:translate(-4px,-4px) rotate(-5deg)}
      97%{opacity:1;transform:translate(-4px,0) rotate(0deg)}
      100%{opacity:0;transform:translate(-4px,0) rotate(0deg)}}
    .qc-epic[data-id="paperplane"] .specks i{left:var(--x);top:var(--y);width:2px;height:2px;border-radius:50%;
      background:#ffffff;box-shadow:0 0 6px #cfe6ff;opacity:0;animation:ep-rb-glint 2.2s ease-in-out var(--d) infinite;}
    .qc-bot[data-pose="throw"] .qc-bot-body{animation:ep-pp-throw var(--act-ms) ease-in-out both;}
    @keyframes ep-pp-throw{0%,100%{transform:none}
      6%{transform:translateY(2px) scale(1.03,.96)}
      11%{transform:translate(-2px,-1px) rotate(-9deg)}
      16%{transform:translateY(-2px) rotate(11deg) scale(.98,1.02)}
      22%{transform:translateY(-1px) rotate(5deg)}
      36%{transform:rotate(6deg)}
      52%{transform:translateY(-2px) rotate(-5deg)}
      68%{transform:rotate(-7deg)}
      80%{transform:rotate(4deg)}
      86%{transform:translateY(2px) scale(1.04,.95)}
      91%{transform:translateY(-3px) scale(.99,1.02)}
      96%{transform:translateY(1px)}}

    /* ---- 生日蛋糕：蛋糕升起、蜡烛逐支吹灭、彩纸炸开 ---- */
    .qc-epic[data-id="birthday"] .warm{inset:0;background:radial-gradient(ellipse at 72% 80%,#ffbf7a52,transparent 64%);}
    .qc-epic[data-id="birthday"] .table{left:5%;right:5%;bottom:5px;height:10px;border-radius:50%;
      background:radial-gradient(ellipse,#c79a7a44,transparent 74%);}
    .qc-epic[data-id="birthday"] .cake{left:calc(73% - 38px);bottom:10px;width:76px;height:68px;
      filter:drop-shadow(0 6px 8px #2a1a2a33);animation:ep-bd-cake var(--act-ms) cubic-bezier(.2,.9,.3,1.2) both;}
    @keyframes ep-bd-cake{0%,4%{opacity:0;transform:translateY(46px) scale(.9)}
      14%{opacity:1;transform:translateY(0) scale(1)}
      20%{transform:translateY(-3px)}
      26%,92%{opacity:1;transform:none}
      100%{opacity:0;transform:translateY(-6px) scale(.96)}}
    .qc-epic[data-id="birthday"] .flames i{width:5px;height:12px;border-radius:50% 50% 42% 42% / 62% 62% 38% 38%;
      background:radial-gradient(ellipse 70% 78% at 50% 74%,#fffbe4 10%,#ffd06a 44%,#ff8a4f 66%,transparent 74%);
      filter:drop-shadow(0 0 3px #ffbe6b59);opacity:0;
      animation:ep-bd-flame var(--act-ms) ease-in-out both;}
    .qc-epic[data-id="birthday"] .flames .f0{left:calc(73% - 13px);bottom:67px;}
    .qc-epic[data-id="birthday"] .flames .f1{left:calc(73% - 3px);bottom:70px;animation-delay:.16s;}
    .qc-epic[data-id="birthday"] .flames .f2{left:calc(73% + 7px);bottom:66px;animation-delay:.32s;}
    @keyframes ep-bd-flame{
      0%,8%{opacity:0;transform:translateY(2px) scale(.3)}
      13%{opacity:1;transform:translateY(0) scale(1)}
      24%{transform:translateY(-1px) scale(.9,1.12)}
      30%{transform:translateY(0) scale(1.05,.92)}
      36%,42%{opacity:1;transform:translateY(0) scale(1)}
      46%{opacity:.7;transform:scale(.4,1.5)}
      49%,100%{opacity:0;transform:translateY(-3px) scale(.15)}}
    .qc-epic[data-id="birthday"] .smoke i{width:3px;height:3px;border-radius:50%;
      background:radial-gradient(#e8e3ee80,transparent 72%);opacity:0;
      animation:ep-bd-smoke 2.4s ease-out both;}
    .qc-epic[data-id="birthday"] .smoke .m0{left:calc(73% - 12px);bottom:68px;animation-delay:3.1s;}
    .qc-epic[data-id="birthday"] .smoke .m1{left:calc(73% - 2px);bottom:71px;animation-delay:3.26s;}
    .qc-epic[data-id="birthday"] .smoke .m2{left:calc(73% + 8px);bottom:67px;animation-delay:3.42s;}
    @keyframes ep-bd-smoke{0%{opacity:0;transform:translateY(0) scale(.6)}
      22%{opacity:.6}100%{opacity:0;transform:translate(6px,-54px) scale(2.6)}}
    .qc-epic[data-id="birthday"] .confetti i{left:73%;bottom:56px;width:var(--s);height:calc(var(--s) * 1.6);
      border-radius:1px;background:#ffd0a8;opacity:0;
      animation:ep-bd-confetti 1.6s ease-out calc(4400ms + var(--d)) both;}
    .qc-epic[data-id="birthday"] .confetti i:nth-child(3n){background:#ffb8d4;}
    .qc-epic[data-id="birthday"] .confetti i:nth-child(3n+1){background:#a9e8d2;}
    .qc-epic[data-id="birthday"] .confetti i:nth-child(4n){background:#cbb6ff;}
    @keyframes ep-bd-confetti{
      0%{opacity:0;transform:rotate(var(--a)) translateY(-4px) scale(.4)}
      14%{opacity:1}
      100%{opacity:0;transform:rotate(var(--a)) translateY(calc(-1 * var(--r) * 2.5)) scale(.9)}}
    .qc-epic[data-id="birthday"] .sparks i{left:var(--x);top:var(--y);width:2px;height:2px;border-radius:50%;
      background:#ffe9a3;box-shadow:0 0 6px #ffd98a;opacity:0;animation:ep-rb-glint 2.4s ease-in-out var(--d) infinite;}
    .qc-bot[data-pose="blow"] .qc-bot-body{animation:ep-bd-blow var(--act-ms) ease-in-out both;}
    @keyframes ep-bd-blow{0%,100%{transform:none}
      8%{transform:translateY(2px) scale(1.03,.96)}
      16%{transform:translateY(-1px) scale(.97,1.05)}
      28%{transform:translateY(1px) rotate(6deg) scale(1.03,.97)}
      34%{transform:translateY(2px) rotate(8deg)}
      40%{transform:translateX(-1px) rotate(7deg)}
      48%{transform:translateY(1px) rotate(5deg)}
      56%{transform:translateY(-8px) rotate(-4deg) scale(.98,1.04)}
      62%{transform:translateY(-10px) rotate(3deg)}
      70%{transform:translateY(2px) scale(1.06,.92)}
      76%{transform:translateY(-4px) scale(.99,1.02)}
      84%{transform:translateY(1px)}
      92%{transform:translateY(-1px) rotate(-2deg)}}

    /* ---- 热可可：杯子推近、热气打圈、喝一口再靠回去 ---- */
    .qc-epic[data-id="cocoa"] .warm{inset:0;background:
      radial-gradient(ellipse at 50% 80%,#ffc98a42,transparent 62%),
      radial-gradient(ellipse at 24% 40%,#ffe3b51f,transparent 60%);}
    .qc-epic[data-id="cocoa"] .lamp{left:-8%;top:2%;width:78%;height:64%;
      background:radial-gradient(ellipse 46% 40% at 26% 10%,#ffe2ad4a,transparent 74%);
      animation:ep-cc-fade var(--act-ms) ease-out both;}
    @keyframes ep-cc-fade{0%{opacity:0;transform:translateY(-4px)}18%,86%{opacity:1;transform:none}100%{opacity:0}}
    .qc-epic[data-id="cocoa"] .table{left:4%;right:4%;bottom:5px;height:12px;border-radius:50%;
      background:radial-gradient(ellipse,#a97e5e4d,transparent 74%);}
    .qc-epic[data-id="cocoa"] .cup{left:calc(67% - 22px);bottom:8px;width:44px;height:38px;
      filter:drop-shadow(0 4px 6px #2a1a1233);animation:ep-cc-cup var(--act-ms) cubic-bezier(.2,.9,.3,1.1) both;}
    @keyframes ep-cc-cup{0%,4%{opacity:0;transform:translateY(26px) scale(.92)}
      16%{opacity:1;transform:translateY(0) scale(1)}
      22%{transform:translateY(-2px)}
      28%,92%{opacity:1;transform:none}
      100%{opacity:0;transform:translateY(4px) scale(.98)}}
    .qc-epic[data-id="cocoa"] .steam i{left:calc(67% - 6px + (var(--i) - 1) * 8px);bottom:44px;width:12px;height:12px;
      border-radius:50%;background:radial-gradient(circle,#d9e6f2e6,transparent 72%);filter:blur(1.8px);opacity:0;
      animation:ep-cc-steam 3s ease-in-out calc(600ms + var(--i) * 520ms) infinite;}
    @keyframes ep-cc-steam{
      0%{opacity:0;transform:translateY(4px) scale(.5)}
      24%{opacity:.8}
      100%{opacity:0;transform:translate(5px,-48px) scale(1.9)}}
    .qc-epic[data-id="cocoa"] .hearts i{left:calc(67% - 3px);bottom:48px;width:6px;height:6px;background:#ffb8c8;
      transform:rotate(45deg);opacity:0;animation:ep-cc-heart 2.2s ease-out calc(3000ms + var(--i) * 520ms) both;}
    .qc-epic[data-id="cocoa"] .hearts i::before,.qc-epic[data-id="cocoa"] .hearts i::after{content:"";position:absolute;
      width:6px;height:6px;border-radius:50%;background:inherit;}
    .qc-epic[data-id="cocoa"] .hearts i::before{left:-3px;}
    .qc-epic[data-id="cocoa"] .hearts i::after{top:-3px;}
    @keyframes ep-cc-heart{0%{opacity:0;transform:translateY(0) rotate(45deg) scale(.5)}
      20%{opacity:.85}100%{opacity:0;transform:translate(9px,-48px) rotate(45deg) scale(1.05)}}
    .qc-bot[data-pose="sip"] .qc-bot-body{animation:ep-cc-sip var(--act-ms) ease-in-out both;}
    @keyframes ep-cc-sip{0%,100%{transform:none}
      6%{transform:translateY(2px) scale(1.03,.96)}
      14%{transform:translateY(-1px) scale(.98,1.02)}
      24%{transform:translateY(1px) rotate(6deg)}
      32%{transform:translateY(3px) rotate(5deg) scale(1.02,.97)}
      38%{transform:translateY(1px) rotate(6deg)}
      46%{transform:translateY(-2px) rotate(-3deg)}
      60%{transform:rotate(2deg)}
      74%{transform:translateY(-1px) rotate(-2deg)}
      84%{transform:translateY(2px) scale(1.04,.95)}
      91%{transform:translateY(-1px)}}

    /* ---- 樱花：整棵树探进来，花瓣飘一路，一片落在手边 ---- */
    .qc-epic[data-id="sakura"] .sky{inset:0;background:
      radial-gradient(ellipse 74% 50% at 44% 26%,#ffe6efc4,#ffd3e266 52%,transparent 80%),
      radial-gradient(ellipse at 50% 86%,#ffd9e04d,transparent 62%);}
    .qc-epic[data-id="sakura"] .hill{left:4%;right:4%;bottom:3px;height:16px;border-radius:50%;
      background:radial-gradient(ellipse,#8fb08a44,transparent 72%);}
    .qc-epic[data-id="sakura"] .branch{left:-6%;top:-4%;width:78%;height:58%;transform-origin:0 0;
      filter:drop-shadow(0 0 4px #ffd7e43d) drop-shadow(0 3px 4px #3a24331f);
      animation:ep-sk-branch var(--act-ms) cubic-bezier(.2,.8,.3,1) both;}
    @keyframes ep-sk-branch{0%{opacity:0;transform:rotate(-6deg) translate(-10px,-8px)}
      16%{opacity:1;transform:rotate(1deg) translate(0,0)}
      24%{transform:rotate(-1deg)}
      30%,88%{opacity:1;transform:none}
      100%{opacity:0;transform:rotate(1deg) translateY(-4px)}}
    .qc-epic[data-id="sakura"] .ground-petals i{left:var(--x);bottom:5px;width:var(--s);height:calc(var(--s) * .8);
      border-radius:60% 0 60% 0;background:#ffc6d9aa;transform:rotate(24deg);opacity:0;
      animation:ep-sk-rest var(--act-ms) ease-out both;}
    @keyframes ep-sk-rest{0%,46%{opacity:0;transform:translateY(-8px) rotate(24deg)}66%,92%{opacity:.75;transform:none}100%{opacity:0}}
    .qc-epic[data-id="sakura"] .petals i,.qc-epic[data-id="sakura"] .near i{
      left:var(--x);top:-8%;width:var(--s);height:calc(var(--s) * 1.3);
      border-radius:60% 0 60% 0;background:linear-gradient(120deg,#ffd8e6,#ff9fbe);
      opacity:0;animation:ep-sk-fall var(--dur) linear var(--d) infinite;}
    .qc-epic[data-id="sakura"] .near i{filter:blur(.3px);opacity:0;}
    @keyframes ep-sk-fall{
      0%{opacity:0;transform:translate(0,0) rotate(0) scale(.8)}
      12%{opacity:.95;transform:translate(-6px,calc(var(--scene-h) * .12)) rotate(70deg) scale(1)}
      70%{opacity:.9;transform:translate(-22px,calc(var(--scene-h) * .72)) rotate(240deg) scale(1)}
      100%{opacity:0;transform:translate(-30px,calc(var(--scene-h) * .96)) rotate(330deg) scale(.9)}}
    .qc-epic[data-id="sakura"] .one{left:calc(50% + 9px);bottom:56px;width:13px;height:13px;opacity:0;
      filter:drop-shadow(0 1px 2px #b56a8555);animation:ep-sk-catch var(--act-ms) ease-in-out both;}
    @keyframes ep-sk-catch{
      0%,24%{opacity:0;transform:translate(46px,-104px) rotate(-40deg)}
      32%{opacity:1;transform:translate(16px,-66px) rotate(40deg)}
      50%{transform:translate(2px,-16px) rotate(96deg)}
      60%{transform:translate(0,0) rotate(112deg)}
      64%{transform:translate(-1px,2px) rotate(104deg)}
      72%{transform:translate(0,0) rotate(112deg)}
      78%{opacity:1;transform:translate(10px,-14px) rotate(190deg)}
      86%,100%{opacity:0;transform:translate(44px,-46px) rotate(320deg)}}
    .qc-epic[data-id="sakura"] .puff i{left:calc(50% + 6px);bottom:56px;width:6px;height:8px;
      border-radius:60% 0 60% 0;background:#ffc6d9;opacity:0;
      animation:ep-sk-puff 1.1s ease-out calc(5850ms + var(--i) * 90ms) both;}
    @keyframes ep-sk-puff{0%{opacity:0;transform:translate(0,0) rotate(0)}
      22%{opacity:.9}
      100%{opacity:0;transform:translate(calc((var(--i) - 1) * 26px),-30px) rotate(160deg)}}
    .qc-epic[data-id="sakura"] .specks i{left:var(--x);top:var(--y);width:2px;height:2px;border-radius:50%;
      background:#fff2f7;box-shadow:0 0 6px #ffc6d9;opacity:0;animation:ep-rb-glint 2.6s ease-in-out var(--d) infinite;}
    .qc-bot[data-pose="catch"] .qc-bot-body{animation:ep-sk-catch-body var(--act-ms) ease-in-out both;}
    @keyframes ep-sk-catch-body{0%,100%{transform:none}
      7%{transform:translateY(2px) scale(1.03,.96)}
      16%{transform:translateY(-2px) rotate(-4deg)}
      30%{transform:translate(2px,-1px) rotate(6deg)}
      44%{transform:translate(1px,1px) rotate(5deg) scale(1.02,.97)}
      54%{transform:translate(1px,0) rotate(4deg)}
      62%{transform:translateY(-1px) rotate(2deg)}
      72%{transform:translateY(-2px) rotate(-2deg) scale(.97,1.04)}
      78%{transform:translateY(1px) rotate(5deg) scale(1.06,.92)}
      84%{transform:translateY(-3px) rotate(-3deg) scale(.99,1.02)}
      90%{transform:translateY(1px) rotate(2deg)}}
  `);
})();
