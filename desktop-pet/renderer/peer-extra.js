/* ============================================================
 * 联机小道具：木牌 / 铃铛 / 活动气泡 / 提示音
 * ------------------------------------------------------------
 * 主窗和访客层都要用同一套视觉，所以抽出来放这儿。
 * 两个窗口的公共前提：Q.S.shadow 已经由 shim.js 建好。
 *
 * 约定：
 *   - 木牌挂在「脚底锚点」上：访客层是 .qc-peer（0×0），
 *     主窗是 .qc-bot（fixed）。两边都用 left/bottom + translateX(-100%)，
 *     不写死像素，换缩放也不会跑偏。
 *   - 木牌本身不接收鼠标：它长在宠物按钮外面，能点就等于扩大了拖动热区。
 * ============================================================ */
(function () {
  const Q = (window.__QC = window.__QC || {});

  const CSS = `
  /* ---------------- 木牌留言 ---------------- */
  .qc-sign {
    position: absolute;
    /* 访客层的锚点是「脚底中点」，不是左边：要让开 50px 宽的身体，
       得往左退大约半只宠物。主窗的锚点是 .qc-bot 的左边，另一条规则覆盖。 */
    left: -44px;
    bottom: 2px;
    transform: translateX(-100%) rotate(-1.5deg);
    transform-origin: 100% 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    /* 绝对定位 + left 会让可用宽度只剩「left 到右边」那一小截，
       不写 max-content 的话木板会被压成 40px，字全被省略号吃掉。 */
    width: max-content;
    max-width: 132px;
    pointer-events: none;
    z-index: 2;
    filter: drop-shadow(0 5px 9px rgba(0,0,0,.45));
    animation: qc-sign-in .26s cubic-bezier(.2,1.35,.4,1) both;
  }
  .qc-bot > .qc-sign { left: -6px; }
  /* 左边站着人、右边空着的时候把牌子翻到右边。
     多人房里一排宠物只隔 100 多像素，牌子固定朝左必然糊在邻居脸上。 */
  .qc-peer[data-sign-side="right"] > .qc-sign {
    left: 40px;
    transform: rotate(1.5deg);
    transform-origin: 0 100%;
    animation-name: qc-sign-in-right;
  }
  @keyframes qc-sign-in-right {
    from { opacity: 0; transform: translateY(6px) rotate(6deg) scale(.8); }
    to   { opacity: 1; transform: rotate(1.5deg) scale(1); }
  }
  @keyframes qc-sign-in {
    from { opacity: 0; transform: translateX(-100%) translateY(6px) rotate(-6deg) scale(.8); }
    to   { opacity: 1; transform: translateX(-100%) rotate(-1.5deg) scale(1); }
  }
  .qc-sign-board {
    position: relative;
    max-width: 116px;
    padding: 4px 9px 5px;
    border-radius: 4px;
    background:
      repeating-linear-gradient(92deg, rgba(120,72,30,.16) 0 2px, rgba(255,255,255,0) 2px 7px),
      linear-gradient(172deg, #d8a970 0%, #b8814a 46%, #966334 100%);
    border: 1px solid #714823;
    box-shadow:
      inset 0 1px 0 rgba(255,236,200,.55),
      inset 0 -2px 0 rgba(66,38,14,.32);
    color: #3a2411;
    font: 11px/1.3 system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
    text-align: center;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* 两颗钉子：没有它们就是一块塑料板 */
  .qc-sign-board::before,
  .qc-sign-board::after {
    content: "";
    position: absolute;
    top: 4px;
    width: 3px; height: 3px;
    border-radius: 50%;
    background: radial-gradient(circle at 30% 30%, #fff1cf, #8a5a2c 70%);
    box-shadow: 0 0 0 .5px rgba(80,46,18,.5);
  }
  .qc-sign-board::before { left: 3px; }
  .qc-sign-board::after { right: 3px; }
  .qc-sign-txt {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    text-shadow: 0 1px 0 rgba(255,240,210,.4);
    letter-spacing: .2px;
  }
  .qc-sign-post {
    width: 4px; height: 20px;
    margin-top: -1px;
    border-radius: 0 0 2px 2px;
    background: linear-gradient(90deg, #7d4f26, #b57f4b 45%, #7d4f26);
    box-shadow: 0 1px 2px rgba(0,0,0,.35);
  }
  /* 立了牌子，气泡往上让一格，别压在木板上 */
  .qc-bot[data-sign="1"] .qc-bot-bubble,
  .qc-peer[data-sign="1"] .qc-bot-bubble { bottom: 48px; }

  /* ---------------- 鼠标悬停：他现在在干什么 ---------------- */
  .qc-act-chip {
    position: absolute;
    left: 0;
    bottom: 58px;
    transform: translate(-50%, 4px) scale(.96);
    max-width: 190px;
    padding: 4px 9px;
    border-radius: 999px;
    background: rgba(16, 21, 31, .9);
    border: 1px solid rgba(150, 180, 255, .28);
    box-shadow: 0 6px 18px rgba(0,0,0,.45);
    color: #dce7fb;
    font: 11px/1.35 system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    opacity: 0;
    pointer-events: none;
    transition: opacity .16s ease, transform .16s ease;
    z-index: 3;
  }
  .qc-peer[data-act="1"] .qc-act-chip {
    opacity: 1;
    transform: translate(-50%, 0) scale(1);
  }

  /* ---------------- 叮：铃铛 + 抖一下 ---------------- */
  .qc-bell {
    position: absolute;
    left: 0; top: 0;
    font-size: 22px;
    line-height: 1;
    pointer-events: none;
    z-index: 6;
    transform: translate(-50%, -50%);
    animation: qc-bell-fly 1.25s cubic-bezier(.2,.9,.3,1) both;
    filter: drop-shadow(0 3px 8px rgba(0,0,0,.45));
  }
  @keyframes qc-bell-fly {
    0%   { opacity: 0; transform: translate(-50%, -20%) scale(.5) rotate(-16deg); }
    18%  { opacity: 1; transform: translate(-50%, -80%) scale(1.15) rotate(8deg); }
    40%  { transform: translate(-50%, -105%) scale(1) rotate(-5deg); }
    70%  { opacity: 1; transform: translate(-50%, -120%) scale(1) rotate(3deg); }
    100% { opacity: 0; transform: translate(-50%, -170%) scale(.85); }
  }
  .qc-peer[data-ding="1"] .qc-bot-lean {
    animation: qc-ding-nudge .55s ease-in-out;
  }
  @keyframes qc-ding-nudge {
    0%, 100% { transform: none; }
    22% { transform: rotate(-6deg); }
    48% { transform: rotate(5deg); }
    72% { transform: rotate(-3deg); }
  }

  /* ---------------- 气泡里的照片缩略图 ---------------- */
  .qc-bot-bubble-img {
    display: block;
    width: 128px;
    height: auto;
    max-height: 160px;
    object-fit: cover;
    margin-top: 3px;
    border-radius: 6px;
    border: 1px solid rgba(255,255,255,.16);
    background: rgba(0,0,0,.25);
  }

  @media (prefers-reduced-motion: reduce) {
    .qc-sign { animation: none; }
    .qc-bell { animation-duration: .01ms; opacity: 0; }
    .qc-peer[data-ding="1"] .qc-bot-lean { animation: none; }
  }
  `;

  /* 软件类别 → 一句话。只用于显示，不参与任何判断。 */
  const ACTIVITY = {
    ai: '调 AI',
    note: '写笔记',
    music: '听音乐',
    video: '看视频',
    browser: '浏览网页',
    editor: '写代码',
    terminal: '敲终端',
    chat: '聊天',
    office: '办公',
    meeting: '开会',
    game: '打游戏',
    tool: '用工具',
    pdf: '看文档',
    design: '做设计',
    explorer: '翻文件'
  };

  /* ---------------- 表情 → 动作 ----------------
   * 以前所有表情都只播同一个 magic（「星愿施法」），发十个表情看十遍同一个动作。
   * 现在按语义绑到已有的快速动作上：开心类跳舞、打招呼类挥手、
   * 爱心类撒花、困倦类漂浮……每个表情都能看出「他懂你发了什么」。
   *
   * 约定：分组里的表情必须都能在 EMOJI_ACTION 里找到一条映射，
   * 找不到就退回 magic —— 宁可动作普通，也不能发了没反应。
   * 新增表情时把两边一起补上，测试会遍历检查。 */
  const EMOJI_GROUPS = [
    {
      label: '常用',
      list: ['😀', '🎉', '❤️', '😭', '👀', '👍', '🔥', '💤', '🌙', '⭐', '🍰', '🐟']
    },
    {
      label: '开心',
      list: ['😄', '😂', '🤣', '😊', '🥳', '😎', '🤩', '🥰', '🤗', '🫶', '👏', '🙌']
    },
    {
      label: '情绪',
      list: ['😢', '😮', '😴', '🤔', '😅', '😳', '🙃', '😤', '💪', '✌️', '👋', '🤝']
    },
    {
      label: '生活',
      list: ['☕', '🍜', '🌈', '☀️', '🎁', '🎂', '🧋', '🍓', '🌸', '🎈', '🪄', '🧸']
    }
  ];

  const EMOJI_ACTION = {
    '😀': 'hello', '🎉': 'magic', '❤️': 'bloom', '😭': 'nod',
    '👀': 'scan', '👍': 'nod', '🔥': 'magic', '💤': 'float',
    '🌙': 'float', '⭐': 'light', '🍰': 'sweet', '🐟': 'dive',

    '😄': 'hello', '😂': 'dance', '🤣': 'dance', '😊': 'sweet',
    '🥳': 'dance', '😎': 'bow', '🤩': 'magic', '🥰': 'sweet',
    '🤗': 'sweet', '🫶': 'bloom', '👏': 'dance', '🙌': 'dance',

    '😢': 'nod', '😮': 'scan', '😴': 'float', '🤔': 'scan',
    '😅': 'nod', '😳': 'scan', '🙃': 'balance', '😤': 'guard',
    '💪': 'guard', '✌️': 'hello', '👋': 'hello', '🤝': 'bow',

    '☕': 'sweet', '🍜': 'sweet', '🌈': 'paint', '☀️': 'light',
    '🎁': 'bloom', '🎂': 'sweet', '🧋': 'sweet', '🍓': 'sweet',
    '🌸': 'bloom', '🎈': 'float', '🪄': 'magic', '🧸': 'sweet'
  };

  /* 有些平台会把 ❤️ 拆成「❤ + 变体选择符」，比较前统一去掉 FE0F。
     不这样做的话，同一个爱心在两台机器上可能一个触发动作、一个没有。 */
  function emojiKey(s) {
    return String(s == null ? '' : s).replace(/\uFE0F/g, '').trim();
  }
  const EMOJI_LOOKUP = (function () {
    const m = new Map();
    for (const k of Object.keys(EMOJI_ACTION)) m.set(emojiKey(k), EMOJI_ACTION[k]);
    return m;
  })();

  function emojiAction(text) {
    const k = emojiKey(text);
    if (!k) return '';
    return EMOJI_LOOKUP.get(k) || '';
  }

  function mount() {
    try { Q.ensureHost && Q.ensureHost(); } catch (e) {}
    const shadow = Q.S && Q.S.shadow;
    if (!shadow) return;
    if (shadow.querySelector('[data-qc-style="peer-extra"]')) return;
    const st = document.createElement('style');
    st.setAttribute('data-qc-style', 'peer-extra');
    st.textContent = CSS;
    shadow.appendChild(st);
  }

  /* 只说到软件这一层：「正在哔哩哔哩」「正在文件管理器」。
     认不出来的软件退到「在用电脑」，不把进程名 / 乱码传给朋友。 */
  function activityText(k, n) {
    const key = String(k || '');
    if (!key) return '';
    /* 对方可能还在旧版本：它发来的进程名是 GBK 乱码。
       这里再兜一层，乱码一律当作「没名字」。 */
    let name = String(n || '').slice(0, 24).trim();
    if (/[\uFFFD]|锟斤拷|烫烫烫|Ã.|Â.|â€/.test(name)) name = '';
    if (key === 'other') return name ? '正在' + name : '在用电脑';
    if (name) return '正在' + name;
    const label = ACTIVITY[key];
    return label ? '正在' + label : '在用电脑';
  }

  /**
   * 在 host 上挂一块木牌。host 可以是 .qc-peer（访客层）或 .qc-bot（主窗）。
   * text 为空就摘掉。重复调用只更新文字，不重建节点。
   */
  function setSign(host, text) {
    if (!host) return;
    const t = String(text || '').trim().slice(0, 24);
    let el = host.querySelector(':scope > .qc-sign');
    if (!t) {
      if (el) el.remove();
      delete host.dataset.sign;
      return;
    }
    if (!el) {
      el = document.createElement('span');
      el.className = 'qc-sign';
      el.innerHTML = '<span class="qc-sign-board"><span class="qc-sign-txt"></span></span>' +
        '<span class="qc-sign-post"></span>';
      host.appendChild(el);
    }
    const txt = el.querySelector('.qc-sign-txt');
    if (txt && txt.textContent !== t) {
      txt.textContent = t;
      el.title = t;
    }
    host.dataset.sign = '1';
  }

  function bell(x, y, layer) {
    if (!layer) return null;
    const b = document.createElement('span');
    b.className = 'qc-bell';
    b.textContent = '🔔';
    b.style.left = x + 'px';
    b.style.top = y + 'px';
    layer.appendChild(b);
    setTimeout(function () { try { b.remove(); } catch (e) {} }, 1400);
    return b;
  }

  /* 提示音：两个正弦叠一个短衰减，听起来像门铃而不是电子蜂鸣。
     用合成而不是音频文件 —— 绿色版不想再多带一个资源文件。 */
  let ac = null;
  function playDing() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!ac) ac = new AC();
      if (ac.state === 'suspended') { try { ac.resume(); } catch (e) {} }
      const t0 = ac.currentTime + 0.01;
      const notes = [{ f: 1318.5, at: 0, g: 0.16 }, { f: 1975.5, at: 0.085, g: 0.10 }];
      for (const nt of notes) {
        const o = ac.createOscillator();
        const g = ac.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(nt.f, t0 + nt.at);
        g.gain.setValueAtTime(0.0001, t0 + nt.at);
        g.gain.exponentialRampToValueAtTime(nt.g, t0 + nt.at + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + nt.at + 0.95);
        o.connect(g);
        g.connect(ac.destination);
        o.start(t0 + nt.at);
        o.stop(t0 + nt.at + 1);
      }
    } catch (e) {}
  }

  Q.peerExtra = {
    mount: mount,
    activityText: activityText,
    setSign: setSign,
    bell: bell,
    playDing: playDing,
    /* 面板的表情选择器直接读这份分组，加表情只改这里 */
    emojiGroups: EMOJI_GROUPS,
    emojiAction: emojiAction
  };
})();
