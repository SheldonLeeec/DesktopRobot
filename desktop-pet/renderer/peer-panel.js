/* ============================================================
 * 好友与联机（独立面板）
 * ------------------------------------------------------------
 * 结构照 Discord / Steam 那套最省心的做法：
 *   左栏 = 人，右栏 = 对话，输入在底部，设置收进右栏第三个页签。
 * 面板只做展示和收集输入，网络、授权、系统调用都在主进程。
 *
 * 刷新方式：900ms 轮一次 status（人少、数据小，够用且不会漏）。
 * ============================================================ */
(function () {
  const api = window.petAPI;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

  const EMOJI = ['😀', '🎉', '❤️', '😭', '👀', '👍', '🐟', '🌙', '⭐', '🍰', '💤', '🔥'];

  let cfg = null;
  let lastChatKey = '';
  let toastTimer = 0;
  let busy = false;
  let polling = false;
  let sending = false;

  /* ---------------- 小工具 ---------------- */

  function toast(text, cls) {
    const el = $('saveMsg');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'msg' + (cls ? ' ' + cls : '');
    clearTimeout(toastTimer);
    if (cls) {
      toastTimer = setTimeout(() => {
        el.textContent = '';
        el.className = 'msg';
      }, 2600);
    }
  }

  function setSw(el, on) {
    el.classList.toggle('on', !!on);
    el.setAttribute('aria-checked', on ? 'true' : 'false');
  }
  const swOn = (el) => el.classList.contains('on');

  function hhmm(ts) {
    const d = new Date(ts || Date.now());
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function cmd(action, arg) {
    return api.peerCommand(action, arg).catch(() => ({ ok: false }));
  }

  /* ---------------- 页签 ---------------- */

  function showTab(name) {
    for (const b of document.querySelectorAll('.tabs button')) {
      b.classList.toggle('on', b.dataset.tab === name);
    }
    for (const id of ['chat', 'play', 'set']) {
      const el = $('tab-' + id);
      if (el) el.hidden = id !== name;
    }
    if (name === 'set') loadCfg();
  }

  for (const b of document.querySelectorAll('.tabs button')) {
    b.addEventListener('click', () => showTab(b.dataset.tab));
  }

  /* ---------------- 状态渲染 ---------------- */

  function renderStatus(st) {
    const joined = !!(st && st.joined);
    const count = (st && st.peers ? st.peers.length : 0) + (joined ? 1 : 0);
    $('pill').classList.toggle('on', joined);
    $('pillText').textContent = joined
      ? (count > 1 ? count + ' 人在线' : '已进房，等朋友')
      : '未连接';
    $('memberCount').textContent = joined ? String(count) : '0';

    const hasPeers = !!(st && st.peers && st.peers.length);
    document.body.dataset.hasPeers = hasPeers ? '1' : '0';

    /* 聊天 / 引导 二选一 */
    $('onboard').hidden = joined;
    $('log').hidden = !joined;
    $('composer').hidden = !joined;
    $('btnLeave').disabled = !joined;
    for (const b of document.querySelectorAll('#tab-play .card, #emoji button')) b.disabled = !hasPeers;
    $('btnInvite').disabled = !joined;
    if (!joined) {
      if (!cfg) loadCfg();
      return;
    }
    $('text').disabled = !hasPeers;
    $('btnSend').disabled = !hasPeers;
    $('text').placeholder = hasPeers ? '说点什么…（回车发送）' : '等朋友进来再说话';
    for (const b of document.querySelectorAll('#tab-play .card')) {
      b.disabled = !hasPeers;
    }
  }

  function renderMembers(st) {
    const list = $('members');
    const joined = !!(st && st.joined);
    if (!joined) {
      list.innerHTML = '<div class="tip" style="padding:8px">还没有进房间</div>';
      return;
    }
    const nick = (cfg && cfg.peerNick) || '我';
    let html = '<div class="mrow">' +
      '<span class="dot on"></span>' +
      '<div class="mbody"><div class="mname me">' + esc(nick) + ' <span class="msub">（你）</span></div>' +
      '<div class="msub">在线</div></div></div>';

    const peers = (st && st.peers) || [];
    for (const p of peers) {
      const lost = p.lost || p.conn === 'failed';
      const dot = lost ? 'lost' : (p.state === 'suspect' ? 'away' : 'on');
      const sub = lost ? '连接不稳' : (p.rtt ? p.rtt + ' ms' : '在线');
      html += '<div class="mrow">' +
        '<span class="dot ' + dot + '"></span>' +
        '<div class="mbody"><div class="mname">' + esc(p.nick || String(p.fp || '').slice(0, 4)) + '</div>' +
        '<div class="msub">' + esc(sub) + '</div></div></div>';
    }
    list.innerHTML = html;
  }

  function renderChat(st) {
    const joined = !!(st && st.joined);
    if (!joined) { lastChatKey = ''; return; }
    const log = $('log');
    const chat = (st && Array.isArray(st.chat)) ? st.chat : [];
    const last = chat[chat.length - 1];
    const key = chat.length + '|' + (last ? last.at + '|' + (last.text || '') : '');
    if (key === lastChatKey) return;
    lastChatKey = key;

    const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    let html = '';
    for (const m of chat) {
      if (m.sys) {
        html += '<div class="msg sys"><div class="bubble">' + esc(m.text) + '</div></div>';
        continue;
      }
      const cls = 'msg' + (m.self ? ' self' : '') + (m.emoji ? ' emoji' : '');
      html += '<div class="' + cls + '">' +
        '<div class="who">' + esc(m.self ? '我' : (m.nick || '')) + ' · ' + hhmm(m.at) + '</div>' +
        '<div class="bubble">' + esc(m.text) + '</div></div>';
    }
    if (!chat.length) {
      html = '<div class="msg sys"><div class="bubble">' +
        (document.body.dataset.hasPeers === '1' ? '说句话试试' : '等朋友进来就能聊天') +
        '</div></div>';
    }
    log.innerHTML = html;
    if (nearBottom || chat.length <= 1) log.scrollTop = log.scrollHeight;
  }

  async function poll() {
    if (polling) return;
    polling = true;
    try {
      const r = await cmd('status');
      if (!r || !r.ok || !r.status) { $('pillText').textContent = '状态暂时无法读取，正在重试'; return; }
      renderStatus(r.status); renderMembers(r.status); renderChat(r.status);
    } finally { polling = false; }
  }

  /* ---------------- 进房 ---------------- */

  async function createRoom() {
    if (busy) return;
    busy = true;
    try {
      const nick = $('obNick').value.trim();
      if (nick) await cmd('set', { peerNick: nick });
      const r = await cmd('createRoom');
      if (r && r.ok) {
        cfg = null;
        openInvite(r.invite);
        poll();
      } else {
        toast('创建失败：' + ((r && r.reason) || '未知'), 'bad');
      }
    } finally {
      busy = false;
    }
  }

  async function joinRoom(code) {
    const invite = String(code || $('obCode').value || '').trim();
    if (!invite) { toast('先粘贴邀请码', 'bad'); return; }
    if (busy) return;
    busy = true;
    try {
      const nick = $('obNick').value.trim();
      if (nick) await cmd('set', { peerNick: nick });
      const r = await cmd('joinRoom', { invite: invite });
      if (r && r.ok) {
        cfg = null;
        $('obCode').value = '';
        poll();
      } else {
        toast('加入失败：' + ((r && r.reason) || '邀请码不对'), 'bad');
      }
    } finally {
      busy = false;
    }
  }

  function openInvite(invite) {
    const code = invite || (cfg && cfg.peerLastRoom) || '';
    $('mTitle').textContent = '邀请朋友';
    $('mText').textContent = '把这个邀请码发给他，粘进「加入房间」就行。';
    $('mCode').value = code || '还没有房间，先创建一个';
    $('modal').hidden = false;
    setTimeout(() => { try { $('mCode').select(); } catch (e) {} }, 30);
  }

  $('mCopy').addEventListener('click', async () => {
    const code = $('mCode').value.trim();
    if (!code) return;
    try { await navigator.clipboard.writeText(code); } catch (e) { $('mCopy').textContent = '复制失败，请选中后按 Ctrl+C'; return; }
    $('mCopy').textContent = '已复制';
    setTimeout(() => { $('mCopy').textContent = '复制'; }, 1200);
  });
  $('mOk').addEventListener('click', () => { $('modal').hidden = true; });
  $('mCode').addEventListener('click', () => { try { $('mCode').select(); } catch (e) {} });

  $('obCreate').addEventListener('click', createRoom);
  $('obJoin').addEventListener('click', () => joinRoom());
  $('obCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinRoom(); });

  $('btnInvite').addEventListener('click', async () => {
    const r = await cmd('invite');
    if (r && r.ok && r.invite) openInvite(r.invite);
    else toast('未能获取邀请码，请检查房间状态后重试', 'bad');
  });

  $('btnLeave').addEventListener('click', async () => {
    await cmd('leave');
    lastChatKey = '';
    poll();
  });

  $('sCopy').addEventListener('click', async () => {
    const code = $('sInvite').value.trim();
    if (!code) return;
    const r = await cmd('copyInvite', { text: code });
    toast(r && r.ok ? '邀请码已复制' : '复制失败，请选中邀请码后按 Ctrl+C', r && r.ok ? 'ok' : 'bad');
  });
  $('sLeave').addEventListener('click', async () => {
    await cmd('leave');
    lastChatKey = '';
    poll();
  });

  /* ---------------- 聊天 ---------------- */

  for (const e of EMOJI) {
    const b = document.createElement('button');
    b.textContent = e;
    b.type = 'button';
    b.title = '发这个表情';
    b.addEventListener('click', () => sendChat(e, true));
    $('emoji').appendChild(b);
  }

  async function sendChat(text, emoji) {
    const t = String(text == null ? $('text').value : text).trim();
    if (!t || sending) return;
    sending = true;
    const r = await cmd('say', { text: t, emoji: !!emoji });
    sending = false;
    if (r && r.ok) {
      if (!emoji && $('text').value.trim() === t) $('text').value = '';
      /* 主进程 60ms 合并一帧，立刻拉可能还是旧的；错开一次再拉 */
      setTimeout(poll, 250);
    } else {
      $('text').placeholder = '没发出去，确认房间还在线';
    }
  }

  $('btnSend').addEventListener('click', () => sendChat());
  $('text').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); sendChat(); }
  });

  /* ---------------- 互动 ---------------- */

  for (const b of document.querySelectorAll('#tab-play .card[data-act]')) {
    b.addEventListener('click', async () => {
      const id = b.dataset.act;
      const r = id === 'pat'
        ? await cmd('pat')
        : await cmd('duo', { id: id });
      if (!r || !r.ok) toast('没发出去，确认房间里有人', 'bad');
    });
  }

  for (const b of document.querySelectorAll('#tab-play .card[data-prank]')) {
    b.addEventListener('click', async () => {
      const r = await cmd('prank', { kind: b.dataset.prank, level: Number(b.dataset.level) });
      if (!r || !r.ok) toast('没发出去，确认房间里有人', 'bad');
      else toast('已经发过去了', 'ok');
    });
  }

  /* ---------------- 设置 ---------------- */

  function fillCfg(c) {
    cfg = c || {};
    $('sNick').value = cfg.peerNick || '';
    $('sMax').value = String(cfg.peerMaxPeople || 4);
    $('sInvite').value = cfg.peerLastRoom || '';
    $('sEntrance').value = cfg.peerEntrance || 'random';
    $('sPrank').value = String(cfg.peerPrankLevel == null ? 1 : cfg.peerPrankLevel);
    $('sRelay').value = cfg.peerRelayUrls || '';
    $('sTurn').value = cfg.peerTurn || '';
    $('sUpdMode').value = cfg.peerUpdateMode || 'notify';
    $('sUpdEvery').value = String(cfg.peerUpdateEvery == null ? 60 : cfg.peerUpdateEvery);
    setSw($('swShowName'), cfg.peerShowName !== false);
    setSw($('swGreet'), cfg.peerGreet !== false);
    setSw($('swContact'), cfg.peerDuoContact !== false);
    setSw($('swPat'), cfg.peerAllowPat !== false);
    setSw($('swNotice'), cfg.peerShareNotice !== false);
    setSw($('swNoCap'), cfg.peerNoCapture !== false);
    setSw($('swIdle'), cfg.peerIdleHide !== false);

    const ob = $('obNick');
    if (!ob.value) ob.value = cfg.peerNick || '';
    refreshUpd();
  }

  async function loadCfg() {
    let r = await cmd('configFull');
    if (!r || !r.ok) {
      try { r = { ok: true, cfg: await api.getConfig() }; } catch (e) {}
    }
    if (r && r.ok && r.cfg) fillCfg(r.cfg);
  }

  for (const id of ['swShowName', 'swGreet', 'swContact', 'swPat', 'swNotice', 'swNoCap', 'swIdle']) {
    $(id).addEventListener('click', () => setSw($(id), !swOn($(id))));
  }

  $('btnSave').addEventListener('click', async () => {
    const patch = {
      peerNick: $('sNick').value.trim(),
      peerMaxPeople: Number($('sMax').value) || 4,
      peerEntrance: $('sEntrance').value,
      peerPrankLevel: Number($('sPrank').value),
      peerRelayUrls: $('sRelay').value.trim(),
      peerTurn: $('sTurn').value.trim(),
      peerUpdateMode: $('sUpdMode').value,
      peerUpdateEvery: Number($('sUpdEvery').value),
      peerShowName: swOn($('swShowName')),
      peerGreet: swOn($('swGreet')),
      peerDuoContact: swOn($('swContact')),
      peerAllowPat: swOn($('swPat')),
      peerShareNotice: swOn($('swNotice')),
      peerNoCapture: swOn($('swNoCap')),
      peerIdleHide: swOn($('swIdle'))
    };
    const r = await cmd('set', patch);
    if (r && r.ok) {
      cfg = Object.assign({}, cfg, r.cfg || patch);
      toast('已保存' + (patch.peerNick !== undefined ? '（昵称重进房间后同步）' : ''), 'ok');
      poll();
    } else {
      const err = r && r.errors && r.errors[0];
      toast('保存失败' + (err ? '：' + err.key + ' ' + err.reason : ''), 'bad');
    }
  });

  /* ---------------- 更新 ---------------- */

  async function refreshUpd() {
    try {
      const r = await api.updateStatus();
      const st = r && r.status;
      if (!st) return;
      $('updStatus').textContent = '当前版本 ' + st.version +
        (st.staged ? ' · 已下载 ' + st.staged : '') +
        (st.writable ? '' : ' · 目录不可写');
    } catch (e) {}
  }

  $('updCheck').addEventListener('click', async () => {
    $('updStatus').textContent = '正在检查…';
    const r = await api.updateCheck(true);
    if (!r || !r.ok) {
      const map = { rate: 'GitHub 配额用完了，过一会儿再试', assets: '这个版本缺少更新包' };
      $('updStatus').textContent = '检查失败：' + (map[(r && r.reason) || ''] || (r && r.reason) || '未知');
      return;
    }
    if (r.state === 'latest') $('updStatus').textContent = '已是最新版本';
    else if (r.state === 'available') $('updStatus').textContent = '发现 ' + r.version + '；点「下载并安装」';
    else if (r.state === 'staged') $('updStatus').textContent = '已下载 ' + r.version + '，退出后安装';
    else $('updStatus').textContent = '状态：' + (r.state || '未知');
  });

  $('updInstall').addEventListener('click', async () => {
    $('updStatus').textContent = '正在下载并校验…';
    const r = await api.updateInstall();
    if (!r || !r.ok) {
      const map = { signature: '签名校验失败，已拒绝', 'zip-hash': '安装包哈希不对，已拒绝' };
      $('updStatus').textContent = '安装失败：' + (map[(r && r.reason) || ''] || (r && r.reason) || '未知');
      return;
    }
    if (r.state === 'installing') {
      $('updStatus').textContent = '正在退出并安装 ' + (r.version || '') + '…';
      return;
    }
    $('updStatus').textContent = r.state === 'latest' ? '已是最新版本' : '状态：' + (r.state || '未知');
  });

  $('updRollback').addEventListener('click', async () => {
    const r = await api.updateRollback();
    if (!r || !r.ok) $('updStatus').textContent = '没有可回滚的备份';
    else $('updStatus').textContent = '正在回滚并重启…';
  });

  if (api.onUpdate) {
    api.onUpdate((s) => {
      if (!s) return;
      if (s.state === 'available') $('updStatus').textContent = '发现新版本 ' + s.version;
      else if (s.state === 'staged') $('updStatus').textContent = '已下载 ' + s.version + '，退出后安装';
      else if (s.state === 'error') $('updStatus').textContent = '检查失败：' + (s.reason || '');
    });
  }

  /* ---------------- 窗口 ---------------- */

  $('btnClose').addEventListener('click', () => {
    if (api.closePeerPanel) api.closePeerPanel();
    else window.close();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('modal').hidden) { $('modal').hidden = true; return; }
      if (api.closePeerPanel) api.closePeerPanel();
    }
  });

  /* 打开时如果已经在房里，直接停在聊天页 */
  (async function boot() {
    await loadCfg();
    await poll();
    if ($('onboard').hidden) {
      setTimeout(() => { try { $('text').focus(); } catch (e) {} }, 120);
    }
    setInterval(poll, 900);
    // Keep the explicit check/install result visible until the next user action.
  })();
})();
