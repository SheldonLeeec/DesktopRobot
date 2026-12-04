/* ============================================================
 * 联机 · 窗口与快照（主进程）
 * ------------------------------------------------------------
 * 只做三件事：
 *   1. 把全屏透明访客层摆到桌宠所在那块屏
 *   2. 把渲染层推来的成员快照按 50ms 合并后转给访客层
 *   3. 在合适的时候显示/隐藏它（不销毁，避免反复建窗）
 *
 * 协议、网络、系统调用都不在这里。
 * ============================================================ */
'use strict';

const { app, BrowserWindow, screen } = require('electron');
const fs = require('fs');
const path = require('path');
const { shouldRaise } = require('./overlay-hit');
const { EventEmitter } = require('events');
const proto = require('./peer-proto');

const FRAME_MS = 50;   // 20Hz 合并，渲染层自己插值

/* 覆盖层自己的生命周期也要留证据：崩溃/无响应时，
   日志上只会表现为「主进程轮询正常、渲染层没反应」，无法区分原因。 */
function hubLog(line) {
  try {
    fs.appendFileSync(path.join(app.getPath('temp'), 'pet-peer.log'),
      new Date().toISOString() + ' [hub] ' + line + '\n');
  } catch (e) {}
}

class PeerHub extends EventEmitter {
  constructor(opts) {
    super();
    const o = opts || {};
    this.getPetWin = o.getPetWin || (() => null);
    this.petAnchor = o.petAnchor || (() => null);
    this.getConfig = o.getConfig || (() => ({}));
    this.preload = o.preload;

    this.overlay = null;
    this.ready = false;
    this.pending = null;
    this.timer = null;
    this.anchor = null;
    this.muted = false;
    /* 用户自己把桌宠收起来了（Ctrl+Alt+H）。和 muted 分开存：
       muted 是「客人回避 / Ctrl+Alt+O」那条手动开关，两条互不覆盖，
       否则隐身一次会把录屏回避的关闭，反过来也一样。
       真正生效还要看设置里的 peerHideAll（有人只想藏自己）。 */
    this.userHidden = false;
    this.lastSnap = null;
    this.relays = { ok: 0, total: 0 };
    this.roomLabel = '';
    this.roomId = '';
    this.fakeTimer = null;
    this.inputDragging = false;
    this.holdBelow = false;   // 我们自己的面板在前台时，覆盖层要让位
  }

  start() {
    this.touchAnchor(true);
    if (!this.anchorTimer) this.anchorTimer = setInterval(() => this.touchAnchor(true), 100);
    this._ensure();
    if (process.env.PEER_FAKE) this._startFake();
  }

  /* ---------------- 显示器与锚点 ---------------- */

  _display() {
    const a = this.petAnchor();
    const p = a ? { x: Math.round(a.x), y: Math.round(a.y) } : screen.getCursorScreenPoint();
    return screen.getDisplayNearestPoint(p);
  }

  /* 脚底中点的归一化坐标。夹边界时用宠物完整尺寸，
     不能拍脑袋写 0.02 —— 高帽子和盾牌会超出本体。
     拖拽时 moveWindow 每 8ms 调一次，这里节流到 100ms。 */
  touchAnchor(force) {
    const now = Date.now();
    if (!force && now - (this._anchorAt || 0) < 100) return this.anchor;
    this._anchorAt = now;

    const a = this.petAnchor();
    if (!a) return null;
    const d = screen.getDisplayNearestPoint({ x: Math.round(a.x), y: Math.round(a.y) });

    /* 拖到另一块屏了：覆盖层还停在旧屏，而 area 已经换成新屏，
       toLocal 会整体偏一个屏幕宽，远端桌宠全部画到窗口外。
       这里补一次重定位（reposition 内部会再调 touchAnchor(true)，用标志位防递归）。 */
    if (!this._movingDisplay && this._displayId && d.id !== this._displayId) {
      this._displayId = d.id;
      this._movingDisplay = true;
      setTimeout(() => { this._movingDisplay = false; this.reposition(); }, 0);
      return this.anchor;
    }
    this._displayId = d.id;
    const area = d.workArea;
    const n = proto.normalizeAnchor(a, area);
    const halfW = area.width > 0 ? (a.w / 2) / area.width : 0.02;
    const fullH = area.height > 0 ? a.h / area.height : 0.02;
    this.anchor = {
      nx: proto.clamp(n.nx, halfW + 0.004, 1 - halfW - 0.004),
      ny: proto.clamp(n.ny, fullH + 0.004, 1 - 0.004),
      area: area,
      display: d
    };
    this.emit('anchor', this.anchor);
    return this.anchor;
  }

  /* ---------------- 窗口 ---------------- */

  _ensure() {
    if (this.overlay && !this.overlay.isDestroyed()) return this.overlay;
    const d = this._display();
    const b = d.bounds;

    const win = new BrowserWindow({
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: false,          // 永不抢焦点
      alwaysOnTop: true,
      show: false,
      webPreferences: {
        preload: this.preload,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false
      }
    });

    win.setMenuBarVisibility(false);
    /* 和主窗同一层级：全屏浏览器下两边的桌宠都得在，不能只留朋友那只。 */
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setIgnoreMouseEvents(true, { forward: true });   // 默认穿透，只在访客命中区域临时接收拖动
    /* 缓存必须和真实写入同步初始化。留空也能工作（第一次 set 会写），
       但留空期间任何「状态没变」的调用都会白白重建一次分层窗口。 */
    win._qcIgnore = true;
    try { win.setSkipTaskbar(true); } catch (e) {}

    try {
      if (this.getConfig().peerNoCapture !== false) win.setContentProtection(true);
    } catch (e) { /* 老系统没有这个能力，忽略 */ }

    win.loadFile(path.join(__dirname, 'renderer', 'peers.html'));

    /* 崩溃/无响应/重载都要留痕，并且崩溃后自动重载一次（带冷却，
       避免坏数据导致无限重载）。渲染层重载后靠下一帧快照重建全部节点。 */
    let reloadAt = 0;
    win.webContents.on('render-process-gone', (ev, d) => {
      hubLog('render-process-gone reason=' + ((d && d.reason) || '?') +
        ' exit=' + ((d && d.exitCode) == null ? '?' : d.exitCode));
      this.ready = false;
      const now = Date.now();
      if (now - reloadAt < 60000) return;
      reloadAt = now;
      setTimeout(() => {
        if (win.isDestroyed()) return;
        hubLog('reload-after-gone');
        try { win.reload(); } catch (e) {}
      }, 800);
    });
    win.webContents.on('unresponsive', () => hubLog('unresponsive'));
    win.webContents.on('responsive', () => hubLog('responsive'));
    win.webContents.on('did-start-loading', () => {
      hubLog('did-start-loading');
      this.ready = false;
      this.inputDragging = false;
      this.emit('input-reset', { clearRects: true });
    });
    win.webContents.on('preload-error', (ev, p, err) =>
      hubLog('preload-error ' + String((err && err.message) || err).slice(0, 160)));

    win.webContents.on('did-finish-load', () => {
      this.ready = true;
      hubLog('did-finish-load');
      if (this.pending && !win.isDestroyed()) {
        try { win.webContents.send('peer:data', this.pending); } catch (e) {}
      }
    });

    win.on('closed', () => {
      /* 只清理「仍然是当前这个窗口」的情况：recreate() 会先换掉引用再销毁旧窗，
         否则旧窗口的 closed 会把刚建好的新窗口引用抹掉。 */
      if (this.overlay !== win) return;
      this.overlay = null;
      this.ready = false;
      this.inputDragging = false;
      this.emit('input-reset', { clearRects: true });
    });

    this.overlay = win;
    return win;
  }

  /* 休眠 / 锁屏回来，原生窗口的样式与 Electron 内部标记都可能跟真实状态脱钩，
     重发 setIgnoreMouseEvents 已经压不住（表现为能悬停、按下去没有事件）。
     直接换一个新的原生窗口，样式、层级、输入状态全部从零开始。 */
  recreate(reason) {
    /* 正在拖动时绝不换窗：换窗 = 指针捕获立刻失效，用户手里那只就飞了。
       等松手之后再说；真的漏了，1.5 秒后这次重试会兜住。 */
    if (this.inputDragging) {
      hubLog('recreate-deferred ' + (reason || ''));
      setTimeout(() => {
        if (this.inputDragging) return;
        this.recreate((reason || '') + '+retry');
      }, 1500);
      return false;
    }
    const old = this.overlay;
    this.overlay = null;
    this.ready = false;
    this.inputDragging = false;
    this._raisedAt = 0;
    this.pending = null;
    if (old && !old.isDestroyed()) {
      try { old.destroy(); } catch (e) {}
    }
    this.emit('input-reset', { clearRects: true });
    hubLog('recreate ' + (reason || ''));
    this._ensure();
    return true;
  }

  _show(payload) {
    const win = this._ensure();
    if (this.ready) {
      try { win.webContents.send('peer:data', payload); } catch (e) {}
    }

    /* 抬升必须节流。全屏透明窗口每次 setAlwaysOnTop/moveTop 都会让 Windows
       重建分层窗口；快照最高 10–20Hz，每次都抬就会看到远端「一闪一闪」。
       只在刚显示、或距离上次抬升超过 3 秒时才动层级。 */
    const wasVisible = win.isVisible();
    const now = Date.now();
    const needRaise = shouldRaise(wasVisible, this._raisedAt, now);
    if (!wasVisible) {
      win.showInactive();
      /* 隐藏再显示会让原生窗口重新走一遍「显示」流程，穿透位可能和
         我们缓存的值脱钩（实测：看得见、鼠标移上去有反应、按下去没事件）。
         通知主进程做一次真正的状态迁移，而不是相信缓存。 */
      this.emit('shown');
    }
    if (needRaise) this.raise();
  }

  /* 焦点/层级变化时强制抬一次（不受节流限制），
     比每 3 秒轮询更精准，也不会在快照高频时反复重建分层窗口。 */
  raise() {
    const win = this.overlay;
    if (!win || win.isDestroyed() || !win.isVisible()) return false;
    /* 自己的面板/设置窗口在前台时不要抬：否则宠物会压在面板上，
       点面板等于点宠物。 */
    if (this.holdBelow) return false;
    // Never change native window styles/z-order while it owns pointer capture.
    if (this.inputDragging) return false;
    this._raisedAt = Date.now();
    /* 这里绝对不能用 moveTop()：Windows 上它等价于 HWND_TOP，会把
       WS_EX_TOPMOST 一并清掉，而 Electron 的 isAlwaysOnTop() 仍然返回 true。
       结果就是覆盖层悄悄掉出置顶层——桌面上看着正常，一旦打开浏览器 /
       WorkBuddy，宠物就被盖在下面（最小化那个窗口又能看见）。
       setAlwaysOnTop(true) 本身就会把它抬到置顶组最上面，且不会丢置顶位。 */
    try { win.setAlwaysOnTop(true); } catch (e) {}
    /* 这里以前还会 pw.moveTop()，把桌宠主窗提到覆盖层上面。
       后果很具体：主窗是一整块 1008×450 的窗口，鼠标一进它的范围它就变可交互，
       于是「把朋友拖到自己桌宠身上」时指针被主窗抢走，拖动当场断掉。
       访客层必须永远在桌宠主窗之上（它只有宠物那一小块吃鼠标，不影响主窗）。
       另外抬升以前还会 emit('input-reset')，接收方清缓存后强制重写穿透状态；
       快照每 3 秒抬一次，空闲时也在重建全屏分层窗口，拖动就「卡一下」。
       层级和鼠标穿透是两件事，这里只碰层级。 */
    return true;
  }

  _hide() {
    if (this.overlay && !this.overlay.isDestroyed() && this.overlay.isVisible()) {
      this.overlay.hide();
      this.inputDragging = false;
      this.emit('input-reset', { clearRects: true });
    }
  }

  /* ---------------- 快照 ---------------- */

  /**
   * 渲染层推来的快照，latest-wins。
   * 拖拽时主窗可能 8ms 推一次，排队会越积越多，所以只留最新一份。
   */
  setSnapshot(snap) {
    this.lastSnap = snap || null;
    this.joined = !!(snap && snap.joined);
    if (snap && Array.isArray(snap.peers)) {
      /* 离开房间时 room/roomId 是空串，必须真的清掉；
         以前用 `snap.room || this.roomLabel` 会留下上一间的名字。 */
      if (typeof snap.room === 'string') this.roomLabel = snap.room;
      if (typeof snap.roomId === 'string') this.roomId = snap.roomId;
      if (!this.joined) { this.roomLabel = ''; this.roomId = ''; }
      if (snap.relays) this.relays = snap.relays;
    }
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this._flush();
    }, FRAME_MS);
  }

  /* 主进程主动塞一条事件给访客层（恶作剧、系统提示都走这里）。
     不能直接改 lastSnap —— 那份每 50ms 会被渲染层覆盖。 */
  pushEvent(ev) {
    if (!ev) return;
    if (!this.extra) this.extra = [];
    this.extra.push(ev);
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this._flush();
    }, 30);
  }

  _flush() {
    const cfg = this.getConfig();
    const peers = (this.lastSnap && Array.isArray(this.lastSnap.peers)) ? this.lastSnap.peers : [];
    const fromSnap = (this.lastSnap && Array.isArray(this.lastSnap.events)) ? this.lastSnap.events : [];
    /* 取走就清空：setMuted / reposition / pushEvent 都会触发 _flush，
       不清就会把上一条聊天、上一次击掌重放一遍。 */
    if (this.lastSnap && Array.isArray(this.lastSnap.events)) this.lastSnap.events = [];
    const extra = this.extra ? this.extra.splice(0, this.extra.length) : [];
    const events = fromSnap.concat(extra);
    /* 「客人不进截图」以前只在建窗时读一次，改了要重启才生效 */
    const noCap = cfg.peerNoCapture !== false;
    if (this._noCap !== noCap) {
      this._noCap = noCap;
      try { if (this.overlay && !this.overlay.isDestroyed()) this.overlay.setContentProtection(noCap); } catch (e) {}
    }

    const d = this._display();
    const area = d.workArea;
    const bounds = (this.overlay && !this.overlay.isDestroyed())
      ? this.overlay.getBounds()
      : d.bounds;

    const payload = {
      peers: peers,
      events: events,
      /* 这里**不**带 chat：访客层只画人和事件，聊天记录一份都不用。
         以前每 50ms 把最多 500 条消息序列化一遍塞给一个根本不看它的窗口，
         有图片/语音记录时是几百 KB × 20Hz 的纯浪费。
         面板要历史走 status()，它读的是 lastSnap，不经过这条 IPC。 */
      /* 自己的外观和位置：访客层做「替身接触」时要画一个自己 */
      self: (this.lastSnap && this.lastSnap.self) || null,
      cfg: {
        petScale: Number(cfg.petScale) || 1,
        showName: cfg.peerShowName !== false,
        entrance: process.env.PEER_FAKE_ENTRANCE || cfg.peerEntrance || 'random',
        greet: cfg.peerGreet !== false,
        duoContact: cfg.peerDuoContact !== false,
        /* 「允许摸头 / 跟我说话」的总闸：关掉后别人的动作和消息都不播 */
        allowPat: cfg.peerAllowPat !== false
      },
      viewport: { area: area, bounds: bounds },
      at: Date.now()
    };
    this.pending = payload;

    if (this.overlayWanted()) this._show(payload);
    else this._hide();
  }

  /* 访客层该不该在屏幕上。只有一个判据，主进程的健康检查也走这里
     （以前 main.js 自己抄了一份 `peers.length && !muted`，加隐身状态后
     必然有一边忘了改，表现为「显示回来了 2 秒又被藏掉」）。 */
  overlayWanted() {
    const cfg = this.getConfig();
    const peers = (this.lastSnap && Array.isArray(this.lastSnap.peers)) ? this.lastSnap.peers : [];
    /* peerHideAll 默认开：收自己就一起收别人。
       关掉的人保留原来的行为 —— 自己藏了，朋友的还留在桌面上。 */
    const hideAll = this.userHidden && cfg.peerHideAll !== false;
    return cfg.peerShowPeers !== false && !this.muted && !hideAll && peers.length > 0;
  }

  /* ---------------- 对外 ---------------- */

  reposition() {
    this.touchAnchor(true);
    const d = this._display();
    const b = d.bounds;
    if (this.overlay && !this.overlay.isDestroyed()) {
      this.overlay.setBounds({ x: b.x, y: b.y, width: b.width, height: b.height });
      this.emit('input-reset', { clearRects: true });
    }
    this._flush();
  }

  setMuted(v) {
    this.muted = !!v;
    this._flush();
    return this.muted;
  }

  /* 用户自己收起 / 叫回桌宠。只记事实，是否连别人一起收由 overlayWanted()
     按设置判断，这样改开关不用重启、也不用再发一轮通知。 */
  setUserHidden(v) {
    const next = !!v;
    if (this.userHidden === next) return next;
    this.userHidden = next;
    this._flush();
    return next;
  }

  setReady() {
    this.ready = true;
    if (this.overlay && this.pending && this.overlay.isVisible()) {
      try { this.overlay.webContents.send('peer:data', this.pending); } catch (e) {}
    }
  }

  /* IPC 来源校验用：只认这个 webContents 发来的联机命令 */
  overlayWin() {
    return (this.overlay && !this.overlay.isDestroyed()) ? this.overlay.webContents : null;
  }

  status() {
    const peers = (this.lastSnap && Array.isArray(this.lastSnap.peers)) ? this.lastSnap.peers : [];
    return {
      on: peers.length > 0,
      joined: !!this.joined,
      room: this.roomLabel,
      roomId: this.roomId,
      count: peers.length,
      peers: peers.map((p) => ({
        fp: p.fp,
        nick: p.nick,
        state: p.state,
        owner: !!p.owner,
        lost: !!p.lost,
        conn: p.conn || 'unknown',
        via: p.via || '',
        rtt: p.rtt || 0,
        /* 面板左侧成员行要用：木牌留言 + 正在用的软件（都只有短标识） */
        note: p.note || '',
        act: p.act || '',
        actn: p.actn || '',
        /* 他自己隐身了没有：面板要给成员行标一下，不然只看到「在线」 */
        hid: p.hid ? 1 : 0,
        ver: p.ver || ''
      })),
      relays: this.relays,
      ownerFp: (this.lastSnap && this.lastSnap.ownerFp) || '',
      selfFp: (this.lastSnap && this.lastSnap.selfFp) || '',
      chat: (this.lastSnap && Array.isArray(this.lastSnap.chat)) ? this.lastSnap.chat : [],
      /* 面板的「聊天」页签红圈用这个数字；桌宠头顶的红点走另一条路（Q.peer.onUnread） */
      unread: Math.max(0, Number(this.lastSnap && this.lastSnap.unread) || 0),
      overlay: !!(this.overlay && !this.overlay.isDestroyed() && this.overlay.isVisible()),
      muted: this.muted,
      hidden: this.userHidden
    };
  }

  close() {
    if (this.anchorTimer) { clearInterval(this.anchorTimer); this.anchorTimer = null; }
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.fakeTimer) { clearInterval(this.fakeTimer); this.fakeTimer = null; }
    if (this.overlay && !this.overlay.isDestroyed()) {
      try { this.overlay.destroy(); } catch (e) {}
    }
    this.overlay = null;
    this.ready = false;
  }

  /* ---------------- 离线假数据：只给截图和 UI 验收用 ---------------- */
  _startFake() {
    const t0 = Date.now();
    /* PEER_FAKE_COUNT 用来压满房：8 只是协议上限，验收时得真画一遍 */
    const count = Math.max(1, Math.min(8, Number(process.env.PEER_FAKE_COUNT) || 3));
    const allNames = ['阿满', '甲乙', '老陈', '小满', '阿黎', '老周', '小鹿', '阿岚'];
    const allSkins = ['blue', 'mint', 'peach', 'ink', 'blue', 'mint', 'peach', 'ink'];
    const allHats = ['none', 'crown', 'beanie', 'none', 'crown', 'beanie', 'none', 'crown'];
    const names = allNames.slice(0, count);
    const skins = allSkins.slice(0, count);
    const hats = allHats.slice(0, count);
    let prankSent = false;
    let duoSent = false;
    let actSent = false;
    let noticeSent = false;
    /* 验收用：PEER_FAKE_SAY=1 时造一条「别人说话」的事件，
       看气泡到底画在谁头上（访客层按 ev.fp 找人）。 */
    let saySent = false;
    /* 假数据也要有「自己」，否则替身接触这条路径永远走不到 */
    const fakeSelf = {
      skin: 'ink',
      wear: { hat: 'none', ears: 'none', neck: 'none', outfit: 'none', prop: 'none' },
      st: 'idle', md: '',
      nx: 0.12, ny: 0.9
    };
    /* 面板验收用：一段像样的聊天记录（含系统消息） */
    const t0msg = Date.now();
    const fakeChat = [
      { at: t0msg - 240000, sys: true, text: '甲乙 加入了房间' },
      { at: t0msg - 200000, fp: 'FAKE1', nick: '甲乙', text: '在吗，今天一起自习？' },
      { at: t0msg - 150000, fp: 'self', nick: '阿满', text: '在，刚开电脑', self: true },
      { at: t0msg - 120000, fp: 'FAKE2', nick: '老陈', text: '我也来', },
      { at: t0msg - 60000, fp: 'FAKE0', nick: '阿满', text: '🎉', emoji: true }
    ];
    if (this.fakeTimer) clearInterval(this.fakeTimer);
    this.fakeTimer = setInterval(() => {
      const t = (Date.now() - t0) / 1000;
      const peers = names.map((nick, i) => ({
        fp: 'FAKE' + i,
        nick: nick,
        skin: skins[i],
        wear: { hat: hats[i], ears: 'none', neck: 'none', outfit: 'none', prop: 'none' },
        /* 横向均分 0.12–0.88：8 只也不会跑到屏幕外或叠在一起。
           PEER_FAKE_SAME=1 时所有人挤在同一格，用来验证「重叠会被摊开」。 */
        nx: process.env.PEER_FAKE_SAME === '1'
          ? 0.88
          : 0.12 + i * (count > 1 ? 0.76 / (count - 1) : 0) + Math.sin(t * 0.9 + i) * 0.012,
        ny: process.env.PEER_FAKE_SAME === '1' ? 0.99 : 0.84 + Math.cos(t * 1.1 + i) * 0.03,
        st: 'idle',
        md: '',
        mv: 1,
        away: 0,
        /* 截图验收用：PEER_FAKE_HID=1 时第一只演「隐身」，
           看它是不是半透明、昵称牌上有没有「隐身中」 */
        hid: process.env.PEER_FAKE_HID && i === 0 ? 1 : 0,
        state: 'present',
        entering: true,
        conn: i === 2 ? 'failed' : 'connected',
        via: 'host',
        rtt: 20 + i * 30
      }));
      this.roomLabel = 'QC2 演示房间';
      this.setSnapshot({
        peers: peers, events: [], chat: fakeChat, joined: true,
        self: fakeSelf, room: this.roomLabel, relays: { ok: 2, total: 3 }
      });

      if (!saySent && t > 3 && process.env.PEER_FAKE_SAY) {
        saySent = true;
        this.pushEvent({
          k: 'chat', fp: 'FAKE0', nick: names[0],
          text: '我是' + names[0] + '，这条应该在我头上', ms: 20000
        });
      }

      // 截图用：2 秒后让第一只播一个表演（默认史诗，验证访客层能不能演）
      if (!actSent && t > 2 && process.env.PEER_FAKE_ACT) {
        actSent = true;
        this.pushEvent({ k: 'action', fp: 'FAKE0', id: process.env.PEER_FAKE_ACT });
      }
      // 截图用：2 秒后给第一只塞一次「他那边有提醒」
      if (!noticeSent && t > 2 && process.env.PEER_FAKE_NOTICE) {
        noticeSent = true;
        this.pushEvent({ k: 'notice', fp: 'FAKE1' });
      }
      // 截图用：2 秒后给第二只塞一次视觉恶作剧
      if (!prankSent && t > 2 && process.env.PEER_FAKE_PRANK) {
        prankSent = true;
        this.pushEvent({ k: 'prank', fp: 'FAKE1', kind: process.env.PEER_FAKE_PRANK });
      }
      // 截图用：2 秒后让第一只发起一次双人动作（验证替身接触）
      /* 入场动画没播完时，替身接触会被守卫挡掉（这是对的），
         所以截图脚本可以用 PEER_FAKE_DUO_AT 把它往后挪 */
      if (!duoSent && t > Number(process.env.PEER_FAKE_DUO_AT || 2) && process.env.PEER_FAKE_DUO) {
        duoSent = true;
        this.pushEvent({ k: 'duo', fp: 'FAKE0', id: process.env.PEER_FAKE_DUO });
      }
    }, 100);
  }
}

module.exports = { PeerHub, FRAME_MS };
