/* 22 个快速动作的曲线库：只写 CSS，动作数据仍在 motion.js。
   规则与史诗场景一致：角色尺度、一条时钟、跟随靠「正延迟 + 幅度比例」。 */
(() => {
  const Q = window.__QC;
  if (!Q?.motion?.injectCss) return;

  Q.motion.injectCss(`
    /* ================= FX 层：角色尺度，锚在脚底中心 ================= */
    .qc-fx{
      position:absolute;left:calc(25px - 80px + var(--fx-dx,0px));bottom:var(--fx-dy,0px);width:160px;height:184px;
      pointer-events:none;z-index:8;transform-origin:50% 100%;
      font:normal 10px/1 system-ui,sans-serif;
    }
    .qc-fx i{
      position:absolute;left:50%;bottom:var(--y,26px);color:var(--c,#ffe3a4);
      font-size:var(--s,10px);font-style:normal;line-height:1;opacity:0;
      text-shadow:0 0 7px currentColor,0 0 2px #ffffff66;
      animation-duration:calc(var(--act-ms) * var(--dur,.42));
      animation-delay:calc(var(--act-ms) * var(--t,.28));
      animation-fill-mode:both;animation-timing-function:cubic-bezier(.3,0,.6,1);
    }
    .qc-fx .qc-fx-rise{animation-name:qc-fx-rise}
    .qc-fx .qc-fx-fall{animation-name:qc-fx-fall;bottom:auto;top:6px}
    .qc-fx .qc-fx-burst{animation-name:qc-fx-burst}
    .qc-fx .qc-fx-orbit{animation-name:qc-fx-orbit}
    .qc-fx .qc-fx-sweep{animation-name:qc-fx-sweep}
    .qc-fx .qc-fx-aura{animation-name:qc-fx-aura}
    .qc-fx .qc-fx-still{animation-name:qc-fx-still;bottom:auto;top:calc(184px - var(--y,96px) - var(--s,10px))}

    @keyframes qc-fx-rise{
      0%{opacity:0;transform:translate(var(--x,0),0) scale(.4)}
      18%{opacity:.95}
      70%{opacity:.8}
      100%{opacity:0;transform:translate(calc(var(--x,0) * 1.35),calc(var(--r,46px) * -1)) rotate(18deg) scale(1.06)}}
    @keyframes qc-fx-fall{
      0%{opacity:0;transform:translate(var(--x,0),0)}
      15%{opacity:.85}
      80%{opacity:.6}
      100%{opacity:0;transform:translate(calc(var(--x,0) * 1.2),var(--r,110px))}}
    @keyframes qc-fx-burst{
      0%{opacity:0;transform:rotate(var(--a,0deg)) translateY(0) scale(.3)}
      12%{opacity:1}
      60%{opacity:.9;transform:rotate(var(--a,0deg)) translateY(calc(var(--r,46px) * -1)) scale(1)}
      100%{opacity:0;transform:rotate(var(--a,0deg)) translateY(calc(var(--r,46px) * -1.25)) scale(.5)}}
    @keyframes qc-fx-orbit{
      0%{opacity:0;transform:rotate(var(--a,0deg)) translateY(calc(var(--r,40px) * -.7)) scale(.5)}
      20%{opacity:.9}
      55%{opacity:.9;transform:rotate(calc(var(--a,0deg) + 120deg)) translateY(calc(var(--r,40px) * -1)) scale(1)}
      100%{opacity:0;transform:rotate(calc(var(--a,0deg) + 210deg)) translateY(calc(var(--r,40px) * -.8)) scale(.6)}}
    @keyframes qc-fx-sweep{
      0%{opacity:0;transform:translate(calc(var(--r,50px) * -1),0) rotate(-24deg) scale(.6)}
      15%{opacity:.95}
      55%{opacity:.9;transform:translate(0,calc(var(--r,50px) * -.28)) rotate(0) scale(1)}
      100%{opacity:0;transform:translate(var(--r,50px),calc(var(--r,50px) * -.5)) rotate(24deg) scale(.7)}}
    @keyframes qc-fx-aura{
      0%{opacity:0;transform:translate(var(--x,0),0) scale(.6)}
      25%{opacity:.7}
      55%{opacity:.75;transform:translate(var(--x,0),calc(var(--r,12px) * -1)) scale(1)}
      100%{opacity:0;transform:translate(var(--x,0),calc(var(--r,12px) * -1.6)) scale(.7)}}
    @keyframes qc-fx-still{
      0%{opacity:0;transform:translate(var(--x,0),0) scale(.7)}
      20%{opacity:.9;transform:translate(var(--x,0),0) scale(1)}
      82%{opacity:.9}
      100%{opacity:0;transform:translate(calc(var(--x,0) * 1.08),-4px) scale(.85)}}

    /* ================= 一条时钟 + 三种跟随 ================= */
    .qc-bot[data-tier="quick"][data-performance] .qc-bot-lean{
      animation:none;transition:none}
    .qc-bot[data-tier="quick"][data-performance] .qc-bot-body{
      animation:var(--q-body,qc-q-sway) var(--act-ms) linear both;transition:none}
    .qc-bot[data-tier="quick"][data-performance] .qc-bot-head{
      animation:var(--q-head-anim,qc-q-follow) var(--act-ms) linear var(--q-head-lag,70ms) both;
      --qf-a:var(--q-head,0deg);--qf-y:var(--q-head-y,0px)}
    .qc-bot[data-tier="quick"][data-performance] .qc-bot-antenna{
      animation:qc-q-whip var(--act-ms) linear var(--q-ant-lag,120ms) both;--qf-a:var(--q-ant,0deg)}
    .qc-bot[data-tier="quick"][data-performance] .qc-bot-prop{
      animation:qc-q-swing var(--act-ms) linear var(--q-prop-lag,90ms) both;
      --qf-a:var(--q-prop,0deg);--qf-y:var(--q-prop-y,0px)}
    .qc-bot[data-tier="quick"][data-performance] .qc-bot-eye{
      animation:var(--q-eyes,qc-q-eyes-hold) var(--act-ms) linear both}

    /* 跟随：0% / 100% 都是 none，正延迟 + both 只是「晚出发」，不会跳帧 */
    @keyframes qc-q-follow{
      0%{transform:none;animation-timing-function:cubic-bezier(.4,0,.8,.45)}
      26%{transform:rotate(var(--qf-a,0deg)) translateY(var(--qf-y,0px))}
      40%{transform:rotate(calc(var(--qf-a,0deg) * -.42)) translateY(calc(var(--qf-y,0px) * -.3))}
      54%{transform:rotate(calc(var(--qf-a,0deg) * .18))}
      70%{transform:rotate(calc(var(--qf-a,0deg) * -.07))}
      100%{transform:none}}
    @keyframes qc-q-whip{
      0%{transform:none}
      30%{transform:rotate(var(--qf-a,0deg))}
      44%{transform:rotate(calc(var(--qf-a,0deg) * -.58))}
      58%{transform:rotate(calc(var(--qf-a,0deg) * .30))}
      72%{transform:rotate(calc(var(--qf-a,0deg) * -.14))}
      86%{transform:rotate(calc(var(--qf-a,0deg) * .05))}
      100%{transform:none}}
    @keyframes qc-q-swing{
      0%{transform:none}
      30%{transform:rotate(var(--qf-a,0deg)) translateY(var(--qf-y,0px))}
      44%{transform:rotate(calc(var(--qf-a,0deg) * -.55))}
      58%{transform:rotate(calc(var(--qf-a,0deg) * .26))}
      72%{transform:rotate(calc(var(--qf-a,0deg) * -.10))}
      100%{transform:none}}

    /* 眼节拍：用独立 scale，不碰 expression 的 transform，顺手顶掉默认眨眼 */
    @keyframes qc-q-eyes-hold{0%,58%{scale:1 1}62%{scale:1 .12}66%,100%{scale:1 1}}
    @keyframes qc-q-eyes-wide{0%,6%{scale:1 .7}12%,46%{scale:1 1.22}56%,100%{scale:1 1}}
    @keyframes qc-q-eyes-close{0%,12%{scale:1 1}20%,52%{scale:1 .3}64%,100%{scale:1 1}}
    @keyframes qc-q-eyes-beat{0%,10%{scale:1 1}14%{scale:1 .2}18%,30%{scale:1 1}34%{scale:1 .2}38%,50%{scale:1 1}54%{scale:1 .2}58%,100%{scale:1 1}}

    /* ================= 八条身体曲线 ================= */
    @keyframes qc-q-tilt{
      0%{transform:none;animation-timing-function:cubic-bezier(.45,0,.9,.4)}
      7%{transform:rotate(calc(-3deg * var(--q-dir,1))) translateY(-1px);animation-timing-function:cubic-bezier(.2,.84,.3,1)}
      22%,42%{transform:rotate(calc(var(--q-tilt,10deg) * var(--q-dir,1))) translateY(var(--q-dip,2px)) scaleY(.945);animation-timing-function:cubic-bezier(.4,0,.2,1)}
      58%{transform:rotate(calc(var(--q-tilt,10deg) * var(--q-dir,1) * .94)) translateY(calc(var(--q-dip,2px) * .8))}
      70%{transform:rotate(calc(-2deg * var(--q-dir,1)));animation-timing-function:cubic-bezier(.34,1.2,.64,1)}
      88%{transform:rotate(calc(1deg * var(--q-dir,1)))}
      100%{transform:none}}
    @keyframes qc-q-sway{
      0%{transform:none;animation-timing-function:cubic-bezier(.4,0,.8,.45)}
      7%{transform:rotate(calc(2deg * var(--q-dir,1)));animation-timing-function:cubic-bezier(.25,.8,.3,1)}
      22%{transform:rotate(calc(var(--q-amp,8deg) * -1 * var(--q-dir,1))) translateY(var(--q-lift,0px))}
      38%{transform:rotate(calc(var(--q-amp,8deg) * var(--q-dir,1))) translateY(var(--q-lift,0px));animation-timing-function:cubic-bezier(.42,0,.58,1)}
      52%{transform:rotate(calc(var(--q-amp,8deg) * -.66 * var(--q-dir,1)))}
      63%{transform:rotate(calc(var(--q-amp,8deg) * .45 * var(--q-dir,1)))}
      73%{transform:rotate(calc(var(--q-amp,8deg) * -.30 * var(--q-dir,1)))}
      84%{transform:rotate(calc(var(--q-amp,8deg) * .16 * var(--q-dir,1)))}
      93%{transform:rotate(calc(var(--q-amp,8deg) * -.06 * var(--q-dir,1)))}
      100%{transform:none}}
    @keyframes qc-q-drift{
      0%{transform:none;animation-timing-function:cubic-bezier(.4,0,.7,.4)}
      5%{transform:scale(1.045,.955);animation-timing-function:cubic-bezier(.18,.8,.3,1)}
      16%{transform:translateY(calc(var(--q-rise,12px) * -.55)) rotate(calc(var(--q-roll,4deg) * -.7))}
      30%{transform:translateY(calc(var(--q-rise,12px) * -1)) rotate(calc(var(--q-roll,4deg) * -.35));animation-timing-function:cubic-bezier(.4,0,.5,1)}
      46%{transform:translateY(calc(var(--q-rise,12px) * -.82)) rotate(calc(var(--q-roll,4deg) * .8))}
      60%{transform:translateY(calc(var(--q-rise,12px) * -.95)) rotate(calc(var(--q-roll,4deg) * -.5))}
      74%{transform:translateY(calc(var(--q-rise,12px) * -.5)) rotate(calc(var(--q-roll,4deg) * .25));animation-timing-function:cubic-bezier(.5,0,.7,.4)}
      87%{transform:translateY(1px) scale(1.045,.955);animation-timing-function:cubic-bezier(.34,1.3,.64,1)}
      94%{transform:scale(.985,1.015)}
      100%{transform:none}}
    @keyframes qc-q-spring{
      0%{transform:none;animation-timing-function:cubic-bezier(.45,0,.85,.4)}
      9%,13%{transform:scale(1.075,.865) translateY(1px);animation-timing-function:cubic-bezier(.15,.85,.3,1)}
      24%{transform:translateY(calc(var(--q-air,14px) * -1)) scale(.94,1.09);animation-timing-function:cubic-bezier(.3,0,.6,1)}
      33%{transform:translateY(calc(var(--q-air,14px) * -.92)) scale(1,1)}
      44%{transform:translateY(0) scale(1.10,.90);animation-timing-function:cubic-bezier(.2,.9,.3,1)}
      50%{transform:scale(.96,1.045)}
      60%{transform:translateY(calc(var(--q-air,14px) * -.12)) scale(1.02,.98)}
      70%{transform:translateY(0) scale(1,.995)}
      82%{transform:scale(1.02,.985)}
      100%{transform:none}}
    @keyframes qc-q-cast{
      0%{transform:none;animation-timing-function:cubic-bezier(.4,0,.8,.4)}
      8%,12%{transform:rotate(calc(var(--q-pull,8deg) * var(--q-dir,1))) translateY(-1px);animation-timing-function:cubic-bezier(.15,.85,.3,1)}
      20%{transform:rotate(calc(var(--q-push,-9deg) * var(--q-dir,1))) translateY(-2px) scale(1.04,.96);animation-timing-function:cubic-bezier(.4,0,.6,1)}
      32%{transform:rotate(calc(var(--q-push,-9deg) * var(--q-dir,1) * .55))}
      44%{transform:rotate(calc(var(--q-pull,8deg) * var(--q-dir,1) * .45))}
      56%{transform:rotate(calc(var(--q-push,-9deg) * var(--q-dir,1) * .26))}
      68%{transform:rotate(calc(var(--q-pull,8deg) * var(--q-dir,1) * .14))}
      80%{transform:rotate(calc(var(--q-push,-9deg) * var(--q-dir,1) * .07))}
      100%{transform:none}}
    @keyframes qc-q-peek{
      0%{transform:none;animation-timing-function:cubic-bezier(.45,0,.85,.4)}
      8%{transform:rotate(calc(-4deg * var(--q-dir,1))) translateX(calc(var(--q-peek,3px) * -.6))}
      24%,30%{transform:rotate(calc(var(--q-tilt,9deg) * var(--q-dir,1))) translateX(var(--q-peek,3px));animation-timing-function:cubic-bezier(.42,0,.5,1)}
      50%{transform:rotate(calc(var(--q-tilt,9deg) * var(--q-dir,1) * 1.04)) translateX(calc(var(--q-peek,3px) * 1.06))}
      62%{transform:rotate(calc(var(--q-tilt,9deg) * var(--q-dir,1) * .98)) translateX(var(--q-peek,3px))}
      76%{transform:rotate(calc(-1.5deg * var(--q-dir,1)))}
      100%{transform:none}}
    @keyframes qc-q-nod{
      0%{transform:none;animation-timing-function:cubic-bezier(.45,0,.85,.4)}
      8%{transform:translateY(-1px) scale(1.01,.99)}
      18%{transform:translateY(2px) scaleY(.935);animation-timing-function:cubic-bezier(.3,.8,.4,1)}
      26%{transform:translateY(-1px) scaleY(1.015)}
      38%{transform:translateY(2px) scaleY(.945);animation-timing-function:cubic-bezier(.34,1.2,.64,1)}
      48%{transform:none}
      60%{transform:translateY(1px) scaleY(.975)}
      72%{transform:none}
      100%{transform:none}}
    @keyframes qc-q-beat{
      0%{transform:none;animation-timing-function:cubic-bezier(.4,0,.8,.45)}
      7%{transform:scale(1.03,.965);animation-timing-function:cubic-bezier(.2,.8,.3,1)}
      15%{transform:translateY(calc(var(--q-bob,3px) * -1)) scale(1.005,.995)}
      23%{transform:translateY(1px) scale(1.015,.985)}
      31%{transform:translateY(calc(var(--q-bob,3px) * -.85))}
      39%{transform:translateY(1px)}
      47%{transform:translateY(calc(var(--q-bob,3px) * -.70))}
      55%{transform:translateY(1px)}
      63%{transform:translateY(calc(var(--q-bob,3px) * -.55))}
      71%{transform:translateY(0) scale(1.01,.99)}
      84%{transform:scale(1.008,.993)}
      100%{transform:none}}

    /* ================= 22 个动作的变量块 ================= */
    .qc-bot[data-tier="quick"][data-performance="magic"]{--q-body:qc-q-cast;--q-pull:8deg;--q-push:-9deg;--q-head:-4deg;--q-ant:24deg;--q-prop:36deg;--q-eyes:qc-q-eyes-wide;}
    .qc-bot[data-tier="quick"][data-performance="paint"]{--q-body:qc-q-cast;--q-pull:7deg;--q-push:9deg;--q-dir:-1;--q-head:-3deg;--q-head-lag:80ms;--q-ant:20deg;--q-ant-lag:130ms;--q-prop:40deg;--q-eyes:qc-q-eyes-wide;}
    .qc-bot[data-tier="quick"][data-performance="bow"]{--q-body:qc-q-tilt;--q-tilt:10deg;--q-dip:2px;--q-head:6deg;--q-ant:-18deg;--q-ant-lag:140ms;--q-prop:-26deg;--q-prop-lag:100ms;--q-eyes:qc-q-eyes-close;}
    .qc-bot[data-tier="quick"][data-performance="guard"]{--q-body:qc-q-tilt;--q-tilt:-6deg;--q-dip:2px;--q-head:-3deg;--q-ant:-20deg;--q-prop:10deg;--q-prop-lag:80ms;--q-eyes:qc-q-eyes-hold;}
    .qc-bot[data-tier="quick"][data-performance="read"]{--q-body:qc-q-tilt;--q-tilt:7deg;--q-dip:1px;--q-head:5deg;--q-ant:12deg;--q-prop:-8deg;--q-eyes:qc-q-eyes-close;}
    .qc-bot[data-tier="quick"][data-performance="bloom"]{--q-body:qc-q-tilt;--q-tilt:-8deg;--q-dir:-1;--q-dip:2px;--q-head:-4deg;--q-ant:16deg;--q-prop:-18deg;--q-eyes:qc-q-eyes-close;}
    .qc-bot[data-tier="quick"][data-performance="flag"]{--q-body:qc-q-tilt;--q-tilt:-7deg;--q-dir:-1;--q-head:-3deg;--q-ant:26deg;--q-prop:-30deg;--q-eyes:qc-q-eyes-wide;}
    .qc-bot[data-tier="quick"][data-performance="hello"]{--q-body:qc-q-tilt;--q-tilt:6deg;--q-dip:1px;--q-head:3deg;--q-ant:22deg;--q-prop:12deg;--q-prop-lag:80ms;--q-eyes:qc-q-eyes-beat;}
    .qc-bot[data-tier="quick"][data-performance="rain"]{--q-body:qc-q-sway;--q-amp:8deg;--q-head:4deg;--q-head-lag:80ms;--q-ant:24deg;--q-ant-lag:140ms;--q-prop:12deg;--q-prop-lag:100ms;--q-eyes:qc-q-eyes-hold;}
    .qc-bot[data-tier="quick"][data-performance="light"]{--q-body:qc-q-sway;--q-amp:5deg;--q-head:2.5deg;--q-head-lag:80ms;--q-ant:14deg;--q-ant-lag:130ms;--q-prop:-16deg;--q-eyes:qc-q-eyes-hold;}
    .qc-bot[data-tier="quick"][data-performance="sweet"]{--q-body:qc-q-sway;--q-amp:6deg;--q-head:3deg;--q-ant:18deg;--q-prop:10deg;--q-eyes:qc-q-eyes-beat;}
    .qc-bot[data-tier="quick"][data-performance="balance"]{--q-body:qc-q-sway;--q-amp:12deg;--q-lift:-1px;--q-head:5deg;--q-head-lag:90ms;--q-ant:30deg;--q-ant-lag:150ms;--q-prop:8deg;--q-eyes:qc-q-eyes-wide;}
    .qc-bot[data-tier="quick"][data-performance="dance"]{--q-body:qc-q-sway;--q-amp:9deg;--q-lift:-2px;--q-head:4.5deg;--q-ant:26deg;--q-prop:14deg;--q-eyes:qc-q-eyes-beat;}
    .qc-bot[data-tier="quick"][data-performance="space"]{--q-body:qc-q-drift;--q-rise:12px;--q-roll:5deg;--q-head:-2.5deg;--q-head-lag:90ms;--q-ant:16deg;--q-ant-lag:140ms;--q-eyes:qc-q-eyes-wide;}
    .qc-bot[data-tier="quick"][data-performance="float"]{--q-body:qc-q-drift;--q-rise:14px;--q-roll:4deg;--q-head:-2deg;--q-head-lag:90ms;--q-ant:14deg;--q-ant-lag:140ms;--q-prop:18deg;--q-eyes:qc-q-eyes-wide;}
    .qc-bot[data-tier="quick"][data-performance="dive"]{--q-body:qc-q-drift;--q-rise:-9px;--q-roll:6deg;--q-head:-2deg;--q-head-lag:90ms;--q-ant:14deg;--q-ant-lag:140ms;--q-eyes:qc-q-eyes-wide;}
    .qc-bot[data-tier="quick"][data-performance="scout"]{--q-body:qc-q-peek;--q-tilt:9deg;--q-peek:3px;--q-head:7deg;--q-head-lag:100ms;--q-ant:26deg;--q-ant-lag:150ms;--q-prop:-20deg;--q-eyes:qc-q-eyes-wide;}
    .qc-bot[data-tier="quick"][data-performance="scan"]{--q-body:qc-q-peek;--q-tilt:8deg;--q-peek:4px;--q-head:6deg;--q-head-lag:90ms;--q-ant:22deg;--q-ant-lag:140ms;--q-eyes:qc-q-eyes-wide;}
    .qc-bot[data-tier="quick"][data-performance="spring"]{--q-body:qc-q-spring;--q-air:14px;--q-head-y:2px;--q-head-lag:100ms;--q-ant:28deg;--q-ant-lag:130ms;--q-prop:6deg;--q-eyes:qc-q-eyes-close;}
    .qc-bot[data-tier="quick"][data-performance="stretch"]{--q-body:qc-q-spring;--q-air:6px;--q-head:-3deg;--q-head-lag:90ms;--q-ant:14deg;--q-ant-lag:130ms;--q-eyes:qc-q-eyes-close;}
    .qc-bot[data-tier="quick"][data-performance="nod"]{--q-body:qc-q-nod;--q-head-y:2px;--q-head-lag:120ms;--q-ant:12deg;--q-ant-lag:140ms;--q-eyes:qc-q-eyes-beat;}
    .qc-bot[data-tier="quick"][data-performance="sing"]{--q-body:qc-q-beat;--q-bob:3px;--q-head:2deg;--q-ant:18deg;--q-prop:-20deg;--q-eyes:qc-q-eyes-beat;}

    /* 气泡压在 FX 之上 */
    .qc-bot .qc-bot-bubble{z-index:12;}
  `, 'quick');
})();
