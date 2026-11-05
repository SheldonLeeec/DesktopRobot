/* 史诗表演：7 个 6~9 秒的分层场景。
   所有坐标都是相对「表演舞台」的：--stage-h 由窗口高度决定，
   桌宠里很大（能飞出屏幕），衣橱预览里会被压成海报版。 */
(() => {
  const Q = window.__QC;
  if (!Q || !Q.motion) return;

  const svg = (body, box) => '<svg viewBox="' + box + '" preserveAspectRatio="none" width="100%" height="100%">' + body + '</svg>';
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
        '<span class="rig"><i class="body"></i><i class="flame"></i><i class="flame2"></i></span>' +
        '<span class="chute">' + svg(
          '<path d="M4 30Q46-12 88 30Z" fill="#f6d3b6"/><path d="M4 30 46 56 88 30" fill="none" stroke="#fff3e6" stroke-width="1.6"/>' +
          '<path d="M26 30 46 56 66 30M46 6v24" fill="none" stroke="#fff3e6" stroke-width="1.2"/>', '0 0 92 58') + '</span>' +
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
          `<i class="c${i}" style="--x:${[-8, 24, 56, 8, 62][i]}%;--y:${[2, -6, 0, 20, 16][i]}%;--s:${[1.5, 1.1, 1.7, .8, 1.05][i]};--d:${i * 180}ms"></i>`) + '</span>',
      front:
        '<span class="rain far" data-n="12">' + rep(12, (i) =>
          `<i style="--x:${seed(i, 100, 3)}%;--d:${(i % 6) * 130}ms;--dur:${1.5 + (i % 3) * .2}s;--h:${12 + (i % 4) * 3}px;--w:1px"></i>`) + '</span>' +
        '<span class="rain mid">' + rep(10, (i) =>
          `<i style="--x:${seed(i + 4, 100, 5)}%;--d:${(i % 5) * 110}ms;--dur:${.95 + (i % 3) * .12}s;--h:${18 + (i % 3) * 4}px;--w:1.5px"></i>`) + '</span>' +
        '<span class="rain near">' + rep(6, (i) =>
          `<i style="--x:${seed(i + 9, 100, 7)}%;--d:${(i % 4) * 90}ms;--dur:.62s;--h:${26 + (i % 3) * 6}px;--w:2.5px"></i>`) + '</span>' +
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
        '<span class="shaft">' +
          '<span class="rock">' + rep(4, (i) => `<i style="--x:${12 + i * 21}%;--y:${24 + (i % 2) * 34}%;--s:${.7 + (i % 3) * .3}"></i>`) + '</span>' +
          '<span class="gems">' + rep(3, (i) => `<i style="--x:${26 + i * 20}%;--y:${38 + (i % 2) * 20}%"></i>`) + '</span>' +
          '<span class="cone"></span>' +
        '</span>' +
        '<span class="crack">' + rep(3, (i) => `<i style="--i:${i}"></i>`) + '</span>' +
        '<span class="hole"></span>',
      front:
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
        '<span class="milky"></span>' +
        '<span class="stars">' + rep(16, (i) =>
          `<i style="--x:${seed(i, 96, 2)}%;--y:${seed(i, 70, 4)}%;--d:${(i % 7) * 320}ms;--s:${1 + (i % 3)}px"></i>`) + '</span>',
      front:
        '<span class="showers">' + rep(4, (i) =>
          `<i style="--x:${20 + i * 20}%;--y:${-6 + i * 4}%;--d:${1500 + i * 700}ms"></i>`) + '</span>' +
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
        '<span class="fish">' + rep(7, (i) =>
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
        '<span class="aurora a1"></span><span class="aurora a2"></span><span class="aurora a3"></span>' +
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
    line: '新的一年，也要好好过。', sayMs: 1000,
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

  Q.motion.define({ rocket, storm, mine, meteor, deepsea, aurora, fireworks }, `
    /* ================= 通用 ================= */
    .qc-epic[data-id]{font-size:0;line-height:0;}
    .qc-epic span{position:absolute;}
    .qc-epic .stars,.qc-epic .clouds,.qc-epic .count,.qc-epic .dust,.qc-epic .rain,
    .qc-epic .leaves,.qc-epic .crack,.qc-epic .rock,.qc-epic .gems,.qc-epic .clods,
    .qc-epic .showers,.qc-epic .bubbles,.qc-epic .beams,.qc-epic .caustics,.qc-epic .fish,
    .qc-epic .flakes{inset:0;}
    .qc-epic[data-id] .stars i{left:var(--x);top:var(--y);width:var(--s,2px);height:var(--s,2px);border-radius:50%;
      background:#fff;box-shadow:0 0 4px #cfe3ff;opacity:.9;animation:ep-twinkle 2.2s ease-in-out var(--d,0ms) infinite}
    @keyframes ep-twinkle{0%,100%{opacity:.25;transform:scale(.8)}50%{opacity:1;transform:scale(1.15)}}

    /* ================= 火箭升空 ================= */
    .qc-epic[data-id="rocket"] .sky{inset:-4%;opacity:0;animation:ep-sky var(--act-ms) linear both;
      background:linear-gradient(to top,#2b3a63 0%,#16203f 34%,#0a1024 66%,#05070f 100%);
      -webkit-mask-image:linear-gradient(to top,#000 0%,#000 52%,transparent 96%);
      mask-image:linear-gradient(to top,#000 0%,#000 52%,transparent 96%)}
    @keyframes ep-sky{0%,16%{opacity:0}34%,92%{opacity:1}100%{opacity:0}}
    .qc-epic[data-id="rocket"] .stars{inset:0;opacity:0;animation:ep-stars-in var(--act-ms) linear both}
    @keyframes ep-stars-in{0%,38%{opacity:0}56%,92%{opacity:1}100%{opacity:0}}
    .qc-epic[data-id="rocket"] .ground{left:-10%;right:-10%;bottom:0;height:9%;opacity:0;
      background:linear-gradient(#2c3048,#141827);border-radius:50% 50% 0 0/26% 26% 0 0;
      animation:ep-ground var(--act-ms) linear both}
    @keyframes ep-ground{0%,10%{opacity:0}20%,92%{opacity:1}100%{opacity:0}}
    .qc-epic[data-id="rocket"] .clouds i{left:var(--x);top:var(--y);width:86px;height:38px;opacity:0;
      background:no-repeat center/100% 100% url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 44'%3E%3Cpath d='M18 42a13 13 0 0 1-2-26 18 18 0 0 1 33-7 15 15 0 0 1 25 4 12 12 0 0 1-3 29Z' fill='%233d4a68'/%3E%3C/svg%3E");
      animation:ep-cloud-fall var(--act-ms) linear both;animation-delay:var(--d,0ms)}
    @keyframes ep-cloud-fall{
      0%,22%{opacity:0;transform:translateY(-24px) scale(var(--s,1))}
      32%{opacity:.85}
      62%{opacity:.8;transform:translateY(calc(var(--stage-h) * 1.02)) scale(var(--s,1))}
      72%,100%{opacity:0;transform:translateY(calc(var(--stage-h) * 1.15)) scale(var(--s,1))}}
    .qc-epic[data-id="rocket"] .rig{left:var(--stage-l);bottom:0;width:50px;height:52px;animation:ep-rise var(--act-ms) linear both}
    .qc-epic[data-id="rocket"] .body{left:14px;bottom:-34px;width:22px;height:32px;border-radius:9px 9px 5px 5px;
      background:linear-gradient(90deg,#aebbcf,#f6f9ff 42%,#b6c3d8);box-shadow:inset 0 7px 0 #ff8f6b,0 0 10px #9fb6d955}
    .qc-epic[data-id="rocket"] .body::before,.qc-epic[data-id="rocket"] .body::after{content:"";position:absolute;bottom:0;
      width:0;height:0;border-style:solid}
    .qc-epic[data-id="rocket"] .body::before{left:-7px;border-width:0 0 16px 9px;border-color:transparent transparent #ff8f6b transparent}
    .qc-epic[data-id="rocket"] .body::after{right:-7px;border-width:0 9px 16px 0;border-color:transparent #ff8f6b transparent transparent}
    .qc-epic[data-id="rocket"] .flame{left:16px;bottom:-46px;width:18px;height:26px;border-radius:50% 50% 46% 46%;
      background:linear-gradient(#fff6cf,#ffbe55 46%,#ff6a3d);filter:blur(.6px);opacity:0;animation:ep-flame var(--act-ms) linear both}
    .qc-epic[data-id="rocket"] .flame2{left:20px;bottom:-58px;width:10px;height:34px;border-radius:50%;
      background:linear-gradient(#fff,#ffd166 42%,#ff7a4500);filter:blur(1.2px);opacity:0;animation:ep-flame2 var(--act-ms) linear both}
    @keyframes ep-flame{0%,9%{opacity:0;transform:scaleY(.2)}13%{opacity:.95;transform:scaleY(1)}30%{opacity:1;transform:scaleY(1.35)}46%{opacity:1;transform:scaleY(1.6)}50%,100%{opacity:0}}
    @keyframes ep-flame2{0%,10%{opacity:0;transform:scaleY(.1)}14%{opacity:.8;transform:scaleY(1)}36%{opacity:.9;transform:scaleY(1.5)}50%,100%{opacity:0}}
    .qc-epic[data-id="rocket"] .chute{left:calc(var(--stage-l) - 21px);bottom:44px;width:92px;height:58px;opacity:0;
      animation:ep-chute var(--act-ms) cubic-bezier(.4,0,.6,1) both}
    @keyframes ep-chute{
      0%,50%{opacity:0;transform:translateY(calc(var(--stage-h) * -1.06)) scale(.4)}
      56%{opacity:1;transform:translateY(calc(var(--stage-h) * -1.02)) scale(1)}
      62%{transform:translateY(calc(var(--stage-h) * -.9)) rotate(-4deg)}
      72%{transform:translateY(calc(var(--stage-h) * -.55)) rotate(4deg)}
      84%{transform:translateY(0) rotate(0)}
      92%{opacity:1;transform:translateY(0) scale(1)}
      100%{opacity:0;transform:translateY(0) scale(.3,.04)}}
    .qc-epic[data-id="rocket"] .dust i{left:calc(var(--stage-l) + 25px);bottom:4px;width:6px;height:6px;border-radius:50%;
      background:#d8cdb2;opacity:0;animation:ep-dust var(--act-ms) ease-out both}
    @keyframes ep-dust{
      0%,82%{opacity:0;transform:rotate(calc(var(--i) * 45deg)) translateY(0) scale(.4)}
      86%{opacity:.9}
      100%{opacity:0;transform:rotate(calc(var(--i) * 45deg)) translateY(-36px) scale(.15)}}
    .qc-epic[data-id="rocket"] .count b{left:calc(var(--stage-l) - 10px);bottom:104px;width:70px;height:46px;
      font:700 34px/46px system-ui,sans-serif;text-align:center;color:#ffe9a8;text-shadow:0 0 10px #ffb347;
      opacity:0;animation:ep-count 1.4s ease-in-out both}
    .qc-epic[data-id="rocket"] .count b:nth-child(2){animation-delay:.45s}
    .qc-epic[data-id="rocket"] .count b:nth-child(3){animation-delay:.9s}
    @keyframes ep-count{0%{opacity:0;transform:scale(.3)}22%,68%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(1.3)}}
    .qc-bot[data-pose="rocket"] .qc-bot-body{animation:ep-rise var(--act-ms) cubic-bezier(.4,0,.6,1) both}
    @keyframes ep-rise{
      0%{transform:none}
      7%{transform:translateY(3px) scale(1.08,.9)}
      13%{transform:translateY(-2px) scale(.96,1.05)}
      24%{transform:translateY(-10px)}
      46%{transform:translateY(calc(var(--stage-h) * -1.06))}
      52%{transform:translateY(calc(var(--stage-h) * -1.05))}
      62%{transform:translateY(calc(var(--stage-h) * -.9)) rotate(-5deg)}
      72%{transform:translateY(calc(var(--stage-h) * -.55)) rotate(5deg)}
      84%{transform:translateY(0) rotate(0)}
      88%{transform:scale(1.14,.86)}
      92%{transform:scale(.96,1.05)}
      100%{transform:none}}
    .qc-bot[data-stage="flat"][data-pose="rocket"] .qc-bot-body{animation-name:ep-rise-flat}
    @keyframes ep-rise-flat{
      0%,18%{transform:none;opacity:1}
      38%{transform:translateY(-38px) scale(.55);opacity:.85}
      47%{transform:translateY(-64px) scale(.16);opacity:0}
      50%,82%{transform:translateY(0) scale(.9);opacity:0}
      88%{transform:translateY(2px) scale(1.08,.9);opacity:1}
      94%{transform:scale(.97,1.03);opacity:1}
      100%{transform:none;opacity:1}}
    .qc-bot[data-stage="flat"] .qc-epic[data-id="rocket"] .chute,
    .qc-bot[data-stage="flat"] .qc-epic[data-id="rocket"] .rig{display:none}

    /* ================= 暴雨 ================= */
    .qc-epic[data-id="storm"] .sky{inset:-6%;opacity:0;animation:ep-storm-sky var(--act-ms) linear both;
      background:linear-gradient(to top,#0d1626 0%,#1b2b42 40%,#2d435f 72%,#3a5170 100%);
      -webkit-mask-image:linear-gradient(to top,#000 0%,#000 58%,transparent 98%);
      mask-image:linear-gradient(to top,#000 0%,#000 58%,transparent 98%)}
    @keyframes ep-storm-sky{0%{opacity:0}10%,90%{opacity:.94}100%{opacity:0}}
    .qc-epic[data-id="storm"] .clouds i{left:var(--x);top:var(--y);width:96px;height:42px;opacity:0;
      background:no-repeat center/100% 100% url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 44'%3E%3Cpath d='M18 42a13 13 0 0 1-2-26 18 18 0 0 1 33-7 15 15 0 0 1 25 4 12 12 0 0 1-3 29Z' fill='%232b3a53'/%3E%3C/svg%3E");
      transform:scale(var(--s,1));animation:ep-cloud-in var(--act-ms) ease-out both,ep-cloud-drift 5.5s ease-in-out var(--d,0ms) infinite}
    @keyframes ep-cloud-in{0%,6%{opacity:0}18%,86%{opacity:.95}100%{opacity:0}}
    @keyframes ep-cloud-drift{0%,100%{margin-left:-6px}50%{margin-left:10px}}
    .qc-epic[data-id="storm"] .rain i{left:var(--x);top:-14%;width:var(--w,1px);height:var(--h,18px);border-radius:1px;
      background:linear-gradient(#bfe4ff00,#cfe9ff);opacity:0;
      animation:ep-drop var(--dur,1s) linear var(--d,0ms) infinite}
    @keyframes ep-drop{0%{opacity:0;transform:translateY(0)}9%{opacity:.7}100%{opacity:.25;transform:translateY(calc(var(--stage-h) + 100px))}}
    .qc-epic[data-id="storm"] .rain.near i{filter:blur(.4px)}
    .qc-epic[data-id="storm"] .flash{inset:0;background:#eaf4ff;opacity:0;mix-blend-mode:screen;animation:ep-flash var(--act-ms) linear both}
    @keyframes ep-flash{0%,22%,25%,50%,53%,100%{opacity:0}23%{opacity:.55}24%{opacity:.16}51%{opacity:.4}52%{opacity:.1}}
    .qc-epic[data-id="storm"] .ripple{left:calc(var(--stage-l) + 25px);bottom:-2px;width:26px;height:8px;margin-left:-13px;
      border:1.5px solid #a9d8ff;border-radius:50%;opacity:0;animation:ep-ripple 1.7s ease-out infinite}
    .qc-epic[data-id="storm"] .ripple.r2{animation-delay:.85s}
    @keyframes ep-ripple{0%{opacity:.7;transform:scale(.3)}70%{opacity:.25}100%{opacity:0;transform:scale(1.9)}}
    .qc-epic[data-id="storm"] .leaves i{left:-12%;top:var(--y);width:7px;height:4px;border-radius:50% 0;
      background:#8d9a5f;opacity:0;animation:ep-leaf 3.4s linear var(--d,0ms) infinite}
    @keyframes ep-leaf{0%{opacity:0;transform:translateX(0) rotate(0)}12%{opacity:.9}
      100%{opacity:0;transform:translateX(calc(var(--stage-l) + 120px)) translateY(70px) rotate(320deg)}}
    .qc-bot[data-tier="epic"][data-pose="sway"] .qc-bot-body{animation:ep-storm-sway var(--act-ms) ease-in-out both}
    @keyframes ep-storm-sway{0%,100%{transform:none}18%{transform:rotate(-6deg)}42%{transform:rotate(5deg) translateY(-1px)}70%{transform:rotate(-4deg)}88%{transform:rotate(2deg)}}
    .qc-bot[data-tier="epic"][data-pose="sway"] .qc-bot-prop{animation:ep-umbrella var(--act-ms) ease-in-out both}
    @keyframes ep-umbrella{0%,100%{transform:none}20%{transform:rotate(-16deg)}55%{transform:rotate(12deg)}80%{transform:rotate(-6deg)}}

    /* ================= 地底探险 ================= */
    .qc-epic[data-id="mine"] .ground{left:-10%;right:-10%;bottom:0;height:7%;opacity:0;
      background:linear-gradient(#4a3828,#2a1d14);border-radius:50% 50% 0 0/34% 34% 0 0;
      animation:ep-mine-ground var(--act-ms) linear both}
    @keyframes ep-mine-ground{0%,6%{opacity:0}16%,92%{opacity:1}100%{opacity:0}}
    .qc-epic[data-id="mine"] .crack i{left:calc(var(--stage-l) + 25px);bottom:3px;width:36px;height:2px;background:#0b0704;
      transform-origin:0 50%;transform:rotate(calc((var(--i) - 1) * 40deg)) scaleX(0);
      animation:ep-crack .9s ease-out calc(var(--i) * .07s) both}
    @keyframes ep-crack{0%{transform:rotate(calc((var(--i) - 1) * 40deg)) scaleX(0)}
      100%{transform:rotate(calc((var(--i) - 1) * 40deg)) scaleX(1)}}
    .qc-epic[data-id="mine"] .hole{left:calc(var(--stage-l) + 9px);bottom:-3px;width:32px;height:11px;border-radius:50%;
      background:#090604;box-shadow:0 0 0 3px #7a5c3a,0 0 0 6px #46331f;transform-origin:50% 50%;
      transform:scaleX(0);animation:ep-hole var(--act-ms) ease-out both}
    @keyframes ep-hole{0%,12%{transform:scaleX(0)}22%,90%{transform:scaleX(1)}100%{transform:scaleX(0)}}
    .qc-epic[data-id="mine"] .shaft{left:10%;right:10%;bottom:-4px;height:40%;overflow:hidden;
      background:linear-gradient(#4a3626,#2a1d14);
      border-radius:26px 26px 0 0;box-shadow:inset 0 12px 26px #000000aa,0 -8px 22px #00000066;
      transform:translateY(101%);animation:ep-shaft var(--act-ms) cubic-bezier(.5,0,.6,1) both}
    .qc-epic[data-id="mine"] .shaft::before{content:"";position:absolute;inset:0;
      background:repeating-linear-gradient(#0000 0 13px,#00000026 13px 26px);border-radius:inherit}
    @keyframes ep-shaft{0%,30%{transform:translateY(101%)}44%,86%{transform:translateY(0)}100%{transform:translateY(8%)}}
    .qc-epic[data-id="mine"] .rock i{left:var(--x);top:var(--y);width:14px;height:10px;border-radius:50% 40% 50% 40%;
      background:#4a3625;transform:scale(var(--s,1));box-shadow:inset 2px 2px 0 #5c452f}
    .qc-epic[data-id="mine"] .cone{left:calc(50% - 70px);bottom:0;width:140px;height:84%;
      background:conic-gradient(from 173deg at 50% 100%,#ffe9a300 0deg,#ffe9a340 9deg,#ffe9a300 21deg);
      opacity:0;animation:ep-cone var(--act-ms) linear both}
    @keyframes ep-cone{0%,40%{opacity:0}52%,86%{opacity:1}100%{opacity:0}}
    .qc-epic[data-id="mine"] .gems i{left:var(--x);top:var(--y);width:8px;height:8px;background:#8fe3ff;
      transform:rotate(45deg);box-shadow:0 0 10px #7fd8ff,0 0 20px #7fd8ff88;opacity:0;
      animation:ep-gem var(--act-ms) ease-in-out both}
    @keyframes ep-gem{0%,44%{opacity:0;transform:rotate(45deg) scale(.4)}54%{opacity:1;transform:rotate(45deg) scale(1.15)}
      66%{opacity:.55;transform:rotate(45deg) scale(.9)}78%,92%{opacity:1;transform:rotate(45deg) scale(1.1)}100%{opacity:0}}
    .qc-epic[data-id="mine"] .clods i{left:calc(var(--stage-l) + 25px);bottom:2px;width:7px;height:6px;
      border-radius:40% 60% 50% 50%;background:#5b4530;opacity:0;animation:ep-clod var(--act-ms) ease-out both}
    @keyframes ep-clod{0%,20%{opacity:0;transform:rotate(calc(var(--i) * 45deg)) translateY(0) scale(.5)}
      26%{opacity:1}46%{opacity:0;transform:rotate(calc(var(--i) * 45deg)) translateY(-46px) scale(1)}100%{opacity:0}}
    .qc-epic[data-id="mine"] .dust i{left:calc(var(--stage-l) + 25px);bottom:4px;width:6px;height:6px;border-radius:50%;
      background:#b9a789;opacity:0;animation:ep-clod var(--act-ms) ease-out both}
    .qc-bot[data-pose="dig"] .qc-bot-body{animation:ep-digger var(--act-ms) cubic-bezier(.4,0,.6,1) both}
    @keyframes ep-digger{
      0%,18%{transform:none}
      30%{transform:translateY(-3px) scale(.97,1.03)}
      38%{transform:translateY(26px) scale(.6);opacity:0}
      40%,62%{transform:translateY(26px) scale(.6);opacity:0}
      72%{transform:translateY(4px) scale(.95);opacity:1}
      78%{transform:translateY(-6px) scale(1.04,.96)}
      86%{transform:scale(.98,1.02)}
      100%{transform:none}}
    .qc-bot[data-pose="dig"] .qc-bot-prop{animation:ep-shovel var(--act-ms) ease-in-out both}
    @keyframes ep-shovel{0%,100%{transform:none}22%{transform:rotate(-24deg)}34%{transform:rotate(18deg)}46%{transform:rotate(-8deg)}70%{transform:rotate(26deg)}84%{transform:rotate(-4deg)}}

    /* ================= 流星许愿 ================= */
    .qc-epic[data-id="meteor"] .sky{inset:-4%;opacity:0;animation:ep-meteor-sky var(--act-ms) linear both;
      background:linear-gradient(to top,#2c2557 0%,#1a1440 36%,#0b0824 70%,#06051a 100%);
      -webkit-mask-image:linear-gradient(to top,#000 0%,#000 54%,transparent 96%);
      mask-image:linear-gradient(to top,#000 0%,#000 54%,transparent 96%)}
    @keyframes ep-meteor-sky{0%{opacity:0}16%,92%{opacity:1}100%{opacity:0}}
    .qc-epic[data-id="meteor"] .milky{left:-20%;top:8%;width:140%;height:32%;opacity:0;transform:rotate(-17deg);
      background:linear-gradient(90deg,#ffffff00,#c9d6ff1a 28%,#e8d9ff33 50%,#c9d6ff1a 72%,#ffffff00);
      filter:blur(14px);animation:ep-milky var(--act-ms) linear both}
    @keyframes ep-milky{0%{opacity:0}24%,92%{opacity:.6}100%{opacity:0}}
    .qc-epic[data-id="meteor"] .showers i{left:var(--x);top:var(--y);width:76px;height:2px;border-radius:2px;
      background:linear-gradient(90deg,#ffffff00,#fff,#ffffff00);transform:rotate(34deg);opacity:0;
      animation:ep-shoot 1.5s ease-in var(--d,0ms) both}
    @keyframes ep-shoot{0%{opacity:0;transform:translate(-30px,-18px) rotate(34deg) scaleX(.2)}
      18%{opacity:1}
      100%{opacity:0;transform:translate(150px,96px) rotate(34deg) scaleX(1)}}
    .qc-epic[data-id="meteor"] .wish{left:calc(var(--stage-l) + 25px);bottom:26px;width:40px;height:40px;margin-left:-20px;
      border-radius:50%;background:radial-gradient(#fff8d6,#ffd98a55 45%,#ffd98a00 70%);opacity:0;
      animation:ep-wish-glow var(--act-ms) ease-in-out both}
    @keyframes ep-wish-glow{0%,64%{opacity:0;transform:scale(.3)}74%{opacity:1;transform:scale(1)}
      86%{opacity:.9;transform:scale(1.25)}100%{opacity:0;transform:scale(.6)}}
    .qc-epic[data-id="meteor"] .burst i{left:calc(var(--stage-l) + 25px);bottom:44px;width:2px;height:16px;
      background:linear-gradient(#fff,#ffd98a00);transform-origin:50% 100%;opacity:0;
      animation:ep-burst .9s ease-out var(--d,0ms) both}
    @keyframes ep-burst{0%{opacity:0;transform:rotate(var(--a)) translateY(0) scaleY(.2)}
      22%{opacity:1}
      100%{opacity:0;transform:rotate(var(--a)) translateY(-52px) scaleY(1)}}
    .qc-bot[data-pose="wish"] .qc-bot-body{animation:ep-wish-body var(--act-ms) ease-in-out both}
    @keyframes ep-wish-body{0%{transform:none}24%{transform:translateY(1px) scale(.98,1.02)}
      62%,86%{transform:translateY(2px) scale(1.03,.96)}100%{transform:none}}
    .qc-bot[data-expression="wish"] .qc-bot-eye{height:3px;width:9px;border-radius:6px 6px 0 0;background:#2a3446;transform:translateY(2px)}
    .qc-bot[data-expression="wish"] .qc-bot-blush{opacity:.9}

    /* ================= 深海下潜 ================= */
    .qc-epic[data-id="deepsea"] .water{inset:-6%;opacity:0;animation:ep-water var(--act-ms) linear both;
      background:linear-gradient(to top,#04121d 0%,#072031 38%,#0b3450 72%,#14587e 100%);
      -webkit-mask-image:linear-gradient(to top,#000 0%,#000 60%,transparent 98%);
      mask-image:linear-gradient(to top,#000 0%,#000 60%,transparent 98%)}
    @keyframes ep-water{0%{opacity:0}10%,88%{opacity:.95}100%{opacity:0}}
    .qc-epic[data-id="deepsea"] .surface{left:-10%;right:-10%;top:-6px;height:14px;opacity:0;
      background:radial-gradient(60% 100% at 50% 0,#cfeeff,#bfe9ff00 75%);
      animation:ep-surface var(--act-ms) cubic-bezier(.45,0,.55,1) both}
    @keyframes ep-surface{0%{opacity:0;transform:translateY(0)}6%{opacity:1}
      22%{opacity:1;transform:translateY(calc(var(--stage-h) * .62))}
      28%,100%{opacity:0;transform:translateY(calc(var(--stage-h) * .78))}}
    .qc-epic[data-id="deepsea"] .beams i{left:var(--i);top:-10%;width:26%;height:110%;opacity:0;
      background:linear-gradient(#cdeeff22,#cdeeff00 70%);transform:skewX(-16deg);
      animation:ep-beam var(--act-ms) ease-in-out both}
    .qc-epic[data-id="deepsea"] .beams i:nth-child(1){left:6%}
    .qc-epic[data-id="deepsea"] .beams i:nth-child(2){left:52%;animation-delay:.7s}
    @keyframes ep-beam{0%,12%{opacity:0}30%,84%{opacity:.55}100%{opacity:0}}
    .qc-epic[data-id="deepsea"] .caustics i{width:150px;height:110px;border-radius:50%;opacity:0;
      background:radial-gradient(#bff0ff33,#bff0ff00 70%);filter:blur(6px);
      animation:ep-caustic 5.5s ease-in-out infinite}
    .qc-epic[data-id="deepsea"] .caustics i:nth-child(1){left:4%;top:16%}
    .qc-epic[data-id="deepsea"] .caustics i:nth-child(2){right:2%;top:42%;animation-delay:1.7s}
    @keyframes ep-caustic{0%,100%{opacity:.2;transform:scale(.9)}50%{opacity:.55;transform:scale(1.15)}}
    .qc-epic[data-id="deepsea"] .bubbles i{left:var(--x);bottom:-6%;width:var(--s,3px);height:var(--s,3px);border-radius:50%;
      border:1px solid #d6f6ff99;background:#cdeeff22;opacity:0;
      animation:ep-bubble 4.2s linear var(--d,0ms) infinite}
    @keyframes ep-bubble{0%{opacity:0;transform:translate(0,0)}
      14%{opacity:.9}
      100%{opacity:0;transform:translate(9px,calc(var(--stage-h) * -1.05))}}
    .qc-epic[data-id="deepsea"] .jelly{left:-18%;top:26%;width:52px;height:66px;opacity:0;
      animation:ep-jelly 6s ease-in-out 2.2s both}
    .qc-epic[data-id="deepsea"] .jelly .cap{left:0;top:0;width:52px;height:34px;border-radius:50% 50% 42% 42%;
      background:radial-gradient(60% 60% at 40% 30%,#e8c8ffdd,#c39cf0aa 60%,#a87ad055)}
    .qc-epic[data-id="deepsea"] .jelly .tent{top:32px;width:2px;height:26px;border-radius:1px;
      background:linear-gradient(#d3b0f5aa,#d3b0f500);left:calc(8px + var(--i) * 11px);
      animation:ep-tent 1.8s ease-in-out infinite alternate}
    @keyframes ep-tent{0%{transform:rotate(-6deg)}100%{transform:rotate(6deg)}}
    @keyframes ep-jelly{0%{opacity:0;transform:translateX(0)}16%{opacity:.9}
      100%{opacity:0;transform:translateX(calc(var(--stage-l) + 120px))}}
    .qc-epic[data-id="deepsea"] .fish i{left:-14%;top:var(--y);width:24px;height:14px;opacity:0;transform:scale(var(--s,1));
      animation:ep-fish 4.2s linear var(--d,0ms) infinite}
    @keyframes ep-fish{0%{opacity:0;transform:translateX(0) scale(var(--s,1))}
      14%{opacity:.8}
      100%{opacity:0;transform:translateX(calc(var(--stage-l) + 140px)) scale(var(--s,1))}}
    .qc-bot[data-tier="epic"][data-pose="float"] .qc-bot-body{animation:ep-swim var(--act-ms) ease-in-out both}
    @keyframes ep-swim{0%,100%{transform:none}25%{transform:translateY(-4px) rotate(-3deg)}
      50%{transform:translateY(-1px)}75%{transform:translateY(-5px) rotate(3deg)}}

    /* ================= 极光雪原 ================= */
    .qc-epic[data-id="aurora"] .sky{inset:-4%;opacity:0;animation:ep-aurora-sky var(--act-ms) linear both;
      background:linear-gradient(to top,#111a38 0%,#16234c 34%,#101a3d 62%,#050a1e 100%);
      -webkit-mask-image:linear-gradient(to top,#000 0%,#000 62%,transparent 99%);
      mask-image:linear-gradient(to top,#000 0%,#000 62%,transparent 99%)}
    @keyframes ep-aurora-sky{0%{opacity:0}14%,92%{opacity:1}100%{opacity:0}}
    .qc-epic[data-id="aurora"] .aurora{left:-12%;width:124%;height:26%;border-radius:50%;filter:blur(12px);
      opacity:0;transform-origin:50% 100%;mix-blend-mode:screen;animation:ep-aurora var(--act-ms) ease-in-out both}
    .qc-epic[data-id="aurora"] .a1{top:6%;background:radial-gradient(60% 100% at 50% 100%,#7cffc9cc,#7cffc900 70%)}
    .qc-epic[data-id="aurora"] .a2{top:14%;height:20%;background:radial-gradient(60% 100% at 40% 100%,#8fd2ffb3,#8fd2ff00 70%);animation-delay:1.1s}
    .qc-epic[data-id="aurora"] .a3{top:22%;height:16%;background:radial-gradient(60% 100% at 60% 100%,#d9a8ff99,#d9a8ff00 70%);animation-delay:2.2s}
    @keyframes ep-aurora{0%,12%{opacity:0;transform:translateX(-4%) skewX(-6deg) scaleY(.9)}
      40%,80%{opacity:.85;transform:translateX(4%) skewX(6deg) scaleY(1.1)}
      100%{opacity:0;transform:translateX(-2%) skewX(-3deg)}}
    .qc-epic[data-id="aurora"] .mtn{left:-6%;right:-6%;bottom:8%;height:26%;opacity:0;
      animation:ep-mtn var(--act-ms) linear both}
    .qc-epic[data-id="aurora"] .mtn.near{bottom:2%;height:16%;animation-delay:.2s}
    @keyframes ep-mtn{0%,8%{opacity:0}22%,92%{opacity:1}100%{opacity:0}}
    .qc-epic[data-id="aurora"] .snowfield{left:-10%;right:-10%;bottom:0;height:8%;opacity:0;
      background:linear-gradient(#dfe9ff,#aebfe0);border-radius:50% 50% 0 0/40% 40% 0 0;
      animation:ep-mtn var(--act-ms) linear both}
    .qc-epic[data-id="aurora"] .flakes i{left:var(--x);top:-6%;width:4px;height:4px;border-radius:50%;background:#fff;
      opacity:0;animation:ep-snow linear infinite;animation-duration:var(--dur,6s);animation-delay:var(--d,0ms)}
    .qc-epic[data-id="aurora"] .flakes .f1{--dur:9s;width:3px;height:3px;opacity:0}
    .qc-epic[data-id="aurora"] .flakes .f2{--dur:6s;width:4px;height:4px}
    .qc-epic[data-id="aurora"] .flakes .f0{--dur:3.6s;width:2px;height:2px}
    @keyframes ep-snow{0%{opacity:0;transform:translate(0,0)}10%{opacity:.9}
      100%{opacity:.3;transform:translate(26px,calc(var(--stage-h) + 60px))}}
    .qc-epic[data-id="aurora"] .breath{left:calc(var(--stage-l) + 8px);bottom:18px;width:16px;height:16px;border-radius:50%;
      background:radial-gradient(#ffffffaa,#ffffff00 70%);opacity:0;animation:ep-breath 2.6s ease-out 2.6s both}
    .qc-epic[data-id="aurora"] .breath.b2{animation-delay:3.5s}
    @keyframes ep-breath{0%{opacity:0;transform:translate(0,0) scale(.5)}
      30%{opacity:.8}
      100%{opacity:0;transform:translate(-16px,-14px) scale(1.8)}}
    .qc-bot[data-pose="hug"] .qc-bot-body{animation:ep-hug var(--act-ms) ease-in-out both}
    @keyframes ep-hug{0%,24%{transform:none}38%{transform:scale(.94,1.03) translateY(1px)}
      58%{transform:scale(.93,1.04) translateY(1px)}72%{transform:scale(1.02,.98)}84%{transform:scale(1.03,.97)}100%{transform:none}}

    /* ================= 烟花庆典 ================= */
    .qc-epic[data-id="fireworks"] .sky{inset:-4%;opacity:0;animation:ep-fw-sky var(--act-ms) linear both;
      background:linear-gradient(to top,#241a3d 0%,#170f2e 38%,#0b061c 72%,#05030f 100%);
      -webkit-mask-image:linear-gradient(to top,#000 0%,#000 56%,transparent 97%);
      mask-image:linear-gradient(to top,#000 0%,#000 56%,transparent 97%)}
    @keyframes ep-fw-sky{0%{opacity:0}14%,92%{opacity:1}100%{opacity:0}}
    .qc-epic[data-id="fireworks"] .stars{inset:0;opacity:0;animation:ep-stars-in var(--act-ms) linear both}
    .qc-epic[data-id="fireworks"] .city{left:-4%;right:-4%;bottom:0;height:30%;opacity:0;
      animation:ep-city var(--act-ms) linear both}
    @keyframes ep-city{0%,8%{opacity:0}22%,92%{opacity:1}100%{opacity:0}}
    .qc-epic[data-id="fireworks"] .shot{left:calc(var(--stage-l) + 25px);top:calc(20% + var(--y,0%));width:0;height:0}
    .qc-epic[data-id="fireworks"] .shot.s0{--t:.9s;--x:-58px;--y:-14%}
    .qc-epic[data-id="fireworks"] .shot.s1{--t:2.7s;left:calc(var(--stage-l) + 4px);--y:-4%}
    .qc-epic[data-id="fireworks"] .shot.s2{--t:4.3s;left:calc(var(--stage-l) + 46px);--y:4%}
    .qc-epic[data-id="fireworks"] .trail{left:0;bottom:0;width:2px;height:46px;border-radius:2px;opacity:0;
      background:linear-gradient(#fff0,#ffe6a6);animation:ep-trail .8s ease-out var(--t) both}
    @keyframes ep-trail{0%{opacity:0;transform:translateY(20px) scaleY(.3)}
      30%{opacity:1}
      100%{opacity:0;transform:translateY(-40px) scaleY(1)}}
    .qc-epic[data-id="fireworks"] .peony i{left:0;top:0;width:3px;height:34px;transform-origin:50% 0;opacity:0;
      background:linear-gradient(#fff,#ffe9a8 45%,#ff9d5c00);border-radius:3px;
      box-shadow:0 0 8px #ffd98a99;
      animation:ep-ray 1.6s cubic-bezier(.2,.85,.35,1) var(--t) both}
    .qc-epic[data-id="fireworks"] .shot.s1 .peony i{background:linear-gradient(#fff,#d8bcff 45%,#8f5cff00);box-shadow:0 0 8px #b98cff99}
    .qc-epic[data-id="fireworks"] .shot.s2 .peony i{background:linear-gradient(#fff,#bdf5ff 45%,#5cc8ff00);box-shadow:0 0 8px #6fd6ff99}
    @keyframes ep-ray{0%{opacity:0;transform:rotate(var(--a)) scaleY(.15)}
      14%{opacity:1}
      52%{opacity:.95;transform:rotate(var(--a)) scaleY(1)}
      100%{opacity:0;transform:rotate(var(--a)) scaleY(1.18) translateY(16px)}}
    .qc-epic[data-id="fireworks"] .heart{left:calc(var(--stage-l) + 25px);top:14%;width:0;height:0;opacity:0;
      animation:ep-heart var(--act-ms) ease-out both}
    .qc-epic[data-id="fireworks"] .heart i{left:0;top:0;width:2px;height:6px;border-radius:2px;background:#ff8fb1;
      transform-origin:50% 48px;transform:rotate(var(--a)) translateY(-48px);box-shadow:0 0 8px #ff8fb1}
    .qc-epic[data-id="fireworks"] .heart b{left:-22px;top:-30px;width:44px;text-align:center;font-size:34px;line-height:1;
      color:#ff9dbb;text-shadow:0 0 14px #ff5f8f,0 0 30px #ff5f8f88;opacity:0;animation:ep-heart-b var(--act-ms) ease-out both}
    @keyframes ep-heart{0%,76%{opacity:0;transform:scale(.4)}84%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(1.1)}}
    @keyframes ep-heart-b{0%,74%{opacity:0;transform:scale(.4)}84%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(1.15)}}
    .qc-bot[data-pose="cheer"] .qc-bot-body{animation:ep-cheer var(--act-ms) ease-in-out both}
    @keyframes ep-cheer{0%{transform:none}6%{transform:scale(.96,1.05)}
      12%,20%{transform:translateY(2px) scale(1.02,.96)}
      30%{transform:translateY(-4px) scale(.98,1.04)}
      46%{transform:translateY(2px) scale(1.03,.95)}
      70%,90%{transform:translateY(-3px) rotate(-2deg)}
      100%{transform:none}}
  `);
})();
