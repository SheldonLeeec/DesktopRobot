/* ============================================================
 * 聊天面板（微信式多会话）
 * ------------------------------------------------------------
 * 一个面板两个视图：
 *   list —— 会话列表（头像 / 名字 / 最后一句 / 时间）
 *   chat —— 某个会话的对话
 * 每个会话有自己的历史和语气，互不串味。
 * 请求仍走主进程（IPC），API key 不进渲染层。
 * ============================================================ */
(function () {
  const Q = window.__QC;
  const api = window.petAPI || null;

  if (!Q || !Q.S) return;

  const STORE = 'qc.chat.v3';
  const OLD_STORE = 'qc.chat.history';
  const KEEP_MSGS = 60;    // 每个会话存多少条
  const SEND_MSGS = 16;    // 每次发给模型多少条

  const PERSONAS = {
    chat: { name: '闲聊', icon: '🤖', hint: '' },
    study: {
      name: '学习',
      icon: '📚',
      hint: '对方主要在聊学习、作业、考试。可以适度提醒节奏，但别说教。'
    },
    tech: {
      name: '技术',
      icon: '💻',
      hint: '对方主要在聊技术问题。回答可以更直接、更具体，允许提到代码片段。'
    },
    heart: {
      name: '树洞',
      icon: '🌙',
      hint: '对方在倾诉。先接住情绪，再考虑给建议；不要急着解决问题，也不要说"想开点"。'
    }
  };

  let panel = null;
  let bodyEl = null;
  let inputEl = null;
  let hdTitle = null;
  let hdSub = null;
  let backBtn = null;
  let newBtn = null;
  let inputRow = null;

  let store = { active: '', convs: [] };
  let view = 'list';       // list | chat
  let sending = false;
  let creating = false;    // 新建会话的表单是否展开
  let bridgeOn = false;    // 浏览器桥连没连上（⚡ 按钮的亮灭）

  /* ---------------- 存储 ---------------- */

  function uid() {
    return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  }

  function newConv(name, persona) {
    const p = PERSONAS[persona] ? persona : 'chat';
    return {
      id: uid(),
      name: String(name || '').trim().slice(0, 12) || '新对话',
      persona: p,
      icon: PERSONAS[p].icon,
      at: Date.now(),
      msgs: []
    };
  }

  function load() {
    let raw = null;
    try { raw = localStorage.getItem(STORE); } catch (e) {}

    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.convs)) {
          store = {
            active: String(parsed.active || ''),
            convs: parsed.convs
              .filter((c) => c && c.id)
              .map((c) => ({
                id: String(c.id),
                name: String(c.name || '对话').slice(0, 12),
                persona: PERSONAS[c.persona] ? c.persona : 'chat',
                icon: String(c.icon || PERSONAS[c.persona]?.icon || '💬'),
                at: Number(c.at) || Date.now(),
                msgs: Array.isArray(c.msgs)
                  ? c.msgs.filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
                  : []
              }))
          };
        }
      } catch (e) {}
    }

    // 老版本只有一条历史，搬进第一个会话，别让聊天记录凭空消失
    if (!store.convs.length) {
      const c = newConv('小助手', 'chat');
      try {
        const old = JSON.parse(localStorage.getItem(OLD_STORE) || '[]');
        if (Array.isArray(old)) {
          c.msgs = old
            .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
            .slice(-KEEP_MSGS);
        }
      } catch (e) {}
      store.convs = [c];
      store.active = c.id;
    }

    if (!store.convs.some((c) => c.id === store.active)) store.active = store.convs[0].id;
    save();
  }

  function save() {
    try {
      store.convs.forEach((c) => { c.msgs = c.msgs.slice(-KEEP_MSGS); });
      localStorage.setItem(STORE, JSON.stringify(store));
    } catch (e) {}
  }

  function active() {
    return store.convs.find((c) => c.id === store.active) || store.convs[0];
  }

  /* ---------------- 工具 ---------------- */

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function clock(ts) {
    const d = new Date(Number(ts) || Date.now());
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    if (sameDay) return hm;
    return (d.getMonth() + 1) + '/' + d.getDate();
  }

  function preview(c) {
    const last = c.msgs[c.msgs.length - 1];
    if (!last) return '还没聊过';
    return (last.role === 'user' ? '我：' : '') + last.content.replace(/\s+/g, ' ').slice(0, 26);
  }

  const BASE_SYSTEM =
    '你是一只住在电脑桌面上的小机器人，名字叫 QuizCopilot。' +
    '说话简短、口语化、有点可爱，但不要卖萌过头。' +
    '回答控制在 80 字以内，除非对方明确要求详细解释。' +
    '不要用 Markdown 标题和列表，聊天框很窄。';

  /* ---------------- 面板骨架 ---------------- */

  function build() {
    if (panel) return;

    const st = document.createElement('style');
    st.textContent = `
      .qc-chat {
        position: absolute; left: 10px;
        /* bottom 定位：表演扩窗时窗口向上长高，底边不动，
           面板才不会跟着窗口顶一起被顶出屏幕。
           90.67 = 346.67(视口) - 10(上边距) - 246(面板高) */
        top: auto; bottom: 90.67px;
        width: 288px; height: 300px;
        display: none; flex-direction: column;
        background: #15171e; color: #e8eaef;
        border: 1px solid rgba(255,255,255,.09);
        border-radius: 12px;
        box-shadow: 0 16px 40px rgba(0,0,0,.55);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
        font-size: 12px; line-height: 1.5;
        overflow: hidden;
      }
      .qc-chat.on { display: flex; }
      .qc-chat button { font-family: inherit; }
      .qc-chat button:focus-visible { outline: 2px solid #9abaff; outline-offset: -2px; }

      .qc-chat-hd {
        display: flex; align-items: center; gap: 6px;
        padding: 6px 8px; border-bottom: 1px solid rgba(255,255,255,.07);
        flex: 0 0 auto; min-height: 34px;
      }
      .qc-chat-hd .ttl { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; }
      .qc-chat-hd .ttl b { font-size: 11.5px; font-weight: 600; color: #dbe3f2;
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .qc-chat-hd .ttl i { font-style: normal; font-size: 9px; color: #7d8899; }
      .qc-chat-hd button {
        flex: 0 0 auto; border: none; background: transparent; color: #7b8394;
        font-size: 14px; line-height: 1; cursor: pointer; padding: 3px 5px; border-radius: 6px;
      }
      .qc-chat-hd button:hover { background: rgba(255,255,255,.08); color: #e8eaef; }
      .qc-chat-hd .new { font-size: 15px; }
      .qc-chat-hd .solve { font-size: 13px; color: #a8bcff; }
      .qc-chat-hd .solve:hover { background: rgba(107,141,244,.22); color: #e6edff; }
      .qc-chat-hd .solve.off { color: #565f70; }
      .qc-chat-hd .solve.off:hover { background: rgba(255,255,255,.05); color: #7b8496; }

      .qc-chat-body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }

      /* 会话列表 */
      .qc-clist { flex: 1 1 auto; overflow-y: auto; padding: 4px; }
      .qc-clist::-webkit-scrollbar { width: 5px; }
      .qc-clist::-webkit-scrollbar-thumb { background: rgba(255,255,255,.14); border-radius: 3px; }
      .qc-crow {
        width: 100%; display: flex; align-items: center; gap: 8px;
        padding: 6px 7px; border-radius: 9px; cursor: pointer; text-align: left;
        border: 1px solid transparent; background: transparent; color: inherit;
      }
      .qc-crow:hover { background: rgba(255,255,255,.05); }
      .qc-crow.on { background: rgba(107,141,244,.16); border-color: rgba(140,165,240,.32); }
      .qc-crow .ava {
        flex: 0 0 auto; width: 26px; height: 26px; border-radius: 8px;
        display: flex; align-items: center; justify-content: center;
        background: rgba(255,255,255,.06); font-size: 14px;
        border: 1px solid rgba(255,255,255,.06);
      }
      .qc-crow[data-p="chat"] .ava { background: linear-gradient(135deg, rgba(126,162,255,.32), rgba(126,162,255,.1)); border-color: rgba(126,162,255,.3); }
      .qc-crow[data-p="study"] .ava { background: linear-gradient(135deg, rgba(240,180,90,.32), rgba(240,180,90,.1)); border-color: rgba(240,180,90,.3); }
      .qc-crow[data-p="tech"] .ava { background: linear-gradient(135deg, rgba(110,231,168,.3), rgba(110,231,168,.1)); border-color: rgba(110,231,168,.28); }
      .qc-crow[data-p="heart"] .ava { background: linear-gradient(135deg, rgba(201,163,255,.32), rgba(201,163,255,.1)); border-color: rgba(201,163,255,.3); }
      .qc-crow .mid { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
      .qc-crow .mid b { font-size: 11.5px; font-weight: 600; color: #dbe3f2;
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .qc-crow .mid i { font-style: normal; font-size: 10px; color: #78849a;
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .qc-crow .t { flex: 0 0 auto; font-size: 9px; color: #66707f; align-self: flex-start; margin-top: 2px; }
      .qc-crow .del {
        flex: 0 0 auto; width: 18px; height: 18px; border-radius: 5px; border: none;
        background: transparent; color: #5d6675; cursor: pointer; font-size: 12px; line-height: 1;
        opacity: 0;
      }
      .qc-crow:hover .del { opacity: 1; }
      .qc-crow .del:hover { background: rgba(248,113,113,.2); color: #fca5a5; }

      /* 新建会话 */
      .qc-cnew { padding: 8px; display: flex; flex-direction: column; gap: 6px; }
      .qc-cnew input {
        width: 100%; box-sizing: border-box; padding: 5px 8px; border-radius: 7px;
        background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.12);
        color: #e8eaef; font: inherit; font-size: 11.5px; outline: none;
      }
      .qc-cnew input:focus { border-color: rgba(110,160,255,.55); }
      .qc-cnew .who { display: flex; gap: 4px; }
      .qc-cnew .who button {
        flex: 1 1 0; padding: 4px 0; border-radius: 6px; cursor: pointer;
        font-size: 10.5px; color: #a9b6cd;
        background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.1);
      }
      .qc-cnew .who button.on { background: rgba(107,141,244,.26); border-color: rgba(160,180,250,.5); color: #eef3ff; }
      .qc-cnew .row { display: flex; gap: 6px; }
      .qc-cnew .row button {
        flex: 1 1 0; padding: 5px 0; border-radius: 7px; cursor: pointer; font-size: 11px;
      }
      .qc-cnew .row .ok { background: #3b7bff; color: #fff; border: none; }
      .qc-cnew .row .no { background: rgba(255,255,255,.05); color: #b9c3d4; border: 1px solid rgba(255,255,255,.1); }

      /* 消息 */
      .qc-chat-list {
        flex: 1 1 auto; overflow-y: auto; padding: 8px 9px;
        display: flex; flex-direction: column; gap: 6px;
      }
      .qc-chat-list::-webkit-scrollbar { width: 5px; }
      .qc-chat-list::-webkit-scrollbar-thumb { background: rgba(255,255,255,.14); border-radius: 3px; }
      .qc-msg {
        max-width: 88%; padding: 5px 8px; border-radius: 9px;
        word-break: break-word; white-space: pre-wrap;
        user-select: text; -webkit-user-select: text;
      }
      .qc-msg.me { align-self: flex-end; background: #2a4a86; color: #dfe9ff; border-bottom-right-radius: 3px; }
      .qc-msg.bot { align-self: flex-start; background: rgba(255,255,255,.06); color: #dfe3ea; border-bottom-left-radius: 3px; }
      .qc-msg.err { align-self: flex-start; background: rgba(239,68,68,.14); color: #f0a6a6; }
      .qc-empty { color: #6f7a8d; font-size: 11px; text-align: center; padding: 22px 12px; line-height: 1.8; }

      /* 输入 */
      .qc-chat-in { display: flex; gap: 6px; padding: 7px 8px; border-top: 1px solid rgba(255,255,255,.07); flex: 0 0 auto; }
      /* display:flex 会盖掉浏览器默认的 [hidden]{display:none}，得自己声明 */
      .qc-chat-in[hidden] { display: none; }
      .qc-chat-in input {
        flex: 1 1 auto; min-width: 0;
        background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.1);
        border-radius: 7px; padding: 5px 8px; color: #e8eaef;
        font-family: inherit; font-size: 12px; outline: none;
      }
      .qc-chat-in input:focus { border-color: rgba(110,160,255,.55); }
      .qc-chat-in button {
        flex: 0 0 auto; border: none; border-radius: 7px; cursor: pointer;
        background: #3b7bff; color: #fff; font-size: 12px; padding: 0 10px;
      }
      .qc-chat-in button:disabled { opacity: .5; cursor: default; }
    `;
    Q.S.shadow.appendChild(st);

    panel = document.createElement('div');
    panel.className = 'qc-chat';
    panel.innerHTML =
      '<div class="qc-chat-hd">' +
        '<button class="back" data-back="1" title="返回会话列表" hidden>‹</button>' +
        '<span class="ttl"><b></b><i></i></span>' +
        '<button class="solve" data-solve-browser="1" title="让浏览器答题">⚡</button>' +
        '<button class="new" data-new="1" title="开始新对话">＋</button>' +
        '<button data-x="1" title="关闭">×</button>' +
      '</div>' +
      '<div class="qc-chat-body"></div>' +
      '<div class="qc-chat-in" hidden><input type="text" placeholder="说点什么，回车发送…" aria-label="聊天消息" /><button data-send="1">发送</button></div>';
    Q.S.shadow.appendChild(panel);

    bodyEl = panel.querySelector('.qc-chat-body');
    inputEl = panel.querySelector('.qc-chat-in input');
    inputRow = panel.querySelector('.qc-chat-in');
    hdTitle = panel.querySelector('.qc-chat-hd .ttl b');
    hdSub = panel.querySelector('.qc-chat-hd .ttl i');
    backBtn = panel.querySelector('[data-back]');
    newBtn = panel.querySelector('[data-new]');

    panel.querySelector('[data-x]').addEventListener('click', function (e) {
      e.stopPropagation();
      close();
    });

    backBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      view = 'list';
      creating = false;
      render();
    });

    newBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      view = 'list';
      creating = !creating;
      render();
    });

    // ⚡ 让浏览器答题：活是扩展干的，这里只负责转达 + 走人
    panel.querySelector('[data-solve-browser]').addEventListener('click', function (e) {
      e.stopPropagation();
      if (Q.runBrowserSolve) Q.runBrowserSolve();
      close();
    });

    panel.querySelector('[data-send]').addEventListener('click', function (e) {
      e.stopPropagation();
      send();
    });

    inputEl.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); send(); }
      if (e.key === 'Escape') close();
    });

    // 面板里的点击不要冒泡到机器人
    panel.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    panel.addEventListener('click', function (e) { e.stopPropagation(); });

    // 面板是懒创建的：创建完要把当前的连接状态补上
    applyBridge();
  }

  /* ⚡ 按钮：亮着=扩展已连，灰的=没连 */
  function applyBridge() {
    if (!panel) return;
    const b = panel.querySelector('[data-solve-browser]');
    if (!b) return;
    b.classList.toggle('off', !bridgeOn);
    b.title = bridgeOn ? '让浏览器答题' : '浏览器未连接';
  }

  /* ---------------- 渲染 ---------------- */

  function renderHeader() {
    const c = active();
    if (view === 'chat') {
      backBtn.hidden = false;
      newBtn.hidden = true;
      hdTitle.textContent = c.name;
      hdSub.textContent = PERSONAS[c.persona].name + ' · ' + PERSONAS[c.persona].icon;
    } else {
      backBtn.hidden = true;
      newBtn.hidden = false;
      hdTitle.textContent = '对话';
      hdSub.textContent = store.convs.length + ' 个会话 · 话题分开聊';
    }
    inputRow.hidden = view !== 'chat';
  }

  function renderList() {
    if (creating) {
      const p = active();
      bodyEl.innerHTML =
        '<div class="qc-cnew">' +
          '<input type="text" maxlength="12" placeholder="给这个对话起个名字…" data-new-name />' +
          '<div class="who">' +
            Object.keys(PERSONAS)
              .map(
                (k) =>
                  `<button data-persona="${k}" class="${k === (p.persona || 'chat') ? 'on' : ''}">${PERSONAS[k].icon} ${PERSONAS[k].name}</button>`
              )
              .join('') +
          '</div>' +
          '<div class="row"><button class="ok" data-create="1">创建</button><button class="no" data-cancel="1">取消</button></div>' +
        '</div>';

      let picked = p.persona || 'chat';
      const nameInp = bodyEl.querySelector('[data-new-name]');
      bodyEl.querySelectorAll('[data-persona]').forEach((b) => {
        b.addEventListener('click', () => {
          picked = b.getAttribute('data-persona');
          bodyEl.querySelectorAll('[data-persona]').forEach((x) => x.classList.toggle('on', x === b));
        });
      });
      bodyEl.querySelector('[data-create]').addEventListener('click', () => {
        const c = newConv(nameInp.value || PERSONAS[picked].name + '对话', picked);
        store.convs.unshift(c);
        store.active = c.id;
        creating = false;
        view = 'chat';
        save();
        render();
        setTimeout(() => { if (inputEl) inputEl.focus(); }, 40);
      });
      bodyEl.querySelector('[data-cancel]').addEventListener('click', () => {
        creating = false;
        render();
      });
      setTimeout(() => nameInp.focus(), 40);
      return;
    }

    bodyEl.innerHTML =
      '<div class="qc-clist">' +
      store.convs
        .map(
          (c) =>
            `<button class="qc-crow${c.id === store.active ? ' on' : ''}" data-conv="${esc(c.id)}" data-p="${esc(c.persona)}">` +
              `<span class="ava">${c.icon}</span>` +
              `<span class="mid"><b>${esc(c.name)}</b><i>${esc(preview(c))}</i></span>` +
              `<span class="t">${clock(c.at)}</span>` +
              `<span class="del" data-del-conv="${esc(c.id)}" title="删除这个会话">×</span>` +
            `</button>`
        )
        .join('') +
      '</div>';

    bodyEl.querySelectorAll('[data-conv]').forEach((row) => {
      row.addEventListener('click', (e) => {
        const del = e.target.closest && e.target.closest('[data-del-conv]');
        if (del) {
          e.stopPropagation();
          const id = del.getAttribute('data-del-conv');
          store.convs = store.convs.filter((c) => c.id !== id);
          if (!store.convs.length) store.convs = [newConv('小助手', 'chat')];
          if (!store.convs.some((c) => c.id === store.active)) store.active = store.convs[0].id;
          save();
          render();
          return;
        }
        store.active = row.getAttribute('data-conv');
        view = 'chat';
        save();
        render();
        setTimeout(() => { if (inputEl) inputEl.focus(); }, 40);
      });
    });
  }

  function renderChat() {
    const c = active();
    if (!c.msgs.length) {
      bodyEl.innerHTML =
        `<div class="qc-chat-list"><div class="qc-empty">这里还是空的。<br>说点什么，只有这个对话记得住。</div></div>`;
      return;
    }
    bodyEl.innerHTML = '<div class="qc-chat-list"></div>';
    const list = bodyEl.querySelector('.qc-chat-list');
    c.msgs.slice(-30).forEach((m) => {
      const d = document.createElement('div');
      d.className = 'qc-msg ' + (m.role === 'user' ? 'me' : 'bot');
      d.textContent = m.content;
      list.appendChild(d);
    });
    list.scrollTop = list.scrollHeight;
  }

  function render() {
    if (!panel) return;
    renderHeader();
    if (view === 'chat') renderChat();
    else renderList();
  }

  /* ---------------- 发送 ---------------- */

  function push(role, content) {
    const c = active();
    c.msgs.push({ role, content, at: Date.now() });
    c.msgs = c.msgs.slice(-KEEP_MSGS);
    c.at = Date.now();
    save();
  }

  async function send() {
    const text = (inputEl.value || '').trim();
    if (!text || sending) return;

    const c = active();
    inputEl.value = '';
    push('user', text);
    renderChat();
    const list = bodyEl.querySelector('.qc-chat-list');

    sending = true;
    const btn = panel.querySelector('[data-send]');
    btn.disabled = true;
    btn.textContent = '思考中';
    const pending = document.createElement('div');
    pending.className = 'qc-msg bot';
    pending.textContent = '正在想…';
    list.appendChild(pending);
    list.scrollTop = list.scrollHeight;

    try {
      if (!api || !api.chatSend) throw new Error('宿主没准备好');

      const persona = PERSONAS[c.persona].hint;
      const sys = BASE_SYSTEM + (persona ? ' ' + persona : '') + `（这段对话叫「${c.name}」）`;
      const msgs = [{ role: 'system', content: sys }].concat(
        c.msgs.slice(-SEND_MSGS).map(function (m) { return { role: m.role, content: m.content }; })
      );
      const r = await api.chatSend(msgs);

      if (!r || !r.ok) {
        pending.remove();
        const err = document.createElement('div');
        err.className = 'qc-msg err';
        err.textContent =
          r && r.error === 'no-key'
            ? '还没填 API Key。右键机器人 → 设置。'
            : '出错了：' + String((r && r.error) || '未知原因').slice(0, 60);
        list.appendChild(err);
        list.scrollTop = list.scrollHeight;
        if (!inputEl.value) inputEl.value = text;
        c.msgs.pop();     // 撤掉这句用户消息，重发时不会重复
        save();
        return;
      }

      const reply = String(r.text || '').trim() || '（没说话）';
      pending.textContent = reply;
      list.scrollTop = list.scrollHeight;
      push('assistant', reply);

      if (r.reminder && Q.mascot) Q.mascot.hop();
      if (!isOpen() && Q.mascot) Q.mascot.say(reply.slice(0, 44), 7000, false);
    } catch (e) {
      pending.remove();
      const err = document.createElement('div');
      err.className = 'qc-msg err';
      err.textContent = '出错了：' + String((e && e.message) || e).slice(0, 60);
      list.appendChild(err);
      if (!inputEl.value) inputEl.value = text;
      c.msgs.pop();
      save();
    } finally {
      sending = false;
      btn.disabled = false;
      btn.textContent = '发送';
      if (isOpen() && view === 'chat') inputEl.focus();
    }
  }

  /* ---------------- 开关 ---------------- */

  function open() {
    build();
    load();
    if (!store.convs.some((c) => c.id === store.active)) view = 'list';
    if (Q.wardrobePanel && Q.wardrobePanel.isOpen && Q.wardrobePanel.isOpen()) Q.wardrobePanel.close();
    if (Q.mascot) Q.mascot.say('', 0, false);
    panel.classList.add('on');
    render();
    if (api && api.focusWindow) api.focusWindow();
    if (view === 'chat') setTimeout(function () { if (inputEl) inputEl.focus(); }, 60);
  }

  function close() {
    if (!panel) return;
    panel.classList.remove('on');
    creating = false;
    if (Q.mascot) Q.mascot.say('', 0, false);
  }

  function isOpen() {
    return !!(panel && panel.classList.contains('on'));
  }

  // 面板开着的时候，把「闲时说话」关掉：82-chat 会检查 Q.isBusy，
  // 否则它隔一会儿冒一句气泡，正好压在聊天面板上
  Q.isBusy = function () { return isOpen(); };

  // 再把 say 包一层：面板开着时任何气泡都不弹（番茄钟完成提示也走这里）
  if (Q.mascot && Q.mascot.say && !Q.mascot.__chatWrapped) {
    const origSay = Q.mascot.say;
    // 提醒等「必须说出来」的场合走这个，绕开面板的静音
    Q.mascot.sayRaw = origSay;
    Q.mascot.say = function (text, ms, clickable) {
      if (isOpen() && text) return;
      return origSay.apply(Q.mascot, arguments);
    };
    Q.mascot.__chatWrapped = true;
  }

  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && isOpen()) close();
  });

  Q.chatPanel = {
    open: open,
    close: close,
    isOpen: isOpen,
    el: function () { return panel; },
    // 浏览器桥连没连上：⚡ 按钮的亮灭
    setBridge: function (on) {
      bridgeOn = !!on;
      applyBridge();
    },
    // 给测试和外部用
    convs: function () { return store.convs; },
    setView: function (v) { view = v === 'chat' ? 'chat' : 'list'; if (isOpen()) render(); }
  };
})();
