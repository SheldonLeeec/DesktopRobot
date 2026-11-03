/* ============================================================
 * 聊天面板
 * ------------------------------------------------------------
 * 点机器人弹出一条小面板：上面是对话，下面是输入框。
 * 请求走主进程（IPC），API key 不进渲染层，也不受 CORS 限制。
 * ============================================================ */
(function () {
  const Q = window.__QC;
  const api = window.petAPI || null;

  if (!Q || !Q.S) return;

  const MAX_HISTORY = 20;

  let panel = null;
  let listEl = null;
  let inputEl = null;
  let sending = false;
  let history = [];        // [{role:'user'|'assistant', content}]

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function loadHistory() {
    try {
      const raw = localStorage.getItem('qc.chat.history');
      if (raw) { const parsed = JSON.parse(raw); history = Array.isArray(parsed) ? parsed.filter(m => m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string').slice(-MAX_HISTORY) : []; }
    } catch (e) { history = []; }
  }

  function saveHistory() {
    try {
      localStorage.setItem('qc.chat.history', JSON.stringify(history.slice(-MAX_HISTORY)));
    } catch (e) {}
  }

  function build() {
    if (panel) return;

    const st = document.createElement('style');
    st.textContent = `
      .qc-chat {
        position: absolute; left: 10px; top: 10px;
        width: 258px; height: 206px;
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
      .qc-chat button:focus-visible { outline: 2px solid #9abaff; outline-offset: -2px; }
      .qc-msg { user-select: text; -webkit-user-select: text; }
      .qc-chat-list { min-height: 0; overscroll-behavior: contain; }
      .qc-chat-hd button { min-width: 26px; min-height: 26px; border-radius: 6px; }
      .qc-chat-hd button:hover { background: #ffffff12; }
      .qc-chat-hd {
        display: flex; align-items: center; justify-content: space-between;
        padding: 7px 9px 6px; border-bottom: 1px solid rgba(255,255,255,.07);
        font-size: 11.5px; color: #9aa3b4; flex: 0 0 auto;
      }
      .qc-chat-hd button {
        border: none; background: transparent; color: #7b8394;
        font-size: 14px; line-height: 1; cursor: pointer; padding: 0 2px;
      }
      .qc-chat-hd button:hover { color: #e8eaef; }
      .qc-chat-list {
        flex: 1 1 auto; overflow-y: auto; padding: 8px 9px;
        display: flex; flex-direction: column; gap: 6px;
      }
      .qc-chat-list::-webkit-scrollbar { width: 5px; }
      .qc-chat-list::-webkit-scrollbar-thumb { background: rgba(255,255,255,.14); border-radius: 3px; }
      .qc-msg {
        max-width: 88%; padding: 5px 8px; border-radius: 9px;
        word-break: break-word; white-space: pre-wrap;
      }
      .qc-msg.me { align-self: flex-end; background: #2a4a86; color: #dfe9ff; border-bottom-right-radius: 3px; }
      .qc-msg.bot { align-self: flex-start; background: rgba(255,255,255,.06); color: #dfe3ea; border-bottom-left-radius: 3px; }
      .qc-msg.err { align-self: flex-start; background: rgba(239,68,68,.14); color: #f0a6a6; }
      .qc-chat-in {
        flex: 0 0 auto; display: flex; gap: 6px; padding: 7px 8px;
        border-top: 1px solid rgba(255,255,255,.07);
      }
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
        font-family: inherit;
      }
      .qc-chat-in button:disabled { opacity: .5; cursor: default; }
    `;
    Q.S.shadow.appendChild(st);

    panel = document.createElement('div');
    panel.className = 'qc-chat';
    panel.innerHTML =
      '<div class="qc-chat-hd"><span class="title">聊一会儿<span class="subtitle">QuizCopilot · 你的桌面伙伴</span></span><button data-x="1" title="关闭">×</button></div>' +
      '<div class="qc-chat-list"></div>' +
      '<div class="qc-chat-in"><input type="text" placeholder="说点什么，回车发送…" aria-label="聊天消息" /><button data-send="1">发送</button></div>';
    Q.S.shadow.appendChild(panel);

    listEl = panel.querySelector('.qc-chat-list');
    inputEl = panel.querySelector('input');

    panel.querySelector('[data-x]').addEventListener('click', function (e) {
      e.stopPropagation();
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
  }

  function addBubble(kind, text) {
    const d = document.createElement('div');
    d.className = 'qc-msg ' + kind;
    d.textContent = text;
    listEl.appendChild(d);
    listEl.scrollTop = listEl.scrollHeight;
    return d;
  }

  function renderHistory() {
    listEl.innerHTML = '';
    if (!history.length) {
      addBubble('bot', '我在。想聊点什么？');
      return;
    }
    history.slice(-8).forEach(function (m) {
      addBubble(m.role === 'user' ? 'me' : 'bot', m.content);
    });
  }

  async function send() {
    const text = (inputEl.value || '').trim();
    if (!text || sending) return;

    inputEl.value = '';
    addBubble('me', text);
    history.push({ role: 'user', content: text });

    sending = true;
    const btn = panel.querySelector('[data-send]');
    btn.disabled = true;
    const pending = addBubble('bot', '正在想…');
    btn.textContent = '思考中';

    try {
      if (!api || !api.chatSend) throw new Error('宿主没准备好');

      const msgs = [{ role: 'system', content: SYSTEM }].concat(
        history.slice(-MAX_HISTORY).map(function (m) { return { role: m.role, content: m.content }; })
      );
      const r = await api.chatSend(msgs);

      if (!r || !r.ok) {
        pending.remove();
        if (r && r.error === 'no-key') {
          addBubble('err', '还没填 API Key。右键机器人 → 设置。');
        } else {
          addBubble('err', '出错了：' + String((r && r.error) || '未知原因').slice(0, 60));
        }
        if (!inputEl.value) inputEl.value = text;
        history.pop();
        saveHistory();
        return;
      }

      const reply = String(r.text || '').trim() || '（没说话）';
      pending.textContent = reply;
      listEl.scrollTop = listEl.scrollHeight;
      history.push({ role: 'assistant', content: reply });
      saveHistory();

      // 建了提醒就蹦一下，给个"记下了"的反馈
      if (r.reminder && Q.mascot) Q.mascot.hop();

      // 面板开着就别再往气泡里也说一遍：两块会互相压住
      if (!isOpen() && Q.mascot) Q.mascot.say(reply.slice(0, 44), 7000, false);
    } catch (e) {
      pending.remove();
      addBubble('err', '出错了：' + String((e && e.message) || e).slice(0, 60));
      if (!inputEl.value) inputEl.value = text;
      history.pop();
      saveHistory();
    } finally {
      sending = false;
      btn.disabled = false;
      btn.textContent = '发送';
      if (isOpen()) inputEl.focus();
    }
  }

  const SYSTEM =
    '你是一只住在电脑桌面上的小机器人，名字叫 QuizCopilot。' +
    '说话简短、口语化、有点可爱，但不要卖萌过头。' +
    '回答控制在 80 字以内，除非对方明确要求详细解释。' +
    '不要用 Markdown 标题和列表，聊天框很窄。';

  function open() {
    build();
    if (Q.wardrobePanel && Q.wardrobePanel.isOpen && Q.wardrobePanel.isOpen()) Q.wardrobePanel.close();
    if (!sending) { loadHistory(); renderHistory(); }
    if (Q.mascot) Q.mascot.say('', 0, false);   // 面板占着这块地方，气泡先收起来
    panel.classList.add('on');
    if (api && api.focusWindow) api.focusWindow();
    setTimeout(function () { if (inputEl) inputEl.focus(); }, 60);
  }

  function close() {
    if (!panel) return;
    panel.classList.remove('on');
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

  Q.chatPanel = { open: open, close: close, isOpen: isOpen, el: function () { return panel; } };
})();
