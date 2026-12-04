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
  /* 房间卡与入房申请的渲染签名：轮询 900ms 一次，没变就别重写 DOM */
  let roomCardKey = '';
  let roomReqKey = '';
  let roomRequests = [];
  /* 正在引用的消息：{ id, nick, text, kind }，发送成功后清空 */
  let quoteDraft = null;
  let dmQuoteDraft = null;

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
  let dmPersist = true;       // 当前私聊是否保存到本机（私聊默认开）
  let roomPersist = false;    // 当前房间是否保存到本机（房间默认关）
  let convCtx = null;         // 三个点菜单当前对应 dm / room
  let sendingDmPhoto = false;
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

  /* 聊天时间戳（今天 / 昨天 / 11月12日）在 peer-chat-time.js 里，html 中先于本文件加载。
     这里只留接线；万一脚本没挂上，退化成「只写几点几分」，而不是整行没有时间。 */
  const chatTime = window.QCChatTime || {
    atMs: (ts) => (Number(ts) > 0 ? Number(ts) : 0),
    hhmm: (ts) => {
      const d = new Date(Number(ts) || Date.now());
      return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    },
    dayNo: () => 0,
    dayLabel: () => '',
    whenText: (ts) => (Number(ts) > 0 ? chatTime.hhmm(ts) : '')
  };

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
      return [f.fp, f.display || f.nick, f.nick, f.state, f.online ? 1 : 0, f.lastSeenText || '',
        st.unread || 0, st.lastText || '', st.lastSelf ? 1 : 0,
        f.av && f.av.k, f.av && f.av.v, avatarMap.has(f.fp) ? 1 : 0].join('~');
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
      /* 离线的人把「最后在线」带上：刚刚 / 12 分钟前 / 3 小时前 / 2 天前 */
      const seen = !f.online && f.lastSeenText ? ' · ' + f.lastSeenText + '在线' : '';
      const queued = Math.max(0, Number(st.queued) || 0);
      let sub;
      if (f.state === 'outgoing') sub = '等待对方同意';
      else if (!f.online) sub = '离线' + seen + (queued ? ' · ' + queued + ' 条待送达' : '');
      else sub = st.lastText ? ((st.lastSelf ? '我：' : '') + st.lastText) : '在线 · 可以私聊';
      return '<div class="fmini' + (dmFp === f.fp ? ' on' : '') + '" data-dm-fp="' + esc(f.fp) + '"' +
        ' data-online="' + (f.online ? '1' : '0') + '" tabindex="0"' +
        ' title="' + esc(((f.display || f.nick || '好友') + (f.online ? '：在线' : (f.lastSeenText ? '：' + f.lastSeenText + '在线' : '：离线')))) + '">' +
        avatarHtml({ fp: f.fp, nick: f.display || f.nick, av: f.av }, f.online ? 'on' : '') +
        '<span class="fbody"><b>' + esc(f.display || f.nick || '好友') + '</b><small>' + esc(sub) + '</small></span>' +
        (f.pinAt ? '<span class="fmini-pin" title="已置顶">置顶</span>' : '') +
        (unread ? '<span class="fmini-badge">' + (unread > 99 ? '99+' : unread) + '</span>' : '') +
        '</div>';
    }).join('');
  }

  /* 群邀请不再有「加入 / 忽略」卡片：对方收到就直接被拉进去。
     这里刻意不留任何待审批状态，避免又长出一套“申请”流程。 */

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
    /* 备注优先：好友列表里叫什么，私聊标题就叫什么；真昵称留在资料卡副标题 */
    const nick = f.display || f.alias || (dmInfo && dmInfo.nick) || f.nick || '好友';
    $('dmName').textContent = nick;
    /* 火花徽章用：面板不暴露 dmFp 变量，给标题挂一个只读属性即可。 */
    $('dmName').dataset.fp = dmFp;
    const ava = $('dmAva');
    if (ava) {
      ava.innerHTML = avatarInner({ fp: dmFp, nick: nick, av: f.av }, firstGrapheme(nick || '友'));
      ava.style.setProperty('--av-h', String(hueOf(dmFp)));
    }
    const online = dmInfo ? !!dmInfo.online : !!f.online;
    const st = dmStatus.byFp[dmFp] || {};
    const pending = Math.max(0, Number(st.queued) || 0);
    /* 对方根本不回已读，还写「在线」会让人一直等那两个小字。
       在标题下面直接说明，比让用户猜强。 */
    const oldTag = st.peerOld === true ? ' · 对方旧版（无已读/照片）' : '';
    /* 离线时把「最后在线」带上，不用再去好友列表里猜他多久没来了 */
    const seen = online ? '' : String(f.lastSeenText || '');
    /* 离线时要说清「消息去哪了」：
       开着信箱是存到本机队列、由中继送达；没开只是等对方上线补发。 */
    const offlineHow = dmStatus.mail ? ' · 消息会存到信箱，上线后送达' : ' · 上线后自动补发';
    $('dmSub').textContent = (online ? '在线'
      : '离线' + (seen ? ' · ' + seen + '在线' : '') + offlineHow) +
      (pending ? ' · ' + pending + ' 条待送达' : '') + oldTag;
    const inRoom = !!(lastStatus && (lastStatus.peers || []).some((p) => p.fp === dmFp));
    $('dmJoin').hidden = inRoom || !online;
  }

  function openDm(fp) {
    const f = friendRows.find((x) => x.fp === fp);
    if (!f) return;
    /* 从群信息抽屉点好友头像进来时，抽屉还盖在上面；先收起来 */
    closeGroupInfo();
    /* 还没通过好友验证就点进来：没有可用的加密通道，别让人对着空窗打字 */
    if (f.state !== 'accepted') {
      chatToast(f.state === 'incoming' ? '先同意好友申请，才能私聊' : '等对方同意好友申请后再私聊', 'bad');
      return;
    }
    dmFp = fp;
    dmInfo = { nick: f.nick, online: !!f.online };
    dmPersist = true;
    dmMsgs = [];
    dmKey = '';
    dmIndex.clear();
    closeDmEmoji();
    /* 私聊不算页签：它挂在「聊天」页下面，切到别的页签就回房间聊天 */
    for (const b of document.querySelectorAll('.rail button')) {
      b.classList.toggle('on', b.dataset.tab === 'chat');
    }
    for (const id of ['chat', 'friends', 'mail', 'play', 'set']) {
      const el = $('tab-' + id);
      if (el) el.hidden = true;
    }
    $('tab-dm').hidden = false;
    $('dmMore').hidden = false;
    $('chatMore').hidden = true;
    $('dmText').value = '';
    autoGrowEl($('dmText'));
    renderSideFriends();
    updateDmHead();
    refreshDm();
    cmd('dm-read', { fp: fp, on: true });
    syncDmReading();
    /* 私聊有自己的背景：切进来立刻换成这个人的 */
    applyLook(cfg);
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
    $('dmMore').hidden = true;
    $('convMenu').hidden = true;
    closeDmEmoji();
    closeDmMore();
    clearQuote(true);
    closeBgPop();
    syncDmReading();
    renderSideFriends();
    applyLook(cfg);
    showTab('chat');
  }

  async function refreshDm() {
    if (!dmFp) return;
    const fp = dmFp;
    const r = await cmd('dm-history', { fp: fp });
    if (!r || !r.ok || dmFp !== fp) return;
    dmInfo = { nick: r.nick, online: !!r.online };
    dmPersist = r.persist !== false;
    dmMsgs = Array.isArray(r.msgs) ? r.msgs : [];
    renderDm();
    updateDmHead();
  }

  async function refreshDmStatus() {
    const r = await cmd('dm-status');
    if (!r || !r.ok) return;
    dmStatus = { unread: r.unread || 0, byFp: r.byFp || {}, mail: r.mail === true };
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

  function dmDeliveryHtml(m, online, peerOld) {
    if (!m.self || m.recalled) return '';
    if (m.st === 'failed') return '<div class="delivery">发送失败</div>';
    if (m.st !== 'sent') {
      return '<div class="delivery">' + (online ? '发送中…' : '未送达 · 等 TA 上线后补发') + '</div>';
    }
    if (m.rd === true) return '<div class="delivery" data-rd="1">已读</div>';
    /* 对方是 0.27.3 及以前：它根本不会回已读。写「未读」等于说谎，
       写「已送达」并把原因挂在 title 上，用户才知道去让对方升级。 */
    if (m.rd === false && peerOld) {
      return '<div class="delivery" data-rd="0" title="对方桌宠版本较旧，没有已读回执；升级到 0.27.4 后才看得到">已送达 · 对方旧版</div>';
    }
    if (m.rd === false) return '<div class="delivery" data-rd="0">未读</div>';
    return '';
  }

  function renderDm(force) {
    if (!dmFp) return;
    const log = $('dmLog');
    const curStat = dmStatus.byFp[dmFp] || {};
    const peerOld = curStat.peerOld === true;
    const key = dmMsgs.length + '|' + (dmInfo && dmInfo.online ? '1' : '0') + '|' + (peerOld ? 'O' : '') + '|' +
      dmMsgs.map((m) => (m.id || '') + (m.st || '') + (m.unread ? 'u' : '') +
        (m.rd === true ? 'R' : m.rd === false ? 'r' : '') +
        (m.recalled ? 'X' : '') + (m.img ? 'i' + m.img.id : '') +
        (m.emoji ? 'e' : '')).join(',') +
      /* 跨天时「今天」要变成「昨天」：把当天日期并进 key */
      '|' + chatTime.dayNo(Date.now());
    if (!force && key === dmKey) return;
    dmKey = key;
    const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    const oldTop = log.scrollTop;
    const online = !!(dmInfo && dmInfo.online);
    /* 备注优先：私聊标题叫「小满」，消息里不能又变回「小星」 */
    const peerRow = dmTarget() || {};
    const nick = peerRow.display || peerRow.alias || (dmInfo && dmInfo.nick) || peerRow.nick || '好友';
    const selfAva = {
      fp: String((lastStatus && lastStatus.selfFp) || 'self'),
      nick: (cfg && cfg.peerNick) || '我', av: selfProfile.av
    };
    const peerAva = { fp: dmFp, nick: nick, av: peerRow.av || null };
    dmIndex.clear();
    let html = '';
    let lastDay = 0;
    for (const m of dmMsgs) {
      if (!m || (!m.text && !m.voice && !m.img && !m.recalled)) continue;
      const dk = chatTime.atMs(m.at) ? chatTime.dayNo(m.at) : 0;
      if (dk && dk !== lastDay) {
        lastDay = dk;
        html += '<div class="daysep"><span>' + esc(chatTime.dayLabel(m.at)) + '</span></div>';
      }
      if (m.recalled) {
        html += '<div class="msg sys recalled"><div class="bubble">' +
          esc(m.self ? '你' : nick) + '撤回了一条消息</div></div>';
        continue;
      }
      dmIndex.set(String(m.id), m);
      const stamp = chatTime.whenText(m.at);
      const who = esc(m.self ? '我' : nick) + (stamp ? ' · ' + stamp : '');
      const attrs = ' data-dmid="' + esc(m.id) + '"' + (m.self ? ' data-self="1"' : '');
      let body;
      if (m.voice) {
        body = voiceBubbleHtml(m);
      } else if (m.img) {
        const ar = (m.img.w > 0 && m.img.h > 0)
          ? ' style="aspect-ratio:' + Math.round(m.img.w) + '/' + Math.round(m.img.h) + '"'
          : '';
        body = '<div class="bubble media"><img class="thumb" data-img="' + esc(m.img.id) +
          '" alt="照片"' + ar + '></div>';
      } else if (m.card) {
        body = cardBubbleHtml(m.card);
      } else {
        body = '<div class="bubble">' + esc(m.text) + '</div>';
      }
      html += '<div class="msg' + (m.self ? ' self' : '') + (m.emoji ? ' emoji' : '') + '"' + attrs + '>' +
        msgAvatar(m.self ? selfAva : peerAva) +
        '<div class="msg-main"><div class="who">' + who + '</div>' +
        quoteRefHtml(m.quote) + body +
        dmDeliveryHtml(m, online, peerOld) + '</div></div>';
    }
    if (!html) {
      html = '<div class="msg sys"><div class="bubble">' +
        (dmInfo && dmInfo.online
          ? '和 ' + esc(dmInfo.nick || '好友') + ' 说点什么吧'
          : '好友现在不在线，消息会先存着，等 TA 上线补发') +
        '</div></div>';
    }
    log.innerHTML = html;
    hydrateThumbs(log);
    if (nearBottom || dmMsgs.length <= 1) log.scrollTop = log.scrollHeight;
    else log.scrollTop = oldTop;
    syncLatest(log, $('dmLatest'));
  }

  async function sendDm(emojiText) {
    const viaEmoji = typeof emojiText === 'string';
    const el = $('dmText');
    const text = viaEmoji ? String(emojiText) : el.value.trim();
    if (!text || dmSending || !dmFp) return;
    if (!viaEmoji && chatCharCount(text) > CHAT_MAX_CHARS) {
      chatToast('这条消息有 ' + chatCharCount(text) + ' 字，最多 ' + CHAT_MAX_CHARS + ' 字', 'bad');
      return;
    }
    dmSending = true;
    const fp = dmFp;
    const q = (!viaEmoji && dmQuoteDraft) ? dmQuoteDraft : null;
    const r = await cmd('dm-send', { fp: fp, text: text, emoji: viaEmoji, quote: q });
    dmSending = false;
    if (r && r.ok) {
      if (q) clearQuote(true);
      if (!viaEmoji && el.value.trim() === text) {
        el.value = '';
        autoGrowEl(el);
        syncSendState($('dmTextWrap'), el);
      }
      refreshDm();
      setTimeout(refreshDm, 400);
    } else {
      chatToast(r && r.reason === 'not-friend' ? 'TA 已经不在好友列表里了' : '没发出去，稍后再试', 'bad');
    }
  }

  /* 私聊照片：先在本地压到 ~380KB base64，再交给主进程走好友通道分片。 */
  async function sendDmPhoto(file) {
    if (sendingDmPhoto || !file || !dmFp) return;
    const fp = dmFp;
    sendingDmPhoto = true;
    chatToast('正在处理照片…');
    try {
      const p = await preparePhoto(file, 380 * 1024);
      const r = await cmd('dm-image', { fp: fp, data: p.data, w: p.w, h: p.h });
      if (!r || !r.ok) {
        if (r && r.reason === 'peer-old') {
          /* 对方 0.27.3 不认识照片分片，发过去只会一直转圈。
             直说清楚，别让用户以为是自己的网坏了。 */
          chatToast('TA 的桌宠还是 ' + (r.ver ? 'v' + r.ver : '旧版本') +
            '，收不了照片。让 TA 升级到 0.27.4 再发', 'bad');
          return;
        }
        chatToast(r && (r.reason === 'too-big' || r.reason === 'size')
          ? '这张照片太大，换一张再试'
          : '照片没发出去，检查一下连接', 'bad');
        return;
      }
      chatToast('照片已发出', 'ok');
      refreshDm();
      setTimeout(refreshDm, 500);
    } catch (e) {
      console.warn('[dm-photo] 处理失败', e);
      chatToast(failText(e, '这张图片读不出来，换一张试试'), 'bad');
    } finally {
      sendingDmPhoto = false;
    }
  }

  /* ---------------- 语音 ----------------
   * 录音在面板里做（MediaRecorder），发出去只传 base64：
   * 房间走 peer-net 分片，私聊走好友通道分片，落盘都在主进程。
   */
  const REC_MAX_MS = 45000;
  const REC_MIN_MS = 700;

  /* ---------------- 麦克风授权 ----------------
   * 桌宠是绿色版 exe，Windows 不会给它弹系统级授权框（那是应用商店包才有的），
   * 但「设置 → 隐私和安全性 → 麦克风 → 让桌面应用访问麦克风」开着时，
   * getUserMedia 本来就该直接成功。
   *
   * 所以这里不再做「先弹一张确认卡」的假动作：
   * 第一次按住麦克风就直接申请并开录，成功就记下状态；
   * 只有系统真的拒绝 / 没设备 / 被占用时，才弹说明卡并给设置入口。
   */
  let micBusy = false;

  const MIC_TEXT = {
    'no-device': '没有找到可用的麦克风。插上耳机或麦克风之后点「重试」。',
    busy: '麦克风正被别的程序占用（会议、录音软件）。关掉它，再点「重试」。',
    blocked: 'Windows 或系统安全软件拦住了麦克风。打开「隐私和安全性 → 麦克风」，把「桌面应用」打开，回来点「重试」。'
  };
  const MIC_TITLE = {
    'no-device': '没有找到麦克风',
    busy: '麦克风被占用了',
    blocked: '暂时用不了麦克风'
  };

  function micReason(e) {
    const name = String((e && e.name) || '');
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'no-device';
    if (name === 'NotReadableError' || name === 'TrackStartError') return 'busy';
    return 'blocked';
  }

  function showMicSheet(issue) {
    const why = issue || 'blocked';
    $('micTitle').textContent = MIC_TITLE[why] || MIC_TITLE.blocked;
    $('micText').textContent = MIC_TEXT[why] || MIC_TEXT.blocked;
    $('micMask').hidden = false;
  }
  function hideMicSheet() { $('micMask').hidden = true; }

  /* 真正申请麦克风。成功只停掉预览轨道，录音由 startRec 自己再开一条。 */
  async function askMic() {
    if (micBusy) return { ok: false, reason: 'blocked' };
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return { ok: false, reason: 'no-device' };
    }
    micBusy = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }
      });
      try { for (const t of stream.getTracks()) t.stop(); } catch (e) {}
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: micReason(e) };
    } finally {
      micBusy = false;
    }
  }

  async function retryMic(btn) {
    if (btn) btn.disabled = true;
    const r = await askMic();
    if (btn) btn.disabled = false;
    if (r.ok) {
      hideMicSheet();
      chatToast('麦克风已就绪，按住麦克风说话', 'ok');
    } else {
      showMicSheet(r.reason);
    }
  }

  $('micRetry').addEventListener('click', () => retryMic($('micRetry')));
  $('micDeny').addEventListener('click', () => hideMicSheet());
  $('micSettings').addEventListener('click', async () => {
    const r = api.openMicSettings ? await api.openMicSettings().catch(() => null) : null;
    chatToast(r && r.ok
      ? '已打开设置：把「桌面应用」的麦克风打开，回来点「重试」'
      : '没能打开设置，请手动到「设置 → 隐私和安全性 → 麦克风」打开',
      r && r.ok ? 'ok' : 'bad');
  });
  $('micMask').addEventListener('click', (e) => {
    if (e.target === $('micMask')) hideMicSheet();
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
    const fp = r.fp || dmFp;
    if (target === 'dm' && !fp) return;
    const out = target === 'dm'
      ? await cmd('dm-voice', { fp: fp, data: data, dur: dur, peaks: peaks })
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
    if (!navigator.mediaDevices || !window.MediaRecorder) {
      press = null;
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
      showMicSheet(micReason(e));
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
      target: target, fp: target === 'dm' ? dmFp : '',
      mr: mr, stream: stream, ac: ac, an: an, buf: buf,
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
      /* 直接开录：权限在 getUserMedia 里申请，失败才弹说明卡 */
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
    /* 单击群行后 230ms 内切到别的页签：别让那次浏览把页面又拉回聊天 */
    clearTimeout(groupClickTimer);
    groupClickTimer = 0;
    /* 切页时收起群信息抽屉，别让它盖在新页面上 */
    closeGroupInfo();
    /* 私聊是「聊天」页下面的子视图：点任何页签都先退出去 */
    if (dmFp) {
      dmFp = '';
      dmInfo = null;
      dmMsgs = [];
      dmKey = '';
      dmIndex.clear();
      $('tab-dm').hidden = true;
      $('dmMore').hidden = true;
      closeDmEmoji();
      closeDmMore();
      clearQuote(true);
      $('convMenu').hidden = true;
      renderSideFriends();
      syncDmReading();
      /* 退出私聊 = 回到房间聊天，背景要跟着换回房间那份 */
      applyLook(cfg);
    }
    for (const b of document.querySelectorAll('.rail button')) {
      b.classList.toggle('on', b.dataset.tab === name);
    }
    $('chatMore').hidden = name !== 'chat';
    $('convMenu').hidden = true;
    closeEmoji();
    closeDmEmoji();
    closeMore();
    closeDmMore();
    for (const id of ['chat', 'friends', 'mail', 'play', 'set']) {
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
    if (name === 'mail') refreshMail();
    syncReading(true);
  }

  for (const b of document.querySelectorAll('.rail button[data-tab]')) {
    b.addEventListener('click', () => showTab(b.dataset.tab));
  }

  let friendError = '', friendErrorUntil = 0;
  let friendKey = '', friendData = [], seenRequests = new Set();
  const friendButton = (action, id, text, disabled) => '<button class="btn" data-friend-action="'+action+'" data-id="'+esc(id)+'"'+(disabled?' disabled':'')+'>'+text+'</button>';
  async function renderFriends(st) {
    const r = await cmd('friends-status');
    if (!r || !r.ok) { $('friendNotice').textContent = r && r.reason || '好友列表加载失败'; return; }
    const rows = r.friends || [], requests = r.requests || [], peers = st && st.peers || [];
    /* 入房申请是房间级事件：侧栏房间卡下面要立刻出现，不能只躺在好友页里 */
    roomRequests = requests;
    renderRoomRequests();
    friendData = rows;
    /* 侧栏好友列表要跟着在线状态和未读走：这两个数字每轮都可能变，
       所以放在 key 比较之前，不能因为「申请没变」就整段跳过 */
    friendRows = rows.filter((f) => f.state !== 'incoming')
      /* 置顶好友排最前；其余在线的靠前，再按名字，避免每次刷新顺序乱跳 */
      .sort((a, b) => (Number(b.pinAt) || 0) - (Number(a.pinAt) || 0) ||
        (b.online ? 1 : 0) - (a.online ? 1 : 0) ||
        String(a.display || a.nick).localeCompare(String(b.display || b.nick), 'zh'));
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
    const accepted = rows.filter(f=>f.state!=='incoming')
      .sort((a,b)=>(Number(b.pinAt)||0)-(Number(a.pinAt)||0));
    const onlineRows = accepted.filter(f=>f.online && f.state!=='outgoing');
    const offlineRows = accepted.filter(f=>!f.online || f.state==='outgoing');
    const rowOf = (f) => row(f.display || f.nick,
      f.state==='outgoing'?'等待对方同意好友申请'
        :f.pending?'入房申请已发送，等待同意'
        :f.online?'在线 · 可申请加入'
        :'离线' + (f.lastSeenText ? ' · ' + f.lastSeenText + '在线' : '') + ' · 等对方打开桌宠',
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
    if (action === 'alias') { $('friendMenu').hidden = true; openCard(id); return; }
    if (action === 'pin') {
      const f = friendData.find((x) => x.fp === id);
      const r = await cmd('friends-pin', { fp: id, on: !(f && f.pinAt) });
      $('friendMenu').hidden = true;
      if (r && r.ok) { toast(r.pinAt ? '已置顶' : '已取消置顶', 'ok'); poll(); }
      return;
    }
    const map={add:['friends-add',{fp:id}],join:['friends-join',{fp:id}],remove:['friends-remove',{fp:id}],
      accept:['friends-decide',{fp:id,accept:true}],decline:['friends-decide',{fp:id,accept:false}],
      allow:['friends-answer',{id,accept:true}],deny:['friends-answer',{id,accept:false}]};
    if (!map[action]) return;
    b.disabled=true; $('friendMenu').hidden=true;
    const r=await cmd(...map[action]);
    $('friendNotice').textContent = r && r.ok ? (action==='join'?'申请已发送，等待对方同意':'已处理') : (r && r.reason==='room-full'?'房间已满，请先让一位成员离开':r && r.reason || '操作失败，请重试');
    if (!r || !r.ok) { friendError=$('friendNotice').textContent; friendErrorUntil=Date.now()+10000; }
    else friendErrorUntil=0;
    friendKey='';
    /* 入房申请可能是在侧栏点的：那里面板在聊天页，看不到好友页的提示，
       所以这里补一个全局 toast，并立刻把申请从侧栏拿掉。 */
    if (action === 'allow' || action === 'deny') {
      const q = roomRequests.find((x) => x.id === id);
      if (r && r.ok) {
        roomRequests = roomRequests.filter((x) => x.id !== id);
        /* 置 null 而不是空串：空列表的签名就是 ''，置空串会被当成「没变化」 */
        roomReqKey = null;
        renderRoomRequests();
        toast(action === 'allow'
          ? '已同意 ' + ((q && q.nick) || '对方') + ' 加入房间'
          : '已拒绝这条入房申请', action === 'allow' ? 'ok' : '');
      } else {
        toast((r && r.reason) || '处理失败，请重试', 'bad');
      }
    }
    b.disabled=false;
  });
  function openFriendMenu(e) {
    const row=e.target.closest('[data-friend-fp]'); if(!row)return;
    const f=friendData.find(f=>f.fp===row.dataset.friendFp);if(!f)return;
    e.preventDefault();const menu=$('friendMenu');
    menu.innerHTML=friendButton('join',f.fp,'申请加入他的房间',f.state!=='accepted'||!f.online||f.pending)+
      friendButton('alias',f.fp,'资料 / 备注')+
      friendButton('pin',f.fp,f.pinAt?'取消置顶':'置顶好友')+
      friendButton('remove',f.fp,'删除好友');
    const rect=row.getBoundingClientRect();
    menu.style.left=Math.max(8,Math.min(e.clientX||rect.left,window.innerWidth-205))+'px';
    menu.style.top=Math.max(8,Math.min(e.clientY||rect.bottom,window.innerHeight-110))+'px';menu.hidden=false;
    menu.querySelector('button:not(:disabled)')?.focus();
  }
  $('friendList').addEventListener('contextmenu',openFriendMenu);
  $('friendList').addEventListener('keydown',e=>{if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10'))openFriendMenu(e);});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')$('friendMenu').hidden=true;});

  /* ---------------- 房间卡 / 入房申请 ----------------
   * 侧栏先回答「我在哪间房、还有谁、还能进几个人」，再列好友。
   * 人数上限是本机设置（peerMaxPeople），不是房主签发的权威容量，
   * 所以只在「快满 / 已满」时显示，并且文案写「你这边」。
   */
  const graphemeSeg = (typeof Intl !== 'undefined' && Intl.Segmenter)
    ? new Intl.Segmenter('zh', { granularity: 'grapheme' }) : null;
  function firstGrapheme(s) {
    const str = String(s == null ? '' : s);
    if (!str) return '';
    try {
      if (graphemeSeg) {
        const it = graphemeSeg.segment(str)[Symbol.iterator]().next();
        if (!it.done) return it.value.segment;
      }
    } catch (e) {}
    return Array.from(str)[0] || '';
  }

  function roomTotal(st) {
    const joined = !!(st && st.joined);
    return (st && Array.isArray(st.peers) ? st.peers.length : 0) + (joined ? 1 : 0);
  }

  function renderRoomCard() {
    const el = $('roomCard');
    if (!el) return;
    const st = lastStatus || {};
    const joined = !!st.joined;
    const total = roomTotal(st);
    const cap = Number(cfg && cfg.peerMaxPeople) || 0;
    const name = String(st.room || (st.roomId || '').slice(0, 6) || '');
    const peers = Array.isArray(st.peers) ? st.peers : [];
    const key = [joined, name, st.roomId || '', total, cap,
      peers.map((p) => (p.nick || '') + ':' + (p.owner ? 1 : 0)).join(',')].join('|');
    if (key === roomCardKey) return;
    roomCardKey = key;

    if (!joined) {
      el.classList.add('off');
      el.innerHTML = '<div class="rc-empty"><b>还没进房间</b>在右边创建，或粘贴邀请码。</div>';
      return;
    }
    el.classList.remove('off');

    const names = peers.map((p) => String(p.nick || '').trim()).filter(Boolean);
    let sub;
    if (!names.length) sub = '等朋友加入';
    else if (names.length === 1) sub = '和 ' + names[0] + ' 在一起';
    else sub = '和 ' + names.slice(0, 2).join('、') +
      (names.length > 2 ? ' 等 ' + total + ' 人' : '') + ' 在一起';

    /* 人数用 3/4 这种紧凑写法：房间号必须完整可见，不能被人名或上限挤掉。
       上限是本机设置，tooltip 里说清楚，避免被当成房主签发的容量。 */
    let capHtml = '';
    if (cap > 1) {
      const full = total >= cap;
      capHtml = '<span class="rc-cap' + (full ? ' full' : '') + '" title="你这边看到 ' + total +
        ' 人，本机上限 ' + cap + ' 人；房间实际人数以每台电脑的设置为准">' +
        total + '/' + cap + '</span>';
    }

    el.innerHTML =
      '<div class="rc-top">' +
        '<span class="rc-ico" aria-hidden="true">🏠</span>' +
        '<span class="rc-name" title="房间号 ' + esc(name || '未知') + '">' + esc(name || '房间') + '</span>' +
        capHtml +
      '</div>' +
      '<div class="rc-sub" title="' + esc(sub) + '">' + esc(sub) + '</div>';
  }

  /* 入房申请放在房间区域，不放好友页签：
     它是「有人要进这间房」，不是「有人要加你好友」。 */
  function renderRoomRequests() {
    const el = $('roomReqs');
    if (!el) return;
    const joined = !!(lastStatus && lastStatus.joined);
    const list = Array.isArray(roomRequests) ? roomRequests : [];
    const key = joined ? list.map((q) => q.id + '~' + q.nick).join('|') : '';
    if (key === roomReqKey) return;
    roomReqKey = key;
    if (!joined || !list.length) {
      el.hidden = true;
      el.innerHTML = '';
      return;
    }
    const q = list[0];
    el.hidden = false;
    /* 一条申请压成一行：名字 + 两个图标按钮。
       侧栏只有 186px，用「拒绝 / 同意」两个文字按钮会占掉两行，
       把下面的成员列表挤到只剩一行。图标按钮有 title 和 aria-label。 */
    el.innerHTML =
      '<div class="rr-main">' +
        '<span class="rr-head"><b>' + esc(q.nick || '有人') + '</b> 申请加入</span>' +
        '<button class="rr-btn yes" type="button" data-friend-action="allow" data-id="' + esc(q.id) + '"' +
        ' title="同意加入" aria-label="同意加入">✓</button>' +
        '<button class="rr-btn no" type="button" data-friend-action="deny" data-id="' + esc(q.id) + '"' +
        ' title="拒绝" aria-label="拒绝">✕</button>' +
      '</div>' +
      (list.length > 1
        ? '<div class="rr-more">还有 ' + (list.length - 1) + ' 条申请</div>'
        : '');
  }

  /* ---------------- 头像 / 群列表 ----------------
   * 头像三种来源：预设 emoji、本机缓存的照片、昵称首字兜底。
   * 照片由主进程按 fp 存在 userData/peer-avatar，面板启动时拉一次
   * avatar-list，再按需取 dataURL；不把 base64 塞进每 900ms 的状态帧。
   */
  const AVATAR_ICONS = {
    cat: '🐱', fox: '🦊', bear: '🐻', rabbit: '🐰', panda: '🐼', penguin: '🐧',
    frog: '🐸', owl: '🦉', chick: '🐤', whale: '🐳', clover: '🍀', moon: '🌙'
  };
  let avatarMap = new Map();       // fp -> dataURL
  let selfProfile = { av: null, data: '' };
  let avatarPulled = new Set();
  let groupRows = [];
  let groupActive = '';
  let groupBrowsing = '';
  let lastRoomId = '';   // 上一次真正连上的群，用来在被拉进新群时自动切过去
  let groupSig = '';
  let browseSig = '';
  /* 群行单击延时器 / 正在加入的群：声明放这里，showTab 初始化时就能安全清掉 */
  let groupClickTimer = 0;
  let joiningRoom = '';
  /* 上一轮记进名册的成员集合：变了才写盘，不用每 900ms 一次 IPC */
  let seenRosterKey = '';

  /* 指纹 -> 稳定色相：只差一两个字符也要落到很远的色相上。 */
  function hueOf(seed) {
    const s = String(seed || '');
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h ^= h >>> 13;
    h = Math.imul(h, 2246822507);
    h ^= h >>> 16;
    return Math.round(((h >>> 0) * 137.508) % 360);
  }

  function seenAgo(ts) {
    const ms = Date.now() - Number(ts || 0);
    if (!Number.isFinite(ms) || ms < 0) return '';
    const min = Math.floor(ms / 60000);
    if (min < 1) return '刚刚';
    if (min < 60) return min + ' 分钟前';
    const h = Math.floor(min / 60);
    if (h < 24) return h + ' 小时前';
    return Math.floor(h / 24) + ' 天前';
  }

  function avatarInner(p, first) {
    const fp = String((p && p.fp) || '');
    /* 预设优先于本地缓存照片：从照片切回预设时，avatarMap 里可能还留着
       旧照片的 dataURL，先看图就会一直显示旧头像。 */
    /* 用 hasOwnProperty 而不是直接下标：好友可以把 i 写成 __proto__ /
       constructor，直接查表会拿到 Object.prototype，头像变成 [object Object]。 */
    const preset = p && p.av && p.av.k === 'preset' && typeof p.av.i === 'string' &&
      Object.prototype.hasOwnProperty.call(AVATAR_ICONS, p.av.i) ? AVATAR_ICONS[p.av.i] : '';
    if (preset) return '<i>' + preset + '</i>';
    const img = avatarMap.get(fp);
    if (img) return '<img src="' + img + '" alt="">';
    return '<i>' + esc(first) + '</i>';
  }

  /* 昵称首字 + 稳定色相：同一个人每次重绘颜色不变。
     用指纹而不是昵称算色相 —— 改名字不该换头像颜色。 */
  function avatarHtml(p, dot) {
    const nick = String((p && p.nick) || '朋友');
    const first = firstGrapheme(nick) || '友';
    const seed = String((p && p.fp) || nick);
    const hue = hueOf(seed);
    return '<span class="mava" style="--av-h:' + hue + '" aria-hidden="true">' +
      avatarInner(p, first) + '<span class="dot ' + dot + '"></span></span>';
  }

  /* 消息行头像：只画脸，不带在线点 —— 在线状态在成员列表和资料卡里看。 */
  /* 收到过的名片（含不认识的人）：点卡片时用来兜底，
     不然「不是好友、也不在同一间房」的人点开就是一句「资料没同步」。 */
  const foreignCards = new Map();

  function cardBubbleHtml(card) {
    const nick = String((card && card.nick) || '朋友');
    const fp = String((card && card.fp) || '');
    if (!fp) return '';
    /* 收到就记下来：点开时即使对方不在房间也能看到这张卡 */
    if (!foreignCards.has(fp)) foreignCards.set(fp, card);
    const bio = String((card && card.bio) || '');
    return '<div class="bubble cardmsg" data-card-open="' + esc(fp) + '" role="button" tabindex="0"' +
      ' title="查看资料卡">' +
      '<span class="cm-ava" style="--av-h:' + hueOf(fp) + '">' +
      avatarInner({ fp: fp, nick: nick, av: card && card.av }, firstGrapheme(nick)) + '</span>' +
      '<span class="cm-main"><b>' + esc(nick) + '</b>' +
      '<small>' + esc(bio || '点开看资料') + '</small></span>' +
      '<i class="cm-mark">名片</i></div>';
  }

  function msgAvatar(p) {
    const nick = String((p && p.nick) || '朋友');
    const first = firstGrapheme(nick) || '友';
    const fp = String((p && p.fp) || '');
    /* 头像本身是可点区域：点一下开资料卡。
       以前只画脸不绑定，聊天里想加个人还得回成员列表去找。 */
    return '<span class="msg-ava' + (fp ? ' can-card' : '') + '"' +
      (fp ? ' data-card-fp="' + esc(fp) + '" role="button" tabindex="0" title="看资料卡"' : ' aria-hidden="true"') +
      ' style="--av-h:' + hueOf(fp || nick) + '">' + avatarInner(p, first) + '</span>';
  }

  /* 群行：单击只切浏览，双击才真的连。绿色小点是「已加入」，
     副标题留给人数和免打扰 —— 「已加入」四个字太占地方。 */
  function groupName(g) {
    return String((g && (g.alias || g.name)) || ('群聊 ' + String((g && g.roomId) || '').slice(0, 4)));
  }

  function renderSideGroups() {
    const el = $('sideGroups');
    if (!el) return;
    /* 大厅是公共入口，不算「我的群聊」。否则一个群都没建也显示 1。 */
    $('groupCount').textContent = String(groupRows.filter((g) => !g.lobby).length);
    const sig = JSON.stringify([
      groupRows.map((g) => [g.roomId, g.alias, g.name, g.lastCount, g.muted, g.unread, g.lastAt]),
      groupActive, groupBrowsing
    ]);
    if (sig === groupSig) return;
    groupSig = sig;
    if (!groupRows.length) {
      el.innerHTML = '<div class="fmini-empty">还没有群。点上面的 ＋ 新建，或让朋友发邀请码。</div>';
      return;
    }
    el.innerHTML = groupRows.map((g) => {
      const live = g.roomId === groupActive;
      const viewing = g.roomId === groupBrowsing;
      const name = groupName(g);
      const bits = [];
      if (g.lobby) {
        /* 大厅是公共入口：人数要带容量，不然「16 人上限」永远看不出来。
           在厅里时标「公共频道」，不在时把位置让给「单击进入」——
           两段一起放会顶到省略号，反而看不到怎么进去。 */
        if (live) bits.push('公共频道');
        bits.push((g.lastCount || 0) + '/' + (g.maxPeople || 16) + ' 人');
        if (!live) bits.push('单击进入');
      } else {
        if (live) {
          bits.push((g.lastCount || 0) + ' 人在线');
        } else {
          /* 不在房里时不再显示「上次 2 人」这种像实时人数的数字：
             有本机名册就写「共 N 人」，没有才退回「上次 N 人」。 */
          const known = 1 + ((g.members || []).length);
          bits.push(known > 1 ? '共 ' + known + ' 人'
            : (g.lastCount ? '上次 ' + g.lastCount + ' 人' : '人数未知'));
        }
        if (g.muted) bits.push('免打扰');
      }
      const unread = Math.max(0, Number(g.unread) || 0);
      return '<div class="group-row' + (viewing ? ' viewing' : '') + (live ? ' live' : '') +
        '" data-group="' + esc(g.roomId) + '" tabindex="0" title="单击查看记录，双击加入">' +
        '<span class="group-ava" style="--gh:' + (g.lobby ? 212 : hueOf(g.roomId)) + '">' +
        esc(g.lobby ? '厅' : (firstGrapheme(name) || '群')) + '</span>' +
        '<span class="group-body"><div class="group-name">' + esc(name) + '</div>' +
        '<div class="group-sub">' + esc(bits.join(' · ')) + '</div></span>' +
        (unread
          ? '<span class="group-unread' + (g.muted ? ' muted' : '') + '">' +
            (g.muted ? '' : (unread > 99 ? '99+' : String(unread))) + '</span>'
          : '') +
        '</div>';
    }).join('');
  }

  /* 群列表还没加载完（刚启动 / 老存档）时，用当前连接拼一个临时群：
     聊天头不能因为列表晚到一秒就显示「还没有进群」。 */
  function currentGroup() {
    const id = groupBrowsing || groupActive || String((lastStatus && lastStatus.roomId) || '');
    const hit = groupRows.find((x) => x.roomId === id);
    if (hit) return hit;
    if (!lastStatus || !lastStatus.joined || !lastStatus.roomId) return null;
    return {
      roomId: String(lastStatus.roomId),
      name: String(lastStatus.room || '群聊'),
      alias: '', invite: (cfg && cfg.peerLastRoom) || '',
      lastCount: (lastStatus.peers || []).length + 1,
      lastCountAt: Date.now(), muted: false, roomNick: '', unread: 0
    };
  }

  function renderChatHead() {
    const g = currentGroup();
    const joined = !!(lastStatus && lastStatus.joined) && !!g &&
      (!groupActive || g.roomId === groupActive);
    if (!g) {
      $('chatName').textContent = '还没有进群';
      $('chatSub').textContent = '单击群聊查看记录，双击加入';
      $('chatAva').textContent = '群';
      return;
    }
    $('chatName').textContent = groupName(g);
    if (joined) {
      const n = (lastStatus.peers || []).length + 1;
      $('chatSub').textContent = n + (g.maxPeople ? '/' + g.maxPeople : '') + ' 人在线 · ' +
        (g.lobby ? '公共频道' : '已加入');
    } else if (String(g.roomId) === groupActive) {
      $('chatSub').textContent = '正在连接…';
    } else {
      const known = 1 + ((g.members || []).length);
      $('chatSub').textContent = (known > 1 ? '共 ' + known + ' 人'
        : (g.lastCount ? '上次 ' + g.lastCount + ' 人' : '未加入')) +
        (g.lastCountAt ? ' · 上次在线 ' + seenAgo(g.lastCountAt) : '') + ' · 双击加入';
    }
    $('chatAva').textContent = firstGrapheme(groupName(g)) || '群';
  }

  async function loadGroups() {
    const r = await cmd('groups-list');
    if (!r || !r.ok) return;
    groupRows = Array.isArray(r.groups) ? r.groups : [];
    /* 不要拿 groups-list 的 active 覆盖刚连上的群：
       主进程 activeRoomId 读的是渲染层上报，切群后会慢半拍；
       这里保留 renderStatus 已经确认过的值，只补空。 */
    const active = String(r.active || '');
    if (!groupActive && active) groupActive = active;
    if (!groupBrowsing) groupBrowsing = groupActive;
    renderSideGroups();
    renderChatHead();
    if (groupBrowsing && groupBrowsing !== groupActive) loadBrowse(groupBrowsing);
  }

  async function loadBrowse(roomId) {
    const g = groupRows.find((x) => x.roomId === roomId);
    if (!g) return;
    const sig = roomId + '|' + (g.lastAt || 0) + '|' + (lastStatus && lastStatus.joined ? 1 : 0);
    if (sig === browseSig) return;
    browseSig = sig;
    const r = await cmd('chat-log-load', { roomId: roomId });
    const msgs = (r && r.ok && Array.isArray(r.msgs)) ? r.msgs : [];
    $('browseTip').innerHTML = '<b>' + esc(groupName(g)) + '</b> · 未加入，只显示本机保存的记录 · 双击群聊加入';
    $('browseLog').innerHTML = msgs.length
      ? msgs.map((m) => {
        const who = m.self === true ? '我' : (m.nick || '有人');
        const text = m.recalled ? '[消息已撤回]' : (m.text || (m.img ? '[照片]' : (m.voice ? '[语音]' : '')));
        return '<div class="bmsg"><b>' + esc(who) + '</b>' + esc(text) + '</div>';
      }).join('')
      : '<div class="bempty">这个群还没有保存在本机的记录。<br>双击加入后才能聊天。</div>';
  }

  /* 群列表里的人数是「上次看到」的，不是实时：
     同一时间只连一个群，别的群没有连接可问。文案里写「上次」，
     不假装是当前在线人数。 */
  function touchGroup() {
    if (!lastStatus || !lastStatus.joined) return;
    const roomId = String(lastStatus.roomId || '');
    if (!roomId) return;
    const count = (lastStatus.peers || []).length + 1;
    cmd('groups-touch', {
      roomId: roomId, count: count,
      unread: Math.max(0, Number(lastStatus.unread) || 0)
    }).catch(() => {});
    const g = groupRows.find((x) => x.roomId === roomId);
    if (g) {
      if (g.lastCount !== count) { g.lastCount = count; g.lastCountAt = Date.now(); }
      const u = Math.max(0, Number(lastStatus.unread) || 0);
      if (g.unread !== u) g.unread = u;
    }
  }

  /* 头像：先拿索引（fp + 版本），缺图才取 dataURL。自己那份单独取，
     因为 selected 的预设/照片要以主进程盘的为准。 */
  async function refreshAvatars() {
    try {
      const r = await cmd('avatar-list');
      const list = (r && r.ok && Array.isArray(r.list)) ? r.list : [];
      for (const row of list) {
        if (!row || !row.fp || avatarMap.has(row.fp)) continue;
        const g = await cmd('avatar-get', { fp: row.fp });
        if (g && g.ok && g.data) avatarMap.set(row.fp, g.data);
      }
      const me = await cmd('avatar-self');
      if (me && me.ok) {
        selfProfile = { av: me.av || null, data: me.data || '' };
        if (lastStatus && lastStatus.selfFp && selfProfile.data) {
          avatarMap.set(String(lastStatus.selfFp), selfProfile.data);
        }
        paintRailAvatar();
      }
    } catch (e) {}
  }

  function paintRailAvatar() {
    const el = $('railAva');
    if (!el) return;
    if (selfProfile.data) {
      el.innerHTML = '<img src="' + selfProfile.data + '" alt="">';
    } else if (selfProfile.av && selfProfile.av.k === 'preset' && AVATAR_ICONS[selfProfile.av.i]) {
      el.textContent = AVATAR_ICONS[selfProfile.av.i];
    } else {
      el.textContent = firstGrapheme((cfg && cfg.peerNick) || '我') || '我';
    }
  }

  /* ---------------- 状态渲染 ---------------- */

  function renderStatus(st) {
    const joined = !!(st && st.joined);
    lastJoined = joined;
    lastStatus = st || null;
    /* 连接换到另一个群（被好友拉进去 / 双击切群）：浏览位置跟着切。
       手动单击未加入的群不会改 st.roomId，所以不会误切。 */
    const roomNow = String((st && st.roomId) || '');
    if (roomNow && roomNow !== lastRoomId) {
      lastRoomId = roomNow;
      /* 提前把 active 也设成新群：否则这一帧会短暂进入「浏览态」，
         输入框闪一下才回来。 */
      groupActive = roomNow;
      groupBrowsing = roomNow;
      groupSig = '';
      renderSideGroups();
    }
    roomPersist = !!(st && st.roomPersist);
    const count = (st && st.peers ? st.peers.length : 0) + (joined ? 1 : 0);
    /* 房间对象是本地建的，joined=true 不代表中继通。近一分钟内报过错就直说。 */
    const conn = st && st.conn;
    const connBad = !!(conn && conn.ok === false && conn.at && (Date.now() - conn.at < 60000));
    $('pill').classList.toggle('on', joined);
    $('pillText').textContent = connBad
      ? '连接异常：' + connText(conn.reason)
      : (joined ? (count > 1 ? count + ' 人在线' : '已进房，等朋友') : '未连接');
    $('memberCount').textContent = joined ? String(count) : '0';
    /* 侧栏的房间身份和入房申请跟着状态一起刷新：
       它们和「几个人在线」是同一份事实，不能等下一轮好友列表 */
    renderRoomCard();
    renderRoomRequests();

    /* 页签红圈：跟桌宠头顶那颗是同一份数字 */
    const unread = Math.max(0, Number(st && st.unread) || 0);
    const curGroup = currentGroup();
    const badge = $('chatBadge');
    if (badge) {
      badge.textContent = unread > 99 ? '99+' : String(unread);
      /* 免打扰的群：导航栏不冒红点（群里那一行留灰点） */
      badge.hidden = !joined || unread <= 0 || !!(curGroup && curGroup.muted);
    }

    const hasPeers = !!(st && st.peers && st.peers.length);
    document.body.dataset.hasPeers = hasPeers ? '1' : '0';

    /* 聊天 / 引导 / 浏览三选一。浏览态是「单击了另一个群」：
       只读本地记录，输入框和成员身份都不出现。 */
    const browsing = !!(groupBrowsing && groupBrowsing !== groupActive);
    $('onboard').hidden = joined || browsing;
    $('log').hidden = !joined || browsing;
    $('composer').hidden = !joined || browsing;
    $('browsePane').hidden = !browsing;
    $('btnLeave').disabled = !joined || browsing;
    for (const b of document.querySelectorAll('#tab-play .card, #emojiPop button')) b.disabled = !hasPeers;
    $('btnInvite').disabled = !joined || browsing;
    /* 三个点只在「聊天页、且没打开私聊、也不在看别的群」时出现 */
    const chatOpen = !$('tab-chat').hidden && $('tab-dm').hidden && !browsing;
    $('chatMore').hidden = !chatOpen;
    renderChatHead();
    /* 已经进群的人从「已邀请」里摘掉：否则他退出去以后又变成「待加入」，
       看起来像从没进来过。 */
    {
      const g = groupRows.find((x) => x.roomId === String((st && st.roomId) || ''));
      const peersNow = (st && st.peers) || [];
      if (g && (g.invited || []).length && peersNow.length) {
        const inRoom = new Set(peersNow.map((p) => String(p.fp)));
        const hit = g.invited.filter((x) => inRoom.has(String(x.fp))).map((x) => String(x.fp));
        if (hit.length) {
          g.invited = g.invited.filter((x) => !inRoom.has(String(x.fp)));
          cmd('groups-invite-clear', { roomId: g.roomId, fps: hit }).catch(() => {});
        }
      }
    }
    /* 把「现在真的在房里的人」写进本机名册：等他们离线后，
       聊天信息里仍然能看到这些人，而不是凭空消失。大厅不记。 */
    {
      const roomId = String((st && st.roomId) || '');
      const g0 = groupRows.find((x) => x.roomId === roomId);
      const peersNow = (st && st.peers) || [];
      if (joined && roomId && g0 && !g0.lobby && peersNow.length) {
        const key = roomId + '|' + peersNow.map((p) => String(p.fp)).sort().join(',');
        if (key !== seenRosterKey) {
          seenRosterKey = key;
          cmd('groups-seen', {
            roomId: roomId,
            members: peersNow.map((p) => ({ fp: p.fp, nick: p.nick || '' }))
          }).then((r) => { if (r && r.ok) loadGroups().catch(() => {}); }).catch(() => {});
        }
      }
    }
    /* 抽屉开着时也要跟着房间状态刷新：好友刚被拉进来、或者有人退出，
       不重画的话会一直停在打开那一刻的成员表。 */
    if (!$('groupInfo').hidden) renderGroupInfo();
    touchGroup();
    loadGroups().catch(() => {});
    if (browsing) loadBrowse(groupBrowsing);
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
    /* 一个人也能说话：消息会落在本地聊天里（开了保存记录就存盘），
       朋友进来后接着聊。以前没人就把输入框禁掉，等于不让人开口。 */
    $('text').disabled = false;
    $('btnSend').disabled = false;
    $('btnMore').disabled = false;
    $('btnVoice').disabled = false;
    $('btnEmoji').disabled = false;
    $('text').placeholder = hasPeers
      ? '说点什么…'
      : '说点什么…（现在只有你）';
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

  function isFriend(fp) {
    return friendRows.some((f) => f.fp === fp && f.state === 'accepted');
  }

  function renderMembers(st) {
    const list = $('members');
    const joined = !!(st && st.joined);
    /* 单击了另一个群：成员还是当前群的，不能摆在这里冒充新群的成员 */
    const browsing = !!(groupBrowsing && groupBrowsing !== groupActive);
    renderMyNote();
    $('memberHd').hidden = !joined || browsing;
    list.hidden = !joined || browsing;
    if (browsing) { list.innerHTML = ''; lastMembersKey = ''; return; }
    if (!joined) {
      selectedFp = '';
      lastMembersKey = '';
      list.innerHTML = '<div class="m-empty">进房后会显示成员</div>';
      return;
    }
    const nick = (cfg && cfg.peerNick) || '我';
    const peers = (st && st.peers) || [];
    const selfFp = String((st && st.selfFp) || '');
    const selfOwner = !!(st && st.ownerFp && selfFp && st.ownerFp === selfFp);
    /* 活动/留言变化也要重画：成员行第二行就是「他现在在干嘛」 */
    const key = JSON.stringify([nick, selfFp, selfOwner,
      selfProfile.av && selfProfile.av.k, selfProfile.av && selfProfile.av.v,
      selfProfile.data ? 1 : 0,
      peers.map((p) => [p.fp, p.nick, p.lost, p.state, p.act, p.actn, p.note, p.owner,
        p.hid ? 1 : 0,
        p.av && p.av.k, p.av && p.av.v, avatarMap.has(p.fp) ? 1 : 0])]);
    if (key === lastMembersKey) { paintSelection(); return; }
    lastMembersKey = key;

    if (selectedFp && !peers.some((p) => p.fp === selectedFp)) selectedFp = '';

    let html = '<div class="mrow" data-me="1" title="这是你">' +
      avatarHtml({ fp: selfFp || 'self', nick: nick, av: selfProfile.av }, 'on') +
      '<div class="mbody"><div class="mname"><span class="mnick me">' + esc(nick) + '</span>' +
      '<span class="mrole me">你</span>' +
      (selfOwner ? '<span class="mrole">房主</span>' : '') +
      '</div><div class="msub">在线</div></div></div>';

    for (const p of peers) {
      const lost = p.lost || p.conn === 'failed';
      const dot = lost ? 'lost' : (p.state === 'suspect' ? 'away' : 'on');
      /* 只到软件这一层：「正在哔哩哔哩」「正在文件管理器」 */
      const act = actText(p);
      const note = String(p.note || '').trim();
      /* 一行只放得下一个状态：先用「正在用什么」，没有活动再退回留言。
         两条都显示会互相挤掉（成员行只有 100px 出头），
         留言仍然在 title 里，桌面上也有木牌。 */
      const sub = lost ? '连接不稳'
        : (p.hid ? '隐身中'
          : (p.state === 'suspect' ? '暂时没响应'
            : (act || note || '在线')));
      const title = (p.nick || '朋友') +
        (p.hid ? '正在隐身（桌宠收起来了）' : '') +
        (note ? '：' + note : '') +
        (act ? '（' + act + '）' : '') +
        '（点一下：互动只对他）';
      html += '<div class="mrow' + (selectedFp === p.fp ? ' sel' : '') + '"' +
        ' data-peer-fp="' + esc(p.fp) + '" tabindex="0"' +
        ' title="' + esc(title) + '">' +
        avatarHtml(p, dot) +
        '<div class="mbody"><div class="mname"><span class="mnick">' +
        esc(p.nick || String(p.fp || '').slice(0, 4)) + '</span>' +
        (p.owner ? '<span class="mrole">房主</span>' : '') +
        (p.hid ? '<span class="mrole">隐身</span>' : '') +
        '</div>' +
        '<div class="msub">' + esc(sub) + '</div></div>' +
        (isFriend(p.fp) ? '' :
          '<button class="add-friend" data-add-friend="' + esc(p.fp) + '" title="加为好友" aria-label="加为好友">＋</button>') +
        '<button class="md-bell" data-ding="' + esc(p.fp) + '" title="叮他一下：对方电脑会响铃" aria-label="叮一下">🔔</button>' +
        '</div>';
    }
    list.innerHTML = html;
  }

  /* 成员行点击：选中 = 后续互动只对他；再点一次取消。
     铃铛是独立按钮，点它只响铃，不改变选中。 */
  $('members').addEventListener('click', async (e) => {
    const add = e.target.closest('[data-add-friend]');
    if (add) {
      e.stopPropagation();
      add.disabled = true;
      const r = await cmd('friends-add', { fp: add.dataset.addFriend });
      add.disabled = false;
      toast(r && r.ok ? '好友申请已发出' : ((r && r.reason) || '申请失败'), r && r.ok ? 'ok' : 'bad');
      return;
    }
    /* 点头像开资料卡，点整行只是选中互动对象：这两件事不能混。 */
    const ava = e.target.closest('.mava');
    if (ava) {
      const row = ava.closest('[data-peer-fp]');
      if (row) { e.stopPropagation(); openCard(row.dataset.peerFp); }
      else { e.stopPropagation(); openMyCard(); }
      return;
    }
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
  /* 私聊头部的头像 / 名字：再点一层才进资料卡。点好友本身是「进私聊」，
     这两件事在微信里也是分开的。 */
  for (const id of ['dmAva', 'dmName']) {
    $(id).addEventListener('click', () => { if (dmFp) openCard(dmFp); });
    $(id).addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (dmFp) openCard(dmFp); }
    });
  }
  $('dmSend').addEventListener('click', sendDm);
  $('dmFile').addEventListener('change', () => {
    const f = $('dmFile').files && $('dmFile').files[0];
    $('dmFile').value = '';
    if (f) sendDmPhoto(f);
  });
  $('dmText').addEventListener('input', () => {
    autoGrowEl($('dmText'));
    syncSendState($('dmTextWrap'), $('dmText'));
  });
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

  /* 回到最新：离底部超过 60px 才出现。渲染完也要主动同步一次，
     否则消息长出来之后按钮还停在上一次的状态。 */
  function syncLatest(logEl, btn) {
    if (!logEl || !btn) return;
    const away = logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight;
    btn.hidden = away < 60;
  }
  function bindLatest(logEl, btn) {
    if (!logEl || !btn) return;
    btn.addEventListener('click', () => {
      try { logEl.scrollTo({ top: logEl.scrollHeight, behavior: 'smooth' }); }
      catch (e) { logEl.scrollTop = logEl.scrollHeight; }
      setTimeout(() => syncLatest(logEl, btn), 320);
    });
    logEl.addEventListener('scroll', () => syncLatest(logEl, btn));
  }
  bindLatest($('log'), $('chatLatest'));
  bindLatest($('dmLog'), $('dmLatest'));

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

  /* 消息里的头像：点开资料卡。图片优先（点头像里的照片不会误触）。 */
  function onMsgAvatarClick(e) {
    const im = e.target.closest('img[data-img]');
    if (im) { openLightbox(im.dataset.img); return true; }
    const cm = e.target.closest('[data-card-open]');
    if (cm && cm.dataset.cardOpen) { openCard(cm.dataset.cardOpen); return true; }
    const ava = e.target.closest('.msg-ava[data-card-fp]');
    if (ava && ava.dataset.cardFp) { openCard(ava.dataset.cardFp); return true; }
    return false;
  }

  $('log').addEventListener('click', (e) => { onMsgAvatarClick(e); });
  $('dmLog').addEventListener('click', (e) => { onMsgAvatarClick(e); });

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
    /* 引用放第一条：微信里右键第一眼看到的就是「回复」 */
    if (m && m.id) items.push({ act: 'quote', label: '引用' });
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

  /* ---------------- 引用 ----------------
   * 只存「谁、说了什么摘要、哪条」。原消息全文不复制：
   * 一条长消息被引用十次就会把聊天记录撑成十倍。
   */
  function quoteNickOf(m) {
    if (m.self) return '我';
    const fp = String(m.fp || '');
    const f = friendRows.find((q) => q.fp === fp);
    if (f && (f.display || f.nick)) return f.display || f.nick;
    const p = ((lastStatus && lastStatus.peers) || []).find((x) => String(x.fp) === fp);
    if (p && p.nick) return p.nick;
    return m.nick || '有人';
  }
  function quoteKindOf(m) {
    if (m.img) return 'img';
    if (m.voice) return 'voice';
    if (m.card) return 'card';
    return 'text';
  }
  function quoteExcerpt(m) {
    if (m.img) return '[图片]';
    if (m.voice) return '[语音 ' + (Math.max(1, Number(m.voice.dur) || 1)) + '″]';
    if (m.card) return '[名片] ' + (m.card.nick || '朋友');
    const t = String(m.text || '').replace(/\s+/g, ' ').trim();
    return t.length > 80 ? t.slice(0, 80) + '…' : t;
  }
  function startQuote(m, dm) {
    if (!m || !m.id) return;
    const q = { id: String(m.id), nick: quoteNickOf(m), text: quoteExcerpt(m), kind: quoteKindOf(m) };
    if (!q.text) return;
    if (dm) {
      dmQuoteDraft = q;
      $('dmQuoteWho').textContent = q.nick;
      $('dmQuoteText').textContent = q.text;
      $('dmQuoteBar').hidden = false;
      try { $('dmText').focus(); } catch (e) {}
    } else {
      quoteDraft = q;
      $('quoteWho').textContent = q.nick;
      $('quoteText').textContent = q.text;
      $('quoteBar').hidden = false;
      try { $('text').focus(); } catch (e) {}
    }
    closeMsgMenu();
  }
  function clearQuote(dm) {
    if (dm) {
      dmQuoteDraft = null;
      $('dmQuoteBar').hidden = true;
    } else {
      quoteDraft = null;
      $('quoteBar').hidden = true;
    }
  }
  function quoteRefHtml(q) {
    if (!q || !q.text) return '';
    return '<button type="button" class="q-ref" data-quote-id="' + esc(q.id || '') + '"' +
      ' title="点击找到原消息"><b>' + esc(q.nick || '有人') + '</b>' +
      '<span>' + esc(q.text) + '</span></button>';
  }
  /* 点引用块跳回原消息；原消息已被清掉 / 不在本机时给一句说明 */
  function jumpToQuote(root, id) {
    const want = String(id || '');
    /* 只接受协议里那种 id 形状：拼进选择器之前先挡住引号和方括号 */
    if (!/^[\w-]{1,64}$/.test(want)) return;
    const node = root.querySelector('[data-mid="' + want + '"],[data-dmid="' + want + '"]');
    if (!node) { chatToast('原消息已经不在这段记录里了'); return; }
    try { node.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    catch (e) { node.scrollIntoView(); }
    node.classList.remove('q-flash');
    void node.offsetWidth;
    node.classList.add('q-flash');
    setTimeout(() => node.classList.remove('q-flash'), 1300);
  }
  for (const root of [$('log'), $('dmLog')]) {
    root.addEventListener('click', (e) => {
      const q = e.target.closest('[data-quote-id]');
      if (!q) return;
      e.stopPropagation();
      jumpToQuote(root, q.dataset.quoteId);
    });
  }
  $('quoteClose').addEventListener('click', () => clearQuote(false));
  $('dmQuoteClose').addEventListener('click', () => clearQuote(true));

  /* ---------------- 会话设置（三个点） ----------------
   * 分两级目录：第一级只有「聊天记录 / 聊天外观」，点进去才是具体项。
   * 以前一展开就是把皮肤格子、背景、滑块、字号全堆上来，
   * 菜单比聊天区还高，反而把「保存记录 / 清空」这些常用项挤没了。 */
  const SKIN_NAMES = {"plain": "简洁", "cat": "猫", "dog": "狗", "cloud": "云", "pixel": "像素", "linen": "信笺", "jade": "青玉", "rose": "玫瑰", "noir": "曜石", "frost": "冰糖"};
  const BG_NAMES = {"": "无", "dusk": "暮色", "mint": "薄荷", "paper": "纸纹", "stars": "星空", "sakura": "夜樱", "aurora": "极光", "ocean": "深海", "sand": "沙丘", "lavender": "雾紫", "rain": "雨窗", "forest": "林间", "moon": "月白", "peach": "桃雾", "ink": "水墨", "glacier": "冰川"};
  const FONT_NAMES = { s: '小', m: '中', l: '大' };
  let convAnchor = null;

  function convMenuPane(pane) {
    const kind = convCtx.kind;
    const key = kind === 'dm' ? dmFp : 'room';
    const lk = lookFor(key);
    const persist = kind === 'dm' ? dmPersist : roomPersist;
    const back = '<button type="button" data-act="back">‹ 返回</button><div class="sep"></div>';
    if (pane === 'log') {
      return back +
        '<button type="button" data-act="persist">' + (persist ? '✓ ' : '') + '保存聊天记录' +
        '<span class="menu-val">' + (persist ? '已开' : '已关') + '</span></button>' +
        '<div class="sep"></div>' +
        '<button type="button" data-act="clear" class="danger">清空本地聊天记录</button>';
    }
    if (pane === 'look') {
      const bgName = isCustomBg(lk.bg) ? '自定义' : (BG_NAMES[lk.bg] || '无');
      return back +
        '<button type="button" data-act="skin">气泡皮肤<span class="menu-val">' +
          (SKIN_NAMES[lk.skin] || '简洁') + ' ›</span></button>' +
        '<button type="button" data-act="bg">聊天背景<span class="menu-val">' + bgName + ' ›</span></button>' +
        '<button type="button" data-act="font">聊天字号<span class="menu-val">' +
          (FONT_NAMES[lk.font] || '中') + ' ›</span></button>';
    }
    if (pane === 'skin') {
      return back + SKINS.map((s) =>
        '<button type="button" data-act="pick-skin" data-v="' + s + '">' +
        (lk.skin === s ? '✓ ' : '') + (SKIN_NAMES[s] || s) + '</button>').join('');
    }
    if (pane === 'font') {
      return back + ['s', 'm', 'l'].map((f) =>
        '<button type="button" data-act="pick-font" data-v="' + f + '">' +
        (lk.font === f ? '✓ ' : '') + FONT_NAMES[f] + '</button>').join('');
    }
    /* 第一级：目录本身，不铺具体项 */
    return '<button type="button" data-act="pane" data-to="log">聊天记录' +
      '<span class="menu-val">' + (persist ? '已保存' : '') + ' ›</span></button>' +
      '<button type="button" data-act="pane" data-to="look">聊天外观' +
      '<span class="menu-val">' + (SKIN_NAMES[lk.skin] || '简洁') + ' ›</span></button>';
  }

  function renderConvMenu(pane) {
    const menu = $('convMenu');
    convCtx.pane = pane;
    menu.innerHTML = convMenuPane(pane);
    menu.hidden = false;
    /* 换页后高度会变，位置跟着重新夹一次，别顶出窗口 */
    const a = convAnchor;
    if (!a) return;
    const r = a.getBoundingClientRect();
    const b = menu.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(r.right - b.width, window.innerWidth - b.width - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(r.bottom + 6, window.innerHeight - b.height - 8)) + 'px';
  }

  function openConvMenu(anchor, kind, pane) {
    convCtx = { kind: kind, pane: pane || 'root' };
    convAnchor = anchor;
    renderConvMenu(pane || 'root');
  }

  function askConfirm(title, text) {
    return new Promise((resolve) => {
      $('confirmTitle').textContent = title;
      $('confirmText').textContent = text;
      $('confirmModal').hidden = false;
      const done = (v) => {
        $('confirmModal').hidden = true;
        $('confirmOk').onclick = null;
        $('confirmCancel').onclick = null;
        resolve(v);
      };
      $('confirmOk').onclick = () => done(true);
      $('confirmCancel').onclick = () => done(false);
    });
  }

  /* ---------------- 群聊信息 / 名片 ----------------
   * 抽屉从标题栏下方盖住右栏，和微信的「聊天信息」同一层级。
   * 只有真的连在这个群才打得开：未加入的群没有成员、没有邀请码可复制。
   */
  const TAG_PRESETS = ['跑步', '代码', '天文摄影', '夜猫子', '咖啡', '猫', '狗', '游戏',
    '音乐', '电影', '读书', '旅行', '健身', '画画', '做饭', '摄影', '二次元', '早睡失败'];

  function myTags() {
    return String((cfg && cfg.peerTags) || '').split('|').map((s) => s.trim()).filter(Boolean).slice(0, 5);
  }

  function openGroupInfo() {
    const g = currentGroup();
    if (!g || !(lastStatus && lastStatus.joined)) {
      toast('先双击一个群加入，才能看聊天信息', 'bad');
      return;
    }
    giSig = '';
    renderGroupInfo(true);
    $('groupInfo').hidden = false;
    requestAnimationFrame(() => $('groupInfo').classList.add('on'));
  }

  /* 关抽屉前把没提交的群名补存一次：用户习惯是改完直接点右上角 ×，
     不一定会先点空白处触发 change。 */
  async function flushGroupName() {
    const inp = $('giName');
    if (!inp) return;
    /* 用「这一屏渲染时的群号」，不是 currentGroup()：用户改完 A 群名直接
       去点 B 群时，currentGroup() 已经是 B，会把 A 的名字写到 B 上。 */
    const roomId = String($('giBody').dataset.room || '');
    const g = groupRows.find((x) => x.roomId === roomId);
    if (!g || g.lobby) return;
    const v = String(inp.value || '').trim();
    if (v === String(g.alias || '')) return;
    const r = await cmd('groups-rename', { roomId: roomId, alias: v });
    if (r && r.ok) { await loadGroups(); groupSig = ''; renderSideGroups(); }
  }

  function closeGroupInfo() {
    flushGroupName().catch(() => {});
    $('groupInfo').classList.remove('on');
    setTimeout(() => { if (!$('groupInfo').classList.contains('on')) $('groupInfo').hidden = true; }, 190);
  }

  let giSig = '';

  /* 和 peer-groups.js 的 INVITE_TTL 保持一致 */
  const INVITE_TTL = 10 * 60 * 1000;

  /* 一条「待加入」到底处在什么阶段。以前只有一个永远不变的标签，
     用户看到的就是「一直挂着、也没法重发」。 */
  function inviteState(x) {
    const now = Date.now();
    const last = Number(x.lastAt || x.at || 0);
    const age = last ? now - last : Infinity;
    if (x.fail) return { tag: '加入失败', cls: ' failed', title: x.fail };
    if (age > INVITE_TTL) return { tag: '已过期', cls: ' expired', title: '邀请已过期' };
    if (!x.delivered && age > 45000) return { tag: '未确认', cls: ' unconfirmed', title: '对方还没确认收到' };
    if (!x.delivered) return { tag: '发送中', cls: '', title: '已发出，等对方确认' };
    return { tag: '待加入', cls: '', title: '对方已收到，等待加入' };
  }

  /* 点一下「待加入」就重发。不需要先撤回再邀请，
     对方收到的仍是一条普通邀请，旧的会被新的覆盖。 */
  async function resendInvite(fp) {
    const g = currentGroup();
    if (!g || g.lobby) return;
    const f = friendRows.find((q) => q.fp === fp) || {};
    const nick = f.display || f.nick || '好友';
    const r = await cmd('friends-invite-group', {
      fp: fp, invite: g.invite || '', roomId: g.roomId, name: groupName(g)
    });
    if (!r || !r.ok) { toast((r && r.reason) || '邀请没能发出', 'bad'); return; }
    await cmd('groups-invite-mark', { roomId: g.roomId, fps: [fp] });
    await loadGroups();
    giSig = '';
    renderGroupInfo(true);
    /* 抽屉盖在聊天页上，toast() 写的 #saveMsg 在设置页看不见，这里用聊天页的浮提示 */
    chatToast('已重新邀请 ' + nick, 'ok');
  }

  /* 只改一个开关的样子，保留过渡动画 */
  function paintSwitch(id, on) {
    const b = $(id);
    if (!b) return;
    b.classList.toggle('on', on === true);
    b.setAttribute('aria-checked', on === true ? 'true' : 'false');
  }

  function renderGroupInfo(force) {
    const g = currentGroup();
    if (!g) return;
    const peers = (lastStatus && lastStatus.peers) || [];
    const selfFp = String((lastStatus && lastStatus.selfFp) || '');
    const selfNick = g.roomNick || (cfg && cfg.peerNick) || '我';
    const name = groupName(g);
    const isLobby = !!g.lobby;
    /* 在线 = peers；离线 = 本机名册里见过、但此刻不在房的；
       待加入 = 发过邀请、还没在名册里出现过的。三组互斥，不会同一个人两行。 */
    const liveFps = new Set(peers.map((p) => String(p.fp)));
    const roster = (g.members || []).map((m) => m.fp);
    const offline = (g.members || []).filter((m) =>
      m.fp !== selfFp && !liveFps.has(String(m.fp)));
    const pending = (g.invited || []).filter((x) =>
      x.fp !== selfFp && !liveFps.has(String(x.fp)) && roster.indexOf(String(x.fp)) < 0);
    const memberTotal = 1 + peers.length + offline.length;
    const sig = JSON.stringify([
      g.roomId, g.alias, g.name, g.roomNick, g.lobby,
      selfFp, selfNick, selfProfile.av && selfProfile.av.k, selfProfile.av && selfProfile.av.v,
      peers.map((p) => [p.fp, p.nick, p.lost, p.av && p.av.k, p.av && p.av.v]),
      offline.map((m) => [m.fp, m.nick, m.at]),
      pending.map((x) => [x.fp, x.lastAt || x.at, x.delivered, x.fail])
    ]);
    if (!force && sig === giSig) return;
    /* 只在真的在输入框里打字时才跳过重画。
       以前把「按钮有焦点」也算进来：点完开关，按钮拿到焦点 → 这次重画被跳过，
       开关看起来没反应，退出重进才看到变化。 */
    const ae = document.activeElement;
    const typing = !!(ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA') &&
      $('giBody').contains(ae));
    if (!force && typing) return;
    giSig = sig;
    $('giBody').dataset.room = String(g.roomId || '');
    const members = '<div class="g-members">' +
      '<div class="gm" data-card-fp="' + esc(selfFp) + '" title="这是你">' +
      avatarHtml({ fp: selfFp || 'self', nick: selfNick, av: selfProfile.av }, 'on') +
      '<span>' + esc(selfNick) + '</span></div>' +
      peers.map((p) => '<div class="gm" data-card-fp="' + esc(p.fp) + '" title="' + esc(p.nick || '') + '">' +
        avatarHtml(p, p.lost ? 'lost' : 'on') + '<span>' + esc(p.nick || '') + '</span></div>').join('') +
      offline.map((m) => {
        const f = friendRows.find((q) => q.fp === m.fp) || {};
        const nick = f.display || m.nick || f.nick || '成员';
        const seen = m.at ? ('上次 ' + seenAgo(m.at) + '在线') : '现在不在线';
        return '<div class="gm offline" data-card-fp="' + esc(m.fp) + '" title="' + esc(seen) + '">' +
          avatarHtml({ fp: m.fp, nick: nick, av: f.av }, 'lost') +
          '<span>' + esc(nick) + '</span><i class="gm-tag">离线</i></div>';
      }).join('') +
      pending.map((x) => {
        const f = friendRows.find((q) => q.fp === x.fp) || {};
        const nick = f.display || f.nick || '好友';
        const st = inviteState(x);
        const when = Number(x.lastAt || x.at || 0);
        const tip = st.title + (when ? '（' + seenAgo(when) + '前）' : '') +
          '，点一下重新邀请，右键撤回';
        return '<div class="gm pending' + st.cls + '" data-pending-fp="' + esc(x.fp) + '"' +
          ' title="' + esc(tip) + '">' +
          avatarHtml({ fp: x.fp, nick: nick, av: f.av }, 'away') +
          '<span>' + esc(nick) + '</span><i class="gm-tag">' + esc(st.tag) + '</i>' +
          '<button class="gm-x" type="button" data-cancel-fp="' + esc(x.fp) + '"' +
          ' title="撤回邀请" aria-label="撤回邀请">×</button></div>';
      }).join('') +
      '<div class="gm add" data-invite="1" title="邀请好友进群">＋</div>' +
      '</div>';

    $('giBody').innerHTML =
      '<div class="g-hero"><div class="g-big">' + esc(isLobby ? '厅' : (firstGrapheme(name) || '群')) + '</div>' +
      '<div><b>' + esc(name) + '</b><small>' +
      (isLobby
        ? (peers.length + 1) + '/' + (g.maxPeople || 16) + ' 人在线 · 公共频道，所有人可进'
        : memberTotal + ' 位成员 · ' + (peers.length + 1) + ' 人在线' +
          (pending.length ? ' · ' + pending.length + ' 人待加入' : '')) +
      '</small></div></div>' +
      members +
      (isLobby ? '' :
        '<div class="info-row static"><span class="k">群聊名称</span>' +
        '<input class="gi-input" id="giName" maxlength="16" value="' + esc(g.alias || g.name || '') + '" placeholder="给这个群起个名字">' +
        '</div>') +
      '<div class="info-row static"><span class="k">群邀请码</span>' +
      '<span class="v" style="font-family:ui-monospace,Consolas,monospace">' + esc(g.invite || '未保存') + '</span>' +
      '<button class="btn ghost" id="giCopy" type="button" style="height:26px;font-size:11px">复制</button>' +
      '</div>' +
      /* 大厅也能免打扰：公共频道更需要，之前把它排除在外，点了也没反应 */
      '<div class="info-row static" data-toggle="mute"><span class="k">消息免打扰</span>' +
      '<button class="sw' + (g.muted ? ' on' : '') + '" id="giMute" role="switch" aria-checked="' + (g.muted ? 'true' : 'false') + '"></button>' +
      '</div>' +
      '<div class="info-row static" data-toggle="persist"><span class="k">保存聊天记录</span>' +
      '<button class="sw' + (roomPersist ? ' on' : '') + '" id="giPersist" role="switch" aria-checked="' + (roomPersist ? 'true' : 'false') + '"></button>' +
      '</div>' +
      (isLobby ? '' :
        '<div class="info-row static"><span class="k">我在本群的昵称</span>' +
        '<input class="gi-input" id="giNick" maxlength="24" value="' + esc(g.roomNick || '') + '" placeholder="' + esc((cfg && cfg.peerNick) || '用我的昵称') + '">' +
        '</div>') +
      '<div class="info-row" id="giLook"><span class="k">聊天背景 / 气泡</span><span class="v">按这个群单独设置</span><span class="chev">›</span></div>' +
      '<div class="info-row static" style="border-bottom:0;padding-top:12px">' +
      '<button class="btn ghost wide" id="giClear" type="button">清空聊天记录</button></div>' +
      '<div class="info-row static" style="border-bottom:0">' +
      '<button class="btn wide" id="giLeave" type="button" style="color:#e08a8a">退出群聊</button></div>';
  }

  /* 撤回一条邀请：右键菜单和右上角小叉都走这里 */
  async function cancelInvite(fp) {
    const g = currentGroup();
    if (!g || !fp) return;
    const r = await cmd('groups-invite-cancel', { roomId: g.roomId, fp: fp });
    await loadGroups();
    giSig = '';
    renderGroupInfo(true);
    chatToast(r && r.ok ? '已撤回邀请' : '这条邀请已经不在了', r && r.ok ? 'ok' : 'bad');
  }

  $('giBack').addEventListener('click', closeGroupInfo);
  /* 右键「待加入 / 已过期」：给一个明确的菜单。
     只靠右键直接撤回太隐蔽，用户根本不知道能点。 */
  $('giBody').addEventListener('contextmenu', (e) => {
    const pend = e.target.closest('[data-pending-fp]');
    if (!pend) return;
    e.preventDefault();
    const fp = pend.dataset.pendingFp;
    openMsgMenu(e.clientX, e.clientY, [
      { act: 'invite-again', label: '重新邀请' },
      { act: 'invite-cancel', label: '撤回邀请', danger: true, sep: true }
    ], { pendingFp: fp });
  });

  $('giBody').addEventListener('click', async (e) => {
    const x = e.target.closest('[data-cancel-fp]');
    if (x) { e.stopPropagation(); await cancelInvite(x.dataset.cancelFp); return; }
    const pend = e.target.closest('[data-pending-fp]');
    if (pend) { await resendInvite(pend.dataset.pendingFp); return; }
    if (e.target.closest('[data-invite]')) { closeGroupInfo(); openInviteFriends(); return; }
    const gm = e.target.closest('[data-card-fp]');
    if (gm) { openCard(gm.dataset.cardFp); return; }
    if (e.target.closest('#giCopy')) {
      const g = currentGroup();
      if (!g || !g.invite) { toast('这个群没有保存邀请码', 'bad'); return; }
      const r = await cmd('copyInvite', { text: g.invite });
      toast(r && r.ok ? '邀请码已复制' : '复制失败', r && r.ok ? 'ok' : 'bad');
      return;
    }
    /* 整行都能点，不用精确戳中那个小圆点。
       只改这个按钮的 class，不重画抽屉 —— 重画会把 CSS 过渡打断，
       看起来就是「啪一下跳过去」的两帧动画。 */
    if (e.target.closest('[data-toggle="mute"]')) {
      const g = currentGroup();
      if (!g) return;
      const r = await cmd('groups-mute', { roomId: g.roomId, on: !g.muted });
      if (!r || !r.ok) { toast((r && r.reason) || '免打扰没保存成功', 'bad'); return; }
      g.muted = r.muted === true;
      paintSwitch('giMute', g.muted);
      groupSig = '';
      renderSideGroups();
      return;
    }
    if (e.target.closest('[data-toggle="persist"]')) {
      const r = await cmd('chat-log-pref', { roomId: (currentGroup() || {}).roomId || '', on: !roomPersist });
      if (!r || !r.ok) { toast((r && r.reason) || '保存设置失败', 'bad'); return; }
      roomPersist = r.on === true;
      paintSwitch('giPersist', roomPersist);
      toast(roomPersist ? '已开启：这个群的聊天会保存在本机' : '已关闭保存，旧记录还在');
      return;
    }
    if (e.target.closest('#giLook')) {
      closeGroupInfo();
      /* 直接进外观页：记录/清空已经在抽屉里，不在这里重复一遍 */
      openConvMenu($('chatMore'), 'room', 'look');
      return;
    }
    if (e.target.closest('#giClear')) {
      const g = currentGroup();
      const ok = await askConfirm('清空聊天记录',
        '清空「' + groupName(g) + '」保存在本机的记录？此操作不可撤销，群里的其他人不受影响。');
      if (!ok) return;
      const r = await cmd('chat-log-clear', { roomId: (currentGroup() || {}).roomId || '' });
      if (r && r.ok) {
        lastChatKey = '';
        toast('已清空本地记录', 'ok');
        poll();
      }
      return;
    }
    if (e.target.closest('#giLeave')) {
      const g = currentGroup();
      const isLobby = !!(g && g.lobby);
      const ok = await askConfirm(isLobby ? '退出大厅' : '退出群聊',
        isLobby
          ? '退出大厅？屏幕上的聊天会清掉；下次启动如果开着「先进大厅」还会自动进来。'
          : '退出「' + groupName(g) + '」并从群列表移除？聊天记录如果开着保存会留在本机，下次要进需要邀请码。');
      if (!ok) return;
      await cmd('leave');
      if (!isLobby) await cmd('groups-remove', { roomId: (currentGroup() || {}).roomId || '' });
      closeGroupInfo();
      groupBrowsing = '';
      groupActive = '';
      groupSig = '';
      await loadGroups();
      toast('已退出群聊');
      poll();
    }
  });
  /* 回车即保存：输入框没有保存按钮，不给个快捷键会以为改完就生效了 */
  $('giBody').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.target.id === 'giName' || e.target.id === 'giNick')) {
      e.preventDefault();
      e.target.blur();
    }
  });
  $('giBody').addEventListener('change', async (e) => {
    const t = e.target;
    if (t.id === 'giName') {
      const v = String(t.value || '').trim();
      const g = currentGroup() || {};
      const r = await cmd('groups-rename', { roomId: g.roomId || '', alias: v });
      if (!r || !r.ok) { toast((r && r.reason) || '群名没保存成功', 'bad'); return; }
      toast('群名已改', 'ok');
      await loadGroups();
      giSig = '';
      renderGroupInfo(true);
      return;
    }
    if (t.id === 'giNick') {
      const v = String(t.value || '').trim();
      const g = currentGroup() || {};
      const r = await cmd('groups-nick', { roomId: g.roomId || '', nick: v });
      if (!r || !r.ok) { toast((r && r.reason) || '昵称没保存成功', 'bad'); return; }
      toast(v ? '本群昵称已改，重进这个群后生效' : '已改回用全局昵称，重进这个群后生效', 'ok');
      await loadGroups();
      return;
    }
  });

  /* 群行的单击 / 双击：单击只切浏览，双击才连。
     注意：单击不能立刻重绘列表 —— 第一下就把 <div> 换掉的话，第二下落在
     新节点上，浏览器不会派发 dblclick，双击就永远进不去（真实鼠标才复现）。
     所以单击延后 230ms 执行，双击一到就取消它。 */
  async function joinGroupRow(roomId) {
    if (joiningRoom === roomId) return false;
    joiningRoom = roomId;
    groupBrowsing = roomId;
    groupSig = '';
    renderSideGroups();
    renderChatHead();
    try {
      const r = await cmd('groups-join', { roomId: roomId });
      if (!r || !r.ok) { toast((r && r.reason) || '加入失败', 'bad'); return false; }
      /* 换群了：上一条引用属于上一个群，不能带过去 */
      clearQuote(false);
      waitJoin();
      poll();
      return true;
    } finally {
      joiningRoom = '';
    }
  }

  function browseGroup(roomId) {
    groupBrowsing = roomId;
    groupSig = '';
    renderSideGroups();
    renderChatHead();
    const g = groupRows.find((x) => x.roomId === roomId);
    const liveId = groupActive || String((lastStatus && lastStatus.roomId) || '');
    const live = !!(g && g.roomId === liveId && lastStatus && lastStatus.joined);
    if (live) showTab('chat');
    else if (g) { showTab('chat'); loadBrowse(g.roomId); }
    /* 立刻切视图，不等下一轮 900ms 轮询：单击要马上有反应 */
    if (lastStatus) { renderStatus(lastStatus); renderMembers(lastStatus); }
  }

  $('sideGroups').addEventListener('click', (e) => {
    const row = e.target.closest('[data-group]');
    if (!row) return;
    const roomId = row.dataset.group;
    const g = groupRows.find((x) => x.roomId === roomId);
    const liveId = groupActive || String((lastStatus && lastStatus.roomId) || '');
    const live = !!(g && g.roomId === liveId && lastStatus && lastStatus.joined);
    /* 大厅是公共入口：单击直接进去（从别的群回大厅也是一步），
       不需要等双击判定 —— 它没有“只浏览本地记录”的意义。 */
    if (g && g.lobby) {
      clearTimeout(groupClickTimer);
      groupClickTimer = 0;
      if (live) showTab('chat');
      else joinGroupRow(roomId);
      return;
    }
    clearTimeout(groupClickTimer);
    groupClickTimer = setTimeout(() => {
      groupClickTimer = 0;
      browseGroup(roomId);
    }, 230);
  });

  $('sideGroups').addEventListener('dblclick', async (e) => {
    const row = e.target.closest('[data-group]');
    if (!row) return;
    clearTimeout(groupClickTimer);
    groupClickTimer = 0;
    const roomId = row.dataset.group;
    const liveId = groupActive || String((lastStatus && lastStatus.roomId) || '');
    if (roomId === liveId && lastStatus && lastStatus.joined) { showTab('chat'); return; }
    await joinGroupRow(roomId);
  });

  /* 发起群聊：先填名字、勾好友，再建房 + 发邀请。
     微信是「先选人 → 建群 → 改名」，这里把名字提前，少一次往返。 */
  function openNewGroup() {
    const rows = friendRows.filter((f) => f.state === 'accepted');
    if (!rows.length) {
      toast('先加好友，才能拉人进群', 'bad');
      return;
    }
    $('ngName').value = '';
    $('ngFriends').innerHTML = rows.map((f) => {
      const nick = f.display || f.nick || '好友';
      const sub = f.online ? '在线' : ('离线' + (f.lastSeenText ? ' · ' + f.lastSeenText + '在线' : ''));
      return '<label class="ng-row">' +
        '<input type="checkbox" data-ng-fp="' + esc(f.fp) + '">' +
        avatarHtml({ fp: f.fp, nick: nick, av: f.av }, f.online ? 'on' : '') +
        '<span class="ng-body"><span class="ng-name">' + esc(nick) + '</span>' +
        '<span class="ng-sub">' + esc(sub) + '</span></span></label>';
    }).join('');
    $('ngCount').textContent = '0';
    $('newGroupMask').hidden = false;
    setTimeout(() => { try { $('ngName').focus(); } catch (e) {} }, 60);
  }

  function closeNewGroup() {
    $('newGroupMask').hidden = true;
    $('ngFriends').innerHTML = '';
  }

  async function createGroupFromWizard() {
    const picked = Array.from(document.querySelectorAll('#ngFriends input:checked'))
      .map((x) => x.dataset.ngFp);
    if (!picked.length) { toast('至少勾一位好友', 'bad'); return; }
    const typed = $('ngName').value.trim();
    const names = picked.map((fp) => {
      const f = friendRows.find((x) => x.fp === fp);
      return (f && (f.display || f.nick)) || '好友';
    });
    const def = typed || ('我、' + names.slice(0, 2).join('、') +
      (names.length > 2 ? '等 ' + names.length + ' 人' : ''));
    $('ngCreate').disabled = true;
    try {
      const r = await createRoom({ silent: true });
      if (!r || !r.ok) { toast('创建失败：' + joinErrText(r), 'bad'); return; }
      await cmd('groups-rename', { roomId: r.roomId, alias: def });
      let sent = 0;
      for (const fp of picked) {
        const ir = await cmd('friends-invite-group', {
          fp: fp, invite: r.invite, roomId: r.roomId, name: def
        });
        if (ir && ir.ok) sent++;
      }
      if (sent) await cmd('groups-invite-mark', { roomId: r.roomId, fps: picked });
      closeNewGroup();
      await loadGroups();
      toast('已创建「' + def + '」，邀请已发给 ' + sent + ' 位好友', 'ok');
      poll();
    } finally {
      $('ngCreate').disabled = false;
    }
  }

  /* 群聊标题上的 ＋：先问「新建还是加入」。
     加入原来只出现在「还没进任何群」的引导页上，一旦进过大厅就再也找不到入口。 */
  function openGroupPick() {
    $('gpJoinBox').hidden = true;
    $('gpGo').hidden = true;
    $('gpCode').value = '';
    $('groupPickMask').hidden = false;
  }

  function closeGroupPick() {
    $('groupPickMask').hidden = true;
    $('gpCode').value = '';
  }

  $('btnNewGroup').addEventListener('click', openGroupPick);
  $('gpClose').addEventListener('click', closeGroupPick);
  $('groupPickMask').addEventListener('click', (e) => {
    if (e.target === $('groupPickMask')) closeGroupPick();
  });
  $('gpNew').addEventListener('click', () => { closeGroupPick(); openNewGroup(); });
  $('gpJoin').addEventListener('click', () => {
    $('gpJoinBox').hidden = false;
    $('gpGo').hidden = false;
    setTimeout(() => { try { $('gpCode').focus(); } catch (e) {} }, 50);
  });
  $('gpGo').addEventListener('click', async () => {
    const code = $('gpCode').value.trim();
    if (!code) { toast('先粘贴邀请码', 'bad'); return; }
    $('gpGo').disabled = true;
    try {
      const r = await joinByInvite(code);
      if (r && r.ok) {
        closeGroupPick();
        showTab('chat');
      } else if (r && r.reason === 'busy') {
        toast('正在连接，稍等一下', 'bad');
      } else if (r) {
        /* 已经在房里时引导页是隐藏的，toast 只会写进设置页那个看不见的 savebar；
           这里补一条聊天页可见的提示，否则「加入群聊」失败看起来就是没反应。 */
        const text = joinErrText(r);
        toast(text, 'bad');
        if (lastJoined) chatToast(text, 'bad');
      }
    } finally {
      $('gpGo').disabled = false;
    }
  });
  $('gpCode').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); $('gpGo').click(); }
  });
  $('ngClose').addEventListener('click', closeNewGroup);
  $('ngCreate').addEventListener('click', createGroupFromWizard);
  $('ngFriends').addEventListener('change', () => {
    $('ngCount').textContent = String(document.querySelectorAll('#ngFriends input:checked').length);
  });
  $('newGroupMask').addEventListener('click', (e) => { if (e.target === $('newGroupMask')) closeNewGroup(); });

  /* 聊天信息里的 ＋：从好友里挑人。和建群向导共用 .ng-row 样式，
     但这里不建群，只发邀请。 */
  function openInviteFriends() {
    const g = currentGroup();
    if (!g) { toast('先进入一个群，再邀请好友', 'bad'); return; }
    const inRoom = new Set((((lastStatus && lastStatus.peers) || [])).map((p) => String(p.fp)));
    const invitedMap = new Map(((g.invited || [])).map((x) => [String(x.fp), x]));
    const rows = friendRows.filter((f) => f.state === 'accepted' && !inRoom.has(String(f.fp)));
    if (!rows.length) { toast('好友都已经在这个群里了', 'bad'); return; }
    /* 已邀请过的不再禁用：勾上再发一次就是重发，同时刷新计时。
       以前的实现直接 disabled，用户想重发都没有入口。 */
    $('ifFriends').innerHTML = rows.map((f) => {
      const nick = f.display || f.nick || '好友';
      const rec = invitedMap.get(String(f.fp));
      const sub = rec
        ? (inviteState(rec).tag + ' · 勾选可重发')
        : (f.online ? '在线' : ('离线' + (f.lastSeenText ? ' · ' + f.lastSeenText + '在线' : '')));
      return '<label class="ng-row">' +
        '<input type="checkbox" data-if-fp="' + esc(f.fp) + '">' +
        avatarHtml({ fp: f.fp, nick: nick, av: f.av }, f.online ? 'on' : '') +
        '<span class="ng-body"><span class="ng-name">' + esc(nick) + '</span>' +
        '<span class="ng-sub">' + esc(sub) + '</span></span></label>';
    }).join('');
    $('ifCount').textContent = '0';
    $('ifSub').textContent = '邀请会直接发到他们的好友通道，对方会自动进群';
    $('inviteFriendsMask').hidden = false;
  }

  function closeInviteFriends() {
    $('inviteFriendsMask').hidden = true;
    $('ifFriends').innerHTML = '';
  }

  async function sendInviteFriends() {
    const g = currentGroup();
    if (!g) return;
    const picked = Array.from(document.querySelectorAll('#ifFriends input:checked'))
      .map((x) => x.dataset.ifFp);
    if (!picked.length) { toast('至少勾一位好友', 'bad'); return; }
    $('ifSend').disabled = true;
    try {
      let sent = 0;
      for (const fp of picked) {
        const r = await cmd('friends-invite-group', {
          fp: fp, invite: g.invite || (cfg && cfg.peerLastRoom) || '',
          roomId: g.roomId, name: groupName(g)
        });
        if (r && r.ok) sent++;
      }
      if (sent) await cmd('groups-invite-mark', { roomId: g.roomId, fps: picked });
      closeInviteFriends();
      await loadGroups();
      giSig = '';
      if (!$('groupInfo').hidden) renderGroupInfo(true);
      toast(sent ? ('邀请已发给 ' + sent + ' 位好友，等他们进来') : '邀请没发出去，检查一下好友连接', sent ? 'ok' : 'bad');
    } finally {
      $('ifSend').disabled = false;
    }
  }

  $('ifClose').addEventListener('click', closeInviteFriends);

  /* ---------------- 发名片 ----------------
   * 微信那套：在会话里点「名片」，选一位好友，把他的名片作为一条消息发出去。
   * 自己这边也能看到那张卡（本地回显），点开就是资料卡。 */
  let cardPickTo = 'room';

  function cardOf(fp) {
    const f = friendRows.find((x) => x.fp === fp) || {};
    return {
      fp: fp,
      nick: f.display || f.alias || f.nick || '好友',
      bio: f.bio || '',
      tags: Array.isArray(f.tags) ? f.tags.slice(0, 5) : [],
      av: f.av || null,
      pub: f.pub || ''
    };
  }

  function openCardPick(to) {
    cardPickTo = to === 'dm' ? 'dm' : 'room';
    if (cardPickTo === 'dm' && !dmFp) { toast('先打开一个私聊', 'bad'); return; }
    const rows = friendRows.filter((f) => f.state === 'accepted');
    if (!rows.length) { toast('先加好友，才能发名片', 'bad'); return; }
    $('cpFriends').innerHTML = rows.map((f) => {
      const nick = f.display || f.alias || f.nick || '好友';
      const sub = f.online ? '在线' : (f.lastSeenText ? f.lastSeenText + '在线' : '离线');
      return '<div class="ng-row cm-row" data-cp-fp="' + esc(f.fp) + '">' +
        avatarHtml({ fp: f.fp, nick: nick, av: f.av }, f.online ? 'on' : '') +
        '<span class="ng-body"><span class="ng-name">' + esc(nick) + '</span>' +
        '<span class="ng-sub">' + esc(sub) + '</span></span></div>';
    }).join('');
    $('cpSub').textContent = cardPickTo === 'dm'
      ? '选一位好友，把他的名片发到当前私聊'
      : '选一位好友，把他的名片发到当前群聊';
    $('cardPickMask').hidden = false;
  }

  function closeCardPick() {
    $('cardPickMask').hidden = true;
    $('cpFriends').innerHTML = '';
  }

  async function sendCardOf(fp) {
    const card = cardOf(fp);
    if (!card.fp) return;
    /* 正文写「[名片] 昵称」：老版本收到只显示这一行，不会变成空消息 */
    const text = '[名片] ' + card.nick;
    if (cardPickTo === 'dm') {
      if (!dmFp) return;
      const r = await cmd('dm-send', { fp: dmFp, text: text, card: card });
      if (!r || !r.ok) { toast((r && r.reason) || '名片没发出去', 'bad'); return; }
      closeCardPick();
      refreshDm();
      setTimeout(refreshDm, 400);
      toast('名片已发出', 'ok');
      return;
    }
    const r = await cmd('say', { text: text, card: card });
    if (!r || !r.ok) { toast((r && r.reason) || '名片没发出去', 'bad'); return; }
    closeCardPick();
    setTimeout(poll, 250);
    toast('名片已发出', 'ok');
  }

  $('cpClose').addEventListener('click', closeCardPick);
  $('cardPickMask').addEventListener('click', (e) => {
    if (e.target === $('cardPickMask')) closeCardPick();
  });
  $('cpFriends').addEventListener('click', (e) => {
    const row = e.target.closest('[data-cp-fp]');
    if (row) sendCardOf(row.dataset.cpFp);
  });
  $('ifSend').addEventListener('click', sendInviteFriends);
  $('ifFriends').addEventListener('change', () => {
    $('ifCount').textContent = String(document.querySelectorAll('#ifFriends input:checked').length);
  });
  $('inviteFriendsMask').addEventListener('click', (e) => {
    if (e.target === $('inviteFriendsMask')) closeInviteFriends();
  });

  $('railMe').addEventListener('click', openMyCard);

  /* ---------------- 名片 / 资料卡 ---------------- */
  function closeCard() {
    $('cardMask').hidden = true;
    $('cardPop').innerHTML = '';
    cardFp = '';
  }

  let cardFp = '';

  function cardPerson(fp) {
    if (fp && fp === String((lastStatus && lastStatus.selfFp) || '')) {
      return {
        fp: fp, nick: (cfg && cfg.peerNick) || '我', self: true,
        bio: (cfg && cfg.peerBio) || '', tags: myTags(), av: selfProfile.av,
        online: true
      };
    }
    const p = ((lastStatus && lastStatus.peers) || []).find((x) => x.fp === fp);
    if (p) {
      /* 能在成员表里就说明这条连接是活的；suspect 才是「暂时没响应」。
         不补这个字段，资料卡会把同房的人写成「离线」。 */
      return Object.assign({}, p, {
        self: false,
        online: !p.lost && p.state !== 'suspect',
        friend: isFriend(fp)
      });
    }
    const f = friendRows.find((x) => x.fp === fp) || friendData.find((x) => x.fp === fp);
    if (f) {
      return {
        fp: f.fp, nick: f.display || f.alias || f.nick, realNick: f.nick,
        alias: f.alias || '', bio: f.bio || '', tags: f.tags || [], av: f.av || null,
        online: !!f.online, friend: f.state === 'accepted', pinned: !!f.pinAt,
        pub: f.pub || ''
      };
    }
    /* 名片里见过、但既不是好友也不在房间里：用名片本身的信息开一张只读卡，
       底下给「添加好友」。不然转发来的名片点开只有一句「资料没同步」。 */
    const fc = foreignCards.get(String(fp || ''));
    if (fc) {
      return {
        fp: fc.fp, nick: fc.nick, bio: fc.bio || '', tags: fc.tags || [],
        av: fc.av || null, online: false, friend: false, foreign: true, pub: fc.pub || ''
      };
    }
    return null;
  }

  function openCard(fp) {
    const p = cardPerson(fp);
    if (!p) { toast('这个人的资料还没同步过来', 'bad'); return; }
    if (p.self || (fp && fp === String((lastStatus && lastStatus.selfFp) || ''))) { openMyCard(); return; }
    cardFp = fp;
    const isFriend = !!p.friend;
    const common = (p.tags || []).filter((t) => myTags().indexOf(t) >= 0).slice(0, 2);
    $('cardPop').innerHTML =
      '<button class="icon close" id="cardClose" type="button" title="关闭">×</button>' +
      '<div class="ava-wrap"><div class="ava-68" style="--av-h:' + hueOf(fp) + '">' +
      avatarInner(p, firstGrapheme(p.nick || '友')) + '</div></div>' +
      '<h3>' + esc(p.alias || p.nick || '朋友') + '</h3>' +
      '<div class="sub">' + (p.alias
        ? esc('昵称：' + (p.realNick || p.nick))
        : (p.foreign ? '好友分享的名片' : (p.online ? '在线' : '离线'))) + '</div>' +
      (p.bio ? '<p class="bio">' + esc(p.bio) + '</p>' : '') +
      (p.tags && p.tags.length ? '<div class="tags">' + p.tags.map((t) => '<span class="tag">#' + esc(t) + '</span>').join('') + '</div>' : '') +
      (common.length ? '<div class="meta">你们都喜欢 ' + common.map((t) => '#' + esc(t)).join(' ') + '</div>' : '') +
      '<div class="meta">' + (isFriend ? '好友' : '还没加好友') + (p.pinned ? ' · 已置顶' : '') + '</div>' +
      '<div class="acts">' +
      '<button class="btn ghost" id="cardPat" type="button">互动</button>' +
      (isFriend
        ? '<button class="btn primary" id="cardDm" type="button">发消息</button>'
        : '<button class="btn primary" id="cardAdd" type="button">添加好友</button>') +
      '</div>' +
      (isFriend
        ? '<div class="acts" style="margin-top:8px;flex-wrap:wrap">' +
          '<button class="btn ghost" id="cardAlias" type="button">备注</button>' +
          '<button class="btn ghost" id="cardPin" type="button">' + (p.pinned ? '取消置顶' : '置顶') + '</button>' +
          '<button class="btn ghost" id="cardReco" type="button">推荐</button>' +
          '<button class="btn ghost" id="cardDel" type="button">删除</button>' +
          '</div>'
        : '');
    $('cardMask').hidden = false;
  }

  $('cardPop').addEventListener('click', async (e) => {
    if (e.target.closest('#cardClose')) { closeCard(); return; }
    if (e.target.closest('#cardPat')) {
      selectedFp = cardFp;
      closeCard();
      showTab('play');
      paintSelection();
      return;
    }
    if (e.target.closest('#cardDm')) { closeCard(); openDm(cardFp); return; }
    if (e.target.closest('#cardAdd')) {
      const fc = foreignCards.get(String(cardFp || '')) || {};
      /* 名片带了公钥：不必同房也能发申请；没带就退回老规矩 */
      const r = await cmd('friends-add', { fp: cardFp, pub: fc.pub || '', nick: fc.nick || '' });
      toast(r && r.ok ? '好友申请已发出' : ((r && r.reason) || '申请失败'), r && r.ok ? 'ok' : 'bad');
      closeCard();
      return;
    }
    if (e.target.closest('#cardAlias')) {
      if ($('cardAliasInput')) { $('cardAliasInput').focus(); return; }
      const person = cardPerson(cardFp);
      $('cardPop').insertAdjacentHTML('beforeend',
        '<div class="field"><label>备注（留空恢复昵称，最多 12 字）</label>' +
        '<input id="cardAliasInput" maxlength="12" value="' + esc((person && person.alias) || '') + '"></div>');
      const inp = $('cardAliasInput');
      inp.focus();
      inp.addEventListener('change', async () => {
        const r = await cmd('friends-alias', { fp: cardFp, alias: String(inp.value || '').trim() });
        if (r && r.ok) { toast('备注已保存', 'ok'); closeCard(); poll(); }
        else toast((r && r.reason) || '保存失败', 'bad');
      });
      return;
    }
    if (e.target.closest('#cardPin')) {
      const person = cardPerson(cardFp);
      const r = await cmd('friends-pin', { fp: cardFp, on: !(person && person.pinned) });
      if (r && r.ok) { toast(r.pinAt ? '已置顶' : '已取消置顶', 'ok'); closeCard(); poll(); }
      return;
    }
    if (e.target.closest('#cardReco')) {
      const others = friendRows.filter((f) => f.fp !== cardFp && f.state === 'accepted');
      if (!others.length) { toast('还没有其他好友可以推荐', 'bad'); return; }
      const list = others.slice(0, 5).map((f, i) =>
        '<button class="btn ghost wide" data-reco-to="' + esc(f.fp) + '" style="margin-top:6px">' +
        esc(f.display || f.nick) + '</button>').join('');
      $('cardPop').insertAdjacentHTML('beforeend',
        '<div class="field"><label>推荐给谁</label>' + list + '</div>');
      return;
    }
    const reco = e.target.closest('[data-reco-to]');
    if (reco) {
      const r = await cmd('friends-reco', { fp: cardFp, to: reco.dataset.recoTo });
      toast(r && r.ok ? '名片已推荐' : ((r && r.reason) || '推荐失败'), r && r.ok ? 'ok' : 'bad');
      closeCard();
      return;
    }
    if (e.target.closest('#cardDel')) {
      const person = cardPerson(cardFp);
      const ok = await askConfirm('删除好友',
        '删除 ' + ((person && person.nick) || 'TA') + '？私聊会停止，对方会收到解除通知。');
      if (!ok) return;
      const r = await cmd('friends-remove', { fp: cardFp });
      if (r && r.ok) { toast('已删除好友', 'ok'); closeCard(); poll(); }
    }
  });

  /* 头像改完要立刻反映到「我」出现过的三个地方：竖栏、成员列表、聊天消息。
     只改名片的话，用户会以为没生效。 */
  function refreshSelfAvatar() {
    const selfFp = String((lastStatus && lastStatus.selfFp) || '');
    if (selfFp && !selfProfile.data) avatarMap.delete(selfFp);
    if (selfFp && selfProfile.data) avatarMap.set(selfFp, selfProfile.data);
    paintRailAvatar();
    if (lastStatus) {
      lastMembersKey = '';
      renderMembers(lastStatus);
      renderChat(lastStatus);
    }
  }

  async function pickMyAvatar() {
    const r = await cmd('avatar-pick');
    if (!r || !r.ok) {
      if (r && r.reason !== 'canceled') toast((r && r.reason) || '换头像失败', 'bad');
      return;
    }
    selfProfile = { av: r.av || null, data: r.data || '' };
    refreshSelfAvatar();
    openMyCard();
    toast('头像已换', 'ok');
  }

  function openMyCard() {
    const nick = (cfg && cfg.peerNick) || '';
    const bio = (cfg && cfg.peerBio) || '';
    const tags = myTags();
    $('cardPop').innerHTML =
      '<button class="icon close" id="cardClose" type="button" title="关闭">×</button>' +
      '<div class="ava-wrap"><div class="ava-68" id="myAva">' +
      (selfProfile.data ? '<img src="' + selfProfile.data + '" alt="">'
        : (selfProfile.av && selfProfile.av.k === 'preset' ? AVATAR_ICONS[selfProfile.av.i]
          : esc(firstGrapheme(nick || '我')))) +
      '</div><button class="cam" id="myAvaPick" type="button" title="从照片选择">📷</button></div>' +
      '<h3>我的名片</h3>' +
      '<div class="sub">别人看到的就是这些</div>' +
      '<div class="field"><label>昵称</label><input id="myNick" maxlength="24" value="' + esc(nick) + '"></div>' +
      '<div class="field"><label>个性签名（最多 40 字）</label><input id="myBio" maxlength="40" value="' + esc(bio) + '"></div>' +
      '<div class="field"><label>我的标签（最多 5 个）</label><div class="tag-edit" id="myTags">' +
      TAG_PRESETS.map((t) => '<span class="tag' + (tags.indexOf(t) >= 0 ? ' on' : '') + '" data-tag="' + esc(t) + '">' + esc(t) + '</span>').join('') +
      '<span class="tag custom" id="myTagAdd">＋ 自定义</span></div></div>' +
      '<div class="field"><label>我的留言（木牌）</label><input id="myNoteInput" maxlength="24" value="' + esc((cfg && cfg.peerNote) || '') + '"></div>' +
      '<div class="field"><label>预设头像</label><div class="presets" id="myPresets">' +
      Object.keys(AVATAR_ICONS).map((k) => '<button class="preset' +
        (selfProfile.av && selfProfile.av.k === 'preset' && selfProfile.av.i === k ? ' on' : '') +
        '" data-preset="' + k + '" type="button" title="' + k + '">' + AVATAR_ICONS[k] + '</button>').join('') +
      '</div></div>' +
      '<div class="acts"><button class="btn primary wide" id="mySave" type="button">保存</button></div>';
    cardFp = '';
    $('cardMask').hidden = false;
  }

  $('cardPop').addEventListener('click', async (e) => {
    if (e.target.closest('#cardClose')) { closeCard(); return; }
    if (e.target.closest('#myAvaPick') || e.target.closest('#myAva')) {
      await pickMyAvatar();
      return;
    }
    const preset = e.target.closest('[data-preset]');
    if (preset) {
      const r = await cmd('avatar-preset', { id: preset.dataset.preset });
      if (!r || !r.ok) { toast((r && r.reason) || '换头像失败', 'bad'); return; }
      selfProfile = { av: r.av || null, data: '' };
      refreshSelfAvatar();
      openMyCard();
      toast('头像已换', 'ok');
      return;
    }
    const tag = e.target.closest('[data-tag]');
    if (tag) {
      tag.classList.toggle('on');
      const on = Array.from(document.querySelectorAll('#myTags .tag.on')).map((x) => x.dataset.tag);
      if (on.length > 5) { tag.classList.remove('on'); toast('最多 5 个标签', 'bad'); }
      return;
    }
    if (e.target.closest('#myTagAdd')) {
      if ($('myTagInput')) { $('myTagInput').focus(); return; }
      const box = $('myTags');
      const el = document.createElement('input');
      el.id = 'myTagInput';
      el.maxLength = 8;
      el.placeholder = '自定义标签';
      el.style.cssText = 'width:88px;height:22px;font-size:11px;padding:0 7px;border-radius:999px';
      box.insertBefore(el, $('myTagAdd'));
      el.focus();
      const commit = () => {
        const t = String(el.value || '').trim().replace(/^#+/, '').slice(0, 8);
        el.remove();
        if (!t) return;
        if (Array.from(box.querySelectorAll('.tag.on')).length >= 5) { toast('最多 5 个标签', 'bad'); return; }
        if (Array.from(box.querySelectorAll('[data-tag]')).some((x) => x.dataset.tag === t)) return;
        const tag = document.createElement('span');
        tag.className = 'tag on';
        tag.dataset.tag = t;
        tag.textContent = t;
        box.insertBefore(tag, $('myTagAdd'));
      };
      el.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); commit(); }
        if (ev.key === 'Escape') { ev.preventDefault(); el.remove(); }
      });
      el.addEventListener('blur', commit);
      return;
    }
    if (e.target.closest('#mySave')) {
      const nick = $('myNick').value.trim();
      const bio = $('myBio').value.trim();
      const note = $('myNoteInput').value.trim();
      const tags = Array.from(document.querySelectorAll('#myTags .tag.on')).map((x) => x.dataset.tag).slice(0, 5);
      const patch = { peerNick: nick, peerBio: bio, peerNote: note, peerTags: tags.join('|') };
      const r = await cmd('set', patch, 8000);
      if (r && r.ok) {
        cfg = Object.assign({}, cfg, patch);
        renderMyNote();
        paintRailAvatar();
        toast('名片已保存', 'ok');
        closeCard();
        poll();
      } else toast('保存失败', 'bad');
    }
  });

  $('cardMask').addEventListener('click', (e) => { if (e.target === $('cardMask')) closeCard(); });

  $('chatMore').addEventListener('click', (e) => {
    e.stopPropagation();
    /* 进了群：⋯ 是「聊天信息」（群名/邀请码/免打扰/记录/退出）。
       还没进群：没有群信息可看，退回原来的聊天设置（外观 / 持久化）。 */
    /* 有房间号才谈得上「群信息」；刚启动 / 老渲染层只报了 joined 时，
       退回原来的聊天设置，别让三个点变成点了没反应。 */
    if (lastStatus && lastStatus.joined && lastStatus.roomId) openGroupInfo();
    else openConvMenu($('chatMore'), 'room');
  });
  $('dmMore').addEventListener('click', (e) => {
    e.stopPropagation();
    openConvMenu($('dmMore'), 'dm');
  });
  $('convMenu').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn || !convCtx) return;
    /* 换目录会重写 innerHTML，点击目标随即从 DOM 上摘掉；
       冒泡到 document 时 closest('#convMenu') 已经是 null，菜单会被当成
       「点了外面」直接关掉。这里截断，只让菜单自己处理。 */
    e.stopPropagation();
    const act = btn.dataset.act;
    const kind = convCtx.kind;
    const key = kind === 'dm' ? dmFp : 'room';

    /* 目录跳转：菜单留着，只换内容。返回按层级回上一级，不是一律回根 */
    if (act === 'pane') { renderConvMenu(btn.dataset.to); return; }
    if (act === 'back') {
      renderConvMenu({ skin: 'look', font: 'look', look: 'root', log: 'root' }[convCtx.pane] || 'root');
      return;
    }
    if (act === 'skin' || act === 'font') { renderConvMenu(act); return; }
    if (act === 'pick-skin' || act === 'pick-font') {
      const patch = act === 'pick-skin' ? { skin: btn.dataset.v } : { font: btn.dataset.v };
      await saveChatLook(key, patch);
      renderConvMenu(act === 'pick-skin' ? 'skin' : 'font');
      return;
    }

    $('convMenu').hidden = true;
    if (act === 'bg') { openBgPop(key, convAnchor); return; }
    if (kind === 'dm') {
      if (!dmFp) return;
      if (act === 'persist') {
        const on = !dmPersist;
        const r = await cmd('dm-pref', { fp: dmFp, on: on });
        if (r && r.ok) {
          dmPersist = r.on === true;
          chatToast(dmPersist ? '已开启：这段私聊会保存在本机' : '已关闭保存，旧记录还在');
        } else chatToast('保存设置失败，稍后再试', 'bad');
        return;
      }
      if (act === 'clear') {
        const ok = await askConfirm('清空私聊记录',
          '清空和 ' + ((dmInfo && dmInfo.nick) || 'TA') + ' 的本地聊天记录？此操作不可撤销，对方那边不受影响。');
        if (!ok) return;
        const r = await cmd('dm-clear', { fp: dmFp });
        if (r && r.ok) {
          dmMsgs = [];
          dmKey = '';
          dmIndex.clear();
          renderDm(true);
          refreshDmStatus();
          chatToast('已清空本地记录', 'ok');
        }
        return;
      }
      return;
    }
    const roomId = (lastStatus && lastStatus.roomId) || '';
    if (act === 'persist') {
      const on = !roomPersist;
      /* 房间号可能还没上报（刚启动 / 老渲染层）：照样发，主进程会用
         「上次的房间」补上。持久化是本地开关，不该拿连接状态当门槛。 */
      const r = await cmd('chat-log-pref', { roomId: roomId, on: on });
      if (r && r.ok) {
        roomPersist = r.on === true;
        if (r.roomId && lastStatus) lastStatus.roomId = r.roomId;
        chatToast(roomPersist
          ? (lastJoined ? '已开启：这个房间的聊天会保存在本机' : '已开启：下次进这个房间时开始保存')
          : '已关闭保存，旧记录还在');
      } else if (r && r.reason === 'no-room') {
        chatToast('还没有可保存的房间，先进一次房间', 'bad');
      } else chatToast('保存设置失败，稍后再试', 'bad');
      return;
    }
    if (act === 'clear') {
      const ok = await askConfirm('清空房间聊天记录', '清空这个房间的本地记录？对方和其他人不受影响，此操作不可撤销。');
      if (!ok) return;
      const r = await cmd('chat-log-clear', { roomId: roomId });
      if (r && r.ok) {
        if (r.roomId && lastStatus) lastStatus.roomId = r.roomId;
        lastChatKey = '';
        poll();
        chatToast('已清空本地记录', 'ok');
      } else if (r && r.reason === 'no-room') {
        chatToast('还没有可保存的房间', 'bad');
      } else {
        chatToast('清空失败，稍后再试', 'bad');
      }
    }
  });
  document.addEventListener('click', (e) => {
    if ($('convMenu').hidden) return;
    if (e.target.closest('#convMenu') || e.target.closest('#chatMore') ||
        e.target.closest('#dmMore') || e.target.closest('#groupInfo')) return;
    $('convMenu').hidden = true;
  });

  $('log').addEventListener('contextmenu', (e) => {
    const node = e.target.closest('.msg');
    if (!node || node.classList.contains('sys') || node.classList.contains('recalled')) return;
    const mid = node.dataset.mid || '';
    const m = mid ? msgIndex.get(mid) : null;
    if (!m) return;
    e.preventDefault();
    openMsgMenu(e.clientX, e.clientY, msgMenuItems(m), { mid: mid });
  });

  /* 私聊的右键菜单：和房间一致（播放/查看/下载/复制/撤回/删除） */
  $('dmLog').addEventListener('contextmenu', (e) => {
    const node = e.target.closest('.msg');
    if (!node || node.classList.contains('sys') || node.classList.contains('recalled')) return;
    const m = dmIndex.get(node.dataset.dmid || '');
    if (!m) return;
    e.preventDefault();
    openMsgMenu(e.clientX, e.clientY, msgMenuItems(m), { dm: true, mid: m.id });
  });

  $('msgMenu').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    const ctx = msgMenuCtx || {};
    const m = ctx.mid ? msgIndex.get(ctx.mid) : null;
    const imgId = ctx.imgId || (m && m.img && m.img.id) || '';
    closeMsgMenu();
    /* 群信息抽屉里的「待加入」行：这份菜单不是消息菜单 */
    if (ctx.pendingFp) {
      if (act === 'invite-again') resendInvite(ctx.pendingFp);
      else if (act === 'invite-cancel') cancelInvite(ctx.pendingFp);
      return;
    }
    if (act === 'quote') {
      const src = ctx.dm ? dmIndex.get(ctx.mid) : msgIndex.get(ctx.mid);
      if (src) startQuote(src, !!ctx.dm);
      return;
    }
    if (ctx.dm) {
      const d = ctx.mid ? dmIndex.get(ctx.mid) : null;
      if (act === 'play' && d && d.voice) { playVoice(d.voice.id); return; }
      if (act === 'open' && d && d.img) { openLightbox(d.img.id); return; }
      if (act === 'download' && d && d.img) { downloadImage(d.img.id); return; }
      if (act === 'copy' && d && d.text) {
        try {
          navigator.clipboard.writeText(d.text).then(
            () => chatToast('已复制', 'ok'),
            () => chatToast('复制失败，选中文字按 Ctrl+C', 'bad')
          );
        } catch (err) { chatToast('复制失败，选中文字按 Ctrl+C', 'bad'); }
        return;
      }
      if (act === 'recall' && ctx.mid) {
        cmd('dm-recall', { fp: dmFp, id: ctx.mid }).then((r) => {
          if (!r || !r.ok) {
            chatToast(r && r.reason === 'offline' ? 'TA 不在线，撤不回来'
              : (r && r.reason === 'late' ? '超过 2 分钟了' : '这条已经撤不回来了'), 'bad');
            return;
          }
          refreshDm();
        }).catch(() => chatToast('撤回失败，检查一下连接', 'bad'));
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

    /* 换房间就把「本地删除」清掉：上一间房的消息 id 不再有意义。
       用完整 roomId，别用 6 位显示名，否则两间房可能撞键。 */
    const room = String((st && (st.roomId || st.room)) || '');
    if (room && lastRoomKey && room !== lastRoomKey) {
      if (hiddenIds.size) {
        hiddenIds.clear();
        saveHidden();
      }
      /* 换房了：上一条引用属于上一间房，别带过去 */
      clearQuote(false);
    }
    if (room) lastRoomKey = room;

    /* 已删除的（本地隐藏 / 联机层标记）不参与渲染，也不参与「最后一条」判断 */
    const shown = chat.filter((m) => !(m && (m.hidden || (m.id && hiddenIds.has(String(m.id))))));
    const last = shown[shown.length - 1];
    /* 昵称以「当前」为准：对方改了名字，历史消息也跟着显示新名字。
       房间成员比好友列表更及时（改完名字会立刻重播 hello），
       两处都没有这个人（已经离开房间、也不是好友）才退回消息里的快照。 */
    const liveNick = new Map();
    const liveAva = new Map();
    for (const f of friendRows) {
      if (f && f.fp && f.nick) liveNick.set(String(f.fp), String(f.nick));
      if (f && f.fp && f.av) liveAva.set(String(f.fp), f.av);
    }
    for (const p of (st && st.peers) || []) {
      if (p && p.fp && p.nick) liveNick.set(String(p.fp), String(p.nick));
      if (p && p.fp && p.av) liveAva.set(String(p.fp), p.av);
    }
    const nameOf = (m) => (m.self ? '我' : (liveNick.get(String(m.fp || '')) || m.nick || ''));
    const selfAva = {
      fp: String((st && st.selfFp) || 'self'),
      nick: (cfg && cfg.peerNick) || '我', av: selfProfile.av
    };
    const avaOf = (m) => (m.self ? selfAva : {
      fp: m.fp, nick: nameOf(m), av: liveAva.get(String(m.fp || ''))
    });
    const nickKey = Array.from(liveNick).map(([fp, n]) => fp + ':' + n).join(',');
    const key = shown.length + '|' + shown.map((m) => (m.id || '') + (m.recalled ? 'R' : '')).join(',') +
      '|' + (last ? last.at + '|' + (last.text || '') + '|' + (last.img ? last.img.id : '') +
        '|' + (last.voice ? last.voice.id : '') : '') + '|' + nickKey +
      /* 过了零点「今天」要变成「昨天」：日期进 key，跨天自动重画一次 */
      '|' + chatTime.dayNo(Date.now());
    if (key === lastChatKey) return;
    lastChatKey = key;

    const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    const oldTop = log.scrollTop;
    msgIndex.clear();
    let html = '';
    let lastDay = 0;
    for (const m of shown) {
      const dk = chatTime.atMs(m.at) ? chatTime.dayNo(m.at) : 0;
      /* 跨天插一条分隔：一整段对话里「昨天 / 11月12日」一眼就能找到分界 */
      if (dk && dk !== lastDay) {
        lastDay = dk;
        html += '<div class="daysep"><span>' + esc(chatTime.dayLabel(m.at)) + '</span></div>';
      }
      if (m.sys) {
        html += '<div class="msg sys"><div class="bubble">' + esc(m.text) + '</div></div>';
        continue;
      }
      const stamp = chatTime.whenText(m.at);
      const who = esc(nameOf(m)) + (stamp ? ' · ' + stamp : '');
      if (m.recalled) {
        html += '<div class="msg sys recalled"><div class="bubble">' +
          (m.self ? '你撤回了一条消息' : esc(nameOf(m) || '对方') + ' 撤回了一条消息') +
          '</div></div>';
        continue;
      }
      if (m.id) msgIndex.set(String(m.id), m);
      const attrs = ' data-mid="' + esc(m.id || '') + '"' +
        (m.self ? ' data-self="1"' : '');
      if (m.voice) {
        html += '<div class="msg' + (m.self ? ' self' : '') + '"' + attrs + '>' +
          msgAvatar(avaOf(m)) +
          '<div class="msg-main"><div class="who">' + who + '</div>' +
          quoteRefHtml(m.quote) + voiceBubbleHtml(m) + '</div></div>';
        continue;
      }
      if (m.img) {
        /* 用记录的宽高先把位置占住：缩略图是异步取的，
           不预留高度的话，图一加载整段聊天会往上/下跳一次。 */
        const ar = (m.img.w > 0 && m.img.h > 0)
          ? ' style="aspect-ratio:' + Math.round(m.img.w) + '/' + Math.round(m.img.h) + '"'
          : '';
        html += '<div class="msg' + (m.self ? ' self' : '') + '"' + attrs + '>' +
          msgAvatar(avaOf(m)) +
          '<div class="msg-main"><div class="who">' + who + '</div>' +
          quoteRefHtml(m.quote) +
          '<div class="bubble media"><img class="thumb" data-img="' + esc(m.img.id) + '" alt="照片"' + ar + '></div>' +
          '</div></div>';
        continue;
      }
      const cls = 'msg' + (m.self ? ' self' : '') + (m.emoji ? ' emoji' : '');
      /* 名片消息：正文只是兜底，能画卡就画卡 */
      const bodyHtml = m.card
        ? cardBubbleHtml(m.card)
        : '<div class="bubble">' + esc(m.text) + '</div>';
      html += '<div class="' + cls + '"' + attrs + '>' +
        msgAvatar(avaOf(m)) +
        '<div class="msg-main"><div class="who">' + who + '</div>' +
        quoteRefHtml(m.quote) + bodyHtml + '</div></div>';
    }
    if (!shown.length) {
      html = '<div class="msg sys"><div class="bubble">' +
        (document.body.dataset.hasPeers === '1' ? '说句话试试' : '房间还空着，也可以先说两句') +
        '</div></div>';
    }
    log.innerHTML = html;
    if (nearBottom || shown.length <= 1) log.scrollTop = log.scrollHeight;
    else log.scrollTop = oldTop;
    syncLatest(log, $('chatLatest'));
    hydrateThumbs(log);
    if (last && last.sys && Date.now() - last.at < 4000) toast(last.text);
  }

  /* 告诉联机层「我现在是不是真的在看聊天」：
     聊天页可见 + 窗口有焦点才算。切到别的页签 / 切到别的软件都会继续记未读。
     每轮轮询都发一次，兼当心跳：面板被强杀后 4 秒，联机层自动恢复计数。 */
  function syncReading(force) {
    /* 私聊已读和房间已读是两套状态，必须各自更新。
       以前这一行在下面的提前 return 之后：没进房间 / 不在聊天页时，
       私聊的「我在看」永远发不出去，对方那边一直停在「已送达」。 */
    syncDmReading();
    const on = !!(lastJoined && !$('tab-chat').hidden && document.hasFocus());
    if (!on && !force && readingSent === false) return;
    readingSent = on;
    if (!api.peerCommand) return;
    /* 带上房间号：切房后才到的旧心跳不能把新房间的未读清零 */
    const roomId = (lastStatus && lastStatus.roomId) || '';
    api.peerCommand('chat-reading', { on: on, roomId: roomId }).catch(() => {});
  }
  window.addEventListener('focus', () => syncReading(true));
  window.addEventListener('blur', () => syncReading(true));
  document.addEventListener('visibilitychange', () => syncReading(true));
  window.addEventListener('beforeunload', () => {
    try { api.peerCommand('chat-reading', { on: false }); } catch (e) {}
    try { api.peerCommand('dm-read', { on: false }); } catch (e) {}
  });

  /* ---------------- 信箱 ---------------- */
  let mailStatus = null;
  let mailList = [];
  let mailAt = 0;
  let mailBusy = false;
  let mailKey = '';

  function mailStateText(st) {
    if (!st) return '状态读取失败';
    if (st.state === 'ready') {
      const ok = (st.relays || []).filter((r) => r.state === 'ready').length;
      return '已连接 ' + ok + '/' + (st.relays || []).length + ' 个中继 · 别人可以用这个信箱号加你';
    }
    if (st.state === 'starting') return '正在连接中继…';
    if (st.state === 'degraded') {
      return st.reason === 'no-relay' ? '没有配置中继：只能本机查看，收发不可用'
        : '中继暂时连不上：已排队，恢复后自动重试';
    }
    if (st.state === 'off') return '在设置里打开「离线信箱」后生成';
    return '已停止';
  }

  async function refreshMail() {
    if (typeof api.peerMail !== 'function' || mailBusy) return;
    mailBusy = true;
    try {
      const st = await api.peerMail('status');
      if (st && st.ok) mailStatus = st.status || null;
      if (mailStatus && mailStatus.state !== 'off') {
        const r = await api.peerMail('inbox');
        if (r && r.ok) mailList = r.list || [];
      } else {
        mailList = [];
      }
      renderMail();
    } catch (e) {
    } finally {
      mailBusy = false;
    }
  }

  function renderMail() {
    const st = mailStatus;
    const on = !!(st && st.state !== 'off');
    const id = on && st.shortId ? (st.display || st.shortId) : '未开启';
    $('mailId').textContent = id;
    $('mailSub').textContent = mailStateText(st);
    $('mailCopy').disabled = !on || !st.shortId;
    $('mailAva').textContent = on ? '✉' : '·';
    $('mailTip').hidden = on;
    if (!on) {
      $('mailTip').textContent = '打开后，对方不在线也能把好友申请送到。信箱只在中继上存密文，正文不上传；关掉时不会创建任何文件。';
    }
    $('mailCount').textContent = String(mailList.length);
    /* 没有排队邮件时不显示「重试」：一个永远点不出结果的按钮只会让人怀疑坏了 */
    const queued = Number(st && st.counts && st.counts.outbox) || 0;
    $('mailRetry').hidden = queued <= 0;
    $('mailRotate').hidden = !on;
    /* 第几代放在副标题里：换过钥匙的人要能看出自己在哪一代 */
    if (on && st && Number(st.boxGeneration) > 1) {
      $('mailSub').textContent += ' · 第 ' + st.boxGeneration + ' 代钥匙';
    }
    $('mailRetry').textContent = queued > 0 ? '重试未送达（' + queued + '）' : '重试未送达';
    const badge = $('mailBadge');
    const n = mailList.length;
    badge.textContent = n ? String(n) : '';
    badge.hidden = !n;

    const key = JSON.stringify([on, n, mailList.map((x) => [x.id, x.nick, x.at])]);
    if (key === mailKey) return;
    mailKey = key;

    if (!on) {
      $('mailList').innerHTML = '<div class="mail-empty">信箱关着的时候，收件箱是空的。<br>打开「离线信箱」后，这里的申请会自己出现。</div>';
      return;
    }
    if (!mailList.length) {
      $('mailList').innerHTML = '<div class="mail-empty">还没有待处理的好友申请。<br>把你的信箱号发给朋友，他们就能加你。</div>';
      return;
    }
    const now = Date.now();
    $('mailList').innerHTML = mailList.map((x) => {
      const when = new Date(Number(x.at) || now);
      const today = new Date(now).toDateString() === when.toDateString();
      const time = today
        ? when.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
        : (when.getMonth() + 1) + '/' + when.getDate();
      const sub = (x.comment ? esc(x.comment) : '想加你为好友') + ' · ' + time;
      /* 三行式：名字 / 说明 / 按钮。横向排三个按钮会把说明挤成一条竖线，
         560px 宽的面板里只剩 50px 给文字。 */
      return '<div class="mail-row" data-mail-fp="' + esc(x.from) + '">' +
        '<span class="mail-ava" aria-hidden="true">' + esc(String(x.nick || '?').slice(0, 1)) + '</span>' +
        '<div class="mail-who"><b>' + esc(x.nick || '有人') + '</b><small>' + sub + '</small>' +
        '<div class="mail-acts">' +
        '<button class="btn ghost" data-mail-act="deny" data-id="' + esc(x.id) + '">拒绝</button>' +
        '<button class="btn" data-mail-act="block" data-id="' + esc(x.id) + '" data-fp="' + esc(x.from) + '">拉黑</button>' +
        '<button class="btn primary" data-mail-act="allow" data-id="' + esc(x.id) + '">同意</button>' +
        '</div></div></div>';
    }).join('');
  }

  async function mailDecide(id, accept) {
    if (typeof api.peerMail !== 'function') return;
    const r = await api.peerMail('decide', { id: id, accept: accept === true });
    if (!r || !r.ok) {
      chatToast(r && r.reason === 'gone' ? '这条申请已经失效' : '处理失败，请重试', 'bad');
      await refreshMail();
      return;
    }
    chatToast(accept ? '已同意，正在建立好友通道' : '已拒绝', accept ? 'ok' : '');
    await refreshMail();
    await renderFriends(lastStatus);
  }

  /* 收件箱按钮：一个委托就够。拒绝/拉黑/同意都只发一次请求，
     成功后立刻重画，不等下一轮轮询。 */
  document.getElementById('mailList').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-mail-act]');
    if (!b) return;
    b.disabled = true;
    const act = b.dataset.mailAct;
    if (act === 'allow') return mailDecide(b.dataset.id, true);
    if (act === 'deny') return mailDecide(b.dataset.id, false);
    if (act === 'block') {
      const fp = b.dataset.fp;
      const r1 = await api.peerMail('decide', { id: b.dataset.id, accept: false });
      const r2 = await api.peerMail('block', { fp: fp });
      chatToast(r2 && r2.ok ? '已拉黑，之后他发来的申请会直接丢弃' : '拉黑失败，请重试', r2 && r2.ok ? '' : 'bad');
      await refreshMail();
      return;
    }
  });

  /* 按信箱号加人：查询目录 → 核对指纹 → 发申请。
     不自动选第一条：60 bit 碰撞虽然罕见，但选错人就是把申请发给陌生人。 */
  function mailTip(text, html) {
    const el = $('mailAddTip');
    el.hidden = false;
    if (html) el.innerHTML = text; else el.textContent = text;
  }

  async function sendMailRequest(c) {
    const ok = await askConfirm('加为好友',
      '信箱号 ' + (mailStatus && mailStatus.display ? mailStatus.display : '') +
      '\n身份指纹 ' + String(c.fp || '').slice(0, 8) + '…\n\n同意后会把你的昵称和申请发到对方信箱；对方的昵称要等他同意后才知道。');
    if (!ok) return;
    const r = await api.peerMail('send-request', {
      fp: c.fp, pub: c.pub, boxPub: c.boxPub, binding: c.binding
    });
    if (r && r.ok) {
      mailTip('申请已发出，等对方上线后处理。状态会显示在下面的收件箱里（对方同意后会出现在好友列表）。');
    } else {
      mailTip('没发出去：' + (r && r.reason === 'no-relay' ? '中继没连上，稍后重试' : '请检查信箱号后重试'));
    }
  }

  document.getElementById('mailAddBtn').addEventListener('click', async () => {
    const input = $('mailAddInput');
    const raw = input.value.trim();
    if (!raw) { mailTip('先把对方的信箱号贴进来'); input.focus(); return; }
    const btn = $('mailAddBtn');
    btn.disabled = true;
    try {
      /* 名片链接：自带完整签名绑定，不查目录。
         不想被短 ID 搜到的人只发这个。 */
      if (raw.slice(0, 7).toLowerCase() === 'qc://ad') {
        const c = await api.peerMail('import-card', { text: raw });
        if (!c || !c.ok) {
          mailTip(c && c.reason === 'expired' ? '这张名片过期了，让对方重新复制一张'
            : c && c.reason === 'sig' ? '名片签名不对，可能被改过'
              : '名片读不出来，检查有没有复制完整');
          return;
        }
        await sendMailRequest(c.candidate);
        return;
      }
      mailTip('正在目录里查这个信箱号…');
      const r = await api.peerMail('lookup', { shortId: raw });
      if (!r || !r.ok) {
        mailTip(r && r.reason === 'check' ? '信箱号校验位不对，检查有没有抄错'
          : r && (r.reason === 'length' || r.reason === 'alphabet') ? '信箱号格式不对，应该是 13 位'
            : '查询失败：中继没连上，稍后重试');
        return;
      }
      if (!r.candidates || !r.candidates.length) {
        mailTip('没找到这个信箱号。可能对方没打开「允许通过信箱号找到我」，或者还没发布绑定。');
        return;
      }
      /* 同代两个信箱 = 冲突。别自动选，先让人核对完整指纹。 */
      if (r.candidates.some((c) => c.conflict)) {
        mailTip('这个信箱号下出现了同一代的两个不同地址，可能有人在伪造成换钥。' +
          '先别加；让对方把「名片链接」直接发给你，导入时能看到完整签名。');
        return;
      }
      if (r.candidates.length === 1) {
        await sendMailRequest(r.candidates[0]);
        return;
      }
      /* 多条：把选择权交给人，别默认取第一条 */
      mailTip('这个号对应 ' + r.candidates.length + ' 个身份，选一个：' +
        r.candidates.map((c, i) => '<button class="btn ghost" data-mail-pick="' + i + '">' +
          esc(String(c.fp || '').slice(0, 8)) + '…</button>').join(''), true);
      $('mailAddTip').querySelectorAll('[data-mail-pick]').forEach((b) => {
        b.addEventListener('click', () => {
          const c = r.candidates[Number(b.dataset.mailPick)];
          if (c) sendMailRequest(c);
        });
      });
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('mailCopy').addEventListener('click', async () => {
    const st = mailStatus;
    if (!st || !st.shortId) return;
    const text = st.display || st.shortId;
    try {
      await navigator.clipboard.writeText(text);
      chatToast('信箱号已复制：' + text, 'ok');
    } catch (e) {
      chatToast('复制失败，请手动选中：' + text, 'bad');
    }
  });

  document.getElementById('mailRotate').addEventListener('click', async () => {
    const ok = await askConfirm('换一把信箱钥匙',
      '新钥匙立即生效；旧钥匙还会保留 9 天，用来接收这段时间里寄到旧地址的信。\n\n好友会收到一条签名通知，自动换成新地址。如果通知没送到，他们下次查你的信箱号也能找到新钥匙。');
    if (!ok) return;
    const r = await api.peerMail('rotate');
    if (r && r.ok) {
      chatToast('已换到第 ' + r.generation + ' 代钥匙', 'ok');
      mailTip('换好了：新钥匙第 ' + r.generation + ' 代，已通知 ' + (r.notified || 0) + ' 位好友。旧钥匙保留到 ' +
        new Date(Number(r.oldUntil) || Date.now()).toLocaleDateString('zh-CN') + '。');
    } else {
      const why = r && r.reason;
      mailTip(why === 'rot-publish' ? '换钥失败：换钥声明没发出去，旧钥匙仍然有效，稍后重试'
        : why === 'binding-publish' ? '换钥声明已发出，但新地址没发布成功；再点一次会复用同一把新钥匙'
          : why === 'busy' ? '已经有一次换钥在进行'
            : '换钥失败，旧钥匙仍然有效');
    }
    await refreshMail();
  });

  document.getElementById('mailCardCopy').addEventListener('click', async () => {
    const r = await api.peerMail('card-link');
    if (!r || !r.ok) { mailTip('名片链接生成失败：' + ((r && r.reason) || '未知')); return; }
    try {
      await navigator.clipboard.writeText(r.link);
      chatToast('名片链接已复制', 'ok');
      mailTip('名片链接已复制。它不需要对方能搜到你，适合直接发在聊天里。');
    } catch (e) {
      mailTip('复制失败，手动选中下面这段：' + r.link);
    }
  });

  document.getElementById('mailRetry').addEventListener('click', async () => {
    if (typeof api.peerMail !== 'function') return;
    const r = await api.peerMail('retry');
    chatToast(r && r.ok ? '已重试队列里的邮件' : '重试失败，检查中继连接', r && r.ok ? 'ok' : 'bad');
    await refreshMail();
  });

  /* 头像不是每轮都变：启动拉一次索引，之后 8 秒补一次。
     缺图才取 dataURL，不把 base64 塞进 900ms 的状态帧。 */
  let avatarsAt = 0;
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
      if (Date.now() - avatarsAt > 8000) {
        avatarsAt = Date.now();
        refreshAvatars().catch(() => {});
      }
      /* 收件箱：看着这一页时勤一点，否则只为红点更新。
         900ms 一次 IPC 太浪费，按间隔节流。 */
      {
        const gap = $('tab-mail').hidden ? 5000 : 2500;
        if (Date.now() - mailAt > gap) { mailAt = Date.now(); await refreshMail(); }
      }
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

  async function createRoom(opts) {
    if (busy) return { ok: false, reason: 'busy' };
    const silent = !!(opts && opts.silent);
    busy = true;
    setBusy(true);
    try {
      const nick = $('obNick').value.trim();
      if (nick) await cmd('set', { peerNick: nick }, 8000);
      const r = await cmd('createRoom', null, 8000);
      if (r && r.ok) {
        cfg = null;
        clearQuote(false);
        waitJoin();
        /* 建群向导里不弹邀请码：下一步是拉人，不是让用户复制 */
        if (!silent) openInvite(r.invite);
        poll();
        return r;
      }
      clearJoinWait();
      toast('创建失败：' + joinErrText(r), 'bad');
      return r || { ok: false };
    } finally {
      busy = false;
      setBusy(false);
    }
  }

  /* 加入房间的通用实现：引导页和「＋ → 加入群聊」共用。
     返回结果对象，由调用方决定要不要关弹层、清输入框。 */
  async function joinByInvite(code) {
    const invite = String(code || '').trim();
    if (!invite) { return { ok: false, reason: 'empty' }; }
    if (busy) return { ok: false, reason: 'busy' };
    busy = true;
    setBusy(true);
    try {
      const nickEl = $('obNick');
      const nick = nickEl ? nickEl.value.trim() : '';
      if (nick) await cmd('set', { peerNick: nick }, 8000);
      const r = await cmd('joinRoom', { invite: invite }, 8000);
      if (r && r.ok) {
        cfg = null;
        waitJoin();
        poll();
        return { ok: true, roomId: r.roomId };
      }
      clearJoinWait();
      return r || { ok: false, reason: 'join-failed' };
    } finally {
      busy = false;
      setBusy(false);
    }
  }

  async function joinRoom(code) {
    const invite = String(code || $('obCode').value || '').trim();
    if (!invite) { toast('先粘贴邀请码', 'bad'); return; }
    obState('正在校验邀请码…', 'busy');
    const r = await joinByInvite(invite);
    if (r.ok) {
      $('obCode').value = '';
      return;
    }
    /* toast 在没进房时会把同一句话写进引导页；这里再 obState('') 会把它
       立刻擦掉 —— 用户看到的就是「点了加入什么都没发生」。 */
    if (r.reason === 'busy') { obState('', ''); return; }
    toast(joinErrText(r), 'bad');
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
    /* 侧栏底部等于「退出群聊」：确认后断开并从列表移除。
       只离开、不删列表的入口在设置页（离开房间）。 */
    const g = currentGroup();
    const isLobby = !!(g && g.lobby);
    const name = g ? groupName(g) : '这个群';
    const ok = await askConfirm(isLobby ? '退出大厅' : '退出群聊',
      isLobby
        ? '退出大厅？屏幕上的聊天会清掉；下次启动如果开着「先进大厅」还会自动进来。'
        : '退出「' + name + '」并从群列表移除？屏幕上的聊天会清掉，保存到本机的记录还在。下次要用邀请码再进。');
    if (!ok) return;
    const roomId = (g && g.roomId) || '';
    await cmd('leave');
    if (roomId && !isLobby) await cmd('groups-remove', { roomId: roomId });
    clearJoinWait();
    obState('', '');
    lastChatKey = '';
    roomCardKey = '';
    roomReqKey = '';
    roomRequests = [];
    groupBrowsing = '';
    groupActive = '';
    groupSig = '';
    await loadGroups();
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

  /* 私聊也有一份表情：复用同一份 emojiList，点击直接发到当前会话 */
  for (const g of emojiList) {
    if (!g || !Array.isArray(g.list) || !g.list.length) continue;
    if (g.label) {
      const h = document.createElement('div');
      h.className = 'emoji-group';
      h.textContent = g.label;
      $('dmEmojiPop').appendChild(h);
    }
    for (const e of g.list) {
      const b = document.createElement('button');
      b.textContent = e;
      b.type = 'button';
      b.title = '发这个表情';
      b.setAttribute('aria-label', '发送 ' + e);
      b.addEventListener('click', () => { closeDmEmoji(); sendDm(e); });
      $('dmEmojiPop').appendChild(b);
    }
  }

  /* 表情面板：点 😊 开关，点空白处或 Esc 收起 */
  function openEmoji() {
    closeMsgMenu();
    closeDmEmoji();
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
  function openDmEmoji() {
    closeEmoji();
    closeMsgMenu();
    $('dmEmojiPop').hidden = false;
    $('dmEmoji').setAttribute('aria-expanded', 'true');
    $('dmEmoji').classList.add('on');
  }
  function closeDmEmoji() {
    $('dmEmojiPop').hidden = true;
    $('dmEmoji').setAttribute('aria-expanded', 'false');
    $('dmEmoji').classList.remove('on');
  }

  /* 两个 ＋ 面板共用一个 body 类：任一个开着，右下角「回到最新」就先让位 */
  function syncMoreOpen() {
    const open = !$('morePop').hidden || !$('dmMorePop').hidden;
    document.body.classList.toggle('more-open', open);
  }

  /* ＋ 收纳：相册 / 拍摄 / 名片。打开时把表情面板收掉，两个弹层不叠在一起。 */
  function openMore() {
    closeEmoji();
    closeDmEmoji();
    closeDmMore();
    closeMsgMenu();
    $('morePop').hidden = false;
    $('btnMore').setAttribute('aria-expanded', 'true');
    $('btnMore').classList.add('on');
    syncMoreOpen();
  }
  function closeMore() {
    $('morePop').hidden = true;
    $('btnMore').setAttribute('aria-expanded', 'false');
    $('btnMore').classList.remove('on');
    syncMoreOpen();
  }
  function openDmMore() {
    closeEmoji();
    closeDmEmoji();
    closeMore();
    closeMsgMenu();
    $('dmMorePop').hidden = false;
    $('dmPlus').setAttribute('aria-expanded', 'true');
    $('dmPlus').classList.add('on');
    syncMoreOpen();
  }
  function closeDmMore() {
    $('dmMorePop').hidden = true;
    $('dmPlus').setAttribute('aria-expanded', 'false');
    $('dmPlus').classList.remove('on');
    syncMoreOpen();
  }
  $('btnMore').addEventListener('click', (e) => {
    e.stopPropagation();
    if ($('morePop').hidden) openMore(); else closeMore();
  });
  $('dmPlus').addEventListener('click', (e) => {
    e.stopPropagation();
    if ($('dmMorePop').hidden) openDmMore(); else closeDmMore();
  });
  $('morePop').addEventListener('click', (e) => {
    const b = e.target.closest('[data-more]');
    if (!b) return;
    const kind = b.dataset.more;
    if (kind === 'album') { closeMore(); try { $('filePick').click(); } catch (err) {} return; }
    if (kind === 'camera') { closeMore(); openCamera('room'); return; }
    if (kind === 'card') { closeMore(); openCardPick('room'); return; }
  });
  $('dmMorePop').addEventListener('click', (e) => {
    const b = e.target.closest('[data-more]');
    if (!b) return;
    const kind = b.dataset.more;
    if (kind === 'album') { closeDmMore(); try { $('dmFile').click(); } catch (err) {} return; }
    if (kind === 'camera') { closeDmMore(); openCamera('dm'); return; }
    if (kind === 'card') { closeDmMore(); openCardPick('dm'); return; }
  });
  $('btnEmoji').addEventListener('click', (e) => {
    e.stopPropagation();
    if ($('emojiPop').hidden) openEmoji(); else closeEmoji();
  });
  $('dmEmoji').addEventListener('click', (e) => {
    e.stopPropagation();
    if ($('dmEmojiPop').hidden) openDmEmoji(); else closeDmEmoji();
  });
  document.addEventListener('click', (e) => {
    if (!$('emojiPop').hidden &&
      !e.target.closest('#emojiPop') && !e.target.closest('#btnEmoji')) closeEmoji();
    if (!$('dmEmojiPop').hidden &&
      !e.target.closest('#dmEmojiPop') && !e.target.closest('#dmEmoji')) closeDmEmoji();
    if (!$('morePop').hidden &&
      !e.target.closest('#morePop') && !e.target.closest('#btnMore')) closeMore();
    if (!$('dmMorePop').hidden &&
      !e.target.closest('#dmMorePop') && !e.target.closest('#dmPlus')) closeDmMore();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if ($('emojiPop').hidden && $('dmEmojiPop').hidden &&
        $('morePop').hidden && $('dmMorePop').hidden) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    closeEmoji();
    closeDmEmoji();
    closeMore();
    closeDmMore();
  });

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
  /* 有字才露出输入框右端的发送键：没字时那一格还给输入框 */
  function syncSendState(wrap, input) {
    if (!wrap || !input) return;
    wrap.classList.toggle('has-text', !!String(input.value || '').trim());
  }
  function autoGrow() {
    autoGrowEl($('text'));
    syncSendState($('textWrap'), $('text'));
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
    const q = (!emoji && quoteDraft) ? quoteDraft : null;
    const r = await cmd('say', { text: t, emoji: !!emoji, quote: q });
    sending = false;
    if (r && r.ok) {
      if (q) clearQuote(false);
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

  /* 三条解码路径依次试：createImageBitmap 最快；失败退回 blob <img>；
     再不行用 FileReader 转 dataURL 再 decode —— 有的机器上 blob 通道被
     安全软件拦了，但 dataURL 能过（背景图和聊天照片都吃这条链）。 */
  function blobToImage(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file);
      const im = new Image();
      im.onload = () => { URL.revokeObjectURL(url); res(im); };
      im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('decode')); };
      im.src = url;
    });
  }

  function dataUrlToImage(file) {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => {
        const im = new Image();
        im.onload = () => res(im);
        im.onerror = () => rej(new Error('decode'));
        im.src = String(fr.result || '');
      };
      fr.onerror = () => rej(new Error('decode'));
      fr.readAsDataURL(file);
    });
  }

  async function fileToBitmap(file) {
    try { return await createImageBitmap(file); } catch (e) {}
    try { return await blobToImage(file); } catch (e) {}
    return await dataUrlToImage(file);
  }

  /* 失败提示要分清「图的问题」还是「程序的问题」。
     以前一律回「这张图读不出来」，于是桌宠主进程还是旧版（没有背景通道）时，
     用户会一直换图——换一百张也一样。 */
  function failText(e, fallback) {
    const msg = String((e && (e.message || e)) || '');
    if (/No handler registered|not been registered|has been destroyed|object has been destroyed/i.test(msg)) {
      return '背景功能还没加载完，重启一次桌宠再试';
    }
    if (msg === 'not-image') return '这不是图片文件，换一张 PNG / JPG';
    if (msg === 'bad-image') return '这张图是空的或已损坏，换一张试试';
    if (msg === 'decode') return '这张图的格式读不出来，换一张试试';
    if (/ENOSPC|EACCES|EPERM|EROFS/i.test(msg)) return '存不下这张图，检查磁盘空间或权限';
    return fallback;
  }

  async function preparePhoto(file, maxB64) {
    const cap = Number(maxB64) > 0 ? Number(maxB64) : PHOTO_MAX_B64;
    /* Windows 的 MIME 表偶尔是空的（.jpg 报不出 image/jpeg），
       这时按扩展名放行，别让一张正常照片卡在「不是图片」上。 */
    const mime = String((file && file.type) || '').toLowerCase();
    const byExt = /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(String((file && file.name) || ''));
    if (!file || (!/^image\//.test(mime) && !byExt)) throw new Error('not-image');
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
      if (data.length <= cap) break;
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
      console.warn('[photo] 处理失败', e);
      chatToast(failText(e, '这张图片读不出来，换一张试试'), 'bad');
    } finally {
      sendingPhoto = false;
    }
  }

  /* ---------------- 拍摄 ----------------
   * 摄像头默认是关的（主进程只放行「点了拍摄」之后 60 秒）。
   * 拍的这一张会先压成 JPEG 再走普通照片通道，和相册选图完全同一条路。
   */
  let camStream = null;
  let camFile = null;
  let camFor = 'room';
  let camShotUrl = '';

  function camDropShot() {
    if (camShotUrl) { try { URL.revokeObjectURL(camShotUrl); } catch (e) {} camShotUrl = ''; }
    try { $('camShot').removeAttribute('src'); } catch (e) {}
  }

  function camErrText(e) {
    const name = String((e && e.name) || '');
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      return '摄像头权限被拒绝了。打开 Windows「隐私和安全性 → 摄像头」，允许桌面应用，再点一次「拍摄」。';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return '这台机器上没找到摄像头。';
    if (name === 'NotReadableError') return '摄像头被别的程序占用了（会议 / 直播软件），关掉它再试。';
    return '打不开摄像头：' + String((e && e.message) || e || '未知原因');
  }

  function camReset() {
    camDropShot();
    $('camShot').hidden = true;
    $('camVideo').hidden = false;
    $('camTake').hidden = false;
    $('camRetake').hidden = true;
    $('camSend').hidden = true;
    camFile = null;
  }

  async function openCamera(to) {
    camFor = to === 'dm' ? 'dm' : 'room';
    closeEmoji();
    closeDmEmoji();
    closeMore();
    closeDmMore();
    closeMsgMenu();
    camReset();
    $('camMask').hidden = false;
    $('camTip').textContent = '正在打开摄像头…';
    try { if (api.peerCameraAllow) await api.peerCameraAllow(); } catch (e) {}
    try {
      camStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      });
      const v = $('camVideo');
      v.srcObject = camStream;
      try { await v.play(); } catch (e) {}
      $('camTip').textContent = '对准画面，点「拍照」；拍完可以重拍或直接发送。';
    } catch (e) {
      console.warn('[camera] 打不开', e);
      $('camTip').textContent = camErrText(e);
      $('camTake').hidden = true;
    }
  }

  function closeCamera() {
    if (camStream) {
      try { camStream.getTracks().forEach((t) => t.stop()); } catch (e) {}
      camStream = null;
    }
    try { $('camVideo').srcObject = null; } catch (e) {}
    $('camMask').hidden = true;
    camFile = null;
    camDropShot();
  }

  function camShoot() {
    const v = $('camVideo');
    const w = v.videoWidth || 0;
    const h = v.videoHeight || 0;
    if (!w || !h) { $('camTip').textContent = '画面还没准备好，等一秒再拍。'; return; }
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d').drawImage(v, 0, 0, w, h);
    const done = (blob) => {
      if (!blob) { $('camTip').textContent = '这一张没拍下来，再试一次。'; return; }
      if ($('camMask').hidden) return;   // 拍完之前已经关了，别再往关闭的弹层里塞图
      camFile = new File([blob], 'camera-' + Date.now() + '.jpg', { type: 'image/jpeg' });
      camDropShot();
      camShotUrl = URL.createObjectURL(blob);
      $('camShot').src = camShotUrl;
      $('camShot').hidden = false;
      $('camVideo').hidden = true;
      $('camTake').hidden = true;
      $('camRetake').hidden = false;
      $('camSend').hidden = false;
      $('camTip').textContent = '这一张可以吗？不满意就「重拍」。';
    };
    try { c.toBlob(done, 'image/jpeg', 0.92); }
    catch (e) { $('camTip').textContent = '这一张没拍下来：' + String(e.message || e); }
  }

  function camRetake() {
    camFile = null;
    camDropShot();
    $('camShot').hidden = true;
    $('camVideo').hidden = false;
    $('camTake').hidden = false;
    $('camRetake').hidden = true;
    $('camSend').hidden = true;
    $('camTip').textContent = '对准画面，点「拍照」。';
  }

  function camSendIt() {
    const f = camFile;
    const to = camFor;
    if (!f) return;
    closeCamera();
    if (to === 'dm') sendDmPhoto(f);
    else sendPhoto(f);
  }

  $('camTake').addEventListener('click', camShoot);
  $('camRetake').addEventListener('click', camRetake);
  $('camSend').addEventListener('click', camSendIt);
  $('camClose').addEventListener('click', closeCamera);
  $('camMask').addEventListener('click', (e) => { if (e.target === $('camMask')) closeCamera(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('camMask').hidden) {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeCamera();
    }
  });

  $('filePick').addEventListener('change', () => {
    const f = $('filePick').files && $('filePick').files[0];
    $('filePick').value = '';
    if (f) sendPhoto(f);
  });
  /* 直接 Ctrl+V 粘贴截图：聊天窗里最顺手的发图方式。
     只在聊天页生效 —— 在设置页粘邀请码不该顺手发出一张图。 */
  document.addEventListener('paste', (e) => {
    const items = (e.clipboardData && e.clipboardData.items) || [];
    /* 私聊页优先：不要把截图发到房间去 */
    if (!dmFp || $('tab-dm').hidden) {
      if ($('composer').hidden || $('tab-chat').hidden) return;
    }
    for (const it of items) {
      if (it.type && it.type.indexOf('image/') === 0) {
        const f = it.getAsFile();
        if (f) {
          e.preventDefault();
          if (dmFp && !$('tab-dm').hidden) sendDmPhoto(f);
          else sendPhoto(f);
        }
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
  $('dmLog').addEventListener('dragover', (e) => { e.preventDefault(); });
  $('dmLog').addEventListener('drop', (e) => {
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (!f) return;
    e.preventDefault();
    sendDmPhoto(f);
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

  /* ---------------- 聊天外观 ----------------
   * 皮肤和背景都是纯展示：改完立刻作用到两个聊天区，再单独落盘。
   * 不等设置页的「保存」—— 外观类的东西拖一下滑块就该看到结果。 */
  const SKINS = ["plain", "cat", "dog", "cloud", "pixel", "linen", "jade", "rose", "noir", "frost"];
  const PRESET_BG = {"dusk": 1, "mint": 1, "paper": 1, "stars": 1, "sakura": 1, "aurora": 1, "ocean": 1, "sand": 1, "lavender": 1, "rain": 1, "forest": 1, "moon": 1, "peach": 1, "ink": 1, "glacier": 1};
  const bgCache = new Map();
  const isCustomBg = (id) => /^bg-[a-f0-9]{8,24}$/.test(String(id || ''));

  /* 取一张自定义背景。id 是图，key 是哪个会话在用：
     回包要拿这个会话「当前」的背景来比对，不能拿全局默认值——
     会话自己设的背景跟 cfg.peerChatBg 不是一回事，比错了就会被当成过期丢掉，
     表现就是「切进来不显示，切走再回来才出现」（第二次命中缓存）。 */
  async function loadBgImage(id, key) {
    const k = key === undefined ? currentBgKey() : key;
    const still = () => lookFor(k).bg === id;
    const cached = bgCache.get(id);
    if (cached) {
      if (still()) document.body.style.setProperty('--chat-bg', 'url("' + cached + '")');
      return;
    }
    if (!api.chatBgGet) return;
    /* 先清掉上一条会话的图，别在加载的几十毫秒里串脸 */
    if (still()) document.body.style.removeProperty('--chat-bg');
    try {
      const r = await api.chatBgGet(id);
      if (!r || !r.ok || !r.data) return;
      bgCache.set(id, r.data);
      if (still()) document.body.style.setProperty('--chat-bg', 'url("' + r.data + '")');
    } catch (e) {}
  }

  /* ---------------- 每个聊天各自的背景 ----------------
   * 房间一份、每个好友一份：换私聊背景不该把群聊也换掉。
   * 没单独设过的会话回落到设置页里的「默认聊天背景」。 */
  let chatLooks = { room: {}, friends: {} };
  let bgTarget = 'room';
  /* 会话背景服务能不能用。false 时浮层里明确写出来，
     否则用户只会看到「点了没反应」。 */
  let lookReady = true;
  const BG_PRESETS = [["", "无"], ["dusk", "暮色"], ["mint", "薄荷"], ["paper", "纸纹"], ["stars", "星空"], ["sakura", "夜樱"], ["aurora", "极光"], ["ocean", "深海"], ["sand", "沙丘"], ["lavender", "雾紫"], ["rain", "雨窗"], ["forest", "林间"], ["moon", "月白"], ["peach", "桃雾"], ["ink", "水墨"], ["glacier", "冰川"]];
  const clampNum = (v, lo, hi, def) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : def;
  };

  /* 解析某个会话实际生效的外观。key: 'room' | 好友 fp | '__default__' */
  function lookFor(key) {
    const conf = cfg || {};
    const def = {
      bg: String(conf.peerChatBg || ''),
      blur: clampNum(conf.peerChatBgBlur == null ? 6 : conf.peerChatBgBlur, 0, 24, 6),
      dim: clampNum(conf.peerChatBgDim == null ? 20 : conf.peerChatBgDim, 0, 80, 20),
      fit: conf.peerChatBgFit === 'contain' || conf.peerChatBgFit === 'tile' ? conf.peerChatBgFit : 'cover',
      skin: SKINS.indexOf(conf.peerBubbleSkin) >= 0 ? conf.peerBubbleSkin : 'plain',
      font: ['s', 'm', 'l'].indexOf(conf.peerChatFont) >= 0 ? conf.peerChatFont : 'm'
    };
    if (!key || key === '__default__') return def;
    const own = (key === 'room' ? chatLooks.room : chatLooks.friends[key]) || {};
    return {
      bg: own.bg !== undefined ? own.bg : def.bg,
      blur: own.blur !== undefined ? own.blur : def.blur,
      dim: own.dim !== undefined ? own.dim : def.dim,
      fit: own.fit || def.fit,
      skin: own.skin || def.skin,
      font: own.font || def.font
    };
  }

  const currentBgKey = () => (dmFp ? dmFp : 'room');

  function paintBgVars(prefix, lk) {
    const body = document.body;
    body.style.setProperty('--' + prefix + '-blur', lk.blur + 'px');
    body.style.setProperty('--' + prefix + '-dim', String(lk.dim / 100));
    /* 内置插画由 CSS 完整等比显示；这里的填充方式只作用于上传照片。 */
    if (lk.fit === 'cover') {
      body.style.removeProperty('--' + prefix + '-bg-size');
      body.style.removeProperty('--' + prefix + '-bg-repeat');
    } else {
      body.style.setProperty('--' + prefix + '-bg-size', lk.fit === 'tile' ? 'auto' : 'contain');
      body.style.setProperty('--' + prefix + '-bg-repeat', lk.fit === 'tile' ? 'repeat' : 'no-repeat');
    }
  }

  function applyLook(c, key) {
    const body = document.body;
    /* 皮肤、字号、背景全部按会话取：在哪个聊天里改就只影响哪个聊天 */
    const useKey = key === undefined ? currentBgKey() : key;
    const lk = lookFor(useKey);
    body.dataset.bubble = SKINS.indexOf(lk.skin) >= 0 ? lk.skin : 'plain';
    body.dataset.chatfont = ['s', 'm', 'l'].indexOf(lk.font) >= 0 ? lk.font : 'm';
    paintBgVars('chat', lk);

    const bg = String(lk.bg || '');
    if (PRESET_BG[bg]) {
      body.dataset.chatbg = bg;
      body.dataset.chatbgOn = '1';
      body.style.setProperty('--chat-bg-on', '1');
      body.style.removeProperty('--chat-bg');   // 预设的图由 CSS 类给
    } else if (isCustomBg(bg)) {
      body.dataset.chatbg = 'custom';
      body.dataset.chatbgOn = '1';
      body.style.setProperty('--chat-bg-on', '1');
      loadBgImage(bg, useKey);
    } else {
      body.dataset.chatbg = '';
      body.dataset.chatbgOn = '';
      body.style.setProperty('--chat-bg-on', '0');
      body.style.removeProperty('--chat-bg');
    }
  }

  async function loadChatLooks() {
    if (!api.chatLookGet) { lookReady = false; return; }
    try {
      const r = await api.chatLookGet();
      if (r && r.ok && r.looks) {
        chatLooks = { room: r.looks.room || {}, friends: r.looks.friends || {} };
        lookReady = true;
        applyLook(cfg);
      }
    } catch (e) {
      /* 主进程还是旧版（没有 chat-look-* 通道）时会走到这里。
         静默失败的结果是「点背景什么都不发生」，比报错还难查。 */
      lookReady = false;
      console.warn('[chat-look] 读取会话背景失败', e);
    }
  }

  async function saveChatLook(key, patch) {
    if (!api.chatLookSet) { lookReady = false; chatToast('背景功能还没加载完，重启一次桌宠再试', 'bad'); return null; }
    let r;
    try {
      r = await api.chatLookSet(key, patch);
    } catch (e) {
      lookReady = false;
      console.warn('[chat-look] 保存失败', e);
      chatToast(failText(e, '这个聊天的背景没存下来，再试一次'), 'bad');
      return null;
    }
    if (r && r.ok) {
      const saved = r.looks && (key === 'room' ? r.looks.room : (r.looks.friends || {})[key]);
      if (!saved || Object.keys(patch).some((field) => saved[field] !== patch[field])) {
        chatToast('新外观还没加载：请从托盘退出桌宠后重新启动，再选择一次', 'bad');
        return null;
      }
      chatLooks = r.looks || chatLooks;
      lookReady = true;
      applyLook(cfg);
      return r;
    }
    chatToast('这个聊天的背景没存下来，再试一次', 'bad');
    return r || null;
  }

  /* ---- 聊天背景浮层：改的是 bgTarget 这个会话，别的会话不受影响 ---- */
  function bgTargetName(key) {
    if (key === 'room') return '房间聊天';
    const f = friendRows.find((x) => x.fp === key);
    return ((f && f.nick) || (dmInfo && dmInfo.nick) || '好友') + ' 的私聊';
  }

  function renderBgPopList(lk) {
    const list = $('bgPopList');
    const cur = String(lk.bg || '');
    list.innerHTML = BG_PRESETS.map(([id, name]) =>
      '<button class="bgpick' + (cur === id ? ' on' : '') + '" data-pop-bg="' + id + '" type="button">' +
      '<i class="' + (id ? 'bg' + id : 'bgnone') + '"></i><span>' + name + '</span></button>'
    ).join('') +
      '<button class="bgpick' + (isCustomBg(cur) ? ' on' : '') + '" id="bgPopUp" type="button">' +
      '<i class="bgup">＋</i><span>上传</span></button>';
    for (const b of list.querySelectorAll('[data-pop-bg]')) {
      b.addEventListener('click', () => pickPopBg(b.dataset.popBg));
    }
    $('bgPopUp').addEventListener('click', () => { try { $('bgPopFile').click(); } catch (e) {} });
  }

  async function pickPopBg(id) {
    /* 选「无」也要写进会话配置：空串表示「这个聊天不要背景」，
       和「没设过、跟着默认走」是两回事。 */
    await saveChatLook(bgTarget, PRESET_BG[id] ? { bg: id, blur: 0, dim: 0 } : { bg: id });
    const selected = lookFor(bgTarget);
    $('bgPopBlur').value = selected.blur;
    $('bgPopBlurVal').textContent = selected.blur;
    $('bgPopDim').value = selected.dim;
    $('bgPopDimVal').textContent = selected.dim;
    renderBgPopList(lookFor(bgTarget));
  }

  function openBgPop(key, anchor) {
    if (!key) return;
    bgTarget = key;
    const lk = lookFor(key);
    $('bgPopWho').textContent = bgTargetName(key);
    /* 服务不可用时把话写在浮层里，而不是让用户对着能点但没反应的按钮；
       没单独设过时说清「现在跟的是默认」，免得以为已经给这个聊天设过了 */
    const tip = $('bgPopTip');
    if (tip) {
      const own = (key === 'room' ? chatLooks.room : chatLooks.friends[key]) || {};
      const inherited = own.bg === undefined && String((cfg || {}).peerChatBg || '') !== '';
      tip.textContent = !lookReady ? '背景服务没加载完 · 重启桌宠后再改'
        : inherited ? '当前跟随默认背景' : '只影响当前聊天';
      tip.classList.toggle('warn', !lookReady);
    }
    renderBgPopList(lk);
    $('bgPopBlur').value = String(lk.blur);
    $('bgPopDim').value = String(lk.dim);
    $('bgPopBlurVal').textContent = lk.blur;
    $('bgPopDimVal').textContent = lk.dim;
    $('bgPop').hidden = false;
    if (anchor) {
      const r = anchor.getBoundingClientRect();
      const b = $('bgPop').getBoundingClientRect();
      $('bgPop').style.left = Math.max(8, Math.min(r.right - b.width, window.innerWidth - b.width - 8)) + 'px';
      $('bgPop').style.top = Math.max(8, Math.min(r.bottom + 6, window.innerHeight - b.height - 8)) + 'px';
    }
  }

  function closeBgPop() {
    if (!$('bgPop').hidden) $('bgPop').hidden = true;
  }

  $('bgPopBlur').addEventListener('input', () => {
    $('bgPopBlurVal').textContent = $('bgPopBlur').value;
    document.body.style.setProperty('--chat-blur', $('bgPopBlur').value + 'px');
  });
  $('bgPopBlur').addEventListener('change', () => saveChatLook(bgTarget, { blur: Number($('bgPopBlur').value) }));
  $('bgPopDim').addEventListener('input', () => {
    $('bgPopDimVal').textContent = $('bgPopDim').value;
    document.body.style.setProperty('--chat-dim', String(Number($('bgPopDim').value) / 100));
  });
  $('bgPopDim').addEventListener('change', () => saveChatLook(bgTarget, { dim: Number($('bgPopDim').value) }));

  $('bgPopReset').addEventListener('click', async () => {
    if (!api.chatLookReset) { chatToast('背景功能还没加载完，重启一次桌宠再试', 'bad'); return; }
    let r;
    try {
      r = await api.chatLookReset(bgTarget, 'bg');   // 只清背景，皮肤/字号留着
    } catch (e) {
      console.warn('[chat-look] 恢复默认失败', e);
      chatToast(failText(e, '没能恢复默认，再试一次'), 'bad');
      return;
    }
    if (!r || !r.ok) { chatToast('没能恢复默认，再试一次', 'bad'); return; }
    chatLooks = r.looks || chatLooks;
    applyLook(cfg);
    const lk = lookFor(bgTarget);
    renderBgPopList(lk);
    $('bgPopBlur').value = String(lk.blur);
    $('bgPopDim').value = String(lk.dim);
    $('bgPopBlurVal').textContent = lk.blur;
    $('bgPopDimVal').textContent = lk.dim;
    chatToast('已恢复默认背景');
  });

  /* 两个上传入口（会话浮层 / 设置页默认值）共用一条流程。
     「解码」「存盘」「应用并落配置」三段分开 catch：三段都会失败，
     但只有第一段该怪图片。以前三段混在一个 catch 里，
     主进程没这个通道时也会说「这张图读不出来」，让人一直换图。 */
  async function applyUploadedBg(file, o) {
    let p;
    try {
      p = await preparePhoto(file, 900 * 1024);
    } catch (e) {
      console.warn('[chat-bg] 解码失败', e);
      chatToast(failText(e, '这张图读不出来，换一张试试'), 'bad');
      return;
    }
    let r;
    try {
      r = await api.chatBgSave({ data: p.data });
    } catch (e) {
      console.warn('[chat-bg] 保存失败', e);
      chatToast(failText(e, '背景没存下来，换一张试试'), 'bad');
      return;
    }
    if (!r || !r.ok) {
      const why = r && r.reason;
      chatToast(why === 'size' ? '这张图太大了，换一张'
        : why === 'decode' ? '这张图的格式读不出来，换一张试试'
          : why === 'write' ? '背景存不下来，检查磁盘空间或权限'
            : '背景没存下来，换一张试试', 'bad');
      return;
    }
    const dimInput = o.dimInput || { value: '' };
    let dim = Number(dimInput.value) || 30;
    let bumped = false;
    /* 亮底压白字是最典型的翻车方式：平均亮度超过 0.62 就自动加深遮罩 */
    if (Number(r.lum) > 0.62 && dim < 55) { dim = 55; bumped = true; }
    try {
      await o.commit(r.id, dim);
    } catch (e) {
      console.warn('[chat-bg] 应用失败', e);
      chatToast('背景存下来了，但没能应用，切回来再试一次', 'bad');
      return;
    }
    bgCache.delete(r.id);
    try { o.after(dim); } catch (e) {}
    chatToast(bumped ? '背景有点亮，已自动加深遮罩' : '背景已应用', 'ok');
  }

  $('bgPopFile').addEventListener('change', async () => {
    const f = $('bgPopFile').files && $('bgPopFile').files[0];
    $('bgPopFile').value = '';
    if (!f) return;
    if (!api.chatBgSave) { chatToast('这个版本还不支持自定义背景', 'bad'); return; }
    chatToast('正在处理背景…');
    await applyUploadedBg(f, {
      dimInput: $('bgPopDim'),
      commit: (id, dim) => saveChatLook(bgTarget, { bg: id, dim: dim }),
      after: () => {
        const lk = lookFor(bgTarget);
        $('bgPopDim').value = String(lk.dim);
        $('bgPopDimVal').textContent = lk.dim;
        renderBgPopList(lk);
      }
    });
  });

  document.addEventListener('click', (e) => {
    if ($('bgPop').hidden) return;
    /* 菜单项点完会冒泡到这里；不排除它，浮层会「刚打开就被自己关掉」 */
    if (e.target.closest('#bgPop') || e.target.closest('#convMenu')) return;
    closeBgPop();
  });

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
    setSw($('swHideAll'), cfg.peerHideAll !== false);
    setSw($('swDing'), cfg.peerAllowDing !== false);
    setSw($('swActivity'), cfg.peerShareActivity !== false);

    renderMyNote();
    applyLook(cfg);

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
    swHideAll: 'peerHideAll',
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
      peerHideAll: swOn($('swHideAll')),
      peerHideReceipts: swOn($('swHideReceipts')),
      peerAllowDing: swOn($('swDing')),
      peerShareActivity: swOn($('swActivity'))
    };
    const oldNick = String((cfg && cfg.peerNick) || '');
    const r = await cmd('set', patch);
    if (r && r.ok) {
      const nickChanged = String(patch.peerNick || '') !== oldNick;
      cfg = Object.assign({}, cfg, r.cfg || patch);
      syncSwitches(r.cfg);
      renderMyNote();
      /* 昵称现在会立刻同步给好友、并给同房间的人重播 hello，
         不再是「重进房间后同步」。只有真的改了才提这一句。 */
      toast('已保存' + (nickChanged ? '（昵称已同步）' : ''), 'ok');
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
      const w = Math.max(600, Math.round(drag.w + (e.clientX - drag.x)));
      const h = Math.max(480, Math.round(drag.h + (e.clientY - drag.y)));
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
      if (!$('bgPop').hidden) { e.preventDefault(); closeBgPop(); return; }
      if (!$('convMenu').hidden) { e.preventDefault(); $('convMenu').hidden = true; return; }
      if (!$('confirmModal').hidden) { e.preventDefault(); return; }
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
    await loadChatLooks();
    await poll();
    if ($('onboard').hidden) {
      setTimeout(() => { try { $('text').focus(); } catch (e) {} }, 120);
    }
    setInterval(poll, 900);
    // Keep the explicit check/install result visible until the next user action.
  })();
})();
