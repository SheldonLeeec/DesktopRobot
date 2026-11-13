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
  let bar = null;
  let sheet = null;
  let toastEl = null;
  let last = null;
  let timer = 0;
  let toastTimer = 0;
  let busy = false;
  let formMode = '25-5';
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
      .qs-bar {
        flex: 0 0 auto; display: flex; align-items: center; gap: 9px;
        margin: 8px 12px 0; padding: 7px 9px 7px 10px;
        border: 1px solid var(--qc-line, rgba(255,255,255,.10));
        border-radius: 10px;
        background: color-mix(in srgb, var(--qc-accent, #c77955) 8%, var(--qc-soft, rgba(255,255,255,.04)));
        -webkit-app-region: no-drag;
      }
      .qs-bar[data-phase="break"] { background: color-mix(in srgb, #6aa6c9 9%, var(--qc-soft, rgba(255,255,255,.04))); }
      .qs-bar[data-phase="paused"], .qs-bar[data-phase="done"] { background: var(--qc-soft, rgba(255,255,255,.04)); }
      .qs-ico { font-size: 15px; line-height: 1; color: var(--qc-accent, #c77955); }
      .qs-main { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; }
      .qs-title { font-size: 12.5px; font-weight: 600; color: var(--qc-text, #eef2f9); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .qs-title b { font-variant-numeric: tabular-nums; font-size: 14px; margin-left: 4px; }
      .qs-sub { font-size: 10.5px; color: var(--qc-sub, #7d8798); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .qs-act {
        flex: 0 0 auto; height: 26px; padding: 0 9px; border-radius: 7px; cursor: pointer;
        border: 1px solid color-mix(in srgb, var(--qc-accent, #c77955) 42%, transparent);
        background: color-mix(in srgb, var(--qc-accent, #c77955) 12%, transparent);
        color: var(--qc-accent, #c77955); font: inherit; font-size: 11.5px; font-weight: 600;
      }
      .qs-act.ghost { border-color: var(--qc-line, rgba(255,255,255,.12)); background: transparent; color: var(--qc-sub, #8b95a7); }
      .qs-act:disabled { opacity: .45; cursor: default; }
      .qs-progress { height: 3px; border-radius: 2px; overflow: hidden; background: var(--qc-line, rgba(255,255,255,.10)); margin-top: 4px; }
      .qs-progress i { display: block; height: 100%; background: var(--qc-accent, #c77955); transition: width .9s linear; }

      .qs-sheet { position: absolute; inset: 0; z-index: 60; display: flex; align-items: flex-end; justify-content: center; background: rgba(8,10,14,.46); backdrop-filter: blur(2px); }
      .qs-card {
        width: min(340px, calc(100% - 24px)); margin: 0 0 12px;
        /* 面板最小高度 420：卡片不能只靠 70vh，必须自己封顶，
           否则矮窗口里底部按钮会被裁到屏幕外。 */
        max-height: calc(100% - 18px);
        display: flex; flex-direction: column; overflow: hidden;
        border: 1px solid var(--qc-line, rgba(255,255,255,.12)); border-radius: 14px;
        background: var(--qc-bg-2, #1b202b); color: var(--qc-text, #e8ecf4);
        box-shadow: 0 16px 40px rgba(0,0,0,.42);
      }
      .qs-hd { display: flex; align-items: center; gap: 8px; padding: 12px 14px 10px; border-bottom: 1px solid var(--qc-line, rgba(255,255,255,.08)); }
      .qs-hd b { font-size: 14px; flex: 1 1 auto; }
      .qs-x { width: 28px; height: 28px; border: 0; border-radius: 7px; background: transparent; color: var(--qc-sub, #8b95a7); font-size: 17px; cursor: pointer; }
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
        .qs-card { width: calc(100% - 12px); }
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

    bar = document.createElement('div');
    bar.className = 'qs-bar';
    bar.id = 'qcStudyBar';
    bar.hidden = true;
    bar.setAttribute('role', 'status');
    hd.insertAdjacentElement('afterend', bar);

    sheet = document.createElement('div');
    sheet.className = 'qs-sheet';
    sheet.id = 'qcStudySheet';
    sheet.hidden = true;
    sheet.innerHTML = '<div class="qs-card" role="dialog" aria-modal="true" aria-label="一起专注">' +
      '<div class="qs-hd"><b id="qsTitle">一起专注</b><button class="qs-x" id="qsClose" type="button" aria-label="关闭">×</button></div>' +
      '<div class="qs-bd"><div class="qs-note" id="qsNote" hidden></div><div id="qsBody"></div></div></div>';
    tab.appendChild(sheet);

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
    return true;
  }

  function openSheet() {
    if (!sheet) return;
    sheet.hidden = false;
    renderSheet();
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
    ipc: '面板和主进程没连上，重开面板再试'
  };
  const reasonText = (r) => ERR[(r && r.reason) || ''] || '没成功（' + ((r && r.reason) || '未知') + '）';

  function barHtml() {
    const v = last && last.view;
    if (!v || !v.active) return '';
    const p = PHASE[v.phase] || PHASE.focus;
    const joined = v.joined || v.isHost;
    const people = Math.max(1, (v.members || []).length);
    const sub = v.phase === 'break'
      ? ('休息 ' + clockText(v.remainMs) + (v.lastValidCount ? ' · 上轮 ' + v.lastValidCount + ' 人完成' : '') + ' · 下一轮 ' + v.mode.focus + ' 分钟')
      : ('第 ' + v.round + '/' + v.rounds + ' 轮 · ' + people + ' 人');
    return '<span class="qs-ico">' + p.icon + '</span>' +
      '<div class="qs-main"><span class="qs-title">' + p.label + '<b>' + clockText(v.remainMs) + '</b></span>' +
      '<span class="qs-sub">' + esc(sub) + '</span></div>' +
      (joined
        ? '<button class="qs-act ghost" data-qs="details" type="button">详情</button>'
        : '<button class="qs-act" data-qs="join" type="button">加入</button>');
  }

  function renderBar() {
    if (!bar) return;
    const v = last && last.view;
    const st = last || {};
    /* idle 的 phase 是 'idle'，不是 'done'。只看 phase 会把空状态
       画成「专注中 00:00」—— 这里以 active 为准。 */
    if (!v || !v.active) {
      /* 没有会话、但房间里有人：给一个轻量入口，别放一个大按钮占聊天区。 */
      if (st.canStart) {
        bar.hidden = false;
        bar.dataset.phase = 'idle';
        bar.innerHTML = '<span class="qs-ico">◐</span>' +
          '<div class="qs-main"><span class="qs-title">一起专注</span>' +
          '<span class="qs-sub">25 分钟一轮，结束时一起休息</span></div>' +
          '<button class="qs-act" data-qs="start" type="button">发起</button>';
      } else {
        bar.hidden = true;
      }
      return;
    }
    bar.hidden = false;
    bar.dataset.phase = v.phase;
    bar.innerHTML = barHtml();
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

  function formValues() {
    if (formMode === '25-5') return { focus: 25, break: 5 };
    if (formMode === '50-10') return { focus: 50, break: 10 };
    return {
      focus: Math.max(5, Math.min(120, Math.round(Number(formFocus) || 25))),
      break: Math.max(1, Math.min(30, Math.round(Number(formBreak) || 5)))
    };
  }

  function startFormHtml() {
    const v = formValues();
    const custom = formMode === 'custom';
    return '' +
      '<div class="qs-row"><span>模式</span><div class="qs-seg">' +
      '<button type="button" data-mode="25-5" class="' + (formMode === '25-5' ? 'on' : '') + '">25 / 5</button>' +
      '<button type="button" data-mode="50-10" class="' + (formMode === '50-10' ? 'on' : '') + '">50 / 10</button>' +
      '<button type="button" data-mode="custom" class="' + (custom ? 'on' : '') + '">自定义</button>' +
      '</div></div>' +
      (custom
        ? '<div class="qs-row"><span>专注分钟</span><input class="qs-num" id="qsFocus" type="number" min="5" max="120" value="' + v.focus + '"></div>' +
          '<div class="qs-row"><span>休息分钟</span><input class="qs-num" id="qsBreak" type="number" min="1" max="30" value="' + v.break + '"></div>'
        : '') +
      '<div class="qs-row"><span>轮数</span><input class="qs-num" id="qsRounds" type="number" min="1" max="8" value="' + formRounds + '"></div>' +
      '<div class="qs-row"><span>自动开始下一轮</span><button class="qs-sw ' + (formAuto ? 'on' : '') + '" id="qsAuto" type="button" role="switch" aria-checked="' + formAuto + '"></button></div>' +
      '<div class="qs-foot">一轮 ' + v.focus + ' 分钟，结束后休息 ' + v.break + ' 分钟。' +
      '完成判定：有效专注达到本轮的 80%（至少 5 分钟）；5 分钟轮需要完整参与。' +
      '发起之后只有你能暂停、跳过或结束。</div>' +
      '<button class="qs-btn primary" id="qsStart" type="button">开始 · ' + v.focus + ' 分钟</button>';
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
      $('qsTitle').textContent = v && v.phase === 'done' ? '这轮结束了' : '一起专注';
      if (v && v.phase === 'done') {
        setBody('<div class="qs-big">' + (v.cancelled ? '—' : '✓') + '</div><div class="qs-cap">' +
          (v.cancelled ? '发起人离开了，这一组提前结束' : ((v.lastValidCount || 0) + ' 人完成了最后一轮')) + '</div>' +
          '<div class="qs-foot">休息一下，或者再来一组。倒计时结束后面板会自动收起。</div>' +
          '<button class="qs-btn" id="qsDismiss" type="button">知道了</button>');
      } else if (st.canStart) {
        setBody(startFormHtml());
      } else {
        setBody('<div class="qs-foot">' +
          (st.room && st.room.joined ? '房间里还没有别人。等朋友进来，或者先把邀请码发给他。' : '先进一个房间，再发起一起专注。') +
          '</div>');
      }
      return;
    }
    $('qsTitle').textContent = '一起专注';
    setBody(activeHtml(v));
  }

  async function act(name) {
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

  /* 事件委托：bar 和 sheet 都是整块 innerHTML 重写的，逐次绑监听会丢。 */
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-qs]');
    if (t) { act(t.dataset.qs).catch(() => {}); return; }
    const mode = e.target.closest('[data-mode]');
    if (mode) { formMode = mode.dataset.mode; renderSheet(); return; }
    if (e.target.id === 'qsAuto') { formAuto = !formAuto; renderSheet(); return; }
    if (e.target.id === 'qsStart') {
      const n = Number(($('qsRounds') || {}).value) || formRounds;
      formRounds = Math.max(1, Math.min(8, Math.round(n)));
      if (formMode === 'custom') {
        formFocus = Math.max(5, Math.min(120, Math.round(Number(($('qsFocus') || {}).value) || formFocus)));
        formBreak = Math.max(1, Math.min(30, Math.round(Number(($('qsBreak') || {}).value) || formBreak)));
      }
      const mv = formValues();
      const mode = [mv.focus, mv.break];
      call('study-create', { mode: mode, rounds: formRounds, autoAdvance: formAuto })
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
  });

  async function poll() {
    let r;
    try { r = await api.peerCommand('study-status'); } catch (e) { return; }
    if (!r || !r.ok) return;
    last = r;
    renderBar();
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
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
