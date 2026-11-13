/* Shared stage for the desktop companion and wardrobe preview. No external art/code. */
(() => {
  const Q = window.__QC;
  if (!Q?.mascot) return;
  const actions = {
    magic: { name:'星愿施法', pose:'magic', effect:'stars', expression:'happy', line:'星光听令，今天的好运送给你。', ms:2500, prop:'wand', fx:[{k:'burst',n:5,glyph:'✦',x:16,y:28,r:44,s:16,t0:.28,dur:.40}] , fxAt:{dx:20,dy:6} },
    space: { name:'失重漫步', pose:'float', effect:'orbit', expression:'wonder', line:'地球收到，我在这里陪着你。', ms:3000, fx:[{k:'orbit',n:4,glyph:'✧',x:0,y:26,r:40,s:16,t0:.18,dur:.78}] },
    bow: { name:'绅士行礼', pose:'bow', effect:'glint', expression:'smile', line:'很荣幸，今天也能陪伴你。', ms:2400, prop:'cane', fx:[{k:'aura',n:3,glyph:'✧',x:14,y:30,r:12,s:14,t0:.30,dur:.34}] },
    rain: { name:'雨中摇摆', pose:'sway', effect:'rain', expression:'smile', line:'小伞撑好，坏心情淋不到你。', ms:2700, prop:'umbrella', fx:[{k:'fall',n:6,glyph:'╵',x:62,y:6,r:180,s:16,t0:.12,dur:.55,colors:['#a5d9ff']}] },
    guard: { name:'骑士致意', pose:'salute', effect:'glint', expression:'determined', line:'守护你的好心情，交给我！', ms:2300, prop:'shield', fx:[{k:'burst',n:3,glyph:'✧',x:10,y:24,r:30,s:16,t0:.22,dur:.30}] , fxAt:{dx:14,dy:4} },
    read: { name:'翻开奇遇', pose:'read', effect:'runes', expression:'curious', line:'翻开这一页，看看新的奇遇。', ms:2600, prop:'book', fx:[{k:'rise',n:4,glyph:'◇',x:16,y:26,r:42,s:16,t0:.18,dur:.42,colors:['#cbb6ff']}] , fxAt:{dx:16,dy:2} },
    float: { name:'气球旅行', pose:'float', effect:'hearts', expression:'happy', line:'把烦恼放轻一点，我们慢慢来。', ms:3000, prop:'balloon', fx:[{k:'rise',n:5,glyph:'♥',x:16,y:26,r:62,s:17,t0:.20,dur:.52,colors:['#ffb8d4']}] },
    light: { name:'点亮星夜', pose:'sway', effect:'fireflies', expression:'smile', line:'小灯亮着，我就在这里。', ms:2700, prop:'lantern', fx:[{k:'aura',n:4,glyph:'·',x:24,y:20,r:14,s:17,t0:.10,dur:.80,colors:['#ffe3a4']}] , fxAt:{dx:14,dy:0} },
    paint: { name:'画一道彩虹', pose:'magic', effect:'colors', expression:'happy', line:'给今天添一点喜欢的颜色。', ms:2500, prop:'brush', fx:[{k:'sweep',n:6,glyph:'●',x:20,y:30,r:54,s:13,t0:.24,dur:.50,colors:['#a9e8d2','#cbb6ff','#ffb8d4','#ffe3a4']}] , fxAt:{dx:20,dy:6} },
    sing: { name:'迷你演唱会', pose:'dance', effect:'notes', expression:'happy', line:'哼哼～这首小曲，送给认真生活的你。', ms:2800, prop:'mic', fx:[{k:'rise',n:5,glyph:'♪',x:16,y:28,r:46,s:16,t0:.10,dur:.50,stagger:.10,colors:['#cab9ff']}] , fxAt:{dx:18,dy:4} },
    scout: { name:'星空瞭望', pose:'look', effect:'orbit', expression:'curious', line:'发现目标：前方有一个好心情。', ms:2600, prop:'telescope', fx:[{k:'still',n:1,glyph:'☾',x:-34,y:96,s:34,t0:.10,dur:.70,colors:['#ffe9a3']},{k:'rise',n:3,glyph:'✧',x:14,y:30,r:40,s:14,t0:.16,dur:.46}] , fxAt:{dx:16,dy:4} },
    bloom: { name:'送你一束花', pose:'bow', effect:'petals', expression:'smile', line:'路过春天，给你带了一束花。', ms:2500, prop:'flower', fx:[{k:'rise',n:5,glyph:'❀',x:20,y:28,r:50,s:16,t0:.26,dur:.40,colors:['#ffb8d4','#ffd6e6']}] , fxAt:{dx:18,dy:6} },
    flag: { name:'探索启程', pose:'salute', effect:'stars', expression:'wonder', line:'小小探险队，现在出发！', ms:2300, prop:'flag', fx:[{k:'sweep',n:3,glyph:'✦',x:14,y:26,r:48,s:16,t0:.18,dur:.38}] , fxAt:{dx:18,dy:6} },
    sweet: { name:'甜蜜摇摇', pose:'dance', effect:'hearts', expression:'happy', line:'今日份甜度，刚刚好。', ms:2500, prop:'lollipop', fx:[{k:'rise',n:5,glyph:'♥',x:16,y:26,r:48,s:17,t0:.14,dur:.48,colors:['#ffb8d4']}] },
    dive: { name:'深海吐泡泡', pose:'float', effect:'bubbles', expression:'wonder', line:'咕噜咕噜，来自海底的问候。', ms:2800, fx:[{k:'rise',n:6,glyph:'○',x:18,y:24,r:58,s:14,t0:.08,dur:.60,colors:['#bcf2f5']}] },
    scan: { name:'好奇探头', pose:'scan', effect:'fireflies', expression:'curious', line:'让我看看，你发现了什么？', ms:2400, fx:[{k:'rise',n:4,glyph:'·',x:16,y:24,r:36,s:17,t0:.16,dur:.44}] },
    spring: { name:'弹簧起跳', pose:'spring', effect:'stars', expression:'wonder', line:'蓄力完成，起跳！', ms:2400, fx:[{k:'burst',n:4,glyph:'✦',x:14,y:20,r:38,s:16,t0:.42,dur:.30}] },
    balance: { name:'摇摇平衡', pose:'balance', effect:'bubbles', expression:'determined', line:'左一点，右一点……站稳啦。', ms:2700, fx:[{k:'aura',n:3,glyph:'○',x:18,y:18,r:10,s:14,t0:.18,dur:.60,colors:['#bcf2f5']}] },
    nod: { name:'认真点头', pose:'nod', effect:'glint', expression:'smile', line:'嗯嗯，我在听。', ms:2000, fx:[{k:'aura',n:2,glyph:'✧',x:10,y:28,r:10,s:14,t0:.30,dur:.30}] },
    hello: { name:'开心打招呼', pose:'salute', effect:'hearts', expression:'smile', line:'嘿，我一直都在。', ms:2200, fx:[{k:'rise',n:4,glyph:'♥',x:14,y:26,r:44,s:17,t0:.14,dur:.46,colors:['#ffb8d4']}] },
    dance: { name:'快乐扭扭舞', pose:'dance', effect:'notes', expression:'happy', line:'休息一下，和我一起晃一晃。', ms:2900, fx:[{k:'rise',n:5,glyph:'♪',x:20,y:28,r:52,s:16,t0:.10,dur:.50,stagger:.10,colors:['#cab9ff']}] },
    stretch: { name:'舒展一下', pose:'stretch', effect:'glint', expression:'smile', line:'伸个懒腰，再慢慢继续。', ms:2600, fx:[{k:'aura',n:3,glyph:'✧',x:12,y:34,r:16,s:14,t0:.22,dur:.40}] }
  };
  const propActions={shovel2:'mine',net2:'scout',wind2:'dance',wand:'magic',cane:'bow',umbrella:'storm',sword:'guard',book:'read',balloon:'float',lantern:'light',brush:'paint',mic:'sing',telescope:'meteor',flower:'bloom',flag:'flag',lollipop:'sweet',shield:'guard'};
  const outfitActions={pilot2:'rocket',miner2:'mine',moon2:'meteor',storm2:'storm',garden2:'bloom',ice2:'aurora',circus2:'fireworks',astronaut:'rocket',space:'space',diving:'deepsea',wizard:'magic',royal:'bow',tuxedo:'bow',raincoat:'storm',armor:'guard',pajamas:'stretch',knit:'stretch',doctor:'hello',firefighter:'guard',dragon:'dance',explorer:'scout',detective:'scout'};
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

    /* Scene geometry belongs to motion-epic; these are the shared layer rules. */
    .qc-epic {position:absolute;pointer-events:none;overflow:hidden;}
    .qc-ep-back {z-index:-1;}
    .qc-ep-front {z-index:9;}
    .qc-epic i,.qc-epic b {position:absolute;font-style:normal;font-weight:400;}


    .qc-bot-eye {transition:width .22s ease,height .22s ease,border-radius .22s ease,transform .22s ease,background .22s ease;}
    .qc-bot[data-mood="happy"] .qc-bot-antenna,.qc-bot[data-mood="pet"] .qc-bot-antenna {transform:rotate(8deg);}
    .qc-bot[data-mood="sad"] .qc-bot-antenna,.qc-bot[data-mood="sleepy"] .qc-bot-antenna {transform:rotate(-18deg);}
    .qc-bot[data-mood="surprised"] .qc-bot-antenna {transform:scaleY(1.2);}
    .qc-bot[data-performance] .qc-bot-head {animation:qc-bot-breathe 3.6s ease-in-out infinite;}
    .qc-bot[data-performance] .qc-bot-body {animation:qc-stage-sway var(--act-ms) ease-in-out both;}
    .qc-bot[data-pose="float"] .qc-bot-body {animation-name:qc-stage-float;}
    .qc-bot[data-pose="bow"] .qc-bot-body {animation-name:qc-stage-bow;}
    .qc-bot[data-pose="magic"] .qc-bot-body {animation-name:qc-stage-magic;}
    .qc-bot[data-pose="dance"] .qc-bot-body {animation-name:qc-stage-dance;}
    .qc-bot[data-pose="salute"] .qc-bot-body {animation-name:qc-stage-salute;}
    .qc-bot[data-pose="read"] .qc-bot-body {animation-name:qc-stage-read;}
    .qc-bot[data-pose="look"] .qc-bot-body {animation-name:qc-stage-look;}
    .qc-bot[data-pose="stretch"] .qc-bot-body {animation-name:qc-stage-stretch;}
    .qc-bot[data-expression="smile"] .qc-bot-eye,.qc-bot[data-expression="happy"] .qc-bot-eye {height:4px;width:8px;border-radius:13px 7px 2px 2px;transform:translateY(1px);}
    .qc-bot[data-expression="happy"] .qc-bot-blush {opacity:.8;}
    .qc-bot[data-expression="wonder"] .qc-bot-eye {height:10px;width:8px;border-radius:50%;}
    .qc-bot[data-expression="curious"] .qc-bot-eyes {transform:translate(2px,-1px);}
    .qc-bot[data-expression="determined"] .qc-bot-eye {height:6px;transform:rotate(-8deg);}
    .qc-bot[data-expression="determined"] .qc-bot-eye+ .qc-bot-eye {transform:rotate(8deg);}
    /* 快速动作的粒子层已迁到 motion-quick.js 的 .qc-fx */
    @keyframes qc-stage-sway {0%,100%{transform:none}20%{transform:rotate(-5deg)}55%{transform:rotate(5deg)}80%{transform:rotate(-2deg)}}
    @keyframes qc-stage-float {0%,100%{transform:none}12%{transform:scale(1.03,.97)}40%{transform:translateY(-6px) rotate(-4deg)}70%{transform:translateY(-4px) rotate(4deg)}90%{transform:translateY(1px) scale(1.03,.97)}}
    @keyframes qc-stage-bow {0%,100%{transform:none}16%{transform:translateY(-1px)}42%,60%{transform:translateY(2px) rotate(10deg) scaleY(.92)}82%{transform:rotate(-2deg)}}
    @keyframes qc-stage-magic {0%,100%{transform:none}20%{transform:rotate(-7deg) scale(.98,1.02)}46%{transform:rotate(6deg) translateY(-3px)}68%{transform:rotate(-3deg)}84%{transform:rotate(1deg)}}
    @keyframes qc-stage-dance {0%,100%{transform:none}15%,55%{transform:rotate(-8deg) translateY(-2px)}35%,75%{transform:rotate(8deg) scale(1.03,.97)}90%{transform:rotate(-2deg)}}
    @keyframes qc-stage-salute {0%,100%{transform:none}20%{transform:scale(.97,1.04)}45%,65%{transform:rotate(-5deg) translateY(-2px)}84%{transform:scale(1.03,.98)}}
    @keyframes qc-stage-read {0%,100%{transform:none}28%,62%{transform:rotate(5deg) translateY(1px)}80%{transform:rotate(-3deg)}}
    @keyframes qc-stage-look {0%,100%{transform:none}25%{transform:rotate(-7deg)}55%{transform:rotate(6deg)}78%{transform:rotate(-2deg)}}
    @keyframes qc-stage-stretch {0%,100%{transform:none}24%{transform:scale(.94,1.09) translateY(-2px)}52%{transform:rotate(-4deg) scale(.96,1.06)}72%{transform:rotate(4deg)}88%{transform:scale(1.03,.97)}}
    @media(prefers-reduced-motion:reduce) {
      .qc-bot[data-performance] *{animation:none!important;transition:none!important}
      .qc-fx,.qc-epic{display:none}
    }
  `;
  Q.mascot.CSS += css;

  /* ---------- 表演层（快速 / 史诗共用） ---------- */
  const EPIC_NODES = 130;           // 史诗单次节点上限（场景变复杂后放宽）
  const FX_NODES = 10;              // 快速动作的特效层节点上限
  let extraCss = '';
  const active = new Map();
  let stageToken = 0;

  /* 曲线库分文件放（motion-quick / motion-epic），统一从这里注入：
     Q.mascot.CSS 给衣橱自己建的 <style> 用，shadow 里只维护一个标签。 */
  function injectCss(str) {
    if (!str) return;
    extraCss += str;
    Q.mascot.CSS += str;
    // mount() 闭包里是加载时的 CSS 快照，后加的样式只能靠 start() 建的这个标签生效
    const st = Q.S && Q.S.shadow && Q.S.shadow.querySelector('[data-motion-style]');
    if (st) st.textContent = css + extraCss;
  }

  function define(list, cssText) {
    Object.keys(list || {}).forEach((id) => { actions[id] = Object.assign({ id, tier: 'epic' }, list[id]); });
    injectCss(cssText, 'epic');
  }

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const MOODS = ['sleepy','dizzy','strain','daze'];

  function cancel(node) {
    const entry = active.get(node);
    if (entry) {
      clearTimeout(entry.timer);
      entry.observer?.disconnect();
      stageToken++;                                  // 让还没回来的扩窗请求作废
      clearTimeout(entry.stageTimeout);
      if (entry.stage || entry.pending) { try { window.petAPI?.stageEnd?.(); } catch (e) {} }
      active.delete(node);
    }
    if (!node) return;
    if (node.dataset.propWas) {
      node.dataset.prop = node.dataset.propWas;
      delete node.dataset.propWas;
    }
    for (const k of ['performance','pose','expression','effect','stage','tier','preparing','reduced','fxGlyph']) delete node.dataset[k];
    node.style.removeProperty('--act-ms');
    node.querySelectorAll('.qc-fx,.qc-stage-particles,.qc-scene,.qc-epic').forEach((n) => n.remove());
    const st = node.closest && node.closest('.stage');
    if (st) { delete st.dataset.epic; delete st.dataset.act; }
  }

  function blocked(node) {
    return !node || node.dataset.state!=='idle' || node.dataset.dragging || node.dataset.travel || node.dataset.form || node.dataset.pull || node.dataset.walk || node.dataset.focus==='1';
  }

  /* 舞台准备好才启动时钟，避免 resize 在半空中改变飞行轨迹。 */
  function openStage(a, node) {
    const api = window.petAPI;
    if (!api || typeof api.stageRequest !== 'function') { node.dataset.stage = 'full'; return; }
    const token = ++stageToken;
    const entry = active.get(node);
    entry.pending = true;
    node.dataset.preparing = '1';
    let settled = false;
    const ready = (res) => {
      if (token !== stageToken || active.get(node) !== entry) return;
      entry.pending = false;
      entry.stage = !!res?.granted;
      node.dataset.stage = res?.mode === 'full' ? 'full' : 'flat';
      delete node.dataset.preparing;
      // At the monitor's top edge a tall scene cannot fit. Use the existing
      // compact action, rather than sending the character outside the screen.
      if (res?.mode === 'flat' && actions[a.fallback]) {
        play(node, a.fallback, { quiet: true });
        return;
      }
      clearTimeout(entry.timer);
      entry.timer = setTimeout(() => cancel(node), a.ms + 330);
    };
    Promise.resolve(api.stageRequest({
      id: a.id,
      want: (a.stage && a.stage.want) || 0,
      mode: (a.stage && a.stage.mode) || 'fit',
      ttl: a.ms + 4000
    })).then((res) => {
      settled = true;
      // A cancelled request must never restore a newer performance's window.
      if (token !== stageToken || active.get(node) !== entry) return;
      if (entry.timedOut) { if (res?.granted) api.stageEnd(); return; }
      clearTimeout(entry.stageTimeout);
      requestAnimationFrame(() => ready(res));
    }).catch(() => { settled = true; ready(null); });
    entry.stageTimeout = setTimeout(() => {
      if (!settled && token === stageToken && active.get(node) === entry) {
        entry.timedOut = true;
        try { api.stageEnd(); } catch (e) {}
        ready(null);
      }
    }, 900);
  }

  function buildEpic(node, a) {
    const built = typeof a.scene === 'function' ? a.scene() : (a.scene || {});
    const add = (cls, html) => {
      if (!html) return;
      const el = document.createElement('span');
      el.className = 'qc-epic ' + cls;
      el.dataset.id = a.id;
      el.setAttribute('aria-hidden', 'true');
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

  /* 角色尺度的特效层：1 根 + ≤6 颗，锚在脚底中心，和本体同一条 --act-ms。 */
  function buildFx(node, a) {
    const groups = a.fx || [];
    if (!groups.length) return;
    const root = document.createElement('span');
    root.className = 'qc-fx';
    root.setAttribute('aria-hidden', 'true');
    if (a.fxAt) {
      root.style.setProperty('--fx-dx', (a.fxAt.dx || 0) + 'px');
      root.style.setProperty('--fx-dy', (a.fxAt.dy || 0) + 'px');
    }
    let html = '', total = 0;
    for (const g of groups) {
      const n = Math.max(1, g.n || 1);
      const colors = g.colors || ['#ffe3a4'];
      for (let i = 0; i < n && total < FX_NODES - 1; i++, total++) {
        const t = n > 1 ? i / (n - 1) : .5;
        const x = Math.round((t - .5) * 2 * (g.x == null ? 18 : g.x));
        const t0 = (g.t0 == null ? .26 : g.t0) + i * (g.stagger || .03);
        const ang = (g.k === 'burst' || g.k === 'orbit') ? (i * 360 / n).toFixed(1) : 0;
        html += '<i class="qc-fx-' + (g.k || 'rise') + '" style="'
          + '--i:' + i + ';--x:' + x + 'px;--y:' + (g.y == null ? 26 : g.y) + 'px;'
          + '--r:' + (g.r == null ? 46 : g.r) + 'px;--a:' + ang + 'deg;'
          + '--t:' + t0.toFixed(3) + ';--dur:' + (g.dur == null ? .42 : g.dur) + ';'
          + '--s:' + ((g.s == null ? 10 : g.s) + (i % 2)) + 'px;'
          + '--c:' + colors[i % colors.length] + '">' + (g.glyph || '✦') + '</i>';
      }
      if (total >= FX_NODES - 1) break;
    }
    root.innerHTML = html;
    node.append(root);
    if (Q.__motionDebug && total + 1 > FX_NODES) console.warn('[motion] fx node budget', a.id, total + 1);
  }

  function watch(node, a) {
    /* 只对「真正影响播放」的属性做反应。
       之前是任何属性变化都重新算一遍 blocked + mood：
       focus-client 每 500ms 重写一次 data-focus（值没变也会触发观察器），
       只要此时桌宠带着心情（比如光标停在它身上触发的 look），
       就会被这次无关写入顺带取消 —— 史诗演到一半断掉就是这么来的。 */
    const HARD = ['data-state', 'data-dragging', 'data-travel', 'data-form', 'data-pull', 'data-walk', 'data-focus'];
    const observer = new MutationObserver((records) => {
      const names = records.map((r) => r.attributeName);

      /* 心情：表演期间一律不理（右键选完菜单，光标还在桌宠身上，
         1 秒后就会触发 look，一次 9 秒的表演不该被这个打断） */
      if (names.indexOf('data-mood') >= 0 &&
          node.dataset.mood && !node.dataset.moodOut && !node.dataset.performance) {
        cancel(node);
        return;
      }

      /* 状态类：拖拽、答题中、走开、番茄钟专注 —— 这些才该让表演让位 */
      if (names.some((n) => HARD.indexOf(n) >= 0) && blocked(node)) cancel(node);
    });
    observer.observe(node, { attributes: true, attributeFilter: ['data-state','data-dragging','data-travel','data-form','data-pull','data-walk','data-focus','data-mood'] });
    active.set(node, { observer, stage: false, timer: setTimeout(() => cancel(node), a.ms + 330) });
  }

  function play(node,id,{quiet=false,preview=false,stage=true}={}) {
    const a=actions[id];if(!a || !node || (!preview && (blocked(node) || MOODS.includes(node.dataset.mood))))return false;
    cancel(node);
    if(!preview){Q.mascot.clearMood();if(!quiet)Q.mascot.say(a.line,a.sayMs || Math.max(3200,a.ms),false);}
    if(reduced.matches)return true;
    // Restart from a neutral frame; the same action can be replayed immediately.
    void node.offsetWidth;
    delete node.dataset.pull;   // 拉拽残留会叠在 .qc-bot-lean 上
    // 表演时亮出签名道具（和史诗里暴雨自带伞是同一个思路），结束后还原
    if (a.prop) {
      node.dataset.propWas = node.dataset.prop || 'none';
      node.dataset.prop = a.prop;
    }
    node.dataset.performance=id;node.dataset.pose=a.pose;node.dataset.expression=a.expression;node.dataset.effect=a.effect;
    node.dataset.tier=a.tier||'quick';
    node.style.setProperty('--act-ms',a.ms+'ms');
    if (preview) {
      const st = node.closest && node.closest('.stage');
      if (st) {
        if (a.tier === 'epic') st.dataset.epic = '1'; else delete st.dataset.epic;
        // 快速动作也要上表演舞台，不然 2.8 倍预览会把特效裁掉
        if (stage !== false && a.tier !== 'epic') st.dataset.act = '1'; else delete st.dataset.act;
      }
    }

    watch(node, a);
    if (a.tier === 'epic') {
      node.dataset.stage = preview ? 'full' : 'flat';
      buildEpic(node, a);
      if (!preview) openStage(a, node);
    } else if (stage !== false) {
      buildFx(node, a);
    }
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
    if(!Q.S.shadow.querySelector('[data-motion-style]')){const style=document.createElement('style');style.dataset.motionStyle='1';style.textContent=css+extraCss;Q.S.shadow.append(style);}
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
        const theme=themed(Q.mascot.getWear());
        const gentle=actions[theme]?.tier==='epic' ? actions[theme].fallback : theme;
        const choices=[gentle,'stretch','hello','dance','balance','spring','nod'].filter(id=>actions[id]&&id!==lastAction);
        const id=choices[Math.floor(Math.random()*choices.length)];if(perform(id,{quiet:true}))lastAction=id;
      }
      idleTimer=setTimeout(idle,26000+Math.random()*18000);
    }
    idleTimer=setTimeout(idle,28000);
  }
  reduced.addEventListener('change',()=>{if(reduced.matches)for(const node of active.keys())cancel(node);});
  window.addEventListener('pagehide',()=>{clearTimeout(idleTimer);for(const node of active.keys())cancel(node);});
  Q.motion={actions,themed,perform,preview:(node,id,opts)=>play(node,id,{preview:true,quiet:true,...(opts||{})}),cancel,start,define,injectCss};
})();
