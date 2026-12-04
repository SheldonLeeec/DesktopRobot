/* ============================================================
 * 联机客户端（主窗渲染层）
 * ------------------------------------------------------------
 * 桌宠的状态就在这个窗口里，所以网络也放这儿：不用跨进程搬状态。
 * 传输层是唯一认识 trystero 的地方；以后换 ws-relay 只改 Net。
 *
 * 硬约定：
 *   - 位姿用 setInterval 泵，不用 rAF（窗口藏起来时 rAF 会停）
 *   - 所有出站消息先过 validateEnvelope，不合格直接丢
 *   - 收到 hello 先验签，验不过的成员不进快照
 * ============================================================ */
(function () {
  const Q = window.__QC;
  const api = window.petAPI;
  const P = Q && Q.proto;
  const D = Q && Q.discovery;

  if (!Q || !P || !api || !D) {
    console.error('[peer-net] 依赖没加载全');
    return;
  }

  const APP_ID = 'quizcopilot-pet';

  function eid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  function log(line) {
    try { api.sendPeerLog && api.sendPeerLog(String(line).slice(0, 200)); } catch (e) {}
  }

  /* 里程碑：正常运行时也落盘（每次启动 8～10 行），用来量
     「启动 → 看见对方」到底花了多久。纯诊断仍走 log()，只在 PEER_DIAG 下落盘。 */
  function milestone(line) {
    try { api.sendPeerLog && api.sendPeerLog('[peer] ' + String(line).slice(0, 180)); } catch (e) {}
  }

  function shortId(id) { return String(id || '').slice(0, 6); }

  const S = {
    on: false,
    roomId: '',
    roomLabel: '',
    secret: '',
    roomEpoch: '',
    sessionId: '',
    nick: '',
    ver: '',            // 本机版本号：随 hello 发出去，右键菜单用来和对方比
    /* 房间创建者的指纹（来自邀请码）。只用于界面标「房主」，不参与授权：
       当前版本房主没有管理权限，谁都能进。 */
    ownerFp: '',
    selfFp: '',         // 本机指纹：成员列表要标出「你」和「你也是房主」
    maxPeople: 4,
    isLobby: false,
    /* 名片：签名 / 标签 / 头像。头像只带「类型 + 预设 id + 照片版本」，
       照片本体走 ava 消息；老版本 hello 上限 8192，塞图会被整条丢弃。 */
    bio: '',
    tags: [],
    avatar: null,
    avatarData: '',     // 自己照片头像的 dataURL（发 ava 用）
    avatars: new Map(), // fp -> dataURL（同房成员的照片缓存）
    net: null,
    table: null,
    seq: new Map(),
    seqWin: new P.SeqWindow(),
    dedupe: new P.EventDeduper({ max: 1024, ttlMs: 300000 }),
    limiter: new P.RateLimiter({ capacity: 40, refillPerSec: 12 }),
    /* 图片单独一只桶：一张 300KB 的照片就是 30-80 片，走聊天那只 40 容量的桶
       会在第 41 片开始整片整片地丢，图永远拼不起来。
       这里放宽到 220 片（约 1.7MB）突发，之后 60 片/秒，
       真正的上限在收端：同时 6 张、单张 4MB、45 秒超时。 */
    imgLimiter: new P.RateLimiter({ capacity: 220, refillPerSec: 60 }),
    /* 画猜笔迹 10Hz：用默认 40 容量的桶会在第 40 个包开始整段丢。
       单独放宽到 120 个突发、20/s 回填，仍然只给 draw 一种类型用。 */
    drawLimiter: new P.RateLimiter({ capacity: 120, refillPerSec: 20 }),
    anchor: null,
    sessionStart: 0,
    joinedAt: 0,          // 墙上时间（ms）：用来判断对面是「本来就在」还是「跟我一起到」
    events: [],
    /* 聊天记录只为主窗之外的面板服务：桌面气泡播完就没了，
       面板需要一个能往上翻的历史。只留最近 80 条，掉线清空。 */
    chatLog: [],
    /* 未读：面板不在聊天页 / 不在前台时，对面发来的消息累加。
       面板每次轮询都会报一次「我正看着」，readingAt 是这条心跳的时间。 */
    unread: 0,
    reading: false,
    readingAt: 0,
    frameTimer: 0,
    stateTimer: 0,
    lookTimer: 0,
    lastLookKey: '',    hbTimer: 0,
    peerIds: new Map(),    // fp -> peerId
    peerFp: new Map(),     // peerId -> fp
    verified: new Set(),
    ackSeen: new Set(),     // 实际回过 ack 的 fp（兼容不声明能力但会回执的版本）
    hintAt: 0,              // 「对方不回执」提示的节流时间
    hideReceipts: false,    // 设置里的「隐藏互动回执提示」
    fullHinted: false,      // 「本地人数上限比房间小」这次进房已经提示过
    allowDing: true,        // 允许别人叮我（响铃）
    shareActivity: true,    // 把「我正在用什么软件」发给房间里的人
    hid: false,             // 我自己把桌宠收起来了（主进程通知，见 onPetHidden）
    note: '',               // 我的木牌留言
    updateHintAt: new Map(),// fp -> 上次提醒他更新的时间（接收端防刷）
    activity: { k: '', n: '' },
    imgs: new Map(),        // 收图中的分片：fp|iid -> 聚合行
    voices: new Map(),      // 收语音中的分片：fp|iid -> 聚合行
    entering: new Map(),
    helloAt: new Map(),
    helloTimers: new Map(),  // peerId -> 下一次 hello 重试 timer
    joinCfg: null,          // 重连用的连接参数：{roomId,password,turn,relays[]}
    netGen: 0,              // 传输代号：换一次 +1，旧传输的迟到回调全部作废
    rejoinPlan: null,
    rejoinTimer: 0,
    relayTimer: 0,
    relayLogged: '',
    discoveryAt: 0,
    lastPose: null,
    lastPoseAt: 0,
    relays: { ok: 0, total: 0 }
  };

  /* ---------------- 传输薄壳 ---------------- */

  const Net = {
    join(opts, h) {
      if (!window.Trystero || typeof window.Trystero.joinRoom !== 'function') {
        throw new Error('no-trystero');
      }
      /* relayConfig.urls 与 turnConfig 的格式都是 0.26 的类型声明里定的，
         不能凭文档猜：中继是 {urls:string[]}，TURN 是 {urls,username,credential}[]。
         传字符串进去不会报错，只会被静默忽略 —— 那就是「设置里填了却不生效」。 */
      const relays = Array.isArray(opts.relays)
        ? opts.relays
        : D.resolveRelayUrls(opts.relayUrls).urls;
      const turns = P.parseTurnServers(opts.turn);
      const room = window.Trystero.joinRoom(
        {
          appId: APP_ID,
          password: opts.password || undefined,
          relayConfig: relays.length ? { urls: relays } : undefined,
          turnConfig: turns.length ? turns : undefined
        },
        opts.roomId,
        { onJoinError: h.onError }
      );
      const act = room.makeAction('qc');
      act.onMessage = (msg, meta) => h.onMessage(msg, meta && meta.peerId);
      room.onPeerJoin = (id) => h.onJoin(id);
      room.onPeerLeave = (id) => h.onLeave(id);
      return {
        send: (env, target) => act.send(env, target ? { target: target } : undefined),
        leave: () => { try { room.leave(); } catch (e) {} }
      };
    }
  };

  /* ---------------- 出站 ---------------- */

  function nextSeq(type) {
    const n = (S.seq.get(type) || 0) + 1;
    S.seq.set(type, n);
    return n;
  }

  function send(type, payload, opts) {
    if (!S.net) return false;
    const o = opts || {};
    const env = {
      v: P.VERSION,
      type: type,
      roomEpoch: S.roomEpoch,
      sessionId: S.sessionId,
      seq: nextSeq(type),
      payload: payload || {}
    };
    if (o.eventId) env.eventId = o.eventId;

    let target = null;
    if (o.peerId) {
      /* hello 重试专用：验签前还没有 fp，只能按 trystero 的 peerId 直发 */
      target = String(o.peerId);
    } else if (o.to) {
      target = S.peerIds.get(o.to) || null;
      if (!target) return false;
      env.to = o.to;
    }

    const v = P.validateEnvelope(env);
    if (!v.ok) { log('drop-out:' + v.reason); return false; }
    try {
      Promise.resolve(S.net.send(env, target)).catch(() => {
        log('send-fail:' + type);
        if (o.eventId) feedback('发送失败，请检查连接后重试');
      });
      return true;
    } catch (e) {
      log('send-fail');
      return false;
    }
  }

  const pendingReceipts = new Map();
  const resultLabels = { off: '未开启互动权限', deny: '拒绝接收互动', panic: '已开启紧急停止',
    /* 对方收起了桌宠：不是失败，是「人不在」。说清楚，别让对方反复重试。 */
    hidden: '对方正在隐身，这次先不打扰',
    cooldown: '对方设置了恶作剧间隔，请稍后再试', hour: '已达到对方设置的每小时上限', blocked: '当前窗口受保护',
    'no-window': '没有可操作的前台窗口', maximized: '前台窗口已最大化或最小化，请先还原窗口',
    'rect-fail': '无法读取窗口位置', 'restore-failed': '窗口未能归位', 'not-moved': '系统未允许移动窗口',
    taken: '鼠标被用户接管，已停止', degraded: '权限不足，未执行系统操作' };
  function feedback(text) {
    pushChat({ sys: true, text: text });
    flushFrame();
  }
  /* 互动回执（已提交 / 已接收 / 未收到）属于过程提示，不是聊天内容。
     设置里打开「隐藏互动回执提示」就全部静音；发送失败这类真错误仍走 feedback。 */
  function receiptNote(text) {
    if (S.hideReceipts) return;
    feedback(text);
  }
  /* 旧版本 / 掉线是持续状态，每点一次互动就刷一条「结果未知」太吵。
     同一类提示一分钟内最多出一次，正常回执结果不受影响。 */
  function hintOnce(text) {
    const now = Date.now();
    if (now - S.hintAt < 60000) return;
    S.hintAt = now;
    receiptNote(text);
  }

  /* 互动记账：只报「和谁」，不报动作内容。主进程按天去重，
     一天最多算一次 interact。 */
  function noteInteract(fp) {
    if (!fp) return;
    try { api.peerCommand('spark-note', { kind: 'interact', fp: String(fp) }).catch(() => {}); } catch (e) {}
  }

  function interactive(type, payload, to, localEvent, opts) {
    const peers = Array.from(S.peerIds.keys())
      .filter(fp => (!to || fp === to) && S.verified.has(S.peerIds.get(fp)));
    if (!peers.length) { feedback('未发送：房间里还没有已连接的朋友'); return false; }

    /* 只有「会回执」的对端才进等待表。0.22.1 及更早的版本根本不认识
       eventId，等 12 秒只会得到一句含糊的「结果未知」；0.22.3 虽然不
       声明能力，但确实会回，收到过一次就记住，避免把它误判成旧版。
       互动照发不误 —— 对方能不能播动画和回不回执是两回事。 */
    const ackers = [], legacy = [];
    for (const fp of peers) {
      const snap = S.table && S.table.snapshot(S.peerIds.get(fp));
      const declares = !!(snap && Array.isArray(snap.caps) && snap.caps.indexOf('ack') >= 0);
      (declares || S.ackSeen.has(fp) ? ackers : legacy).push(fp);
    }

    const id = eid();
    if (!send(type, payload, { to: to || '', eventId: id })) {
      feedback('发送失败，请重新连接'); return false;
    }
    if (localEvent) for (const fp of peers) S.events.push(Object.assign({ fp }, localEvent));

    if (legacy.length) {
      hintOnce('已发给 ' + legacy.length + ' 位朋友，但 TA 的桌宠不会回执：' +
        '请让 TA 在「好友与联机 → 设置 → 自动更新」点「立即检查」升到最新版，或重新进一次房间');
    }
    if (!ackers.length) return true;

    const row = { targets: new Set(ackers), timer: null };
    pendingReceipts.set(id, row);
    /* 叮是随手动作，不要「已提交」+「已响铃」两条系统消息；
       其余互动保留过程提示，隐藏回执开关仍然有效。 */
    if ((!opts || opts.quiet !== true) && ackers.length === peers.length) {
      receiptNote('互动已提交，等待对方回执…');
    }
    row.timer = setTimeout(() => {
      if (pendingReceipts.delete(id)) {
        hintOnce('未收到 ' + row.targets.size + ' 位朋友的回执：对方可能刚断线或窗口正忙，' +
          '请让 TA 重新进房后再试；这次执行结果无法确认');
      }
    }, 12000);
    return true;
  }
  function receipt(env, fp, result) {
    if (!env.eventId) return;
    send('ack', { ref: env.eventId, ok: !!result.ok, why: String(result.why || '').slice(0, 32),
      level: result.level || 0, kind: String(result.kind || env.type).slice(0, 16) }, { to: fp });
  }

  function readLook() {
    const el = Q.mascot.getEl();
    const wear = {};
    for (const k of P.WEAR_SLOTS) wear[k] = (el && el.dataset[k]) || 'none';
    return {
      nick: S.nick,
      skin: (el && el.dataset.skin) || 'blue',
      wear: wear,
      petScale: (Q.S && Q.S.petScale) || 1,
      area: [window.screen.availWidth || 1920, window.screen.availHeight || 1080]
    };
  }

  async function sendHello(opts) {
    let fp = '';
    let pub = '';
    let sig = '';
    try {
      const idr = await api.peerCommand('identity');
      if (idr && idr.ok) {
        fp = idr.fp;
        S.selfFp = fp;
        pub = idr.pub;
        const canonical = ['QC2-HELLO', S.roomEpoch, S.sessionId, pub].join('\n');
        sig = await api.peerCommand('sign', canonical);
      }
    } catch (e) {}

    const payload = Object.assign(readLook(), {
      fp: fp, pub: pub, sig: sig,
      /* 自己的版本号：对面右键我时，菜单标题右边显示的就是它。
         老版本收到不认识的字段会直接忽略，不影响兼容。 */
      ver: S.ver,
      /* 我是什么时候进的房。对面靠它区分「他本来就在房里」和「他跟我一起到」，
         只看「我启动了几秒」是不够的 —— 握手本身就要几秒，
         同时开机的人永远落在 5 秒窗口里，结果两边都不演入场。 */
      joinedAt: S.joinedAt || Date.now(),
      /* 木牌与活动随 hello 带一次：后进房的人立刻能看到，
         不用等 3 秒心跳。老版本不认识这两个字段，会直接忽略。 */
      note: S.note,
      /* 名片：签名和标签都很短，直接随 hello 走；头像只报「我是哪种」，
         照片本体在验签通过后单独发 ava。 */
      bio: S.bio,
      tags: S.tags,
      act: S.activity.k,
      actn: S.activity.n,
      /* 进房时就已经收着桌宠的人（从面板里进房很容易这样）：
         带着 hid 握手，对面不用等第一次心跳就知道我在隐身。 */
      hid: S.hid ? 1 : 0,
      /* 'ack' 是能力声明：对方据此判断该不该等我回执，
         老版本收到不认识的字符串会直接忽略，不影响兼容。 */
      caps: ['chat', 'duo', 'pat', 'ack', 'img', 'voice', 'recall', 'note', 'act', 'ding']
    });
    /* 没有头像就不要放 av: undefined —— validateEnvelope 会把 undefined
       当成非法值，整条 hello 被丢，表现就是「进房了但谁也看不见」。 */
    if (S.avatar) payload.av = S.avatar;
    /* 记住 hello 时带的外观，之后只有「真的变了」才补发 appearance */
    const look = lookState();
    if (look) S.lastLookKey = look.key;
    send('hello', payload, opts && opts.peerId ? { peerId: opts.peerId } : undefined);
  }

  /* 照片头像：hello 只报「我是 photo + 版本号」，图在验签通过后补一次。
     不塞 hello 是为了兼容旧版 —— 旧版 hello 上限 8192，超了整条握手会被丢。 */
  function pushAvatar(opts) {
    if (!S.on || !S.avatar || S.avatar.k !== 'photo' || !S.avatarData) return false;
    return send('ava', { v: S.avatar.v || '', d: S.avatarData },
      opts && opts.peerId ? { peerId: opts.peerId } : undefined);
  }

  /* ---------------- 入站 ---------------- */

  /* 自己的外观 + 归一化位置。
     访客层拿它画「替身」，做击掌时两只才能真的走到一起。
     读的是挂载后的 dataset，跟 80-mascot.js 的状态完全一致。 */
  function selfLook() {
    try {
      const el = Q.mascot.getEl && Q.mascot.getEl();
      if (!el || !S.anchor) return null;
      const wear = {};
      for (const k of P.WEAR_SLOTS) wear[k] = el.dataset[k] || 'none';
      return {
        skin: el.dataset.skin || 'blue',
        wear: wear,
        st: el.dataset.state || 'idle',
        md: el.dataset.mood || '',
        nx: S.anchor.nx,
        ny: S.anchor.ny
      };
    } catch (e) {
      return null;
    }
  }

  /* ---------------- 未读 ----------------
   * 只数「对面发来的真人消息」：系统提示、自己发的不算，撤回要减回去。
   * 面板在聊天页并且真的在前台时会一直说「我在看」，那段时间不累计。
   * readingAt 是心跳时间：面板被强杀 / 崩溃时不会永远停在「已读」状态。 */
  const unreadWatchers = new Set();
  function setUnread(next) {
    const v = Math.max(0, Math.min(999, Math.round(Number(next) || 0)));
    if (v === S.unread) return;
    S.unread = v;
    for (const fn of unreadWatchers) { try { fn(v); } catch (e) {} }
  }
  function readingNow() {
    return !!(S.reading && Date.now() - S.readingAt < 4000);
  }
  function markAllRead() {
    let changed = false;
    for (const m of S.chatLog) {
      if (m.unread) { m.unread = false; changed = true; }
    }
    if (changed) setUnread(0);
    return S.unread;
  }

  /* 面板要的历史：最多 500 条，超出丢最旧的。
     图片只留 id/尺寸，不留 dataURL：这份日志每 60ms 会随帧走一遍 IPC，
     塞几张原图就能把一秒钟的 IPC 撑到几十兆。缩略图由面板按需来取。 */
  function pushChat(entry, incoming, opts) {
    if (!entry) return;
    const row = {
      at: entry.at || Date.now(),
      id: String(entry.id || '').slice(0, 64),
      fp: String(entry.fp || ''),
      nick: String(entry.nick || '').slice(0, 24),
      /* 正文在进到这里之前已经按 1200 字素清洗过；
         这里不再 slice —— 按 UTF-16 截会把 emoji 的代理对切成半个。 */
      text: String(entry.text || ''),
      emoji: !!entry.emoji,
      self: !!entry.self,
      sys: !!entry.sys,
      /* 名片消息：正文只是兜底，真正的展示靠这张卡 */
      card: entry.card || null,
      /* 引用：只留摘要，原消息全文不随每条消息复制一遍 */
      quote: P.sanitizeQuote(entry.quote),
      img: entry.img ? {
        id: String(entry.img.id || '').slice(0, 64),
        w: Number(entry.img.w) || 0,
        h: Number(entry.img.h) || 0
      } : null,
      /* 语音只留 id / 时长 / 波形串，音频本体在 userData/peer-voice 里。
         波形不能留数组：这份日志每 60ms 随帧走一次 IPC。 */
      voice: entry.voice && /^[\w-]{6,48}$/.test(String(entry.voice.id || '')) ? {
        id: String(entry.voice.id),
        dur: Math.max(1, Math.min(120, Math.round(Number(entry.voice.dur) || 0))),
        pk: String(entry.voice.pk || '').slice(0, 64)
      } : null,
      recalled: !!entry.recalled,
      hidden: false,
      unread: false
    };
    if (incoming && !row.self && !row.sys && !readingNow()) {
      row.unread = true;
      setUnread(S.unread + 1);
    }
    S.chatLog.push(row);
    if (S.chatLog.length > 500) {
      const drop = S.chatLog.splice(0, S.chatLog.length - 500);
      if (drop.some((m) => m.unread)) {
        setUnread(S.unread - drop.filter((m) => m.unread).length);
      }
    }
    /* 历史 seed 不要再写回磁盘；系统消息也不存。 */
    if (!(opts && opts.seed) && !row.sys) persistRoom('put', { msg: row });
  }

  /* 房间聊天落盘只走一条 IPC：主进程按 roomId 的持久化开关决定收不收。
     不要在 60ms 的帧里写盘。 */
  function persistRoom(op, extra) {
    if (!S.roomId) return;
    try {
      api.peerCommand('chat-log-' + op, Object.assign({ roomId: S.roomId }, extra)).catch(() => {});
    } catch (e) {}
  }

  function flushFrame() {
    if (S.frameTimer) return;
    S.frameTimer = setTimeout(() => {
      S.frameTimer = 0;
      const peers = S.table
        ? S.table.list()
          .filter((p) => S.verified.has(p.peerId))
          .map((p) => ({
            fp: p.fp,
            nick: p.nick,
            skin: p.skin,
            wear: p.wear,
            nx: p.nx,
            ny: p.ny,
            st: p.st,
            md: p.md,
            mv: p.mv,
            away: p.away,
            hid: p.hid || 0,
            note: p.note || '',
            bio: p.bio || '',
            tags: Array.isArray(p.tags) ? p.tags : [],
            av: p.av || null,
            avReady: p.av ? (p.av.k !== 'photo' || S.avatars.has(p.fp)) : false,
            act: p.act || '',
            actn: p.actn || '',
            ver: p.ver || '',
            owner: !!S.ownerFp && p.fp === S.ownerFp,
            state: p.state,
            lost: p.state === 'suspect',
            entering: S.entering.get(p.fp) !== false,
            conn: 'connected',
            via: '',
            rtt: 0
          }))
        : [];
      const events = S.events.splice(0, S.events.length);
      try {
        api.sendPeerFrame({
          peers: peers, events: events, room: S.roomLabel, roomId: S.roomId,
          relays: S.relays,
          joined: !!S.on, self: selfLook(), chat: S.chatLog.slice(-500),
          unread: S.unread,
          /* 房主标识：成员行据此画「房主」；selfFp 用来判断「你也是房主」 */
          ownerFp: S.ownerFp, selfFp: S.selfFp
        });
      } catch (e) {}
    }, 60);
  }

  /* ---------------- 照片 ----------------
   * 一张照片切成若干条 img 信封，每片 12000 个 base64 字符。
   * 为什么是 12000：trystero 在 16KB 附近会从「直发」切到「先发文件提案」，
   * 而访客层只接了 onMessage —— 超过就会静默收不到。
   *
   * 接收端按 (发送者, 图片 id) 聚合。集齐后交给主进程落盘 + 生成缩略图，
   * 渲染层只保留 id 和尺寸，避免聊天记录把原图带着到处跑。
   */
  const IMG_CHUNK = 12000;
  const IMG_MAX_CHUNKS = 120;
  const IMG_MAX_BYTES = 4 * 1024 * 1024;
  const IMG_TIMEOUT = 45000;

  /* 媒体落盘是异步的：分片拼完 → 交给主进程存 → 回来再写聊天记录。
     这中间用户可能已经切房或退房。用「房间号 + 会话号」当凭据：
       - 切房：connect() 换 sessionId，凭据对不上
       - 退房：roomId 清空，凭据对不上
       - 只是信令重连：两者都不变，正在收的图不会被打断
     不带这个检查的话，A 房的照片会在 B 房的聊天记录里冒出来。 */
  function roomToken() { return { room: S.roomId, session: S.sessionId }; }
  function sameRoom(t) {
    return !!t && !!S.roomId && t.room === S.roomId && t.session === S.sessionId;
  }

  function parseDataUrl(s) {
    const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(s || ''));
    if (!m) return null;
    return { mime: m[1], b64: m[2] };
  }

  function dropImage(key) {
    const row = S.imgs.get(key);
    if (!row) return;
    clearTimeout(row.timer);
    S.imgs.delete(key);
  }

  async function sendImage(dataUrl, name, w, h) {
    const p = parseDataUrl(dataUrl);
    if (!p) return { ok: false, reason: 'bad-image' };
    if (!S.on) return { ok: false, reason: 'offline' };
    const token = roomToken();
    /* 没有已连接的人就别「发」了：trystero 对空房间也会 resolve，
       不先看一眼会变成「本机存了一张、聊天记录里也显示发出去了」。 */
    const audience = S.table
      ? S.table.list().filter((x) => S.verified.has(x.peerId))
      : [];
    if (!audience.length) return { ok: false, reason: 'nobody' };
    const n = Math.ceil(p.b64.length / IMG_CHUNK);
    if (!n || n > IMG_MAX_CHUNKS) return { ok: false, reason: 'too-big' };

    const iid = eid();
    for (let i = 0; i < n; i++) {
      /* 分片发到一半切了房：剩下的片不能继续怼进新房间 */
      if (!sameRoom(token)) return { ok: false, reason: 'left' };
      const piece = p.b64.slice(i * IMG_CHUNK, (i + 1) * IMG_CHUNK);
      const ok = send('img', { iid: iid, idx: i, n: n, m: p.mime, d: piece },
        { eventId: iid + '-' + i });
      if (!ok) return { ok: false, reason: 'send-fail' };
      /* 每 6 片让出一次事件循环：一口气怼 40 条会把状态泵和拖拽帧饿住 */
      if (i % 6 === 5) await new Promise((r) => setTimeout(r, 16));
    }

    let saved = null;
    try {
      saved = await api.peerCommand('image-in', {
        iid: iid, data: dataUrl, w: Number(w) || 0, h: Number(h) || 0, name: String(name || '')
      });
    } catch (e) {}
    if (!saved || !saved.ok) return { ok: false, reason: 'save-fail' };
    /* 存盘期间切房/退房：这张图不该出现在新房间的聊天里 */
    if (!sameRoom(token)) return { ok: false, reason: 'left' };

    pushChat({
      id: iid, fp: 'self', nick: S.nick || '我', self: true,
      img: { id: iid, w: saved.w || Number(w) || 0, h: saved.h || Number(h) || 0 }
    });
    flushFrame();
    return { ok: true, id: iid };
  }

  function onImgChunk(env, fp, snap) {
    const q = env.payload || {};
    const iid = String(q.iid || '');
    const idx = Number(q.idx);
    const n = Number(q.n);
    const mime = String(q.m || '');
    if (!/^[\w-]{6,48}$/.test(iid)) return;
    if (!Number.isInteger(idx) || !Number.isInteger(n)) return;
    if (n < 1 || n > IMG_MAX_CHUNKS || idx < 0 || idx >= n) return;
    if (!/^image\/(jpeg|png|webp)$/.test(mime)) return;
    const d = String(q.d || '');
    if (d.length > IMG_CHUNK) return;

    const key = fp + '|' + iid;
    let row = S.imgs.get(key);
    if (!row) {
      /* 同时在收的图最多 6 张：多人房里有人连发时，先丢最旧的那张，
         宁可让一张失败，也别把内存吃光。 */
      if (S.imgs.size >= 6) dropImage(S.imgs.keys().next().value);
      row = {
        iid: iid, fp: fp, nick: String((snap && snap.nick) || ''), n: n, mime: mime,
        parts: new Array(n), got: 0, bytes: 0, timer: 0
      };
      row.timer = setTimeout(() => dropImage(key), IMG_TIMEOUT);
      S.imgs.set(key, row);
    }
    if (row.n !== n || row.mime !== mime) return;

    if (row.parts[idx] == null) {
      row.parts[idx] = d;
      row.got++;
      row.bytes += d.length;
      if (row.bytes > IMG_MAX_BYTES) { dropImage(key); return; }
    }
    if (row.got < row.n) return;

    clearTimeout(row.timer);
    S.imgs.delete(key);
    const b64 = row.parts.join('');
    if (!/^[A-Za-z0-9+/=]+$/.test(b64)) return;
    finishImage(row, 'data:' + row.mime + ';base64,' + b64);
  }

  async function finishImage(row, dataUrl) {
    const token = roomToken();
    let saved = null;
    try {
      saved = await api.peerCommand('image-in', {
        iid: row.iid, data: dataUrl, from: row.fp, nick: row.nick
      });
    } catch (e) {}
    if (!sameRoom(token)) return;      // 落盘期间切房：迟到结果不进新聊天
    if (!saved || !saved.ok) {
      feedback('收到一张照片，但没能保存（可能太大或格式不支持）');
      return;
    }
    const img = { id: row.iid, w: saved.w || 0, h: saved.h || 0 };
    pushChat({ id: row.iid, fp: row.fp, nick: row.nick, text: '', img: img }, true);
    /* 桌面气泡也看一眼缩略图：缩略图只在这一次事件里带，不进聊天记录 */
    S.events.push({
      k: 'chat', fp: row.fp, nick: row.nick, text: '', ms: 5400,
      mid: row.iid,
      img: { id: row.iid, thumb: String(saved.thumb || ''), w: img.w, h: img.h }
    });
    flushFrame();
  }

  /* ---------------- 语音 ----------------
   * 和照片同一条思路：一段语音切成 10000 字符的 base64 片。
   * 30 秒 / 24kbps 约 90KB，base64 120KB，12 片就发完。
   * 片比照片小一档：信封里还带时长和波形，整体要压在 trystero 的 16KB 线下。
   */
  const VOICE_CHUNK = 10000;
  const VOICE_MAX_CHUNKS = 80;
  const VOICE_MAX_B64 = 2 * 1024 * 1024;
  const VOICE_TIMEOUT = 45000;

  function parseAudioUrl(s) {
    const m = /^data:(audio\/(?:webm|ogg|mp4|x-m4a|mpeg))(?:;[^,]*)?;base64,([A-Za-z0-9+/=]+)$/
      .exec(String(s || ''));
    if (!m) return null;
    return { mime: m[1], b64: m[2] };
  }

  function dropVoice(key) {
    const row = S.voices.get(key);
    if (!row) return;
    clearTimeout(row.timer);
    S.voices.delete(key);
  }

  function cleanPeaks(v) {
    if (!Array.isArray(v)) return [];
    const out = [];
    for (const x of v.slice(0, 48)) {
      const n = Number(x);
      if (!Number.isFinite(n)) continue;
      out.push(Math.max(0, Math.min(1, Math.round(n * 100) / 100)));
    }
    return out;
  }

  async function sendVoice(q) {
    const p = parseAudioUrl(q && q.data);
    if (!p) return { ok: false, reason: 'bad-voice' };
    if (!S.on) return { ok: false, reason: 'offline' };
    const token = roomToken();
    const audience = S.table
      ? S.table.list().filter((x) => S.verified.has(x.peerId))
      : [];
    if (!audience.length) return { ok: false, reason: 'nobody' };
    if (p.b64.length > VOICE_MAX_B64) return { ok: false, reason: 'too-big' };
    const n = Math.ceil(p.b64.length / VOICE_CHUNK);
    if (!n || n > VOICE_MAX_CHUNKS) return { ok: false, reason: 'too-big' };

    const iid = eid();
    const dur = Math.max(1, Math.min(120, Math.round(Number(q.dur) || 0)));
    const peaks = cleanPeaks(q.peaks);
    for (let i = 0; i < n; i++) {
      if (!sameRoom(token)) return { ok: false, reason: 'left' };
      const ok = send('voice', {
        iid: iid, idx: i, n: n, m: p.mime, dur: dur,
        /* 波形只跟第一片：48 个数字挂在每片上纯属浪费带宽 */
        pk: i === 0 ? peaks : undefined,
        d: p.b64.slice(i * VOICE_CHUNK, (i + 1) * VOICE_CHUNK)
      }, { eventId: iid + '-' + i });
      if (!ok) return { ok: false, reason: 'send-fail' };
      if (i % 6 === 5) await new Promise((r) => setTimeout(r, 16));
    }

    let saved = null;
    try {
      saved = await api.peerCommand('voice-in', {
        iid: iid, data: q.data, dur: dur, peaks: peaks
      });
    } catch (e) {}
    if (!saved || !saved.ok) return { ok: false, reason: 'save-fail' };
    if (!sameRoom(token)) return { ok: false, reason: 'left' };

    pushChat({
      id: iid, fp: 'self', nick: S.nick || '我', self: true,
      voice: { id: iid, dur: saved.dur || dur, pk: P.packPeaks(saved.peaks || peaks, 32) }
    });
    flushFrame();
    return { ok: true, id: iid };
  }

  function onVoiceChunk(env, fp, snap) {
    const q = env.payload || {};
    const iid = String(q.iid || '');
    const idx = Number(q.idx);
    const n = Number(q.n);
    const mime = String(q.m || '');
    if (!/^[\w-]{6,48}$/.test(iid)) return;
    if (!Number.isInteger(idx) || !Number.isInteger(n)) return;
    if (n < 1 || n > VOICE_MAX_CHUNKS || idx < 0 || idx >= n) return;
    if (!/^audio\/(webm|ogg|mp4|x-m4a|mpeg)$/.test(mime)) return;
    const d = String(q.d || '');
    if (d.length > VOICE_CHUNK) return;

    const key = fp + '|' + iid;
    let row = S.voices.get(key);
    if (!row) {
      /* 同时收的语音最多 4 条：一边发一边收也不至于把内存吃光 */
      if (S.voices.size >= 4) dropVoice(S.voices.keys().next().value);
      row = {
        iid: iid, fp: fp, nick: String((snap && snap.nick) || ''), n: n, mime: mime,
        parts: new Array(n), got: 0, bytes: 0, dur: 0, peaks: [], timer: 0
      };
      row.timer = setTimeout(() => dropVoice(key), VOICE_TIMEOUT);
      S.voices.set(key, row);
    }
    if (row.n !== n || row.mime !== mime) return;
    row.dur = Math.max(row.dur, Math.max(0, Math.min(120, Number(q.dur) || 0)));
    if (!row.peaks.length && Array.isArray(q.pk)) row.peaks = cleanPeaks(q.pk);

    if (row.parts[idx] == null) {
      row.parts[idx] = d;
      row.got++;
      row.bytes += d.length;
      if (row.bytes > VOICE_MAX_B64) { dropVoice(key); return; }
    }
    if (row.got < row.n) return;

    clearTimeout(row.timer);
    S.voices.delete(key);
    const b64 = row.parts.join('');
    if (!/^[A-Za-z0-9+/=]+$/.test(b64)) return;
    finishVoice(row, 'data:' + row.mime + ';base64,' + b64);
  }

  async function finishVoice(row, dataUrl) {
    const token = roomToken();
    let saved = null;
    try {
      saved = await api.peerCommand('voice-in', {
        iid: row.iid, data: dataUrl, dur: row.dur, peaks: row.peaks
      });
    } catch (e) {}
    if (!sameRoom(token)) return;      // 落盘期间切房：迟到结果不进新聊天
    if (!saved || !saved.ok) {
      feedback('收到一条语音，但没能保存（可能太大或格式不支持）');
      return;
    }
    pushChat({
      id: row.iid, fp: row.fp, nick: row.nick, text: '',
      voice: { id: row.iid, dur: saved.dur || row.dur, pk: P.packPeaks(saved.peaks || row.peaks, 32) }
    }, true);
    flushFrame();
  }

  function sinceConnect() {
    return Math.round(performance.now() - (S.sessionStart || performance.now()));
  }

  function clearRejoinTimer() {
    if (S.rejoinTimer) { clearTimeout(S.rejoinTimer); S.rejoinTimer = 0; }
  }

  function clearHelloTimer(peerId) {
    const t = S.helloTimers.get(peerId);
    if (t) clearTimeout(t);
    S.helloTimers.delete(peerId);
  }

  function clearHelloTimers() {
    for (const t of S.helloTimers.values()) clearTimeout(t);
    S.helloTimers.clear();
  }

  /* 每一代传输都有自己的回调；旧传输迟到的 onJoin/onMessage 在这里作废。
     onError 只比代号：它可能在 S.on 置真之前同步触发。 */
  function handlersFor(gen) {
    const live = () => gen === S.netGen && S.on;
    return {
      onJoin: (id) => { if (live()) onJoin(id); },
      onLeave: (id) => { if (live()) onLeave(id); },
      onMessage: (m, id) => { if (live()) onMessage(m, id); },
      onError: (e) => { if (gen === S.netGen) onError(e); }
    };
  }

  function openTransport(gen) {
    const c = S.joinCfg;
    return Net.join({
      roomId: c.roomId,
      password: c.password,
      turn: c.turn,
      relays: c.relays
    }, handlersFor(gen));
  }

  function scheduleRejoin() {
    clearRejoinTimer();
    if (!S.on || !S.rejoinPlan) return;
    const step = S.rejoinPlan.next(S.table ? S.table.list().length : 0);
    if (!step) return;
    const gen = S.netGen;
    S.rejoinTimer = setTimeout(() => {
      S.rejoinTimer = 0;
      signalRejoin(gen, step);
    }, step.delayMs);
  }

  /* 只重建信令：不碰 chatLog / sessionId / seq / unread / joined / roomId。
     必须先 leave 再 join —— Trystero 对同一 appId+roomId 会直接返回旧房间。 */
  function signalRejoin(gen, step) {
    if (gen !== S.netGen || !S.on) return;
    if (S.table && S.table.list().length) {
      if (S.rejoinPlan) S.rejoinPlan.stop('peer');
      return;
    }
    milestone('signal-rejoin n=' + step.attempt + ' at=' + sinceConnect());
    const old = S.net;
    S.net = null;
    S.netGen++;
    clearHelloTimers();
    try { if (old) old.leave(); } catch (e) {}
    const g = S.netGen;
    try {
      S.net = openTransport(g);
    } catch (e) {
      reportConnect(false, String((e && e.message) || e));
      if (S.rejoinPlan) S.rejoinPlan.stop('connect');
      return;
    }
    scheduleRejoin();
  }

  function updateRelayHealth() {
    let socks = null;
    try {
      socks = window.Trystero && window.Trystero.getRelaySockets && window.Trystero.getRelaySockets();
    } catch (e) {}
    if (!socks) return;
    let ok = 0;
    let total = 0;
    for (const url of Object.keys(socks)) {
      total++;
      const s = socks[url];
      if (s && s.readyState === 1) ok++;
    }
    S.relays = { ok: ok, total: total };
    const tag = ok + '/' + total;
    if (tag !== S.relayLogged) {
      S.relayLogged = tag;
      milestone('relay-health ' + tag);
    }
  }

  function startRelayWatch() {
    updateRelayHealth();
    if (S.relayTimer) clearInterval(S.relayTimer);
    S.relayTimer = setInterval(updateRelayHealth, 5000);
  }

  /* 绝对时刻 2s / 5.5s / 10s；用 helloAt 换算剩余时间，避免嵌套累加。
     以前只发一次，5 秒没验完就 onLeave —— 而 trystero 的 onPeerJoin
     对同一条连接只触发一次，被删掉的人要到重连才回得来。 */
  function scheduleHelloRetry(peerId, i) {
    if (!S.on || !S.table || !S.table.has(peerId) || S.verified.has(peerId)) return;
    const at = D.HELLO_RETRY_AT[i];
    if (at == null) return;
    const started = S.helloAt.get(peerId);
    const elapsed = performance.now() - (started == null ? performance.now() : started);
    const delay = Math.max(250, at - elapsed);
    const gen = S.netGen;
    const timer = setTimeout(() => {
      S.helloTimers.delete(peerId);
      if (gen !== S.netGen || !S.on || !S.table || !S.table.has(peerId) || S.verified.has(peerId)) return;
      milestone('hello-retry n=' + (i + 1) + ' peer=' + shortId(peerId));
      sendHello({ peerId: peerId });
      scheduleHelloRetry(peerId, i + 1);
    }, delay);
    S.helloTimers.set(peerId, timer);
  }

  function onJoin(peerId) {
    if (!S.table) return;
    const fresh = !S.table.has(peerId);
    if (!S.table.add(peerId, performance.now())) {
      log('room-full');
      /* 本地人数上限比房间的小时，别人看得见你、你看不见别人，
         而界面上什么都不说 —— 这是最难自己查出原因的一类「连不上」。
         给一条能行动的提示，一次会话只提示一次。 */
      if (!S.fullHinted) {
        S.fullHinted = true;
        pushChat({
          sys: true,
          text: (S.isLobby ? '大厅已满' : '房间人数超过上限') + '（' + S.maxPeople +
            ' 人），后来的成员暂时看不到。等有人离开后再进来。'
        });
        flushFrame();
      }
      return;
    }
    if (!fresh) return;                 // 重复 onPeerJoin：不重排、不重发
    S.helloAt.set(peerId, performance.now());
    if (S.rejoinPlan) S.rejoinPlan.notePeer();
    clearRejoinTimer();
    milestone('peer-join peer=' + shortId(peerId) + ' ms=' + sinceConnect());
    sendHello();
    scheduleHelloRetry(peerId, 0);
  }

  function onLeave(peerId) {
    helloChecks.delete(peerId);
    clearHelloTimer(peerId);
    const fp = S.peerFp.get(peerId);
    const snap = S.table ? S.table.snapshot(peerId) : null;
    const wasVerified = S.verified.has(peerId);
    if (S.table) S.table.remove(peerId);
    S.peerFp.delete(peerId);
    S.verified.delete(peerId);
    S.helloAt.delete(peerId);
    if (fp) {
      S.peerIds.delete(fp);
      S.entering.delete(fp);
    }
    if (wasVerified && snap && snap.nick) {
      pushChat({ sys: true, text: snap.nick + ' 离开了房间' });
    }
    flushFrame();
  }

  const helloChecks = new Map();
  function verifyHello(env, peerId) {
    const q = env.payload || {};
    const fp = String(q.fp || '');
    const pub = String(q.pub || '');
    const sig = String(q.sig || '');
    if (!fp || !pub || !sig) {
      log('hello-unsigned');
      onLeave(peerId);
      return;
    }
    const canonical = ['QC2-HELLO', env.roomEpoch, env.sessionId, pub].join('\n');
    const sid = S.sessionId;
    const gen = S.netGen;
    const ticket = {};
    helloChecks.set(peerId, ticket);
    const live = () => sid === S.sessionId && gen === S.netGen && S.on &&
      S.table && S.table.has(peerId) && helloChecks.get(peerId) === ticket;
    Promise.resolve(api.peerCommand('verify', { pub: pub, canonical: canonical, sig: sig }))
      .then((r) => {
        /* 验签是异步的：这期间可能已经离开房间或换了会话，
           不认会话就会把刚清空的表又写脏（退房后还冒出「X 加入了房间」）。 */
        if (!live()) return;
        if (!r || !r.ok || r.fp !== fp) {
          log('verify-fail');
          onLeave(peerId);
          return;
        }
        const first = !S.verified.has(peerId);
        /* 同一个安装指纹只允许一个活动端点。
           hello 的签名只绑了 roomEpoch/sessionId/pub，没有绑传输 peerId：
           同房间的成员可以把别人的 hello 原样转发，让所有人把「他」的
           peerId 映射到转发者身上（私聊/定向互动就会发给错的人）。
           这里用「旧端点还新鲜就不让位」压住重放：
           state 最多 3 秒一条，8 秒内还在发消息的旧连接视为活动。
           旧连接确实断了（超过 8 秒没动静）就静默让位给重连的新连接。 */
        const prev = S.peerIds.get(fp);
        if (prev && prev !== peerId) {
          const prevSnap = S.table.snapshot(prev);
          const alive = !!prevSnap && S.verified.has(prev);
          const freshPrev = alive &&
            (performance.now() - (Number(prevSnap.lastSeen) || 0) < 8000);
          if (freshPrev) {
            log('dup-identity');
            onLeave(peerId);
            return;
          }
          if (alive) {
            /* 同一身份换连接：不刷「离开了房间」，只把这条件收干净 */
            helloChecks.delete(prev);
            clearHelloTimer(prev);
            S.table.remove(prev);
            S.peerFp.delete(prev);
            S.verified.delete(prev);
            S.helloAt.delete(prev);
            S.entering.delete(fp);
          }
        }
        api.peerCommand('friends-met', {fp:fp,pub:pub,nick:P.sanitizeText(q.nick,24)}).catch(()=>{});
        S.peerFp.set(peerId, fp);
        S.peerIds.set(fp, peerId);
        S.verified.add(peerId);
        /* 验签通过，这时才把 hello 的内容折进成员表 */
        S.table.apply(peerId, env, performance.now());
        clearHelloTimer(peerId);
        if (first) {
          const started = S.helloAt.get(peerId);
          milestone('hello-ok ms=' +
            Math.round(performance.now() - (started == null ? performance.now() : started)) +
            ' peer=' + shortId(peerId));
          /* 他是不是「我来之前就在房里」的人？
             比两边的进房时刻，而不是比「我启动了几秒」。
             时钟都走 NTP 时误差在 1 秒内，8 秒容差够用；
             老版本没带 joinedAt 就当他跟我一起到，照常演入场。 */
          const mine = S.joinedAt || 0;
          const theirs = Number(q.joinedAt) || 0;
          const alreadyHere = !!(mine && theirs && theirs < mine - 8000);
          S.entering.set(fp, !alreadyHere);

          const nick = P.sanitizeText(q.nick, 24) || '有人';
          /* 房里本来就有的人不该在我这儿刷「X 加入了房间」——
             进 8 人房会一口气刷 7 条，而且事实相反。 */
          if (!alreadyHere) {
            pushChat({ sys: true, text: nick + ' 加入了房间' });
          }
          if (!S.discoveryAt) {
            S.discoveryAt = performance.now();
            milestone('discovery-ok ms=' + sinceConnect() + ' peers=' + S.verified.size +
              ' relays=' + S.relays.ok + '/' + S.relays.total);
            /* 有人验签通过就说明数据通道真的通了：把之前某个中继失败留下的
               「连接异常」清掉，别让面板一直红着。 */
            reportConnect(true, '');
          }
        }
        /* 重复 hello 只刷新成员表，绝不再刷一条「加入了房间」 */
        flushFrame();
        /* 对方后进房时错过了我进房那次广播；验签通过后单独补一张。 */
        if (first) setTimeout(() => { if (live()) pushAvatar({ peerId: peerId }); }, 120);
      })
      .catch(() => { if (live()) onLeave(peerId); });
  }

  function onMessage(env, peerId) {
    if (!env || !peerId || !S.table) return;

    const v = P.validateEnvelope(env);
    if (!v.ok) { log('drop:' + v.reason); return; }

    if (!S.table.has(peerId)) {
      /* trystero 的 onPeerJoin 偶尔晚于第一条消息：hello 先到、表里没这个人。
         以前直接丢 → 5 秒后判超时把人删掉 → 永远连不上。 */
      if (!S.on || env.type !== 'hello') return;
      onJoin(peerId);
      if (!S.table.has(peerId)) return;
    }

    /* 序号窗口按「连接」划分，不能只用 sessionId：
       sessionId 是对方在信封里自己声明的，同房间的恶意成员可以抄一个
       已验证成员的 sessionId，用一条大 seq 把人家后面的消息全挤掉。
       键里带上 transport peerId，每条连接一条独立的单调线。
       先确认连接在表里再记账，未认证连接连窗口都碰不到。 */
    if (!S.seqWin.accept(peerId + '|' + env.sessionId, env.type, env.seq)) {
      log('drop-seq');
      return;
    }

    if (env.eventId && S.dedupe.seen(env.eventId, performance.now())) {
      log('drop-dup');
      return;
    }

    const cost = P.COST[env.type] == null ? 1 : P.COST[env.type];
    const media = env.type === 'img' || env.type === 'voice';
    /* 笔迹单独一只桶：10Hz 的峰值用聊天那只桶会整批丢包。 */
    const bucket = media ? S.imgLimiter : (env.type === 'draw' ? S.drawLimiter : S.limiter);
    if (!bucket.take(peerId, media ? 1 : cost, performance.now())) {
      log('rate-limited:' + env.type);
      return;
    }

    if (env.type === 'hello') {
      /* 验签通过前不写成员表：未认证连接不能改昵称、外观、caps 或状态。
         以前先 apply 再验签，未认证身份会有几秒的生效窗口。 */
      verifyHello(env, peerId);
      return;
    }

    if (!S.verified.has(peerId)) return;   // 没验签的一律不理

    const snap = S.table.apply(peerId, env, performance.now());
    if (!snap) return;
    const fp = snap.fp || S.peerFp.get(peerId) || '';

    switch (env.type) {
      case 'friend':
        api.peerCommand('friends-offer-in', {fp:fp,secret:env.payload.secret}).catch(()=>{});
        break;
      case 'chat': {
        /* mid 是这条消息的稳定 id：撤回时两边都靠它对上号。
           老版本没有 mid，就退回信封的 eventId（它本来就是这条消息的 id）。 */
        const mid = String(env.payload.mid || env.eventId || '').slice(0, 64);
        const inCard = P.sanitizeCard(env.payload.card);
        const inQuote = P.sanitizeQuote(env.payload.quote);
        S.events.push({
          k: 'chat',
          fp: fp,
          mid: mid,
          nick: String(env.payload.nick || snap.nick || '有人').slice(0, 24),
          text: P.sanitizeChatText(env.payload.text, 1200),
          emoji: !!env.payload.emoji,
          card: inCard,
          quote: inQuote,
          ms: P.clampNum(env.payload.ms, 1200, 8000, 4200)
        });
        pushChat({
          id: mid,
          fp: fp,
          nick: String(env.payload.nick || snap.nick || '有人'),
          text: P.sanitizeChatText(env.payload.text, 1200),
          emoji: !!env.payload.emoji,
          card: inCard,
          quote: inQuote
        }, true);
        break;
      }

      case 'recall': {
        /* 只认「这条消息原本就是他发的」：不能撤回别人的话。 */
        const ref = String(env.payload.ref || '').slice(0, 64);
        if (!ref) break;
        let hit = false;
        for (let i = S.chatLog.length - 1; i >= 0; i--) {
          const m = S.chatLog[i];
          if (m.id === ref && m.fp === fp && !m.self) {
            /* 这条还没被看到：撤回相当于「没来过」，未读要减回去 */
            if (m.unread) { m.unread = false; setUnread(S.unread - 1); }
            m.recalled = true;
            m.text = '';
            m.img = null;
            m.voice = null;
            m.quote = null;
            hit = true;
            break;
          }
        }
        if (hit) persistRoom('recall', { id: ref });
        S.events.push({ k: 'recall', fp: fp, id: ref });
        break;
      }

      case 'img':
        onImgChunk(env, fp, snap);
        break;

      case 'voice':
        onVoiceChunk(env, fp, snap);
        break;

      case 'ava': {
        /* 照片头像：只有在 hello 里声明过 photo 的人才收，且必须是
           我们裁过尺寸的 dataURL（防止有人拿它当大文件通道）。 */
        const av = snap.av;
        if (!av || av.k !== 'photo') break;
        const d = String(env.payload.d || '');
        if (!/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(d) || d.length > 7600) break;
        if (av.v && env.payload.v && String(env.payload.v) !== av.v) break;
        S.avatars.set(fp, d);
        try { api.peerCommand('avatar-cache-put', { fp: fp, data: d }).catch(() => {}); } catch (e) {}
        flushFrame();
        break;
      }

      /* 自习室：渲染层不认识业务状态，原样交给主进程的 peer-study 校验。
         这里不落成员表、不记账 —— host 之外的任何结论都不可信。 */
      case 'study':
        api.peerCommand('study-in', { payload: env.payload, fp: fp }).catch(() => {});
        break;

      /* 游戏：状态和规则都由主进程判，渲染层只转发。 */
      case 'game':
        api.peerCommand('game-in', { payload: env.payload, fp: fp }).catch(() => {});
        break;
      case 'draw':
        api.peerCommand('game-draw-in', { payload: env.payload, fp: fp }).catch(() => {});
        break;

      case 'action':
        S.events.push({ k: 'action', fp: fp, id: String(env.payload.id || 'hello').slice(0, 24) });
        noteInteract(fp);
        break;

      case 'effect':
        /* 我在隐身：摸头这类「看得见的互动」不该照单全收 ——
           对方点的是屏幕上那只，而我这只已经收起来了。回执如实说。 */
        if (env.payload.k === 'pat' && S.hid) { receipt(env, fp, { ok: false, why: 'hidden' }); break; }
        if (env.payload.k === 'pat') { S.events.push({ k: 'pat', fp: fp }); noteInteract(fp); receipt(env, fp, { ok: true }); }
        /* 「他那边有提醒」：只有信号，没有文字 */
        else if (env.payload.k === 'notice') S.events.push({ k: 'notice', fp: fp });
        /* 叮：对方点铃铛，我这边响一声。声音在主窗放 —— 访客层可能因为
           共享屏幕 / 隐藏客人被临时收起，主窗一直在。 */
        else if (env.payload.k === 'ding') {
          if (!S.allowDing) { receipt(env, fp, { ok: false, why: 'off' }); break; }
          try { if (Q.peerExtra) Q.peerExtra.playDing(); } catch (e) {}
          noteInteract(fp);
          try { api.sayLocal('🔔 ' + String(snap.nick || '朋友').slice(0, 24) + ' 叮了你一下', 5200); } catch (e) {}
          S.events.push({ k: 'ding', fp: fp });
          receipt(env, fp, { ok: true, kind: 'ding' });
        }
        /* 「你的版本旧了，去更新」——对方在右键菜单里点的。
           一分钟内同一个人只提醒一次，免得连点刷屏。 */
        else if (env.payload.k === 'update') {
          const now = Date.now();
          if (now - (S.updateHintAt.get(fp) || 0) > 60000) {
            S.updateHintAt.set(fp, now);
            const who = String(snap.nick || '朋友').slice(0, 24);
            const ver = String(env.payload.ver || '').slice(0, 16);
            pushChat({
              sys: true,
              text: who + ' 提醒你更新桌宠' +
                (ver ? '（TA 是 v' + ver + '，你是 v' + (S.ver || '未知') + '）' : '') +
                '：到「好友与联机 → 设置」里点检查更新。'
            });
            try { api.sayLocal('该更新啦：' + who + ' 提醒你', 6500); } catch (e) {}
          }
        }
        break;

      case 'duo':
        /* 隐身时不做双人动作：击掌要两只真的碰到一起，
           我这边连自己都不在屏幕上，演出来只会是一只半透明的鬼在挥手。 */
        if (S.hid) { receipt(env, fp, { ok: false, why: 'hidden' }); break; }
        S.events.push({ k: 'duo', fp: fp, id: String(env.payload.id || 'duo_wave').slice(0, 24) });
        noteInteract(fp);
        receipt(env, fp, { ok: true });
        break;

      case 'prank':
        /* 隐身时直接把门关上，连主进程都不进：L2/L3 会晃窗口、抢鼠标，
           而我的窗口根本不在屏幕上。 */
        if (S.hid) { receipt(env, fp, { ok: false, why: 'hidden' }); break; }
        /* 恶作剧不在渲染层做授权：一律交给主进程判断，
           它掌握配置、频控和系统执行器。 */
        try {
          Promise.resolve(api.peerCommand('prank-in', {
            fromFp: fp,
            fromNick: snap.nick || '',
            kind: String(env.payload.kind || '').slice(0, 24),
            level: P.clampNum(env.payload.level, 1, 3, 1),
            msgId: env.eventId || ''
          })).then(r => receipt(env, fp, r || { ok: false, why: 'error' }))
            .catch(() => receipt(env, fp, { ok: false, why: 'error' }));
        } catch (e) {}
        break;

      case 'ack': {
        const r = env.payload;
        S.ackSeen.add(fp);   // 兼容「会回执但没声明能力」的 0.22.3
        const row = pendingReceipts.get(r.ref);
        if (!row || !row.targets.delete(fp)) break;
        if (!row.targets.size) { clearTimeout(row.timer); pendingReceipts.delete(r.ref); }
        const name = String(snap.nick || '朋友').slice(0, 24);
        receiptNote(name + '：' + (!r.ok ? (resultLabels[r.why] || '执行失败，请稍后重试')
          : r.kind === 'ding' ? '铃铛已经响了'
          : r.kind === 'prank' && r.level > 1 ? '已执行系统互动'
          : '已接收，动画已交给播放队列'));
        break;
      }
      case 'bye':
        onLeave(peerId);
        return;

      case 'ping':
        send('pong', { at: Date.now() });
        break;

      default:
        break;
    }

    flushFrame();
  }

  /* 外观（皮肤 + 五个配饰槽）变了就补发一条 appearance。
     进房时的 hello 已经带过一次，但用户进房后再换装，
     对面如果不收这条就会一直停在旧样子。
     用 400ms 轮询而不是 MutationObserver：换装可能连着改好几个 dataset，
     轮询天然把一串变化合并成一次，也不会漏掉任何写法的改动。 */
  function lookState() {
    const el = Q.mascot.getEl && Q.mascot.getEl();
    if (!el) return null;
    const wear = {};
    for (const k of P.WEAR_SLOTS) wear[k] = el.dataset[k] || 'none';
    const skin = el.dataset.skin || 'blue';
    const petScale = Number((Q.S && Q.S.petScale) || 1);
    const key = skin + '|' + P.WEAR_SLOTS.map((k) => wear[k]).join(',') + '|' + petScale;
    return { skin: skin, wear: wear, petScale: petScale, key: key };
  }

  function pumpLook() {
    if (!S.on) return;
    const cur = lookState();
    if (!cur) return;
    if (cur.key === S.lastLookKey) return;
    S.lastLookKey = cur.key;
    send('appearance', { skin: cur.skin, wear: cur.wear, petScale: cur.petScale });
  }

  /* ---------------- 位姿泵 ---------------- */

  function pumpState(force) {
    if (!S.on || !S.anchor) return;
    const el = Q.mascot.getEl();
    if (!el) return;

    const now = performance.now();
    const cur = {
      nx: S.anchor.nx,
      ny: S.anchor.ny,
      st: el.dataset.state || 'idle',
      md: el.dataset.mood || '',
      mv: el.dataset.walk === '1' ? 1 : 0,
      away: document.hidden ? 1 : 0,
      /* 隐身（自己收起了桌宠）。和 away 分开：away 是「窗口不可见」,
         这个是「我主动躲起来」，对面据此画半透明 + 标「隐身中」。 */
      hid: S.hid ? 1 : 0,
      note: S.note,
      act: S.shareActivity ? S.activity.k : '',
      actn: S.shareActivity ? S.activity.n : ''
    };

    const last = S.lastPose;
    let changed = !last;
    if (last) {
      if (Math.abs(cur.nx - last.nx) > 0.002) changed = true;
      if (Math.abs(cur.ny - last.ny) > 0.002) changed = true;
      if (cur.st !== last.st || cur.md !== last.md ||
          cur.mv !== last.mv || cur.away !== last.away || cur.hid !== last.hid ||
          cur.note !== last.note || cur.act !== last.act || cur.actn !== last.actn) changed = true;
    }
    const since = now - S.lastPoseAt;
    /* force：换留言 / 关掉活动分享这类「用户刚刚做的动作」要立刻生效，
       不能等下一次 3 秒心跳。 */
    if (!force) {
      if (!changed && since < 3000) return;   // 静止时 3 秒一条 keepalive
      if (since < 100) return;                // 最多 10Hz
    }

    send('state', Object.assign({ at: Date.now() }, cur));
    S.lastPose = cur;
    S.lastPoseAt = now;
  }

  /* ---------------- 命令 ---------------- */

  /* 主进程的 joinRoom 只是把连接指令发过来，它并不知道这边是否真的连上了。
     把结果报回去，面板才不会在「指令发出去了」和「房间连上了」之间装傻。 */
  function reportConnect(ok, reason) {
    try {
      if (api.sendPeerConnectResult) {
        api.sendPeerConnectResult({
          ok: !!ok,
          reason: String(reason || '').slice(0, 80),
          room: S.roomLabel,
          at: Date.now()
        });
      }
    } catch (e) {}
  }

  function connect(cfg) {
    if (!cfg || !cfg.roomId) {
      reportConnect(false, 'no-room');
      return { ok: false, reason: 'no-room' };
    }
    if (S.on) leave();

    S.roomId = String(cfg.roomId);
    S.roomLabel = String(cfg.roomName || '').slice(0, 24) || S.roomId.slice(0, 6);
    S.secret = String(cfg.secret || '');
    S.roomEpoch = String(cfg.roomEpoch || '');
    S.nick = String(cfg.nick || '');
    S.ver = /^\d+\.\d+\.\d+$/.test(String(cfg.ver || '')) ? String(cfg.ver).slice(0, 16) : '';
    S.ownerFp = /^[-\w]{22}$/.test(String(cfg.ownerFp || '')) ? String(cfg.ownerFp) : '';
    S.maxPeople = P.clampNum(cfg.maxPeople, 2, 24, 4);
    S.isLobby = cfg.lobby === true;
    S.hideReceipts = !!cfg.hideReceipts;
    S.allowDing = cfg.allowDing !== false;
    S.shareActivity = cfg.shareActivity !== false;
    S.note = P.sanitizeText(cfg.note || '', 24);
    S.bio = P.sanitizeText(cfg.bio || '', 40);
    S.tags = P.sanitizeTags(cfg.tags);
    S.avatar = P.sanitizeAvatar(cfg.avatar);
    S.avatarData = String(cfg.avatarData || '');
    if (S.avatarData && !/^data:image\/(jpeg|png);base64,/.test(S.avatarData)) S.avatarData = '';
    S.avatars.clear();
    if (!S.shareActivity) S.activity = { k: '', n: '' };
    S.sessionId = String(cfg.sessionId || eid());
    S.sessionStart = performance.now();
    S.joinedAt = Date.now();
    /* 上限算的是「房间总人数」，PeerTable 里只有远端成员，所以减 1 */
    S.table = new P.PeerTable({ max: Math.max(1, S.maxPeople - 1) });
    S.seq.clear();
    S.seqWin.reset();
    S.dedupe.clear();
    S.limiter.reset();
    S.imgLimiter.reset();
    S.peerIds.clear();
    S.peerFp.clear();
    S.updateHintAt.clear();
    S.verified.clear();
    S.ackSeen.clear();
    S.hintAt = 0;
    S.fullHinted = false;
    S.entering.clear();
    S.helloAt.clear();
    S.events.length = 0;
    for (const key of Array.from(S.imgs.keys())) dropImage(key);
    for (const key of Array.from(S.voices.keys())) dropVoice(key);
    for (const row of pendingReceipts.values()) clearTimeout(row.timer);
    pendingReceipts.clear();
    S.chatLog.length = 0;
    setUnread(0);
    S.reading = false;
    S.readingAt = 0;
    S.lastPose = null;
    S.lastPoseAt = 0;

    const rd = D.resolveRelayUrls(cfg.relayUrls);
    S.joinCfg = { roomId: S.roomId, password: S.secret, turn: cfg.turn, relays: rd.urls };
    S.netGen++;
    S.rejoinPlan = D.createRejoinPlan({});
    S.discoveryAt = 0;
    S.relayLogged = '';
    S.relays = { ok: 0, total: 0 };
    clearRejoinTimer();
    clearHelloTimers();

    milestone('join-begin room=' + S.roomId.slice(0, 8) +
      ' relays=' + rd.urls.length + ' src=' + rd.source);
    try {
      S.net = openTransport(S.netGen);
    } catch (e) {
      S.net = null;
      const why = String((e && e.message) || e);
      reportConnect(false, why);
      return { ok: false, reason: why };
    }
    milestone('transport-ok ms=' + sinceConnect());

    S.on = true;
    /* 我这边是照片头像：进房后广播一次。先到的人不用等我下一次 hello，
       也不会因为「他先进房、我后进」而永远只看到首字。 */
    {
      const gen = S.netGen;
      setTimeout(() => { if (S.on && S.netGen === gen) pushAvatar(); }, 3500);
    }
    if (S.stateTimer) clearInterval(S.stateTimer);
    S.stateTimer = setInterval(pumpState, 100);
    /* 换装不是每帧都变，400ms 轮一次足够，也天然合并连续改动 */
    if (S.lookTimer) clearInterval(S.lookTimer);
    S.lookTimer = setInterval(pumpLook, 400);

    /* 连接没断但人没了（进程崩溃、拔网线）：12 秒标 suspect，20 秒移走。
       注意表里记的是 performance.now()，必须用同一个时钟。 */
    if (S.sweepTimer) clearInterval(S.sweepTimer);
    S.sweepTimer = setInterval(() => {
      if (!S.on || !S.table) return;
      const r = S.table.sweep(performance.now());
      if (!r || (!r.lost.length && !r.removed.length)) return;
      for (const id of r.removed) {
        clearHelloTimer(id);
        const fp = S.peerFp.get(id);
        S.peerFp.delete(id);
        S.verified.delete(id);
        S.helloAt.delete(id);
        if (fp) { S.peerIds.delete(fp); S.entering.delete(fp); }
      }
      flushFrame();
    }, 2000);

    /* 开了持久化的房间：主进程在 connect 参数里带旧记录。
       直接 seed 到 chatLog，不再逐条写回磁盘。 */
    const history = Array.isArray(cfg.history) ? cfg.history : [];
    for (const m of history) {
      try { pushChat(Object.assign({}, m, { sys: false }), false, { seed: true }); } catch (e) {}
    }

    /* 我这边的第一条系统消息应该是「我进房了」，
       而不是房里每个人的「X 加入了房间」（那对我是反的）。 */
    pushChat({ sys: true, text: '你加入了房间' });

    reportConnect(true, '');
    /* 刚进房时 app-watch 可能还没有「切换」事件，活动会一直是空的。
       主动问一次当前前台软件，别让朋友看到「他在用电脑但不知道在干嘛」。 */
    try {
      if (api.appNow) api.appNow().then(setActivity).catch(() => {});
    } catch (e) {}
    flushFrame();
    startRelayWatch();
    scheduleRejoin();
    return { ok: true, sessionId: S.sessionId };
  }

  function leave() {
    S.on = false;
    clearRejoinTimer();
    if (S.relayTimer) { clearInterval(S.relayTimer); S.relayTimer = 0; }
    if (S.rejoinPlan) S.rejoinPlan.stop('leave');
    S.rejoinPlan = null;
    S.joinCfg = null;
    S.netGen++;                 // 旧传输迟到的回调一律无效
    clearHelloTimers();
    S.relays = { ok: 0, total: 0 };
    S.relayLogged = '';
    try { if (S.net) S.net.leave(); } catch (e) {}
    S.net = null;
    if (S.stateTimer) { clearInterval(S.stateTimer); S.stateTimer = 0; }
    if (S.lookTimer) { clearInterval(S.lookTimer); S.lookTimer = 0; }
    if (S.sweepTimer) { clearInterval(S.sweepTimer); S.sweepTimer = 0; }
    S.lastLookKey = '';
    if (S.table) S.table.clear();
    S.verified.clear();
    S.ackSeen.clear();
    S.hintAt = 0;
    S.fullHinted = false;
    S.limiter.reset();
    S.imgLimiter.reset();
    S.peerIds.clear();
    S.peerFp.clear();
    S.updateHintAt.clear();
    S.entering.clear();
    S.events.length = 0;
    for (const key of Array.from(S.imgs.keys())) dropImage(key);
    for (const key of Array.from(S.voices.keys())) dropVoice(key);
    S.lastPose = null;
    for (const row of pendingReceipts.values()) clearTimeout(row.timer);
    pendingReceipts.clear();
    S.chatLog.length = 0;
    setUnread(0);
    S.roomId = '';
    S.roomLabel = '';
    S.ownerFp = '';
    S.reading = false;
    S.readingAt = 0;
    try { api.sendPeerFrame({ peers: [], events: [], chat: [], unread: 0, joined: false, room: '', roomId: '', relays: S.relays }); } catch (e) {}
    return { ok: true };
  }

  function onError(e) {
    const why = String((e && (e.error || e.reason)) || 'unknown').slice(0, 80);
    log('join-error:' + why);
    /* 房间对象是本地建的，S.on 已经 true，界面会显示「已进房」；
       但密码不对 / 中继全挂 / 对端握手失败时其实谁都连不上。
       单独把这条失败报出去，别让人对着「等朋友」干等。 */
    reportConnect(false, 'relay:' + why);
  }

  function command(cmd) {
    if (!cmd) return;
    const action = String(cmd.action || '');

    /* 睡眠/锁屏唤醒：网络层可能已经悄悄断了，但 S.on 还是 true。
       一个人都没看到时重新排一次发现；有人就不折腾。 */
    if (action === 'resume') {
      if (S.on && S.rejoinPlan && S.table && !S.table.list().length) {
        S.rejoinPlan.reset();
        scheduleRejoin();
      }
      return { ok: true };
    }

    if (window.__friendTransport && window.__friendTransport(cmd)) return {ok:true};
    if (action === 'friend-offer') {
      const ok=send('friend',{secret:cmd.secret},{to:cmd.to,eventId:eid()});
      if (!ok) api.peerCommand('friends-error',{text:'好友申请未能发出：对方已离开房间，请取消申请后重试'}).catch(()=>{});
      return {ok};
    }
    /* 自习室：主进程决定「发什么」，这里只负责把它放进签名信封。
       只有主进程会调；payload 已经过 study-session 的清洗。 */
    if (action === 'study-out') {
      return { ok: send('study', cmd.payload || {}, { eventId: eid() }) };
    }
    if (action === 'game-out') {
      return { ok: send('game', cmd.payload || {}, { to: cmd.to || '', eventId: eid() }) };
    }
    if (action === 'game-draw-out') {
      return { ok: send('draw', cmd.payload || {}, { to: cmd.to || '', eventId: eid() }) };
    }
    if (action === 'connect') return connect(cmd);
    /* 设置页改完开关，主进程把新值推过来，当前会话立刻生效，不用重连。 */
    if (action === 'flags') {
      S.hideReceipts = !!cmd.hideReceipts;
      S.allowDing = cmd.allowDing !== false;
      const wasShare = S.shareActivity;
      S.shareActivity = cmd.shareActivity !== false;
      if (typeof cmd.note === 'string') S.note = P.sanitizeText(cmd.note, 24);
      if (!S.shareActivity) S.activity = { k: '', n: '' };
      /* 留言 / 活动都是「立刻要让对面看见」的状态，不能等 3 秒心跳 */
      if (S.on && (wasShare !== S.shareActivity || typeof cmd.note === 'string')) pumpState(true);
      return { ok: true };
    }
    if (action === 'leave') return leave();
    /* 改昵称：以前要「重进房间」才会同步，同房间的人一直看到旧名字。
       现在把本机昵称换掉并立刻广播一次 hello —— 对方收到重复 hello
       只刷新成员表，不会再刷一条「加入了房间」。 */
    if (action === 'nick') {
      const next = P.sanitizeText(cmd.nick || '', 24);
      const changed = next !== S.nick;
      S.nick = next;
      if (changed && S.on) { try { sendHello(); } catch (e) {} }
      return { ok: true, changed: changed };
    }
    /* 改了签名 / 标签 / 头像：这三样都不是「外观」但走的还是同一条广播。
       头像照片额外补一条 ava，只在真的换了图时发。 */
    if (action === 'profile') {
      const bio = P.sanitizeText(cmd.bio || '', 40);
      const tags = P.sanitizeTags(cmd.tags);
      const avatar = P.sanitizeAvatar(cmd.avatar);
      const data = String(cmd.avatarData || '');
      const avChanged = JSON.stringify(avatar) !== JSON.stringify(S.avatar);
      S.bio = bio;
      S.tags = tags;
      S.avatar = avatar;
      if (data) S.avatarData = /^data:image\/(jpeg|png);base64,/.test(data) ? data : '';
      if (!avatar || avatar.k !== 'photo') S.avatarData = '';
      if (S.on) {
        try { sendHello(); } catch (e) {}
        if (avChanged) setTimeout(() => { try { pushAvatar(); } catch (e) {} }, 250);
      }
      return { ok: true };
    }
    if (action === 'status') {
      return {
        ok: true, on: S.on, room: S.roomLabel,
        peers: S.table ? S.table.list().length : 0,
        unread: S.unread,
        relays: S.relays,
        rejoin: S.rejoinPlan ? S.rejoinPlan.attempts() : 0
      };
    }

    /* 面板在聊天页并且前台时每 900ms 报一次；on=true 就顺手把未读清零。
       不这样做的话，用户正看着聊天窗、红圈还在一条一条往上加。 */
    if (action === 'chat-reading') {
      /* 面板已经切到 B 房，A 房那一次迟到的「我在看」不能把 B 的未读清掉。
         面板带上房间号；对不上就忽略。没带（旧面板）或还没进房时保持原行为。 */
      if (cmd.roomId && S.on && S.roomId && String(cmd.roomId) !== S.roomId) {
        return { ok: false, reason: 'stale-room' };
      }
      const on = cmd.on !== false;
      S.reading = on;
      S.readingAt = on ? Date.now() : 0;
      if (on) markAllRead();
      return { ok: true, unread: S.unread };
    }

    /* 本地删除：只在这台电脑上消失，对方那边照旧。
       不删文件、不发网络消息 —— 连系统提示都不留，跟微信的「删除」一致。 */
    /* 本地记录清空：主进程已经删了盘上的，这里把内存也清掉。 */
    if (action === 'chat-clear') {
      S.chatLog.length = 0;
      setUnread(0);
      pushChat({ sys: true, text: '本地聊天记录已清空' });
      flushFrame();
      return { ok: true };
    }

    /* 打开持久化时，把当前内存里的聊天补写进 store。 */
    if (action === 'chat-reseed') {
      for (const m of S.chatLog) if (!m.sys && !m.hidden) persistRoom('put', { msg: m });
      return { ok: true };
    }

    if (action === 'chat-hide') {
      const id = String(cmd.id || '').slice(0, 64);
      if (!id) return { ok: false, reason: 'bad-id' };
      for (let i = S.chatLog.length - 1; i >= 0; i--) {
        const m = S.chatLog[i];
        if (m.id !== id) continue;
        if (m.unread) { m.unread = false; setUnread(S.unread - 1); }
        m.hidden = true;
        persistRoom('hide', { id: id });
        break;
      }
      flushFrame();
      return { ok: true };
    }

    /* 立 / 改木牌。主进程负责落盘，这里只负责让房间里的其他人马上看到。 */
    if (action === 'note') {
      S.note = P.sanitizeText(cmd.text, 24);
      pumpState(true);
      return { ok: true, note: S.note };
    }

    /* 发照片：面板已经在 canvas 里压过一遍，这里只做分片和投递。 */
    if (action === 'image') {
      sendImage(cmd.data, cmd.name, cmd.w, cmd.h).then((r) => {
        if (r && r.ok) return;
        feedback(r && r.reason === 'too-big'
          ? '这张照片太大，换一张小一点的再发'
          : r && r.reason === 'nobody'
            ? '照片没发出去：房间里还没有已连接的朋友'
            : r && r.reason === 'left'
              ? '已经离开房间，这张照片没发出去'
              : '照片没发出去，检查一下连接后重试');
      }).catch(() => feedback('照片没发出去，检查一下连接后重试'));
      return { ok: true };
    }

    /* 发语音：面板已经录好并压过，这里只做分片和投递。 */
    if (action === 'voice') {
      sendVoice(cmd).then((r) => {
        if (r && r.ok) return;
        feedback(r && r.reason === 'too-big'
          ? '这段语音太长，说短一点再发'
          : r && r.reason === 'nobody'
            ? '语音没发出去：房间里还没有已连接的朋友'
            : r && r.reason === 'left'
              ? '已经离开房间，这段语音没发出去'
              : '语音没发出去，检查一下连接后重试');
      }).catch(() => feedback('语音没发出去，检查一下连接后重试'));
      return { ok: true };
    }

    /* 撤回自己的消息。2 分钟内有效 —— 再久就当成聊天记录的一部分。 */
    if (action === 'recall') {
      const id = String(cmd.id || '').slice(0, 64);
      if (!id) return { ok: false, reason: 'bad-id' };
      let row = null;
      for (let i = S.chatLog.length - 1; i >= 0; i--) {
        const m = S.chatLog[i];
        if (m.id === id && m.self) { row = m; break; }
      }
      if (!row) return { ok: false, reason: 'gone' };
      if (Date.now() - row.at > 120000) return { ok: false, reason: 'late' };
      if (!send('recall', { ref: id }, { eventId: eid() })) return { ok: false, reason: 'offline' };
      row.recalled = true;
      row.text = '';
      row.img = null;
      row.voice = null;
      row.quote = null;
      persistRoom('recall', { id: id });
      /* 自己头顶的气泡如果还挂着，一起收掉 */
      try { api.clearSay(); } catch (e) {}
      flushFrame();
      return { ok: true };
    }

    /* 叮一下：对方电脑响铃。必须能指定人，否则多人房里就是群扰。
       本地也推一条 ding 事件：发送方能在对方桌宠头上看到铃铛 + 抖动 +
       「叮！」气泡，否则点完完全没反馈，不知道到底发出去没有。 */
    if (action === 'ding') {
      const to = String(cmd.to || '');
      return { ok: interactive('effect', { k: 'ding' }, to, { k: 'ding' }, { quiet: true }) };
    }

    if (action === 'say') {
      const text = P.sanitizeChatText(cmd.text, 1200);
      const card = P.sanitizeCard(cmd.card);
      /* 引用只跟着「真正的一条文字消息」走；表情快捷发送不挂引用 */
      const quote = cmd.emoji ? null : P.sanitizeQuote(cmd.quote);
      if (!text && !card) return { ok: false, reason: 'empty' };
      /* 消息 id 由发送方生成：撤回时发送方和接收方都要靠它对上号。 */
      const mid = eid();
      const payload = { text: text, emoji: !!cmd.emoji, mid: mid };
      /* 名片消息：正文兜底成「[名片] 昵称」，
         老版本收到只显示这行字，不会变成一条空消息。 */
      if (card) payload.card = card;
      if (quote) payload.quote = quote;
      const ok = send('chat', payload, { to: cmd.to || '', eventId: mid });
      if (ok) {
        pushChat({
          id: mid, fp: 'self', nick: S.nick || '我', text: text,
          emoji: !!cmd.emoji, self: true, card: card, quote: quote
        });
        /* 发的是表情：自己这边也播同一个动作。
           以前只有对面会反应，发的人只看到一句气泡，像对着墙说话。 */
        if (cmd.emoji) {
          try {
            const act = (Q.peerExtra && Q.peerExtra.emojiAction)
              ? Q.peerExtra.emojiAction(text)
              : '';
            const node = Q.mascot && Q.mascot.getEl && Q.mascot.getEl();
            if (node) Q.motion.preview(node, act || 'magic');
          } catch (e) {}
        }
        /* 本机桌宠也要冒一次泡：面板里打字，屏幕上那只才像在「说」这句话。
           对面由对方的访客层负责，两边各冒自己那一下。 */
        try { api.sayLocal(card ? ('发了张名片：' + card.nick) : text, 4200); } catch (e) {}
        /* 自己发的消息不会走 onMessage，得主动推一帧，
           否则面板要等对面下一次发状态才能看见自己刚说的话 */
        flushFrame();
      }
      return { ok: ok };
    }

    if (action === 'act') {
      const id = String(cmd.id || '').slice(0, 24);
      if (!id || !Q.motion.actions[id]) return { ok: false, reason: 'bad-action' };
      const ok = send('action', { id: id }, { to: cmd.to || '', eventId: eid() });
      if (ok) noteInteract(cmd.to);
      return { ok: ok };
    }

    /* 我这边有提醒响了。只发一个信号，不带标题 ——
       提醒内容可能是「交辞职信」这种，不该过网。 */
    if (action === 'notice') {
      return { ok: send('effect', { k: 'notice' }, { to: cmd.to || '', eventId: eid() }) };
    }

    if (action === 'pat') {
      const ok = interactive('effect', { k: 'pat' }, cmd.to, { k: 'pat' });
      if (ok) noteInteract(cmd.to);
      return { ok: ok };
    }

    /* 提醒对方更新：只带一个版本号，不带聊天内容，也不打断对方。
       接收端会冒一条气泡 + 一条系统提示，一分钟内不重复。 */
    if (action === 'update-hint') {
      const to = String(cmd.to || '');
      if (!to) return { ok: false, reason: 'no-target' };
      return { ok: send('effect', { k: 'update', ver: S.ver }, { to: to, eventId: eid() }) };
    }

    if (action === 'duo') {
      const id = String(cmd.id || 'duo_wave');
      // 主窗没有 scene-registry（那是访客层的），所以只校验命名规则，
      // 具体场景是否存在由访客层自己兜底。
      if (!/^duo_[a-z]{2,16}$/.test(id)) return { ok: false, reason: 'bad-duo' };
      const ok = interactive('duo', { id: id }, cmd.to, { k: 'duo', id: id });
      if (ok) noteInteract(cmd.to);
      return { ok: ok };
    }

    if (action === 'prank') {
      const kind = String(cmd.kind || '');
      const level = P.clampNum(cmd.level, 1, 3, 1);
      if (!/^(fakecursor|giant|runby|peek|shake|steal)$/.test(kind)) {
        return { ok: false, reason: 'bad-kind' };
      }
      /* 本地预览演在「我」身上。以前这里推的是每个 peer 的 fp，
         于是自己屏幕上变大的是对面、对面屏幕上变大的才是我 —— 正好反了。 */
      const ok = interactive('prank', { kind: kind, level: level }, cmd.to, null);
      if (ok) S.events.push({ k: 'prank-self', fp: '__self__', kind: kind });
      return { ok: ok };
    }

    /* 远端到场：本地桌宠回应一下，不回传（origin=remote 由 pet.js 负责） */
    if (action === 'greet-local') {
      if (Q.motion) Q.motion.perform('hello', { quiet: true });
      return { ok: true };
    }

    if (action === 'duo-local') {
      const id = String(cmd.id || '');
      const map = { duo_highfive: 'spring', duo_passball: 'spring', duo_dance: 'dance', duo_wave: 'hello', duo_gift: 'bloom', duo_constellation: 'magic' };
      if (Q.motion && map[id]) Q.motion.perform(map[id], { quiet: true });
      return { ok: true };
    }

    return { ok: false, reason: 'unknown-action' };
  }

  /* ---------------- 对外 ---------------- */

  Q.peer = {
    command: command,
    connect: connect,
    leave: leave,
    status: () => command({ action: 'status' }),
    /* 主窗要在桌宠头顶挂未读红点，这里给一个不用轮询的订阅口 */
    unread: () => S.unread,
    onUnread: (fn) => {
      if (typeof fn !== 'function') return () => {};
      unreadWatchers.add(fn);
      try { fn(S.unread); } catch (e) {}
      return () => unreadWatchers.delete(fn);
    }
  };

  api.onAnchor((a) => { S.anchor = a; });
  api.onPeerCmd((cmd) => { try { Q.peer.command(cmd); } catch (e) {} });

  /* 主进程说「桌宠收起来了 / 叫回来了」。立刻泵一次，别等下一个心跳：
     对面看到半透明的时机，应该和我按下热键差不多同一秒。 */
  try {
    if (api.onPetHidden) {
      api.onPetHidden((d) => {
        const on = !!(d && d.on);
        if (S.hid === on) return;
        S.hid = on;
        if (S.on) pumpState(true);
      });
    }
  } catch (e) {}

  /* ---------------- 我正在用什么 ----------------
   * app-watch 只在「换了前台软件」时推一条；这里只记类别和软件名，
   * 窗口标题永远不过网。关掉「让朋友看到我正在用什么」后就不再上报，
   * 并且立刻发一条空状态把对面已经看到的那条清掉。 */
  function setActivity(info) {
    const k = info ? String(info.key || '').slice(0, 16) : '';
    const n = info ? String(info.name || '').slice(0, 24) : '';
    if (S.activity.k === k && S.activity.n === n) return;
    S.activity = { k: k, n: n };
    if (S.on) pumpState(true);
  }
  try { if (api.onApp) api.onApp(setActivity); } catch (e) {}

  /* 网络恢复：如果房间还是空的，重新排一次发现。有人就不折腾。 */
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('online', function () {
      if (!S.on || !S.rejoinPlan || !S.table || S.table.list().length) return;
      S.rejoinPlan.reset();
      scheduleRejoin();
    });
  }

  /* 主进程发来的本地系统消息（例如自习一轮结束）：只进聊天，不落盘、不广播。 */
  try {
    if (api.onCmd) api.onCmd((cmd) => {
      const t = cmd && cmd.type === 'chat-sys' ? String(cmd.text || '').trim().slice(0, 120) : '';
      if (t) pushChat({ sys: true, text: t });
    });
  } catch (e) {}

  /* 脚本和 pet:cmd 订阅都就位了，告诉主进程可以发开机进房指令。
     主进程同时等这个和配置就绪，谁后到都不会漏。 */
  try { if (api.peerReady) api.peerReady(); } catch (e) {}

  /* 调试面板 / UI 测试用，不参与业务 */
  window.__peerDebug = S;
})();
