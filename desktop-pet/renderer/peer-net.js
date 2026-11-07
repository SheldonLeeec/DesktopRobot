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

  if (!Q || !P || !api) {
    console.error('[peer-net] 依赖没加载全');
    return;
  }

  const APP_ID = 'quizcopilot-pet';
  const HELLO_TIMEOUT = 5000;

  function eid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  function log(line) {
    try { api.sendPeerLog && api.sendPeerLog(String(line).slice(0, 200)); } catch (e) {}
  }

  const S = {
    on: false,
    roomId: '',
    roomLabel: '',
    secret: '',
    roomEpoch: '',
    sessionId: '',
    nick: '',
    maxPeople: 4,
    net: null,
    table: null,
    seq: new Map(),
    seqWin: new P.SeqWindow(),
    dedupe: new P.EventDeduper({ max: 1024, ttlMs: 300000 }),
    limiter: new P.RateLimiter({ capacity: 40, refillPerSec: 12 }),
    anchor: null,
    sessionStart: 0,
    joinedAt: 0,          // 墙上时间（ms）：用来判断对面是「本来就在」还是「跟我一起到」
    events: [],
    /* 聊天记录只为主窗之外的面板服务：桌面气泡播完就没了，
       面板需要一个能往上翻的历史。只留最近 80 条，掉线清空。 */
    chatLog: [],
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
    entering: new Map(),
    helloAt: new Map(),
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
      const relays = P.parseRelayUrls(opts.relayUrls);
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
    if (o.to) {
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

  function interactive(type, payload, to, localEvent) {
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
    if (ackers.length === peers.length) receiptNote('互动已提交，等待对方回执…');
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
      level: result.level || 0, kind: env.type }, { to: fp });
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

  async function sendHello() {
    let fp = '';
    let pub = '';
    let sig = '';
    try {
      const idr = await api.peerCommand('identity');
      if (idr && idr.ok) {
        fp = idr.fp;
        pub = idr.pub;
        const canonical = ['QC2-HELLO', S.roomEpoch, S.sessionId, pub].join('\n');
        sig = await api.peerCommand('sign', canonical);
      }
    } catch (e) {}

    const payload = Object.assign(readLook(), {
      fp: fp, pub: pub, sig: sig,
      /* 我是什么时候进的房。对面靠它区分「他本来就在房里」和「他跟我一起到」，
         只看「我启动了几秒」是不够的 —— 握手本身就要几秒，
         同时开机的人永远落在 5 秒窗口里，结果两边都不演入场。 */
      joinedAt: S.joinedAt || Date.now(),
      /* 'ack' 是能力声明：对方据此判断该不该等我回执，
         老版本收到不认识的字符串会直接忽略，不影响兼容。 */
      caps: ['chat', 'duo', 'pat', 'ack']
    });
    /* 记住 hello 时带的外观，之后只有「真的变了」才补发 appearance */
    const look = lookState();
    if (look) S.lastLookKey = look.key;
    send('hello', payload);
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

  /* 面板要的历史：最多 80 条，超出丢最旧的 */
  function pushChat(entry) {
    if (!entry) return;
    S.chatLog.push({
      at: entry.at || Date.now(),
      fp: String(entry.fp || ''),
      nick: String(entry.nick || '').slice(0, 24),
      text: String(entry.text || '').slice(0, 200),
      emoji: !!entry.emoji,
      self: !!entry.self,
      sys: !!entry.sys
    });
    if (S.chatLog.length > 500) S.chatLog.splice(0, S.chatLog.length - 500);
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
          peers: peers, events: events, room: S.roomLabel, relays: S.relays,
          joined: !!S.on, self: selfLook(), chat: S.chatLog.slice(-500)
        });
      } catch (e) {}
    }, 60);
  }

  function onJoin(peerId) {
    if (!S.table) return;
    if (!S.table.add(peerId, performance.now())) {
      log('room-full');
      return;
    }
    S.helloAt.set(peerId, performance.now());
    setTimeout(() => {
      if (!S.verified.has(peerId)) {
        log('hello-timeout');
        onLeave(peerId);
      }
    }, HELLO_TIMEOUT);
    sendHello();
  }

  function onLeave(peerId) {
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
    Promise.resolve(api.peerCommand('verify', { pub: pub, canonical: canonical, sig: sig }))
      .then((r) => {
        /* 验签是异步的：这期间可能已经离开房间或换了会话，
           不认会话就会把刚清空的表又写脏（退房后还冒出「X 加入了房间」）。 */
        if (sid !== S.sessionId || !S.on) return;
        if (!r || !r.ok || r.fp !== fp) {
          log('verify-fail');
          onLeave(peerId);
          return;
        }
        api.peerCommand('friends-met', {fp:fp,pub:pub,nick:P.sanitizeText(q.nick,24)}).catch(()=>{});
        S.peerFp.set(peerId, fp);
        S.peerIds.set(fp, peerId);
        S.verified.add(peerId);
        /* 验签通过，这时才把 hello 的内容折进成员表 */
        S.table.apply(peerId, env, performance.now());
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
        flushFrame();
      })
      .catch(() => onLeave(peerId));
  }

  function onMessage(env, peerId) {
    if (!env || !peerId || !S.table) return;

    const v = P.validateEnvelope(env);
    if (!v.ok) { log('drop:' + v.reason); return; }

    if (!S.seqWin.accept(env.sessionId, env.type, env.seq)) {
      log('drop-seq');
      return;
    }

    if (env.eventId && S.dedupe.seen(env.eventId, performance.now())) {
      log('drop-dup');
      return;
    }

    const cost = P.COST[env.type] == null ? 1 : P.COST[env.type];
    if (!S.limiter.take(peerId, cost, performance.now())) {
      log('rate-limited:' + env.type);
      return;
    }

    if (!S.table.has(peerId)) return;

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
      case 'chat':
        S.events.push({
          k: 'chat',
          fp: fp,
          nick: String(env.payload.nick || snap.nick || '').slice(0, 24),
          text: P.sanitizeText(env.payload.text, 200),
          emoji: !!env.payload.emoji,
          ms: P.clampNum(env.payload.ms, 1200, 8000, 4200)
        });
        pushChat({
          fp: fp,
          nick: String(env.payload.nick || snap.nick || ''),
          text: P.sanitizeText(env.payload.text, 200),
          emoji: !!env.payload.emoji
        });
        break;

      case 'action':
        S.events.push({ k: 'action', fp: fp, id: String(env.payload.id || 'hello').slice(0, 24) });
        break;

      case 'effect':
        if (env.payload.k === 'pat') { S.events.push({ k: 'pat', fp: fp }); receipt(env, fp, { ok: true }); }
        /* 「他那边有提醒」：只有信号，没有文字 */
        else if (env.payload.k === 'notice') S.events.push({ k: 'notice', fp: fp });
        break;

      case 'duo':
        S.events.push({ k: 'duo', fp: fp, id: String(env.payload.id || 'duo_wave').slice(0, 24) });
        receipt(env, fp, { ok: true });
        break;

      case 'prank':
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

  function pumpState() {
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
      away: document.hidden ? 1 : 0
    };

    const last = S.lastPose;
    let changed = !last;
    if (last) {
      if (Math.abs(cur.nx - last.nx) > 0.002) changed = true;
      if (Math.abs(cur.ny - last.ny) > 0.002) changed = true;
      if (cur.st !== last.st || cur.md !== last.md ||
          cur.mv !== last.mv || cur.away !== last.away) changed = true;
    }
    const since = now - S.lastPoseAt;
    if (!changed && since < 3000) return;   // 静止时 3 秒一条 keepalive
    if (since < 100) return;                // 最多 10Hz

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
    S.roomLabel = S.roomId.slice(0, 6);
    S.secret = String(cfg.secret || '');
    S.roomEpoch = String(cfg.roomEpoch || '');
    S.nick = String(cfg.nick || '');
    S.maxPeople = P.clampNum(cfg.maxPeople, 2, 8, 4);
    S.hideReceipts = !!cfg.hideReceipts;
    S.sessionId = String(cfg.sessionId || eid());
    S.sessionStart = performance.now();
    S.joinedAt = Date.now();
    /* 上限算的是「房间总人数」，PeerTable 里只有远端成员，所以减 1 */
    S.table = new P.PeerTable({ max: Math.max(1, S.maxPeople - 1) });
    S.seq.clear();
    S.seqWin.reset();
    S.dedupe.clear();
    S.limiter.reset();
    S.peerIds.clear();
    S.peerFp.clear();
    S.verified.clear();
    S.ackSeen.clear();
    S.hintAt = 0;
    S.entering.clear();
    S.helloAt.clear();
    S.events.length = 0;
    for (const row of pendingReceipts.values()) clearTimeout(row.timer);
    pendingReceipts.clear();
    S.chatLog.length = 0;
    S.lastPose = null;
    S.lastPoseAt = 0;

    try {
      S.net = Net.join(
        { roomId: S.roomId, password: S.secret, turn: cfg.turn, relayUrls: cfg.relayUrls },
        { onJoin: onJoin, onLeave: onLeave, onMessage: onMessage, onError: onError }
      );
    } catch (e) {
      S.net = null;
      const why = String((e && e.message) || e);
      reportConnect(false, why);
      return { ok: false, reason: why };
    }

    S.on = true;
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
        const fp = S.peerFp.get(id);
        S.peerFp.delete(id);
        S.verified.delete(id);
        S.helloAt.delete(id);
        if (fp) { S.peerIds.delete(fp); S.entering.delete(fp); }
      }
      flushFrame();
    }, 2000);

    /* 我这边的第一条系统消息应该是「我进房了」，
       而不是房里每个人的「X 加入了房间」（那对我是反的）。 */
    pushChat({ sys: true, text: '你加入了房间' });

    reportConnect(true, '');
    flushFrame();
    return { ok: true, sessionId: S.sessionId };
  }

  function leave() {
    S.on = false;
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
    S.peerIds.clear();
    S.peerFp.clear();
    S.entering.clear();
    S.events.length = 0;
    S.lastPose = null;
    for (const row of pendingReceipts.values()) clearTimeout(row.timer);
    pendingReceipts.clear();
    S.chatLog.length = 0;
    try { api.sendPeerFrame({ peers: [], events: [], chat: [], joined: false, room: '', relays: S.relays }); } catch (e) {}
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

    if (window.__friendTransport && window.__friendTransport(cmd)) return {ok:true};
    if (action === 'friend-offer') {
      const ok=send('friend',{secret:cmd.secret},{to:cmd.to,eventId:eid()});
      if (!ok) api.peerCommand('friends-error',{text:'好友申请未能发出：对方已离开房间，请取消申请后重试'}).catch(()=>{});
      return {ok};
    }
    if (action === 'connect') return connect(cmd);
    /* 设置页改完开关，主进程把新值推过来，当前会话立刻生效，不用重连。 */
    if (action === 'flags') { S.hideReceipts = !!cmd.hideReceipts; return { ok: true }; }
    if (action === 'leave') return leave();
    if (action === 'status') {
      return {
        ok: true, on: S.on, room: S.roomLabel,
        peers: S.table ? S.table.list().length : 0
      };
    }

    if (action === 'say') {
      const text = P.sanitizeText(cmd.text, 200);
      if (!text) return { ok: false, reason: 'empty' };
      const ok = send('chat', { text: text, emoji: !!cmd.emoji }, { to: cmd.to || '', eventId: eid() });
      if (ok) {
        pushChat({
          fp: 'self', nick: S.nick || '我', text: text,
          emoji: !!cmd.emoji, self: true
        });
        /* 本机桌宠也要冒一次泡：面板里打字，屏幕上那只才像在「说」这句话。
           对面由对方的访客层负责，两边各冒自己那一下。 */
        try { api.sayLocal(text, 4200); } catch (e) {}
        /* 自己发的消息不会走 onMessage，得主动推一帧，
           否则面板要等对面下一次发状态才能看见自己刚说的话 */
        flushFrame();
      }
      return { ok: ok };
    }

    if (action === 'act') {
      const id = String(cmd.id || '').slice(0, 24);
      if (!id || !Q.motion.actions[id]) return { ok: false, reason: 'bad-action' };
      return { ok: send('action', { id: id }, { to: cmd.to || '', eventId: eid() }) };
    }

    /* 我这边有提醒响了。只发一个信号，不带标题 ——
       提醒内容可能是「交辞职信」这种，不该过网。 */
    if (action === 'notice') {
      return { ok: send('effect', { k: 'notice' }, { to: cmd.to || '', eventId: eid() }) };
    }

    if (action === 'pat') {
      return { ok: interactive('effect', { k: 'pat' }, cmd.to, { k: 'pat' }) };
    }

    if (action === 'duo') {
      const id = String(cmd.id || 'duo_wave');
      // 主窗没有 scene-registry（那是访客层的），所以只校验命名规则，
      // 具体场景是否存在由访客层自己兜底。
      if (!/^duo_[a-z]{2,16}$/.test(id)) return { ok: false, reason: 'bad-duo' };
      return { ok: interactive('duo', { id: id }, cmd.to, { k: 'duo', id: id }) };
    }

    if (action === 'prank') {
      const kind = String(cmd.kind || '');
      const level = P.clampNum(cmd.level, 1, 3, 1);
      if (!/^(fakecursor|giant|runby|peek|shake|steal)$/.test(kind)) {
        return { ok: false, reason: 'bad-kind' };
      }
      /* 本地事件也用真实 kind：以前 level>1 一律当 peek，
         于是「抢鼠标」在自己屏幕上永远长得像探头。 */
      return { ok: interactive('prank', { kind: kind, level: level }, cmd.to, { k: 'prank', kind: kind }) };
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
    status: () => command({ action: 'status' })
  };

  api.onAnchor((a) => { S.anchor = a; });
  api.onPeerCmd((cmd) => { try { Q.peer.command(cmd); } catch (e) {} });

  /* 调试面板 / UI 测试用，不参与业务 */
  window.__peerDebug = S;
})();
