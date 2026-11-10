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


  let cfg = null;
  let lastChatKey = '';
  let toastTimer = 0;
  let busy = false;
  let polling = false;
  let sending = false;
  let lastJoined = false;
  let joinDeadline = 0;      // 点完「加入」后等 joined 帧的截止时间
  let joinWait = 0;          // 超时提示的 timer
  /* 互动目标：空 = 整个房间。多人房里没这个就没法只戳一个人。 */
  let selectedFp = '';
  let lastMembersKey = '';
  /* 图片按 id 缓存：缩略图一次取一张，原图只在点开大图时取 */
  const thumbCache = new Map();
  const fullCache = new Map();
  let sendingPhoto = false;

  /* ---------------- 本机删除 ----------------
   * 「删除」只在这台电脑上把这条消息藏起来，对方聊天框里照旧。
   * 所以它是纯本地状态：不发网络消息，也没有系统提示。
   * 存 localStorage 是为了关掉面板再打开仍然看不到；换房间时清空。 */
  const HIDDEN_KEY = 'qc.peer.hidden';
  const hiddenIds = new Set();
  try {
    const v = JSON.parse(localStorage.getItem(HIDDEN_KEY) || '[]');
    if (Array.isArray(v)) {
      v.filter((x) => typeof x === 'string').slice(-300).forEach((x) => hiddenIds.add(x));
    }
  } catch (e) {}
  function saveHidden() {
    try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(Array.from(hiddenIds).slice(-300))); } catch (e) {}
  }
  /* 右键菜单要拿消息原文、图片 id、发送时间：渲染时按 id 留一份索引，
     不去 DOM 上重复塞 data-text。 */
  const msgIndex = new Map();
  let lastRoomKey = '';
  let lightboxId = '';
  /* 上一帧报给联机层的「我正在看聊天」状态 */
  let readingSent = false;
  let chatToastTimer = 0;
  let lastStatus = null;

  /* ---------------- 私聊 / 语音 ---------------- */
  let friendRows = [];        // 好友列表（含在线状态），侧栏和私聊页头都用它
  let friendReqCount = 0;     // 待处理申请数：好友页签红圈的另一半
  let dmFp = '';              // 当前私聊对象；空 = 不在私聊
  let dmInfo = null;          // { nick, online }
  let dmMsgs = [];
  const dmIndex = new Map();  // id -> 消息，右键菜单用
  let dmKey = '';
  let dmStatus = { unread: 0, byFp: {} };
  let dmSending = false;
  let sideKey = '';           // 侧栏好友列表的渲染签名：没变就别重写 DOM
  /* 语音：播放缓存 + 当前播放器 + 正在录音的会话 */
  const voiceCache = new Map();
  let audio = null;
  let audioId = '';
  let rec = null;
  let press = null;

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

  /* 聊天页里的轻提示。设置页那个 #saveMsg 在聊天页是隐藏的，
     撤回失败 / 照片已保存这类反馈以前写完就看不见了。 */
  function chatToast(text, cls) {
    const el = $('chatToast');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'mini-toast' + (cls ? ' ' + cls : '');
    el.hidden = !text;
    clearTimeout(chatToastTimer);
    if (text) chatToastTimer = setTimeout(() => { el.hidden = true; }, 2200);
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

  /* ---------------- 侧栏好友 / 私聊 ----------------
   * 好友通道在加好友时就已经连上了，私聊不需要和对方待在同一个房间。
   * 侧栏只负责「点谁」和「有没有未读」，记录与投递都在主进程。
   */

  function renderSideFriends() {
    const el = $('sideFriends');
    if (!el) return;
    const rows = friendRows.filter((f) => f.state !== 'incoming');
    $('friendCount').textContent = String(rows.length);
    /* 每 900ms 重写一次 innerHTML 会把鼠标悬停和键盘焦点一起清掉，
       所以先算一个签名：人数、在线、未读、预览都没变就原样不动。 */
    const sig = dmFp + '|' + rows.map((f) => {
      const st = dmStatus.byFp[f.fp] || {};
      return [f.fp, f.nick, f.state, f.online ? 1 : 0,
        st.unread || 0, st.lastText || '', st.lastSelf ? 1 : 0].join('~');
    }).join('|');
    if (sig === sideKey) return;
    sideKey = sig;
    if (!rows.length) {
      el.innerHTML = '<div class="fmini-empty">加好友之后，点名字就能直接私聊，不用先进同一个房间。</div>';
      return;
    }
    el.innerHTML = rows.map((f) => {
      const st = dmStatus.byFp[f.fp] || {};
      const unread = Math.max(0, Number(st.unread) || 0);
      let sub;
      if (f.state === 'outgoing') sub = '等待对方同意';
      else if (!f.online) sub = st.lastText ? '离线 · 上线后补发' : '离线';
      else sub = st.lastText ? ((st.lastSelf ? '我：' : '') + st.lastText) : '在线 · 可以私聊';
      return '<div class="fmini' + (dmFp === f.fp ? ' on' : '') + '" data-dm-fp="' + esc(f.fp) + '"' +
        ' data-online="' + (f.online ? '1' : '0') + '" tabindex="0"' +
        ' title="' + esc((f.nick || '好友') + (f.online ? '：在线' : '：离线')) + '">' +
        '<span class="dot ' + (f.online ? 'on' : '') + '"></span>' +
        '<span class="fbody"><b>' + esc(f.nick || '好友') + '</b><small>' + esc(sub) + '</small></span>' +
        (unread ? '<span class="fmini-badge">' + (unread > 99 ? '99+' : unread) + '</span>' : '') +
        '</div>';
    }).join('');
  }

  /* 好友页签的红圈 = 待处理申请 + 私聊未读。两处数字必须同源，不然
     点进去发现红圈和列表对不上。 */
  function paintFriendBadge() {
    const b = $('friendBadge');
    if (!b) return;
    const n = Math.max(0, friendReqCount) + Math.max(0, Number(dmStatus.unread) || 0);
    b.textContent = n ? (n > 99 ? '99+' : String(n)) : '';
  }

  function dmTarget() {
    return friendRows.find((f) => f.fp === dmFp) || null;
  }

  function updateDmHead() {
    if (!dmFp) return;
    const f = dmTarget() || {};
    const nick = (dmInfo && dmInfo.nick) || f.nick || '好友';
    $('dmName').textContent = nick;
    const online = dmInfo ? !!dmInfo.online : !!f.online;
    const pending = Math.max(0, Number((dmStatus.byFp[dmFp] || {}).queued) || 0);
    $('dmSub').textContent = (online ? '在线' : '离线 · 上线后自动补发') +
      (pending ? ' · ' + pending + ' 条待送达' : '');
    const inRoom = !!(lastStatus && (lastStatus.peers || []).some((p) => p.fp === dmFp));
    $('dmJoin').hidden = inRoom || !online;
  }

  function openDm(fp) {
    const f = friendRows.find((x) => x.fp === fp);
    if (!f) return;
    /* 还没通过好友验证就点进来：没有可用的加密通道，别让人对着空窗打字 */
    if (f.state !== 'accepted') {
      chatToast(f.state === 'incoming' ? '先同意好友申请，才能私聊' : '等对方同意好友申请后再私聊', 'bad');
      return;
    }
    dmFp = fp;
    dmInfo = { nick: f.nick, online: !!f.online };
    dmMsgs = [];
    dmKey = '';
    dmIndex.clear();
    /* 私聊不算页签：它挂在「聊天」页下面，切到别的页签就回房间聊天 */
    for (const b of document.querySelectorAll('.tabs button')) {
      b.classList.toggle('on', b.dataset.tab === 'chat');
    }
    for (const id of ['chat', 'friends', 'play', 'set']) {
      const el = $('tab-' + id);
      if (el) el.hidden = true;
    }
    $('tab-dm').hidden = false;
    $('dmText').value = '';
    autoGrowEl($('dmText'));
    renderSideFriends();
    updateDmHead();
    refreshDm();
    cmd('dm-read', { fp: fp, on: true });
    syncDmReading();
    setTimeout(() => { try { $('dmText').focus(); } catch (e) {} }, 80);
  }

  function closeDm() {
    if (!dmFp) return;
    dmFp = '';
    dmInfo = null;
    dmMsgs = [];
    dmKey = '';
    dmIndex.clear();
    $('tab-dm').hidden = true;
    syncDmReading();
    renderSideFriends();
    showTab('chat');
  }

  async function refreshDm() {
    if (!dmFp) return;
    const fp = dmFp;
    const r = await cmd('dm-history', { fp: fp });
    if (!r || !r.ok || dmFp !== fp) return;
    dmInfo = { nick: r.nick, online: !!r.online };
    dmMsgs = Array.isArray(r.msgs) ? r.msgs : [];
    renderDm();
    updateDmHead();
  }

  async function refreshDmStatus() {
    const r = await cmd('dm-status');
    if (!r || !r.ok) return;
    dmStatus = { unread: r.unread || 0, byFp: r.byFp || {} };
    renderSideFriends();
    paintFriendBadge();
    if (dmFp) updateDmHead();
  }

  /* 面板看着哪个会话，就告诉主进程「这条算已读」。每轮都报，
     兼当心跳：面板被强杀后 4 秒，主进程自动恢复计数。 */
  function syncDmReading() {
    if (!api.peerCommand) return;
    const on = !!(dmFp && !$('tab-dm').hidden && document.hasFocus());
    api.peerCommand('dm-read', on ? { fp: dmFp, on: true } : { on: false }).catch(() => {});
  }

  function fakePeaks(id, n) {
    /* 老版本 / 老记录没有波形：按 id 生成一串稳定的高度，
       不随重绘跳来跳去，也不至于所有语音长得一模一样。 */
    let h = 0;
    for (const ch of String(id || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const out = [];
    for (let i = 0; i < n; i++) {
      h = (h * 1103515245 + 12345) >>> 0;
      out.push(0.22 + (h % 62) / 100);
    }
    return out;
  }

  function fmtDur(s) {
    const n = Math.max(0, Math.round(Number(s) || 0));
    return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0');
  }

  /* 波形串的字母表和 peer-proto 里一致：
     一个竖条一个字符，32 根条只占 32 字节。面板不加载 peer-proto
     （那是联机层的事），所以这里保留一份最小的解码。 */
  const PK_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  function unpackPk(s, max) {
    const str = String(s || '');
    const out = [];
    const cap = max == null ? 48 : max;
    for (let i = 0; i < str.length && out.length < cap; i++) {
      const idx = PK_ALPHABET.indexOf(str[i]);
      if (idx < 0) continue;
      out.push(idx / 63);
    }
    return out;
  }

  function voiceBubbleHtml(m) {
    const v = (m && m.voice) || {};
    const dur = Math.max(1, Math.min(120, Math.round(Number(v.dur) || 1)));
    /* 条数按时长走（12~20 根），气泡宽度交给内容决定。
       以前是写死 width，波形比气泡宽，时长就被挤出去裁掉了。 */
    const n = 12 + Math.min(8, Math.floor(dur / 4));
    let peaks = v.pk ? unpackPk(v.pk, n)
      : (Array.isArray(v.peaks) && v.peaks.length ? v.peaks.slice(0, n) : fakePeaks(v.id, n));
    while (peaks.length && peaks.length < n) peaks.push(peaks[peaks.length - 1]);
    const bars = peaks.map((p) => {
      const h = Math.round(4 + Math.max(0, Math.min(1, Number(p) || 0)) * 16);
      return '<i class="v-bar" style="height:' + h + 'px"></i>';
    }).join('');
    return '<div class="bubble voice" data-voice="' + esc(v.id) + '" role="button" tabindex="0"' +
      ' title="点击播放语音">' +
      '<button class="v-play" type="button" tabindex="-1">▶</button>' +
      '<span class="v-bars">' + bars + '</span>' +
      '<span class="v-dur">' + fmtDur(dur) + '</span></div>';
  }

  function renderDm(force) {
    if (!dmFp) return;
    const log = $('dmLog');
    const key = dmMsgs.length + '|' + (dmInfo && dmInfo.online ? '1' : '0') + '|' +
      dmMsgs.map((m) => (m.id || '') + (m.st || '') + (m.unread ? 'u' : '')).join(',');
    if (!force && key === dmKey) return;
    dmKey = key;
    const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    const oldTop = log.scrollTop;
    const online = !!(dmInfo && dmInfo.online);
    dmIndex.clear();
    let html = '';
    for (const m of dmMsgs) {
      if (!m || (!m.text && !m.voice)) continue;
      dmIndex.set(String(m.id), m);
      const who = esc(m.self ? '我' : ((dmInfo && dmInfo.nick) || '好友')) + ' · ' + hhmm(m.at);
      const attrs = ' data-dmid="' + esc(m.id) + '"' + (m.self ? ' data-self="1"' : '');
      html += '<div class="msg' + (m.self ? ' self' : '') + '"' + attrs + '>' +
        '<div class="who">' + who + '</div>' +
        (m.voice ? voiceBubbleHtml(m) : '<div class="bubble">' + esc(m.text) + '</div>') +
        (m.self && m.st !== 'sent'
          ? '<div class="delivery">' + (m.st === 'failed'
            ? '发送失败'
            : (online ? '发送中…' : '未送达 · 等 TA 上线后补发')) + '</div>'
          : '') +
        '</div>';
    }
    if (!html) {
      html = '<div class="msg sys"><div class="bubble">' +
        (dmInfo && dmInfo.online
          ? '和 ' + esc(dmInfo.nick || '好友') + ' 说点什么吧'
          : '好友现在不在线，消息会先存着，等 TA 上线补发') +
        '</div></div>';
    }
    log.innerHTML = html;
    if (nearBottom || dmMsgs.length <= 1) log.scrollTop = log.scrollHeight;
    else log.scrollTop = oldTop;
  }

  async function sendDm() {
    const el = $('dmText');
    const text = el.value.trim();
    if (!text || dmSending || !dmFp) return;
    if (chatCharCount(text) > CHAT_MAX_CHARS) {
      chatToast('这条消息有 ' + chatCharCount(text) + ' 字，最多 ' + CHAT_MAX_CHARS + ' 字', 'bad');
      return;
    }
    dmSending = true;
    const fp = dmFp;
    const r = await cmd('dm-send', { fp: fp, text: text });
    dmSending = false;
    if (r && r.ok) {
      if (el.value.trim() === text) { el.value = ''; autoGrowEl(el); }
      refreshDm();
      setTimeout(refreshDm, 400);
    } else {
      chatToast(r && r.reason === 'not-friend' ? 'TA 已经不在好友列表里了' : '没发出去，稍后再试', 'bad');
    }
  }

  /* ---------------- 语音 ----------------
   * 录音在面板里做（MediaRecorder），发出去只传 base64：
   * 房间走 peer-net 分片，私聊走好友通道分片，落盘都在主进程。
   */
  const REC_MAX_MS = 45000;
  const REC_MIN_MS = 700;

  /* ---------------- 麦克风授权 ----------------
   * 桌宠是绿色版 exe，Windows 不会给它弹系统级授权框（那是应用商店包才有的）：
   * 要么被系统隐私开关直接拒掉，要么由应用自己问一次。
   * 所以第一次点麦克风先弹一张确认卡，点「允许」才真正调 getUserMedia；
   * 被系统挡住就给出原因，并一键跳到「隐私和安全性 → 麦克风」。
   */
  const MIC_KEY = 'qc.peer.mic';
  let micState = 'unknown';
  try { if (localStorage.getItem(MIC_KEY) === '1') micState = 'granted'; } catch (e) {}
  let micBusy = false;
  let micIssue = '';

  const MIC_TEXT = {
    ask: '只在你按住麦克风说话时录音，松手就停；不会在后台监听，也不会保存没发出去的声音。',
    'no-device': '没有找到可用的麦克风。插上耳机或麦克风之后点「重试」。',
    busy: '麦克风正被别的程序占用（会议、录音软件）。关掉它，再点「重试」。',
    blocked: 'Windows 把麦克风权限关掉了。打开「隐私和安全性 → 麦克风」，把「桌面应用」打开，回来点「重试」。'
  };

  function micReason(e) {
    const name = String((e && e.name) || '');
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'no-device';
    if (name === 'NotReadableError' || name === 'TrackStartError') return 'busy';
    return 'blocked';
  }

  function showMicSheet(issue) {
    const blocked = !!issue;
    $('micTitle').textContent = blocked ? '暂时用不了麦克风' : '允许桌宠使用麦克风？';
    $('micText').textContent = MIC_TEXT[issue] || MIC_TEXT.ask;
    $('micAllow').hidden = blocked;
    $('micSettings').hidden = !blocked;
    $('micRetry').hidden = !blocked;
    $('micMask').hidden = false;
  }
  function hideMicSheet() { $('micMask').hidden = true; }

  async function askMic() {
    if (micBusy) return { ok: false, reason: micIssue || 'blocked' };
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      micIssue = 'no-device';
      micState = 'blocked';
      return { ok: false, reason: 'no-device' };
    }
    micBusy = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }
      });
      /* 只为拿授权，立刻关掉：别让系统的麦克风指示灯一直亮 */
      try { for (const t of stream.getTracks()) t.stop(); } catch (e) {}
      micState = 'granted';
      micIssue = '';
      try { localStorage.setItem(MIC_KEY, '1'); } catch (e) {}
      return { ok: true };
    } catch (e) {
      micIssue = micReason(e);
      micState = 'blocked';
      return { ok: false, reason: micIssue };
    } finally {
      micBusy = false;
    }
  }

  async function allowMic(btn) {
    if (btn) btn.disabled = true;
    const r = await askMic();
    if (btn) btn.disabled = false;
    if (r.ok) {
      hideMicSheet();
      chatToast('麦克风已允许，按住麦克风说话', 'ok');
    } else {
      showMicSheet(r.reason);
    }
  }

  $('micAllow').addEventListener('click', () => allowMic($('micAllow')));
  $('micRetry').addEventListener('click', () => allowMic($('micRetry')));
  $('micDeny').addEventListener('click', () => {
    hideMicSheet();
    chatToast('没有麦克风也可以正常发文字和照片');
  });
  $('micSettings').addEventListener('click', async () => {
    const r = api.openMicSettings ? await api.openMicSettings().catch(() => null) : null;
    chatToast(r && r.ok
      ? '已打开设置：把「桌面应用」的麦克风打开，回来点「重试」'
      : '没能打开设置，请手动到「设置 → 隐私和安全性 → 麦克风」打开',
      r && r.ok ? 'ok' : 'bad');
  });
  $('micMask').addEventListener('click', (e) => {
    if (e.target === $('micMask')) $('micDeny').click();
  });

  function pickAudioMime() {
    if (!window.MediaRecorder) return '';
    const list = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm', 'audio/mp4'];
    for (const m of list) {
      try { if (MediaRecorder.isTypeSupported(m)) return m; } catch (e) {}
    }
    return '';
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result || ''));
      fr.onerror = () => resolve('');
      fr.readAsDataURL(blob);
    });
  }

  function recBarsHtml() {
    const N = 36;
    return Array.from({ length: N }, (_, i) => {
      const p = rec && rec.peaks.length
        ? rec.peaks[Math.max(0, rec.peaks.length - N + i)] || 0
        : 0.08;
      const h = Math.round(3 + Math.max(0, Math.min(1, p)) * 27);
      return '<i class="rec-bar" style="height:' + h + 'px"></i>';
    }).join('');
  }

  function paintRec() {
    if (!rec) return;
    const ms = performance.now() - rec.startedAt;
    $('recTime').textContent = fmtDur(ms / 1000);
    $('recBars').innerHTML = recBarsHtml();
    /* 上限到了就自动收尾：不硬截断音频，直接按「松手」处理 */
    if (ms >= REC_MAX_MS) stopRec(!rec.cancelled);
  }

  function samplePeaks() {
    if (!rec || !rec.an) return;
    try {
      rec.an.getByteTimeDomainData(rec.buf);
      let sum = 0;
      for (let i = 0; i < rec.buf.length; i++) {
        const v = (rec.buf[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / rec.buf.length);
      rec.peaks.push(Math.max(0, Math.min(1, rms * 3.2)));
      if (rec.peaks.length > 600) rec.peaks.shift();
    } catch (e) {}
  }

  function downsample(list, n) {
    if (!Array.isArray(list) || !list.length) return [];
    if (list.length <= n) return list.map((x) => Math.round(x * 100) / 100);
    const out = [];
    const step = list.length / n;
    for (let i = 0; i < n; i++) {
      const a = Math.floor(i * step);
      const b = Math.max(a + 1, Math.floor((i + 1) * step));
      let peak = 0;
      for (let j = a; j < b && j < list.length; j++) peak = Math.max(peak, list[j]);
      out.push(Math.round(peak * 100) / 100);
    }
    return out;
  }

  function cleanupRec(r) {
    try { for (const t of r.stream.getTracks()) t.stop(); } catch (e) {}
    try { if (r.ac && r.ac.state !== 'closed') r.ac.close(); } catch (e) {}
  }

  function hideRec() {
    $('recMask').hidden = true;
    $('recBars').innerHTML = '';
    $('recHint').textContent = '松开发送 · 上移取消 · Esc 取消';
    $('recHint').classList.remove('cancel');
    $('recCard').classList.remove('cancel');
  }

  function stopRec(send) {
    if (!rec) return;
    const r = rec;
    rec = null;
    r.cancelled = !send;
    clearInterval(r.tick);
    clearInterval(r.timer);
    try { r.mr.stop(); } catch (e) { cleanupRec(r); hideRec(); }
  }

  async function finishRec(r) {
    if (!r) return;
    cleanupRec(r);
    hideRec();
    const ms = performance.now() - r.startedAt;
    if (r.cancelled) return;
    if (ms < REC_MIN_MS) { chatToast('说话时间太短，长按再说一次'); return; }
    const blob = new Blob(r.chunks, { type: r.mr.mimeType || 'audio/webm' });
    if (!blob.size) { chatToast('没有录到声音，检查一下麦克风'); return; }
    const data = await blobToDataUrl(blob);
    if (!data) { chatToast('这段录音读不出来，再试一次', 'bad'); return; }
    if (data.length > 1.35 * 1024 * 1024) { chatToast('这段语音太长，说短一点再发', 'bad'); return; }
    const dur = Math.max(1, Math.round(ms / 1000));
    const peaks = downsample(r.peaks, 48);
    const target = r.target;
    if (target === 'dm' && !dmFp) return;
    const out = target === 'dm'
      ? await cmd('dm-voice', { fp: dmFp, data: data, dur: dur, peaks: peaks })
      : await cmd('voice', { data: data, dur: dur, peaks: peaks });
    if (!out || !out.ok) {
      chatToast(out && (out.reason === 'too-big' || out.reason === 'size')
        ? '这段语音太长，说短一点再发'
        : '语音没发出去，检查一下连接', 'bad');
      return;
    }
    chatToast(target === 'dm' ? '语音已发出' : '语音已发出', 'ok');
    if (target === 'dm') setTimeout(refreshDm, 200);
    else setTimeout(poll, 300);
  }

  async function startRec(target, ev) {
    if (rec) return;
    if (micState !== 'granted') { showMicSheet(micIssue); return; }
    if (!navigator.mediaDevices || !window.MediaRecorder) {
      press = null;
      micState = 'blocked';
      micIssue = 'no-device';
      showMicSheet('no-device');
      return;
    }
    /* 正在放别人的语音就先停掉：不然麦克风会把外放的声音一起录进去 */
    stopVoice();
    const mine = press;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }
      });
    } catch (e) {
      if (press === mine) press = null;
      micState = 'blocked';
      micIssue = micReason(e);
      showMicSheet(micIssue);
      return;
    }
    /* 权限弹窗还没关人就松手了：别偷偷开始录 */
    if (!mine || mine.released || press !== mine) {
      try { for (const t of stream.getTracks()) t.stop(); } catch (e) {}
      return;
    }
    const mime = pickAudioMime();
    if (!mime) {
      try { for (const t of stream.getTracks()) t.stop(); } catch (e) {}
      press = null;
      chatToast('这台电脑的录音格式不支持（需要 Opus）', 'bad');
      return;
    }
    let mr;
    try {
      mr = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 24000 });
    } catch (e) {
      try { for (const t of stream.getTracks()) t.stop(); } catch (e2) {}
      press = null;
      chatToast('录音没能启动，检查麦克风是否被别的软件占用', 'bad');
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    let ac = null;
    let an = null;
    let buf = null;
    try {
      ac = new AC();
      const src = ac.createMediaStreamSource(stream);
      an = ac.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      buf = new Uint8Array(an.fftSize);
    } catch (e) {}

    const session = {
      target: target, mr: mr, stream: stream, ac: ac, an: an, buf: buf,
      chunks: [], peaks: [], startedAt: performance.now(),
      cancelled: false, tick: 0, timer: 0
    };
    rec = session;
    mr.ondataavailable = (e) => { if (e.data && e.data.size) session.chunks.push(e.data); };
    mr.onstop = () => { finishRec(session); };
    try { mr.start(250); } catch (e) {
      cleanupRec(session);
      rec = null;
      chatToast('录音没能启动，稍后再试', 'bad');
      return;
    }
    if (mine.cancelled) session.cancelled = true;
    $('recHint').textContent = '松开发送 · 上移取消 · Esc 取消';
    $('recHint').classList.remove('cancel');
    $('recMask').hidden = false;
    $('recTime').textContent = '0:00';
    $('recBars').innerHTML = recBarsHtml();
    rec.tick = setInterval(samplePeaks, 100);
    rec.timer = setInterval(paintRec, 100);
  }

  function markCancelHint(on) {
    $('recHint').textContent = on ? '松开取消 · 移回下方继续' : '松开发送 · 上移取消 · Esc 取消';
    $('recHint').classList.toggle('cancel', !!on);
    $('recCard').classList.toggle('cancel', !!on);
  }

  /* 按住说话：pointerdown 开始，松手发送，上移 60px 取消。
     用 window 上的监听而不是按钮自己：手滑出按钮也要能正常收尾。 */
  function bindVoiceButton(el, target) {
    if (!el) return;
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || rec || press) return;
      e.preventDefault();
      /* 还没授权：这一下只负责把确认卡弹出来，别偷偷开录 */
      if (micState !== 'granted') { showMicSheet(micIssue); return; }
      press = { target: target, x: e.clientX, y: e.clientY, cancelled: false, released: false };
      el.classList.add('on');
      startRec(target, e);
    });
  }

  window.addEventListener('pointermove', (e) => {
    if (!press) return;
    const dy = e.clientY - press.y;
    const cancel = dy < -60;
    if (cancel !== press.cancelled) {
      press.cancelled = cancel;
      if (rec) rec.cancelled = cancel;
      markCancelHint(cancel);
    }
  });

  function endPress() {
    if (!press) return;
    const p = press;
    press = null;
    p.released = true;
    if (rec) {
      rec.cancelled = p.cancelled;
      stopRec(!p.cancelled);
    } else {
      p.cancelled = true;
    }
    for (const b of [$('btnVoice'), $('dmVoice')]) if (b) b.classList.remove('on');
  }
  window.addEventListener('pointerup', endPress);
  window.addEventListener('pointercancel', endPress);
  /* 按着麦克风切到别的窗口，pointerup 可能永远收不到：
     失焦就收尾，别让录音一路跑到 45 秒上限。 */
  window.addEventListener('blur', () => {
    if (!rec && !press) return;
    if (press) press.released = true;
    press = null;
    if (rec) stopRec(false);
    hideRec();
    for (const b of [$('btnVoice'), $('dmVoice')]) if (b) b.classList.remove('on');
  });

  /* ---------------- 语音播放 ---------------- */

  function markPlaying(id, on) {
    if (!id) return;
    let list = [];
    try { list = document.querySelectorAll('.bubble.voice[data-voice="' + CSS.escape(id) + '"]'); } catch (e) {}
    for (const el of list) {
      el.classList.toggle('playing', !!on);
      const b = el.querySelector('.v-play');
      if (b) b.textContent = on ? '❚❚' : '▶';
    }
  }

  function stopVoice() {
    if (audio) {
      try { audio.pause(); } catch (e) {}
      audio.onended = null;
      audio.onerror = null;
      try { audio.src = ''; } catch (e) {}
    }
    audio = null;
    if (audioId) markPlaying(audioId, false);
    audioId = '';
  }

  async function playVoice(id) {
    id = String(id || '');
    if (!id) return;
    /* 同一条再点 = 暂停 / 继续，不重新拉一遍 */
    if (audio && audioId === id) {
      if (audio.paused) {
        audio.play().then(() => markPlaying(id, true)).catch(() => stopVoice());
      } else {
        audio.pause();
        markPlaying(id, false);
      }
      return;
    }
    stopVoice();
    let data = voiceCache.get(id);
    if (!data) {
      const r = await api.peerVoiceSrc(id).catch(() => null);
      if (!r || !r.ok) { chatToast('这条语音读不出来了', 'bad'); return; }
      data = r.data;
      voiceCache.set(id, data);
      capCache(voiceCache, 24);
    }
    audio = new Audio(data);
    audioId = id;
    audio.onended = () => stopVoice();
    audio.onerror = () => { chatToast('这段语音放不出来', 'bad'); stopVoice(); };
    audio.play().then(() => markPlaying(id, true)).catch(() => {
      chatToast('系统没有允许播放，检查一下音量设备', 'bad');
      stopVoice();
    });
  }

  /* ---------------- 页签 ---------------- */

  function showTab(name) {
    /* 私聊是「聊天」页下面的子视图：点任何页签都先退出去 */
    if (dmFp) {
      dmFp = '';
      dmInfo = null;
      dmMsgs = [];
      dmKey = '';
      dmIndex.clear();
      $('tab-dm').hidden = true;
      renderSideFriends();
      syncDmReading();
    }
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
    /* 切到聊天页 = 正在看，未读立刻清掉：先把红圈收起来，别等下一轮状态 */
    if (name === 'chat') {
      const b = $('chatBadge');
      if (b) { b.hidden = true; b.textContent = ''; }
    }
    syncReading(true);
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
    /* 侧栏好友列表要跟着在线状态和未读走：这两个数字每轮都可能变，
       所以放在 key 比较之前，不能因为「申请没变」就整段跳过 */
    friendRows = rows.filter((f) => f.state !== 'incoming');
    renderSideFriends();
    const key = JSON.stringify([rows,requests,r.note,peers.map(p=>[p.fp,p.nick])]);
    if (key === friendKey) return;
    friendKey = key;
    $('friendNotice').textContent = Date.now()<friendErrorUntil ? friendError : (r.note || '');
    const pending = rows.filter(f=>f.state==='incoming');
    friendReqCount = requests.length + pending.length;
    paintFriendBadge();
    const ids = [...requests.map(q=>q.id), ...pending.map(f=>'friend:'+f.fp)];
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

    /* 页签红圈：跟桌宠头顶那颗是同一份数字 */
    const unread = Math.max(0, Number(st && st.unread) || 0);
    const badge = $('chatBadge');
    if (badge) {
      badge.textContent = unread > 99 ? '99+' : String(unread);
      badge.hidden = !joined || unread <= 0;
    }

    const hasPeers = !!(st && st.peers && st.peers.length);
    document.body.dataset.hasPeers = hasPeers ? '1' : '0';

    /* 聊天 / 引导 二选一 */
    $('onboard').hidden = joined;
    $('log').hidden = !joined;
    $('composer').hidden = !joined;
    $('btnLeave').disabled = !joined;
    for (const b of document.querySelectorAll('#tab-play .card, #emojiPop button')) b.disabled = !hasPeers;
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
      $('btnVoice').disabled = true;
      return;
    }
    clearJoinWait();
    $('text').disabled = !hasPeers;
    $('btnSend').disabled = !hasPeers;
    $('btnPhoto').disabled = !hasPeers;
    $('btnVoice').disabled = !hasPeers;
    $('btnEmoji').disabled = !hasPeers;
    if (!hasPeers) closeEmoji();
    $('text').placeholder = hasPeers
      ? '说点什么…'
      : '等朋友进来再说话';
    for (const b of document.querySelectorAll('#tab-play .card')) {
      b.disabled = !hasPeers;
    }
  }

  function renderMyNote() {
    const el = $('myNoteText');
    if (!el) return;
    const text = (cfg && cfg.peerNote) || '';
    el.textContent = text || '还没立牌子';
    el.classList.toggle('empty', !text);
    $('myNote').title = text
      ? '我的留言：' + text + '（点击修改）'
      : '立一块木牌，让朋友知道你去干嘛了';
  }

  function paintSelection() {
    for (const row of document.querySelectorAll('#members .mrow')) {
      row.classList.toggle('sel', !!selectedFp && row.dataset.peerFp === selectedFp);
    }
  }

  const actText = (p) => (window.__QC && window.__QC.peerExtra)
    ? window.__QC.peerExtra.activityText(p && p.act, p && p.actn)
    : '';

  function renderMembers(st) {
    const list = $('members');
    const joined = !!(st && st.joined);
    renderMyNote();
    if (!joined) {
      selectedFp = '';
      lastMembersKey = '';
      list.innerHTML = '<div class="tip" style="padding:8px">还没有进房间</div>';
      return;
    }
    const nick = (cfg && cfg.peerNick) || '我';
    const peers = (st && st.peers) || [];
    /* 活动/留言变化也要重画：成员行第二行就是「他现在在干嘛」 */
    const key = JSON.stringify([nick, peers.map((p) => [p.fp, p.nick, p.lost, p.state, p.act, p.actn])]);
    if (key === lastMembersKey) { paintSelection(); return; }
    lastMembersKey = key;

    if (selectedFp && !peers.some((p) => p.fp === selectedFp)) selectedFp = '';

    let html = '<div class="mrow" data-me="1" title="这是你">' +
      '<span class="dot on"></span>' +
      '<div class="mbody"><div class="mname me">' + esc(nick) + ' <span class="msub">（你）</span></div>' +
      '<div class="msub">在线</div></div></div>';

    for (const p of peers) {
      const lost = p.lost || p.conn === 'failed';
      const dot = lost ? 'lost' : (p.state === 'suspect' ? 'away' : 'on');
      /* 只到软件这一层：「正在哔哩哔哩」「正在文件管理器」 */
      const act = actText(p);
      const sub = lost ? '连接不稳' : (p.state === 'suspect' ? '暂时没响应' : (act || '在线'));
      html += '<div class="mrow' + (selectedFp === p.fp ? ' sel' : '') + '"' +
        ' data-peer-fp="' + esc(p.fp) + '" tabindex="0"' +
        ' title="' + esc((p.nick || '朋友') + (p.note ? '：' + p.note : '') + '（点一下：互动只对他）') + '">' +
        '<span class="dot ' + dot + '"></span>' +
        '<div class="mbody"><div class="mname">' + esc(p.nick || String(p.fp || '').slice(0, 4)) + '</div>' +
        '<div class="msub">' + esc(sub) + '</div></div>' +
        '<button class="md-bell" data-ding="' + esc(p.fp) + '" title="叮他一下：对方电脑会响铃" aria-label="叮一下">🔔</button>' +
        '</div>';
    }
    list.innerHTML = html;
  }

  /* 成员行点击：选中 = 后续互动只对他；再点一次取消。
     铃铛是独立按钮，点它只响铃，不改变选中。 */
  $('members').addEventListener('click', async (e) => {
    const bell = e.target.closest('[data-ding]');
    if (bell) {
      e.stopPropagation();
      const fp = bell.dataset.ding;
      const who = bell.closest('.mrow')?.querySelector('.mname')?.textContent || '对方';
      bell.disabled = true;
      const r = await cmd('ding', { to: fp });
      bell.disabled = false;
      if (!r || !r.ok) toast('叮不出去：确认对方还在房间里', 'bad');
      else toast('已叮 ' + who + ' 一下', 'ok');
      return;
    }
    const row = e.target.closest('[data-peer-fp]');
    if (!row) { selectedFp = ''; paintSelection(); return; }
    selectedFp = selectedFp === row.dataset.peerFp ? '' : row.dataset.peerFp;
    paintSelection();
    if (selectedFp) {
      const who = row.querySelector('.mname')?.textContent || '这位朋友';
      toast('互动只对 ' + who + '：再点一次取消', 'ok');
    }
  });

  /* ---------------- 私聊入口 ---------------- */

  /* 侧栏好友：点一下进私聊；键盘 Enter / 空格同样能进 */
  $('sideFriends').addEventListener('click', (e) => {
    const row = e.target.closest('[data-dm-fp]');
    if (row) openDm(row.dataset.dmFp);
  });
  $('sideFriends').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const row = e.target.closest('[data-dm-fp]');
    if (!row) return;
    e.preventDefault();
    openDm(row.dataset.dmFp);
  });

  /* 好友管理页里的行也能直接点进私聊（按钮除外） */
  $('friendList').addEventListener('click', (e) => {
    if (e.target.closest('[data-friend-action]')) return;
    const row = e.target.closest('[data-friend-fp]');
    if (row) openDm(row.dataset.friendFp);
  });

  $('dmBack').addEventListener('click', closeDm);
  $('dmSend').addEventListener('click', sendDm);
  $('dmText').addEventListener('input', () => autoGrowEl($('dmText')));
  $('dmText').addEventListener('keydown', (e) => {
    /* 和房间聊天一致：回车发、Shift+回车换行、输入法组合中的回车不拦 */
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      sendDm();
    }
  });
  $('dmJoin').addEventListener('click', async () => {
    if (!dmFp) return;
    const r = await cmd('friends-join', { fp: dmFp });
    chatToast(
      r && r.ok ? '已申请加入 TA 的房间，等对方同意' : ((r && r.reason) || '申请没发出去'),
      r && r.ok ? 'ok' : 'bad'
    );
  });

  bindVoiceButton($('btnVoice'), 'room');
  bindVoiceButton($('dmVoice'), 'dm');

  /* 两个聊天窗里的语音气泡都能点：事件委托，不在每条消息上挂 handler */
  for (const root of [$('log'), $('dmLog')]) {
    root.addEventListener('click', (e) => {
      const b = e.target.closest('.bubble.voice');
      if (!b) return;
      e.stopPropagation();
      playVoice(b.dataset.voice);
    });
    /* 语音气泡是 tab 停靠点：键盘 Enter / 空格也能播 */
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const b = e.target.closest('.bubble.voice');
      if (!b) return;
      e.preventDefault();
      playVoice(b.dataset.voice);
    });
  }

  $('chatLatest').addEventListener('click', () => { $('log').scrollTop = $('log').scrollHeight; });
  $('log').addEventListener('scroll', () => {
    const log = $('log');
    $('chatLatest').hidden = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  });

  /* 两个缓存都要有上限：聊到几百条、点开十几张大图之后，
     不设上限就是几十兆常驻内存。Map 的插入顺序当 LRU 用。 */
  function capCache(map, max) {
    while (map.size > max) map.delete(map.keys().next().value);
  }

  /* 缩略图按需取：一张一次 IPC，避免聊天记录里塞满 base64。
     取到就缓存，滚动/重绘不再重复请求。 */
  async function hydrateThumbs(root) {
    const list = Array.from(root.querySelectorAll('img[data-img]')).filter((im) => !im.dataset.done);
    for (const im of list) {
      const id = im.dataset.img;
      im.dataset.done = '1';
      let data = thumbCache.get(id);
      if (!data) {
        const r = await api.peerImageThumb(id).catch(() => null);
        data = r && r.ok ? r.data : '';
        if (data) { thumbCache.set(id, data); capCache(thumbCache, 120); }
      }
      if (data) im.src = data;
      else im.alt = '照片读取失败';
    }
  }

  async function openLightbox(id) {
    let data = fullCache.get(id);
    if (!data) {
      const r = await api.peerImageFull(id).catch(() => null);
      if (!r || !r.ok) { chatToast('这张照片读不出来了', 'bad'); return; }
      data = r.data;
      fullCache.set(id, data);
      capCache(fullCache, 6);
    }
    lightboxId = id;
    $('lightboxImg').src = data;
    $('lightboxMeta').textContent = '右键可以下载这张照片 · 点任意位置关闭';
    $('lightbox').hidden = false;
  }
  $('lightbox').addEventListener('click', () => {
    $('lightbox').hidden = true;
    lightboxId = '';
    $('lightboxImg').removeAttribute('src');
  });
  /* 点开大图之后直接右键存下来：不用先关掉再回到聊天里找 */
  $('lightbox').addEventListener('contextmenu', (e) => {
    if (!lightboxId) return;
    e.preventDefault();
    e.stopPropagation();
    openMsgMenu(e.clientX, e.clientY, [
      { act: 'download', label: '下载照片…' },
      { act: 'bright', label: '复制图片' },
      { act: 'close', label: '关闭', sep: true }
    ], { imgId: lightboxId });
  });

  async function downloadImage(id) {
    if (!id) return;
    const r = await api.peerImageSave(id).catch(() => null);
    if (!r || !r.ok) {
      if (r && (r.reason === 'cancel' || r.reason === 'bad-sender')) return;
      chatToast(r && r.reason === 'missing' ? '这张照片已经不在了' : '照片没能保存，稍后再试', 'bad');
      return;
    }
    const name = String(r.path || '').split(/[\\/]/).pop();
    chatToast('已保存：' + (name || '照片'), 'ok');
  }

  async function copyImage(id) {
    if (!id) return;
    const r = await api.peerImageFull(id).catch(() => null);
    if (!r || !r.ok) { chatToast('这张照片读不出来了', 'bad'); return; }
    try {
      const blob = await (await fetch(r.data)).blob();
      await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
      chatToast('图片已复制，可以粘贴到别处', 'ok');
    } catch (e) {
      chatToast('这张图片没法复制，试试下载', 'bad');
    }
  }

  async function recallMessage(id) {
    const r = await cmd('recall', { id });
    if (!r || !r.ok) {
      chatToast(r && r.reason === 'late' ? '超过 2 分钟了，撤不回来了' : '这条消息已经不在记录里了', 'bad');
      return;
    }
    setTimeout(poll, 200);
  }

  /* 本地删除：立即从界面消失，同时把来源（联机层的聊天记录）也标记掉，
     免得下一次重绘又冒出来。对方那边完全不知道。 */
  function hideMessage(id) {
    const mid = String(id || '');
    if (!mid) return;
    hiddenIds.add(mid);
    saveHidden();
    cmd('chat-hide', { id: mid });
    lastChatKey = '';
    if (lastStatus) renderChat(lastStatus);
    else poll();
    chatToast('已删除（只在你的聊天里隐藏）');
  }

  $('log').addEventListener('click', (e) => {
    const im = e.target.closest('img[data-img]');
    if (im) { openLightbox(im.dataset.img); return; }
  });

  /* ---------------- 消息右键菜单 ----------------
   * 微信那套：右键消息 →「撤回 / 删除」。撤回只对自己的、2 分钟内的；
   * 删除是纯本地的，对方那边照旧能看见。桌面端没有 hover 按钮更干净。 */
  let msgMenuCtx = null;

  function closeMsgMenu() {
    const menu = $('msgMenu');
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    menu.innerHTML = '';
    msgMenuCtx = null;
  }

  function openMsgMenu(x, y, items, ctx) {
    const menu = $('msgMenu');
    if (!menu || !items || !items.length) return;
    msgMenuCtx = ctx || null;
    menu.innerHTML = items.map((it) => (it.sep ? '<div class="sep"></div>' : '') +
      '<button type="button" data-act="' + esc(it.act) + '"' +
      (it.danger ? ' class="danger"' : '') + '>' + esc(it.label) + '</button>').join('');
    menu.hidden = false;
    const b = menu.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(x, window.innerWidth - b.width - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(y, window.innerHeight - b.height - 8)) + 'px';
    const first = menu.querySelector('button');
    if (first) { try { first.focus({ preventScroll: true }); } catch (e) {} }
  }

  function canRecall(m) {
    return !!(m && m.self && m.id && Date.now() - m.at < 120000);
  }

  function msgMenuItems(m) {
    const items = [];
    if (m.voice) {
      items.push({ act: 'play', label: '播放语音' });
    } else if (m.img) {
      items.push({ act: 'open', label: '查看大图' });
      items.push({ act: 'download', label: '下载照片…' });
    } else if (m.text) {
      items.push({ act: 'copy', label: '复制文字' });
    }
    if (canRecall(m)) items.push({ act: 'recall', label: '撤回', danger: true, sep: items.length > 0 });
    items.push({ act: 'delete', label: '删除', sep: items.length > 0 });
    return items;
  }

  $('log').addEventListener('contextmenu', (e) => {
    const node = e.target.closest('.msg');
    if (!node || node.classList.contains('sys') || node.classList.contains('recalled')) return;
    const mid = node.dataset.mid || '';
    const m = mid ? msgIndex.get(mid) : null;
    if (!m) return;
    e.preventDefault();
    openMsgMenu(e.clientX, e.clientY, msgMenuItems(m), { mid: mid });
  });

  /* 私聊的右键菜单：语音可播放、文字可复制，删除只在这台电脑上生效 */
  $('dmLog').addEventListener('contextmenu', (e) => {
    const node = e.target.closest('.msg');
    if (!node) return;
    const m = dmIndex.get(node.dataset.dmid || '');
    if (!m) return;
    e.preventDefault();
    const items = [];
    if (m.voice) items.push({ act: 'play', label: '播放语音' });
    if (m.text) items.push({ act: 'copy', label: '复制文字' });
    items.push({ act: 'delete', label: '删除', sep: items.length > 0 });
    openMsgMenu(e.clientX, e.clientY, items, { dm: true, mid: m.id });
  });

  $('msgMenu').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    const ctx = msgMenuCtx || {};
    const m = ctx.mid ? msgIndex.get(ctx.mid) : null;
    const imgId = ctx.imgId || (m && m.img && m.img.id) || '';
    closeMsgMenu();
    if (ctx.dm) {
      const d = ctx.mid ? dmIndex.get(ctx.mid) : null;
      if (act === 'play' && d && d.voice) { playVoice(d.voice.id); return; }
      if (act === 'copy' && d && d.text) {
        try {
          navigator.clipboard.writeText(d.text).then(
            () => chatToast('已复制', 'ok'),
            () => chatToast('复制失败，选中文字按 Ctrl+C', 'bad')
          );
        } catch (err) { chatToast('复制失败，选中文字按 Ctrl+C', 'bad'); }
        return;
      }
      if (act === 'delete' && ctx.mid) {
        cmd('dm-hide', { fp: dmFp, id: ctx.mid });
        dmMsgs = dmMsgs.filter((x) => x.id !== ctx.mid);
        renderDm(true);
        chatToast('已删除（只在你的聊天里隐藏）');
        return;
      }
      return;
    }
    if (act === 'copy' && m && m.text) {
      try {
        navigator.clipboard.writeText(m.text).then(
          () => chatToast('已复制', 'ok'),
          () => chatToast('复制失败，选中文字按 Ctrl+C', 'bad')
        );
      } catch (err) { chatToast('复制失败，选中文字按 Ctrl+C', 'bad'); }
      return;
    }
    if (act === 'recall' && ctx.mid) { recallMessage(ctx.mid); return; }
    if (act === 'delete' && ctx.mid) { hideMessage(ctx.mid); return; }
    if (act === 'play' && m && m.voice) { playVoice(m.voice.id); return; }
    if (act === 'open' && imgId) { openLightbox(imgId); return; }
    if (act === 'download' && imgId) { downloadImage(imgId); return; }
    if (act === 'bright' && imgId) { copyImage(imgId); return; }
    if (act === 'close') {
      $('lightbox').hidden = true;
      lightboxId = '';
      $('lightboxImg').removeAttribute('src');
    }
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('#msgMenu')) closeMsgMenu();
  });
  $('log').addEventListener('scroll', closeMsgMenu);
  window.addEventListener('blur', closeMsgMenu);
  window.addEventListener('resize', closeMsgMenu);
  /* Esc 只收菜单。拦在这里，别再往下走到「关闭整个面板」那一层。 */
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const menu = $('msgMenu');
    if (!menu || menu.hidden) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    closeMsgMenu();
  });

  function renderChat(st) {
    const joined = !!(st && st.joined);
    if (!joined) { lastChatKey = ''; $('chatLatest').hidden = true; return; }
    const log = $('log');
    const chat = (st && Array.isArray(st.chat)) ? st.chat : [];

    /* 换房间就把「本地删除」清掉：上一间房的消息 id 不再有意义 */
    const room = String((st && st.room) || '');
    if (room && lastRoomKey && room !== lastRoomKey && hiddenIds.size) {
      hiddenIds.clear();
      saveHidden();
    }
    if (room) lastRoomKey = room;

    /* 已删除的（本地隐藏 / 联机层标记）不参与渲染，也不参与「最后一条」判断 */
    const shown = chat.filter((m) => !(m && (m.hidden || (m.id && hiddenIds.has(String(m.id))))));
    const last = shown[shown.length - 1];
    const key = shown.length + '|' + shown.map((m) => (m.id || '') + (m.recalled ? 'R' : '')).join(',') +
      '|' + (last ? last.at + '|' + (last.text || '') + '|' + (last.img ? last.img.id : '') +
        '|' + (last.voice ? last.voice.id : '') : '');
    if (key === lastChatKey) return;
    lastChatKey = key;

    const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    const oldTop = log.scrollTop;
    msgIndex.clear();
    let html = '';
    for (const m of shown) {
      if (m.sys) {
        html += '<div class="msg sys"><div class="bubble">' + esc(m.text) + '</div></div>';
        continue;
      }
      const who = esc(m.self ? '我' : (m.nick || '')) + ' · ' + hhmm(m.at);
      if (m.recalled) {
        html += '<div class="msg sys recalled"><div class="bubble">' +
          (m.self ? '你撤回了一条消息' : esc(m.nick || '对方') + ' 撤回了一条消息') +
          '</div></div>';
        continue;
      }
      if (m.id) msgIndex.set(String(m.id), m);
      const attrs = ' data-mid="' + esc(m.id || '') + '"' +
        (m.self ? ' data-self="1"' : '');
      if (m.voice) {
        html += '<div class="msg' + (m.self ? ' self' : '') + '"' + attrs + '>' +
          '<div class="who">' + who + '</div>' + voiceBubbleHtml(m) + '</div>';
        continue;
      }
      if (m.img) {
        /* 用记录的宽高先把位置占住：缩略图是异步取的，
           不预留高度的话，图一加载整段聊天会往上/下跳一次。 */
        const ar = (m.img.w > 0 && m.img.h > 0)
          ? ' style="aspect-ratio:' + Math.round(m.img.w) + '/' + Math.round(m.img.h) + '"'
          : '';
        html += '<div class="msg' + (m.self ? ' self' : '') + '"' + attrs + '>' +
          '<div class="who">' + who + '</div>' +
          '<div class="bubble media"><img class="thumb" data-img="' + esc(m.img.id) + '" alt="照片"' + ar + '></div>' +
          '</div>';
        continue;
      }
      const cls = 'msg' + (m.self ? ' self' : '') + (m.emoji ? ' emoji' : '');
      html += '<div class="' + cls + '"' + attrs + '>' +
        '<div class="who">' + who + '</div>' +
        '<div class="bubble">' + esc(m.text) + '</div></div>';
    }
    if (!shown.length) {
      html = '<div class="msg sys"><div class="bubble">' +
        (document.body.dataset.hasPeers === '1' ? '说句话试试' : '等朋友进来就能聊天') +
        '</div></div>';
    }
    log.innerHTML = html;
    if (nearBottom || shown.length <= 1) log.scrollTop = log.scrollHeight;
    else log.scrollTop = oldTop;
    hydrateThumbs(log);
    if (last && last.sys && Date.now() - last.at < 4000) toast(last.text);
  }

  /* 告诉联机层「我现在是不是真的在看聊天」：
     聊天页可见 + 窗口有焦点才算。切到别的页签 / 切到别的软件都会继续记未读。
     每轮轮询都发一次，兼当心跳：面板被强杀后 4 秒，联机层自动恢复计数。 */
  function syncReading(force) {
    const on = !!(lastJoined && !$('tab-chat').hidden && document.hasFocus());
    if (!on && !force && readingSent === false) return;
    readingSent = on;
    if (!api.peerCommand) return;
    api.peerCommand('chat-reading', { on: on }).catch(() => {});
    syncDmReading();
  }
  window.addEventListener('focus', () => syncReading(true));
  window.addEventListener('blur', () => syncReading(true));
  document.addEventListener('visibilitychange', () => syncReading(true));
  window.addEventListener('beforeunload', () => {
    try { api.peerCommand('chat-reading', { on: false }); } catch (e) {}
    try { api.peerCommand('dm-read', { on: false }); } catch (e) {}
  });

  async function poll() {
    if (polling) return;
    polling = true;
    try {
      const r = await cmd('status');
      if (!r || !r.ok || !r.status) { $('pillText').textContent = '状态暂时无法读取，正在重试'; return; }
      lastStatus = r.status;
      renderStatus(r.status); renderMembers(r.status); renderChat(r.status);
      await renderFriends(r.status);
      await refreshDmStatus();
      if (dmFp) await refreshDm();
    } finally {
      polling = false;
      syncReading();
    }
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

  /* 表情清单由 peer-extra.js 提供（和「表情→动作」映射写在一起，
     加表情只改一个地方）。加载失败时退回最早的 12 个，别让面板空着。 */
  const EMOJI_FALLBACK = ['😀', '🎉', '❤️', '😭', '👀', '👍', '🐟', '🌙', '⭐', '🍰', '💤', '🔥'];
  const emojiGroups = (window.__QC && window.__QC.peerExtra && window.__QC.peerExtra.emojiGroups) || [];
  const emojiList = emojiGroups.length
    ? emojiGroups
    : [{ label: '常用', list: EMOJI_FALLBACK }];
  for (const g of emojiList) {
    if (!g || !Array.isArray(g.list) || !g.list.length) continue;
    if (g.label) {
      const h = document.createElement('div');
      h.className = 'emoji-group';
      h.textContent = g.label;
      $('emojiPop').appendChild(h);
    }
    for (const e of g.list) {
      const b = document.createElement('button');
      b.textContent = e;
      b.type = 'button';
      b.title = '发这个表情';
      b.setAttribute('aria-label', '发送 ' + e);
      b.addEventListener('click', () => { closeEmoji(); sendChat(e, true); });
      $('emojiPop').appendChild(b);
    }
  }

  /* 表情面板：点 😊 开关，点空白处或 Esc 收起 */
  function openEmoji() {
    closeMsgMenu();
    $('emojiPop').hidden = false;
    document.body.classList.add('emoji-open');
    $('btnEmoji').setAttribute('aria-expanded', 'true');
    $('btnEmoji').classList.add('on');
  }
  function closeEmoji() {
    $('emojiPop').hidden = true;
    document.body.classList.remove('emoji-open');
    $('btnEmoji').setAttribute('aria-expanded', 'false');
    $('btnEmoji').classList.remove('on');
  }
  $('btnEmoji').addEventListener('click', (e) => {
    e.stopPropagation();
    if ($('emojiPop').hidden) openEmoji(); else closeEmoji();
  });
  document.addEventListener('click', (e) => {
    if ($('emojiPop').hidden) return;
    if (e.target.closest('#emojiPop') || e.target.closest('#btnEmoji')) return;
    closeEmoji();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeEmoji(); });

  /* 输入框从单行 input 换成可自增高的 textarea：
     以前 maxlength=60 会在第 60 个字符直接截断（中文 + 标点很容易提前撞到），
     现在不设上限，发送时再按协议上限给一句明确提示。 */
  const CHAT_MAX_CHARS = 1200;
  function chatCharCount(s) {
    try {
      return Array.from(new Intl.Segmenter('zh', { granularity: 'grapheme' })
        .segment(String(s || '')), (x) => x.segment).length;
    } catch (e) {
      return Array.from(String(s || '')).length;
    }
  }
  function autoGrowEl(t) {
    if (!t) return;
    t.style.height = '34px';
    const h = Math.max(34, Math.min(96, t.scrollHeight));
    t.style.height = h + 'px';
    t.style.overflowY = t.scrollHeight > 96 ? 'auto' : 'hidden';
  }
  function autoGrow() {
    autoGrowEl($('text'));
  }

  async function sendChat(text, emoji) {
    const t = String(text == null ? $('text').value : text).trim();
    if (!t || sending) return;
    const n = chatCharCount(t);
    if (n > CHAT_MAX_CHARS) {
      chatToast('这条消息有 ' + n + ' 字，最多 ' + CHAT_MAX_CHARS + ' 字', 'bad');
      return;
    }
    sending = true;
    const r = await cmd('say', { text: t, emoji: !!emoji });
    sending = false;
    if (r && r.ok) {
      if (!emoji && $('text').value.trim() === t) {
        $('text').value = '';
        autoGrow();
      }
      /* 主进程 60ms 合并一帧，立刻拉可能还是旧的；错开一次再拉 */
      setTimeout(poll, 250);
    } else {
      $('text').placeholder = '没发出去，确认房间还在线';
    }
  }

  $('btnSend').addEventListener('click', () => sendChat());
  $('text').addEventListener('input', autoGrow);
  $('text').addEventListener('keydown', (e) => {
    /* Enter 发送、Shift+Enter 换行；输入法组合中的 Enter 不拦 */
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      sendChat();
    }
  });

  /* ---------------- 照片 ----------------
   * 先在本机压一遍再发：原图动辄 4MB，分片要几百条。
   * 1600px / JPEG 0.82 通常 200-400KB，聊天里看得清，点开也够大。
   */
  const PHOTO_EDGE = 1600;
  const PHOTO_MAX_B64 = 620 * 1024;

  function fileToBitmap(file) {
    return createImageBitmap(file).catch(() => new Promise((res, rej) => {
      const url = URL.createObjectURL(file);
      const im = new Image();
      im.onload = () => { URL.revokeObjectURL(url); res(im); };
      im.onerror = (e) => { URL.revokeObjectURL(url); rej(e); };
      im.src = url;
    }));
  }

  async function preparePhoto(file) {
    if (!file || !/^image\//.test(String(file.type || ''))) throw new Error('not-image');
    const bmp = await fileToBitmap(file);
    const sw = bmp.width || bmp.naturalWidth;
    const sh = bmp.height || bmp.naturalHeight;
    if (!sw || !sh) throw new Error('bad-image');

    let edge = PHOTO_EDGE;
    let quality = 0.82;
    let data = '';
    let w = sw, h = sh;
    for (let i = 0; i < 5; i++) {
      const scale = Math.min(1, edge / Math.max(sw, sh));
      w = Math.max(1, Math.round(sw * scale));
      h = Math.max(1, Math.round(sh * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, 0, 0, w, h);
      data = canvas.toDataURL('image/jpeg', quality);
      if (data.length <= PHOTO_MAX_B64) break;
      /* 先降画质再降尺寸：降尺寸对小字更伤 */
      if (quality > 0.62) quality -= 0.1;
      else edge = Math.round(edge * 0.78);
    }
    try { if (bmp.close) bmp.close(); } catch (e) {}
    return { data: data, w: w, h: h, name: String(file.name || 'photo').slice(0, 64) };
  }

  async function sendPhoto(file) {
    if (sendingPhoto || !file) return;
    sendingPhoto = true;
    chatToast('正在处理照片…');
    try {
      const p = await preparePhoto(file);
      const r = await cmd('image', p);
      if (!r || !r.ok) {
        chatToast(r && r.reason === 'too-big' ? '这张照片太大，换一张再试' : '照片没发出去，检查一下连接', 'bad');
        return;
      }
      chatToast('照片已发出', 'ok');
      setTimeout(poll, 500);
    } catch (e) {
      chatToast('这张图片读不出来，换一张试试', 'bad');
    } finally {
      sendingPhoto = false;
    }
  }

  $('btnPhoto').addEventListener('click', () => { try { $('filePick').click(); } catch (e) {} });
  $('filePick').addEventListener('change', () => {
    const f = $('filePick').files && $('filePick').files[0];
    $('filePick').value = '';
    if (f) sendPhoto(f);
  });
  /* 直接 Ctrl+V 粘贴截图：聊天窗里最顺手的发图方式。
     只在聊天页生效 —— 在设置页粘邀请码不该顺手发出一张图。 */
  document.addEventListener('paste', (e) => {
    if ($('composer').hidden || $('tab-chat').hidden) return;
    const items = (e.clipboardData && e.clipboardData.items) || [];
    for (const it of items) {
      if (it.type && it.type.indexOf('image/') === 0) {
        const f = it.getAsFile();
        if (f) { e.preventDefault(); sendPhoto(f); }
        return;
      }
    }
  });
  /* 拖一张图进聊天区也行 */
  $('log').addEventListener('dragover', (e) => { e.preventDefault(); });
  $('log').addEventListener('drop', (e) => {
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (!f) return;
    e.preventDefault();
    sendPhoto(f);
  });

  /* ---------------- 我的留言（木牌） ---------------- */

  const NOTE_PRESETS = ['去自习了', '去吃饭', '去睡觉了', '打游戏', '出门了', '忙一会儿'];

  function openNoteModal() {
    $('noteInput').value = (cfg && cfg.peerNote) || '';
    $('noteChips').innerHTML = NOTE_PRESETS.map((t) =>
      '<button type="button" data-note="' + esc(t) + '">' + esc(t) + '</button>').join('');
    $('noteModal').hidden = false;
    setTimeout(() => { try { $('noteInput').focus(); $('noteInput').select(); } catch (e) {} }, 30);
  }

  async function saveNote(text) {
    const r = await cmd('note', { text: String(text || '') });
    if (!r || !r.ok) { toast('留言没保存成功，稍后再试', 'bad'); return; }
    cfg = Object.assign({}, cfg, { peerNote: r.note || '' });
    renderMyNote();
    $('noteModal').hidden = true;
    toast(r.note ? '木牌立好了' : '牌子收起来了', 'ok');
    /* 成员行里没有自己的留言，但配置变了要重画一次左侧栏 */
    lastMembersKey = '';
    poll();
  }

  $('myNote').addEventListener('click', openNoteModal);
  $('myNote').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openNoteModal(); }
  });
  $('noteChips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-note]');
    if (!b) return;
    $('noteInput').value = b.dataset.note;
    try { $('noteInput').focus(); } catch (err) {}
  });
  $('noteSave').addEventListener('click', () => saveNote($('noteInput').value));
  $('noteClear').addEventListener('click', () => saveNote(''));
  $('noteInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); saveNote($('noteInput').value); }
  });
  $('noteModal').addEventListener('click', (e) => {
    if (e.target === $('noteModal')) $('noteModal').hidden = true;
  });
  /* 从托盘菜单的「自定义…」进来时直接弹这个框 */
  if (api.onPeerPanelFocus) api.onPeerPanelFocus(openNoteModal);

  /* ---------------- 互动 ----------------
   * 左侧选中某人就只对他；没选就是整个房间。
   * 这样多人房里点「击掌」不会把 7 个人一起拉过来。 */
  for (const b of document.querySelectorAll('#tab-play .card[data-act]')) {
    b.addEventListener('click', async () => {
      const id = b.dataset.act;
      const to = selectedFp || '';
      const r = id === 'pat'
        ? await cmd('pat', { to: to })
        : id === 'ding'
          ? await cmd('ding', { to: to })
          : await cmd('duo', { id: id, to: to });
      if (!r || !r.ok) toast('没发出去，确认房间里有人', 'bad');
      else if (id === 'ding') toast('叮出去了，对方会响一声', 'ok');
    });
  }

  for (const b of document.querySelectorAll('#tab-play .card[data-prank]')) {
    b.addEventListener('click', async () => {
      const r = await cmd('prank', {
        kind: b.dataset.prank,
        level: Number(b.dataset.level),
        to: selectedFp || ''
      });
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
    setSw($('swShowName'), cfg.peerShowName !== false);
    setSw($('swGreet'), cfg.peerGreet !== false);
    setSw($('swContact'), cfg.peerDuoContact !== false);
    setSw($('swPat'), cfg.peerAllowPat !== false);
    setSw($('swHideReceipts'), cfg.peerHideReceipts === true);
    setSw($('swNotice'), cfg.peerShareNotice !== false);
    setSw($('swNoCap'), cfg.peerNoCapture !== false);
    setSw($('swIdle'), cfg.peerIdleHide !== false);
    setSw($('swDing'), cfg.peerAllowDing !== false);
    setSw($('swActivity'), cfg.peerShareActivity !== false);

    renderMyNote();

    const ob = $('obNick');
    if (!ob.value) ob.value = cfg.peerNick || '';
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
    swHideReceipts: 'peerHideReceipts',
    swDing: 'peerAllowDing',
    swActivity: 'peerShareActivity'
  };
  /* 开关点一下直接落盘；开机自启的最终状态由系统决定，
     保存后要用回包里的真实值回填，不能让界面显示一个假的「已开启」。 */
  function syncSwitches(c) {
    if (!c) return;
    for (const id of Object.keys(SW_KEY)) {
      const key = SW_KEY[id];
      if (!(key in c)) continue;
      if (key === 'peerAutoStart') setSw($(id), c[key] === true);
      else setSw($(id), c[key] !== false);
    }
  }
  for (const id of Object.keys(SW_KEY)) {
    $(id).addEventListener('click', async () => {
      const next = !swOn($(id));
      setSw($(id), next);
      const patch = {};
      patch[SW_KEY[id]] = next;
      const r = await cmd('set', patch);
      if (r && r.ok) {
        cfg = Object.assign({}, cfg, r.cfg || patch);
        syncSwitches(r.cfg);
        /* 开机自启是唯一一个「系统可能拒绝」的开关：写登录项失败时
           主进程会把配置回填成实际值，这里必须如实告诉用户。 */
        if (SW_KEY[id] === 'peerAutoStart' && next && r.cfg && r.cfg.peerAutoStart !== true) {
          toast('系统没有接受开机自启设置，稍后再试或手动创建快捷方式', 'bad');
        } else {
          toast('已保存', 'ok');
        }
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
      peerShowName: swOn($('swShowName')),
      peerGreet: swOn($('swGreet')),
      peerDuoContact: swOn($('swContact')),
      peerAllowPat: swOn($('swPat')),
      peerShareNotice: swOn($('swNotice')),
      peerNoCapture: swOn($('swNoCap')),
      peerIdleHide: swOn($('swIdle')),
      peerHideReceipts: swOn($('swHideReceipts')),
      peerAllowDing: swOn($('swDing')),
      peerShareActivity: swOn($('swActivity'))
    };
    const r = await cmd('set', patch);
    if (r && r.ok) {
      cfg = Object.assign({}, cfg, r.cfg || patch);
      syncSwitches(r.cfg);
      renderMyNote();
      toast('已保存' + (patch.peerNick !== undefined ? '（昵称重进房间后同步）' : ''), 'ok');
      poll();
    } else {
      const err = r && r.errors && r.errors[0];
      toast('保存失败' + (err ? '：' + err.key + ' ' + err.reason : ''), 'bad');
    }
  });

  /* ---------------- 窗口 ---------------- */

  $('btnClose').addEventListener('click', () => {
    if (api.closePeerPanel) api.closePeerPanel();
    else window.close();
  });

  /* 右下角手柄：无边框窗口自己算尺寸，主进程负责夹到工作区并落盘 */
  (function resizeGrip() {
    const g = $('grip');
    if (!g || !api.peerPanelResize) return;
    let drag = null;
    g.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      drag = { x: e.clientX, y: e.clientY, w: window.innerWidth, h: window.innerHeight };
      try { g.setPointerCapture(e.pointerId); } catch (_) {}
    });
    g.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const w = Math.max(460, Math.round(drag.w + (e.clientX - drag.x)));
      const h = Math.max(420, Math.round(drag.h + (e.clientY - drag.y)));
      api.peerPanelResize(w, h);
    });
    const end = () => {
      if (!drag) return;
      drag = null;
      try { api.peerPanelResizeEnd(); } catch (_) {}
    };
    g.addEventListener('pointerup', end);
    g.addEventListener('pointercancel', end);
    g.addEventListener('lostpointercapture', end);
  })();

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      /* 授权卡优先：Esc 先收卡片，别把整个面板关了 */
      if (!$('micMask').hidden) { e.preventDefault(); hideMicSheet(); return; }
      /* 录音优先：Esc 取消录音，别顺手把面板关了 */
      if (rec || press) {
        press = null;
        if (rec) stopRec(false);
        hideRec();
        return;
      }
      if (!$('tab-dm').hidden) { e.preventDefault(); closeDm(); return; }
      if (!$('lightbox').hidden) { $('lightbox').hidden = true; return; }
      if (!$('noteModal').hidden) { $('noteModal').hidden = true; return; }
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
