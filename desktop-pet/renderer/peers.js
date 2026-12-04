/* ============================================================
 * 访客层渲染
 * ------------------------------------------------------------
 * 只做四件事：建节点、把归一化坐标插值成屏幕位置、播场景、画气泡。
 * 网络、窗口、系统调用都不在这里。
 *
 * 三个必须遵守的约定：
 *   1. 不调用 Q.mascot.mount()：一 mount 就会接管点击穿透
 *   2. Q.motion.start() 在没 mount 时会提前 return，所以样式要自己注入
 *   3. .qc-bot 本体不参与缩放/位移，交给 .qc-peer-scale 和 .qc-peer
 * ============================================================ */
(function () {
  const Q = window.__QC;
  const api = window.petAPI;
  const P = Q && Q.proto;

  if (!Q || !Q.mascot || !Q.director || !P || !api) {
    console.error('[peers] 依赖没加载全');
    return;
  }

  /* ---------------- 样式注入 ---------------- */

  Q.ensureHost();
  const shadow = Q.S.shadow;

  /* Q.mascot.CSS 此刻已经包含 motion-quick 追加的 22 个动作曲线。
     不注入它，远端桌宠就是一堆裸 DOM。 */
  const base = document.createElement('style');
  base.setAttribute('data-qc-style', 'peers-mascot');
  base.textContent = Q.mascot.CSS;
  shadow.appendChild(base);

  /* 覆盖样式走 link，保持 css 文件可读；放在 mascot 之后才压得住 */
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = './peers.css';
  shadow.appendChild(link);

  const layer = document.createElement('div');
  layer.className = 'qc-peer-layer';
  shadow.appendChild(layer);

  /* 木牌 / 铃铛 / 活动气泡的样式：和主窗共用 peer-extra.js 这一份 */
  try { if (Q.peerExtra) Q.peerExtra.mount(); } catch (e) {}

  /* ---------------- 节点 ---------------- */

  const nodes = new Map();     // fp -> node
  let petScale = 1;
  /* 我刚进房时，房里本来就有的人不会「走进来」（那样不对，他们早就站在那儿了）。
     但一声不响也怪，所以只让最先出现的那只朝我挥一下手，不是全体起立。 */
  let welcomed = false;

  function shortFp(fp) { return String(fp || '').slice(0, 4); }

  function createNode(p) {
    const root = document.createElement('div');
    root.className = 'qc-peer';
    root.dataset.fp = p.fp;

    const scaleBox = document.createElement('div');
    scaleBox.className = 'qc-peer-scale';
    scaleBox.style.transform = 'scale(' + petScale + ')';

    const bot = document.createElement('span');
    bot.className = 'qc-bot';
    bot.dataset.state = 'idle';
    bot.innerHTML = Q.mascot.BOT_INNER;

    scaleBox.appendChild(bot);
    root.appendChild(scaleBox);

    const name = document.createElement('span');
    name.className = 'qc-name';
    name.textContent = p.nick || shortFp(p.fp);
    root.title = '拖动摆放 · 只改变你这边的位置';
    root.appendChild(name);

    /* 鼠标停在它头上时才出现的一行字：他现在在干什么 */
    const act = document.createElement('span');
    act.className = 'qc-act-chip';
    root.appendChild(act);

    layer.appendChild(root);

    return {
      fp: p.fp,
      root: root,
      scaleBox: scaleBox,
      bot: bot,
      name: name,
      act: act,
      actText: '',
      bubbleId: '',
      x: null, y: null, tx: 0, ty: 0,
      entered: false, animating: false, bubbleTimer: null
    };
  }

  function applyLook(bot, p) {
    bot.dataset.skin = p.skin || 'blue';
    const wear = p.wear || {};
    for (const k of P.WEAR_SLOTS) {
      bot.dataset[k] = wear[k] || 'none';
    }
    bot.dataset.state = p.st === 'walk' ? 'idle' : (p.st || 'idle');
    /* 只在「远端表情真的变了」时写。原来无条件 delete，
       鼠标靠近的 look 活不过一个帧间隔（20Hz），等于没接上。 */
    if (p.md) { if (bot.dataset.mood !== p.md) bot.dataset.mood = p.md; }
    else if (bot.dataset.mood && bot.dataset.mood !== 'look') delete bot.dataset.mood;
  }

  function place(n, x, y) {
    n.root.style.transform = 'translate3d(' + x.toFixed(2) + 'px,' + y.toFixed(2) + 'px,0)';
    pumpHitRects();
  }

  function ctxFor(n) {
    return {
      actor: n.scaleBox,
      bot: n.bot,
      layer: layer,
      x: n.x || 0,
      y: n.y || 0,
      scale: petScale
    };
  }

  /* ---------------- 插值 ---------------- */

  const TAU = 0.120;          // 120ms 指数平滑
  let raf = 0;
  let lastT = 0;

  function tick(t) {
    if (!lastT) lastT = t;
    const dt = Math.min(0.05, Math.max(0.001, (t - lastT) / 1000));
    lastT = t;

    let moving = false;
    for (const n of nodes.values()) {
      if (n.animating || n.dragging || n.x == null) continue;
      const dx = n.tx - n.x;
      const dy = n.ty - n.y;
      if (Math.abs(dx) < 0.2 && Math.abs(dy) < 0.2) {
        if (n.x !== n.tx || n.y !== n.ty) {
          n.x = n.tx; n.y = n.ty;
          place(n, n.x, n.y);
        }
        continue;
      }
      const k = 1 - Math.exp(-dt / TAU);
      n.x += dx * k;
      n.y += dy * k;
      place(n, n.x, n.y);
      moving = true;
    }

    if (moving) {
      raf = requestAnimationFrame(tick);
    } else {
      raf = 0;
      lastT = 0;
    }
  }

  function kick() {
    if (!raf) raf = requestAnimationFrame(tick);
  }

  /* ---------------- 入场队列 ---------------- */

  const queue = [];
  let running = 0;

  function pickStyle(cfg) {
    const s = cfg && cfg.entrance;
    if (['portal','door','edge','comet','beam','bloom'].includes(s)) return s;
    return ['portal', 'door', 'edge', 'comet', 'beam', 'bloom'][Math.floor(Math.random() * 6)];
  }

  function enqueue(n, style, onDone) {
    if (queue.length >= 8) queue.shift();
    // 入场期间先把昵称牌藏起来，否则牌子会先落在终点，像宠物「掉队」了
    n.root.dataset.entering = '1';
    // 排队中的先隐藏：不然它会静态站在终点，轮到它时又「凭空出现」一次。
    // 用 data 属性而不是内联 opacity —— 内联会压过 [data-lost] 的淡出。
    n.root.dataset.queue = '1';
    queue.push({ n: n, style: style, onDone: onDone });
    pump();
  }

  function pump() {
    if (running >= 2 || !queue.length) return;
    const job = queue.shift();
    const n = job.n;
    if (!nodes.has(n.fp)) { setTimeout(pump, 60); return; }

    running += 1;
    n.animating = true;
    delete n.root.dataset.queue;
    Q.director.play(n.fp, 'entrance_' + job.style, ctxFor(n)).then((r) => {
      n.animating = false;
      delete n.root.dataset.entering;
      if (r.status === 'done' && nodes.has(n.fp)) {
        n.x = n.tx;
        n.y = n.ty;
        place(n, n.x, n.y);
        if (job.onDone) job.onDone();
      }
      running -= 1;
      // 两段之间留 600ms，别让 8 个人一起冲进来
      setTimeout(pump, 600);
    });
  }

  function fadeIn(n) {
    n.animating = true;
    Q.director.play(n.fp, 'entrance_fade', ctxFor(n)).then(() => {
      n.animating = false;
      n.x = n.tx;
      n.y = n.ty;
      place(n, n.x, n.y);
    });
  }

  /* ---------------- 打招呼 ---------------- */

  function greet(n) {
    try { Q.motion.preview(n.bot, 'hello'); } catch (e) {}
    try { api.peerCommand('greet'); } catch (e) {}
  }

  /* ---------------- 气泡 ---------------- */

  function sayOn(n, nick, text, ms, img, id) {
    const b = n.bot.querySelector('.qc-bot-bubble');
    if (!b) return;
    const t = b.querySelector('.qc-bot-bubble-txt');
    const who = nick ? nick + '：' : '';
    const line = who + String(text || '');
    /* 聊天正文现在可以写很长，桌面气泡只留前 140 个字：
       完整内容在面板里看，气泡太大会糊住半个屏幕。 */
    const preview = Array.from(line).length > 140
      ? Array.from(line).slice(0, 140).join('') + '…'
      : line;

    /* 上一句的照片要清掉，否则「说完照片再说文字」会一直挂着旧图 */
    const old = b.querySelector('.qc-bot-bubble-img');
    if (old) old.remove();

    if (img && img.thumb) {
      t.textContent = who + '📷 照片';
      const im = document.createElement('img');
      im.className = 'qc-bot-bubble-img';
      im.src = String(img.thumb);
      im.alt = '照片';
      b.appendChild(im);
      b.title = line ? line : (nick ? nick + ' 发来一张照片' : '发来一张照片');
    } else {
      t.textContent = preview;
      b.title = line;
    }
    b.dataset.show = '1';
    /* 撤回要能对上号：记住这条泡是哪条消息 */
    n.bubbleId = id ? String(id) : '';

    // 靠近左右边缘时翻边，靠近顶部时挂到下面（复用桌宠自带的选择器）
    if (n.x < 280) n.bot.dataset.bubble = 'right';
    else delete n.bot.dataset.bubble;
    if (n.y < 150) n.bot.dataset.v = 'down';
    else delete n.bot.dataset.v;

    clearTimeout(n.bubbleTimer);
    n.bubbleTimer = setTimeout(() => {
      delete b.dataset.show;
      n.bubbleId = '';
      n.bubbleTimer = null;
    }, ms || 4200);
  }

  /* ---------------- 双人「替身接触」 ----------------
   * 主窗和访客层没有共享坐标系，两只桌宠本来永远碰不到一起。
   * 做接触类动作时：把自己的本体临时藏起来（主窗里 opacity:0），
   * 在访客层放一个自己的替身，两只都在这一层里走位 —— 这样才真的能碰到。
   * 演完立刻撤替身、恢复本体。
   *
   * 三条安全线：
   *   1. 主进程没确认「已隐藏本体」就整个跳过，绝不出现两只自己
   *   2. 全程 3.2 秒硬超时，任何异常都走 cleanup 恢复本体
   *   3. 同一时刻只允许一场
   */
  let contactBusy = false;
  let selfSceneBusy = false;   // 本地恶作剧占着替身时，击掌要让路
  let lastSelf = null;
  let lastVp = null;
  let lastCfg = {};

  function starBurst(x, y, s) {
    const d = document.createElement('div');
    d.className = 'qc-peer-burst';
    d.style.left = x + 'px';
    d.style.top = (y - 72 * s) + "px";    /* 抬到头顶：贴在脚底会被宠物身体挡住 */
    d.innerHTML = '<b></b><i></i><i></i><i></i><i></i><i></i><i></i>';
    layer.appendChild(d);
    setTimeout(function () { d.remove(); }, 1500);
    return d;
  }

  function contactDuo(n, id) {
    if (n && n.dragging) return Promise.resolve(true);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve(false);
    /* 替身同一时刻只能有一个：击掌和本地恶作剧都要藏本体 + 放替身，
       两边撞在一起就会出现两只自己。 */
    if (contactBusy || selfSceneBusy || !lastSelf || !lastVp || !n || n.x == null || n.animating) {
      return Promise.resolve(false);
    }
    contactBusy = true;

    const s = petScale;
    const p1 = toLocal(P.clamp(lastSelf.nx, 0, 1), P.clamp(lastSelf.ny, 0, 1), lastVp);
    const p2 = { x: n.x, y: n.y };
    const keepX = n.x;
    const keepY = n.y;
    /* 两只在同一高度碰面：取靠上的那个 y，避免一只站在任务栏底下 */
    const midY = Math.min(p1.y, p2.y);
    const midX = (p1.x + p2.x) / 2;
    const gap = 38 * s;
    const a1 = { x: midX - gap, y: midY };
    const a2 = { x: midX + gap, y: midY };

    let selfNode = null;
    let animA = null;
    let animB = null;
    let guard = 0;
    let burstTimer = 0;
    let ballTimer = 0;
    let ball = null;
    let cleaned = false;

    /* 只清一次。原来用 contactBusy 当「已清过」的标记，
       守卫计时器先跑到就会把后来的清理全部挡掉，替身会永久留在屏幕上。 */
    function cleanup() {
      if (cleaned) return;
      cleaned = true;
      n.cancelContact = null;
      contactBusy = false;
      if (guard) clearTimeout(guard);
      if (burstTimer) clearTimeout(burstTimer);
      if (ballTimer) clearTimeout(ballTimer);
      try { ball && ball.remove(); } catch (e) {}
      ball = null;
      /* fill:'forwards' 的动画结束后仍然压着 style.transform，
         不 cancel 的话这只桌宠从此再也动不了。 */
      try { animA && animA.cancel(); } catch (e) {}
      try { animB && animB.cancel(); } catch (e) {}
      try { selfNode && selfNode.root.remove(); } catch (e) {}
      try { api.peerCommand('ghost', { on: false }); } catch (e) {}
      try {
        n.animating = false;
        n.x = keepX;
        n.y = keepY;
        n.tx = keepX;
        n.ty = keepY;
        place(n, keepX, keepY);
      } catch (e) {}
    }

    n.cancelContact = cleanup;

    /* 先让主进程藏本体。返回 ok 才继续，否则这一场直接作废。 */
    return Promise.resolve(api.peerCommand('ghost', { on: true, ms: 3600 }))
      .then(function (r) {
        if (!r || !r.ok || cleaned || nodes.get(n.fp) !== n) { cleanup(); return false; }

        Q.director.cancel(n.fp, 'contact');
        n.animating = true;
        guard = setTimeout(function () { cleanup(); }, 3200);

        selfNode = createNode({
          fp: '__self__',
          nick: '',
          skin: lastSelf.skin,
          wear: lastSelf.wear,
          st: lastSelf.st || 'idle'
        });
        selfNode.root.dataset.self = '1';
        applyLook(selfNode.bot, {
          skin: lastSelf.skin, wear: lastSelf.wear,
          st: lastSelf.st || 'idle', md: lastSelf.md
        });
        selfNode.root.style.transform = 'translate3d(' + p1.x + 'px,' + p1.y + 'px,0)';

        const DUR = 2400;
        const hop = id === 'duo_passball' ? 30 : 22;
        function keys(from, to) {
          return [
            { transform: 'translate3d(' + from.x + 'px,' + from.y + 'px,0)', offset: 0, easing: 'cubic-bezier(.22,.7,.3,1)' },
            { transform: 'translate3d(' + to.x + 'px,' + to.y + 'px,0)', offset: 0.34, easing: 'cubic-bezier(.2,.65,.3,1)' },
            { transform: 'translate3d(' + to.x + 'px,' + (to.y - hop * s) + 'px,0)', offset: 0.48, easing: 'cubic-bezier(.45,0,.8,.4)' },
            { transform: 'translate3d(' + to.x + 'px,' + to.y + 'px,0)', offset: 0.58 },
            { transform: 'translate3d(' + to.x + 'px,' + to.y + 'px,0)', offset: 0.66, easing: 'cubic-bezier(.4,0,.2,1)' },
            { transform: 'translate3d(' + from.x + 'px,' + from.y + 'px,0)', offset: 1 }
          ];
        }
        const opt = { duration: DUR, easing: 'linear', fill: 'forwards' };
        animA = selfNode.root.animate(keys(p1, a1), opt);
        animB = n.root.animate(keys(p2, a2), opt);

        /* 传球必须有球：以前 duo_passball 和击掌共用同一套关键帧，
           只有 hop 高 8px，看起来完全一样。这里补一颗真的在两人之间往返的球。 */
        if (id === 'duo_passball') {
          ballTimer = setTimeout(function () {
            if (cleaned || nodes.get(n.fp) !== n) return;
            const b = document.createElement('div');
            b.className = 'qc-peer-ball';
            b.style.left = p1.x + 'px';
            b.style.top = (p1.y - 40 * s) + 'px';
            layer.appendChild(b);
            ball = b;
            const dx = p2.x - p1.x;
            const dy = p2.y - p1.y;
            const fly = b.animate([
              { transform: 'translate3d(0,0,0) scale(.7)', offset: 0 },
              { transform: 'translate3d(' + (dx * .5).toFixed(1) + 'px,' + (dy * .5 - 44 * s).toFixed(1) + 'px,0) scale(1.12)', offset: .5 },
              { transform: 'translate3d(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px,0) scale(.7)', offset: 1 }
            ], { duration: 620, easing: 'cubic-bezier(.35,.6,.35,1)', fill: 'forwards' });
            fly.onfinish = function () {
              if (cleaned || !ball) return;
              const back = ball.animate([
                { transform: 'translate3d(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px,0) scale(.7)', offset: 0 },
                { transform: 'translate3d(' + (dx * .45).toFixed(1) + 'px,' + (dy * .45 - 52 * s).toFixed(1) + 'px,0) scale(1.15)', offset: .5 },
                { transform: 'translate3d(0,0,0) scale(.7)', offset: 1 }
              ], { duration: 700, easing: 'cubic-bezier(.35,.6,.35,1)', fill: 'forwards' });
              back.onfinish = function () { try { ball && ball.remove(); } catch (e) {} ball = null; };
            };
          }, Math.round(DUR * 0.24));
        }

        /* 相遇的瞬间炸一圈星，为的是让「碰到」读得出来 */
        burstTimer = setTimeout(function () {
          if (cleaned || nodes.get(n.fp) !== n) return;
          starBurst(midX, midY, s);
          try { Q.motion.preview(selfNode.bot, 'spring'); } catch (e) {}
          try { Q.motion.preview(n.bot, 'hello'); } catch (e) {}
        }, Math.round(DUR * 0.46));

        return Promise.all([
          animA.finished.catch(function () {}),
          animB.finished.catch(function () {})
        ]).then(function () { cleanup(); return true; });
      })
      .catch(function () { cleanup(); return false; });
  }

  /* ---------------- 我自己的恶作剧 ----------------
   * 「巨人踩踏」「横穿屏幕」是「我的桌宠在对方屏幕上做动作」。
   * 原来本地也推一条 prank 事件，但那会演在**对面那只**身上 ——
   * 于是自己屏幕上是别人变大、别人屏幕上才是我变大，两边完全对不上。
   *
   * 现在本地这样演：先把本体藏起来（和击掌同一套 ghost 机制），
   * 在这一层放一个自己的替身，播同一个场景，播完撤掉。
   */
  function selfPrank(kind) {
    if (!lastSelf || !lastVp || selfSceneBusy || contactBusy) return;
    const SCENE = {
      giant: 'prank_giant',
      runby: 'prank_runby',
      fakecursor: 'prank_fakecursor',
      peek: 'prank_peek',
      /* 晃窗 / 抢鼠标没有同名场景：演一个探头，至少让人知道「我动手了」 */
      shake: 'prank_peek',
      steal: 'prank_peek'
    };
    const name = SCENE[String(kind || '')] || 'prank_peek';
    if (!Q.sceneRegistry || !Q.sceneRegistry[name]) return;

    const p = toLocal(P.clamp(lastSelf.nx, 0, 1), P.clamp(lastSelf.ny, 0, 1), lastVp);
    let node = null;
    let finished = false;
    let guard = 0;

    function cleanup() {
      if (finished) return;
      finished = true;
      selfSceneBusy = false;
      if (guard) clearTimeout(guard);
      try { node && node.root.remove(); } catch (e) {}
      try { api.peerCommand('ghost', { on: false }); } catch (e) {}
    }

    selfSceneBusy = true;
    Promise.resolve(api.peerCommand('ghost', { on: true, ms: 3000 }))
      .then(function (r) {
        /* 主进程没确认「本体已经藏好」就整个跳过：宁可这次不演，
           也不能让屏幕上同时出现两只自己。 */
        if (!r || !r.ok || finished) { cleanup(); return; }
        node = createNode({
          fp: '__self_scene__', nick: '',
          skin: lastSelf.skin, wear: lastSelf.wear, st: lastSelf.st || 'idle'
        });
        node.root.dataset.self = '1';
        applyLook(node.bot, {
          skin: lastSelf.skin, wear: lastSelf.wear,
          st: lastSelf.st || 'idle', md: lastSelf.md
        });
        node.x = p.x;
        node.y = p.y;
        node.root.style.transform = 'translate3d(' + p.x + 'px,' + p.y + 'px,0)';
        guard = setTimeout(cleanup, 2800);
        Q.director.play(node.fp, name, ctxFor(node))
          .then(cleanup)
          .catch(cleanup);
      })
      .catch(cleanup);
  }

  /* 不需要接触的动作：远端由导演播，本地让主窗自己表演 */
  function fallbackDuo(n, id) {
    Q.director.play(n.fp, id, ctxFor(n));
    try { api.peerCommand('duo-local', { id: id }); } catch (e) {}
  }

  /* ---------------- 事件 ---------------- */

  function playPat(n) {
    n.root.dataset.pat = '1';
    try { Q.motion.preview(n.bot, 'nod'); } catch (e) {}
    setTimeout(() => { delete n.root.dataset.pat; }, 950);
  }

  /* 对面有提醒响了。只给一个铃铛和抬头动作，不带任何文字 ——
     提醒标题不过网，这是对方自己的事。 */
  function playNotice(n) {
    sayOn(n, '', '🔔 有提醒', 2600);
    try { Q.motion.preview(n.bot, 'nod'); } catch (e) {}
    n.root.dataset.notice = '1';
    setTimeout(() => { delete n.root.dataset.notice; }, 2600);
  }

  /* 有人叮我：铃铛从它头顶飞起来 + 抖一下。声音在主窗放（见 peer-net），
     这一层可能正在「共享屏幕时回避」被收起。 */
  function playDing(n) {
    try {
      const bx = n.x == null ? 0 : n.x;
      const by = n.y == null ? 0 : n.y;
      Q.peerExtra.bell(bx, by - 66 * petScale, layer);
    } catch (e) {}
    n.root.dataset.ding = '1';
    setTimeout(() => { delete n.root.dataset.ding; }, 640);
    sayOn(n, '', '🔔 叮！', 1600);
  }

  function handleEvent(ev) {
    if (!ev) return;
    /* 我自己的恶作剧：演在自己身上，不受「允许摸头」影响 */
    if (ev.k === 'prank-self') { selfPrank(ev.kind); return; }
    if (!ev.fp) return;
    /* 这个开关之前只在设置里躺着，从没生效过。
       「允许摸头 / 跟我说话」关掉就该真的什么都不播。
       叮有自己的开关（peerAllowDing），不受这条影响。 */
    if (lastCfg && lastCfg.allowPat === false && ev.k !== 'ding') return;
    const n = nodes.get(ev.fp);
    if (!n || (n.dragging && ev.k !== 'chat')) return;
    /* 对方正在隐身：聊天和叮照收（人还在，只是不想露脸），
       但特效一律不播 —— 一只半透明的宠物在那儿放巨人 / 彗星，
       看起来像「鬼在动」，而且会让人误以为他已经回来了。
       撤回要放行，否则隐身之后之前发的泡泡收不回来。 */
    if (n.root.dataset.hid === '1' &&
        ev.k !== 'chat' && ev.k !== 'recall' && ev.k !== 'ding' && ev.k !== 'notice') return;

    if (ev.k === 'chat') {
      sayOn(n, ev.nick, ev.text, ev.ms, ev.img, ev.mid);
      if (ev.emoji) {
        /* 每个表情有自己的动作；老版本没有映射表时退回 magic，
           至少还能「有反应」，不会发了表情对面一动不动。 */
        const act = (Q.peerExtra && Q.peerExtra.emojiAction)
          ? Q.peerExtra.emojiAction(ev.text)
          : '';
        try { Q.motion.preview(n.bot, act || 'magic'); } catch (e) {}
      }
    } else if (ev.k === 'recall') {
      /* 撤回的消息如果还在气泡上，立刻收掉 */
      if (n.bubbleId && n.bubbleId === ev.id) {
        const b = n.bot.querySelector('.qc-bot-bubble');
        if (b) delete b.dataset.show;
        clearTimeout(n.bubbleTimer);
        n.bubbleId = '';
      }
    } else if (ev.k === 'ding') {
      playDing(n);
    } else if (ev.k === 'action') {
      try { Q.motion.preview(n.bot, String(ev.id || 'hello')); } catch (e) {}
    } else if (ev.k === 'notice') {
      playNotice(n);
    } else if (ev.k === 'pat') {
      playPat(n);
    } else if (ev.k === 'duo') {
      const id = String(ev.id || 'duo_wave');
      /* 击掌 / 传球做成「替身接触」：两只真的走到一起。
         其余动作（招手、跳舞）仍然各播各的，因为不需要碰到。 */
      const wantContact = (id === 'duo_highfive' || id === 'duo_passball') &&
        lastCfg.duoContact !== false && lastSelf && lastVp;
      if (wantContact) {
        contactDuo(n, id).then(function (ok) {
          if (!ok) fallbackDuo(n, id);
        });
      } else {
        fallbackDuo(n, id);
      }
    } else if (ev.k === 'prank') {
      /* 主进程的 kind 里有 steal / shake，场景表里没有同名动画。
         以前直接拼 'prank_' + kind，找不到就静默什么都不播，
         看起来就变成「抢鼠标和探头一模一样」。这里显式各自映射。 */
      const KIND_SCENE = { steal: 'fakecursor', shake: 'runby' };
      const kind = String(ev.kind || 'peek');
      const name = 'prank_' + (KIND_SCENE[kind] || kind);
      if (Q.sceneRegistry && Q.sceneRegistry[name]) {
        Q.director.play(n.fp, name, ctxFor(n));
      } else {
        Q.director.play(n.fp, 'prank_peek', ctxFor(n));
      }
    }
  }

  /* ---------------- 快照 ---------------- */

  function toLocal(nx, ny, vp) {
    const a = vp.area;
    const b = vp.bounds;
    return {
      x: (a.x + nx * a.width) - b.x,
      y: (a.y + ny * a.height) - b.y
    };
  }

  /* 多人挤在同一点时摊开。
     真机 8 人测试发现的：所有人都用默认位置（屏幕右下角）时，
     7 只远端桌宠的坐标完全一样，会叠成一只，看起来像「房间里只有我」。
     按指纹排序后左右交替让位，顺序稳定、不会每帧抖。
     只改「画在哪」，不改对方发来的真实坐标。 */
  // Local arrangement is intentionally independent of all incoming nx/ny values.
  const layout = window.PeerLayout;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('peer-local-layout-v1') || '{}'); } catch (_) {}
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) saved = {};
  function remember(fp, point) {
    saved[fp] = layout.encode(point, lastVp);
    // Bound local storage even when joining many different rooms.
    const keys = Object.keys(saved);
    for (const key of keys.slice(0, Math.max(0, keys.length - 100))) delete saved[key];
    try { localStorage.setItem('peer-local-layout-v1', JSON.stringify(saved)); } catch (_) {}
  }
  function layoutTargets(peers, vp) {
    const map = new Map();
    for (const p of peers.filter(p => p && p.fp)) {
      let pos = saved[p.fp];
      if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) {
        const occupied = [...nodes.values()].map(n => ({x:n.tx,y:n.ty}));
        let point;
        for (let slot = 0; slot < 32; slot++) {
          point = layout.decode({x:0.72 - (slot % 6) * 0.115, y:0.86 - Math.floor(slot / 6) * 0.18}, vp, petScale);
          if (![...occupied, ...map.values()].some(q => Math.hypot(q.x-point.x,q.y-point.y)<75*petScale)) break;
        }
        remember(p.fp, point);
        pos = saved[p.fp];
      }
      map.set(p.fp, layout.decode(pos, vp, petScale));
    }
    return map;
  }

  let drag = null;
  let mouseActive = false;
  let mouseSentAt = 0;
  let offTimer = 0;
  let lastCursor = null;
  function diag(line) {
    try { api.sendPeerLog && api.sendPeerLog('[drag] ' + line); } catch (e) {}
  }
  /* 渲染层异常以前只进 shim.js 的 __petErrors 数组，从不外发到主进程日志，
     所以我们一直在读日志，却从来看不到真正的 JS 报错。 */
  function jsErr(line) {
    try { api.sendPeerLog && api.sendPeerLog('[js] ' + line); } catch (e) {}
  }
  window.addEventListener('error', function (e) {
    jsErr('error ' + String((e && e.message) || e).slice(0, 200) +
      ' @' + String((e && e.filename) || '').split(/[\\/]/).pop() + ':' + ((e && e.lineno) || 0));
  });
  window.addEventListener('unhandledrejection', function (e) {
    const r = e && e.reason;
    jsErr('reject ' + String((r && r.message) || r).slice(0, 200));
  });
  /* 进入立刻接管，离开延迟 140ms 并再用「外扩一圈」的盒子确认一次。
     不做滞回的话，鼠标停在判定边界上会让穿透/非穿透几赫兹地来回切，
     光标就在桌面箭头和 grab 之间不停闪。 */
  let hoverSince = 0;   // 光标连续停在宠物上的起点，用来给「补拖动」设门槛
  function mouseInput(active) {
    const now = performance.now();
    if (active) {
      if (offTimer) { clearTimeout(offTimer); offTimer = 0; }
      if (!mouseActive) hoverSince = Date.now();
      if (mouseActive && now - mouseSentAt < 700) return;
      mouseActive = true;
      mouseSentAt = now;
      try { if (api.peerMouse) api.peerMouse(true); } catch (e) {}
      return;
    }
    if (!mouseActive || offTimer) return;
    offTimer = setTimeout(function () {
      offTimer = 0;
      if (lastCursor && hitPet(lastCursor.x, lastCursor.y, true)) return;
      mouseActive = false;
      hoverSince = 0;
      mouseSentAt = performance.now();
      try { if (api.peerMouse) api.peerMouse(false); } catch (e) {}
    }, 140);
  }
  /* 拖动优先级最高：正在播动画的访客也必须能抓。
     以前这里把 animating 排除掉，多人房里只要有一只卡在动画状态
     （接触动画被顶掉、场景超时没清干净），玩家就完全拖不动它。

     另一个更隐蔽的坑：命中区半宽 38*1.5=57px，而默认访客间距只有 115px，
     相邻两只的判定框几乎必然重叠。旧实现用 reverse().find() 取「最后插入」的，
     于是总是抓到排在后面的那一只，前面那只永远拖不动（朋友那边顺序不同，所以能拖）。
     现在改成按「离鼠标最近」选，并把半宽收到 30。 */
  /* 命中盒直接取 .qc-bot 的真实矩形（已包含外层 scale），不再用固定像素系数猜。
     forExit=true 时外扩 10px：离开要跨出更远才算离开，鼠标停在边界上不会来回抖。 */
  /* 贴图真实尺寸（已含外层缩放）。约束坐标时按它留边，
     不再用写死的 60/100，否则四周会空出一圈拖不进去的边框。 */
  function boxOf(n) {
    try {
      const r = n && n.bot && n.bot.getBoundingClientRect();
      if (r && r.width > 0 && r.height > 0) return { w: r.width, h: r.height };
    } catch (e) {}
    return null;
  }
  function hitPet(x, y, forExit) {
    let best = null;
    let bestD = Infinity;
    const pad = forExit ? 10 : 4;
    for (const n of nodes.values()) {
      if (n.dragging) continue;
      let r;
      try { r = n.bot.getBoundingClientRect(); } catch (e) { continue; }
      if (!r || (!r.width && !r.height)) continue;
      if (x < r.left - pad || x > r.right + pad) continue;
      if (y < r.top - pad || y > r.bottom + pad) continue;
      const d = Math.hypot(x - (r.left + r.right) / 2, y - (r.top + r.bottom) / 2);
      if (d < bestD) { bestD = d; best = n; }
    }
    return best;
  }
  /* 把命中盒上报给主进程。主进程拿它轮询系统光标，即使窗口失焦、
     mousemove 转发失效，鼠标移到宠物上时也能正常接管。 */
  let hitRectsAt = 0;
  let hitKey = '';
  let hitSeq = 0;        // 已发出的心跳序号：和主进程日志里的 seq 对得上
  let frameCount = 0;    // 渲染层心跳：停止增长就说明主线程卡住了
  /* 以前这里是一行永久 requestAnimationFrame 自转，只为给诊断数帧。
     代价是整个全屏透明窗口每秒被合成 60–165 次，永远不停 ——
     表现为桌宠自己的动画很流畅，系统里别的窗口（语音输入、按钮、拖动）
     却明显发涩。心跳用 setInterval 就够，不需要驱动合成。 */
  setInterval(function () { frameCount++; }, 100);
  function pumpHitRects(force) {
    const now = performance.now();
    if (!force && now - hitRectsAt < 200) return;
    hitRectsAt = now;
    const rects = [];
    for (const n of nodes.values()) {
      /* 不要再按 dataset.queue 过滤：入场队列标记一旦残留，
         这只就永远没有命中盒，主进程永远判它「不在光标下」，也就永远拖不动。 */
      let r;
      try { r = n.bot.getBoundingClientRect(); } catch (e) { continue; }
      if (!r || (!r.width && !r.height)) continue;
      rects.push({ x: r.left, y: r.top, w: r.width, h: r.height });
    }
    const key = rects.map(q => Math.round(q.x) + ',' + Math.round(q.y) +
      ',' + Math.round(q.w) + ',' + Math.round(q.h)).join(';');
    /* force 必须真的强制：以前这里无条件判重，导致 800ms 的「兜底上报」
       在宠物静止时一次都不发。只要首发丢了（窗口刚建 / 页面重载 / IPC 掉帧），
       主进程的命中盒就会永久空白 → 永远判「光标不在宠物上」→ 永远穿透。 */
    if (key === hitKey && !force) return;
    hitKey = key;
    hitSeq++;
    try { if (api.peerHitRects) api.peerHitRects(rects, {dragging: !!drag}); } catch (e) {}
  }

  window.addEventListener('mousemove', e => {
    if (drag) {
      /* 按着拖动时不可能没有左键。看不到左键 = 我们漏掉了 pointerup/mouseup
         （切窗口、系统弹窗、远程桌面、驱动丢事件）。以前这种残影要等 8 秒
         看门狗才清，期间这只宠物被标成 dragging，命中判定直接跳过它 ——
         用户看到的就是「拖了一次之后这只再也拖不动了」。 */
      if ((e.buttons & 1) === 0) {
        diag('up-lost buttons=' + e.buttons);
        endDrag();
        return;
      }
      drag.at = Date.now();          // 真的还按着：刷新看门狗，别误伤长按
      lastCursor = { x: e.clientX, y: e.clientY };
      return;
    }
    lastCursor = { x: e.clientX, y: e.clientY };
    /* 按下被吞掉时的自愈：左键明明是按下状态、我们却没有 drag。
       说明 pointerdown/mousedown 至少有一个没到页面（系统把窗口当成了穿透，
       但 forward 的 mousemove 还在送过来）。只要鼠标一动，就地把拖动接起来 ——
       用户的感觉是「按下去有点顿，但一拖就跟上了」，而不是「怎么都拖不动」。
       命中判定放在这里做，跟 pointerdown 走的是同一套。 */
    if ((e.buttons & 1) === 1 && e.buttons === 1 &&
        hoverSince && Date.now() - hoverSince > 250) {
      const n = hitPet(e.clientX, e.clientY);
      if (n) {
        diag('press-recovered x=' + Math.round(e.clientX) + ',' + Math.round(e.clientY) +
          ' ' + String(n.fp).slice(0, 4));
        try { Q.director.cancel(n.fp, 'local-drag'); } catch (err) {}
        beginDrag(n, e, 'mouse');
        return;
      }
    }
    mouseInput(!!hitPet(e.clientX, e.clientY));
  });
  /* 右键某位朋友：弹一个短菜单，只放最常用的四个动作。
     完整互动（含恶作剧、指定目标）仍然在好友面板里。 */
  window.addEventListener('contextmenu', (e) => {
    const n = hitPet(e.clientX, e.clientY);
    if (!n) return;
    e.preventDefault();
    lastCursor = { x: e.clientX, y: e.clientY };
    mouseInput(true);
    try { if (api.peerContext) api.peerContext(n.fp); } catch (err) {}
  });

  /* 统一的「开始拖」入口。pointerdown 和 mousedown 两条通道都走这里，
     保证无论 Pointer Events 有没有被系统吞掉，都只有一份拖动状态。 */
  function beginDrag(n, e, source) {
    const id = e.pointerId == null ? 1 : e.pointerId;
    /* 抓住就接管：把可能残留的接触动画 / 动画标记一并清掉，
       否则节点会一直以 animating 状态被排到互动之外。 */
    try { if (n.cancelContact) n.cancelContact(); } catch (err) {}
    n.animating = false;
    drag = { n: n, dx: e.clientX - n.x, dy: e.clientY - n.y, id: id, at: Date.now(), src: source || 'pointer' };
    try { if (api.peerDrag) api.peerDrag(true); } catch (err) {}
    n.dragging = true;
    n.root.dataset.dragging = '1';
    lastCursor = { x: e.clientX, y: e.clientY };
    /* 捕获失败不再等于「这次拖动作废」：覆盖层本身就是一块全屏窗口，
       鼠标跑不出这块窗口，没有捕获也照样能收到 pointermove。
       以前这里一失败就 endDrag，表现正是「按下去闪一下、完全拖不动」。 */
    try { document.body.setPointerCapture(id); }
    catch (err) { diag('capture-miss ' + String((err && err.message) || err).slice(0, 40)); }
    return drag;
  }

  window.addEventListener('pointerdown', e => {
    /* 第一行就记：要能区分「事件没到覆盖层」和「到了但后面抛异常」。 */
    diag('down btn=' + e.button + ' id=' + e.pointerId +
      ' primary=' + (e.isPrimary ? 1 : 0) + ' vis=' + document.visibilityState +
      ' n=' + nodes.size + ' drag=' + (drag ? 1 : 0));
    if (e.button !== 0) return;
    /* 上一轮 pointerup 可能根本没到（浏览器抢焦点、窗口被压到下层、
       系统弹窗）。不先收尾的话 drag 会一直挂着，之后每次按下都会被拒，
       整只宠物就永远拖不动了。 */
    if (drag) endDrag();
    const n = hitPet(e.clientX,e.clientY);
    if (!n) {
      /* 点到空白处也记一笔：日志里有没有 [drag] 能直接区分
         「事件根本没到覆盖层」和「到了但没命中」。 */
      diag('miss x=' + Math.round(e.clientX) + ' y=' + Math.round(e.clientY) + ' n=' + nodes.size +
        ' ' + [...nodes.values()].map(k => Math.round(k.x) + ',' + Math.round(k.y) +
          (k.animating ? 'A' : '') + (k.root.dataset.queue ? 'Q' : '')).join(';'));
      return;
    }
    diag('hit ' + String(n.fp).slice(0, 4) + ' x=' + Math.round(e.clientX) + ' y=' + Math.round(e.clientY));
    e.preventDefault();
    Q.director.cancel(n.fp, 'local-drag');
    beginDrag(n, e, 'pointer');
  });
  window.addEventListener('pointermove', e => {
    if (!drag || !lastVp) return;
    const n = drag.n;
    drag.at = Date.now();
    if (!drag.moved) {
      drag.moved = 1;
      diag('move-first ' + Math.round(e.clientX) + ',' + Math.round(e.clientY) +
        ' id=' + e.pointerId);
    }
    const p = layout.clampPoint({x:e.clientX-drag.dx,y:e.clientY-drag.dy},lastVp,petScale,boxOf(n));
    n.x = n.tx = p.x; n.y = n.ty = p.y;
    place(n,p.x,p.y);
    // Memory only during movement; disk writes happen once on release.
    saved[n.fp] = layout.encode(p,lastVp);
  });
  function endDrag() {
    try {
      if (!drag) return;
      const n = drag.n;
      const id = drag.id;
      const moved = drag.moved;
      /* 先清状态：无论后面哪一步抛异常，drag 都不会残留。 */
      drag = null;
      diag('up ' + String(n && n.fp).slice(0, 4) + ' moved=' + (moved ? 1 : 0) +
        ' at=' + Math.round(n ? n.x : 0) + ',' + Math.round(n ? n.y : 0));
      try { n.dragging = false; } catch (e) {}
      try { delete n.root.dataset.dragging; } catch (e) {}
      try { if (lastVp) remember(n.fp,{x:n.x,y:n.y}); } catch (e) {}
      try { pumpHitRects(true); } catch (e) {}
      try { document.body.releasePointerCapture(id); } catch (_) {}
      try { if (api.peerDrag) api.peerDrag(false); } catch (e2) {}
      try {
        if (nodes.get(n.fp) === n && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          n.bot.animate([{translate:'0 -3px'},{translate:'0 1px',offset:.65},{translate:'0 0'}],
            {duration:240,easing:'ease-out'});
        }
      } catch (e) {}
    } finally {
      /* 一定要执行：否则主进程会一直以为「按住中」，永远不释放鼠标。 */
      try { mouseInput(false); } catch (e) {}
    }
  }
  window.addEventListener('pointerup',endDrag);
  window.addEventListener('pointercancel',endDrag);
  window.addEventListener('blur',endDrag);
  window.addEventListener('beforeunload',endDrag);
  document.body.addEventListener('lostpointercapture',endDrag);
  window.addEventListener('mouseleave',() => {
    if (!drag) mouseInput(false);
    const n = nodes.get(hoverFp);
    if (n) delete n.root.dataset.act;
    hoverFp = '';
  });
  /* 第二条通道：如果 mousedown 有而 pointerdown 没有，问题就在 Pointer Events
     这一层（被捕获/CSS 吃掉）；两个都没有，才是输入根本没进窗口。
     pointerdown 一定早于 mousedown，所以走到这里 drag 还是空，
     就说明 Pointer Events 这一路真的被系统吞了 —— 直接用鼠标事件把拖动接起来，
     不能因为没有 pointerId 就让人拖不动。 */
  window.addEventListener('mousedown', e => {
    diag('mdown btn=' + e.button + ' drag=' + (drag ? 1 : 0));
    if (e.button !== 0 || drag) return;
    const n = hitPet(e.clientX, e.clientY);
    if (!n) return;
    diag('mdown-fallback ' + String(n.fp).slice(0, 4));
    e.preventDefault();
    try { Q.director.cancel(n.fp, 'local-drag'); } catch (err) {}
    beginDrag(n, e, 'mouse');
  });
  /* 鼠标事件这条通道没有 pointerup 兜底，自己收尾。
     无条件收（不管这次拖动是哪个通道开的）：mouseup 一定在 pointerup 之后，
     那时 drag 已经是 null，多调一次没有副作用；反过来漏掉就会留下残影。 */
  window.addEventListener('mouseup', () => { if (drag) endDrag(); });

  /* 心跳 + 兜底上报：不依赖 place 是否被调用，保证主进程始终有最新的命中盒。
     同时这一次必发的 IPC 就是主进程判断「渲染层还活着吗」的依据。 */
  setInterval(function () { pumpHitRects(true); }, 800);

  /* 看门狗：pointerup 丢失时（浏览器抢焦点、窗口被压到下层），
     8 秒没有任何 pointermove 就强制收尾，避免 drag 永远挂着把这只锁死。 */
  setInterval(function () {
    if (drag && Date.now() - (drag.at || 0) > 8000) {
      diag('watchdog-release');
      endDrag();
    }
  }, 2000);

  /* 主进程说「你手里的拖动已经不算数了」（窗口重建 / 重排 / 心跳超时）：
     它那边已经把拖动锁解开了，这边必须跟着收尾。否则下一次 800ms 心跳
     又把 dragging=true 顶回去，两边永远对不上，这只宠物就再也拖不动。 */
  try {
    if (api.onPeerCmd) api.onPeerCmd(function (c) {
      if (c && c.t === 'abort-drag' && drag) { diag('abort-drag'); endDrag(); }
    });
  } catch (e) {}

  /* 全量状态快照（只读，不改任何状态）。
     主进程按需调用，用来做「打开浏览器前 / 后」的对比：
     差异会直接指出是层级、命中盒、还是拖动状态变了。 */
  function dumpState() {
    const now = performance.now();
    const rows = [];
    for (const n of nodes.values()) {
      const row = {
        fp: String(n.fp).slice(0, 6),
        nick: n.name ? String(n.name.textContent).slice(0, 12) : '',
        x: Math.round(n.x), y: Math.round(n.y),
        tx: Math.round(n.tx), ty: Math.round(n.ty),
        drag: n.dragging ? 1 : 0,
        anim: n.animating ? 1 : 0,
        entered: n.entered ? 1 : 0,
        /* 节点挂在 Shadow DOM 里，document.body.contains 永远 false，
           必须用 isConnected。 */
        inDom: n.root.isConnected ? 1 : 0,
        q: n.root.dataset.queue || '',
        lost: n.root.dataset.lost || '',
        away: n.root.dataset.away || ''
      };
      try {
        const b = n.bot.getBoundingClientRect();
        row.bot = [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)];
      } catch (e) { row.bot = null; }
      try {
        const cs = getComputedStyle(n.root);
        row.pe = cs.pointerEvents;
        row.vis = cs.visibility;
        row.op = cs.opacity;
        row.z = cs.zIndex;
      } catch (e) {}
      try { row.botPe = getComputedStyle(n.bot).pointerEvents; } catch (e) {}
      rows.push(row);
    }
    let director = null;
    try {
      if (Q.director && typeof Q.director.state === 'function') director = Q.director.state();
    } catch (e) { director = 'err'; }
    return {
      t: Math.round(now),
      frames: frameCount,
      vis: document.visibilityState,
      focus: document.hasFocus(),
      dpr: window.devicePixelRatio,
      inner: [innerWidth, innerHeight],
      scale: petScale,
      nodes: rows.length,
      rows: rows,
      drag: drag ? { fp: String(drag.n && drag.n.fp).slice(0, 6), moved: drag.moved || 0,
        idle: Math.round(now - (drag.at || 0)) } : null,
      mouseActive: mouseActive ? 1 : 0,
      mouseSentAgo: mouseSentAt ? Math.round(now - mouseSentAt) : -1,
      offTimer: offTimer ? 1 : 0,
      cursor: lastCursor ? [Math.round(lastCursor.x), Math.round(lastCursor.y)] : null,
      hitSeq: hitSeq,
      hitKey: hitKey,
      vp: lastVp ? { area: lastVp.area, bounds: lastVp.bounds } : null,
      director: director
    };
  }
  Q.dumpState = dumpState;

  /* 木牌大约要 120px 的横向空间；左右都挤时选更宽的那边 */
  const SIGN_NEED = 122;

  function signSide(n) {
    const x = n.x == null ? n.tx : n.x;
    const y = n.y == null ? n.ty : n.y;
    const roomL = x > SIGN_NEED;
    const roomR = (window.innerWidth - x) > SIGN_NEED;
    if (!roomL && roomR) return 'right';
    if (roomL && !roomR) return 'left';

    let gapL = Infinity;
    let gapR = Infinity;
    for (const o of nodes.values()) {
      if (o === n) continue;
      const ox = o.x == null ? o.tx : o.x;
      const oy = o.y == null ? o.ty : o.y;
      if (Math.abs(oy - y) > 110) continue;      // 不同排不算挡路
      const d = ox - x;
      if (d < -4) gapL = Math.min(gapL, -d);
      else if (d > 4) gapR = Math.min(gapR, d);
    }
    if (gapL < SIGN_NEED && gapR > gapL) return 'right';
    return 'left';
  }

  function onData(data) {
    if (!data || !Array.isArray(data.peers)) return;
    const cfg = data.cfg || {};
    const vp = data.viewport;
    if (!vp || !vp.area || !vp.bounds) return;

    /* 记住自己长什么样、在哪儿：替身接触要用 */
    lastCfg = cfg;
    lastVp = vp;
    if (data.self && typeof data.self.nx === 'number' && typeof data.self.ny === 'number') {
      lastSelf = data.self;
    }

    const nextScale = 1.5 * (Number(cfg.petScale) || 1);
    if (Math.abs(nextScale - petScale) > 0.001) {      petScale = nextScale;
      for (const n of nodes.values()) n.scaleBox.style.transform = 'scale(' + petScale + ')';
    }

    const seen = new Set();
    const posMap = layoutTargets(data.peers, vp);

    for (const p of data.peers) {
      if (!p || !p.fp) continue;
      seen.add(p.fp);

      let n = nodes.get(p.fp);
      const target = posMap.get(p.fp) ||
        toLocal(P.clamp(p.nx, 0, 1), P.clamp(p.ny, 0, 1), vp);
      const fresh = !n;

      if (!n) {
        n = createNode(p);
        nodes.set(p.fp, n);
        n.x = target.x;
        n.y = target.y;
        n.tx = target.x;
        n.ty = target.y;
        place(n, n.x, n.y);
      }

      n.scaleBox.style.transform = 'scale(' + petScale + ')';
      applyLook(n.bot, p);
      /* 隐身的人：名字后面缀一句「隐身中」。这是给别人看的提示，
         所以不管「显示昵称牌」开关关没关，隐身时牌子都要露出来。
         身体半透明交给 CSS（.qc-peer[data-hid="1"] .qc-peer-scale），
         牌子保持不透明 —— 淡到看不清就起不到提醒作用了。 */
      n.name.textContent = (p.nick || shortFp(p.fp)) + (p.hid ? ' · 隐身中' : '');
      n.root.dataset.showName = (cfg.showName || p.hid) ? '1' : '0';
      n.root.dataset.lost = (p.state === 'suspect' || p.lost) ? '1' : '0';
      /* 隐身时不要再叠 away 的 45%：两层 opacity 相乘会淡到几乎看不见 */
      n.root.dataset.away = (p.away && !p.hid) ? '1' : '0';
      n.root.dataset.hid = p.hid ? '1' : '0';

      /* 木牌：他自己的留言，立在他脚边。空字符串就是把牌子收走。 */
      try { if (Q.peerExtra) Q.peerExtra.setSign(n.root, p.note); } catch (e) {}
      /* 活动只在「鼠标停在他头上」时显示，不给人人头顶挂一条的状态栏 */
      n.actText = (Q.peerExtra && Q.peerExtra.activityText(p.act, p.actn)) || '';
      if (n.act) n.act.textContent = n.actText;
      n.root.dataset.act = (n.fp === hoverFp && n.actText) ? '1' : '0';

      if (fresh && !n.entered) {
        n.entered = true;
        if (p.entering === false || cfg.entrance === 'off') {
          fadeIn(n);
          if (cfg.greet && !welcomed) {
            welcomed = true;
            setTimeout(function () {
              if (!nodes.has(n.fp)) return;
              try { Q.motion.preview(n.bot, 'hello'); } catch (e) {}
              try { api.peerCommand('greet'); } catch (e) {}
            }, 700);
          }
        } else {
          enqueue(n, pickStyle(cfg), cfg.greet ? function () { greet(n); } : null);
        }
      } else {
        n.tx = target.x;
        n.ty = target.y;
        kick();
      }
    }

    /* 木牌朝哪边：优先朝空的一侧。多人房里一排宠物只隔 100 多像素，
       固定朝左必然糊在邻居脸上。 */
    for (const n of nodes.values()) {
      if (!n.root.dataset.sign) { delete n.root.dataset.signSide; continue; }
      n.root.dataset.signSide = signSide(n);
    }

    // 离场：先播退场，再删节点
    for (const [fp, n] of Array.from(nodes.entries())) {
      if (seen.has(fp)) continue;
      if (drag && drag.n === n) endDrag();
      if (n.cancelContact) n.cancelContact();
      nodes.delete(fp);
      clearTimeout(n.bubbleTimer);
      Q.director.play(fp, 'exit_fade', ctxFor(n)).then(() => n.root.remove());
    }
    /* 房里没人了就把「已经打过招呼」复位，下次进房重新来一遍 */
    if (!nodes.size) welcomed = false;

    if (Array.isArray(data.events)) {
      for (const ev of data.events) handleEvent(ev);
    }
  }

  api.onPeerData(onData);

  /* ---------------- 鼠标靠近：它会看你一眼 ---------------- */
  /* 空白区域穿透；鼠标停在访客身上时才接收拖动。
     注视只在对方没有表情、也没有在表演时生效。 */
  let hoverFp = '';
  let hoverAt = 0;

  window.addEventListener('mousemove', function (e) {
    const now = performance.now();
    if (now - hoverAt < 80) return;
    hoverAt = now;

    let hit = '';
    let best = 44;
    for (const n of nodes.values()) {
      if (n.x == null) continue;
      const d = Math.hypot(e.clientX - n.x, e.clientY - (n.y - 26 * petScale));
      if (d < best) { best = d; hit = n.fp; }
    }
    if (hit === hoverFp) return;

    /* 离开一只就把它的活动气泡收掉：同一时刻只显示「鼠标下这只」在做什么 */
    const prev = nodes.get(hoverFp);
    if (prev) delete prev.root.dataset.act;
    hoverFp = hit;
    if (!hit) return;

    const n = nodes.get(hit);
    if (!n) return;
    if (n.actText) n.root.dataset.act = '1';

    if (n.bot.dataset.mood || n.bot.dataset.performance) return;
    n.bot.dataset.mood = 'look';
    setTimeout(function () {
      if (n.bot.dataset.mood === 'look') delete n.bot.dataset.mood;
    }, 900);
  }, { passive: true });

  /* 告诉主进程：窗口可以显示了，不会白闪 */
  try { api.peerCommand('overlay-ready'); } catch (e) {}
})();
