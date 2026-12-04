/* ============================================================
 * 联机自习室 · 面板 UI（M1）
 * ------------------------------------------------------------
 * 独立脚本，自己挂到 #chatHd 下面，不改 peer-panel.js。
 * 数据只来自主进程的 study-status（主进程持有权威会话）；
 * 这里不做计时判断，只把 remainMs 画成 mm:ss。
 *
 * 为什么不在渲染层算倒计时：面板可能被切走、被隐藏，
 * 不能让「UI 觉得时间到了」变成记账依据。
 * ============================================================ */
(function () {
  'use strict';

  const api = window.petAPI;
  if (!api || typeof api.peerCommand !== 'function') return;

  const $ = (id) => document.getElementById(id);
  let chip = null;
  let sheet = null;
  let toastEl = null;
  let last = null;
  let lastErr = '';
  let lastAt = 0;
  let timer = 0;
  let toastTimer = 0;
  let busy = false;
  let formRounds = 4;
  let formAuto = true;
  let formFocus = 25;
  let formBreak = 5;

  const PHASE = {
    focus: { label: '专注中', icon: '◐' },
    break: { label: '休息中', icon: '☕' },
    paused: { label: '已暂停', icon: '⏸' },
    done: { label: '已结束', icon: '✓' }
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function pad(n) { return String(n).padStart(2, '0'); }

  function clockText(ms) {
    const total = Math.max(0, Math.round(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return h ? (h + ':' + pad(m) + ':' + pad(s)) : (pad(m) + ':' + pad(s));
  }

  function css() {
    const style = document.createElement('style');
    style.textContent = `
      /* 不再占一整条：有会话时只在标题栏挂一颗小药丸（带倒计时），
         没会话就什么都不显示。入口统一收进「⋯ → 一起」里。 */
      .qs-chip {
        flex: 0 0 auto; display: flex; align-items: center; gap: 5px;
        height: 26px; padding: 0 9px; border-radius: 999px; cursor: pointer;
        border: 1px solid color-mix(in srgb, var(--qc-accent, #c77955) 42%, transparent);
        background: color-mix(in srgb, var(--qc-accent, #c77955) 12%, transparent);
        color: var(--qc-accent, #c77955); font: inherit; -webkit-app-region: no-drag;
      }
      .qs-chip i { font-style: normal; font-size: 12px; line-height: 1; }
      .qs-chip b { font-size: 11.5px; font-weight: 600; font-variant-numeric: tabular-nums; letter-spacing: .2px; }
      .qs-chip[data-phase="break"] { border-color: color-mix(in srgb, #6aa6c9 42%, transparent); background: color-mix(in srgb, #6aa6c9 12%, transparent); color: #6aa6c9; }
      .qs-chip[data-phase="paused"], .qs-chip[data-phase="done"] { border-color: var(--qc-line, rgba(255,255,255,.12)); background: transparent; color: var(--qc-sub, #8b95a7); }
      /* 群聊信息抽屉里的「一起」两行；由本脚本注入，不动 peer-panel.js */
      .gi-play { padding: 6px 0 0; }
      .gi-play .gi-cap { padding: 2px 2px 3px; font-size: 11px; color: var(--qc-sub, #7d8798); }
      .gi-act {
        width: 100%; display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 2px;
        border: 0; border-bottom: 1px solid var(--qc-line, rgba(255,255,255,.05));
        background: transparent !important; color: var(--qc-text, #dfe5ef) !important;
        font: inherit; font-size: 12.5px; text-align: left; cursor: pointer;
      }
      .gi-act:hover { color: var(--qc-accent, #c77955) !important; }
      .gi-act i { font-style: normal; font-size: 14px; width: 18px; text-align: center; }
      .gi-act .k { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .gi-act .v { flex: 0 0 auto; max-width: 56%; font-size: 11px; color: var(--qc-sub, #7d8798); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .gi-act .chev { flex: 0 0 auto; color: #5f6a7d; }

      /* 弹层以 .app 为坐标（.app 已 position:relative + overflow:hidden），
         所以居中、跟着窗口走、还会被圆角裁掉。
         以前挂在 #tab-chat 上又贴底：窗口一拉高就离中线越来越远，
         看起来「越缩放越靠下」。 */
      .qs-sheet { position: absolute; inset: 0; z-index: 60; display: flex; align-items: center; justify-content: center; padding: 14px; background: rgba(8,10,14,.46); backdrop-filter: blur(2px); }
      .qs-card {
        width: min(340px, 100%); margin: 0;
        /* 面板最小高度 480：卡片不能只靠 70vh，必须自己封顶，
           否则矮窗口里底部按钮会被裁到屏幕外。 */
        max-height: 100%;
        display: flex; flex-direction: column; overflow: hidden;
        border: 1px solid var(--qc-line, rgba(255,255,255,.12)); border-radius: 14px;
        background: var(--qc-bg-2, #1b202b); color: var(--qc-text, #e8ecf4);
        box-shadow: 0 16px 40px rgba(0,0,0,.42);
      }
      .qs-hd { display: flex; align-items: center; gap: 8px; padding: 12px 14px 10px; border-bottom: 1px solid var(--qc-line, rgba(255,255,255,.08)); -webkit-app-region: drag; }
      .qs-hd b { font-size: 14px; flex: 1 1 auto; }
      /* 弹层现在盖住整个窗口，标题栏的拖动区被它压住了；
         让标题自己当把手，否则开着弹层就拖不动窗口。 */
      .qs-x { -webkit-app-region: no-drag; width: 28px; height: 28px; border: 0; border-radius: 7px; background: transparent; color: var(--qc-sub, #8b95a7); font-size: 17px; cursor: pointer; }
      .qs-x:hover { background: var(--qc-soft, rgba(255,255,255,.06)); }
      .qs-bd { padding: 12px 14px 14px; flex: 1 1 auto; min-height: 0; overflow: auto; }
      .qs-note { min-height: 16px; margin: 2px 0 8px; font-size: 11.5px; color: var(--qc-sub, #8b95a7); line-height: 1.5; }
      .qs-note.bad { color: #e08a7a; }
      .qs-big { font-size: 32px; font-weight: 600; font-variant-numeric: tabular-nums; text-align: center; margin: 4px 0 2px; letter-spacing: .5px; }
      .qs-cap { text-align: center; font-size: 11.5px; color: var(--qc-sub, #8b95a7); margin-bottom: 10px; }
      .qs-row { display: flex; align-items: center; gap: 8px; margin: 9px 0; }
      .qs-row > span { flex: 1 1 auto; font-size: 12px; color: var(--qc-text, #dfe5ef); }
      /* 最小窗口下三个模式块放不下一行：允许换行，别顶出横向滚动。 */
      .qs-seg { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
      .qs-seg button {
        height: 30px; padding: 0 11px; border-radius: 8px; cursor: pointer; font: inherit; font-size: 12px;
        border: 1px solid var(--qc-line, rgba(255,255,255,.12)); background: transparent; color: var(--qc-sub, #8b95a7);
      }
      .qs-seg button.on { border-color: var(--qc-accent, #c77955); background: color-mix(in srgb, var(--qc-accent, #c77955) 12%, transparent); color: var(--qc-accent, #c77955); font-weight: 600; }
      .qs-num { width: 58px; height: 30px; border-radius: 8px; border: 1px solid var(--qc-line, rgba(255,255,255,.12)); background: transparent; color: var(--qc-text, #e8ecf4); font: inherit; text-align: center; }
      .qs-unit { flex: 0 0 auto; font-style: normal; font-size: 11px; color: var(--qc-sub, #8b95a7); }
      /* 关态也要能看见：浅色主题下 --qc-line 几乎是白的，只用它当轨道
         会变成一个空心的白胶囊（截图验收时发现的）。 */
      .qs-sw { width: 36px; height: 20px; border-radius: 12px; border: 0; position: relative; cursor: pointer;
        /* 主题里 :is(...) :is(button, .btn) 的特异性比单个类高，
           不给 !important 的话轨道会被通用按钮底色盖掉 —— 截图里就是个白胶囊。 */
        background: color-mix(in srgb, var(--qc-text, #2f3542) 32%, transparent) !important;
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--qc-text, #2f3542) 18%, transparent) !important; }
      .qs-sw::after { content: ''; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%;
        background: #fff !important; box-shadow: 0 1px 3px rgba(0,0,0,.25); transition: left .16s ease; }
      .qs-sw.on { background: var(--qc-accent, #c77955) !important; }
      .qs-sw.on::after { left: 18px; }
      .qs-btn { width: 100%; height: 38px; margin-top: 10px; border-radius: 9px; border: 1px solid var(--qc-line, rgba(255,255,255,.12)); background: transparent; color: var(--qc-text, #e8ecf4); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
      .qs-btn.primary { border-color: transparent; background: var(--qc-accent, #c77955); color: #fff; }
      .qs-btn.danger { color: #e08a7a; border-color: color-mix(in srgb, #e08a7a 40%, transparent); }
      .qs-btn:disabled { opacity: .5; cursor: default; }
      .qs-members { margin: 6px 0 2px; }
      /* 最窄窗口一行放不下「昵称 + 标签 + 3 轮 · 21 分」时允许换行，
         否则右侧统计会被顶出卡片。 */
      .qs-m { display: flex; align-items: center; gap: 7px; padding: 5px 0; font-size: 12px; min-width: 0; flex-wrap: wrap; }
      .qs-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--qc-accent, #c77955); flex: 0 0 7px; }
      .qs-m.off .qs-dot { background: var(--qc-sub, #7d8798); opacity: .5; }
      /* 24 字昵称不能把「发起人 / 你 / 3 轮 · 21 分」顶出卡片。 */
      .qs-m b { flex: 1 1 auto; font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .qs-tag { flex: 0 0 auto; font-size: 10px; padding: 1px 5px; border-radius: 5px; background: var(--qc-soft, rgba(255,255,255,.06)); color: var(--qc-sub, #8b95a7); white-space: nowrap; }
      .qs-m .qs-right { flex: 0 0 auto; margin-left: auto; color: var(--qc-sub, #8b95a7); font-size: 10.5px; white-space: nowrap; }
      .qs-foot { margin-top: 10px; font-size: 10.5px; color: var(--qc-sub, #7d8798); line-height: 1.55; }
      /* 最小窗口里卡片只有 ~120 宽：32px 的倒计时会横向顶出去。 */
      @media (max-width: 620px) {
        .qs-card { width: 100%; }
        .qs-hd { padding: 10px 10px 8px; }
        .qs-bd { padding: 9px 8px 10px; }
        .qs-big { font-size: 24px; letter-spacing: 0; }
        .qs-seg button { padding: 0 8px; font-size: 11px; }
      }
    `;
    document.head.appendChild(style);
  }

  function toast(text, bad) {
    if (!toastEl) return;
    toastEl.textContent = text;
    toastEl.className = 'qs-note' + (bad ? ' bad' : '');
    toastEl.hidden = !text;
    clearTimeout(toastTimer);
    if (text) toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2600);
  }

  function build() {
    const hd = $('chatHd');
    const tab = $('tab-chat');
    if (!hd || !tab) return false;

    /* 入口统一收进「⋯（聊天信息）→ 一起」里，标题栏只留一颗运行中的小药丸。
       以前这里是一个常驻 📚 按钮 + 一整条状态条：两个新功能就多占两块地。 */
    chip = document.createElement('button');
    chip.className = 'qs-chip';
    chip.id = 'qcStudyChip';
    chip.type = 'button';
    chip.hidden = true;
    chip.setAttribute('aria-label', '一起自习');
    chip.innerHTML = '<i>◐</i><b>00:00</b>';
    chip.style.webkitAppRegion = 'no-drag';
    /* 谁先插谁负责把整组顶到右边：后面插进来的小游戏药丸把自动外边距让出来。 */
    chip.style.marginLeft = 'auto';
    const more = $('chatMore');
    if (more) {
      more.style.marginLeft = '0';
      hd.insertBefore(chip, more);
    } else hd.appendChild(chip);
    chip.addEventListener('click', () => { openSheet(); });

    sheet = document.createElement('div');
    sheet.className = 'qs-sheet';
    sheet.id = 'qcStudySheet';
    sheet.hidden = true;
    sheet.innerHTML = '<div class="qs-card" role="dialog" aria-modal="true" aria-label="一起自习">' +
      '<div class="qs-hd"><b id="qsTitle">一起自习</b><button class="qs-x" id="qsClose" type="button" aria-label="关闭">×</button></div>' +
      '<div class="qs-bd"><div class="qs-note" id="qsNote" hidden></div><div id="qsBody"></div></div></div>';
    /* 挂到 .app 而不是聊天页：切页签时弹层不该跟着消失，
       位置也不该只按聊天区算（那是它以前贴底的原因）。 */
    (document.querySelector('.app') || tab).appendChild(sheet);

    toastEl = $('qsNote');
    $('qsClose').addEventListener('click', closeSheet);
    /* 输入时把值同步到模块变量：轮询重画后不会退回旧数字。 */
    sheet.addEventListener('input', (e) => {
      const t = e.target;
      if (!t || t.tagName !== 'INPUT') return;
      const n = Number(t.value);
      if (!Number.isFinite(n)) return;
      if (t.id === 'qsRounds') formRounds = Math.max(1, Math.min(8, Math.round(n)));
      if (t.id === 'qsFocus') formFocus = Math.max(5, Math.min(120, Math.round(n)));
      if (t.id === 'qsBreak') formBreak = Math.max(1, Math.min(30, Math.round(n)));
    });
    sheet.addEventListener('click', (e) => { if (e.target === sheet) closeSheet(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && sheet && !sheet.hidden) closeSheet();
    });

    /* 「⋯ → 聊天信息」抽屉由 peer-panel.js 整块重写：
       在它每次画完之后补一行「一起自习」。入口归到那里，标题栏不再多一个按钮。 */
    const gi = $('giBody');
    if (gi) {
      new MutationObserver(() => { try { paintGi(); } catch (e) {} })
        .observe(gi, { childList: true });
    }
    paintGi();
    return true;
  }

  /* 在抽屉里维护「一起」那一块：容器由两个脚本共用，谁先画谁建。 */
  function giHost() {
    const body = $('giBody');
    if (!body) return null;
    let host = $('giPlay');
    if (host) return host;
    host = document.createElement('div');
    host.id = 'giPlay';
    host.className = 'gi-play';
    host.innerHTML = '<div class="gi-cap">一起</div>';
    const members = body.querySelector('.g-members');
    if (members && members.parentElement === body) body.insertBefore(host, members.nextSibling);
    else body.insertBefore(host, body.firstChild);
    return host;
  }

  function paintGi() {
    const host = giHost();
    if (!host) return;
    let row = host.querySelector('[data-gi="study"]');
    if (!row) {
      row = document.createElement('button');
      row.type = 'button';
      row.className = 'gi-act';
      row.dataset.gi = 'study';
      row.innerHTML = '<i>◐</i><span class="k">一起自习</span><span class="v"></span><span class="chev">›</span>';
      row.addEventListener('click', (e) => { e.stopPropagation(); openSheet(); });
      host.appendChild(row);
    }
    const v = last && last.view;
    const stale = !last || Date.now() - lastAt > 5000;
    let txt;
    if (stale && lastErr) txt = staleReason(lastErr) ? '桌宠是旧版本' : '读取失败';
    else if (!last) txt = '读取中…';
    else if (v && v.active) txt = ((PHASE[v.phase] || PHASE.focus).label) + ' ' + clockText(v.remainMs);
    else if (last.canStart) txt = '发起一轮';
    else if (!(last.room && last.room.joined)) txt = '先进一个群';
    else txt = '等朋友进来';
    const el = row.querySelector('.v');
    if (el && el.textContent !== txt) el.textContent = txt;
  }

  function openSheet() {
    if (!sheet) return;
    sheet.hidden = false;
    renderSheet();
    /* 打开就补一帧：上一次轮询可能是几秒前，甚至是失败的那一帧。
       不补的话用户会看到「先加入房间」这种过期结论。 */
    poll();
  }

  function closeSheet() {
    if (!sheet) return;
    sheet.hidden = true;
    if (toastEl) toastEl.hidden = true;
  }

  async function call(action, arg) {
    if (busy) return { ok: false, reason: 'busy' };
    busy = true;
    try {
      return await api.peerCommand(action, arg);
    } catch (e) {
      return { ok: false, reason: 'ipc' };
    } finally {
      busy = false;
    }
  }

  const ERR = {
    'not-in-room': '先进一个房间，再和朋友一起专注',
    'no-friend': '房间里还没有别人，等朋友进来再发起',
    busy: '已经有一轮专注在进行',
    'not-host': '只有发起人能改计时',
    'not-running': '计时已经停了',
    'not-paused': '当前不是暂停状态',
    'no-session': '这一轮已经结束',
    'no-identity': '身份还没准备好，重启桌宠再试',
    'status-fail': '读取自习状态失败，点重试',
    /* 主进程不认这条命令 = 面板已经是新脚本、桌宠主进程还是旧的。
       重新打开面板只会重载渲染层，主进程不会重启，所以只能整只退出。 */
    unknown: '桌宠主进程还是旧版本：完全退出桌宠（托盘 → 退出）再打开',
    'unknown-action': '桌宠主进程还是旧版本：完全退出桌宠（托盘 → 退出）再打开',
    ipc: '面板和主进程没连上，重开面板再试'
  };
  const staleReason = (r) => r === 'unknown' || r === 'unknown-action' || r === 'ipc';
  const reasonText = (r) => ERR[(r && r.reason) || ''] || '没成功（' + ((r && r.reason) || '未知') + '）';

  /* 标题栏那颗药丸：只有真的有会话时才出现，显示阶段 + 倒计时。
     没有会话就完全隐藏 —— 功能入口在「⋯ → 一起」里，不在这里占位。 */
  function renderChip() {
    if (!chip) return;
    const v = last && last.view;
    if (!v || !v.active) {
      chip.hidden = true;
      chip.__txt = '';
      return;
    }
    const p = PHASE[v.phase] || PHASE.focus;
    const txt = clockText(v.remainMs);
    const sub = v.phase === 'break'
      ? ('休息 ' + txt + (v.mode && v.mode.focus ? ' · 下一轮 ' + v.mode.focus + ' 分钟' : ''))
      : (p.label + ' · 第 ' + v.round + '/' + v.rounds + ' 轮 · ' + Math.max(1, (v.members || []).length) + ' 人');
    chip.hidden = false;
    chip.dataset.phase = v.phase;
    if (chip.__txt !== txt) {
      chip.__txt = txt;
      chip.querySelector('b').textContent = txt;
      chip.title = '一起自习 · ' + sub + '（点开看详情）';
      chip.setAttribute('aria-label', '一起自习，' + sub);
    }
  }

  function membersHtml(v) {
    const list = v.members || [];
    if (!list.length) return '<div class="qs-foot">还没有人加入。</div>';
    return '<div class="qs-members">' + list.map((m) => {
      const mins = Math.round((m.activeMs || 0) / 60000);
      const right = (m.roundsDone ? m.roundsDone + ' 轮' : '') + (mins ? ' · ' + mins + ' 分' : '');
      return '<div class="qs-m' + (m.online === false ? ' off' : '') + '">' +
        '<i class="qs-dot"></i><b>' + esc(m.nick || '朋友') + '</b>' +
        (m.host ? '<span class="qs-tag">发起人</span>' : '') +
        (m.self ? '<span class="qs-tag">你</span>' : '') +
        (m.online === false ? '<span class="qs-tag">离线</span>' : '') +
        '<span class="qs-right">' + esc(right) + '</span></div>';
    }).join('') + '</div>';
  }

  /* 全部可改：快捷只是把数字填进去，不锁死模式。
     以前只有「25/5」「50/10」两块，看起来像只支持 25 分钟。 */
  const PRESETS = [[15, 5], [25, 5], [45, 10], [60, 10]];
  const clampFocus = (n) => Math.max(5, Math.min(120, Math.round(Number(n) || 25)));
  const clampBreak = (n) => Math.max(1, Math.min(30, Math.round(Number(n) || 5)));

  function formValues() {
    return { focus: clampFocus(formFocus), break: clampBreak(formBreak) };
  }

  function startFormHtml() {
    const v = formValues();
    const key = v.focus + '-' + v.break;
    return '' +
      '<div class="qs-row"><span>常用节奏</span><div class="qs-seg">' +
      PRESETS.map(([f, b]) => '<button type="button" data-preset="' + f + '-' + b + '"' +
        (key === f + '-' + b ? ' class="on"' : '') + '>' + f + ' / ' + b + '</button>').join('') +
      '</div></div>' +
      '<div class="qs-row"><span>专注</span><input class="qs-num" id="qsFocus" type="number" min="5" max="120" value="' + v.focus + '"><em class="qs-unit">分钟</em></div>' +
      '<div class="qs-row"><span>休息</span><input class="qs-num" id="qsBreak" type="number" min="1" max="30" value="' + v.break + '"><em class="qs-unit">分钟</em></div>' +
      '<div class="qs-row"><span>轮数</span><input class="qs-num" id="qsRounds" type="number" min="1" max="8" value="' + formRounds + '"><em class="qs-unit">轮</em></div>' +
      '<div class="qs-row"><span>自动开始下一轮</span><button class="qs-sw ' + (formAuto ? 'on' : '') + '" id="qsAuto" type="button" role="switch" aria-checked="' + formAuto + '"></button></div>' +
      '<div class="qs-foot">一轮 ' + v.focus + ' 分钟，结束后休息 ' + v.break + ' 分钟；上面每个数字都能直接改。' +
      '完成判定：有效专注达到本轮的 80%（至少 5 分钟）；5 分钟轮需要完整参与。' +
      '发起之后只有你能暂停、跳过或结束。</div>' +
      '<button class="qs-btn primary" id="qsStart" type="button">开始 · ' + v.focus + ' 分钟 × ' + formRounds + ' 轮</button>';
  }

  function activeHtml(v) {
    const p = PHASE[v.phase] || PHASE.focus;
    const joined = v.joined || v.isHost;
    const total = Math.max(1, v.totalMs || 1);
    const pct = Math.max(0, Math.min(100, Math.round((1 - v.remainMs / total) * 100)));
    const hostNote = v.isHost
      ? '你是发起人。暂停、跳过和结束只在这台电脑上生效，然后同步给房间里的人。'
      : (v.hostOnline ? '计时由发起人校准；你看到的秒数可能有不到 2 秒的偏差。' : '发起人已离开：这一轮会走完，但下一轮不会自动开始。');
    return '' +
      '<div class="qs-big">' + clockText(v.remainMs) + '</div>' +
      '<div class="qs-cap">' + p.label + ' · 第 ' + v.round + '/' + v.rounds + ' 轮 · ' + Math.max(1, v.members.length) + ' 人</div>' +
      '<div class="qs-progress"><i style="width:' + pct + '%"></i></div>' +
      '<div class="qs-foot" style="margin:4px 0 6px">本轮有效专注 ' + Math.round((v.myActiveMs || 0) / 60000) +
      ' 分钟 · 需要 ' + Math.ceil((v.focusNeedMs || 0) / 60000) + ' 分钟' +
      (v.phase === 'break' && v.lastValidCount ? ' · 上轮 ' + v.lastValidCount + ' 人完成' : '') + '</div>' +
      membersHtml(v) +
      (joined && v.isHost
        ? '<div class="qs-row" style="gap:6px">' +
          '<button class="qs-btn" id="qsPause" type="button" style="margin-top:8px">' + (v.phase === 'paused' ? '继续' : '暂停') + '</button>' +
          '<button class="qs-btn" id="qsSkip" type="button" style="margin-top:8px">跳过</button>' +
          '</div>' +
          '<button class="qs-btn danger" id="qsEnd" type="button">结束这轮</button>'
        : '') +
      (!v.isHost
        ? (joined
          ? '<button class="qs-btn" id="qsLeave" type="button">退出本轮</button>'
          : '<button class="qs-btn primary" id="qsJoin" type="button">加入这轮</button>')
        : '') +
      '<div class="qs-foot">' + esc(hostNote) + '</div>';
  }

  /* 每次轮询都会重画：必须自己保住滚动位置，否则 8 人列表每秒跳回顶部。 */
  function setBody(html) {
    const b = $('qsBody');
    if (!b) return;
    /* 内容没变就别重建：每秒换一次 innerHTML 会把 mousedown 之后的按钮
       换掉，点击落空，hover 也会闪。 */
    if (b.__html === html) return;
    b.__html = html;
    /* 真正的滚动容器是 .qs-bd（它才有 max-height）。换掉 innerHTML 时
       容器的 scrollHeight 会瞬间归零，浏览器把 scrollTop 夹到 0，
       所以必须手动取外层再写回去。 */
    const box = b.closest('.qs-bd') || b;
    const top = box.scrollTop;
    b.innerHTML = html;
    box.scrollTop = top;
  }

  function renderSheet() {
    if (!sheet || sheet.hidden) return;
    const body = $('qsBody');
    if (!body) return;
    /* 正在输入就不要重画：会把光标和没提交的数字一起冲掉。 */
    const ae = document.activeElement;
    if (ae && sheet.contains(ae) && ae.tagName === 'INPUT') return;
    const v = last && last.view;
    const st = last || {};
    if (!v || !v.active) {
      $('qsTitle').textContent = v && v.phase === 'done' ? '这轮结束了' : '一起自习';
      if (v && v.phase === 'done') {
        setBody('<div class="qs-big">' + (v.cancelled ? '—' : '✓') + '</div><div class="qs-cap">' +
          (v.cancelled ? '发起人离开了，这一组提前结束' : ((v.lastValidCount || 0) + ' 人完成了最后一轮')) + '</div>' +
          '<div class="qs-foot">休息一下，或者再来一组。倒计时结束后面板会自动收起。</div>' +
          '<button class="qs-btn" id="qsDismiss" type="button">知道了</button>');
      } else if (st.canStart) {
        setBody(startFormHtml());
      } else if (!last || Date.now() - lastAt > 3000) {
        /* 还没拿到（或者已经过期）的状态：不能直接下结论说「你不在房间」，
           那会把人已经进了房的情况说成没进。 */
        setBody('<div class="qs-foot">' +
          (lastErr
            ? (staleReason(lastErr)
              ? esc(reasonText({ reason: lastErr }))
              : '还没拿到房间状态：' + esc(reasonText({ reason: lastErr })))
            : '正在读取房间状态…') +
          '</div>' + (lastErr ? '<button class="qs-btn" id="qsRefresh" type="button">重试</button>' : ''));
      } else {
        const joined = !!(st.room && st.room.joined);
        setBody('<div class="qs-foot">' +
          (joined
            ? '房间里还没有别人。等朋友进来，或者先把邀请码发给他。'
            : '你现在不在任何房间里。先在左边「群聊」里加入一个房间，再和朋友一起专注。') +
          '</div><button class="qs-btn" id="qsRefresh" type="button">刷新状态</button>');
      }
      return;
    }
    $('qsTitle').textContent = '一起自习';
    setBody(activeHtml(v));
  }

  async function act(name) {
    if (name === 'retry') { await poll(); return; }
    if (name === 'start') {
      formRounds = 4;
      formAuto = true;
      openSheet();
      return;
    }
    if (name === 'details') { openSheet(); return; }
    if (name === 'join') {
      const r = await call('study-join');
      if (!r || !r.ok) toast(reasonText(r), true);
      await poll();
      return;
    }
    if (name === 'leave') {
      const r = await call('study-leave');
      if (!r || !r.ok) toast(reasonText(r), true);
      closeSheet();
      await poll();
      return;
    }
    if (name === 'pause') {
      const v = last && last.view;
      const r = await call(v && v.phase === 'paused' ? 'study-resume' : 'study-pause');
      if (!r || !r.ok) toast(reasonText(r), true);
      await poll();
      return;
    }
    if (name === 'skip') {
      const r = await call('study-skip');
      if (!r || !r.ok) toast(reasonText(r), true);
      await poll();
      return;
    }
    if (name === 'end') {
      const r = await call('study-end');
      if (!r || !r.ok) toast(reasonText(r), true);
      closeSheet();
      await poll();
      return;
    }
    if (name === 'dismiss') {
      await call('study-leave');   // done 状态下 host/成员都只是收尾；主进程会自己清
      closeSheet();
      await poll();
    }
  }

  /* 事件委托：chip 和 sheet 都是整块 innerHTML 重写的，逐次绑监听会丢。 */
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-qs]');
    if (t) { act(t.dataset.qs).catch(() => {}); return; }
    const preset = e.target.closest('[data-preset]');
    if (preset) {
      const [f, b] = String(preset.dataset.preset || '').split('-').map(Number);
      formFocus = clampFocus(f);
      formBreak = clampBreak(b);
      renderSheet();
      return;
    }
    if (e.target.id === 'qsAuto') { formAuto = !formAuto; renderSheet(); return; }
    if (e.target.id === 'qsStart') {
      /* 三个数字都从输入框读：没有「自定义模式」这一层，
         改哪个就是哪个。 */
      formRounds = Math.max(1, Math.min(8, Math.round(Number(($('qsRounds') || {}).value) || formRounds)));
      formFocus = clampFocus(Number(($('qsFocus') || {}).value) || formFocus);
      formBreak = clampBreak(Number(($('qsBreak') || {}).value) || formBreak);
      const mv = formValues();
      call('study-create', { mode: [mv.focus, mv.break], rounds: formRounds, autoAdvance: formAuto })
        .then(async (r) => {
          if (!r || !r.ok) { toast(reasonText(r), true); return; }
          closeSheet();
          await poll();
        });
      return;
    }
    if (e.target.id === 'qsPause') { act('pause').catch(() => {}); return; }
    if (e.target.id === 'qsSkip') { act('skip').catch(() => {}); return; }
    if (e.target.id === 'qsEnd') { act('end').catch(() => {}); return; }
    if (e.target.id === 'qsJoin') { act('join').catch(() => {}); return; }
    if (e.target.id === 'qsLeave') { act('leave').catch(() => {}); return; }
    if (e.target.id === 'qsDismiss') { act('dismiss').catch(() => {}); return; }
    if (e.target.id === 'qsRefresh') { act('retry').catch(() => {}); return; }
  });

  async function poll() {
    let r = null;
    try { r = await api.peerCommand('study-status'); }
    catch (e) { r = { ok: false, reason: 'ipc' }; }
    /* 拿不到就保留上一帧：一次抖动不该把倒计时清成空白；
       但要把原因记下来，弹层里能说清楚是「没进房」还是「没连上」。 */
    if (r && r.ok) { last = r; lastErr = ''; lastAt = Date.now(); }
    else lastErr = String((r && r.reason) || 'ipc');
    renderChip();
    paintGi();
    if (sheet && !sheet.hidden) renderSheet();
  }

  function start() {
    if (!build()) return;
    css();
    poll();
    /* 面板不可见时 1 秒一次 IPC 太浪费；回到前台立刻补一帧。 */
    timer = setInterval(() => {
      if (document.hidden) return;
      poll();
    }, 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
    /* 给布局巡检 / 其它脚本留一个稳定入口，不必去猜 DOM */
    window.__qcStudy = { open: () => openSheet(), get: () => last };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
