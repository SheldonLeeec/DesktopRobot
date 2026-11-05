/* Shared stage for the desktop companion and wardrobe preview. No external art/code. */
(() => {
  const Q = window.__QC;
  if (!Q?.mascot) return;
  const actions = {
    magic: { name:'星愿施法', pose:'magic', effect:'stars', expression:'happy', line:'星光听令，今天的好运送给你。', ms:2400 },
    space: { name:'失重漫步', pose:'float', effect:'orbit', expression:'wonder', line:'地球收到，我在这里陪着你。', ms:3000 },
    bow: { name:'绅士行礼', pose:'bow', effect:'glint', expression:'smile', line:'很荣幸，今天也能陪伴你。', ms:2200 },
    rain: { name:'雨中摇摆', pose:'sway', effect:'rain', expression:'smile', line:'小伞撑好，坏心情淋不到你。', ms:2600 },
    guard: { name:'骑士致意', pose:'salute', effect:'glint', expression:'determined', line:'守护你的好心情，交给我！', ms:2200 },
    read: { name:'翻开奇遇', pose:'read', effect:'runes', expression:'curious', line:'翻开这一页，看看新的奇遇。', ms:2600 },
    float: { name:'气球旅行', pose:'float', effect:'hearts', expression:'happy', line:'把烦恼放轻一点，我们慢慢来。', ms:3000 },
    light: { name:'点亮星夜', pose:'sway', effect:'fireflies', expression:'smile', line:'小灯亮着，我就在这里。', ms:2600 },
    paint: { name:'画一道彩虹', pose:'magic', effect:'colors', expression:'happy', line:'给今天添一点喜欢的颜色。', ms:2400 },
    sing: { name:'迷你演唱会', pose:'dance', effect:'notes', expression:'happy', line:'哼哼～这首小曲，送给认真生活的你。', ms:2800 },
    scout: { name:'星空瞭望', pose:'look', effect:'orbit', expression:'curious', line:'发现目标：前方有一个好心情。', ms:2600 },
    bloom: { name:'送你一束花', pose:'bow', effect:'petals', expression:'smile', line:'路过春天，给你带了一束花。', ms:2400 },
    flag: { name:'探索启程', pose:'salute', effect:'stars', expression:'wonder', line:'小小探险队，现在出发！', ms:2200 },
    sweet: { name:'甜蜜摇摇', pose:'dance', effect:'hearts', expression:'happy', line:'今日份甜度，刚刚好。', ms:2400 },
    dive: { name:'深海吐泡泡', pose:'float', effect:'bubbles', expression:'wonder', line:'咕噜咕噜，来自海底的问候。', ms:3000 },
    scan: { name:'好奇探头', pose:'scan', effect:'fireflies', expression:'curious', line:'让我看看，你发现了什么？', ms:2300 },
    spring: { name:'弹簧起跳', pose:'spring', effect:'stars', expression:'wonder', line:'蓄力完成，起跳！', ms:2000 },
    balance: { name:'摇摇平衡', pose:'balance', effect:'bubbles', expression:'determined', line:'左一点，右一点……站稳啦。', ms:2600 },
    nod: { name:'认真点头', pose:'nod', effect:'glint', expression:'smile', line:'嗯嗯，我在听。', ms:1900 },
    hello: { name:'开心打招呼', pose:'salute', effect:'hearts', expression:'smile', line:'嘿，我一直都在。', ms:2000 },
    dance: { name:'快乐扭扭舞', pose:'dance', effect:'notes', expression:'happy', line:'休息一下，和我一起晃一晃。', ms:2800 },
    stretch: { name:'舒展一下', pose:'stretch', effect:'glint', expression:'smile', line:'伸个懒腰，再慢慢继续。', ms:2400 }
  };
  const propActions={shovel2:'dig',net2:'scout',wind2:'dance',wand:'magic',cane:'bow',umbrella:'rain',sword:'guard',book:'read',balloon:'float',lantern:'light',brush:'paint',mic:'sing',telescope:'scout',flower:'bloom',flag:'flag',lollipop:'sweet',shield:'guard'};
  const outfitActions={pilot2:'rocket',miner2:'dig',moon2:'scout',storm2:'rain',garden2:'bloom',ice2:'light',circus2:'dance',astronaut:'rocket',space:'space',diving:'dive',wizard:'magic',royal:'bow',tuxedo:'bow',raincoat:'rain',armor:'guard',pajamas:'stretch',knit:'stretch',doctor:'hello',firefighter:'guard',dragon:'dance',explorer:'scout',detective:'scout'};
  const symbols={stars:'✦',orbit:'✧',glint:'✧',rain:'╵',runes:'◇',hearts:'♥',fireflies:'·',colors:'●',notes:'♪',petals:'❀',bubbles:'○'};
  function themed(wear) { return propActions[wear.prop] || outfitActions[wear.outfit] || ({astronaut:'space',diver:'dive',witch:'magic',sleepcap:'stretch'}[wear.hat]) || 'hello'; }
  const css = `
    .qc-bot .qc-bot-head {
      background: radial-gradient(ellipse at 28% 16%, #ffffff30, transparent 62%),
                  linear-gradient(145deg, var(--qc-a) 8%, var(--qc-b) 94%);
    }
    .qc-bot[data-state="idle"][data-pose="scan"] .qc-bot-body {animation-name:qc-stage-scan;}
    .qc-bot[data-state="idle"][data-pose="spring"] .qc-bot-body {animation-name:qc-stage-spring;}
    .qc-bot[data-state="idle"][data-pose="balance"] .qc-bot-body {animation-name:qc-stage-balance;}
    .qc-bot[data-state="idle"][data-pose="nod"] .qc-bot-body {animation-name:qc-stage-nod;}
    .qc-bot[data-pose="scan"] .qc-bot-antenna,.qc-bot[data-pose="balance"] .qc-bot-antenna {animation:qc-antenna-follow var(--act-ms) ease-in-out;}
    @keyframes qc-antenna-follow {0%,100%{transform:none}32%{transform:rotate(24deg)}68%{transform:rotate(-16deg)}86%{transform:rotate(5deg)}}
    @keyframes qc-stage-scan {0%,100%{transform:none}24%{transform:rotate(-5deg)}45%,62%{transform:translateX(3px) rotate(9deg)}80%{transform:translateX(-1px) rotate(-3deg)}}
    @keyframes qc-stage-spring {0%,100%{transform:none}24%{transform:scale(1.09,.85)}45%{transform:translateY(-9px) scale(.94,1.08)}68%{transform:scale(1.08,.91)}83%{transform:translateY(-2px)}}
    @keyframes qc-stage-balance {0%,100%{transform:none}21%{transform:rotate(-12deg)}43%{transform:rotate(10deg)}62%{transform:rotate(-6deg)}79%{transform:rotate(3deg)}}
    @keyframes qc-stage-nod {0%,100%{transform:none}23%,68%{transform:translateY(2px) scaleY(.92)}44%{transform:translateY(-1px) scaleY(1.025)}}

    /* ---- 表演舞台：整块可用区域，向后/向前两层 ---- */
    .qc-epic {position:absolute;left:calc(var(--stage-l,300px) * -1);top:calc(var(--stage-h,210px) * -1);
      width:calc(var(--stage-l,300px) + 50px + var(--stage-r,310px));height:calc(var(--stage-h,210px) + 52px);
      pointer-events:none;overflow:hidden;}
    .qc-ep-back {z-index:-1;}
    .qc-ep-front {z-index:9;}
    .qc-epic i,.qc-epic b {position:absolute;font-style:normal;font-weight:400;}

    /* 快速动作的小场景（瞭望的月亮和星星） */
    .qc-scene {position:absolute;inset:0;pointer-events:none;z-index:7;}
    .qc-scene i {position:absolute;font-style:normal;animation:qc-scene-show var(--act-ms) both;}
    .qc-scene .moon {left:28px;top:-12px;color:#ffe9a3;font-size:26px;text-shadow:0 0 12px #eecf8a;}
    .qc-scene .stars {left:-8px;top:-16px;color:#fff2b2;font-size:12px;letter-spacing:6px;line-height:1.25;}
    @keyframes qc-scene-show {0%,100%{opacity:0;transform:scale(.6)}25%,80%{opacity:1;transform:scale(1)}}

    .qc-bot-eye {transition:width .22s ease,height .22s ease,border-radius .22s ease,transform .22s ease,background .22s ease;}
    .qc-bot[data-mood="happy"] .qc-bot-antenna,.qc-bot[data-mood="pet"] .qc-bot-antenna {transform:rotate(8deg);}
    .qc-bot[data-mood="sad"] .qc-bot-antenna,.qc-bot[data-mood="sleepy"] .qc-bot-antenna {transform:rotate(-18deg);}
    .qc-bot[data-mood="surprised"] .qc-bot-antenna {transform:scaleY(1.2);}
    .qc-bot[data-performance] .qc-bot-head {animation:qc-bot-breathe 3.6s ease-in-out infinite;}
    .qc-bot[data-performance] .qc-bot-body {animation:qc-stage-sway var(--act-ms) ease-in-out both;}
    .qc-bot[data-performance] .qc-bot-prop {animation:qc-stage-prop var(--act-ms) ease-in-out both;}
    .qc-bot[data-pose="float"] .qc-bot-body {animation-name:qc-stage-float;}
    .qc-bot[data-pose="bow"] .qc-bot-body {animation-name:qc-stage-bow;}
    .qc-bot[data-pose="magic"] .qc-bot-body {animation-name:qc-stage-magic;}
    .qc-bot[data-pose="dance"] .qc-bot-body {animation-name:qc-stage-dance;}
    .qc-bot[data-pose="salute"] .qc-bot-body {animation-name:qc-stage-salute;}
    .qc-bot[data-pose="read"] .qc-bot-body {animation-name:qc-stage-read;}
    .qc-bot[data-pose="look"] .qc-bot-body {animation-name:qc-stage-look;}
    .qc-bot[data-pose="stretch"] .qc-bot-body {animation-name:qc-stage-stretch;}
    .qc-bot[data-pose="magic"] .qc-bot-prop {animation-name:qc-stage-wand;}
    .qc-bot[data-pose="bow"][data-prop="cane"] .qc-bot-prop {animation-name:qc-stage-cane;}
    .qc-bot[data-expression="smile"] .qc-bot-eye,.qc-bot[data-expression="happy"] .qc-bot-eye {height:4px;width:8px;border-radius:7px 7px 2px 2px;transform:translateY(1px);}
    .qc-bot[data-expression="happy"] .qc-bot-blush {opacity:.8;}
    .qc-bot[data-expression="wonder"] .qc-bot-eye {height:10px;width:8px;border-radius:50%;}
    .qc-bot[data-expression="curious"] .qc-bot-eyes {transform:translate(2px,-1px);}
    .qc-bot[data-expression="determined"] .qc-bot-eye {height:6px;transform:rotate(-8deg);}
    .qc-bot[data-expression="determined"] .qc-bot-eye+ .qc-bot-eye {transform:rotate(8deg);}
    .qc-stage-particles {position:absolute;inset:0;pointer-events:none;z-index:8;}
    .qc-stage-particles i {position:absolute;left:var(--px);top:10px;font:normal 10px/1 sans-serif;color:#ffe3a4;opacity:0;animation:qc-stage-particle var(--act-ms) ease-out both;animation-delay:var(--delay);text-shadow:0 0 4px currentColor;}
    .qc-bot[data-effect="rain"] .qc-stage-particles i {color:#a5d9ff;animation-name:qc-stage-rain;}
    .qc-bot[data-effect="bubbles"] .qc-stage-particles i {color:#bcf2f5;}
    .qc-bot[data-effect="hearts"] .qc-stage-particles i,.qc-bot[data-effect="petals"] .qc-stage-particles i {color:#ffb8d4;}
    .qc-bot[data-effect="colors"] .qc-stage-particles i:nth-child(2n) {color:#a9e8d2;}
    .qc-bot[data-effect="colors"] .qc-stage-particles i:nth-child(3n),.qc-bot[data-effect="runes"] .qc-stage-particles i {color:#cbb6ff;}
    .qc-bot[data-effect="notes"] .qc-stage-particles i {color:#cab9ff;}
    @keyframes qc-stage-sway {0%,100%{transform:none}20%{transform:rotate(-5deg)}55%{transform:rotate(5deg)}80%{transform:rotate(-2deg)}}
    @keyframes qc-stage-float {0%,100%{transform:none}12%{transform:scale(1.03,.97)}40%{transform:translateY(-6px) rotate(-4deg)}70%{transform:translateY(-4px) rotate(4deg)}90%{transform:translateY(1px) scale(1.03,.97)}}
    @keyframes qc-stage-bow {0%,100%{transform:none}16%{transform:translateY(-1px)}42%,60%{transform:translateY(2px) rotate(10deg) scaleY(.92)}82%{transform:rotate(-2deg)}}
    @keyframes qc-stage-magic {0%,100%{transform:none}20%{transform:rotate(-7deg) scale(.98,1.02)}46%{transform:rotate(6deg) translateY(-3px)}68%{transform:rotate(-3deg)}84%{transform:rotate(1deg)}}
    @keyframes qc-stage-dance {0%,100%{transform:none}15%,55%{transform:rotate(-8deg) translateY(-2px)}35%,75%{transform:rotate(8deg) scale(1.03,.97)}90%{transform:rotate(-2deg)}}
    @keyframes qc-stage-salute {0%,100%{transform:none}20%{transform:scale(.97,1.04)}45%,65%{transform:rotate(-5deg) translateY(-2px)}84%{transform:scale(1.03,.98)}}
    @keyframes qc-stage-read {0%,100%{transform:none}28%,62%{transform:rotate(5deg) translateY(1px)}80%{transform:rotate(-3deg)}}
    @keyframes qc-stage-look {0%,100%{transform:none}25%{transform:rotate(-7deg)}55%{transform:rotate(6deg)}78%{transform:rotate(-2deg)}}
    @keyframes qc-stage-stretch {0%,100%{transform:none}24%{transform:scale(.94,1.09) translateY(-2px)}52%{transform:rotate(-4deg) scale(.96,1.06)}72%{transform:rotate(4deg)}88%{transform:scale(1.03,.97)}}
    @keyframes qc-stage-prop {0%,100%{transform:none}35%{transform:rotate(-12deg) translateY(-2px)}65%{transform:rotate(8deg)}}
    @keyframes qc-stage-wand {0%,100%{transform:none}22%{transform:rotate(18deg)}48%{transform:rotate(-28deg) translateY(-3px)}70%{transform:rotate(-12deg)}}
    @keyframes qc-stage-cane {0%,100%{transform:none}30%{transform:rotate(-30deg)}60%{transform:rotate(12deg)}80%{transform:rotate(-5deg)}}
    @keyframes qc-stage-particle {0%,12%{opacity:0;transform:translate(0,8px) scale(.3)}28%{opacity:.9}80%,100%{opacity:0;transform:translate(var(--dx),-24px) rotate(24deg) scale(1.1)}}
    @keyframes qc-stage-rain {0%,10%{opacity:0;transform:translateY(-20px)}30%{opacity:.7}80%,100%{opacity:0;transform:translateY(25px)}}
    @media(prefers-reduced-motion:reduce) {
      .qc-bot[data-performance] *{animation:none!important;transition:none!important}
      .qc-stage-particles,.qc-epic{display:none}
    }
  `;
  Q.mascot.CSS += css;

  /* ---------- 史诗表演 ---------- */
  const EPIC_NODES = 80;            // 单次表演的节点上限（含两层根）
  let epicCss = '';
  const active = new Map();
  let stageToken = 0;

  function define(list, extraCss) {
    Object.keys(list || {}).forEach((id) => { actions[id] = Object.assign({ id, tier: 'epic' }, list[id]); });
    if (!extraCss || extraCss === epicCss) return;
    epicCss += extraCss;
    Q.mascot.CSS += extraCss;
    const sh = Q.S && Q.S.shadow;
    if (sh && !sh.querySelector('[data-epic-style]')) {
      const st = document.createElement('style');
      st.dataset.epicStyle = '1';
      st.textContent = extraCss;
      sh.append(st);
    }
  }

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const MOODS = ['sleepy','dizzy','strain','daze'];

  function cancel(node) {
    const entry = active.get(node);
    if (entry) {
      clearTimeout(entry.timer);
      entry.observer?.disconnect();
      stageToken++;                                  // 让还没回来的扩窗请求作废
      if (entry.stage) { try { window.petAPI?.stageEnd?.(); } catch (e) {} }
      active.delete(node);
    }
    if (!node) return;
    for (const k of ['performance','pose','expression','effect','stage','tier']) delete node.dataset[k];
    node.style.removeProperty('--act-ms');
    node.querySelectorAll('.qc-stage-particles,.qc-scene,.qc-epic').forEach((n) => n.remove());
    const st = node.closest && node.closest('.stage');
    if (st) delete st.dataset.epic;
  }

  function blocked(node) {
    return !node || node.dataset.state!=='idle' || node.dataset.dragging || node.dataset.travel || node.dataset.form || node.dataset.pull || node.dataset.walk || node.dataset.focus==='1';
  }

  /* 向上扩窗：机器人是底边定位，窗口长高时屏幕位置不变。
     失败/空间不够时保持 flat，动画自己会退化成「缩小成光点」。 */
  function openStage(a, node) {
    const api = window.petAPI;
    if (!api || typeof api.stageRequest !== 'function') { node.dataset.stage = 'full'; return; }
    const token = ++stageToken;
    let settled = false;
    Promise.resolve(api.stageRequest({
      id: a.id,
      want: (a.stage && a.stage.want) || 0,
      mode: (a.stage && a.stage.mode) || 'fit',
      ttl: a.ms + 4000
    })).then((res) => {
      settled = true;
      if (token !== stageToken || !active.has(node)) {
        if (res && res.ok && res.granted) { try { api.stageEnd(); } catch (e) {} }
        return;
      }
      const entry = active.get(node);
      if (entry) entry.stage = !!(res && res.granted);
      node.dataset.stage = res && res.mode === 'full' ? 'full' : 'flat';
    }).catch(() => { settled = true; });
    setTimeout(() => { if (!settled && active.has(node) && token === stageToken) node.dataset.stage = 'flat'; }, 900);
  }

  function buildEpic(node, a) {
    const built = typeof a.scene === 'function' ? a.scene() : (a.scene || {});
    const add = (cls, html) => {
      if (!html) return;
      const el = document.createElement('span');
      el.className = 'qc-epic ' + cls;
      el.dataset.id = a.id;
      el.innerHTML = html;
      node.append(el);
    };
    add('qc-ep-back', built.back);
    add('qc-ep-front', built.front);
    if (Q.__motionDebug) {
      const n = node.querySelectorAll('.qc-epic *').length;
      if (n > EPIC_NODES) console.warn('[motion] epic node budget', a.id, n);
    }
  }

  function buildParticles(node, a) {
    const layer=document.createElement('span');layer.className='qc-stage-particles';layer.setAttribute('aria-hidden','true');
    for(let i=0;i<6;i++){const p=document.createElement('i');p.textContent=symbols[a.effect];p.style.cssText=`--px:${4+i*7}px;--dx:${i%2?8:-8}px;--delay:${i*55}ms`;layer.append(p);}
    node.append(layer);
  }

  function buildScene(node, id) {
    const svg=(body,box)=>'<svg viewBox="'+box+'" width="100%" height="100%">'+body+'</svg>';
    const scenes={
      dig:'<i class="hole"></i>',
      scout:'<i class="moon">☾</i><i class="stars">✧ ✦<br> ✦ ✧</i>'
    };
    if(!scenes[id]) return;
    const scene=document.createElement('span');scene.className='qc-scene';scene.setAttribute('aria-hidden','true');scene.innerHTML=scenes[id];node.append(scene);
  }

  function watch(node, a) {
    const observer = new MutationObserver(() => {
      if (blocked(node) || (node.dataset.mood && !node.dataset.moodOut)) cancel(node);
    });
    observer.observe(node, { attributes: true, attributeFilter: ['data-state','data-dragging','data-travel','data-form','data-pull','data-walk','data-focus','data-mood'] });
    active.set(node, { observer, stage: false, timer: setTimeout(() => cancel(node), a.ms + 330) });
  }

  function play(node,id,{quiet=false,preview=false}={}) {
    const a=actions[id];if(!a || !node || (!preview && (blocked(node) || MOODS.includes(node.dataset.mood))))return false;
    cancel(node);
    if(!preview){Q.mascot.clearMood();if(!quiet)Q.mascot.say(a.line,a.sayMs || Math.max(3200,a.ms),false);}
    if(reduced.matches)return true;
    // Restart from a neutral frame; the same action can be replayed immediately.
    void node.offsetWidth;
    node.dataset.performance=id;node.dataset.pose=a.pose;node.dataset.expression=a.expression;node.dataset.effect=a.effect;
    node.dataset.tier=a.tier||'quick';
    node.style.setProperty('--act-ms',a.ms+'ms');
    if (preview) {
      const st = node.closest && node.closest('.stage');
      if (st) { if (a.tier === 'epic') st.dataset.epic = '1'; else delete st.dataset.epic; }
    }

    if (a.tier === 'epic') {
      node.dataset.stage = preview ? 'full' : 'flat';
      buildEpic(node, a);
      if (!preview) openStage(a, node);
    } else {
      buildParticles(node, a);
      buildScene(node, id);
    }
    watch(node, a);
    return true;
  }
  function perform(id,opts) {
    const node=Q.mascot.getEl();
    if(node?.dataset.mood==='sleepy'&&!opts?.quiet&&!blocked(node))Q.mascot.clearMood();
    // 自动触发（换装预览 / 空闲）不播史诗：一次 9 秒还要扩窗，太打扰。
    if (!id) {
      const t = themed(Q.mascot.getWear());
      const a = actions[t];
      id = a && a.tier === 'epic' ? (a.fallback || 'hello') : t;
    }
    return play(node,id,opts);
  }
  let idleTimer=null,lastAction='',lastInteraction=Date.now();
  function start() {
    clearTimeout(idleTimer);
    const node=Q.mascot.getEl();if(!node)return;
    // CSS in mascot.mount is closed over its original string, unlike the wardrobe.
    if(!Q.S.shadow.querySelector('[data-motion-style]')){const style=document.createElement('style');style.dataset.motionStyle='1';style.textContent=css+epicCss;Q.S.shadow.append(style);}
    let hoverTimer=null;
    let lastGreeting=0;
    node.addEventListener('pointerenter',()=>{
      clearTimeout(hoverTimer);
      hoverTimer=setTimeout(()=>{
        if(!node.dataset.performance && !reduced.matches && Date.now()-lastGreeting>18000 && perform('scan',{quiet:true}))lastGreeting=Date.now();
      },3000);
    });
    for(const event of ['pointerleave','pointerdown'])node.addEventListener(event,()=>clearTimeout(hoverTimer));
    node.addEventListener('pointerdown',()=>{lastInteraction=Date.now();cancel(node);},{passive:true});
    // 主进程把舞台收回去了（拖拽/换装/超时）→ 动画也一起收掉。
    // 但自己主动 cancel 引起的那次收回不能算：新动画可能已经开始申请了。
    window.petAPI?.onStageReset?.((r) => {
      if (r && r.why === 'renderer') return;
      for (const n of [...active.keys()]) cancel(n);
    });
    function idle(){
      if(!document.hidden&&!reduced.matches&&!blocked(node)&&!node.dataset.mood&&!node.dataset.performance&&Date.now()-lastInteraction>20000){
        const choices=[themed(Q.mascot.getWear()),'stretch','hello','dance','balance','spring','nod'].filter(id=>id!==lastAction);
        const id=choices[Math.floor(Math.random()*choices.length)];if(perform(id,{quiet:true}))lastAction=id;
      }
      idleTimer=setTimeout(idle,26000+Math.random()*18000);
    }
    idleTimer=setTimeout(idle,28000);
  }
  reduced.addEventListener('change',()=>{if(reduced.matches)for(const node of active.keys())cancel(node);});
  window.addEventListener('pagehide',()=>{clearTimeout(idleTimer);for(const node of active.keys())cancel(node);});
  Q.motion={actions,themed,perform,preview:(node,id)=>play(node,id,{preview:true,quiet:true}),cancel,start,define};
})();
