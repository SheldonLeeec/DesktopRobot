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
  let lastJoined = false;
  let joinDeadline = 0;      // 点完「加入」后等 joined 帧的截止时间
  let joinWait = 0;          // 超时提示的 timer

  /* ---------------- 小工具 ---------------- */

  /* 引导页专用的状态行。进房成不成功都得让人看见，
     不能只在设置页那个 hidden 的 savebar 里写字。 */
  function obState(text, cls) {
    const el = $('obMsg');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'obmsg' + (cls ? ' ' + cls : '');
  }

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
    /* 没进房时引导页才是当前可见页面：同样的提示在这里再说一遍 */
    if (!lastJoined) obState(text || '', cls);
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

  /* 默认不加超时（普通操作本来就该等主进程）；进房这种关键动作加一道闸，
     免得某个挂住的 IPC 把 busy 永久锁死，之后每次点击都静默 return。 */
  function cmd(action, arg, ms) {
    const p = api.peerCommand(action, arg).catch(() => ({ ok: false, reason: 'ipc' }));
    if (!ms) return p;
    return new Promise((resolve) => {
      let done = false;
      const t = setTimeout(() => {
        if (done) return;
        done = true;
        resolve({ ok: false, reason: 'timeout' });
      }, ms);
      p.then((r) => {
        if (done) return;
        done = true;
        clearTimeout(t);
        resolve(r);
      });
    });
  }

  /* ---------------- 页签 ---------------- */

  function showTab(name) {
    for (const b of document.querySelectorAll('.tabs button')) {
      b.classList.toggle('on', b.dataset.tab === name);
    }
    for (const id of ['chat', 'friends', 'play', 'set']) {
      const el = $('tab-' + id);
      if (el) el.hidden = id !== name;
    }
    /* 只在还没加载过时读配置。以前每次切回设置都 loadCfg，
       会把用户刚改、还没点「保存」的界面状态整个盖回磁盘值 ——
       表现就是开关「自己关上了」。 */
    if (name === 'set' && !cfg) loadCfg();
  }

  for (const b of document.querySelectorAll('.tabs button')) {
    b.addEventListener('click', () => showTab(b.dataset.tab));
  }

  let friendError = '', friendErrorUntil = 0;
  let friendKey = '', friendData = [], seenRequests = new Set();
  const friendButton = (action, id, text, disabled) => '<button class="btn" data-friend-action="'+action+'" data-id="'+esc(id)+'"'+(disabled?' disabled':'')+'>'+text+'</button>';
  async function renderFriends(st) {
    const r = await cmd('friends-status');
    if (!r || !r.ok) { $('friendNotice').textContent = r && r.reason || '好友列表加载失败'; return; }
    const rows = r.friends || [], requests = r.requests || [], peers = st && st.peers || [];
    friendData = rows;
    const key = JSON.stringify([rows,requests,r.note,peers.map(p=>[p.fp,p.nick])]);
    if (key === friendKey) return;
    friendKey = key;
    $('friendNotice').textContent = Date.now()<friendErrorUntil ? friendError : (r.note || '');
    const pending = rows.filter(f=>f.state==='incoming');
    $('friendBadge').textContent = requests.length+pending.length || '';
    const ids = [...requests.map(q=>q.id), ...pending.map(f=>'friend:'+f.fp)];
    if (ids.some(id=>!seenRequests.has(id))) showTab('friends');
    seenRequests = new Set(ids);
    const row = (name,sub,buttons,attrs='') => '<div class="friend-row" '+attrs+'><div class="friend-info"><b>'+esc(name)+'</b><small>'+esc(sub)+'</small></div>'+buttons+'</div>';
    $('friendRequests').innerHTML = (requests.length || pending.length ? '<h3>待处理申请</h3>' : '') + requests.map(q=>row(q.nick,'申请加入你的房间 · 同意后发送邀请',
      friendButton('allow',q.id,'同意加入')+friendButton('deny',q.id,'拒绝'))).join('') + pending.map(f=>row(f.nick,'想添加你为好友',
      friendButton('accept',f.fp,'同意好友')+friendButton('decline',f.fp,'拒绝'))).join('');
    /* 好友列表按「在线 / 离线」分组，带状态点和统计。
       以前和设置页一样一长条糊下来，看不出谁在线、谁是待确认。 */
    const accepted = rows.filter(f=>f.state!=='incoming');
    const onlineRows = accepted.filter(f=>f.online && f.state!=='outgoing');
    const offlineRows = accepted.filter(f=>!f.online || f.state==='outgoing');
    const rowOf = (f) => row(f.nick,
      f.state==='outgoing'?'等待对方同意好友申请':f.pending?'入房申请已发送，等待同意':f.online?'在线 · 可申请加入':'离线 · 等对方打开桌宠',
      (f.state==='accepted'?friendButton('join',f.fp,f.pending?'等待同意':'申请加入',!f.online||f.pending):'')+friendButton('remove',f.fp,f.state==='outgoing'?'取消申请':'移除'),
      'data-friend-fp="'+esc(f.fp)+'" data-online="'+(f.online?'1':'0')+'" tabindex="0"');
    $('friendList').innerHTML = accepted.length ? (
      '<div class="friend-stat"><b>'+accepted.length+'</b> 位好友 <span>·</span> <b>'+onlineRows.length+'</b> 人在线</div>' +
      (onlineRows.length ? '<div class="friend-group">在线</div>' + onlineRows.map(rowOf).join('') : '') +
      (offlineRows.length ? '<div class="friend-group">离线</div>' + offlineRows.map(rowOf).join('') : '')
    ) : '<div class="friend-empty">还没有好友<br><span style="font-size:12px">先和朋友进入同一个房间，再在下面点「添加好友」</span></div>';
    $('friendCandidates').innerHTML = peers.filter(p=>!rows.some(f=>f.fp===p.fp)).map(p=>row(p.nick||'朋友','当前房间成员',friendButton('add',p.fp,'添加好友'))).join('') || '<p class="friend-help">暂无可添加的成员</p>';
  }
  document.addEventListener('click', async e => {
    const b=e.target.closest('[data-friend-action]');
    if (!b) { $('friendMenu').hidden=true; return; }
    const action=b.dataset.friendAction, id=b.dataset.id;
    const map={add:['friends-add',{fp:id}],join:['friends-join',{fp:id}],remove:['friends-remove',{fp:id}],
      accept:['friends-decide',{fp:id,accept:true}],decline:['friends-decide',{fp:id,accept:false}],
      allow:['friends-answer',{id,accept:true}],deny:['friends-answer',{id,accept:false}]};
    if (!map[action]) return;
    b.disabled=true; $('friendMenu').hidden=true;
    const r=await cmd(...map[action]);
    $('friendNotice').textContent = r && r.ok ? (action==='join'?'申请已发送，等待对方同意':'已处理') : (r && r.reason==='room-full'?'房间已满，请先让一位成员离开':r && r.reason || '操作失败，请重试');
    if (!r || !r.ok) { friendError=$('friendNotice').textContent; friendErrorUntil=Date.now()+10000; }
    else friendErrorUntil=0;
    friendKey=''; b.disabled=false;
  });
  function openFriendMenu(e) {
    const row=e.target.closest('[data-friend-fp]'); if(!row)return;
    const f=friendData.find(f=>f.fp===row.dataset.friendFp);if(!f)return;
    e.preventDefault();const menu=$('friendMenu');
    menu.innerHTML=friendButton('join',f.fp,'申请加入他的房间',f.state!=='accepted'||!f.online||f.pending)+friendButton('remove',f.fp,'移除好友');
    const rect=row.getBoundingClientRect();
    menu.style.left=Math.max(8,Math.min(e.clientX||rect.left,window.innerWidth-205))+'px';
    menu.style.top=Math.max(8,Math.min(e.clientY||rect.bottom,window.innerHeight-110))+'px';menu.hidden=false;
    menu.querySelector('button:not(:disabled)')?.focus();
  }
  $('friendList').addEventListener('contextmenu',openFriendMenu);
  $('friendList').addEventListener('keydown',e=>{if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10'))openFriendMenu(e);});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')$('friendMenu').hidden=true;});

  /* ---------------- 状态渲染 ---------------- */

  function renderStatus(st) {
    const joined = !!(st && st.joined);
    lastJoined = joined;
    const count = (st && st.peers ? st.peers.length : 0) + (joined ? 1 : 0);
    /* 房间对象是本地建的，joined=true 不代表中继通。近一分钟内报过错就直说。 */
    const conn = st && st.conn;
    const connBad = !!(conn && conn.ok === false && conn.at && (Date.now() - conn.at < 60000));
    $('pill').classList.toggle('on', joined);
    $('pillText').textContent = connBad
      ? '连接异常：' + connText(conn.reason)
      : (joined ? (count > 1 ? count + ' 人在线' : '已进房，等朋友') : '未连接');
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
      /* 传输层 connect 失败会由主进程带在 status.conn 里，立刻说清楚，
         不用干等 12 秒超时。 */
      if (joinWait && conn && conn.ok === false && conn.at && (Date.now() - conn.at < 60000)) {
        clearJoinWait();
        obState('连不上房间：' + connText(conn.reason), 'bad');
      } else if (joinWait) {
        obState('已发出连接请求，正在等中继…', 'busy');
      }
      if (!cfg) loadCfg();
      return;
    }
    clearJoinWait();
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

  $('chatLatest').addEventListener('click', () => { $('log').scrollTop = $('log').scrollHeight; });
  $('log').addEventListener('scroll', () => {
    const log = $('log');
    $('chatLatest').hidden = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  });

  function renderChat(st) {
    const joined = !!(st && st.joined);
    if (!joined) { lastChatKey = ''; $('chatLatest').hidden = true; return; }
    const log = $('log');
    const chat = (st && Array.isArray(st.chat)) ? st.chat : [];
    const last = chat[chat.length - 1];
    const key = chat.length + '|' + (last ? last.at + '|' + (last.text || '') : '');
    if (key === lastChatKey) return;
    lastChatKey = key;

    const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    const oldTop = log.scrollTop;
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
    else log.scrollTop = oldTop;
    if (last && last.sys && Date.now() - last.at < 4000) toast(last.text);
  }

  async function poll() {
    if (polling) return;
    polling = true;
    try {
      const r = await cmd('status');
      if (!r || !r.ok || !r.status) { $('pillText').textContent = '状态暂时无法读取，正在重试'; return; }
      renderStatus(r.status); renderMembers(r.status); renderChat(r.status);
      await renderFriends(r.status);
    } finally { polling = false; }
  }

  /* ---------------- 进房 ---------------- */

  /* 主进程给的 reason 是机器码，直接甩给用户看不懂。 */
  const JOIN_ERR = {
    legacy: '这是旧版邀请码（QC1），让朋友升级后重新复制一次',
    version: '邀请码版本不认识',
    format: '邀请码格式不对：应该是 QC2. 开头的一长串，检查有没有复制全',
    room: '邀请码里的房间号不完整',
    secret: '邀请码里的口令不完整',
    fp: '邀请码结尾不完整',
    'no-identity': '本机身份还没准备好，重启桌宠再试',
    'bad-sender': '窗口校验没过，关掉面板重新打开再试',
    'not-allowed': '窗口权限不足，关掉面板重新打开再试',
    timeout: '等了 8 秒没响应，重启桌宠再试',
    ipc: '内部调用失败，重启桌宠再试'
  };
  const joinErrText = (r) => JOIN_ERR[(r && r.reason) || ''] ||
    ('加入失败（' + ((r && r.reason) || '未知') + '）');

  const CONN_ERR = {
    'no-trystero': '联机模块没加载（文件缺失），重装整包再试',
    'no-room': '房间号是空的'
  };
  function connText(r) {
    const s = String(r || '');
    if (CONN_ERR[s]) return CONN_ERR[s];
    if (s.indexOf('relay:') === 0) return '中继/握手失败：' + s.slice(6, 46);
    return '传输层报错：' + (s || 'unknown');
  }

  function clearJoinWait() {
    if (joinWait) { clearTimeout(joinWait); joinWait = 0; }
    joinDeadline = 0;
  }

  /* 主进程 joinRoom 返回 ok 只代表「已把连接指令发给桌宠窗口」，
     不代表真的连上了公共中继。等一帧 joined，等不到就给人一句能行动的话。 */
  function waitJoin() {
    clearJoinWait();
    joinDeadline = Date.now() + 12000;
    obState('已发出连接请求，正在等中继…', 'busy');
    joinWait = setTimeout(async () => {
      joinWait = 0;
      const r = await cmd('status');
      const s = r && r.status;
      if (s && s.joined) { joinDeadline = 0; obState('已进房', 'ok'); return; }
      if (s && s.conn && s.conn.ok === false && s.conn.at && (Date.now() - s.conn.at < 60000)) {
        joinDeadline = 0;
        obState('连不上房间：' + connText(s.conn.reason), 'bad');
        return;
      }
      joinDeadline = 0;
      obState('等了 12 秒还没进房：中继可能连不上（网络挡了 Nostr），也可能对方不在线。' +
        '可在设置里换中继，或点「创建房间」自己开一间验证。', 'bad');
    }, 12000);
  }

  function setBusy(on) {
    $('obJoin').disabled = !!on;
    $('obCreate').disabled = !!on;
    $('obJoin').textContent = on ? '处理中…' : '加入';
  }

  async function createRoom() {
    if (busy) return;
    busy = true;
    setBusy(true);
    try {
      const nick = $('obNick').value.trim();
      if (nick) await cmd('set', { peerNick: nick }, 8000);
      const r = await cmd('createRoom', null, 8000);
      if (r && r.ok) {
        cfg = null;
        waitJoin();
        openInvite(r.invite);
        poll();
      } else {
        clearJoinWait();
        toast('创建失败：' + joinErrText(r), 'bad');
      }
    } finally {
      busy = false;
      setBusy(false);
    }
  }

  async function joinRoom(code) {
    const invite = String(code || $('obCode').value || '').trim();
    if (!invite) { toast('先粘贴邀请码', 'bad'); return; }
    if (busy) return;
    busy = true;
    setBusy(true);
    obState('正在校验邀请码…', 'busy');
    try {
      const nick = $('obNick').value.trim();
      if (nick) await cmd('set', { peerNick: nick }, 8000);
      const r = await cmd('joinRoom', { invite: invite }, 8000);
      if (r && r.ok) {
        cfg = null;
        $('obCode').value = '';
        waitJoin();
        poll();
      } else {
        clearJoinWait();
        /* 失败不清输入框：让人能直接改，不用重新粘贴 */
        toast(joinErrText(r), 'bad');
      }
    } finally {
      busy = false;
      setBusy(false);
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
    clearJoinWait();
    obState('', '');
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
    clearJoinWait();
    obState('', '');
    lastChatKey = '';
    poll();
  });

  /* 已经在一个房间里时引导页是隐藏的，从设置页换房要一步到位：
     退房 → 切回聊天页（引导页出现）→ 聚焦邀请码输入框。 */
  $('sJoinOther').addEventListener('click', async () => {
    await cmd('leave');
    clearJoinWait();
    lastChatKey = '';
    showTab('chat');
    obState('已退出原房间，粘贴朋友的邀请码后点「加入」', 'busy');
    try { $('obCode').focus(); } catch (e) {}
    /* leave 的 joined:false 帧要等渲染层推过来，立刻 poll 会读到旧状态
       又把引导页藏回去。错开一拍再拉。 */
    setTimeout(poll, 300);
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
      else toast('正在发送，执行结果会显示在聊天记录里');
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
    $('sPrankCooldown').value = String(cfg.peerPrankCooldown == null ? 0 : cfg.peerPrankCooldown);
    $('sPrankHourly').value = String(cfg.peerPrankHourly == null ? 0 : cfg.peerPrankHourly);
    $('sRelay').value = cfg.peerRelayUrls || '';
    $('sTurn').value = cfg.peerTurn || '';
    $('sUpdMode').value = cfg.peerUpdateMode || 'notify';
    $('sUpdEvery').value = String(cfg.peerUpdateEvery == null ? 60 : cfg.peerUpdateEvery);
    $('sUpdBase').value = cfg.peerUpdateBase || '';
    setSw($('swShowName'), cfg.peerShowName !== false);
    setSw($('swGreet'), cfg.peerGreet !== false);
    setSw($('swContact'), cfg.peerDuoContact !== false);
    setSw($('swPat'), cfg.peerAllowPat !== false);
    setSw($('swHideReceipts'), cfg.peerHideReceipts === true);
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

  /* 开关类设置点一下就落盘。它们不像输入框那样有明显的「改完点保存」预期，
     以前只改界面，切个页就被 loadCfg 覆盖，看起来就像「自动关上了」。
     保存失败则把开关回滚，不让界面骗人。 */
  const SW_KEY = {
    swShowName: 'peerShowName',
    swGreet: 'peerGreet',
    swContact: 'peerDuoContact',
    swPat: 'peerAllowPat',
    swNotice: 'peerShareNotice',
    swNoCap: 'peerNoCapture',
    swIdle: 'peerIdleHide',
    swHideReceipts: 'peerHideReceipts'
  };
  for (const id of Object.keys(SW_KEY)) {
    $(id).addEventListener('click', async () => {
      const next = !swOn($(id));
      setSw($(id), next);
      const patch = {};
      patch[SW_KEY[id]] = next;
      const r = await cmd('set', patch);
      if (r && r.ok) {
        cfg = Object.assign({}, cfg, r.cfg || patch);
        toast('已保存', 'ok');
      } else {
        setSw($(id), !next);
        const err = r && r.errors && r.errors[0];
        toast('保存失败' + (err ? '：' + err.key + ' ' + err.reason : ''), 'bad');
      }
    });
  }

  $('btnSave').addEventListener('click', async () => {
    const patch = {
      peerNick: $('sNick').value.trim(),
      peerMaxPeople: Number($('sMax').value) || 4,
      peerEntrance: $('sEntrance').value,
      peerPrankLevel: Number($('sPrank').value),
      peerPrankCooldown: Number($('sPrankCooldown').value),
      peerPrankHourly: Number($('sPrankHourly').value),
      peerRelayUrls: $('sRelay').value.trim(),
      peerTurn: $('sTurn').value.trim(),
      peerUpdateMode: $('sUpdMode').value,
      peerUpdateEvery: Number($('sUpdEvery').value),
      peerUpdateBase: $('sUpdBase').value.trim(),
      peerShowName: swOn($('swShowName')),
      peerGreet: swOn($('swGreet')),
      peerDuoContact: swOn($('swContact')),
      peerAllowPat: swOn($('swPat')),
      peerShareNotice: swOn($('swNotice')),
      peerNoCapture: swOn($('swNoCap')),
      peerIdleHide: swOn($('swIdle')),
      peerHideReceipts: swOn($('swHideReceipts'))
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

  /* 更新失败时别把机器码甩给用户。404 尤其常见：Release 还没公开、
     仓库/账号不可访问时 GitHub 就返回它 —— 那不是程序坏了，本地版本照常用。 */
  const UPD_ERR = {
    rate: '更新源请求配额用完，过一会儿再试',
    'http-404': '更新源上没找到版本索引（HTTP 404）。当前版本照常用，不影响联机',
    'http-403': '更新源拒绝访问（HTTP 403）：分享链接不完整时会出现，检查设置里的更新源是否填了完整地址',
    'http-429': '请求太频繁，过一会儿再试',
    source: '更新源地址不合法，只接受 https 开头的完整地址',
    'no-updater': '更新模块没启动，重启桌宠再试',
    'bad-sender': '窗口校验没过，关掉面板重新打开再试',
    busy: '上一次检查还没结束，稍等一下',
    assets: '这个版本没有对应的更新包',
    version: '更新包版本号不合法，已忽略',
    json: '更新源返回的内容不对',
    signature: '签名校验失败，已拒绝安装',
    'zip-hash': '安装包哈希不对，已拒绝安装',
    'not-writable': '程序目录不可写，把整个文件夹移到非系统目录再试',
    'no-backup': '没有可回滚的备份',
    'apply-failed': '没能排上退出时安装，重启桌宠再试'
  };
  function updErrText(reason) {
    const r = String(reason || '');
    if (UPD_ERR[r]) return UPD_ERR[r];
    if (/^http-5\d\d$/.test(r)) return '更新源暂时不可用（' + r + '），过一会儿再试';
    if (/timeout|fetch|network|ENOTFOUND|ECONN|abort/i.test(r)) return '网络连不上更新源，检查网络后重试';
    return r ? ('暂时没查到（' + r + '）') : '未知原因';
  }

  async function refreshUpd() {
    try {
      const r = await api.updateStatus();
      const st = r && r.status;
      if (!st) return;
      let host = '';
      try { host = st.source ? new URL(st.source).host : ''; } catch (e) {}
      $('updStatus').textContent = '当前版本 ' + st.version +
        (host ? ' · 更新源 ' + host : '') +
        (st.staged ? ' · 已下载 ' + st.staged : '') +
        (st.writable ? '' : ' · 目录不可写');
    } catch (e) {}
  }

  $('updCheck').addEventListener('click', async () => {
    $('updStatus').textContent = '正在检查…';
    const r = await api.updateCheck(true);
    if (!r || !r.ok) {
      $('updStatus').textContent = '检查失败：' + updErrText(r && r.reason);
      return;
    }
    if (r.state === 'latest') $('updStatus').textContent = '已是最新版本';
    else if (r.state === 'available') $('updStatus').textContent = '发现 ' + r.version + '；点「下载并安装」';
    else if (r.state === 'staged') $('updStatus').textContent = '已下载 ' + r.version + '，退出后安装';
    else if (r.state === 'off') $('updStatus').textContent = '自动检查已关闭';
    else $('updStatus').textContent = '状态：' + (r.state || '未知');
  });

  $('updInstall').addEventListener('click', async () => {
    $('updStatus').textContent = '正在下载并校验…';
    const r = await api.updateInstall();
    if (!r || !r.ok) {
      $('updStatus').textContent = '没能安装：' + updErrText(r && r.reason);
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
    if (!r || !r.ok) $('updStatus').textContent = '回滚失败：' + updErrText(r && r.reason);
    else $('updStatus').textContent = '正在回滚并重启…';
  });

  if (api.onUpdate) {
    api.onUpdate((s) => {
      if (!s) return;
      if (s.state === 'available') $('updStatus').textContent = '发现新版本 ' + s.version;
      else if (s.state === 'staged') $('updStatus').textContent = '已下载 ' + s.version + '，退出后安装';
      else if (s.state === 'error') $('updStatus').textContent = '检查失败：' + updErrText(s.reason);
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
