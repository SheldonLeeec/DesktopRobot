/* ============================================================
 * 桌宠外壳（Electron 主进程）
 * ------------------------------------------------------------
 * 只做窗口这一件事：
 *   - 透明、无边框、置顶、不占任务栏
 *   - 拖拽时整窗移动
 *   - 空白处点击穿透（不然会挡住底下所有窗口）
 * 业务逻辑一律不写在这里。
 * ============================================================ */
const { app, BrowserWindow, ipcMain, screen, powerMonitor, Tray, Menu, nativeImage, session, globalShortcut, Notification, clipboard, safeStorage, dialog, shell } = require('electron');
const { shouldTakeOver, probeDue, desiredIgnore, shouldRepair } = require('./overlay-hit');
const { createOverlayMouse } = require('./overlay-mouse');
const { diffState } = require('./peer-snapshot');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { execFile } = require('child_process');   // 只给 PEER_SHAKE_SELFTEST 用
const { parseReminder } = require('./reminder-parse');
const { AppWatch } = require('./app-watch');
const { Bridge, DEFAULT_PORT: BRIDGE_PORT } = require('./bridge');
const { petBox } = require('./wardrobe-bounds');
const { pickDisplay, fitPanel, normalizePlacement, placementFromBounds } = require('./peer-panel-place');
const { DietEngine } = require('./diet-engine');
const { parseMeal } = require('./diet-parse');
const { analyzePhoto, normalizeItems } = require('./diet-vision');
const { createStage } = require('./stage');
const { PeerHub } = require('./peer-hub');
const { PrankRunner } = require('./peer-prank');
const { PetUpdater } = require('./peer-update');
const voiceStore = require('./peer-voice');
const { Dm } = require('./peer-dm');
const { RoomChat } = require('./peer-room-chat');
const { PeerGroups } = require('./peer-groups');
const { AvatarStore } = require('./peer-avatar');
const { createSparkHost } = require('./spark-host');
const { createBondHost } = require('./bond-host');
const { LOBBY, chooseBoot } = require('./peer-lobby');
const { state: peerVersionState, menuTitle: peerMenuTitle } = require('./peer-version');
const autoStart = require('./autostart');
const {
  PeerIdentity, fingerprintOf, parseInvite, makeInvite,
  deriveRoomId, deriveEpoch, newRoomKey, newSecret
} = require('./peer-identity');
const { DEFAULT_PEER_CONFIG, validatePatch, pickPeerFields, publicSnapshot, shouldAutoJoin } = require('./peer-schema');
const { AVATAR_PRESETS } = require('./peer-proto');

/* 调试/测试时用独立档案，别把假数据写进用户真实的 focus-state.json */
if (process.env.PET_TMP_PROFILE) {
  try {
    const dir = path.join(require('os').tmpdir(), 'quizcopilot-' + process.env.PET_TMP_PROFILE);
    fs.mkdirSync(dir, { recursive: true });
    app.setPath('userData', dir);
  } catch (e) {}
}

/* 叮一下要在对方没有任何输入的情况下响。Chromium 默认会等一次用户手势，
   透明覆盖层永远等不到，所以直接放开自动播放限制。 */
try { app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required'); } catch (e) {}

/* 窗口比机器人本身大一圈：左右两侧都要能放下气泡（气泡最宽 240 + 间距 54）。
   机器人钉在窗口中偏右的位置，靠屏幕左缘时气泡翻到右边也不会被裁 */
const WIN_W = 990;
/* 高度比机器人本身高一截：上半部分给聊天 / 装扮面板用。
   机器人坐标不变，所以 PET_BOX 也不变；多出来的透明区域是点击穿透的。 */
const WIN_H = 520;
const ZOOM = 1.5;

const CSS_BOT_X = 300;      // 机器人在窗口内的 CSS 横坐标
const CSS_BOT_W = 50;
const CSS_BOT_Y = 210;
const CSS_BOT_H = 52;

let win = null;
let tray = null;let wardrobeWin = null;
let stage = null;        // 表演舞台：史诗动画时临时向上长高
let pomoWin = null;      // 番茄钟窗口
let todoWin = null;      // 待办与提醒窗口
let dietWin = null;      // 今天吃了什么
let welcomeWin = null;   // 首次运行向导
let peerHub = null;      // 联机访客层
let peerIdentity = null; // 联机身份（私钥只在主进程）
let peerPanelWin = null; // 好友与联机（独立面板）
/* 摄像头只在用户明确点了「拍摄」之后放行一小段：默认一律拒绝。
   不这么做的话，聊天面板里任何一段第三方脚本都能悄悄开摄像头。 */
let cameraAllowUntil = 0;
const CAMERA_GRACE_MS = 60000;
let peerConnectResult = null; // 渲染层真正的 connect 结果（主进程 joinRoom 只负责发指令）
let prank = null;        // 恶作剧执行器
let updater = null;      // 自动更新
let state = { x: null, y: null };

/* 前台应用监听：拿不到就当没有，不影响其余功能 */
const appWatch = new AppWatch();
appWatch.on('error', () => {});

/* 浏览器桥：扩展连上来之后，桌宠就能让它去干活 */
const bridge = new Bridge();
bridge.on('error', () => {});
let bridgeWasOn = false;

const stateFile = () => path.join(app.getPath('userData'), 'pet-window.json');

function readState() {
  try {
    const raw = fs.readFileSync(stateFile(), 'utf8');
    const o = JSON.parse(raw);
    if (o && typeof o === 'object') state = o;
  } catch (e) { /* 第一次启动没有文件，正常 */ }
}

function writeState() {
  try { fs.writeFileSync(stateFile(), JSON.stringify(state)); } catch (e) {}
}

function defaultPos() {
  const a = screen.getPrimaryDisplay().workArea;
  return {
    x: a.x + a.width - PET_BOX.right - 4,
    y: a.y + a.height - PET_BOX.bottom - 4
  };
}

/* 机器人在窗口里的位置（DIP 像素）= CSS 坐标 × 1.5。
   夹边界必须按「机器人的框」算，不能按窗口算——窗口两侧全是给气泡留的空白。
   缩放围绕机器人底边中心，换尺寸时底边不动，配件也一起缩。 */
const PET_BOX = petBox(1, null, { x: CSS_BOT_X, y: CSS_BOT_Y, w: CSS_BOT_W, h: CSS_BOT_H, zoom: ZOOM });
let petScale = 1;          // 0.7 - 1，设置里的「桌宠大小」
let currentWear = null;    // 最近一次衣橱上报的穿搭，换尺寸时要一起算边界

/* 直接尊重系统工作区，不猜测自动隐藏任务栏的高度。 */
function bottomReserve(d) {
  return 0; // workArea 已包含系统保留区域，不再猜测任务栏高度
}

/* 这台机器 1.5 缩放下，BrowserWindow.setPosition 会把窗口宽高各撑大 1px；
   逐帧移动几百次就会明显变形（实测 260 宽被撑到 461）。
   所以移动一律用带尺寸的 setBounds。 */
function moveWindow(w, x, y, width, height) {
  if (!w || w.isDestroyed()) return;
  w.setBounds({
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height)
  });
  // 桌宠挪了位置，联机要重算脚底中点（内部有 100ms 节流）
  if (w === win && peerHub) peerHub.touchAnchor();
}

/* 换显示器 / 分辨率变了以后，别让它停在屏幕外面找不着 */
function clampToScreen(x, y) {
  const center = { x: Math.round(x + (PET_BOX.left + PET_BOX.right) / 2), y: Math.round(y + (PET_BOX.top + PET_BOX.bottom) / 2) };
  const d = screen.getDisplayNearestPoint(center);
  const a = d.workArea;
  const M = 2;                 // 贴边留一点点缝，别和屏幕边框糊在一起
  const reserve = bottomReserve(d);

  return {
    x: Math.min(
      Math.max(x, a.x - PET_BOX.left + M),
      a.x + a.width - PET_BOX.right - M
    ),
    y: Math.min(
      Math.max(y, a.y - PET_BOX.top + M),
      a.y + a.height - PET_BOX.bottom - M - reserve
    )
  };
}

// 配饰露在头顶/下巴外的部分也要留在屏幕内；未穿戴时不增加空白边界。
function updatePetBox(scale, wear) {
  const box = petBox(scale, wear == null ? currentWear : wear, {
    x: CSS_BOT_X, y: CSS_BOT_Y, w: CSS_BOT_W, h: CSS_BOT_H, zoom: ZOOM
  });
  PET_BOX.left = box.left;
  PET_BOX.top = box.top;
  PET_BOX.right = box.right;
  PET_BOX.bottom = box.bottom;
}

/* 换桌宠大小：主进程只负责边界和贴边，视觉缩放由渲染层做。
   底边保持不动，所以窗口位置不主动挪，只在贴边时夹一下。 */
function applyPetScale(scale, wear) {
  stage?.restore('pet-scale');      // 扩高状态下的 bounds 不能拿来算贴边
  petScale = Math.max(0.7, Math.min(1, Number(scale) || 1));
  updatePetBox(petScale, wear == null ? currentWear : wear);
  if (!win || win.isDestroyed()) return petScale;
  const b = win.getBounds();
  const p = clampToScreen(b.x, b.y);
  if (p.x !== b.x || p.y !== b.y) {
    moveWindow(win, p.x, p.y, b.width, b.height);
    state = p;
    writeState();
  }
  tellSide(true);
  return petScale;
}

ipcMain.on('pet:outfitBounds', (e, wear={}) => {
  if (!win || e.sender !== win.webContents) return;
  stage?.restore('outfit-bounds');
  currentWear = wear;
  updatePetBox(petScale, currentWear);
  const b = win.getBounds(), p = clampToScreen(b.x, b.y);
  if (p.x !== b.x || p.y !== b.y) {
    moveWindow(win, p.x, p.y, b.width, b.height);
    state = p;
    writeState();
  }
});

ipcMain.on('pet:scale', (e, scale) => {
  if (!win || e.sender !== win.webContents) return;
  applyPetScale(scale, currentWear);
});

/* ---------------- 表演舞台 ---------------- */
/* 渲染层要「飞出屏幕」时申请把窗口向上加高；单位一律是 CSS px。 */
ipcMain.handle('pet:stage', (e, req = {}) => {
  if (!win || e.sender !== win.webContents || !stage) return { ok: false, reason: 'denied' };
  return stage.acquire({
    id: req.id,
    want: req.want,
    mode: req.mode,
    ttl: Math.min(20000, Number(req.ttl) || 12000)
  });
});

ipcMain.on('pet:stage-end', (e) => {
  if (!win || e.sender !== win.webContents || !stage) return;
  stage.restore('renderer');
});

/* 气泡朝哪边：靠屏幕左缘时右边才放得下，其余情况都在左边 */
let bubbleSide = null;

function tellSide(force) {
  if (!win || win.isDestroyed()) return;
  const b = win.getBounds();
  const petX = b.x + PET_BOX.left;
  const a = screen.getDisplayNearestPoint({ x: petX, y: b.y + PET_BOX.top }).workArea;
  const need = Math.round((240 + 54) * ZOOM * petScale);     // 气泡最大宽度 + 与机器人间距
  const side = (petX - need < a.x + 4) ? 'right' : 'left';
  if (!force && side === bubbleSide) return;
  bubbleSide = side;
  try { win.webContents.send('pet:side', side); } catch (e) {}
}

function createWindow() {
  readState();
  const pos = clampToScreen(...(Number.isFinite(state.x) && Number.isFinite(state.y)
    ? [state.x, state.y] : Object.values(defaultPos())));
  state = pos;

  win = new BrowserWindow({
    width: WIN_W,
    height: WIN_H,
    x: pos.x,
    y: pos.y,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });

  win.setAlwaysOnTop(true, 'screen-saver');
  win.setMenuBarVisibility(false);
  // 默认整窗穿透；渲染层鼠标移到机器人身上再打开
  win.setIgnoreMouseEvents(true, { forward: true });

  // 表演舞台：史诗动画要飞出屏幕时，把窗口临时向上长高。
  // 只改 y/height，底边不动 —— 渲染层的机器人是 bottom 定位，屏幕位置不变。
  stage = createStage({
    getWin: () => win,
    screen,
    petBox: PET_BOX,
    zoom: ZOOM,
    onReset: (r) => {
      if (process.env.PERF_TEST) console.log('stage-reset', JSON.stringify(r));
      try { if (win && !win.isDestroyed()) win.webContents.send('pet:stage-reset', r); } catch (e) {}
    }
  });

  /* 页面重载/重新加载：重新等渲染层 ready；如果之前已经进过房，允许再进一次 */
  win.webContents.on('did-start-loading', () => {
    rendererReady = false;
    if (bootJoin) bootJoin.fired = false;
  });

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

    win.webContents.on('did-finish-load', () => {
    // 放大整页：气泡、动画、点击区域一起等比放大，不用改机器人任何尺寸
    win.webContents.setZoomFactor(ZOOM);
    tellSide();

    // 页面刚起来，把当前锚点补发一次（之前那次可能发在订阅之前）
    try {
      if (peerHub && peerHub.anchor) win.webContents.send('pet:anchor', peerHub.anchor);
    } catch (e) {}

    // 调试用：PET_SHOT=路径 启动时，截一张窗口自身的图然后退出（验证透明通道）
    if (process.env.PET_SHOT) {
      // 验证「按应用说话」时不能同时开专注：专注会把 chatLevel 压成 0，气泡全静音
      if (!process.env.PET_FAKE_APP) setTimeout(() => send({ type: 'pomo', action: 'focus', min: 25 }), 700);
      setTimeout(async () => {
        try {
          const img = await win.capturePage();
          fs.writeFileSync(process.env.PET_SHOT, img.toPNG());
          const errs = await win.webContents.executeJavaScript(
            'JSON.stringify(window.__petErrors || [])'
          );
          console.log('renderer-errors:', errs);

          // 截图用的计时别留在存储里，否则下次启动头顶还挂着倒计时
          try {
            await win.webContents.executeJavaScript(
              "(function(){var s=JSON.parse(localStorage.getItem('qc.pet.store')||'{}');" +
              "delete s.qcPomo;localStorage.setItem('qc.pet.store',JSON.stringify(s));})()"
            );
          } catch (e) {}
        } catch (err) {
          console.error('capture failed', err);
        }
        app.quit();
      }, (process.env.PET_FAKE_APP || process.env.BRIDGE_MOCK) ? 5200 : 2400);
    }
  });

  win.once('ready-to-show', () => {
    win.showInactive();   // 出现时不抢焦点
  });

  win.on('closed', () => { win = null; });
}


// One owner for timer, tasks and history; windows only render snapshots.
const { FocusEngine } = require('./focus-engine');
let focusEngine = null;
function saveFocus() {
  const target = path.join(app.getPath('userData'), 'focus-state.json');
  fs.writeFileSync(target + '.tmp', JSON.stringify(focusEngine.data));
  fs.renameSync(target + '.tmp', target);
}
function broadcastFocus() {
  const data = focusEngine.snapshot();
  if (tray) tray.setContextMenu(Menu.buildFromTemplate(menuTemplate(true)));
  for (const w of [win, pomoWin, todoWin]) if(w && !w.isDestroyed()) w.webContents.send('focus:state', data);
}
ipcMain.handle('focus:command', (e, action, arg) => {
  if (![win, pomoWin, todoWin].some(w => w && e.sender === w.webContents)) throw Error('窗口不可用');
  const result = focusEngine.command(action, arg);
  saveFocus(); broadcastFocus(); return result;
});
function initFocus() {
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'focus-state.json'), 'utf8')); } catch (_) {}
  focusEngine = new FocusEngine(saved);
  let remindReady = false;
  setTimeout(() => { remindReady = true; }, 1600);   // 等窗口加载好再补发，不然没人说话
  setInterval(() => {
    if (focusEngine.tick()) {
      saveFocus(); broadcastFocus();
      /* 系统通知单独可关：坐在电脑前盯着计时的人不需要再来一条 */
      if (loadConfig().focusNotice !== false) {
        const n = focusEngine.data.notice;
        const notice = new Notification({ title: n.kind === 'focus' ? '专注完成，辛苦了' : '休息结束', body: n.kind === 'focus' ? '站起来活动一下，下一轮由你开始。' : '准备好了，再开始下一轮专注。' });
        notice.on('click', openPomo); notice.show();
      }
    }
    if (remindReady) {
      const due = focusEngine.dueReminders();
      if (due.length) {
        saveFocus(); broadcastFocus();
        due.forEach(fireReminder);
      }
      const review = focusEngine.dueDailyReview();
      /* 照样算出「今天回顾过了」，但开关关掉就不弹：不然第二天补发一串。 */
      if (review && loadConfig().eveningReview !== false) {
        saveFocus();
        fireDailyReview(review);
      }
    }
    if (tray) {
      const p = focusEngine.data.current;
      const ms = p && p.countUp ? focusEngine.elapsedOf(p) : focusEngine.remaining();
      const seconds = Math.ceil(ms / 1000);
      const label = p ? (p.paused ? '已暂停' : p.countUp ? '正计时' : p.kind === 'focus' ? '专注' : '休息') : '';
      tray.setToolTip(p ? `${label} · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : 'QuizCopilot 桌宠');
    }
  }, 1000);
}

/* ---------------- 托盘 ---------------- */

function send(cmd) {
  if (win && !win.isDestroyed()) win.webContents.send('pet:cmd', cmd);
}

function quickPomoSubmenu() {
  return {
    label: '快速开始',
    submenu: [
      { label: '专注 25 分钟', click: () => send({ type: 'pomo', action: 'focus', min: 25 }) },
      { label: '专注 45 分钟', click: () => send({ type: 'pomo', action: 'focus', min: 45 }) },
      { label: '专注 60 分钟', click: () => send({ type: 'pomo', action: 'focus', min: 60 }) },
      { type: 'separator' },
      { label: '休息 5 分钟', click: () => send({ type: 'pomo', action: 'break', min: 5 }) },
      { label: '休息 10 分钟', click: () => send({ type: 'pomo', action: 'break', min: 10 }) },
      { type: 'separator' },
      { label: '停止计时', click: () => send({ type: 'pomo', action: 'stop' }) }
    ]
  };
}

/* 菜单第一行：现在什么状态，一眼能看出来，不用点进去猜 */
function statusLine() {
  const p = focusEngine?.data?.current;
  if (!p) {
    const n = focusEngine?.data?.completed || 0;
    return n ? `空闲 · 今天已经 ${n} 个番茄` : '空闲 · 今天还没开始';
  }
  const left = Math.ceil(focusEngine.remaining() / 1000);
  const clock = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
  const kind = p.countUp ? '正计时' : p.kind === 'focus' ? '专注' : '休息';
  return `${p.paused ? '已暂停' : kind + '中'} · 还剩 ${clock}`;
}

/* 菜单里给个快捷键提示；不挂 accelerator，避免和全局键重复触发 */
function hotkeyText() {
  return String(answerHotkey || '')
    .replace('CommandOrControl', 'Ctrl')
    .replace('Command', 'Cmd')
    .replace(/\+/g, ' + ');
}

let shortcutBindings = new Map();
function menuTemplate(forTray) {
  const hk = hotkeyText();
  const items = [
    { label: statusLine(), enabled: false },
    { label: bridge.connected ? '浏览器已连接' : '浏览器未连接 · 装好扩展会自动连上', enabled: false },
    { type: 'separator' },
    { label: '⏱  开始专注 / 番茄钟', accelerator: 'Ctrl+Alt+P', click: openPomo },
    { label: '☑  待办与提醒', accelerator: 'Ctrl+Alt+T', click: openTodo },
    { label: '🍚  今天吃了什么', accelerator: 'Ctrl+Alt+D', click: openDiet },
    ...(focusEngine?.data.current
      ? [{
          label: focusEngine.data.current.paused ? '▶  继续计时' : '⏸  暂停计时',
          click: () => {
            focusEngine.command(focusEngine.data.current?.paused ? 'resume' : 'pause');
            saveFocus();
            broadcastFocus();
          }
        }]
      : []),
    { type: 'separator' },
    { label: '浏览器助手', submenu: [
    { label: '⚡  让浏览器答题' + (hk ? '    ' + hk : ''), enabled: bridge.connected, click: () => send({ type: 'solve' }) },
    { label: '📋  打开答题面板', enabled: bridge.connected, click: () => bridge.send('panel-open') },
    ] },
    { label: '✨  表演一下', submenu: [
      { label: '随便来一个', click: () => send({ type: 'perform' }) },
      { type: 'separator' },
      { label: '🚀  火箭升空（飞出屏幕）', click: () => send({ type: 'perform', id: 'rocket' }) },
      { label: '🌧  暴雨', click: () => send({ type: 'perform', id: 'storm' }) },
      { label: '⛏  地底探险', click: () => send({ type: 'perform', id: 'mine' }) },
      { label: '🌠  流星许愿', click: () => send({ type: 'perform', id: 'meteor' }) },
      { label: '🌊  深海下潜', click: () => send({ type: 'perform', id: 'deepsea' }) },
      { label: '🌌  极光雪原', click: () => send({ type: 'perform', id: 'aurora' }) },
      { label: '🎆  烟花庆典', click: () => send({ type: 'perform', id: 'fireworks' }) },
      { type: 'separator' },
      { label: '🌈  雨后彩虹', click: () => send({ type: 'perform', id: 'rainbow' }) },
      { label: '✈️  纸飞机', click: () => send({ type: 'perform', id: 'paperplane' }) },
      { label: '🎂  生日蛋糕', click: () => send({ type: 'perform', id: 'birthday' }) },
      { label: '☕  雨天咖啡馆', click: () => send({ type: 'perform', id: 'cocoa' }) },
      { label: '🌸  樱花飘落', click: () => send({ type: 'perform', id: 'sakura' }) },
      { type: 'separator' },
      { label: '🏔  攀登雪山', click: () => send({ type: 'perform', id: 'climb' }) },
      { label: '🛡  守卫城堡', click: () => send({ type: 'perform', id: 'castle' }) },
      { label: '🎣  湖边垂钓', click: () => send({ type: 'perform', id: 'fishing' }) },
      { label: '🚀  星际漂流', click: () => send({ type: 'perform', id: 'orbit' }) }
    ] },
    { label: '🎨  衣橱与换装', click: () => send({ type: 'wardrobe' }) },
    { type: 'separator' },
    /* 立牌子是「随口一句」的动作：给几个常用预设，不用开面板。
       要写别的再进面板，低频操作不占菜单。 */
    {
      label: '🪧  我的留言',
      submenu: [
        { label: '去自习了', click: () => setPeerNote('去自习了') },
        { label: '去吃饭', click: () => setPeerNote('去吃饭') },
        { label: '去睡觉了', click: () => setPeerNote('去睡觉了') },
        { label: '打游戏', click: () => setPeerNote('打游戏') },
        { label: '忙一会儿，别打扰', click: () => setPeerNote('忙一会儿') },
        { type: 'separator' },
        { label: '自定义…', click: () => openPeerPanel('note') },
        { label: '收起牌子', click: () => setPeerNote('') }
      ]
    },
    { label: '🌐  好友与联机…', accelerator: 'Ctrl+Alt+M', click: openPeerPanel },
    { label: '🙈  收起 / 叫回桌宠（联机不断）', accelerator: 'Ctrl+Alt+H', click: toggleWin },
    { type: 'separator' },
    { label: '🎓  新手引导（五步）', click: openWelcome },
    { label: '⌖  找回桌宠（移到右下角）', click: recenter }
  ];

  // 快速开始和显隐只放在托盘：菜单短一点，少点误触
  if (forTray) {
    items.push({ type: 'separator' });
    items.push(quickPomoSubmenu());
    items.push({ type: 'separator' });
    items.push({ label: '显示 / 隐藏', accelerator: 'Ctrl+Alt+Q', click: toggleWin });
  }

  items.push({ type: 'separator' });
  items.push({ label: '⚙  设置…', click: openSettings });
  items.push({ label: '↻  重启桌宠', click: () => { app.relaunch(); app.quit(); } });
  items.push({ type: 'separator' });
  items.push({ label: '退出', click: () => app.quit() });
  for (const item of items) {
    if (!item.accelerator) continue;
    const key = item.accelerator.replace('Ctrl+', 'CommandOrControl+');
    const actual = shortcutBindings.get(key);
    item.label += '  ·  ' + (actual ? actual.replace('CommandOrControl', 'Ctrl') : '快捷键被占用');
    delete item.accelerator;
  }
  return items;
}

let hintedHide = false;

/* 隐身：用户自己把桌宠收起来了（Ctrl+Alt+H / 托盘图标）。
   这件事不能只是 win.hide()，还有三个下游要知道：
     1. 访客层要一起收起来 —— 否则自己的没了、别人的还在桌面上晃，
        想「清空屏幕」的时候反而更乱（peer-hub 的 setUserHidden）
     2. 房间里的人要看到我是半透明的「隐身中」，而不是以为我掉线了
        （主窗渲染层收到 pet:peer-hidden 后随 state 心跳发出 hid）
     3. 隐身期间不再接恶作剧 / 双人动作 —— 晃一个看不见的窗口、
        移动真实鼠标，对谁都不合理（prank-in 会直接拒）
   muted（Ctrl+Alt+O / 录屏回避）是另一件事，两者互不覆盖。 */
let petHidden = false;

function setPetHiddenByUser(on) {
  const next = !!on;
  if (petHidden === next) return;
  petHidden = next;
  try {
    if (win && !win.isDestroyed()) win.webContents.send('pet:peer-hidden', { on: next });
  } catch (e) {}
  try { if (peerHub) peerHub.setUserHidden(next); } catch (e) {}
}

/* 主窗重新显示后，把穿透状态拉回一个有确定起点的值：
   先允许鼠标事件（renderer 才能收到 mousemove 并重新判断 hover），
   240ms 后无论有没有人碰它，都恢复「默认穿透 + 转发鼠标移动」。
   不这样做的话，hide/show 之后 Windows 的实际穿透状态可能和
   ignoreState 这个缓存变量脱节，表现就是鼠标放上去不变手形、拖不动。 */
function cursorOnPet() {
  try {
    if (!win || win.isDestroyed()) return false;
    const p = screen.getCursorScreenPoint();
    const r = petRect();
    return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
  } catch (e) {
    return false;
  }
}

function resetPetInput() {
  if (!win || win.isDestroyed()) return;
  petHoverOn = false;
  ignoreState = false;
  try { win.setIgnoreMouseEvents(false); } catch (e) {}
  setTimeout(() => {
    if (!win || win.isDestroyed() || petHoverOn || cursorOnPet()) return;
    ignoreState = true;
    try { win.setIgnoreMouseEvents(true, { forward: true }); } catch (e) {}
  }, 300);
}

function showPet() {
  if (!win || win.isDestroyed()) return;
  win.show();
  /* 叫回来了就是「我人在」：隐身标记、访客层、恶作剧权限一起恢复。 */
  setPetHiddenByUser(false);
  /* 联机时访客层是一块全屏透明窗口。重新显示主窗后它可能还停在
     「临时接管鼠标」的状态，整块屏幕都被它盖住 —— 自己的桌宠就拖不动了。
     这里把命中盒、拖动标记和穿透一起复位，让下一次心跳重新上报。 */
  try { resetOverlayInput(true); } catch (e) {}
  resetPetInput();
  raisePet();
  win.focus();
}

/* 主进程自己盯着光标是否落在桌宠身上。
   hide/show 之后 Chromium 的 mousemove 转发偶尔会断，renderer 收不到
   hover 就永远不把窗口切成可交互，表现正是「鼠标放上去不变手形、拖不动」。
   这里只在「光标确实在桌宠上」时单向打开鼠标事件，离开仍然交给
   renderer 的 mouseleave 处理，不会影响气泡 / 聊天面板这些更大的 UI。 */
let petHoverTimer = null;
/* 渲染层报上来的「当前可点区域」（窗口内 CSS 坐标，含气泡 / 聊天面板）。
   主进程拿它判断「窗口还开着鼠标事件，但光标早就不在上面了」这种僵死状态。 */
let petHitRect = null;
let petHitRectAt = 0;
let petOutsideAt = 0;
function startPetHoverPoll() {
  if (petHoverTimer) clearInterval(petHoverTimer);
  petHoverTimer = setInterval(() => {
    try {
      if (!win || win.isDestroyed() || !win.isVisible()) return;
      if (followTarget === win) return;
      const now = Date.now();
      /* 反向兜底：窗口仍然是「可交互」，但光标已经不在可点区域里 1.5 秒。
         典型成因是 renderer 的 mouseleave 没送到（切窗口 / 窗口被压到下层），
         结果一整块 1008×450 的透明窗一直在吃点击 —— 别的窗口就点不到了。
         注意两个前置条件都要满足：既不在 petRect 里，也不在渲染层报的
         可点区域里；只要有一个说「在」，就一律不动。 */
      if (ignoreState === false && petHitRect && now - petHitRectAt < 3000) {
        const p = screen.getCursorScreenPoint();
        const b = win.getBounds();
        const inReported = p.x - b.x >= petHitRect.left - 4 && p.x - b.x <= petHitRect.right + 4 &&
          p.y - b.y >= petHitRect.top - 4 && p.y - b.y <= petHitRect.bottom + 4;
        if (!inReported && !cursorOnPet()) {
          if (!petOutsideAt) petOutsideAt = now;
          else if (now - petOutsideAt > 1500) {
            petOutsideAt = 0;
            ignoreState = true;
            win.setIgnoreMouseEvents(true, { forward: true });
            return;
          }
        } else {
          petOutsideAt = 0;
        }
      }
      if (petHoverOn) return;
      if (!cursorOnPet()) return;
      if (ignoreState === false) return;
      ignoreState = false;
      win.setIgnoreMouseEvents(false);
    } catch (e) {}
  }, 160);
}

/* 全屏浏览器 / 视频 / 游戏会把普通置顶窗口压到下面。
   访客层是 focusable:false 的覆盖窗，所以朋友的桌宠还在，自己的却没了。
   这里把主窗也提到 screen-saver 层，并在前台是这类程序时周期性重申一次。
   只在「前台不是我们自己」时做，否则设置页 / 好友面板会被桌宠压住。 */
const TOP_GUARD_KEYS = new Set(['browser', 'video', 'game']);

function raisePet() {
  if (!win || win.isDestroyed() || !win.isVisible()) return;
  /* 正在拖访客时绝不改主窗层级：主窗一被提到覆盖层上面，
     它的透明区域（1008×450）会立刻把指针从拖动里抢走，拖动就断在半路。 */
  if (overlayDragging) return;
  /* 用户正在看我们自己的面板 / 设置页时不要抢 z 序 */
  try {
    if (peerPanelWin && !peerPanelWin.isDestroyed() && peerPanelWin.isFocused()) return;
    if (settingsWin && !settingsWin.isDestroyed() && settingsWin.isFocused()) return;
  } catch (e) {}
  try {
    win.setAlwaysOnTop(true, 'screen-saver');
    win.moveTop();
  } catch (e) {}
}

let topGuardTimer = null;
function startTopGuard() {
  if (topGuardTimer) clearInterval(topGuardTimer);
  topGuardTimer = setInterval(() => {
    try {
      if (!win || win.isDestroyed() || !win.isVisible()) return;
      if (appWatch.isSelfForeground()) return;
      const info = appWatch.last;
      if (!info || !TOP_GUARD_KEYS.has(info.key)) return;
      raisePet();
    } catch (e) {}
  }, 4000);
}

function toggleWin() {
  if (!win) return;
  stage?.restore('toggle');
  if (win.isVisible()) {
    win.hide();
    /* 主窗藏起来后，访客层可能还停在「接管鼠标」的状态；
       复位一次，别让一块看不见的全屏窗口挡着桌面。 */
    try { resetOverlayInput(true); } catch (e) {}
    /* 自己收了，屋里的人也一起收（见 setPetHiddenByUser 的注释）。
       正在晃窗 / 抢鼠标的恶作剧先停掉：对象已经不在了。 */
    setPetHiddenByUser(true);
    try { stopSystemEffects('hide'); } catch (e) {}
    // 藏起来就找不回来了（skipTaskbar + 托盘图标可能缩在 ^ 里），所以留一句话
    if (!hintedHide && tray && tray.displayBalloon) {
      hintedHide = true;
      try {
        tray.displayBalloon({
          title: '桌宠收起来了',
          content: '联机还在。朋友那边会看到你半透明的「隐身中」；再按 Ctrl+Alt+H / Ctrl+Alt+Q 叫回来'
        });
      } catch (e) {}
    }
  } else {
    showPet();
  }
}

function recenter() {
  if (!win) return;
  stage?.restore('recenter');
  const initial = defaultPos();
  const p = clampToScreen(initial.x, initial.y);
  win.setBounds({ x: p.x, y: p.y, width: WIN_W, height: WIN_H });
  state = p;
  writeState();

  if (!win.isVisible()) win.show();

  // 菜单关闭时系统会重排 z 序，alwaysOnTop 有时不生效，
  // 表现就是「位置对了但看不见」——等菜单收完再提一次层级
  win.setAlwaysOnTop(true, 'screen-saver');
  win.moveTop();
  if (win.webContents) win.webContents.invalidate();   // 透明窗口移动后偶尔不重绘
  setTimeout(() => {
    if (!win || win.isDestroyed()) return;
    win.setAlwaysOnTop(true, 'screen-saver');
    win.moveTop();
    if (win.webContents) win.webContents.invalidate();
  }, 80);
}

function createTray() {
  const iconPath = path.join(__dirname, '..', 'quiz-copilot', 'icons', 'icon32.png');
  let img = nativeImage.createFromPath(iconPath);
  if (img.isEmpty()) img = nativeImage.createEmpty();

  tray = new Tray(img.resize({ width: 16, height: 16 }));
  tray.setToolTip('QuizCopilot 桌宠');
  tray.setContextMenu(Menu.buildFromTemplate(menuTemplate(true)));
  tray.on('click', toggleWin);
}

/* ---------------- 配置 & 模型调用 ---------------- */

const DEFAULT_CONFIG = {
  baseUrl: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat',
  apiKey: '',
  temperature: 0.7,
  chatLevel: 3,   // 闲聊：0 安静 / 1 少 / 2 正常 / 3 多
  appLevel: 3,    // 切换软件：0 不说 / 1 少 / 2 正常 / 3 多
  eveningReview: true, focusNotice: true,  // 每晚待办回顾 22:30 · 专注/休息结束系统通知
  petScale: 1,    // 桌宠大小：0.7 小 / 0.8 / 0.9 / 1 标准
  appearancePalette: 'cream', // 窗口配色：设置页里可实时预览
  appearanceSkin: 'cabin',    // 窗口皮肤：材质、边框与角标装饰
  appearanceFont: 'system',   // 窗口字体：只列本机真实安装的字体
  appearanceFontWeight: 400,  // 字重：300 细 / 400 常规 / 500 中粗 / 600 加粗
  // 答题：这些会同步给浏览器扩展，扩展照着做
  autoFill: true,            // 答完直接写进页面
  autoPage: false,           // 自动翻页（连续做题）
  pageLimit: 30,             // 最多连做几页
  hideWithBridge: true,      // 桌宠在时隐藏网页里的小机器人
  answerHotkey: 'CommandOrControl+Alt+A',  // 全局答题快捷键
  // 截图答题：网页读不到字时改让视觉模型看图
  shotMode: false,
  visionModel: '',
  visionBaseUrl: '',
  visionApiKey: '',
  bridgePort: BRIDGE_PORT,  // 浏览器桥端口
  bridgeToken: '',          // 留空表示不校验（只监听本机回环）
  // 联机：字段定义和校验都在 peer-schema.js，这里只铺默认值
  ...DEFAULT_PEER_CONFIG
};

const configFile = () => path.join(app.getPath('userData'), 'config.json');

function loadConfig() {
  try {
    const raw = fs.readFileSync(configFile(), 'utf8');
    const o = JSON.parse(raw);
    return Object.assign({}, DEFAULT_CONFIG, o && typeof o === 'object' ? o : {});
  } catch (e) {
    return Object.assign({}, DEFAULT_CONFIG);
  }
}

function saveConfig(next) {
  try {
    fs.mkdirSync(path.dirname(configFile()), { recursive: true });
    fs.writeFileSync(configFile(), JSON.stringify(next, null, 2), 'utf8');
    return true;
  } catch (e) {
    return false;
  }
}

/* 聊天里说「明天九点提醒我交报告」——本地解析，不花一次模型调用。
   只认带提醒意图的句子；「你还记得我吗」这种解析不出时间，照常交给模型。 */
const REMIND_INTENT = /提醒|记得|别忘了|别忘记|叫我|喊我|闹钟|到点/;

function tryCreateReminder(text) {
  if (typeof text !== 'string' || !REMIND_INTENT.test(text)) return null;
  if (!focusEngine) return null;

  const p = parseReminder(text, Date.now());
  if (!p.ok) {
    if (p.reason === 'past') {
      return { ok: true, reminder: false, text: `${p.whenText} 已经过了，要换个时间吗？` };
    }
    return null;   // 没时间：让模型正常接话
  }

  try {
    focusEngine.command('reminderAdd', { title: p.title, dueAt: p.dueAt });
    saveFocus();
    broadcastFocus();
    return {
      ok: true,
      reminder: true,
      text: `好，${p.whenText} 提醒你「${p.title}」。到点我走过去给你留张便签。`
    };
  } catch (err) {
    return { ok: true, reminder: false, text: String((err && err.message) || err).slice(0, 80) };
  }
}

ipcMain.handle('chat:send', async (e, messages) => {
  const last = Array.isArray(messages)
    ? [...messages].reverse().find((m) => m && m.role === 'user')
    : null;
  const hit = tryCreateReminder(last && last.content);
  if (hit) return hit;

  const cfg = loadConfig();
  if (!cfg.apiKey) return { ok: false, error: 'no-key' };

  const base = String(cfg.baseUrl || '').replace(/\/+$/, '');
  const url = /\/chat\/completions$/i.test(base) ? base : base + '/chat/completions';

  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: AbortSignal.timeout(60000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + cfg.apiKey
      },
      body: JSON.stringify({
        model: cfg.model,
        temperature: Number.isFinite(Number(cfg.temperature)) ? Number(cfg.temperature) : 0.7,
        messages: Array.isArray(messages) ? messages : []
      })
    });

    const json = await res.json().catch(() => null);

    if (!res.ok) {
      const msg =
        (json && json.error && (json.error.message || json.error.type)) || 'HTTP ' + res.status;
      return { ok: false, error: String(msg).slice(0, 160) };
    }

    const text =
      json && json.choices && json.choices[0] && json.choices[0].message
        ? json.choices[0].message.content
        : '';

    return { ok: true, text: String(text || ''), usage: (json && json.usage) || null };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err).slice(0, 160) };
  }
});

/* 配置里有 apiKey / visionApiKey / bridgeToken，只给真正需要的几个窗口。
   以前这两个通道谁都能调：访客层拿到 Key 之后，再改 baseUrl 就能把它寄走。 */
function configSenderOk(e) {
  return isSettingsSender(e) || isPeerPanelSender(e) ||
    !!(win && !win.isDestroyed() && e.sender === win.webContents);
}

const APPEARANCE_PALETTES = new Set(['cream', 'apricot', 'moss', 'mint', 'moon', 'grape', 'cherry', 'amber', 'pixel', 'noir']);
const APPEARANCE_SKINS = new Set(['cabin', 'cosmos', 'garden', 'arcade', 'scroll', 'ocean', 'cloud', 'box']);
const APPEARANCE_FONTS = new Set(['system', 'yahei', 'dengxian', 'kaiti', 'xingkai', 'liti', 'xinwei', 'shuti', 'youyuan', 'hupo']);
const APPEARANCE_WEIGHTS = new Set([300, 400, 500, 600]);
function appearanceSnapshot(cfg) {
  const c = cfg || loadConfig();
  return {
    palette: APPEARANCE_PALETTES.has(c.appearancePalette) ? c.appearancePalette : DEFAULT_CONFIG.appearancePalette,
    skin: APPEARANCE_SKINS.has(c.appearanceSkin) ? c.appearanceSkin : DEFAULT_CONFIG.appearanceSkin,
    font: APPEARANCE_FONTS.has(c.appearanceFont) ? c.appearanceFont : DEFAULT_CONFIG.appearanceFont,
    fontWeight: APPEARANCE_WEIGHTS.has(Number(c.appearanceFontWeight)) ? Number(c.appearanceFontWeight) : DEFAULT_CONFIG.appearanceFontWeight
  };
}
function broadcastAppearance(cfg) {
  const data = appearanceSnapshot(cfg);
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w || w.isDestroyed()) continue;
    try { w.webContents.send('appearance:changed', data); } catch (e) {}
  }
}
/* 外观里没有密钥等敏感字段，所有本地渲染窗都可以读取。 */
ipcMain.handle('appearance:get', () => appearanceSnapshot(loadConfig()));

ipcMain.handle('settings:get', async (e) => {
  if (!configSenderOk(e)) return {};
  return Object.assign({}, loadConfig(), {
    hotkeyActive: answerHotkey,
    /* 登录项的真实状态以系统为准：用户可能在任务管理器里手动禁用过。
       异步查，别让 PowerShell 启动时间卡住设置窗。 */
    peerAutoStart: await readAutoStartAsync()
  });
});

ipcMain.handle('settings:save', async (e, cfg) => {
  if (!configSenderOk(e)) return { ok: false, reason: 'bad-sender' };
  const prev = loadConfig();

  /* 联机字段先过白名单：类型或范围不对就整份拒绝，别写进磁盘。
     其余字段不在 schema 里，沿用原有逻辑。 */
  const peerCheck = validatePatch(pickPeerFields(cfg || {}));
  if (!peerCheck.ok) {
    const err = peerCheck.errors[0] || { key: 'peer', reason: 'invalid' };
    return { ok: false, error: 'peer:' + err.key + ':' + err.reason };
  }

  /* 用 prev 兜底，而不是只叠 DEFAULT_CONFIG：
     渲染层没提交的字段保持原值，新增字段也不会被一次保存冲掉。 */
  const next = Object.assign({}, DEFAULT_CONFIG, prev, cfg || {}, peerCheck.value);
  next.petScale = Math.max(0.7, Math.min(1, Number(next.petScale) || 1));
  /* 提醒开关只认布尔：别让一个字符串 "false" 被当成开着 */
  for (const k of ['eveningReview', 'focusNotice']) next[k] = next[k] !== false;
  next.appearancePalette = APPEARANCE_PALETTES.has(String(next.appearancePalette)) ? String(next.appearancePalette) : appearanceSnapshot(prev).palette;
  next.appearanceSkin = APPEARANCE_SKINS.has(String(next.appearanceSkin)) ? String(next.appearanceSkin) : appearanceSnapshot(prev).skin;
  next.appearanceFont = APPEARANCE_FONTS.has(String(next.appearanceFont)) ? String(next.appearanceFont) : appearanceSnapshot(prev).font;
  next.appearanceFontWeight = APPEARANCE_WEIGHTS.has(Number(next.appearanceFontWeight)) ? Number(next.appearanceFontWeight) : appearanceSnapshot(prev).fontWeight;

  /* 开机自启归主设置管：系统登录项写不进去就把配置回填成实际值，
     返回给设置页，让它别显示一个假的「已开启」。 */
  let autoStart = null;
  if ('peerAutoStart' in peerCheck.value) {
    autoStart = applyAutoStart(next.peerAutoStart === true);
    next.peerAutoStart = autoStart;
  }

  /* 快捷键先试：被别的软件占了就保留原来的，别让设置页显示一个按了没反应的键 */
  const wanted = String(next.answerHotkey == null ? DEFAULT_CONFIG.answerHotkey : next.answerHotkey).trim();
  let hotkey = { ok: true, accel: wanted };
  if (wanted !== answerHotkey) {
    hotkey = registerAnswerHotkey(wanted);
    if (!hotkey.ok) {
      const back = String(prev.answerHotkey || '');
      registerAnswerHotkey(back);
      next.answerHotkey = back;
      hotkey.kept = back;
    }
  }

  const ok = saveConfig(next);
  if (!ok) {
    // 写盘失败就把快捷键换回上一个，别留下一个只在内存里生效的键
    registerAnswerHotkey(String(prev.answerHotkey || ''));
    return { ok: false, hotkey: hotkey };
  }
  broadcastAppearance(next);

  /* 自动更新的方式和频率也在这一页：改完立刻按新值重排，
     否则要等旧定时器到点（最长 24 小时）才生效。 */
  if (updater && (next.peerUpdateMode !== prev.peerUpdateMode ||
      Number(next.peerUpdateEvery) !== Number(prev.peerUpdateEvery))) {
    try { updater.reschedule(); } catch (e) {}
  }

  // 说话频率改完立刻生效，不用重启桌宠
  if (win && !win.isDestroyed()) {
    win.webContents.send('pet:cmd', {
      type: 'chatCfg',
      chatLevel: next.chatLevel,
      appLevel: next.appLevel,
      answerHotkey: next.answerHotkey
    });
    // 大小也立刻生效：主进程先算边界，渲染层再做视觉缩放
    win.webContents.send('pet:cmd', { type: 'scale', value: next.petScale });
  }
  applyPetScale(next.petScale, currentWear);

  // 答题开关同步给扩展；离线就先存着，桥连上时会自动补推
  const pushed = await pushAnswerConfig(next);

  return {
    ok: true,
    hotkey: hotkey,
    pushed: !!pushed.ok,
    pushError: pushed.ok ? '' : String(pushed.error || ''),
    autoStart: autoStart
  };
});

/* ---------------- 浏览器桥 ---------------- */

ipcMain.handle('bridge:status', () => bridge.status());
ipcMain.handle('bridge:page', () => bridge.page);
/* 让扩展去答题：动作名交给它自己分发，这边不关心细节 */
ipcMain.handle('bridge:solve', () => bridge.send('solve'));
ipcMain.handle('bridge:cmd', (e, action) => {
  const allow = new Set(['solve', 'start', 'panel', 'panel-open', 'config', 'ping']);
  if (!allow.has(String(action))) return { ok: false, error: 'bad-action' };
  return bridge.send(String(action));
});

/* ---------------- 联机 ---------------- */

function isSettingsSender(e) {
  return !!(settingsWin && !settingsWin.isDestroyed() && e.sender === settingsWin.webContents);
}

/* 开机自动进房：等「渲染层脚本就绪」和「主进程配置就绪」两个条件。
   以前只在 did-finish-load 之后注册 once，页面先加载完就永远不触发；
   再加 1500ms 纯等待，白慢一截。现在谁后到都由 maybeBootJoin 触发。 */
let rendererReady = false;
let bootJoin = null;      // { invite, fired }

function maybeBootJoin() {
  if (!bootJoin || bootJoin.fired || !rendererReady) return;
  bootJoin.fired = true;
  /* 排队期间用户可能已经主动退房 / 紧急停止。开机、页面重载、
     5 秒兜底都只读同一份意图，不能各自恢复旧房。 */
  const cfg = loadConfig();
  if (!bootJoin.invite) return;
  if (bootJoin.lobby) {
    /* 大厅和普通房间受同一组总开关约束，但不要求 peerLastRoom 存在：
       第一次安装也应该能直接进大厅。 */
    if (cfg.peerAutoJoin === false || cfg.peerJoinIntent === false) {
      bootJoin.invite = '';
      return;
    }
  } else if (!shouldAutoJoin(cfg)) {
    bootJoin.invite = '';
    return;
  }
  peerTrace('[peer] boot-join' + (bootJoin.lobby ? ' lobby' : ''));
  try { joinRoom(bootJoin.invite, { boot: true }); } catch (e) {}
}

ipcMain.on('peer:ready', (e) => {
  if (!win || win.isDestroyed() || e.sender !== win.webContents) return;
  rendererReady = true;
  peerTrace('[peer] renderer-ready');
  maybeBootJoin();
});

function peerSend(cmd) {
  if (!win || win.isDestroyed()) return false;
  try {
    win.webContents.send('pet:cmd', Object.assign({ type: 'peer' }, cmd));
    return true;
  } catch (e) {
    return false;
  }
}

let friends = null;
let dm = null;
let roomChat = null;
let peerGroups = null;
let avatars = null;
let study = null;   // 联机自习室（M1）：主进程持权威状态
let game = null;    // 房间小游戏（M2/M3）：发起人权威

/* 私聊实例跟着好友实例一起建：好友通道一上线就能收私聊，
   不用等面板先发一条命令，把回调装晚了会漏掉刚上线的第一条。 */
function makeDm(f) {
  dm = new Dm({
    file: path.join(app.getPath('userData'), 'peer-dm-v1.json'),
    friends: f,
    voice: voiceStore,
    images: { save: (q) => peerImageSave(q), pathOf: (id) => peerImagePathB64(id) },
    safe: safeStorage,
    /* 私聊未读合并进桌宠头顶的红点；房间未读仍由渲染层自己上报。 */
    onStatus: (st) => {
      try { send({ type: 'badge', dm: Math.max(0, Number(st && st.unread) || 0) }); } catch (e) {}
    },
    notify: (info) => {
      /* 人正看着这个会话才不打扰。只看窗口焦点不够：
         面板开着但在房间聊天页时，私聊该冒泡还是要冒。 */
      const focused = !!(peerPanelWin && !peerPanelWin.isDestroyed() &&
        peerPanelWin.isVisible() && peerPanelWin.isFocused());
      if (focused && dm && dm.reading === info.fp) return;
      const preview = String((info && info.text) || '').slice(0, 40);
      if (!preview) return;
      send({
        type: 'say',
        text: String((info && info.nick) || '朋友') + '：' + preview,
        ms: 5200
      });
    }
  });
  if (peerIdentity) dm.setOwner(peerIdentity.fp);
  try { send({ type: 'badge', dm: Math.max(0, Number(dm.status().unread) || 0) }); } catch (e) {}
  f.onDm = (fp, m) => {
    try { dm.receive(fp, m); } catch (e) {}
    /* 收到一条已验签的私聊正文：记一次互动（回执/撤回不算） */
    try {
      if (m && m.type === 'dm') {
        getSpark().onInboundDm(fp, m);
        bondHost.note('msg', [fp], 'dm:' + String((m.data && m.data.mid) || m.id || ''));
      }
    } catch (e) {}
  };
  /* 火花的 spark-day / spark-sync 也走好友通道，但不是私聊，不能进 Dm。
     关系包同理：bond-* 只在这里分发，绝不广播到房间。 */
  f.onMsg = (fp, m) => {
    const mt = String((m && m.type) || '');
    if (/^spark-/.test(mt)) {
      try { getSpark().onMessage(fp, m); } catch (e) {}
    }
    if (/^bond-/.test(mt)) {
      try { getBond().onMessage(fp, m); } catch (e) {}
    }
  };
  f.onPulse = (fp) => { try { dm.kick(fp); } catch (e) {} };
  return dm;
}

function getDm() {
  getFriends();
  return dm;
}

/* 房间聊天只在开了「聊天持久化」的房间落盘；默认关。 */
function getRoomChat() {
  if (!roomChat) {
    roomChat = new RoomChat({
      file: path.join(app.getPath('userData'), 'peer-room-chat-v1.json'),
      safe: safeStorage,
      onError: () => {}
    });
  }
  return roomChat;
}

/* 从邀请码里取出房间号。老客户端的回执可能不带 roomId，
   这时靠邀请码自己反解，别让状态更新丢失。 */
function roomIdOfInvite(invite) {
  const p = parseInvite(String(invite || ''));
  return p.ok ? p.roomId : '';
}

/* 群操作前先确保这一行存在。
   老版本没写群列表、或者用户从邀请码直接进来时，rename/touch 会
   报 not-found 然后被面板静默吞掉——表现就是「改了群名没反应」。 */
function ensureGroup(roomId) {
  const g = getGroups();
  const id = String(roomId || '');
  if (!/^[-\w]{6,64}$/.test(id)) return g;
  if (g.get(id)) return g;
  let invite = '';
  const cfg = loadConfig();
  if (cfg.peerLastRoom) {
    const p = parseInvite(cfg.peerLastRoom);
    if (p.ok && p.roomId === id) invite = cfg.peerLastRoom;
  }
  g.upsert({ roomId: id, invite: invite });
  return g;
}

/* 群列表：邀请码在里面，必须加密；加密不可用时只在内存里活这一次会话。 */
function getGroups() {
  if (!peerGroups) {
    peerGroups = new PeerGroups({
      file: path.join(app.getPath('userData'), 'peer-groups-v1.json'),
      safe: safeStorage,
      lobby: LOBBY,
      onError: () => {}
    });
  }
  return peerGroups;
}

function getAvatars() {
  if (!avatars) {
    avatars = new AvatarStore({
      dir: path.join(app.getPath('userData'), 'peer-avatar'),
      onError: () => {}
    });
  }
  return avatars;
}

/* 我现在的头像：有本地照片就用照片（版本 = 内容哈希），
   否则用配置里的预设；两者都没有就返回 null，面板走首字兜底。
   选预设时会删照片、选照片时会把预设清空，所以「有没有文件」就是权威来源。 */
function selfAvatarInfo(cfg) {
  const fp = peerIdentity ? peerIdentity.fp : '';
  const store = getAvatars();
  if (fp && store.has(fp)) {
    return { av: { k: 'photo', i: '', v: store.version(fp) }, data: store.dataUrl(fp) };
  }
  const preset = String((cfg && cfg.peerAvatar) || '');
  if (preset) return { av: { k: 'preset', i: preset, v: '' }, data: '' };
  return { av: null, data: '' };
}

function profileTags(cfg) {
  return String((cfg && cfg.peerTags) || '').split('|')
    .map((t) => t.trim()).filter(Boolean).slice(0, 5);
}

/* 只认我们自己的图片 dataURL：base64 里不允许出现换行/空白，
   防止有人用超长字符串绕过长度检查。 */
function dataUrlBuffer(s) {
  const m = /^data:image\/(?:jpeg|png);base64,([A-Za-z0-9+/=]+)$/.exec(String(s || ''));
  if (!m) return null;
  try { return Buffer.from(m[1], 'base64'); } catch (e) { return null; }
}

function getFriends() {
  if (!friends && peerIdentity) {
    const { Friends } = require('./peer-friends');
    const cfg0 = loadConfig();
    friends = new Friends({ identity: peerIdentity, safe: safeStorage,
      /* 版本随 presence 报给好友：对方据此判断该不该发照片、能不能等已读。
         不传就永远是空串，等于把所有人都当旧版。 */
      version: app.getVersion(),
      /* 昵称同理：改完名字要让好友列表和房间成员都跟着变，
         而不是等下次加好友才刷。 */
      nick: cfg0.peerNick || '',
      bio: cfg0.peerBio || '',
      tags: profileTags(cfg0),
      avatar: selfAvatarInfo(cfg0).av,
      file: path.join(app.getPath('userData'), 'friends-v1.json'), transport: cmd => {
        if (cmd.action === 'friends-sync') { const cfg=loadConfig(); cmd.relayUrls=cfg.peerRelayUrls; cmd.turn=cfg.peerTurn; }
        return peerSend(cmd);
      },
      join: joinRoom,
      /* 对方确认收到邀请 / 对方进不去：把结果写回群列表，
         抽屉里的「待加入」才有真实状态，而不是永远挂着。 */
      onInviteAck: (fp, roomId, data) => {
        const rid = roomId || roomIdOfInvite(data && data.invite);
        if (!rid) return;
        try { ensureGroup(rid).ackInvited(rid, fp); } catch (e) {}
      },
      onInviteFail: (fp, roomId, why, data) => {
        const rid = roomId || roomIdOfInvite(data && data.invite);
        if (!rid) return;
        try { ensureGroup(rid).failInvited(rid, fp, why); } catch (e) {}
      },
      /* 审批入房申请时用来核对「还是不是同一间房」。
         只读刚连上的那一间；还没连上就返回空串，由 PeerFriends 决定怎么处理。 */
      currentRoom: () => {
        const s = peerHub && peerHub.status();
        return s && s.joined ? String(s.roomId || '') : '';
      },
      notify: text => { send({type:'say',text,ms:6000}); },   /* 只冒泡，不抢焦点 */
      room: () => {
        const cfg = loadConfig();
        const status = peerHub && peerHub.status();
        if (status && status.joined) {
          if ((status.peers || []).length + 1 >= (cfg.peerMaxPeople || 4)) return {ok:false,reason:'room-full'};
          return parseInvite(cfg.peerLastRoom).ok ? {ok:true,invite:cfg.peerLastRoom} : {ok:false,reason:'no-room'};
        }
        if (parseInvite(cfg.peerLastRoom).ok) {
          const r = joinRoom(cfg.peerLastRoom);
          return Object.assign({}, r, {invite:cfg.peerLastRoom});
        }
        return createRoom();
      }
    });
    makeDm(friends);
  }
  return friends;
}

/* ---------------- 文本信箱 ----------------
   独立成 service，主进程只做三件事：构造、start/stop、转发 IPC。
   失败一律不抛到启动流程：信箱挂了不能拖垮桌宠。
   默认 peerMailbox=false，关着时连文件都不会创建。 */
let mailService = null;
let mailStarting = null;

function mailRelaysOf(cfg) {
  const raw = String((cfg && cfg.peerMailRelays) || '').split(',');
  /* 不用正则：这行被转义吃过一次，改成前缀判断更稳，也更直观。 */
  const list = raw.map((x) => x.trim())
    .filter((x) => x.slice(0, 6).toLowerCase() === 'wss://' && x.length > 6 && !/\s/.test(x))
    .slice(0, 3);
  /* 留空用两个公开中继。只发到收件人绑定的中继是 v2 的目标，
     这一步先把「能收发」跑通；配了自己的中继就完全用自己的。 */
  return list.length ? list : ['wss://relay.damus.io', 'wss://nos.lol'];
}

function getMail() {
  if (mailService || !peerIdentity) return mailService;
  const cfg = loadConfig();
  let MailService = null;
  try { ({ MailService } = require('./peer-mail-service')); } catch (e) { return null; }
  let WS = null;
  try { WS = require('ws'); } catch (e) {}
  try {
    mailService = new MailService({
      dir: app.getPath('userData'),
      safe: safeStorage,
      identity: peerIdentity,
      friends: getFriends(),
      dm: getDm(),
      relays: mailRelaysOf(cfg),
      discoverable: cfg.peerDiscoverable === true,
      acceptRequests: cfg.peerAcceptRequests !== false,
      keepPendingText: cfg.peerKeepPendingText === true,
      WebSocketImpl: WS,
      log: (line) => peerTrace(line)
    });
  } catch (e) {
    mailService = null;
    return null;
  }
  mailService.on('mail', (m) => {
    /* 只把「有信」这件事告诉面板，不带正文；正文在收件箱里按需读。 */
    try { send({ type: 'peer-mail', kind: (m && m.kind) || '', from: (m && m.from) || '', nick: (m && m.nick) || '' }); } catch (e) {}
    if (m && m.kind === 'request') {
      try { send({ type: 'say', text: String(m.nick || '有人') + ' 想加你为好友', ms: 6000 }); } catch (e) {}
    }
  });
  mailService.on('status', () => {
    try { send({ type: 'peer-mail-status', status: mailService ? mailService.status() : null }); } catch (e) {}
  });
  return mailService;
}

/* 开/关都要幂等：用户可能连续点开关，也可能启动和保存同时触发。 */
async function syncMail() {
  const cfg = loadConfig();
  const want = cfg.peerMailbox === true && !!peerIdentity;
  if (!want) {
    const old = mailService;
    mailService = null;
    if (old) { try { await old.stop(); } catch (e) {} }
    return { ok: true, state: 'off' };
  }
  const s = getMail();
  if (!s) return { ok: false, reason: 'init' };
  if (mailStarting) return mailStarting;
  const flags = {
    discoverable: cfg.peerDiscoverable === true,
    acceptRequests: cfg.peerAcceptRequests !== false
  };
  mailStarting = s.start()
    /* 已经 ready 时 start() 会直接返回，开关变化必须单独应用：
       否则用户关掉「可被发现」后，目录里那条绑定还在。 */
    .then(async (r) => {
      try { await s.applyFlags(flags); } catch (e) {}
      return r;
    })
    .catch(() => ({ ok: false, reason: 'start' }))
    .then((r) => {
      mailStarting = null;
      return r;
    });
  return mailStarting;
}

/* 面板/主窗口才能调用；覆盖层和设置页不给。动作白名单在 service.command 里。 */
ipcMain.handle('peer:mail', async (e, action, arg) => {
  const fromMain = !!(win && !win.isDestroyed() && e.sender === win.webContents);
  const fromPanel = isPeerPanelSender(e);
  if (!fromMain && !fromPanel) return { ok: false, reason: 'bad-sender' };
  const s = getMail();
  if (!s) return { ok: false, reason: 'off' };
  try {
    return await s.command(action, arg);
  } catch (err) {
    return { ok: false, reason: 'error' };
  }
});

function peerConnectArgs(cfg, room) {
  const ava = selfAvatarInfo(cfg);
  /* 我在本群的昵称：群资料里单独设过就用它，否则用全局昵称。
     只影响 hello/state 里的 nick，不改配置里的总昵称。 */
  const roomRow = room && room.roomId ? getGroups().get(room.roomId) : null;
  const nick = (roomRow && roomRow.roomNick) ||
    cfg.peerNick || ('小蓝-' + String(peerIdentity ? peerIdentity.fp : '').slice(0, 2));
  return {
    action: 'connect',
    roomId: room.roomId,
    secret: room.secret,
    roomEpoch: room.roomEpoch,
    /* 创建这个房间的人的指纹。当前版本没有管理权限，只用于在成员列表里
       标出「房主」——「谁建的房」是用户最需要的一条社会信息。
       邀请码里本来就带着它，以前解析完就丢了。 */
    ownerFp: room.ownerFp || '',
    /* 开了持久化的房间在连接时把旧记录带过去；没开就是空数组。
       渲染层直接 seed 到 chatLog，不再逐条触发写盘。 */
    history: getRoomChat().history(room.roomId),
    nick: nick,
    /* 本机版本号：随 hello 发出去，朋友右键我时能看到。
       打包后 app.getVersion() 读的是 package.json，和更新站点的版本同源。 */
    ver: app.getVersion(),
    /* 大厅单独放到 8 人：它是公共入口，不该被「我的小房间 4 人」卡住 */
    lobby: !!room.lobby,
    maxPeople: room.lobby ? LOBBY.maxPeople : cfg.peerMaxPeople,
    turn: cfg.peerTurn || '',
    relayUrls: cfg.peerRelayUrls || '',
    hideReceipts: !!cfg.peerHideReceipts,
    /* 进房时把「我的木牌」和两个隐私开关一起带上：
       第一次 state 还没发出去的时候，对面就已经能看到牌子和活动。 */
    note: cfg.peerNote || '',
    bio: cfg.peerBio || '',
    tags: profileTags(cfg),
    avatar: ava.av,
    /* 照片本体随连接参数带一次（约 4-6KB）；预设头像这里是空串。 */
    avatarData: ava.data,
    allowDing: cfg.peerAllowDing !== false,
    shareActivity: cfg.peerShareActivity !== false
  };
}

/* 记住「下次开机要不要自动进上次的房间」。
   主动退房、紧急停止 → false；建房 / 手动进房 / 用户重新打开总开关 → true。
   只改这一个字段，peerLastRoom 不动：用户还能手动进，只是不会被自动带回去。 */
function setJoinIntent(on) {
  const cfg = loadConfig();
  const next = !!on;
  if (cfg.peerJoinIntent === next) return next;
  cfg.peerJoinIntent = next;
  saveConfig(cfg);
  return next;
}

/* 换房 / 退房 / 紧急停止时，把「已经伸到系统里」的东西收干净。
   以前网络层 leave 只关传输，正在跑的晃窗脚本会继续跑到自己结束；
   替身接触把本体藏起来的那条租约也没人释放。
   cancel 不动 panicUntil：普通切房不是紧急停止，不该顺带封 30 分钟。 */
function stopSystemEffects(reason) {
  try { if (prank && typeof prank.cancel === 'function') prank.cancel(String(reason || 'leave')); } catch (e) {}
  try { send({ type: 'ghost', on: false }); } catch (e) {}
}

/* 紧急停止的唯一入口：全局热键、面板/托盘以后加按钮，都从这里走。
   以前热键那一条只 panic + leave，不清自动加入意图、也不取消入房申请，
   于是「按了紧急停止，重启又被拉回同一间房」。
   停止不等于退订好友通道：私聊还能正常收发。 */
function panicAll() {
  const r = prank ? prank.panic() : null;
  setJoinIntent(false);
  if (bootJoin) bootJoin.invite = '';
  if (friends) { try { friends.cancelPending(); } catch (e) {} }
  peerSend({ action: 'leave' });
  try { send({ type: 'ghost', on: false }); } catch (e) {}
  return r;
}

/* 建房 = 生成钥匙 + 口令 + 协调者指纹，写进 peerLastRoom，然后让渲染层去连 */
function createRoom() {
  if (friends) friends.cancelPending();
  if (!peerIdentity) return { ok: false, reason: 'no-identity' };
  stopSystemEffects('switch');
  const cfg = loadConfig();
  const roomKey = newRoomKey();
  const secret = newSecret();
  const room = {
    invite: makeInvite({ roomKey, secret, coordinatorFp: peerIdentity.fp }),
    roomId: deriveRoomId(roomKey),
    roomEpoch: deriveEpoch(roomKey),
    secret: secret,
    ownerFp: peerIdentity.fp
  };
  cfg.peerLastRoom = room.invite;
  /* 自己建的房一定是「想进」的状态：清掉上次主动退出留下的意图 */
  cfg.peerJoinIntent = true;
  saveConfig(cfg);
  /* 手动建房后，页面重载也应该回到这间，而不是开机时那间 */
  if (bootJoin) { bootJoin.fired = true; bootJoin.invite = room.invite; bootJoin.lobby = false; }
  try { clipboard.writeText(room.invite); } catch (e) {}
  try { getGroups().upsert({ roomId: room.roomId, invite: room.invite, name: '我的群' }); } catch (e) {}
  peerSend(peerConnectArgs(cfg, room));
  return { ok: true, invite: room.invite, roomId: room.roomId, roomEpoch: room.roomEpoch };
}

function joinRoom(text, opts) {
  if (friends) friends.cancelPending();
  const p = parseInvite(text);
  if (!p.ok) return { ok: false, reason: p.reason };
  const invite = String(text).trim();
  const isLobby = p.roomId === LOBBY.roomId;
  /* 大纲：大厅不写 peerLastRoom，下次启动还能回到自己的群。
     其它房间照旧记住；remember:false 留给「只进去看一眼」的调用方。 */
  const remember = !isLobby && !(opts && opts.remember === false);
  /* 手动/好友进房后，页面重载也应该回到这间；fired=true 防止旧的开机指令再来一次 */
  if (bootJoin) {
    bootJoin.fired = true;
    if (remember) bootJoin.invite = invite;
    bootJoin.lobby = isLobby;
  }
  stopSystemEffects('switch');
  const cfg = loadConfig();
  if (remember) cfg.peerLastRoom = invite;
  /* 手动进房 = 明确的「想进」意图，清掉上次主动退出留下的标记 */
  cfg.peerJoinIntent = true;
  saveConfig(cfg);
  const room = {
    invite: invite,
    roomId: p.roomId,
    secret: p.secret,
    roomEpoch: deriveEpoch(p.roomKey),
    ownerFp: p.coordinatorFp || '',
    lobby: isLobby
  };
  try {
    getGroups().upsert({
      roomId: room.roomId,
      invite: room.invite,
      /* 从邀请/群列表进来时带上群名：没有它会先显示「群聊 xxxx」，
         用户在抽屉里改的名字也会被这条默认名盖掉。 */
      name: (opts && opts.name) || ('群聊 ' + room.roomId.slice(0, 4))
    });
  } catch (e) {}
  peerSend(peerConnectArgs(cfg, room));
  return { ok: true, invite: room.invite, roomId: room.roomId, roomEpoch: room.roomEpoch };
}

function togglePeers() {
  if (!peerHub) return false;
  const muted = peerHub.status().muted;
  peerHub.setMuted(!muted);
  return !muted;
}

/* 当前该操作哪个房间：优先渲染层真的连上的那间；
   还没报上来（老渲染层 / 刚启动 / 已离房）就退回配置里的上次房间。
   持久化是本地开关，不该被「现在连没连上」卡住。 */
function activeRoomId() {
  try {
    const s = peerHub && peerHub.status();
    if (s && s.roomId) return String(s.roomId);
  } catch (e) {}
  try {
    const p = parseInvite(loadConfig().peerLastRoom || '');
    if (p && p.ok) return String(p.roomId || '');
  } catch (e) {}
  return '';
}

/* ---------------- 聊天照片：落盘 + 缩略图 ----------------
 * 原图只在点开大图时读一次；聊天记录里只放 id 和尺寸。
 * 读盘路径严格按 id 白名单拼，不接受调用方传路径。
 */
const IMG_MIME_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const IMG_EXT_MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const thumbCache = new Map();          // id -> dataURL（LRU 60）
const imgDir = () => path.join(app.getPath('userData'), 'peer-images');
const imgIdOk = (id) => /^[\w-]{6,48}$/.test(String(id || ''));
let imgSaveCount = 0;

/* 照片会一直留在 userData 里。留 500 张（大约几百 MB 上限内），
   再多就按修改时间删最旧的 —— 聊天记录本身也有 500 条上限。 */
function prunePeerImages() {
  try {
    const dir = imgDir();
    if (!fs.existsSync(dir)) return;
    const names = fs.readdirSync(dir).filter((n) => /\.(jpg|png|webp)$/i.test(n));
    if (names.length <= 500) return;
    const rows = names.map((n) => {
      const p = path.join(dir, n);
      let t = 0;
      try { t = fs.statSync(p).mtimeMs; } catch (e) {}
      return { p: p, t: t };
    }).sort((a, b) => a.t - b.t);
    for (const row of rows.slice(0, names.length - 500)) {
      try { fs.unlinkSync(row.p); } catch (e) {}
    }
  } catch (e) {}
}

function peerImageSave(q) {
  const iid = String((q && q.iid) || '');
  if (!imgIdOk(iid)) return { ok: false, reason: 'bad-id' };
  const data = String((q && q.data) || '');
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(data);
  if (!m) return { ok: false, reason: 'bad-data' };
  let buf;
  try { buf = Buffer.from(m[2], 'base64'); } catch (e) { return { ok: false, reason: 'bad-data' }; }
  if (!buf.length || buf.length > 6 * 1024 * 1024) return { ok: false, reason: 'size' };

  let img = nativeImage.createFromBuffer(buf);
  if (img.isEmpty()) return { ok: false, reason: 'decode' };
  const size = img.getSize();

  try {
    fs.mkdirSync(imgDir(), { recursive: true });
    fs.writeFileSync(path.join(imgDir(), iid + '.' + IMG_MIME_EXT[m[1]]), buf);
  } catch (e) {
    return { ok: false, reason: 'write' };
  }

  /* 缩略图最长边 360：聊天里显示 160 左右，高 DPI 下也够清楚。 */
  let thumb = '';
  try {
    const small = size.width > 360 ? img.resize({ width: 360, quality: 'good' }) : img;
    thumb = 'data:image/jpeg;base64,' + small.toJPEG(72).toString('base64');
  } catch (e) {}
  if (thumb) {
    thumbCache.set(iid, thumb);
    while (thumbCache.size > 60) thumbCache.delete(thumbCache.keys().next().value);
  }
  /* 每 10 张扫一次目录，别每次都读盘 */
  if (++imgSaveCount % 10 === 0) prunePeerImages();
  return { ok: true, id: iid, w: size.width, h: size.height, bytes: buf.length, thumb: thumb };
}

function peerImagePath(id) {
  if (!imgIdOk(id)) return '';
  for (const ext of ['jpg', 'png', 'webp']) {
    const p = path.join(imgDir(), id + '.' + ext);
    if (fs.existsSync(p)) return p;
  }
  return '';
}

/* 私聊发图：把已落盘的原图读成 base64 交给好友通道分片。 */
function peerImagePathB64(id) {
  const p = peerImagePath(id);
  if (!p) return { ok: false, reason: 'missing' };
  try {
    const mime = IMG_EXT_MIME[path.extname(p).slice(1).toLowerCase()];
    if (!mime) return { ok: false, reason: 'mime' };
    return { ok: true, mime: mime, b64: fs.readFileSync(p).toString('base64') };
  } catch (e) {
    return { ok: false, reason: 'read' };
  }
}

/* 重启后内存缓存是空的：第一次要缩略图就从磁盘现做一张。 */
function peerImageThumb(id) {
  if (!imgIdOk(id)) return { ok: false };
  if (thumbCache.has(id)) return { ok: true, data: thumbCache.get(id) };
  const p = peerImagePath(id);
  if (!p) return { ok: false, reason: 'missing' };
  try {
    const img = nativeImage.createFromPath(p);
    if (img.isEmpty()) return { ok: false, reason: 'decode' };
    const s = img.getSize();
    const small = s.width > 360 ? img.resize({ width: 360, quality: 'good' }) : img;
    const data = 'data:image/jpeg;base64,' + small.toJPEG(72).toString('base64');
    thumbCache.set(id, data);
    while (thumbCache.size > 60) thumbCache.delete(thumbCache.keys().next().value);
    return { ok: true, data: data };
  } catch (e) {
    return { ok: false, reason: 'read' };
  }
}

function peerImageFull(id) {
  const p = peerImagePath(id);
  if (!p) return { ok: false, reason: 'missing' };
  try {
    const buf = fs.readFileSync(p);
    if (buf.length > 8 * 1024 * 1024) return { ok: false, reason: 'size' };
    const ext = path.extname(p).slice(1);
    return {
      ok: true,
      data: 'data:' + (IMG_EXT_MIME[ext] || 'image/jpeg') + ';base64,' + buf.toString('base64')
    };
  } catch (e) {
    return { ok: false, reason: 'read' };
  }
}

/* 图片相关的调用只认这四个窗口，别让任意渲染进程读别人的照片。 */
function imgSenderOk(e) {
  return !!(win && !win.isDestroyed() && e.sender === win.webContents) ||
    !!(peerHub && peerHub.overlayWin() === e.sender) ||
    isPeerPanelSender(e) || isSettingsSender(e);
}

/* 缩略图 / 原图走独立通道。以前 preload 直接 invoke 这两个名字，
   主进程却只在 peer:command 的 image-thumb 分支里实现，通道根本没人接，
   面板每次拿缩略图都 reject，只能显示「照片读取失败」。 */
ipcMain.handle('peer:image-thumb', (e, id) => {
  if (!imgSenderOk(e)) return { ok: false, reason: 'bad-sender' };
  return peerImageThumb(String(id || ''));
});

ipcMain.handle('peer:image-full', (e, id) => {
  if (!imgSenderOk(e)) return { ok: false, reason: 'bad-sender' };
  return peerImageFull(String(id || ''));
});

/* 语音播放：按 id 取一份 dataURL，发送方校验和照片一致。
   不缓存：一段语音只有几十到一百多 KB，播完就丢，缓存反而占内存。 */
ipcMain.handle('peer:voice-src', (e, id) => {
  if (!imgSenderOk(e)) return { ok: false, reason: 'bad-sender' };
  return voiceStore.src(String(id || ''));
});

/* ---------------- 聊天背景：用户上传的装饰图 ----------------
 * 和聊天照片分开存：照片按消息 id 命名、跟着聊天记录清理，
 * 背景是用户挑的皮肤资源，生命周期完全不同。
 * 只存图，不存任何聊天内容；读盘路径按 id 白名单拼，不接受调用方传路径。 */
const BG_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const BG_MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const BG_MAX_KEEP = 8;          // 换背景是试来试去的动作，不设上限会越堆越多
const chatBgDir = () => path.join(app.getPath('userData'), 'chat-bg');
const bgIdOk = (id) => /^bg-[a-f0-9]{8,24}$/.test(String(id || ''));

function chatBgPath(id) {
  if (!bgIdOk(id)) return '';
  for (const ext of ['jpg', 'png', 'webp']) {
    const p = path.join(chatBgDir(), String(id) + '.' + ext);
    if (fs.existsSync(p)) return p;
  }
  return '';
}

function chatBgSave(q) {
  const data = String((q && q.data) || '');
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(data);
  if (!m) return { ok: false, reason: 'bad-data' };
  let buf;
  try { buf = Buffer.from(m[2], 'base64'); } catch (e) { return { ok: false, reason: 'bad-data' }; }
  if (!buf.length || buf.length > 8 * 1024 * 1024) return { ok: false, reason: 'size' };
  const img = nativeImage.createFromBuffer(buf);
  if (img.isEmpty()) return { ok: false, reason: 'decode' };
  const id = 'bg-' + crypto.randomBytes(8).toString('hex');
  try {
    fs.mkdirSync(chatBgDir(), { recursive: true });
    fs.writeFileSync(path.join(chatBgDir(), id + '.' + BG_EXT[m[1]]), buf);
  } catch (e) {
    return { ok: false, reason: 'write' };
  }
  /* 只留最近 8 张 */
  try {
    const names = fs.readdirSync(chatBgDir()).filter((n) => /^bg-[a-f0-9]+\.(jpg|png|webp)$/.test(n));
    if (names.length > BG_MAX_KEEP) {
      const rows = names.map((n) => {
        const p = path.join(chatBgDir(), n);
        let t = 0;
        try { t = fs.statSync(p).mtimeMs; } catch (e) {}
        return { p: p, t: t };
      }).sort((a, b) => a.t - b.t);
      for (const row of rows.slice(0, names.length - BG_MAX_KEEP)) {
        try { fs.unlinkSync(row.p); } catch (e) {}
      }
    }
  } catch (e) {}
  /* 平均亮度：面板据此判断要不要自动加深遮罩。
     白底 + 白字是最典型的翻车方式，这个数字让界面能主动提示。 */
  let lum = 0;
  try {
    const one = img.resize({ width: 1, height: 1 });
    const b = one.toBitmap();     // BGRA
    if (b && b.length >= 4) lum = (0.2126 * b[0] + 0.7152 * b[1] + 0.0722 * b[2]) / 255;
  } catch (e) {}
  return { ok: true, id: id, lum: Math.round(lum * 100) / 100 };
}

function chatBgGet(id) {
  const p = chatBgPath(id);
  if (!p) return { ok: false, reason: 'missing' };
  try {
    const buf = fs.readFileSync(p);
    if (buf.length > 9 * 1024 * 1024) return { ok: false, reason: 'size' };
    const mime = BG_MIME[path.extname(p).slice(1).toLowerCase()] || 'image/jpeg';
    return { ok: true, data: 'data:' + mime + ';base64,' + buf.toString('base64') };
  } catch (e) {
    return { ok: false, reason: 'read' };
  }
}

function chatBgDel(id) {
  const p = chatBgPath(id);
  if (!p) return { ok: true, gone: true };
  try { fs.unlinkSync(p); } catch (e) {}
  return { ok: true };
}

ipcMain.handle('peer:chat-bg-save', (e, q) => {
  if (!imgSenderOk(e)) return { ok: false, reason: 'bad-sender' };
  return chatBgSave(q || {});
});
ipcMain.handle('peer:chat-bg-get', (e, id) => {
  if (!imgSenderOk(e)) return { ok: false, reason: 'bad-sender' };
  return chatBgGet(String(id || ''));
});
ipcMain.handle('peer:chat-bg-del', (e, id) => {
  if (!imgSenderOk(e)) return { ok: false, reason: 'bad-sender' };
  return chatBgDel(String(id || ''));
});

/* ---------------- 每个聊天各自的背景 ----------------
 * 房间一份、每个好友各一份：换私聊背景不该把群聊也换掉。
 * 单独存一个文件而不是塞进 peer 配置：这是一张「会话 → 外观」的映射，
 * 塞进扁平配置会变成几十个动态键，校验和迁移都麻烦。
 * 没单独设过的会话回落到设置页里的「默认聊天背景」。 */
const chatLookFile = () => path.join(app.getPath('userData'), 'peer-chat-look-v1.json');
let chatLooks = null;
const CHAT_BG_IDS = {"dusk": 1, "mint": 1, "paper": 1, "stars": 1, "sakura": 1, "aurora": 1, "ocean": 1, "sand": 1, "lavender": 1, "rain": 1, "forest": 1, "moon": 1, "peach": 1, "ink": 1, "glacier": 1};
const CHAT_SKINS = {"plain": 1, "cat": 1, "dog": 1, "cloud": 1, "pixel": 1, "linen": 1, "jade": 1, "rose": 1, "noir": 1, "frost": 1};
const bgValueOk = (v) => typeof v === 'string' && (v === '' || CHAT_BG_IDS[v] === 1 || /^bg-[a-f0-9]{8,24}$/.test(v));

function cleanChatLook(o) {
  const out = {};
  if (!o || typeof o !== 'object') return out;
  if (bgValueOk(o.bg)) out.bg = o.bg;
  if (Number.isInteger(o.blur)) out.blur = Math.max(0, Math.min(24, o.blur));
  if (Number.isInteger(o.dim)) out.dim = Math.max(0, Math.min(80, o.dim));
  if (o.fit === 'cover' || o.fit === 'contain' || o.fit === 'tile') out.fit = o.fit;
  /* 皮肤和字号也按会话存：同一个聊天换肤不该把别的聊天一起改掉 */
  if (typeof o.skin === 'string' && CHAT_SKINS[o.skin] === 1) out.skin = o.skin;
  if (o.font === 's' || o.font === 'm' || o.font === 'l') out.font = o.font;
  return out;
}

function loadChatLooks() {
  if (chatLooks) return chatLooks;
  chatLooks = { room: {}, friends: {} };
  try {
    const raw = JSON.parse(fs.readFileSync(chatLookFile(), 'utf8'));
    if (raw && typeof raw === 'object') {
      chatLooks.room = cleanChatLook(raw.room);
      if (raw.friends && typeof raw.friends === 'object') {
        for (const fp of Object.keys(raw.friends).slice(0, 40)) {
          if (/^[-\w]{22}$/.test(fp)) chatLooks.friends[fp] = cleanChatLook(raw.friends[fp]);
        }
      }
    }
  } catch (e) {}
  return chatLooks;
}

function saveChatLooks() {
  try {
    const tmp = chatLookFile() + '.tmp';
    fs.mkdirSync(path.dirname(chatLookFile()), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify({ v: 1, room: chatLooks.room, friends: chatLooks.friends }));
    fs.renameSync(tmp, chatLookFile());
  } catch (e) {}
}

function publicChatLooks() {
  const l = loadChatLooks();
  return { room: l.room, friends: l.friends };
}

ipcMain.handle('peer:chat-look-get', (e) => {
  if (!isPeerPanelSender(e)) return { ok: false, reason: 'bad-sender' };
  return { ok: true, looks: publicChatLooks() };
});
ipcMain.handle('peer:chat-look-set', (e, key, patch) => {
  if (!isPeerPanelSender(e)) return { ok: false, reason: 'bad-sender' };
  const k = key === 'room' ? 'room' : String(key || '');
  if (k !== 'room' && !/^[-\w]{22}$/.test(k)) return { ok: false, reason: 'bad-key' };
  const cleaned = cleanChatLook(patch || {});
  if (!patch || Object.keys(patch).some((field) => !Object.prototype.hasOwnProperty.call(cleaned, field))) {
    return { ok: false, reason: 'unsupported-look' };
  }
  const l = loadChatLooks();
  const next = Object.assign({}, k === 'room' ? l.room : (l.friends[k] || {}), cleaned);
  if (k === 'room') l.room = next; else l.friends[k] = next;
  saveChatLooks();
  return { ok: true, looks: publicChatLooks() };
});
ipcMain.handle('peer:chat-look-reset', (e, key, only) => {
  if (!isPeerPanelSender(e)) return { ok: false, reason: 'bad-sender' };
  const k = key === 'room' ? 'room' : String(key || '');
  if (k !== 'room' && !/^[-\w]{22}$/.test(k)) return { ok: false, reason: 'bad-key' };
  const l = loadChatLooks();
  const cur = k === 'room' ? l.room : l.friends[k];
  /* 背景浮层里的「用默认」只该清背景，不能顺手把皮肤和字号也抹了 */
  if (only === 'bg' && cur) {
    for (const f of ['bg', 'blur', 'dim', 'fit']) delete cur[f];
    if (!Object.keys(cur).length) {
      if (k === 'room') l.room = {}; else delete l.friends[k];
    }
  } else if (k === 'room') l.room = {}; else delete l.friends[k];
  saveChatLooks();
  return { ok: true, looks: publicChatLooks() };
});

/* 麦克风被系统挡住时，把用户送到正确的那一页设置。
   Windows 不会给未打包的桌面程序弹系统授权框（那是 MSIX 才有的能力），
   能做的只有：应用内先问一次 + 一键跳到「隐私和安全性 → 麦克风」。 */
ipcMain.handle('mic:settings', async (e) => {
  if (!imgSenderOk(e)) return { ok: false, reason: 'bad-sender' };
  try {
    await shell.openExternal('ms-settings:privacy-microphone');
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: 'open' };
  }
});

/* 右键照片 →「下载照片」。存的是聊天里那张原图（面板压过一遍的 JPEG），
   不是缩略图。默认落到「图片」文件夹，文件名带时间，重名不覆盖。 */
ipcMain.handle('peer:image-save', async (e, id) => {
  if (!imgSenderOk(e)) return { ok: false, reason: 'bad-sender' };
  const p = peerImagePath(String(id || ''));
  if (!p) return { ok: false, reason: 'missing' };
  const ext = (path.extname(p).slice(1) || 'jpg').toLowerCase();
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, '0');
  const stamp = d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + '-' +
    p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds());
  let dir = '';
  try { dir = app.getPath('pictures'); } catch (err) {}
  if (!dir) dir = app.getPath('downloads');
  const parent = (peerPanelWin && !peerPanelWin.isDestroyed()) ? peerPanelWin : undefined;
  const opts = {
    title: '保存照片',
    defaultPath: path.join(dir, '桌宠照片-' + stamp + '.' + ext),
    filters: [{ name: ext.toUpperCase() + ' 图片', extensions: [ext] }, { name: '所有文件', extensions: ['*'] }]
  };
  let r = null;
  try { r = parent ? await dialog.showSaveDialog(parent, opts) : await dialog.showSaveDialog(opts); } catch (err) {
    return { ok: false, reason: 'dialog' };
  }
  if (!r || r.canceled || !r.filePath) return { ok: false, reason: 'cancel' };
  try {
    fs.copyFileSync(p, r.filePath);
    return { ok: true, path: r.filePath };
  } catch (err) {
    return { ok: false, reason: 'write' };
  }
});

/* 合影保存的 IO 细节放在 peer-photo-save.js，main 只留一句注册。 */
require('./peer-photo-save').register({
  ipcMain: ipcMain, app: app, dialog: dialog,
  isPanelSender: isPeerPanelSender,
  getPanelWin: () => peerPanelWin
});

/* ---------------- 木牌留言 ---------------- */

function setPeerNote(text) {
  const vr = validatePatch({ peerNote: String(text == null ? '' : text) });
  if (!vr.ok) return { ok: false, reason: 'invalid' };
  const cfg = Object.assign({}, loadConfig(), vr.value);
  saveConfig(cfg);
  /* 两处都要更新：本机桌宠旁边的牌子，和房间里的其他人 */
  send({ type: 'note', text: cfg.peerNote });
  peerSend({ action: 'note', text: cfg.peerNote });
  return { ok: true, note: cfg.peerNote };
}

/* ---------------- 开机自启 ----------------
 * 用 Electron 的登录项接口，不要自己写注册表 Run 键：
 * 绿色版被移动到别的目录后，登录项里的路径会跟着更新。
 * 开发态（electron.exe .）必须把 app 目录当参数带上；
 * 打包成 exe 之后 execPath 自己就是入口，不能再多带参数。
 */
/* 开机自启：Windows 上不再盲信 setLoginItemSettings。
   先写 HKCU 的 Run 键并读回验证，被拦就退到「启动」文件夹的快捷方式；
   读状态也以系统里真实存在的条目为准。 */
function appDirForStart() {
  return process.env.PET_APP_DIR || app.getAppPath();
}

function readAutoStart() {
  try { return autoStart.read(appDirForStart()); } catch (e) { return false; }
}

async function readAutoStartAsync() {
  try { return await autoStart.readAsync(appDirForStart()); } catch (e) { return false; }
}

function applyAutoStart(on) {
  let ok = false;
  try { ok = autoStart.apply(!!on, appDirForStart()); } catch (e) { ok = false; }
  /* 老版本用的是 Electron 的登录项。关掉时顺手清一次，
     免得卸载重装后出现两条启动项。 */
  if (!on) {
    try {
      app.setLoginItemSettings({ openAtLogin: false });
      if (process.defaultApp) app.setLoginItemSettings({ openAtLogin: false, path: process.execPath, args: [app.getAppPath()] });
    } catch (e) {}
  }
  return ok;
}


/* 好友面板的位置记忆。多屏用户常把桌宠丢在小屏、把聊天拖到主屏：
   只记宽高的话，下次开又贴回桌宠那块小屏。所以尺寸、屏幕 id、
   窗口坐标都记下来，下次原样还原；屏幕没了再退回桌宠旁边。 */
function peerPanelSizeFile() {
  return path.join(app.getPath('userData'), 'peer-panel.json');
}

function readPeerPanelPlacement() {
  let o = null;
  try { o = JSON.parse(fs.readFileSync(peerPanelSizeFile(), 'utf8')); } catch (e) {}
  /* 老版本只存了宽高：normalizePlacement 会给 x/y 留空，
     按「第一次打开」处理，贴回桌宠旁边。 */
  return normalizePlacement(o);
}

function savePeerPanelPlacement(target) {
  const w = target || peerPanelWin;
  if (!w || w.isDestroyed()) return;
  const b = w.getBounds();
  let d = null;
  try { d = screen.getDisplayMatching(b); } catch (e) {}
  try {
    fs.writeFileSync(peerPanelSizeFile(), JSON.stringify(placementFromBounds(b, d)));
  } catch (e) {}
}

/* 拖动 / 缩放会连续触发，只在停下来 320ms 后落一次盘 */
let panelPlaceTimer = 0;
function schedulePeerPanelPlacementSave() {
  if (panelPlaceTimer) clearTimeout(panelPlaceTimer);
  panelPlaceTimer = setTimeout(() => {
    panelPlaceTimer = 0;
    savePeerPanelPlacement();
  }, 320);
}

/* 聊天窗贴着桌宠上方出现。主窗是整窗穿透的，输入必须有自己的窗口。
   focus='note' 时打开面板并直接弹「我的留言」编辑框（托盘菜单的自定义入口）。
   注意：菜单回调会把 MenuItem 当第一个参数传进来，所以只认严格等于 'note'。 */
function openPeerPanel(focus) {
  const wantNote = focus === 'note';
  if (peerPanelWin && !peerPanelWin.isDestroyed()) {
    peerPanelWin.show();
    peerPanelWin.focus();
    if (wantNote) { try { peerPanelWin.webContents.send('peer:focus-note'); } catch (e) {} }
    return peerPanelWin;
  }

  /* 面板要放成员列表 + 聊天 + 设置，比原来的小聊天窗大得多。
     位置来源：上次关窗时记下的「哪块屏 + 什么坐标」。
     第一次打开才贴着桌宠出现；之后用户把它拖到哪块屏、哪个位置，就一直在那儿。 */
  const a = petAnchor();
  const saved = readPeerPanelPlacement();
  const anchorDisplay = a
    ? screen.getDisplayNearestPoint({ x: Math.round(a.x), y: Math.round(a.y) })
    : null;
  const target = pickDisplay(screen.getAllDisplays(), saved, a) || anchorDisplay || screen.getPrimaryDisplay();
  /* 只有目标屏就是桌宠所在那块时，才用「贴桌宠上方」当默认位置；
     否则会把窗口从主屏拉到小屏边上再夹回来。 */
  const anchor = (a && anchorDisplay && target && target.id === anchorDisplay.id) ? a : null;
  const fit = fitPanel(saved, target.workArea, anchor);
  const W_real = fit.width;
  const H_real = fit.height;
  const x = fit.x;
  const y = fit.y;

  peerPanelWin = new BrowserWindow({
    width: W_real,
    height: H_real,
    x: x,
    y: y,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    /* 无边框窗口在 Windows 上靠自定义手柄拖大小（HTML 右下角），
       resizable 仍然打开：这样系统级的最小/最大尺寸限制才生效。 */
    resizable: true,
    /* 460 宽时扣掉导航和侧栏只剩 134 给聊天区，标题会被压成单个字。
       下限提到 600×480，保证活动条、输入行和弹层都能正常读。 */
    minWidth: 600,
    minHeight: 480,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  const w = peerPanelWin;
  w.setMenuBarVisibility(false);
  w.loadFile(path.join(__dirname, 'renderer', 'peer-panel.html'));
  w.once('ready-to-show', () => {
    if (!w.isDestroyed()) { w.show(); w.focus(); }
    if (wantNote) setTimeout(() => { try { w.webContents.send('peer:focus-note'); } catch (e) {} }, 350);
  });
  /* 用户拖动标题栏 / 拉右下角手柄，都记下来。多屏场景下
     「上次在哪块屏、哪个位置」比单纯记宽高重要得多。 */
  w.on('move', schedulePeerPanelPlacementSave);
  w.on('resize', schedulePeerPanelPlacementSave);
  w.on('close', () => {
    if (panelPlaceTimer) { clearTimeout(panelPlaceTimer); panelPlaceTimer = 0; }
    savePeerPanelPlacement(w);
  });
  /* 只清自己：关掉后立刻重开，旧窗口的 closed 回调可能晚于新窗口创建，
     无条件 peerPanelWin = null 会把新窗口的引用抹掉（多开 + 所有 IPC 变成 bad-sender）。 */
  w.on('closed', () => {
    if (peerPanelWin === w) peerPanelWin = null;
    /* 面板关掉 = 不再「正在看聊天」。不把 reading 放掉的话，
       之后收到的消息会一直被当成已读，红点永远不出现。 */
    peerSend({ action: 'chat-reading', on: false });
    if (dm) dm.setReading('', false);
  });
  return w;
}

function closePeerPanel() {
  const w = peerPanelWin;
  /* 先落盘再清引用：savePeerPanelPlacement 默认读 peerPanelWin，
     先置空的话关窗那一下的位置就丢了。 */
  if (w && !w.isDestroyed()) {
    savePeerPanelPlacement(w);
    w.close();
  }
  peerPanelWin = null;
}

function isPeerPanelSender(e) {
  return !!(peerPanelWin && !peerPanelWin.isDestroyed() && e.sender === peerPanelWin.webContents);
}

/* 自定义缩放手柄：右下角拖动 → 这里改窗口大小。
   宽度/高度都夹到当前工作区，避免把标题栏拖出屏幕。 */
ipcMain.on('peer-panel:resize', (e, size) => {
  if (!isPeerPanelSender(e)) return;
  const w = peerPanelWin;
  const b = w.getBounds();
  const area = screen.getDisplayNearestPoint({ x: b.x + b.width / 2, y: b.y + b.height / 2 }).workArea;
  const W = Math.min(Math.max(600, Math.round(Number(size && size.width) || b.width)), area.width - 16, 1100);
  const H = Math.min(Math.max(480, Math.round(Number(size && size.height) || b.height)), area.height - 16, 1000);
  if (W === b.width && H === b.height) return;
  const x = Math.min(Math.max(b.x, area.x + 8), area.x + area.width - W - 8);
  const y = Math.min(Math.max(b.y, area.y + 8), area.y + area.height - H - 8);
  w.setBounds({ x: x, y: y, width: W, height: H });
});

ipcMain.on('peer-panel:resize-end', (e, size) => {
  if (!isPeerPanelSender(e)) return;
  savePeerPanelPlacement();
});

/* 覆盖层只画远端内容，不需要建房、改配置、拿密钥或执行系统动作。
   给它一份白名单，别让一个渲染远端数据的页面握着 root 级权限。 */
const OVERLAY_ALLOWED = new Set([
  'greet', 'ghost', 'duo-local', 'overlay-ready', 'status', 'prank-in'
]);

// Only the visitor overlay may temporarily request mouse input over a pet.
/* 覆盖层穿透统一由 overlayMouse 这一个出口控制。
   以前这里直接调 applyIgnore，调用点有 8 个，每个都各自「先清缓存再下发」，
   同一个状态一秒钟能被写十几次 —— 每次都是重建整块全屏分层窗口，
   指针事件在重建瞬间丢失，表现出来就是「鼠标闪、按下去没反应」。
   overlayMouse 内部会合并同一轮的请求、状态没变就不写、拖动期间拒绝改穿透。 */
const overlayMouse = createOverlayMouse({
  getWin: () => (peerHub && !peerHub.overlay?.isDestroyed?.() ? peerHub.overlay : null),
  log: (line) => peerTrace('[overlay] ' + line)
});

/* 渲染层上报的访客命中盒（覆盖层窗口内 CSS 坐标）。
   seq / at 是心跳：渲染层每 800ms 必发一次，主进程据此判断它是否还活着。 */
let overlayRects = [];
let overlayRectsSeq = 0;
let overlayRectsAt = 0;
ipcMain.on('peer:hit-rects', (e, rects, input) => {
  if (!peerHub || peerHub.overlayWin() !== e.sender) return;
  if (!Array.isArray(rects) || rects.length > 16) return;
  const out = [];
  for (const r of rects) {
    if (!r) continue;
    const x = Number(r.x), y = Number(r.y), w = Number(r.w), h = Number(r.h);
    if (![x, y, w, h].every(Number.isFinite)) continue;
    if (w <= 0 || h <= 0 || w > 4000 || h > 4000) continue;
    out.push({ x, y, w, h });
  }
  overlayRects = out;
  overlayRectsSeq++;
  overlayRectsAt = Date.now();
  // The heartbeat also repairs a lost drag-end IPC or a renderer reload.
  if (input && typeof input.dragging === 'boolean') {
    const was = overlayDragging;
    overlayDragging = input.dragging;
    peerHub.inputDragging = overlayDragging;
    /* 心跳也要参与拖动锁的开关。只改这个布尔量是不够的：
       真正的「不许写穿透」在 overlayMouse 里，两边不同步，
       轮询就会在拖动中途把窗口设成穿透，把这次拖动掐断。 */
    if (was !== overlayDragging) {
      if (overlayDragging) { overlayTakeoverAt = Date.now(); overlayMouse.beginDrag('heartbeat'); }
      else overlayMouse.endDrag('heartbeat');
    }
  }
});

/* 拖动状态：拖动期间绝不释放鼠标。
   Windows 上一旦 setIgnoreMouseEvents(true)，后续 pointermove/pointerup
   就再也到不了页面，拖动会断在半路，而且可能留下「按住中」的残影。 */
let overlayDragging = false;
let overlayTakeoverAt = 0;

ipcMain.on('peer:drag', (e, on) => {
  if (!peerHub || peerHub.overlayWin() !== e.sender) return;
  const next = on === true;
  if (next === overlayDragging) return;              // 重复上报不再扰动系统
  overlayDragging = next;
  peerHub.inputDragging = next;
  peerTrace('[overlay] renderer-drag=' + (next ? 1 : 0));
  if (next) {
    overlayTakeoverAt = Date.now();
    overlayMouse.beginDrag('renderer');
  } else {
    overlayTakeoverAt = Date.now();
    overlayMouse.endDrag('renderer');
    /* 松手后按当前光标重新算一次：如果还在宠物上就保持接管，
       离开就恢复穿透。这里不做强制写入 —— 状态没变就不该动系统。 */
    if (overlayShouldTakeNow() === true) overlayMouse.set(false, 'drag-end');
  }
});

let overlayHoverPrev = false;   // 渲染层说「鼠标在宠物上」
let overlayInsideSince = 0;     // 光标连续落在命中盒里的起始时间
let overlayTakeSince = 0;       // 光标连续「应该接管」的起始时间
let overlayRepairAt = 0;        // 上一次「没收到 hover」的强制修复
let overlayTakePrev = false;    // 上一次轮询判定是否「应该接管」
ipcMain.on('peer:mouse', (e, active) => {
  if (!peerHub || peerHub.overlayWin() !== e.sender) return;
  if (active !== true) { overlayHoverPrev = false; return; }
  /* 只接受「立即接管」。释放交给下面的光标轮询判断：
     两边都能释放的话，命中边界上会来回抖，光标就在箭头和 grab 之间闪。 */
  overlayTakeoverAt = Date.now();
  overlayHoverPrev = true;
  /* 幂等：状态已经是「不穿透」时这一句什么都不写。
     以前这里无条件 force，和轮询、抬升各自再 force 一次，
     一次鼠标进入要重建三次分层窗口 —— 正好把按下那一下吃掉。 */
  overlayMouse.set(false, 'hover');
});

let traceWrites = 0;
function peerTrace(line) {
  try {
    const file = path.join(app.getPath('temp'), 'pet-peer.log');
    fs.appendFileSync(file, new Date().toISOString() + ' ' + line + '\n');
    /* 状态快照会让日志长得更快，超过 3MB 就轮转一份，别无限膨胀 */
    if (++traceWrites % 200 === 0 && fs.statSync(file).size > 3 * 1024 * 1024) {
      try { fs.renameSync(file, file + '.1'); } catch (e) {}
    }
  } catch (e) {}
}

/* ---------------- 全量状态快照（诊断） ----------------
   把「主进程看到的」和「渲染层看到的」合成一份，并和上一份做差。
   用途：打开浏览器前后各抓一次，差异直接指出是哪一层变了。 */
let lastDump = null;
let dumpBusy = false;

function overlayMainSnapshot() {
  const overlay = peerHub && peerHub.overlay;
  const o = { has: overlay && !overlay.isDestroyed() ? 1 : 0 };
  if (!overlay || overlay.isDestroyed()) return o;
  try {
    const b = overlay.getBounds();
    o.bounds = [b.x, b.y, b.width, b.height];
    o.visible = overlay.isVisible() ? 1 : 0;
    o.onTop = overlay.isAlwaysOnTop() ? 1 : 0;
    o.focused = overlay.isFocused() ? 1 : 0;
    o.ign = overlay._qcIgnore ? 1 : 0;
    o.loading = overlay.webContents.isLoading() ? 1 : 0;
    o.hwnd = overlayHwnd(overlay);
  } catch (e) { o.err = String((e && e.message) || e).slice(0, 80); }
  try {
    const p = screen.getCursorScreenPoint();
    o.cursor = [p.x, p.y];
  } catch (e) {}
  o.rects = overlayRects.map((r) => [Math.round(r.x), Math.round(r.y), Math.round(r.w), Math.round(r.h)]);
  o.seq = overlayRectsSeq;
  o.age = overlayRectsAt ? Date.now() - overlayRectsAt : -1;
  o.drag = overlayDragging ? 1 : 0;
  o.takeAgo = overlayTakeoverAt ? Date.now() - overlayTakeoverAt : -1;
  try { o.winCount = BrowserWindow.getAllWindows().length; } catch (e) {}
  return o;
}

/* 这个屏幕点上，系统认为最顶层是哪个窗口。只抓 1-3 只宠物，
   一次 PowerShell 大约几百毫秒，只在手动抓取时用。 */
function overlayHwnd(win) {
  try {
    const b = win.getNativeWindowHandle();
    return b.length === 8 ? b.readBigUInt64LE(0).toString() : b.readUInt32LE(0).toString();
  } catch (e) { return ''; }
}

/* 覆盖层真实的原生样式。只看两个位：WS_EX_TRANSPARENT / WS_EX_TOPMOST。
   为什么需要它：日志里出现过「take=1、我们以为已取消穿透、渲染层也能收到
   转发来的 mousemove，但按下鼠标一条 pointerdown 都没有」。这是系统那边
   还挂着穿透位的典型症状 —— 而 Electron 侧没有任何接口能查这个位。
   一次 PowerShell 几百毫秒，所以只在「光标稳稳压在宠物上」时偶尔跑一次。 */
let overlayStyleAt = 0;
let overlayStyleBusy = false;
let overlayStyleMismatch = 0;

function probeNativeStyle(tag) {
  const ov = peerHub && peerHub.overlay;
  if (!ov || ov.isDestroyed() || overlayStyleBusy || overlayDragging) return;
  overlayStyleBusy = true;
  overlayStyleAt = Date.now();
  const hwnd = overlayHwnd(ov);
  if (!hwnd) { overlayStyleBusy = false; return; }
  try {
    execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
      path.join(__dirname, 'tools', 'win-style.ps1'), '-Hwnd', String(hwnd)],
      { windowsHide: true, timeout: 4000, maxBuffer: 16 * 1024 }, (err, stdout) => {
        overlayStyleBusy = false;
        if (err) return;
        const line = String(stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || '';
        let r = null;
        try { r = JSON.parse(line); } catch (e) { return; }
        if (!r || r.err) return;
        const belief = overlayMouse.state().applied;
        if (belief === false && r.transparent === true) {
          overlayStyleMismatch++;
          peerTrace('[overlay] native-mismatch tag=' + tag + ' transparent=1 (we thought 0) #' + overlayStyleMismatch + ' -> toggle repair');
          /* 反值→目标值，逼系统真的经历一次状态迁移 */
          overlayMouse.force(false, 'native-repair', { toggle: true });
          overlayMouse.syncNow('native-repair', true, true);
        }
        if (r.topmost === false) {
          peerTrace('[overlay] native-topmost lost tag=' + tag + ' -> restore');
          try { ov.setAlwaysOnTop(true, 'screen-saver'); } catch (e) {}
        }
      });
  } catch (e) { overlayStyleBusy = false; }
}

function osTopAt(dipX, dipY, hwnd) {
  return new Promise((resolve) => {
    try {
      const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
        path.join(__dirname, 'tools', 'win-top.ps1'),
        '-X', String(Math.round(dipX)), '-Y', String(Math.round(dipY))];
      if (hwnd) args.push('-Hwnd', String(hwnd));
      execFile('powershell', args,
        { windowsHide: true, timeout: 5000, maxBuffer: 64 * 1024 }, (err, stdout) => {
          if (err) return resolve('err:' + String(err.message || err).slice(0, 80));
          const line = String(stdout || '').trim().split(/\r?\n/).filter(Boolean).pop() || '';
          try { resolve(JSON.parse(line)); } catch (e) { resolve(line.slice(0, 160)); }
        });
    } catch (e) { resolve('throw:' + String((e && e.message) || e).slice(0, 80)); }
  });
}

/* WindowFromPoint 会跳过 WS_EX_TRANSPARENT 的窗口。抓取时如果覆盖层正处在
   「穿透」状态，探针只会返回它下面的窗口，等于什么都没测到。
   所以在探测前临时取消穿透，测完原样恢复——这样才能区分
   「覆盖层不在最上层」和「覆盖层在最上层只是当时不接管鼠标」。 */
async function probeTopAt(overlay, dipX, dipY) {
  /* 探测要临时取消穿透，这会打断正在进行的拖动 —— 拖动时直接不测。 */
  if (overlayDragging) return 'skip-drag';
  const hwnd = overlay && !overlay.isDestroyed() ? overlayHwnd(overlay) : '';
  if (overlay && !overlay.isDestroyed()) {
    overlayMouse.force(false, 'probe-top');
    overlayMouse.syncNow('probe-top', true);
  }
  await new Promise((r) => setTimeout(r, 80));
  const out = await osTopAt(dipX, dipY, hwnd);
  if (overlay && !overlay.isDestroyed()) {
    /* 恢复「当前期望值」，同时作废缓存强制写一次真实值 */
    overlayMouse.invalidate('probe-top-restore');
    overlayMouse.syncNow('probe-top-restore', true);
  }
  return out;
}

async function dumpOverlayState(tag, withTop) {
  if (dumpBusy) return null;
  dumpBusy = true;
  try {
    const overlay = peerHub && peerHub.overlay;
    const snap = { tag: tag, at: Date.now(), main: overlayMainSnapshot(), renderer: null };
    if (overlay && !overlay.isDestroyed()) {
      let r = null;
      try {
        r = await Promise.race([
          overlay.webContents.executeJavaScript(
            'window.__QC && window.__QC.dumpState ? window.__QC.dumpState() : null', true),
          new Promise((res) => setTimeout(() => res({ err: 'dump-timeout' }), 1500))
        ]);
      } catch (e) { r = { err: String((e && e.message) || e).slice(0, 120) }; }
      snap.renderer = r;
    }
    if (withTop && snap.main) {
      const b = snap.main.bounds || [0, 0, 0, 0];
      const tops = [];
      if (snap.main.rects && snap.main.rects.length) {
        for (const r of snap.main.rects.slice(0, 3)) {
          tops.push(await probeTopAt(overlay, b[0] + r[0] + r[2] / 2, b[1] + r[1] + r[3] / 2));
        }
      } else {
        /* 没有访客也要能看层级：用窗口中心点探一次 */
        tops.push(await probeTopAt(overlay, b[0] + b[2] / 2, b[1] + b[3] / 2));
      }
      snap.top = tops;
      /* 原生 TOPMOST 掉了就当场补回来，并记录补之前/之后的真实值：
         这条能直接证明「Electron 以为还置顶、系统其实已经没置顶」。 */
      const w0 = tops[0] && tops[0].win;
      if (w0 && w0.topmost === false && overlay && !overlay.isDestroyed()) {
        try {
          /* 千万别在这里 moveTop()：它会清掉 WS_EX_TOPMOST，
             那正是「覆盖层悄悄掉出置顶层」的成因，修一次反而更糟。
             setAlwaysOnTop 本身就会把它抬到置顶组最上面。 */
          overlay.setAlwaysOnTop(true, 'screen-saver');
        } catch (e) {}
        const r0 = snap.main.rects && snap.main.rects[0];
        const px = r0 ? b[0] + r0[0] + r0[2] / 2 : b[0] + b[2] / 2;
        const py = r0 ? b[1] + r0[1] + r0[3] / 2 : b[1] + b[3] / 2;
        const again = await probeTopAt(overlay, px, py);
        const after = again && again.win ? again.win.topmost : null;
        peerTrace('[overlay] topmost-repair before=false after=' + after +
          ' hit=' + String((again && again.proc) || '?'));
        snap.repair = { topmost: after };
      }
    }
    peerTrace('[state] ' + tag + ' ' + JSON.stringify(snap));
    if (lastDump) {
      const d = diffState(lastDump, snap, 24);
      peerTrace('[state] diff ' + lastDump.tag + '→' + tag + ' | ' +
        (d.length ? d.join(' | ') : '(无变化)'));
    }
    lastDump = snap;
    return snap;
  } finally {
    dumpBusy = false;
  }
}

/* 渲染层还活着吗。
   真要卡死时 executeJavaScript 永远不会 resolve，所以带 1.5s 超时；
   它跟渲染层的 800ms 心跳互补：心跳停 = 没在跑，探针 = 到底能不能执行 JS。 */
let overlayProbeAt = 0;
let overlayProbeBusy = false;
function probeOverlayAlive(overlay) {
  if (overlayProbeBusy) return;
  overlayProbeBusy = true;
  const t0 = Date.now();
  let done = false;
  const finish = (tag, extra) => {
    if (done) return;
    done = true;
    overlayProbeBusy = false;
    overlayProbeAt = Date.now();
    peerTrace('[probe] ' + tag + ' ' + (Date.now() - t0) + 'ms' + (extra || ''));
  };
  const timer = setTimeout(() => finish('frozen-timeout'), 1500);
  try {
    overlay.webContents.executeJavaScript('1+1', true).then((v) => {
      clearTimeout(timer);
      finish('alive', ' v=' + v);
    }).catch((err) => {
      clearTimeout(timer);
      finish('error', ' ' + String((err && err.message) || err).slice(0, 120));
    });
  } catch (e) {
    clearTimeout(timer);
    finish('throw', ' ' + String((e && e.message) || e).slice(0, 120));
  }
}

/* 主进程按系统光标轮询：窗口失焦后 mousemove 转发可能失效，
   这时不能再依赖渲染层的 mousemove 来决定要不要接管鼠标。 */
let overlayHitTimer = 0;
let overlayLogAt = 0;
let overlayHiddenLogAt = 0;
let overlayCursorWasInside = false;
/* 自己的面板 / 设置页在前台时，光标落在这块矩形里不接管鼠标。
   注意只挡「矩形内」，不是整块屏幕 —— 以前一打开面板就整窗穿透+掉出置顶层，
   宠物明明还在桌面上，却怎么也拖不动。 */
let overlayHoldBounds = null;

function overlayHoldBlocks(cursor) {
  const b = overlayHoldBounds;
  if (!b || !cursor) return false;
  return cursor.x >= b.x && cursor.x <= b.x + b.width &&
    cursor.y >= b.y && cursor.y <= b.y + b.height;
}

function resetOverlayInput(clearRects) {
  overlayHoverPrev = false;
  overlayTakePrev = false;
  overlayInsideSince = 0;
  if (clearRects) {
    overlayRects = [];
    overlayRectsAt = 0;
    overlayDragging = false;
    overlayTakeoverAt = 0;
    overlayCursorWasInside = false;
    overlayInsideSince = 0;
    if (peerHub) peerHub.inputDragging = false;
    /* 告诉渲染层：你手里的拖动已经不算数了。否则它下一次心跳又把
       dragging=true 顶回来，主进程就永远卡在「按住中」，谁也别想再拖。 */
    try {
      const ov = peerHub && peerHub.overlay;
      if (ov && !ov.isDestroyed()) ov.webContents.send('peer:cmd', { t: 'abort-drag' });
    } catch (e) {}
    overlayMouse.endDrag('reset');
    overlayMouse.set(true, 'reset');
  } else {
    /* 只是抬升 / 重排：按当前光标重算一次即可。
       这里**不能**清缓存 —— 以前每次抬升都清，抬升又是每 3 秒一次，
       于是空闲时也在不停地重写穿透状态，把拖动打断。 */
    if (overlayShouldTakeNow() === true) overlayMouse.set(false, 'reconcile');
    else overlayMouse.ensure('reconcile');
  }
}

/* 主进程自己算一次「此刻该不该接管」，不依赖渲染层是否还收得到 mousemove。
   锁屏/唤醒后转发通道可能已经断了，靠渲染层上报的 peer:mouse 自愈不了。 */
function overlayShouldTakeNow() {
  const ov = peerHub && peerHub.overlay;
  if (!ov || ov.isDestroyed()) return null;
  let b;
  try { b = ov.getBounds(); } catch (e) { return null; }
  const p = screen.getCursorScreenPoint();
  /* 自己的面板在前台：只把面板那块让出去，面板之外的宠物照样能拖。
     拖动中永远不让 —— 拖到面板上方松手也不能断。 */
  if (peerHub && peerHub.holdBelow && !overlayDragging && overlayHoldBlocks(p)) return false;
  return shouldTakeOver({
    cursor: { x: p.x - b.x, y: p.y - b.y },
    rects: overlayRects,
    dragging: overlayDragging,
    lastTakeoverAt: 0,
    taking: overlayTakePrev,
    now: Date.now()
  });
}

/* 强制按当前光标重算并写进系统。tag 只用于日志。 */
function reconcileOverlayIgnore(tag) {
  const ov = peerHub && peerHub.overlay;
  if (!ov || ov.isDestroyed() || !ov.isVisible()) return;
  const take = overlayShouldTakeNow();
  if (take == null) return;
  overlayMouse.force(!take, 'reconcile-' + tag);
  peerTrace('[overlay] reconcile ' + tag + ' take=' + (take ? 1 : 0));
}

/* 锁屏 / 睡眠唤醒：桌面合成层会被重建，覆盖层的穿透位可能已经被系统重置，
   而 _qcIgnore 仍记着旧值，导致之后所有下发都被跳过。把缓存与判定状态
   全部作废，并在随后几秒内多次强制重算 —— 窗口重建往往滞后于事件本身。 */
function noteSessionResume(tag) {
  /* 睡眠/锁屏醒来，信令可能已经悄悄断了；让渲染层在房间空着时重排一次发现 */
  try { peerSend({ action: 'resume' }); } catch (e) {}
  const ov = peerHub && peerHub.overlay;
  if (!ov || ov.isDestroyed()) return;
  overlayMouse.invalidateCacheOnly();
  overlayTakePrev = false;
  overlayHoverPrev = false;
  overlayInsideSince = 0;
  overlayTakeoverAt = 0;
  peerTrace('[overlay] session-' + tag);
  for (const ms of [200, 800, 2000, 4500]) {
    setTimeout(() => { try { reconcileOverlayIgnore(tag + '+' + ms); } catch (e) {} }, ms);
  }
  /* 重发状态压不住的场景（实测过：解锁后 force 一直在发、take=1，
     但 pointerdown 一条都没有），直接换一个新的原生窗口。
     选 1.2 秒是因为这时用户刚登录、还没开始操作，重建代价最小。 */
  setTimeout(() => {
    try { if (peerHub && typeof peerHub.recreate === 'function') peerHub.recreate(tag); } catch (e) {}
  }, 1200);
}

function startOverlayHitPoll() {
  if (overlayHitTimer) return;
  overlayHitTimer = setInterval(() => {
    const overlay = peerHub && peerHub.overlay;
    if (!overlay || overlay.isDestroyed()) return;
    const now = Date.now();
    if (!overlay.isVisible()) {
      /* 窗口不可见时也要留痕：否则日志突然停会被误读成「渲染层死了」，
         实际上只是房间空了、覆盖层被隐藏。 */
      if (now - overlayHiddenLogAt > 5000) {
        overlayHiddenLogAt = now;
        peerTrace('[overlay] hidden seq=' + overlayRectsSeq);
      }
      return;
    }
    let b;
    try { b = overlay.getBounds(); } catch (e) { return; }
    const p = screen.getCursorScreenPoint();
    const x = p.x - b.x;
    const y = p.y - b.y;
    const age = overlayRectsAt ? now - overlayRectsAt : -1;
    /* 面板在前台时，光标在面板范围内不算「进入宠物」 */
    const inside = !(peerHub.holdBelow && !overlayDragging && overlayHoldBlocks(p)) &&
      shouldTakeOver({ cursor: { x, y }, rects: overlayRects, taking: overlayCursorWasInside });
    if (inside && !overlayCursorWasInside) {
      if (!overlayDragging) {
        // Recover from another application covering/reordering the overlay, even
        // when forwarded mousemove never reaches Chromium. Do this once on entry.
        peerHub.raise();
      }
      overlayInsideSince = now;
    } else if (!inside) {
      overlayInsideSince = 0;
    }
    overlayCursorWasInside = inside;
    /* 拖动中渲染层心跳断了 3 秒 = 它已经不可能再把拖动做完。
       这是唯一允许「拖动中主动松手」的场合。 */
    if (overlayDragging && age > 3000) {
      peerTrace('[overlay] drag-stale age=' + age);
      overlayDragging = false;
      peerHub.inputDragging = false;
      overlayTakeoverAt = 0;
      overlayMouse.endDrag('stale');
      overlayMouse.set(true, 'drag-stale');
      try { overlay.webContents.send('peer:cmd', { t: 'abort-drag' }); } catch (e) {}
    }
    const take = age >= 0 && age <= 3000 && shouldTakeOver({
      cursor: { x: x, y: y },
      rects: overlayRects,
      dragging: overlayDragging,
      lastTakeoverAt: overlayTakeoverAt,
      taking: overlayTakePrev,
      now: now
    });
    /* 决定这一轮的目标状态。正常情况下状态没变就一次原生写入都不会发生；
       只有「光标在宠物上、渲染层却始终没报 hover」才强制重写 ——
       那是系统穿透位和缓存脱钩的唯一可靠证据。 */
    const want = desiredIgnore(take);
    overlayMouse.set(want.ignore, 'poll');
    if (shouldRepair({
      take: take, dragging: overlayDragging, hoverAcked: overlayHoverPrev,
      insideSince: overlayInsideSince, now: now, lastRepairAt: overlayRepairAt
    })) {
      overlayRepairAt = now;
      peerTrace('[overlay] repair no-hover ' + Math.round(now - overlayInsideSince) + 'ms');
      overlayMouse.force(false, 'repair');
    }
    /* 光标稳稳压在宠物上超过 3 秒、我们又认为窗口「已取消穿透」时，
       问一次系统真相。这是唯一能发现「缓存说 0、系统还是 1」的手段 ——
       那种状态下鼠标移上去有反应（forward 的 mousemove 还在），
       按下去却一条事件都没有，用户只会说「拖不动」。
       30 秒最多跑一次，且只在非拖动时跑。 */
    if (!take) overlayTakeSince = 0;
    else if (!overlayTakeSince) overlayTakeSince = now;
    if (take && !overlayDragging && now - overlayTakeSince > 3000 &&
        overlayMouse.state().applied === false && now - overlayStyleAt > 60000) {
      probeNativeStyle('rest');
    }
    overlayTakePrev = take;
    if (probeDue(age, overlayProbeAt, now)) probeOverlayAlive(overlay);
    /* 只记录，不重发 setIgnoreMouseEvents：
       那个调用会让 Windows 重建分层窗口并打断指针捕获，
       按住拖动时每秒重发一次 = 每秒把拖动打断一次。 */
    if (now - overlayLogAt > 1000) {
      overlayLogAt = now;
      const r0 = overlayRects[0];
      peerTrace('[overlay] take=' + (take ? 1 : 0) +
        ' cursor=' + Math.round(x) + ',' + Math.round(y) +
        ' rects=' + overlayRects.length +
        ' seq=' + overlayRectsSeq + ' age=' + age +
        (r0 ? ' r0=' + Math.round(r0.x) + ',' + Math.round(r0.y) + ',' + Math.round(r0.w) + 'x' + Math.round(r0.h) : '') +
        ' drag=' + (overlayDragging ? 1 : 0) +
        ' hover=' + (overlayHoverPrev ? 1 : 0) +
        ' hold=' + (peerHub && peerHub.holdBelow ? 1 : 0) +
        ' ign=' + (overlay._qcIgnore ? 1 : 0));
    }
  }, 60);
}

/* 自习室服务：和 friends 一样懒建，避免身份还没就绪时构造一个没有 fp 的实例。
   room 从 peerHub.status() 取；peers 不含自己，正好用来判断「房间里还有人吗」。 */
function getStudy() {
  if (!study && peerIdentity) {
    const { StudyService } = require('./peer-study');
    study = new StudyService({
      clock: () => Date.now(),
      getSelf: () => ({ fp: peerIdentity.fp, nick: loadConfig().peerNick || '' }),
      getRoom: () => {
        const s = peerHub ? peerHub.status() : null;
        return {
          joined: !!(s && s.joined),
          roomId: (s && s.roomId) || '',
          peers: (s && s.peers) || []
        };
      },
      send: (payload) => peerSend({ action: 'study-out', payload: payload }),
      /* M4 火花系统的接点：现在只落诊断，等 peer-spark 就绪后改成
         ledger.record({ kind: 'study', roundMin, roundId, pairKey })。
         这里刻意不写 sparks.json —— 自习室不该自己发明记账格式。 */
      onRound: (info) => {
        peerTrace('[study] round ' + info.round + ' ' + info.roundMin + 'min');
        /* 同一轮里的每个参与者各记一次；sourceId 用 session+round，
           重发/重连不会重复记。 */
        try {
          const sp = getSpark();
          if (sp) sp.recordAll('study', info.members, 'study:' + info.sid + ':' + info.round, {
            roundMin: info.roundMin
          });
        } catch (e) {}
        /* 关系订阅同一个事实：一场自习的同一轮只加一次亲密度。 */
        try { bondHost.note('study', info.members, 'study:' + info.sid + ':' + info.round); } catch (e) {}
        /* 规格要求轮结束在聊天里留一条系统消息；只在本机插，不广播。 */
        const n = Number(info.validCount) || 0;
        const b = Number(info.breakMin) || 0;
        if (n > 0) {
          send({
            type: 'chat-sys',
            text: '本轮专注结束 · ' + n + ' 人完成' + (!info.last && b > 0 ? ' · 休息 ' + b + ' 分钟' : '')
          });
        }
      },
      log: (line) => peerTrace('[study] ' + line)
    });
  }
  return study;
}

/* 火花的启动胶水放在 spark-host.js：main 只留两个别名，
   不把文件路径 / safeStorage / 好友回调这一坨堆回来。 */
const sparkHost = createSparkHost({
  app: app,
  safeStorage: safeStorage,
  getIdentity: () => peerIdentity,
  getFriends: getFriends,
  getConfig: loadConfig,
  notify: (text) => send({ type: 'say', text: String(text).slice(0, 80), ms: 6500 }),
  log: (line) => peerTrace('[spark] ' + line)
});
function getSpark() { return sparkHost.get(); }

/* 亲密关系：和火花共用「已验签的互动事实」，但各自落盘、互不调用。 */
const bondHost = createBondHost({
  app: app,
  safeStorage: safeStorage,
  getIdentity: () => peerIdentity,
  getFriends: getFriends,
  getConfig: loadConfig,
  saveConfig: saveConfig,
  notify: (text) => send({ type: 'say', text: String(text).slice(0, 80), ms: 6500 }),
  getWear: () => currentWear,
  log: (line) => peerTrace('[bond] ' + line)
});
function getBond() { return bondHost.get(); }

function noteSparkDm(fp, id) {
  sparkHost.noteDm(fp, id);
  bondHost.note('msg', [fp], 'dm:' + id);
}

/* 小游戏服务：懒建，和自习室共用同一套房间状态。
   笔迹走单独的 sendDraw，因为 peer-net 里它是独立限流桶。 */
function getGame() {
  if (!game && peerIdentity) {
    const { GameService } = require('./peer-game');
    game = new GameService({
      clock: () => Date.now(),
      getSelf: () => ({ fp: peerIdentity.fp, nick: loadConfig().peerNick || '' }),
      getRoom: () => {
        const s = peerHub ? peerHub.status() : null;
        return {
          joined: !!(s && s.joined),
          roomId: (s && s.roomId) || '',
          peers: (s && s.peers) || []
        };
      },
      send: (payload, to) => peerSend({ action: 'game-out', payload: payload, to: to || '' }),
      sendDraw: (payload, to) => peerSend({ action: 'game-draw-out', payload: payload, to: to || '' }),
      /* 一局结束（不论输赢）产生一次 game 事件，火花和关系各记一次。 */
      onEnd: (info) => {
        peerTrace('[game] end ' + info.kind + ' ' + info.reason);
        try {
          const sp = getSpark();
          if (sp) sp.recordAll('game', info.players, 'game:' + info.gid + ':end', {
            game: info.kind
          });
        } catch (e) {}
        try { bondHost.note('game', info.players, 'game:' + info.gid + ':end'); } catch (e) {}
      },
      log: (line) => peerTrace('[game] ' + line)
    });
  }
  return game;
}

ipcMain.handle('peer:command', async (e, action, arg) => {
  const a = String(action || '');
  const fromMain = !!(win && !win.isDestroyed() && e.sender === win.webContents);
  const fromOverlay = !!(peerHub && peerHub.overlayWin() === e.sender);
  const fromPanel = isPeerPanelSender(e);
  const fromSettings = isSettingsSender(e);
  if (!fromMain && !fromOverlay && !fromSettings && !fromPanel) {
    return { ok: false, reason: 'bad-sender' };
  }
  if (fromOverlay && !fromMain && !OVERLAY_ALLOWED.has(a)) {
    return { ok: false, reason: 'not-allowed' };
  }

  /* 亲密关系：bond-in 只收桌宠窗口（peer-net 验过签的好友消息）。
     面板只能发起/同意/解除/改称呼，不能伪造「远端发来一条 accept」。 */
  if (a.startsWith('bond-')) {
    const bd = getBond();
    if (!bd) return { ok: false, reason: '仍在初始化，请稍后重试' };
    const q = arg || {};
    if (a === 'bond-in') {
      if (!fromMain) return { ok: false, reason: 'bad-sender' };
      return bd.onMessage(String(q.fp || ''), q.message || {});
    }
    if (!fromPanel && !fromMain && !fromSettings) return { ok: false, reason: 'bad-sender' };
    if (a === 'bond-status') return bd.status();
    if (a === 'bond-detail') return bd.detail(q.bondId);
    if (a === 'bond-offer') {
      const r = bd.offer(q.fp, q.type, { nickname: q.nickname, anniversary: q.anniversary });
      return r;
    }
    if (a === 'bond-accept') return bd.accept(q.bondId);
    if (a === 'bond-decline') return bd.decline(q.bondId, q.reason);
    if (a === 'bond-end') return bd.end(q.bondId, q.reason);
    if (a === 'bond-nick') return bd.setNickname(q.bondId, q.nickname);
    if (a === 'bond-anniversary') return bd.setAnniversary(q.bondId, q.day);
    if (a === 'bond-wear-share') return bd.setShareWear(q.bondId, q.on === true);
    if (a === 'bond-wear-push') return bd.pushWear(q.bondId);
    if (a === 'bond-remind') return bd.setRemind(q.on === true);
    if (a === 'bond-sync') return bd.sync(q.bondId);
    return { ok: false, reason: 'unknown-action' };
  }

  /* 火花：spark-note 只收桌宠窗口（peer-net 验过签的互动）；
     面板只能查详情、冻结、手动同步。 */
  if (a.startsWith('spark-')) {
    const sp = getSpark();
    if (!sp) return { ok: false, reason: '仍在初始化，请稍后重试' };
    const q = arg || {};
    if (a === 'spark-note') {
      if (!fromMain) return { ok: false, reason: 'bad-sender' };
      const day = new Date().toISOString().slice(0, 10);
      try { bondHost.note('interact', [String(q.fp || '')], 'act:' + day + ':' + String(q.fp || '')); } catch (e) {}
      return sp.record({
        kind: String(q.kind || 'interact'),
        peerFp: String(q.fp || ''),
        sourceId: 'act:' + day + ':' + String(q.fp || '')
      });
    }
    if (!fromPanel && !fromMain && !fromSettings) return { ok: false, reason: 'bad-sender' };
    if (a === 'spark-status') return sp.status();
    if (a === 'spark-detail') return sp.detail(q.fp);
    if (a === 'spark-sync') return sp.sync(q.fp, true);
    if (a === 'spark-freeze') return sp.freeze(q.fp, q.days);
    if (a === 'spark-unfreeze') return sp.unfreeze(q.fp);
    if (a === 'spark-remind') {
      const cfg = loadConfig();
      cfg.peerSparkRemind = q.on !== false;
      saveConfig(cfg);
      return { ok: true, on: cfg.peerSparkRemind };
    }
    return { ok: false, reason: 'unknown-action' };
  }

  /* 小游戏：game-in / game-draw-in 只收桌宠窗口（peer-net 验过签）。
     面板只能发起、查询、提交动作，不能伪造远端状态。 */
  if (a.startsWith('game-')) {
    const gm = getGame();
    if (!gm) return { ok: false, reason: '仍在初始化，请稍后重试' };
    const q = arg || {};
    if (a === 'game-in') {
      if (!fromMain) return { ok: false, reason: 'bad-sender' };
      return gm.onRemote(q.payload, String(q.fp || ''));
    }
    if (a === 'game-draw-in') {
      if (!fromMain) return { ok: false, reason: 'bad-sender' };
      return gm.onStroke(q.payload, String(q.fp || ''));
    }
    if (!fromPanel && !fromMain && !fromSettings) return { ok: false, reason: 'bad-sender' };
    if (a === 'game-status') return gm.status(q.after);
    if (a === 'game-invite') return gm.inviteGame(String(q.kind || ''));
    if (a === 'game-accept') return gm.acceptInvite(q.gid);
    if (a === 'game-join') return gm.joinGame();
    if (a === 'game-decline') return gm.declineInvite(q.gid);
    if (a === 'game-input') return gm.input(q.action, q.arg);
    if (a === 'game-stroke') return gm.strokeLocal(q);
    if (a === 'game-leave') return gm.leaveGame();
    return { ok: false, reason: 'unknown-action' };
  }

  /* 自习室：study-in 只收桌宠窗口（peer-net 验过签的那条路）。
     面板只能查询和操作自己的会话，不能伪造「远端发来一条 state」。 */
  if (a.startsWith('study-')) {
    const st = getStudy();
    if (!st) return { ok: false, reason: '仍在初始化，请稍后重试' };
    if (a === 'study-in') {
      if (!fromMain) return { ok: false, reason: 'bad-sender' };
      const q = arg || {};
      return st.onRemote(q.payload, String(q.fp || ''));
    }
    if (!fromPanel && !fromMain && !fromSettings) return { ok: false, reason: 'bad-sender' };
    if (a === 'study-status') return st.status();
    if (a === 'study-create') return st.create(arg);
    if (a === 'study-join') return st.join();
    if (a === 'study-leave') return st.leave();
    if (a === 'study-pause') return st.pause();
    if (a === 'study-resume') return st.resume();
    if (a === 'study-skip') return st.skip();
    if (a === 'study-end') return st.end('user');
    return { ok: false, reason: 'unknown-action' };
  }

  if (a.startsWith('friends-')) {
    const f = getFriends();
    if (!f) return {ok:false,reason:'身份尚未初始化，请稍后重试'};
    const q = arg || {};
    try {
      if (['friends-boot','friends-met','friends-offer-in','friends-receive','friends-pulse','friends-error'].includes(a) && !fromMain)
        return {ok:false,reason:'bad-sender'};
      if (a === 'friends-boot') { f.sync(); return {ok:true}; }
      if (a === 'friends-met') { f.met(q); return {ok:true}; }
      if (a === 'friends-offer-in') { f.offer(q.fp,q.secret); return {ok:true}; }
      if (a === 'friends-receive') return {ok:f.receive(q.fp,q.message)};
      if (a === 'friends-pulse') { f.pulse(q.fp); return {ok:true}; }
      if (a === 'friends-error') { f.note=String(q.text||'好友连接失败').slice(0,80); return {ok:true}; }
      if (a === 'friends-status') return {ok:true,...f.status()};
      if (a === 'friends-add') {
        /* 名片里带了公钥就能跨房加；没带就还是老规矩「先同房见过」。 */
        if (q && q.pub) return f.addByPub(q.fp, q.pub, q.nick);
        if (!peerHub || !(peerHub.status().peers || []).some(p=>p.fp===q.fp)) return {ok:false,reason:'请先和对方进入同一房间，再添加好友'};
        return f.add(q.fp);
      }
      if (a === 'friends-decide') return f.decideFriend(q.fp,q.accept===true);
      if (a === 'friends-join') return f.requestJoin(q.fp);
      if (a === 'friends-answer') return f.decideJoin(q.id,q.accept===true);
      if (a === 'friends-remove') {
        const r = f.remove(q.fp);
        /* 删除好友是关系结束，不是静默消失：留 ended + 墓碑。 */
        try { const bd = getBond(); if (bd) bd.onFriendRemoved(q.fp); } catch (e) {}
        return r;
      }
      if (a === 'friends-alias') return f.setAlias(q.fp, q.alias);
      if (a === 'friends-pin') return f.setPin(q.fp, q.on !== false);
      if (a === 'friends-reco') return f.recommend(q.fp, q.to);
      if (a === 'friends-invite-group') return f.inviteToGroup(q.fp, q);
      if (a === 'friends-group-invite-dismiss') return f.dismissGroupInvite(q.id);
      return {ok:false,reason:'unknown-action'};
    } catch(e) {return {ok:false,reason:String(e.message||'好友操作失败').slice(0,100)};}
  }

  /* 群列表：多群聊的本地索引。只读写本机，不联网。 */
  if (a.startsWith('groups-')) {
    if (!fromPanel && !fromMain && !fromSettings) return { ok: false, reason: 'bad-sender' };
    const g = getGroups();
    const q = arg || {};
    try {
      if (a === 'groups-list') return { ok: true, groups: g.list(), active: activeRoomId() };
      /* 写操作统一先补行：任何一条路径漏了 upsert，也不能让改名字静默失败。 */
      if (a === 'groups-rename') return ensureGroup(q.roomId).rename(q.roomId, q.alias);
      if (a === 'groups-nick') return ensureGroup(q.roomId).setNick(q.roomId, q.nick);
      if (a === 'groups-mute') return ensureGroup(q.roomId).setMuted(q.roomId, q.on === true);
      if (a === 'groups-touch') return ensureGroup(q.roomId).touch(q.roomId, q.count, q.unread);
      if (a === 'groups-unread') return ensureGroup(q.roomId).setUnread(q.roomId, q.n);
      if (a === 'groups-read') return ensureGroup(q.roomId).markRead(q.roomId);
      if (a === 'groups-remove') return g.remove(q.roomId);
      if (a === 'groups-invite-mark') return ensureGroup(q.roomId).markInvited(q.roomId, q.fps || []);
      if (a === 'groups-seen') return ensureGroup(q.roomId).seenMembers(q.roomId, q.members || []);
      if (a === 'groups-invite-clear') return g.clearInvited(q.roomId, q.fps || []);
      if (a === 'groups-invite-cancel') return ensureGroup(q.roomId).cancelInvited(q.roomId, q.fp);
      if (a === 'groups-join') {
        const row = g.get(q.roomId);
        if (!row || !row.invite) return { ok: false, reason: '这个群的邀请码没留在本机，请让朋友重新发一次' };
        return joinRoom(row.invite, { name: row.alias || row.name });
      }
      return { ok: false, reason: 'unknown-action' };
    } catch (e) {
      return { ok: false, reason: String(e.message || '群列表操作失败').slice(0, 100) };
    }
  }

  /* 头像：预设 / 照片。照片只存本机，同房成员按 fp 缓存。 */
  if (a.startsWith('avatar-')) {
    if (!fromPanel && !fromMain) return { ok: false, reason: 'bad-sender' };
    if (!peerIdentity) return { ok: false, reason: '仍在初始化，请稍后重试' };
    const store = getAvatars();
    const q = arg || {};
    const fp = peerIdentity.fp;
    try {
      if (a === 'avatar-list') return { ok: true, list: store.list() };
      if (a === 'avatar-get') return { ok: true, data: store.dataUrl(String(q.fp || '')) };
      if (a === 'avatar-cache-put') {
        const buf = dataUrlBuffer(q.data);
        if (!buf) return { ok: false, reason: 'bad-data' };
        return store.put(String(q.fp || ''), buf);
      }
      if (a === 'avatar-self') {
        const info = selfAvatarInfo(loadConfig());
        return { ok: true, av: info.av, data: info.data };
      }
      if (a === 'avatar-preset') {
        const id = String(q.id || '');
        if (id && AVATAR_PRESETS.indexOf(id) < 0) return { ok: false, reason: 'bad-preset' };
        /* 预设和照片是互斥的：选了预设就删照片，否则下次连接又会读到旧照片。 */
        store.remove(fp);
        const cfg = loadConfig();
        cfg.peerAvatar = id;
        saveConfig(cfg);
        const av = id ? { k: 'preset', i: id, v: '' } : null;
        try { if (friends) friends.setProfile({ bio: cfg.peerBio, tags: profileTags(cfg), avatar: av }); } catch (e) {}
        peerSend({ action: 'profile', bio: cfg.peerBio || '', tags: profileTags(cfg), avatar: av, avatarData: '' });
        return { ok: true, av: av, data: '' };
      }
      if (a === 'avatar-pick') {
        const parent = (peerPanelWin && !peerPanelWin.isDestroyed())
          ? peerPanelWin
          : (win && !win.isDestroyed() ? win : null);
        /* 面板是 alwaysOnTop 的无边框窗口：直接弹模态框，对话框会被压在
           面板下面，用户看到的就是「点了相机没反应」。先临时取消置顶，
           选完再恢复。 */
        const panelParent = !!(peerPanelWin && parent === peerPanelWin);
        if (panelParent) { try { peerPanelWin.setAlwaysOnTop(false); } catch (e) {} }
        let r;
        try {
          r = await dialog.showOpenDialog(parent, {
            title: '选择头像照片',
            properties: ['openFile'],
            filters: [{ name: '图片', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp'] }]
          });
        } finally {
          if (panelParent && !peerPanelWin.isDestroyed()) {
            try { peerPanelWin.setAlwaysOnTop(true); peerPanelWin.focus(); } catch (e) {}
          }
        }
        if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, reason: 'canceled' };
        const img = nativeImage.createFromPath(r.filePaths[0]);
        if (img.isEmpty()) return { ok: false, reason: '这张图片读不出来，换一张试试' };
        const size = img.getSize();
        if (!size.width || !size.height) return { ok: false, reason: '这张图片读不出来，换一张试试' };
        /* 居中裁正方形再缩到 80×80：头像框是圆的，非正方形会被压扁。
           80 而不是 96，是因为协议一条 ava 最多 8.2KB；96×96 q82 在细节多的
           照片上 base64 会超过 7KB，整条消息被 validateEnvelope 丢掉。 */
        const side = Math.min(size.width, size.height);
        const cropped = img.crop({
          x: Math.floor((size.width - side) / 2),
          y: Math.floor((size.height - side) / 2),
          width: side,
          height: side
        });
        const small = cropped.resize({ width: 80, height: 80, quality: 'best' });
        const buf = small.toJPEG(72);
        if (!buf || !buf.length) return { ok: false, reason: '头像处理失败，换一张试试' };
        if (buf.length > 5 * 1024) return { ok: false, reason: '这张照片太复杂，换一张试试' };
        const put = store.put(fp, buf);
        if (!put.ok) return put;
        const cfg = loadConfig();
        cfg.peerAvatar = '';
        saveConfig(cfg);
        const av = { k: 'photo', i: '', v: put.v };
        const data = store.dataUrl(fp);
        try { if (friends) friends.setProfile({ bio: cfg.peerBio, tags: profileTags(cfg), avatar: av }); } catch (e) {}
        peerSend({ action: 'profile', bio: cfg.peerBio || '', tags: profileTags(cfg), avatar: av, avatarData: data });
        return { ok: true, av: av, data: data };
      }
      return { ok: false, reason: 'unknown-action' };
    } catch (e) {
      return { ok: false, reason: String(e.message || '头像操作失败').slice(0, 100) };
    }
  }

  /* 私聊：走好友通道，不进房间。只允许面板 / 主窗调用 ——
     设置页和访客层没有理由读写别人的聊天记录。 */
  if (a.startsWith('dm-')) {
    const d = getDm();
    if (!d) return { ok: false, reason: '还在初始化，请稍后重试' };
    if (!fromPanel && !fromMain) return { ok: false, reason: 'bad-sender' };
    const q = arg || {};
    try {
      if (a === 'dm-status') {
        /* mail 表示「离线也能收」这件事现在是真的：
           只在信箱 ready 时告诉面板，否则不要改文案。 */
        return Object.assign({ ok: true, mail: !!(mailService && mailService.state === 'ready') }, d.status());
      }
      if (a === 'dm-history') {
        const fp = String(q.fp || '');
        const r = friends && friends.rows.get(fp);
        if (!r) return { ok: false, reason: 'not-friend' };
        return {
          ok: true, fp: fp, nick: r.nick,
          online: friends.isOnline(fp),
          persist: d.prefOf(fp),
          msgs: d.history(fp),
          status: d.status()
        };
      }
      if (a === 'dm-send') {
        /* 名片没有离线意义（对方点开时人可能已经改名/换头像），
           直接走 P2P，不排进信箱队列。 */
        const card = q.card && typeof q.card === 'object' ? q.card : null;
        /* 引用是纯 P2P 的补充字段：信箱的 dm 信封有固定字段表（改表要升版本），
           带引用的消息直接走 P2P，不带引用的仍然享受离线信箱。 */
        const quote = q.quote && typeof q.quote === 'object' ? q.quote : null;
        /* 信箱开着且已连上：交给 MailDm 走「先 P2P、未确认再排队」。
           它内部仍然先调 d.sendText，所以在线路径的行为完全不变；
           没信箱/没地址时返回 p2p 结果，不会假装离线送达。 */
        if (!card && !quote && mailService && mailService.mailDm && mailService.state === 'ready') {
          try {
            const r = mailService.mailDm.send(q.fp, q.text, { emoji: q.emoji === true });
            if (r && r.ok) {
              if (r.via === 'mail') { try { mailService.inbox.flush().catch(() => {}); } catch (e) {} }
              noteSparkDm(q.fp, r.id);
              return r;
            }
          } catch (e) {}
        }
        {
          const r = d.sendText(q.fp, q.text, { emoji: q.emoji === true, card: card, quote: quote });
          if (r && r.ok) noteSparkDm(q.fp, r.id);
          return r;
        }
      }
      if (a === 'dm-image') {
        if (String(q.data || '').length > 520 * 1024) return { ok: false, reason: 'too-big' };
        return d.sendImage(q.fp, { data: q.data, w: q.w, h: q.h });
      }
      if (a === 'dm-recall') return d.recall(q.fp, q.id);
      if (a === 'dm-pref') return { ok: true, on: d.setPref(q.fp, q.on === true) };
      if (a === 'dm-clear') return { ok: true, n: d.clear(q.fp) };
      if (a === 'dm-voice') {
        if (String(q.data || '').length > 1.4 * 1024 * 1024) return { ok: false, reason: 'too-big' };
        return d.sendVoice(q.fp, { data: q.data, dur: q.dur, peaks: q.peaks });
      }
      if (a === 'dm-read') {
        d.setReading(q.on === false ? '' : q.fp, q.on !== false);
        return { ok: true };
      }
      if (a === 'dm-hide') return d.hide(q.fp, q.id);
      return { ok: false, reason: 'unknown-action' };
    } catch (e) {
      return { ok: false, reason: String(e.message || '私聊操作失败').slice(0, 100) };
    }
  }

  if (a.startsWith('chat-log-')) {
    if (!fromPanel && !fromMain) return { ok: false, reason: 'bad-sender' };
    const q = arg || {};
    let id = String(q.roomId || '');
    if (!id) id = activeRoomId();
    const store = getRoomChat();
    if (a === 'chat-log-load') {
      /* 面板要能在「单击未加入的群」时读本地记录：只读，不给写权限。 */
      if (!fromMain && !fromPanel) return { ok: false, reason: 'bad-sender' };
      return { ok: true, msgs: store.history(id), persist: store.prefOf(id) };
    }
    if (a === 'chat-log-put') {
      if (!fromMain) return { ok: false, reason: 'bad-sender' };
      return store.put(id, q.msg);
    }
    if (a === 'chat-log-recall') {
      if (!fromMain) return { ok: false, reason: 'bad-sender' };
      return store.recall(id, q.id);
    }
    if (a === 'chat-log-hide') {
      if (!fromMain) return { ok: false, reason: 'bad-sender' };
      return store.hide(id, q.id);
    }
    if (a === 'chat-log-clear') {
      if (!id) return { ok: false, reason: 'no-room' };
      const r = store.clear(id);
      /* 只有清的就是当前这间，才让渲染层把屏幕上的记录一起抹掉 */
      try { if (activeRoomId() === id) peerSend({ action: 'chat-clear' }); } catch (e) {}
      return Object.assign({ ok: true }, r);
    }
    if (a === 'chat-log-pref') {
      if (!id) return { ok: false, reason: 'no-room' };
      const on = store.setPref(id, q.on === true);
      try {
        if (on && activeRoomId() === id) peerSend({ action: 'chat-reseed' });
      } catch (e) {}
      return { ok: true, on: on, roomId: id };
    }
    return { ok: false, reason: 'unknown-action' };
  }

  if (a === 'identity') {
    return peerIdentity ? Object.assign({ ok: true }, peerIdentity.info()) : { ok: false };
  }
  if (a === 'sign') {
    if (!peerIdentity || !fromMain) return '';
    return peerIdentity.sign(String(arg || ''));
  }
  if (a === 'verify') {
    const q = arg || {};
    const ok = PeerIdentity.verify(q.pub, q.canonical, q.sig);
    return { ok: ok, fp: ok ? fingerprintOf(String(q.pub)) : '' };
  }
  if (a === 'createRoom') return createRoom();
  /* 面板传的是 { invite }，开机自动进房传的是字符串，两种都要认。
     以前直接把对象丢给 parseInvite，String({}) 得到 "[object Object]"，
     手动加入永远报「邀请码不对」—— 自动进房能通，正好把这个挡住了。 */
  if (a === 'joinRoom') {
    const text = (arg && typeof arg === 'object') ? arg.invite : arg;
    return joinRoom(text);
  }
  if (a === 'invite') return { ok: true, invite: loadConfig().peerLastRoom || '' };
  if (a === 'copyInvite') {
    const text = (arg && typeof arg === 'object') ? (arg.text || arg.invite || '') : arg;
    if (!text) return { ok: false, reason: 'empty' };
    try { clipboard.writeText(String(text)); return { ok: true }; } catch (e) { return { ok: false }; }
  }
  if (a === 'config') return { ok: true, cfg: publicSnapshot(loadConfig()) };
  /* 面板要能回填「邀请码 / TURN」这两个密钥字段；config 是脱敏版，不够用。
     调用方已经过发送方校验，只有主窗、访客层、设置页和面板能走到这里。 */
  if (a === 'configFull') {
    const c = loadConfig();
    return {
      ok: true,
      cfg: Object.assign(publicSnapshot(c), {
        peerTurn: c.peerTurn || '',
        peerLastRoom: c.peerLastRoom || '',
        /* 登录项的真实状态以系统为准：用户可能在任务管理器里手动禁用过 */
        peerAutoStart: await readAutoStartAsync()
      })
    };
  }
  if (a === 'set') {
    const vr = validatePatch(arg || {});
    if (!vr.ok) return { ok: false, errors: vr.errors };
    const prevCfg = loadConfig();
    const cfg = Object.assign({}, prevCfg, vr.value);
    /* 用户把「开机自动进房」从关切回开，等于重新授权一次：
       清掉上次主动退出留下的意图，否则开关看着是开的却永远不进房。
       只认「关 → 开」这一次变化，保存其它设置不会顺手把意图改回来。 */
    if (prevCfg.peerAutoJoin === false && cfg.peerAutoJoin === true) cfg.peerJoinIntent = true;
    /* 开机自启的真实状态由系统说了算：写失败时把配置回填成实际值，
       别让设置页显示「已开启」而登录项里其实什么都没有。 */
    if ('peerAutoStart' in vr.value) cfg.peerAutoStart = applyAutoStart(vr.value.peerAutoStart);
    saveConfig(cfg);
    if (peerHub) peerHub.setSnapshot(peerHub.lastSnap || { peers: [] });
    /* 信箱开关、可发现性、中继列表都可能刚变过。异步同步，不阻塞保存响应：
       连中继最多 6 秒，不能让设置页卡在那里。 */
    if ('peerMailbox' in vr.value || 'peerDiscoverable' in vr.value ||
        'peerMailRelays' in vr.value || 'peerAcceptRequests' in vr.value ||
        'peerKeepPendingText' in vr.value) {
      syncMail().catch(() => {});
    }
    /* 开关类设置改完要立刻作用在当前会话上，不能等下次重连。
       以前 hideReceipts 只在 connect 时读取，用户打开开关仍会继续看到回执提示。 */
    peerSend({
      action: 'flags',
      hideReceipts: !!cfg.peerHideReceipts,
      allowDing: cfg.peerAllowDing !== false,
      shareActivity: cfg.peerShareActivity !== false,
      note: cfg.peerNote || ''
    });
    /* 改昵称：两条路都要立刻生效 ——
       好友列表走 presence（setNick 会给每个好友补发一次心跳），
       同房间的人走 hello（渲染层收到 nick 后重播一次）。 */
    if ('peerNick' in vr.value) {
      try { if (friends) friends.setNick(String(cfg.peerNick || '')); } catch (e) {}
      peerSend({ action: 'nick', nick: String(cfg.peerNick || '') });
    }
    if ('peerNote' in vr.value) send({ type: 'note', text: cfg.peerNote || '' });
    /* 签名 / 标签 / 头像：好友走 presence，同房的人走 profile 广播。 */
    if ('peerBio' in vr.value || 'peerTags' in vr.value || 'peerAvatar' in vr.value) {
      if ('peerAvatar' in vr.value && String(cfg.peerAvatar || '') && peerIdentity) {
        /* 选了预设就删照片，别让「文件优先」的规则把预设又盖回去 */
        try { getAvatars().remove(peerIdentity.fp); } catch (e) {}
      }
      const ava = selfAvatarInfo(cfg);
      try { if (friends) friends.setProfile({ bio: cfg.peerBio, tags: profileTags(cfg), avatar: ava.av }); } catch (e) {}
      peerSend({
        action: 'profile', bio: cfg.peerBio || '', tags: profileTags(cfg),
        avatar: ava.av, avatarData: ava.data
      });
    }
    return { ok: true, cfg: publicSnapshot(cfg) };
  }
  /* 托盘菜单里点「立个牌子」：落盘 + 通知本机和房间 */
  if (a === 'note') {
    return setPeerNote((arg && typeof arg === 'object') ? arg.text : arg);
  }
  /* 照片：面板压好图后交过来，转发给主窗分片发送。
     上限 1.5MB base64 —— 协议本身最多 120 片 × 12000 字符，
     再大也发不出去，没必要先搬一遍。 */
  if (a === 'image') {
    const q = arg || {};
    const data = String(q.data || '');
    if (data.length > 1.5 * 1024 * 1024) return { ok: false, reason: 'too-big' };
    const ok = peerSend({
      action: 'image', data: data,
      w: Number(q.w) || 0, h: Number(q.h) || 0,
      name: String(q.name || '').slice(0, 64)
    });
    return { ok: ok };
  }
  /* 语音：面板录好、主窗分片发；落盘在 voice-in。
     上限和照片同量级，超过这个数协议里也塞不下。 */
  if (a === 'voice') {
    const q = arg || {};
    const data = String(q.data || '');
    if (!data) return { ok: false, reason: 'empty' };
    if (data.length > 1.4 * 1024 * 1024) return { ok: false, reason: 'too-big' };
    const ok = peerSend({
      action: 'voice', data: data,
      dur: Number(q.dur) || 0,
      peaks: Array.isArray(q.peaks) ? q.peaks.slice(0, 48) : []
    });
    return { ok: ok };
  }
  if (a === 'voice-in') {
    if (!fromMain && !fromOverlay) return { ok: false, reason: 'bad-sender' };
    return voiceStore.save(arg || {});
  }
  if (a === 'image-in') {
    if (!fromMain && !fromOverlay) return { ok: false, reason: 'bad-sender' };
    return peerImageSave(arg || {});
  }
  if (a === 'image-thumb') {
    if (!imgSenderOk(e)) return { ok: false, reason: 'bad-sender' };
    return peerImageThumb(String(arg || ''));
  }
  if (a === 'image-full') {
    if (!imgSenderOk(e)) return { ok: false, reason: 'bad-sender' };
    return peerImageFull(String(arg || ''));
  }
  if (a === 'ding' || a === 'recall') {
    return { ok: peerSend(Object.assign({}, arg || {}, { action: a })) };
  }
  /* 聊天窗的两个本机动作：都不上网。
     chat-reading=面板正看着聊天（顺手清未读），chat-hide=本地删除一条。
     只允许面板 / 自己人调，访客层和设置页不需要这个能力。 */
  if (a === 'chat-reading' || a === 'chat-hide') {
    if (!fromPanel && !fromMain) return { ok: false, reason: 'bad-sender' };
    const q = arg || {};
    return {
      ok: peerSend({
        action: a,
        on: q.on !== false,
        id: String(q.id || '').slice(0, 64),
        /* 已读心跳要带房间号：渲染层用它丢掉「切房后才到」的旧心跳，
           否则迟到的一次 on:true 会把新房间的未读直接清零。 */
        roomId: String(q.roomId || '').slice(0, 64)
      })
    };
  }
  if (a === 'overlay-ready') { if (peerHub) peerHub.setReady(); return { ok: true }; }
  if (a === 'status') {
    const s = peerHub ? peerHub.status() : null;
    if (s) {
      /* 渲染层还没上报房间号时用上次的房间补上：
         面板要拿它读「聊天持久化」开关，不能因为这一帧没带就显示未连接。 */
      if (!s.roomId) s.roomId = activeRoomId();
      s.conn = peerConnectResult;
      s.roomPersist = !!(s.roomId && getRoomChat().prefOf(s.roomId));
    }
    return { ok: true, status: s };
  }
  if (a === 'leave') {
    /* 退房前先结束/退出自习室：host 发 end 让同房的人一起收尾，
       普通成员发 leave 把自己摘掉，别把计时带到下一间房。 */
    try { const st = getStudy(); if (st) st.leave(); } catch (e) {}
    try { const gm = getGame(); if (gm) gm.leaveGame(); } catch (e) {}
    if (friends) friends.cancelPending();
    peerConnectResult = null;
    /* 主动退房是「这次我不想再进」：清掉自动加入意图。
       不这样做的话，退房后重启或面板页面重载又会被开机流程拉回原房间。 */
    setJoinIntent(false);
    if (bootJoin) bootJoin.invite = '';
    stopSystemEffects('leave');
    peerSend({ action: 'leave' });
    return { ok: true };
  }
  if (a === 'greet') { peerSend({ action: 'greet-local' }); return { ok: true }; }
  if (a === 'duo-local') { peerSend({ action: 'duo-local', id: arg && arg.id }); return { ok: true }; }
  /* 替身接触期间把本地桌宠藏起来。只允许访客层和自己人调。 */
  if (a === 'ghost') {
    const q = arg || {};
    send({ type: 'ghost', on: !!q.on, ms: Number(q.ms) || 0 });
    return { ok: true };
  }
  if (a === 'prank') {
    /* action 放最后：渲染层不能靠 arg.action 把一条 prank 变成 connect */
    return { ok: peerSend(Object.assign({}, arg || {}, { action: 'prank' })) };
  }
  if (a === 'prank-in') {
    if (!prank) return { ok: false, reason: 'no-prank' };
    /* 隐身中不接恶作剧。L2/L3 会去晃窗口、抢真实鼠标，而窗口根本不在屏幕上；
       对方还会收到「已执行」，等于整了一个看不见的人。回热更诚实的回执。 */
    if (petHidden) return { ok: false, why: 'hidden', reason: 'hidden' };
    const q = arg || {};
    const r = await prank.run({
      kind: q.kind, level: q.level, fromFp: q.fromFp, fromNick: q.fromNick
    });
    // 视觉级由访客层播；L2/L3 已经在系统层执行完了
    if (r.ok && r.level === 1 && peerHub) {
      /* 降级到视觉级时，晃窗 / 抢鼠标没有对应场景，
         播「探头」比什么都不播更诚实 —— 至少要让人知道「他想整你，被你挡住了」 */
      const kind = (q.kind === 'shake' || q.kind === 'steal') ? 'peek' : q.kind;
      peerHub.pushEvent({ k: 'prank', fp: q.fromFp, kind: kind });
    }
    return r;
  }
  if (a === 'prankStatus') {
    return { ok: true, status: prank ? prank.status() : null };
  }
  if (a === 'panic') {
    return { ok: true, result: panicAll() };
  }
  if (a === 'say' || a === 'act' || a === 'pat' || a === 'duo' || a === 'connect') {
    return { ok: peerSend(Object.assign({}, arg || {}, { action: a })) };
  }

  return { ok: false, reason: 'unknown' };
});

ipcMain.on('peer:frame', (e, snap) => {
  if (!win || e.sender !== win.webContents) return;
  if (peerHub) peerHub.setSnapshot(snap);
});

/* 只有主窗能报连接结果。面板拿它在状态里区分「指令已发」和「真的连上了」，
   也可以第一时间把 no-trystero / 密码不对这类失败说清楚。 */
ipcMain.on('peer:connect-result', (e, r) => {
  if (!win || e.sender !== win.webContents) return;
  const q = (r && typeof r === 'object') ? r : {};
  peerConnectResult = {
    ok: q.ok !== false,
    reason: String(q.reason || '').slice(0, 100),
    room: String(q.room || '').slice(0, 24),
    at: Number(q.at) || Date.now()
  };
});

/* 面板点了「拍摄」才允许摄像头。只认面板这个 webContents，
   其它窗口（桌宠浮层、设置页）即使在这 60 秒里也拿不到。 */
function cameraWanted(wc) {
  return Date.now() < cameraAllowUntil &&
    !!peerPanelWin && !peerPanelWin.isDestroyed() && wc === peerPanelWin.webContents;
}

ipcMain.handle('peer:camera-allow', (e) => {
  if (!peerPanelWin || peerPanelWin.isDestroyed() || e.sender !== peerPanelWin.webContents) {
    return { ok: false, reason: 'bad-sender' };
  }
  cameraAllowUntil = Date.now() + CAMERA_GRACE_MS;
  return { ok: true, ms: CAMERA_GRACE_MS };
});

/* 自己在面板里发出的消息，也要在本机桌宠头顶冒一次泡。
   只有「真的发出去了」才冒（由渲染层确认 send 成功后再调），
   否则没进房时打字也会自说自话。 */
ipcMain.handle('peer:say-local', (e, arg) => {
  const fromMain = !!(win && !win.isDestroyed() && e.sender === win.webContents);
  if (!fromMain && !isPeerPanelSender(e)) return { ok: false, reason: 'bad-sender' };
  const text = String((arg && arg.text) || '').slice(0, 200);
  if (!text) return { ok: false, reason: 'empty' };
  const ms = Math.min(Math.max(Number(arg && arg.ms) || 4200, 1200), 8000);
  send({ type: 'say', text: text, ms: ms });
  return { ok: true };
});

/* 撤回后把还挂在头顶的那句泡收掉 */
ipcMain.on('peer:clear-say', (e) => {
  const ok = !!(win && !win.isDestroyed() && e.sender === win.webContents) || isPeerPanelSender(e);
  if (!ok) return;
  send({ type: 'bubbleClear' });
});

/* 进房时补一次「当前前台软件」：app-watch 只在切换时推 */
ipcMain.handle('pet:app-now', (e) => {
  if (!(win && !win.isDestroyed() && e.sender === win.webContents)) return null;
  return appWatch.last || null;
});

ipcMain.on('peer:log', (e, line) => {
  const _txt = String(line || '');
  /* [peer] 是里程碑（每次启动 ~10 行），正常也落盘，用来量进房耗时；
     其余诊断仍只在 PEER_DIAG=1 时写。 */
  const KEEP = ['[drag]', '[overlay]', '[js]', '[peer] '];
  if (!process.env.PEER_DIAG && !KEEP.some((p) => _txt.startsWith(p))) return;
  const okSender = !!(win && !win.isDestroyed() && e.sender === win.webContents) ||
    !!(peerHub && peerHub.overlayWin() === e.sender);
  if (!okSender) return;
  try {
    fs.appendFileSync(
      path.join(app.getPath('temp'), 'pet-peer.log'),
      new Date().toISOString() + ' ' + String(line).slice(0, 500) + '\n'
    );
  } catch (err) {}
});

ipcMain.handle('peer-panel:open', () => { openPeerPanel(); return { ok: true }; });
ipcMain.on('peer-panel:close', () => closePeerPanel());

/* 右键某位朋友的桌宠：只给几个高频动作，完整互动仍然在面板里。
   菜单由主进程弹，渲染层只上报「点到了谁」。 */
/* 右键访客 -> 原生菜单。第一行是昵称，版本号靠右对齐；
   对方的版本比本机旧时，多一项「提醒 TA 更新」。
   原生菜单没有「右侧副标题」这种能力，只能用全角空格把版本顶到右边。 */
const peerHintAt = new Map();   // fp -> 上次提醒更新时间（发送端防连点）

ipcMain.on('peer:context', (e, fp) => {
  if (!peerHub || peerHub.overlayWin() !== e.sender) return;
  const id = String(fp || '').slice(0, 64);
  if (!id) return;
  const peer = (peerHub.status().peers || []).find((p) => p.fp === id);
  const nick = (peer && peer.nick) || '这位朋友';
  const ver = String((peer && peer.ver) || '').slice(0, 16);
  const mine = app.getVersion();
  const rel = peerVersionState(ver, mine);
  const toPeer = (arg) => { try { peerSend(Object.assign({ to: id }, arg)); } catch (err) {} };

  const template = [
    { label: peerMenuTitle(nick, ver), enabled: false },
    { type: 'separator' },
    { label: '👋  摸一下', click: () => toPeer({ action: 'pat' }) },
    { label: '🔔  叮一下', click: () => toPeer({ action: 'ding' }) },
    { label: '🤝  击掌', click: () => toPeer({ action: 'duo', id: 'duo_highfive' }) },
    { label: '🎁  送个礼物', click: () => toPeer({ action: 'duo', id: 'duo_gift' }) }
  ];

  const remind = (viaChat) => {
    const now = Date.now();
    if (now - (peerHintAt.get(id) || 0) < 60000) {
      send({ type: 'say', text: '刚提醒过 TA，等一分钟再说', ms: 4200 });
      return;
    }
    peerHintAt.set(id, now);
    /* 新版本收 effect（桌宠冒泡，不进聊天）；
       旧版根本不认识 effect，只能发一条定向聊天，保证他看得见。 */
    if (viaChat) {
      toPeer({ action: 'say', text: '你的桌宠版本有点旧啦，去「好友与联机 → 设置」更新一下吧～' });
    } else {
      toPeer({ action: 'update-hint' });
    }
    send({ type: 'say', text: '已提醒 ' + String(nick).slice(0, 12) + ' 去更新', ms: 4200 });
  };

  if (rel === 'older') {
    template.push({ type: 'separator' }, {
      label: '⬆  提醒 TA 更新（v' + ver + ' → v' + mine + '）',
      click: () => remind(false)
    });
  } else if (rel === 'newer') {
    template.push({ type: 'separator' }, {
      label: 'TA 的版本比你新（v' + ver + '），你也该更新了',
      enabled: false
    });
  } else if (rel === 'unknown') {
    template.push({ type: 'separator' }, {
      label: '⬆  提醒 TA 更新（对方是旧版）',
      click: () => remind(true)
    });
  }

  template.push({ type: 'separator' }, { label: '取消', role: 'cancel' });
  const menu = Menu.buildFromTemplate(template);
  try { menu.popup({ window: peerHub.overlayWin() }); } catch (err) { menu.popup(); }
});

/* ---------------- 更新 ---------------- */

/* 自动更新的按钮已经搬到「好友与联机」面板的设置页了，早就不在旧设置窗口里。
   读状态 / 检查 / 下载安装 / 回滚四个入口都必须认面板，
   否则点「下载并安装」只会被回一句 bad-sender。 */
function updateSenderOk(e) {
  return isSettingsSender(e) || isPeerPanelSender(e) || !!(win && e.sender === win.webContents);
}

ipcMain.handle('update:status', (e) => {
  if (!updateSenderOk(e)) return { ok: false };
  return { ok: true, status: updater ? updater.status() : null };
});

ipcMain.handle('update:check', async (e, force) => {
  if (!updateSenderOk(e)) return { ok: false };
  if (!updater) return { ok: false, reason: 'no-updater' };
  return updater.check({ force: !!force });
});

ipcMain.handle('update:apply', async (e) => {
  if (!updateSenderOk(e)) return { ok: false, reason: 'bad-sender' };
  if (!updater) return { ok: false, reason: 'no-updater' };
  const ok = updater.applyOnQuit();
  if (ok) setTimeout(() => app.quit(), 300);
  return { ok: ok };
});

/* 手动「下载并安装」：notify 模式下也能一条龙走完
   查 → 验签 → 下载 → 逐文件校验 → 退出时替换 */
ipcMain.handle('update:install', async (e) => {
  if (!updateSenderOk(e)) return { ok: false, reason: 'bad-sender' };
  if (!updater) return { ok: false, reason: 'no-updater' };
  const r = await updater.check({ force: true, stage: true });
  if (!r || !r.ok || r.state !== 'staged') return r || { ok: false, reason: 'unknown' };
  const ok = updater.applyOnQuit();
  if (ok) setTimeout(() => app.quit(), 400);
  return { ok: ok, state: ok ? 'installing' : 'apply-failed', version: r.version };
});

ipcMain.handle('update:rollback', async (e) => {
  if (!updateSenderOk(e)) return { ok: false, reason: 'bad-sender' };
  if (!updater) return { ok: false, reason: 'no-updater' };
  const r = updater.rollback();
  if (r.ok) setTimeout(() => app.quit(), 300);
  return r;
});

/* ---------------- 答题设置 / 全局快捷键 ---------------- */

/* 只把「答题怎么做」交给扩展；API Key 那些留在桌宠自己这儿 */
function answerCfg(cfg) {
  return {
    autoFill: cfg.autoFill !== false,
    autoPage: !!cfg.autoPage,
    pageLimit: Number(cfg.pageLimit) || 30,
    hideWithBridge: cfg.hideWithBridge !== false,
    shotMode: !!cfg.shotMode,
    visionModel: String(cfg.visionModel || ''),
    visionBaseUrl: String(cfg.visionBaseUrl || ''),
    visionApiKey: String(cfg.visionApiKey || '')
  };
}

/* 推给扩展：失败也不吵，等桥连上会自动补一次 */
async function pushAnswerConfig(cfg) {
  if (!bridge.connected) return { ok: false, error: 'offline' };
  try {
    return await bridge.send('config', answerCfg(cfg), 8000);
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

let answerHotkey = '';

/* 在任何软件里按下都能让浏览器开始答题；扩展不在就直说 */
function onAnswerHotkey() {
  if (!bridge.connected) {
    send({ type: 'say', text: '浏览器还没连上，先把扩展打开', ms: 4200 });
    return;
  }
  // 统一走渲染层那条流程：思考态、过程播报、超时保险都在 pet.js 里
  send({ type: 'solve' });
}

/* 换键：先撤旧的再注册新的；被别人占用就返回 ok:false，由调用方决定怎么提示 */
function registerAnswerHotkey(accel) {
  if (answerHotkey) {
    try { globalShortcut.unregister(answerHotkey); } catch (e) {}
    answerHotkey = '';
  }

  const a = String(accel || '').trim();
  if (!a) return { ok: true, accel: '' };

  let ok = false;
  try { ok = globalShortcut.register(a, onAnswerHotkey); } catch (e) { ok = false; }
  if (ok) answerHotkey = a;
  return { ok: ok, accel: a };
}

/* 启动时把存下来的键装回去；如果被占用，退回默认键，设置页才不会显示一个假的 */
function initAnswerHotkey() {
  const c = loadConfig();
  const want = c.answerHotkey == null ? DEFAULT_CONFIG.answerHotkey : String(c.answerHotkey);
  const first = registerAnswerHotkey(want);
  if (first.ok) return first;

  if (want && want !== DEFAULT_CONFIG.answerHotkey) {
    const second = registerAnswerHotkey(DEFAULT_CONFIG.answerHotkey);
    if (second.ok) {
      try { saveConfig(Object.assign({}, c, { answerHotkey: DEFAULT_CONFIG.answerHotkey })); } catch (e) {}
      return second;
    }
  }
  return first;
}

/* 桌宠被藏起来时，气泡和绿勾都看不见，用系统通知兜个底。
   只报「一页/整卷的最终结果」，过程里的 read/filling 不打扰。 */
function notifyAnswerResult(r) {
  if (!r || r.stage) return;
  if (!win || win.isDestroyed() || win.isVisible()) return;

  let title = '答题完成';
  let body = '';
  if (r.chain === 'done') {
    title = '整份做完了';
    body = r.message || `共 ${r.pages || 0} 页 / ${r.total || 0} 题`;
  } else if (r.chain === 'warn' || r.chain === 'error') {
    title = '连续做题先停了';
    body = r.message || '';
  } else if (r.ok) {
    body = r.code ? '代码写进去了' : r.filled ? `已填 ${r.filled} 题` : `答完 ${r.answered || 0} 题`;
  } else {
    title = '答题没成功';
    body = r.reason === 'no-question' ? '这页没认出题目' : (r.error || '再试一次');
  }
  if (!body) return;

  try {
    const n = new Notification({ title, body: String(body).slice(0, 120) });
    n.on('click', () => { if (win && !win.isDestroyed()) win.show(); });
    n.show();
  } catch (e) {}
}

/* ---------------- 设置窗口 ---------------- */

let settingsWin = null;

function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show();
    settingsWin.focus();
    return;
  }

  // 设置项变多了：默认高一点，小屏幕就贴着工作区留边，内容自己滚
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const H = Math.min(990, Math.max(560, area.height - 40));

  settingsWin = new BrowserWindow({
    width: 480,
    height: H,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  settingsWin.setMenuBarVisibility(false);
  settingsWin.loadFile(path.join(__dirname, 'renderer', 'settings.html'));
  settingsWin.once('ready-to-show', () => settingsWin.show());
  settingsWin.on('closed', () => { settingsWin = null; });
}

function closeSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.close();
  settingsWin = null;
}

/* ---------------- 独立衣橱 ---------------- */
let wardrobeShowTimer = null;
/* 等渲染层说「样式和内容都摆好了」再显示，避免先看到一版没样式的界面再跳成正式版 */
function revealWardrobe() {
  if (wardrobeShowTimer) { clearTimeout(wardrobeShowTimer); wardrobeShowTimer = null; }
  if (wardrobeWin && !wardrobeWin.isDestroyed() && !wardrobeWin.isVisible()) {
    wardrobeWin.show();
    wardrobeWin.focus();
  }
}
function openWardrobe() {
  if (wardrobeWin && !wardrobeWin.isDestroyed()) { wardrobeWin.show(); wardrobeWin.focus(); return; }
  const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  /* 800×660：云端来信的云冠要占掉顶上一圈（约 60~80px），
     760×620 的时候右侧推荐格子只剩一行半，看着像被挤扁了。 */
  const width = Math.min(800, a.width - 24), height = Math.min(660, a.height - 24);
  wardrobeWin = new BrowserWindow({width,height,x:Math.round(a.x+(a.width-width)/2),y:Math.round(a.y+(a.height-height)/2),
    frame:false,transparent:true,backgroundColor:'#00000000',hasShadow:false,resizable:true,minWidth:480,minHeight:420,
    alwaysOnTop:true,show:false,webPreferences:{preload:path.join(__dirname,'preload.js'),contextIsolation:true,nodeIntegration:false}});
  wardrobeWin.loadFile(path.join(__dirname,'renderer','wardrobe.html'));
  /* 2.5 秒兜底：渲染层万一报错，也不能让窗口一直不出现 */
  wardrobeShowTimer = setTimeout(revealWardrobe, 2500);
  wardrobeWin.on('closed',()=>{ if(wardrobeShowTimer){clearTimeout(wardrobeShowTimer);wardrobeShowTimer=null;} wardrobeWin=null;});
}
ipcMain.on('wardrobe:open',openWardrobe);
ipcMain.on('wardrobe:ready',(e)=>{if(wardrobeWin && e.sender===wardrobeWin.webContents)revealWardrobe();});
ipcMain.on('wardrobe:close',e=>{if(wardrobeWin && e.sender===wardrobeWin.webContents)wardrobeWin.close();});
/* 衣橱是 shadow DOM，CSS 的 -webkit-app-region: drag 在影子树里不生效，
   跟随其它窗口一样走主进程跟随式拖动。 */
ipcMain.on('wardrobe:dragStart',()=>startFollow(wardrobeWin));
ipcMain.on('wardrobe:dragEnd',()=>stopFollow());
ipcMain.on('wardrobe:perform',(e,id)=>{if(wardrobeWin && e.sender===wardrobeWin.webContents && win && typeof id==='string' && id.length<30)win.webContents.send('pet:cmd',{type:'perform',id});});
ipcMain.on('wardrobe:changed',(e,data)=>{if(wardrobeWin && e.sender===wardrobeWin.webContents && win)win.webContents.send('wardrobe:changed',data);});

/* ---------------- 番茄钟窗口 ---------------- */

function openPomo() {
  if (pomoWin && !pomoWin.isDestroyed()) {
    if (pomoWin.isMinimized()) pomoWin.restore();
    pomoWin.show();
    pomoWin.focus();
    return;
  }

  const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const W = 440;
  const H = Math.min(700, a.height - 60);

  pomoWin = new BrowserWindow({
    width: W,
    height: H,
    x: Math.round(a.x + a.width - W - 24),
    y: Math.round(a.y + 24),
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  pomoWin.setAlwaysOnTop(true);
  pomoWin.setMenuBarVisibility(false);
  pomoWin.loadFile(path.join(__dirname, 'renderer', 'pomo.html'));

  pomoWin.once('ready-to-show', () => pomoWin.show());
  pomoWin.on('closed', () => { pomoWin = null; });
}

function closePomo() {
  if (pomoWin && !pomoWin.isDestroyed()) pomoWin.close();
  pomoWin = null;
}

/* ---------------- 待办与提醒窗口 ---------------- */

function openTodo() {
  if (todoWin && !todoWin.isDestroyed()) {
    if (todoWin.isMinimized()) todoWin.restore();
    todoWin.show();
    todoWin.focus();
    return;
  }

  const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const W = 420;
  const H = Math.min(566, a.height - 60);

  todoWin = new BrowserWindow({
    width: W,
    height: H,
    x: Math.round(a.x + a.width - W - 24),
    y: Math.round(a.y + 24),
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  todoWin.setAlwaysOnTop(true);
  todoWin.setMenuBarVisibility(false);
  todoWin.loadFile(path.join(__dirname, 'renderer', 'todo.html'));

  todoWin.once('ready-to-show', () => todoWin.show());
  todoWin.on('closed', () => { todoWin = null; });
}

function closeTodo() {
  if (todoWin && !todoWin.isDestroyed()) todoWin.close();
  todoWin = null;
}

ipcMain.on('todo:open', () => openTodo());
ipcMain.on('todo:close', () => closeTodo());
ipcMain.on('todo:dragStart', () => startFollow(todoWin));
ipcMain.on('todo:dragEnd', () => stopFollow());

/* ---------------- 饮食助手 ---------------- */

let dietEngine = null;

function saveDiet() {
  if (!dietEngine) return;
  try {
    const target = path.join(app.getPath('userData'), 'diet-state.json');
    fs.writeFileSync(target + '.tmp', JSON.stringify(dietEngine.data));
    fs.renameSync(target + '.tmp', target);
  } catch (e) {}
}

function broadcastDiet() {
  if (!dietEngine) return;
  const data = dietEngine.get();
  if (dietWin && !dietWin.isDestroyed()) dietWin.webContents.send('diet:state', data);
}

function initDiet() {
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'diet-state.json'), 'utf8'));
  } catch (_) {}
  dietEngine = new DietEngine(saved);

  let ready = false;
  setTimeout(() => { ready = true; }, 4000);   // 等窗口加载好，别一启动就弹
  setInterval(() => {
    if (!ready || !dietEngine) return;
    let due = [];
    try {
      due = dietEngine.dueDietReminders();
    } catch (e) {
      return;
    }
    if (!due.length) return;
    saveDiet();
    // 复用现有提醒通道：系统通知 + 桌宠走过来留便签
    due.forEach((r) =>
      fireReminder({
        id: 'diet-' + Date.now() + '-' + r.kind,
        title: r.title,
        line: r.title,          // 便签上显示这句话，不是「到点啦」
        dueAt: Date.now(),
        missed: false
      })
    );
  }, 60000);
}

function openDiet() {
  if (dietWin && !dietWin.isDestroyed()) {
    if (dietWin.isMinimized()) dietWin.restore();
    dietWin.show();
    dietWin.focus();
    return;
  }

  const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const W = 420;
  const H = Math.min(620, a.height - 60);

  dietWin = new BrowserWindow({
    width: W,
    height: H,
    x: Math.round(a.x + a.width - W - 24),
    y: Math.round(a.y + 24),
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  dietWin.setAlwaysOnTop(true);
  dietWin.setMenuBarVisibility(false);
  dietWin.loadFile(path.join(__dirname, 'renderer', 'diet.html'));

  dietWin.once('ready-to-show', () => dietWin.show());
  dietWin.on('closed', () => { dietWin = null; });
}

function closeDiet() {
  if (dietWin && !dietWin.isDestroyed()) dietWin.close();
  dietWin = null;
}

/* ---------------- 首次运行向导 ----------------
 * 只做一件事：把「我在哪、右键有什么、快捷键、数据在哪、两个开关」
 * 讲完就退场。窗口独立、无边框、居中，不依赖主窗口是否可见。 */

function openWelcome() {
  if (welcomeWin && !welcomeWin.isDestroyed()) {
    if (welcomeWin.isMinimized()) welcomeWin.restore();
    welcomeWin.show();
    welcomeWin.focus();
    return;
  }

  welcomeWin = new BrowserWindow({
    width: 600,
    height: 470,
    center: true,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  welcomeWin.setAlwaysOnTop(true, 'floating');
  welcomeWin.setMenuBarVisibility(false);
  welcomeWin.loadFile(path.join(__dirname, 'renderer', 'welcome.html'));

  welcomeWin.once('ready-to-show', () => {
    if (welcomeWin && !welcomeWin.isDestroyed()) welcomeWin.show();
  });
  welcomeWin.on('closed', () => { welcomeWin = null; });
}

function closeWelcome() {
  if (welcomeWin && !welcomeWin.isDestroyed()) welcomeWin.close();
  welcomeWin = null;
}

/* 向导结束时把两个开关落地：开机自启写系统，更新方式写配置。
   用户点「跳过」也走这里，只是用的是默认勾选值。 */
ipcMain.handle('welcome:done', (e, payload) => {
  if (!welcomeWin || e.sender !== welcomeWin.webContents) return { ok: false };
  const p = payload && typeof payload === 'object' ? payload : {};
  const cfg = loadConfig();
  let applied = null;

  if (typeof p.autoStart === 'boolean') {
    try { applied = applyAutoStart(p.autoStart); } catch (err) { applied = false; }
    cfg.peerAutoStart = applied === true;
  }
  if (typeof p.updateMode === 'string') {
    cfg.peerUpdateMode = ['auto', 'notify', 'off'].includes(p.updateMode) ? p.updateMode : cfg.peerUpdateMode;
  }
  saveConfig(cfg);

  if (updater) {
    try { updater.reschedule(); } catch (err) {}
  }
  broadcastAppearance(cfg);
  closeWelcome();
  return { ok: true, autoStart: cfg.peerAutoStart, updateMode: cfg.peerUpdateMode };
});

ipcMain.on('welcome:open', () => openWelcome());
ipcMain.on('welcome:close', () => closeWelcome());
ipcMain.on('welcome:dragStart', () => startFollow(welcomeWin));
ipcMain.on('welcome:dragEnd', () => stopFollow());

/* 模型只负责「这是什么、多少克、标签写了什么」，热量一律回本地算 */
const DIET_SYS = `你是饮食记录解析器。用户会用一句话说吃了什么，你只输出 JSON，不要解释。

格式：
{"slot":"breakfast|lunch|dinner|snack","kcalGiven":0,"items":[{
  "name":"食物名","grams":0,"basis":"label|estimate",
  "structure":[{"part":"米饭","count":"一碗","grams":200}],
  "per100":{"kcal":0,"protein":0,"fat":0,"carb":0,"fiber":0},
  "ingredients":"配料表原文","confidence":0,"uncertain":["说不准的地方"]
}]}

规则：
1. name 用中文常用名（米饭、番茄炒蛋、鸡腿），不用品牌名；主食和菜分开列
2. grams 按中国常见份量估：一碗米饭 200g、一碗面 450g、一盘炒菜 250g、一个鸡蛋 50g、
   一杯牛奶 250g、一个苹果 200g、一根香蕉 120g、一杯奶茶 500g
3. 用户说了份量（半碗、两个、小份）就按他说的换算
4. 复合名整串保留：「草莓牛奶」不是草莓 + 牛奶，「蛋白粉」不是蛋白，
   「咖喱面包鸡」是一道菜，不是面包 + 咖喱鸡，「牛肉三明治」不是牛肉 + 三明治
5. 用户没说份量、又不是家常菜时，给 per100（每 100g 的能量、蛋白、脂肪、碳水），
   basis 写 "estimate"；不要输出整餐总热量
6. 用户直接说了整餐热量（「这顿 200 大卡」）时，填 kcalGiven，不要改 grams
7. 认不出是什么就写进 uncertain，confidence 给 0.3，宁可不列也不要编`;

function parseJsonLoose(text) {
  let s = String(text || '').trim();
  s = s.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) throw Error('模型没按格式回');
  return JSON.parse(s.slice(a, b + 1));
}

async function askDietModel(text, fallbackSlot) {
  const cfg = loadConfig();
  if (!cfg.apiKey) throw Error('还没配 API Key');
  const base = String(cfg.baseUrl || '').replace(/\/+$/, '');
  const url = /\/chat\/completions$/i.test(base) ? base : base + '/chat/completions';

  const res = await fetch(url, {
    method: 'POST',
    signal: AbortSignal.timeout(30000),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.apiKey },
    body: JSON.stringify({
      model: cfg.model,
      temperature: 0,
      messages: [
        { role: 'system', content: DIET_SYS },
        { role: 'user', content: String(text).slice(0, 300) }
      ]
    })
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = (json && json.error && (json.error.message || json.error.type)) || 'HTTP ' + res.status;
    throw Error(String(msg).slice(0, 120));
  }
  const content = json && json.choices && json.choices[0] && json.choices[0].message
    ? json.choices[0].message.content
    : '';
  const obj = parseJsonLoose(content);
  const given = Math.round(Number(obj.kcalGiven) || 0);
  return {
    slot: ['breakfast', 'lunch', 'dinner', 'snack'].includes(obj.slot) ? obj.slot : fallbackSlot,
    items: normalizeItems(obj.items),
    kcalGiven: given > 0 && given < 20000 ? given : 0
  };
}

ipcMain.handle('diet:command', (e, action, arg) => {
  const fromDiet = dietWin && !dietWin.isDestroyed() && e.sender === dietWin.webContents;
  const fromSettings = settingsWin && !settingsWin.isDestroyed() && e.sender === settingsWin.webContents;
  if (!fromDiet && !fromSettings) throw Error('窗口不可用');
  if (!dietEngine) initDiet();
  const result = dietEngine.command(action, arg);
  saveDiet();
  broadcastDiet();
  return result;
});

ipcMain.handle('diet:analyze', async (e, payload) => {
  if (!dietWin || e.sender !== dietWin.webContents) return { ok: false, error: '窗口不可用' };
  if (!dietEngine) initDiet();

  const text = String((payload && payload.text) || '').trim();
  const image = typeof (payload && payload.image) === 'string' && /^data:image\//i.test(payload.image)
    ? payload.image
    : '';
  if (!text && !image) return { ok: false, error: '说一句或粘张照片' };

  const local = text ? parseMeal(text) : { slot: '', items: [], hit: false, kcal: 0, unexplained: false };
  /* needsModel：本地只拼出个大概（比如「草莓牛奶」），得让模型整体看一眼
     unexplained：句子里还有没认出来的东西（「咖喱面包鸡」+「冬阴功汤」）。
     只要命中这一条就必须问模型 —— 否则认出一个「两碗米饭」就直接入账，
     剩下的菜被静默丢掉，表现就是「句子一长就降智」。 */
  const needsModel = local.items.some((i) => i.needsModel);
  const solid = local.items.filter((i) => !i.assumed && !i.needsModel);
  let items = local.items;
  let slot = local.slot;
  let source = 'text';
  let kcalGiven = local.kcal || 0;

  // 1) 有图：先让视觉模型认，认出多少算多少
  if (image) {
    try {
      const v = await analyzePhoto({ image, hint: text, cfg: loadConfig() });
      items = v.items;
      slot = v.slot || local.slot || 'lunch';
      source = text ? 'photo+text' : 'photo';
      if (v.kcalGiven) kcalGiven = v.kcalGiven;
    } catch (err) {
      // 图没认出来但有文字：退回文字那条路，不让用户白等
      if (!local.items.length) return { ok: false, error: String((err && err.message) || err).slice(0, 120) };
    }
  }

  // 2) 没图（或图失败但文字在）：本地能拼出「带份量」的结果就直接用，否则问文本模型
  if (!items.length || (source === 'text' && (needsModel || local.unexplained || !local.hit || !solid.length) && dietEngine.data.settings.useModel)) {
    if (dietEngine.data.settings.useModel) {
      try {
        const ai = await askDietModel(text, local.slot || slot || 'lunch');
        if (ai.items.length) {
          items = ai.items;
          slot = ai.slot || slot;
          source = 'text+model';
          if (ai.kcalGiven) kcalGiven = ai.kcalGiven;
        }
      } catch (err) {
        if (!items.length) {
          return { ok: false, error: String((err && err.message) || err).slice(0, 100) };
        }
      }
    }
  }

  if (!items.length) {
    return { ok: false, error: '没认出吃了什么。试试「一碗米饭、番茄炒蛋、一个鸡腿」' };
  }

  try {
    const meal = dietEngine.addMeal({ slot: slot || 'lunch', items, source, hint: text, kcalOverride: kcalGiven });
    saveDiet();
    broadcastDiet();
    const s = dietEngine.summary();
    const names = meal.items.map((i) => i.name).join('、');
    const left = s.energy.delta;
    const tail = left >= 0 ? `今天还剩 ${left}` : `今天超了 ${-left}`;
    const typed = meal.override ? `（按你说的 ${meal.override} 大卡记的）` : '';
    /* 还是本地解析的结果，而且句子里有成串没认出来的字：明说一句，
       别让用户以为整句都记上了。 */
    const partial = source === 'text' && local.unexplained ? '（有部分没认出来，可以补一句）' : '';
    return {
      ok: true,
      mealId: meal.id,
      reply: `记下了：${names}，约 ${meal.totals.kcal} kcal${typed}。${tail}${partial}`
    };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err).slice(0, 120) };
  }
});

ipcMain.on('diet:open', (e) => {
  if (win && e.sender === win.webContents) openDiet();
});
ipcMain.on('diet:close', () => closeDiet());
ipcMain.on('diet:dragStart', () => startFollow(dietWin));
ipcMain.on('diet:dragEnd', () => stopFollow());

/* ---------------- 提醒触发与桌面便签 ---------------- */

const NOTE_W = 260;
const NOTE_H = 172;
const NOTE_GAP = 18;
const notes = new Map();          // reminderId -> BrowserWindow
let noteSeq = 0;

function petRect() {
  if (win && !win.isDestroyed()) {
    const b = win.getBounds();
    return {
      x: b.x + PET_BOX.left,
      y: b.y + PET_BOX.top,
      w: PET_BOX.right - PET_BOX.left,
      h: PET_BOX.bottom - PET_BOX.top
    };
  }
  const a = screen.getPrimaryDisplay().workArea;
  return { x: a.x + a.width - 120, y: a.y + a.height - 120, w: 75, h: 78 };
}

/* 脚底中点在屏幕上的位置。只跟窗口位置有关，跟穿搭无关 ——
   petRect() 用的是 PET_BOX，会随帽子和手持道具左右抖，远端会跟着抖。
   用 b.y + b.height 而不是 b.y + 393：表演舞台扩高只改 y/height，底边不动。 */
function petAnchor() {
  if (!win || win.isDestroyed()) return null;
  const b = win.getBounds();
  return {
    x: b.x + (CSS_BOT_X + CSS_BOT_W / 2) * ZOOM,                  // 487.5
    y: b.y + b.height - (WIN_H - (CSS_BOT_Y + CSS_BOT_H) * ZOOM),  // b.y + b.height - 127
    w: CSS_BOT_W * ZOOM,   // 75
    h: CSS_BOT_H * ZOOM    // 78
  };
}

function clampBox(x, y, w, h) {
  const d = screen.getDisplayNearestPoint({ x: Math.round(x + w / 2), y: Math.round(y + h / 2) });
  const a = d.workArea;
  const M = 6;
  return {
    x: Math.min(Math.max(x, a.x + M), a.x + a.width - w - M),
    y: Math.min(Math.max(y, a.y + M), a.y + a.height - h - M)
  };
}

/* 便签最终停在屏幕正中，机器人站在纸的内侧（靠屏幕中心那一侧） */
function landSpot(seq, side) {
  const p = petRect();
  const d = screen.getDisplayNearestPoint({ x: Math.round(p.x + p.w / 2), y: Math.round(p.y + p.h / 2) });
  const a = d.workArea;
  const off = (seq % 3) * 26;
  let nx = Math.round(a.x + a.width / 2 - NOTE_W / 2) + off;
  let ny = Math.round(a.y + a.height / 2 - NOTE_H / 2) + off;
  const c = clampBox(nx, ny, NOTE_W, NOTE_H);
  nx = c.x;
  ny = c.y;

  const petX = side === 'right' ? nx - NOTE_GAP - p.w : nx + NOTE_W + NOTE_GAP;
  const petY = ny + Math.round((NOTE_H - p.h) / 2);
  return { noteX: nx, noteY: ny, petX, petY, side };
}

/* 抓住它的站位：纸整张藏在最近的侧边外，机器人站在纸的内侧，伸手够得到 */
function grabSpot(side, p) {
  const d = screen.getDisplayNearestPoint({ x: Math.round(p.x + p.w / 2), y: Math.round(p.y + p.h / 2) });
  const a = d.workArea;
  const M = 14;
  const noteX = side === 'right' ? a.x + a.width + M : a.x - NOTE_W - M;
  const noteY = Math.min(
    Math.max(p.y + Math.round((p.h - NOTE_H) / 2), a.y + 6),
    a.y + a.height - NOTE_H - 6
  );
  const petX = side === 'right' ? noteX - NOTE_GAP - p.w : noteX + NOTE_W + NOTE_GAP;
  const petY = noteY + Math.round((NOTE_H - p.h) / 2);
  return { noteX, noteY, petX, petY };
}

function fmtClock(ts) {
  const d = new Date(ts);
  const now = new Date();
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (d.toDateString() === now.toDateString()) return '今天 ' + hm;
  return `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
}

function createNoteWin(r) {
  return new Promise((resolve) => {
    const old = notes.get(r.id);
    if (old && !old.isDestroyed()) old.close();

    const p = petRect();
    const w = new BrowserWindow({
      width: NOTE_W,
      height: NOTE_H,
      x: Math.round(p.x + NOTE_GAP),
      y: Math.round(p.y),
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false
      }
    });

    notes.set(r.id, w);

    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve(w);
    };

    w.webContents.once('did-finish-load', () => {
      try {
        w.webContents.send('note:data', {
          id: r.id,
          title: r.title,
          sub: r.sub || '',
          kind: r.kind || 'reminder',
          dueAt: r.dueAt,
          late: r.late || 0,
          missed: !!r.missed
        });
      } catch (e) {}
      done();
    });

    w.on('closed', () => { notes.delete(r.id); });
    w.loadFile(path.join(__dirname, 'renderer', 'note.html'));
    setTimeout(done, 2500);   // 页面迟迟没加载完也别把队列卡死
  });
}

function closeNote(id) {
  const w = notes.get(id);
  if (w && !w.isDestroyed()) w.close();
  notes.delete(id);
}

function noteIdOf(sender) {
  for (const [id, w] of notes) {
    if (w && !w.isDestroyed() && w.webContents === sender) return id;
  }
  return null;
}

function waitMs(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function tween(ms, fn, step = 16) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const timer = setInterval(() => {
      const p = Math.min(1, (Date.now() - t0) / ms);
      try { fn(p); } catch (e) {}
      if (p >= 1) {
        clearInterval(timer);
        resolve();
      }
    }, step);
  });
}

const easeInOut = (p) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);

/* 提醒和晚间汇总共用一条便签，说话用同一句 */
const lineOf = (r) => r.line || '到点啦，放这儿了';

function placeNoteNow(r) {
  const p = petRect();
  const d = screen.getDisplayNearestPoint({ x: Math.round(p.x + p.w / 2), y: Math.round(p.y + p.h / 2) });
  const side = p.x + p.w / 2 > d.workArea.x + d.workArea.width / 2 ? 'right' : 'left';
  const to = landSpot(noteSeq++, side);
  send({ type: 'prepWalk' });   // 顺手把聊天/装扮面板收起来，别压着便签
  createNoteWin(r).then((w) => {
    if (!w || w.isDestroyed()) return;
    moveWindow(w, to.noteX, to.noteY, NOTE_W, NOTE_H);
    w.setOpacity(1);
    w.showInactive();
    send({ type: 'say', text: lineOf(r), ms: 7000 });
  });
}

/* 拖便签的整个过程可以被用户打断：拖便签 / 拖机器人都会置这个标记 */
let ceremonyAbort = '';

async function walkHome(from) {
  if (!win || win.isDestroyed()) return;
  const cur = petRect();
  const dist = Math.hypot(cur.x - from.x, cur.y - from.y);
  if (dist < 24) return;

  // 回去也跳，不平移
  const hops = Math.max(2, Math.min(4, Math.round(dist / 200)));
  const dx = (from.x - cur.x) / hops;
  const dy = (from.y - cur.y) / hops;
  let cx = cur.x;
  let cy = cur.y;

  for (let i = 0; i < hops; i++) {
    if (!win || win.isDestroyed() || followTimer) return;
    const sx = cx;
    const sy = cy;

    await tween(60, (q) => {
      if (followTimer) return;
      moveWindow(win, sx - PET_BOX.left, sy + 4 * q - PET_BOX.top, WIN_W, WIN_H);
    });
    if (followTimer) return;

    send({ type: 'hop' });
    const tx = sx + dx;
    const ty = sy + dy;
    const sy0 = sy + 4;
    await tween(380, (q) => {
      if (followTimer) return;
      moveWindow(
        win,
        sx + (tx - sx) * q - PET_BOX.left,
        sy0 + (ty - sy0) * q - Math.sin(q * Math.PI) * 26 - PET_BOX.top,
        WIN_W,
        WIN_H
      );
    });
    if (followTimer) return;

    cx = tx;
    cy = ty;
    moveWindow(win, cx - PET_BOX.left, cy - PET_BOX.top, WIN_W, WIN_H);
    await waitMs(110);
  }
}

async function abortCeremony(note, to, home, why) {
  // 被用户打断时，别把「使劲」的样子留在脸上
  send({ type: 'pull', dir: '' });
  send({ type: 'mood', name: '' });
  // 用户抓着便签：别把纸抢回去；否则把它放到该在的位置
  if (why !== 'note' && note && !note.isDestroyed()) {
    moveWindow(note, to.noteX, to.noteY, NOTE_W, NOTE_H);
    note.setOpacity(1);
  }
  await walkHome(home);
}

async function runCeremony(r) {
  stage?.restore('ceremony');            // 颁奖要整窗移动，先把舞台收回去
  const p = petRect();
  const d0 = screen.getDisplayNearestPoint({ x: Math.round(p.x + p.w / 2), y: Math.round(p.y + p.h / 2) });
  const a = d0.workArea;

  // 纸从机器人偏的那一侧的边缘拉出来：机器人偏右 → 纸在右边，机器人站在纸的左边
  const side = p.x + p.w / 2 > a.x + a.width / 2 ? 'right' : 'left';
  const to = landSpot(noteSeq++, side);
  const grab = grabSpot(side, p);

  const hidden = !win || win.isDestroyed() || !win.isVisible();
  if (hidden || followTimer || notes.size > 4 || process.env.PET_NO_WALK) {
    const only = await createNoteWin(r);
    if (!only || only.isDestroyed()) return;
    moveWindow(only, to.noteX, to.noteY, NOTE_W, NOTE_H);
    only.setOpacity(1);
    only.showInactive();
    if (!hidden) send({ type: 'say', text: lineOf(r), ms: 7000 });
    return;
  }

  ceremonyAbort = '';
  send({ type: 'prepWalk' });
  await waitMs(120);
  if (win && !win.isDestroyed() && win.isVisible()) win.moveTop();

  let note = null;

  const placePet = (px, py) => {
    if (win && !win.isDestroyed()) moveWindow(win, px - PET_BOX.left, py - PET_BOX.top, WIN_W, WIN_H);
  };
  const noteAt = (px, py) => ({
    x: side === 'right' ? px + p.w + NOTE_GAP : px - NOTE_W - NOTE_GAP,
    y: py + (p.h - NOTE_H) / 2
  });
  const placeBoth = (px, py) => {
    placePet(px, py);
    if (!note || note.isDestroyed()) return;
    const q = noteAt(px, py);
    moveWindow(note, q.x, q.y, NOTE_W, NOTE_H);
  };

  // 一跳一跳地移动；placeFn 决定只动机器人还是连纸一起动
  async function hop(placeFn, from, dest, hops) {
    const dx = (dest.x - from.x) / hops;
    const dy = (dest.y - from.y) / hops;
    let cx = from.x;
    let cy = from.y;
    for (let i = 0; i < hops; i++) {
      if (ceremonyAbort) return false;
      const sx = cx;
      const sy = cy;
      await tween(60, (q) => {
        if (ceremonyAbort) return;
        placeFn(sx, sy + 4 * q);
      });
      if (ceremonyAbort) return false;

      send({ type: 'hop' });
      const tx = sx + dx;
      const ty = sy + dy;
      const sy0 = sy + 4;
      await tween(400, (q) => {
        if (ceremonyAbort) return;
        placeFn(sx + (tx - sx) * q, sy0 + (ty - sy0) * q - Math.sin(q * Math.PI) * 30);
      });
      if (ceremonyAbort) return false;

      cx = tx;
      cy = ty;
      placeFn(cx, cy);
      await waitMs(120);
    }
    return true;
  }

  // ① 先站到纸的内侧（默认在右下角的话，原地就是对的）
  const approach = Math.hypot(grab.petX - p.x, grab.petY - p.y);
  if (approach > 16) {
    const n = Math.max(2, Math.min(3, Math.round(approach / 220)));
    const ok = await hop(placePet, { x: p.x, y: p.y }, { x: grab.petX, y: grab.petY }, n);
    if (!ok) return walkHome(p);
  }

  // ② 纸整张建在屏幕外，从这一刻起和机器人刚性相连
  note = await createNoteWin(r);
  if (!note || note.isDestroyed()) return walkHome(p);
  moveWindow(note, grab.noteX, grab.noteY, NOTE_W, NOTE_H);
  note.setOpacity(1);
  note.showInactive();
  if (win && !win.isDestroyed() && win.isVisible()) win.moveTop();
  if (process.env.WALK_SHOT) {
    try { console.log('NOTE_START=x' + note.getBounds().x + ' w' + note.getBounds().width); } catch (e) {}
  }

  send({ type: 'mood', name: 'strain' });

  // ③ 一段一段往外拽：每段都是「先倾过去 → 使劲拉 → 回正喘口气」
  const SLIP = 7;
  const TUGS = 3;
  const dir = side === 'right' ? -1 : 1;
  const lean = side === 'right' ? 'left' : 'right';
  const targetNoteX = side === 'right' ? a.x + a.width - NOTE_W - 6 : a.x + 6;
  const total = Math.abs(grab.noteX - targetNoteX);
  const chunk = (total + SLIP * (TUGS - 1)) / TUGS;

  let cx = grab.petX;
  let cy = grab.petY;

  for (let i = 0; i < TUGS; i++) {
    if (ceremonyAbort) break;
    const from = cx;

    // 先倾过去，站稳了再使劲
    send({ type: 'pull', dir: lean });
    await waitMs(200);
    if (ceremonyAbort) break;

    await tween(380, (q) => {
      if (ceremonyAbort) return;
      const e = 1 - Math.pow(1 - q, 2);
      placeBoth(from + dir * chunk * e, cy);
    });
    if (ceremonyAbort) break;
    cx = from + dir * chunk;

    // 这一段到位，回正、松劲
    send({ type: 'pull', dir: '' });
    await waitMs(240);
    if (process.env.WALK_SHOT) {
      try { console.log('TUG_DONE=' + i + ' x=' + note.getBounds().x); } catch (e) {}
    }

    // 松一点往回滑，下一把才拽得动
    if (i < TUGS - 1) {
      const f2 = cx;
      await tween(120, (q) => {
        if (ceremonyAbort) return;
        placeBoth(f2 - dir * SLIP * q, cy);
      });
      if (ceremonyAbort) break;
      cx = f2 - dir * SLIP;
      await waitMs(110);
    }
  }
  if (ceremonyAbort) return abortCeremony(note, to, p, ceremonyAbort);

  // 最后对齐到「整张都露出来」
  const finalPetX = side === 'right'
    ? targetNoteX - NOTE_GAP - p.w
    : targetNoteX + NOTE_W + NOTE_GAP;
  await tween(160, (q) => {
    if (ceremonyAbort) return;
    placeBoth(cx + (finalPetX - cx) * q, cy);
  });
  cx = finalPetX;
  placeBoth(cx, cy);

  if (process.env.WALK_SHOT) {
    try {
      console.log('PULL_DONE=' + JSON.stringify({
        note: note.getBounds(),
        pet: petRect(),
        workArea: { left: a.x, right: a.x + a.width },
        fullyVisible: note.getBounds().x >= a.x && note.getBounds().x + NOTE_W <= a.x + a.width
      }));
    } catch (e) {}
  }

  // 完整露出来，停半秒，劲一松
  await waitMs(500);
  send({ type: 'pull', dir: '' });
  send({ type: 'mood', name: '' });
  await waitMs(140);

  // ④ 一起跳到屏幕正中
  const dist = Math.hypot(to.petX - cx, to.petY - cy);
  const hops = Math.max(3, Math.min(5, Math.round(dist / 200)));
  const okCarry = await hop(placeBoth, { x: cx, y: cy }, { x: to.petX, y: to.petY }, hops);
  if (!okCarry) return abortCeremony(note, to, p, ceremonyAbort);
  placeBoth(to.petX, to.petY);

  // ⑤ 原地多蹦几下
  for (let i = 0; i < 3; i++) {
    if (ceremonyAbort) break;
    send({ type: 'hop' });
    await tween(230, (q) => {
      if (ceremonyAbort) return;
      placePet(to.petX, to.petY - Math.sin(q * Math.PI) * 16);
    });
    placePet(to.petX, to.petY);
    await waitMs(70);
  }
  if (ceremonyAbort) return abortCeremony(note, to, p, ceremonyAbort);

  // ⑥ 放纸：轻轻沉一下
  await tween(160, (q) => {
    if (ceremonyAbort) return;
    moveWindow(note, to.noteX, to.noteY + Math.sin(q * Math.PI) * 5, NOTE_W, NOTE_H);
  });
  if (!ceremonyAbort) moveWindow(note, to.noteX, to.noteY, NOTE_W, NOTE_H);

  if (win && !win.isDestroyed() && win.isVisible()) win.moveTop();
  if (to.side === 'left') send({ type: 'bubbleSide', dir: 'right' });
  send({ type: 'say', text: lineOf(r), ms: 7000 });
  send({ type: 'hop' });

  await waitMs(1600);

  // ⑦ 自己跳回去，纸留在中心；全程不写 pet-window.json
  await walkHome(p);
  send({ type: 'bubbleSide', dir: '' });
}

const walkQueue = [];
let walking = false;

function enqueueWalk(r) {
  /* 朋友那边只知道「他这儿响了个提醒」，不知道内容 —— 标题不过网 */
  if (loadConfig().peerShareNotice !== false) peerSend({ action: 'notice' });
  walkQueue.push(r);
  if (!walking) pumpWalk();
}

async function pumpWalk() {
  walking = true;
  while (walkQueue.length) {
    const r = walkQueue.shift();
    try {
      await runCeremony(r);
    } catch (e) {
      console.error('reminder walk failed', e);
      placeNoteNow(r);
    }
    await waitMs(260);
  }
  walking = false;
}

/* 错过的攒一下再弹，别一次弹五条 */
let missedBatch = [];
let missedTimer = null;
function queueMissed(r) {
  missedBatch.push(r);
  clearTimeout(missedTimer);
  missedTimer = setTimeout(() => {
    if (!missedBatch.length) return;
    const body = missedBatch.length === 1
      ? `${missedBatch[0].title} · 原定 ${fmtClock(missedBatch[0].dueAt)}`
      : `有 ${missedBatch.length} 条提醒已经过了时间`;
    const n = new Notification({ title: '错过的提醒', body });
    n.on('click', () => openTodo());
    n.show();
    missedBatch = [];
  }, 600);
}

function fireReminder(r) {
  if (r.missed) {
    queueMissed(r);
    return;
  }

  const n = new Notification({
    title: '提醒',
    body: `${r.title} · ${fmtClock(r.dueAt)}`
  });
  n.on('click', () => openTodo());
  n.show();

  enqueueWalk(r);
}

/* 每晚 22:30：只报还没做完的，不念成绩 */
function fireDailyReview(info) {
  const sub = info.titles.slice(0, 3).join('、') + (info.count > 3 ? ` 等 ${info.count} 件` : '');
  const n = new Notification({
    title: `今天还剩 ${info.count} 件没做完`,
    body: sub
  });
  n.on('click', () => openTodo());
  n.show();

  enqueueWalk({
    id: 'daily-' + info.key,
    title: `今天还剩 ${info.count} 件`,
    sub,
    kind: 'review',
    line: `今天的待办还剩 ${info.count} 件，别忘了`,
    dueAt: Date.now(),
    late: 0
  });
}

ipcMain.on('note:done', (e, _id) => {
  const id = noteIdOf(e.sender);
  if (!id) return;
  focusEngine.command('reminderDone', { id });
  saveFocus();
  broadcastFocus();
  closeNote(id);
});

ipcMain.on('note:close', (e, _id) => {
  const id = noteIdOf(e.sender);
  if (!id) return;
  focusEngine.command('reminderDismiss', { id });
  saveFocus();
  broadcastFocus();
  closeNote(id);
});

ipcMain.on('note:snooze', (e, _id, min) => {
  const id = noteIdOf(e.sender);
  if (!id) return;
  focusEngine.command('reminderSnooze', { id, min });
  saveFocus();
  broadcastFocus();
  closeNote(id);
});

ipcMain.on('note:dragStart', (e) => {
  const id = noteIdOf(e.sender);
  const w = id ? notes.get(id) : null;
  if (!w || w.isDestroyed()) return;
  ceremonyAbort = 'note';               // 用户要自己挪这张纸，动画让位
  startFollow(w);
});

ipcMain.on('note:dragEnd', () => stopFollow());

/* ---------------- 渲染层通信 ---------------- */

/* 记录当前的穿透状态：拖动时反复调用 setIgnoreMouseEvents 会让 Windows
   重建分层窗口，指针捕获被打断，拖到一半就断——所以只在真的变化时才调 */
let ignoreState = true;
let petHoverOn = false;

ipcMain.on('pet:setInteractive', (e, on) => {
  if (!win || e.sender !== win.webContents) return;
  petHoverOn = !!on;
  petOutsideAt = 0;
  const ignore = !on;
  if (ignore === ignoreState) return;
  ignoreState = ignore;
  win.setIgnoreMouseEvents(ignore, { forward: true });
});

/* 渲染层当前的可点区域（含气泡、聊天/装扮面板）。只在诊断与「反向兜底」里用，
   不参与正常判定 —— 正常判定仍然走 mousemove，快得多。 */
ipcMain.on('pet:hit-rect', (e, r) => {
  if (!win || e.sender !== win.webContents) return;
  if (!r) { petHitRect = null; petHitRectAt = 0; return; }
  const left = Number(r.left), top = Number(r.top), right = Number(r.right), bottom = Number(r.bottom);
  if (![left, top, right, bottom].every(Number.isFinite)) return;
  if (right < left || bottom < top) return;
  petHitRect = { left, top, right, bottom };
  petHitRectAt = Date.now();
});

/* 拖动：主进程直接跟鼠标位置。
   渲染层的 e.screenX 会受页面 zoom 影响（我们用了 1.5），换算容易错，
   干脆完全不信任它——用系统光标坐标，窗口自己贴上去。 */
let followTimer = null;
let followTarget = null;
let followOffset = null;
let followSize = null;
let sideTick = 0;

function startFollow(target) {
  if (!target || target.isDestroyed()) return;
  const b = target.getBounds();
  const p = screen.getCursorScreenPoint();
  followTarget = target;
  followOffset = { x: p.x - b.x, y: p.y - b.y };
  // 拖动同样用固定尺寸，别让 setPosition 一点点把窗口撑大
  followSize = target === win
    ? { w: WIN_W, h: WIN_H }
    : [...notes.values()].includes(target)
      ? { w: NOTE_W, h: NOTE_H }
      : { w: b.width, h: b.height };
  if (followTimer) clearInterval(followTimer);
  followTimer = setInterval(() => {
    if (!followTarget || followOffset == null || followTarget.isDestroyed()) return;
    const q = screen.getCursorScreenPoint();
    const nx = Math.round(q.x - followOffset.x);
    const ny = Math.round(q.y - followOffset.y);

    // 桌宠：拖动过程中就夹住边界。
    // 否则窗口会带着机器人一起跑到屏幕外，松手再被夹回来——看起来就是「弹」一下
    if (followTarget === win) {
      const p = clampToScreen(nx, ny);
      moveWindow(followTarget, p.x, p.y, followSize.w, followSize.h);
      // 拖到屏幕左缘时要及时把气泡翻到右边，否则会被屏幕切掉；
      // 每 8 帧（约 64ms）算一次，够跟手也不至于刷爆 IPC
      if (++sideTick % 8 === 0) tellSide();
    } else {
      moveWindow(followTarget, nx, ny, followSize.w, followSize.h);
    }
  }, 8);
}

function stopFollow() {
  if (followTimer) { clearInterval(followTimer); followTimer = null; }
  followTarget = null;
  followOffset = null;
  followSize = null;
}

ipcMain.on('pet:dragStart', (e) => {
  if (!win || e.sender !== win.webContents) return;
  stage?.restore('drag');                // 先收回舞台，拖拽按标准窗口尺寸算
  ceremonyAbort = 'pet';                 // 用户抢过机器人，别再自己跑
  if (cancelTimer) { clearTimeout(cancelTimer); cancelTimer = null; }
  startFollow(win);
});

ipcMain.on('pet:dragMove', () => {});   // 位置已由主进程接管

/* 松手时贴边：离边缘 56px 以内就直接吸过去。
   拖到一半被打断时，也能靠这一下贴住 */
function snapToEdges(p) {
  const d = screen.getDisplayNearestPoint({ x: p.x + (PET_BOX.left + PET_BOX.right) / 2, y: p.y + (PET_BOX.top + PET_BOX.bottom) / 2 });
  const a = d.workArea;
  const S = 56;
  const bottomLimit = a.y + a.height - bottomReserve(d);
  let x = p.x;
  let y = p.y;

  if (p.x + PET_BOX.left - a.x <= S) x = a.x - PET_BOX.left;
  if (a.x + a.width - (p.x + PET_BOX.right) <= S) x = a.x + a.width - PET_BOX.right;
  if (p.y + PET_BOX.top - a.y <= S) y = a.y - PET_BOX.top;
  if (bottomLimit - (p.y + PET_BOX.bottom) <= S) y = bottomLimit - PET_BOX.bottom;

  return { x, y };
}

/* 拖动结束：夹边界 + 吸附 + 记住位置 */
function finishDrag(reason) {
  if (!win || win.isDestroyed()) return;
  stopFollow();
  const b = win.getBounds();
  const p = clampToScreen(...Object.values(snapToEdges(clampToScreen(b.x, b.y))));
  state = p;
  writeState();
  if (p.x !== b.x || p.y !== b.y) win.setPosition(p.x, p.y);

  // 系统偶尔会把窗口撑大（实测出现过 1008×450），尺寸一乱，后面所有换算都会偏
  if (b.width !== WIN_W || b.height !== WIN_H) {
    win.setBounds({ x: p.x, y: p.y, width: WIN_W, height: WIN_H });
  }
  tellSide();
  win.webContents.send('pet:dragFinished');

  // 留一份现场，方便以后查「拖到一半停住」
  try {
    fs.appendFileSync(
      path.join(app.getPath('temp'), 'pet-drag.log'),
      JSON.stringify({ at: Date.now(), reason, from: b, to: p }) + '\n'
    );
  } catch (e) {}
}

let cancelTimer = null;

ipcMain.on('pet:dragEnd', (e) => {
  if (!win || e.sender !== win.webContents) return;
  if (cancelTimer) { clearTimeout(cancelTimer); cancelTimer = null; }
  finishDrag('up');
});

/* 系统发了 pointercancel：先别结束，继续跟着鼠标走；
   900ms 内没有真正的 pointerup 再收尾 */
ipcMain.on('pet:dragCancel', (e) => {
  if (!win || e.sender !== win.webContents) return;
  if (cancelTimer) clearTimeout(cancelTimer);
  cancelTimer = setTimeout(() => {
    cancelTimer = null;
    finishDrag('cancel-timeout');
  }, 900);
});

ipcMain.on('pet:ctxmenu', (e) => {
  if (!win || e.sender !== win.webContents) return;
  Menu.buildFromTemplate(menuTemplate(false)).popup({ window: win });
});

ipcMain.on('pet:quit', () => app.quit());

/* 番茄钟窗口 */
ipcMain.on('pomo:open', (e) => {
  if (win && e.sender === win.webContents) openPomo();
});
ipcMain.on('pomo:close', () => closePomo());
ipcMain.on('settings:close', () => closeSettings());
ipcMain.on('settings:dragStart', () => startFollow(settingsWin));
ipcMain.on('settings:dragEnd', () => stopFollow());

/* 设置页分了三类，内容长短不一：让窗口跟着当前页高度走，别留一大片空白 */
ipcMain.on('settings:resize', (e, h) => {
  if (!settingsWin || settingsWin.isDestroyed() || e.sender !== settingsWin.webContents) return;
  const b = settingsWin.getBounds();
  const a = screen.getDisplayNearestPoint({ x: b.x + b.width / 2, y: b.y + b.height / 2 }).workArea;
  const H = Math.min(990, Math.max(520, Math.round(Number(h) || 760)));
  if (b.height === H) return;
  const y = Math.max(a.y + 12, Math.min(b.y, a.y + a.height - H - 12));
  settingsWin.setBounds({ x: b.x, y, width: b.width, height: H });
});
ipcMain.on('pet:focus', () => {
  if (!win || win.isDestroyed()) return;
  /* 从隐藏状态被叫出来时也走 showPet：否则窗口显示了，但穿透/hover
     还停在隐藏前那一套，鼠标放上去一样没反应。 */
  if (!win.isVisible()) showPet();
  if (overlayDragging) return;     // 拖动中别抢 z 序，否则拖动会被主窗接管
  win.setAlwaysOnTop(true, 'screen-saver');
  win.moveTop();
  win.focus();
});
ipcMain.on('pomo:dragStart', () => startFollow(pomoWin));
ipcMain.on('pomo:dragEnd', () => stopFollow());

/* 窗口跟着卡片高度走：透明区域不会盖住底下的东西 */
ipcMain.on('pomo:resize', (e, h) => {
  if (!pomoWin || pomoWin.isDestroyed()) return;
  if (e.sender !== pomoWin.webContents) return;
  const b = pomoWin.getBounds();
  const a = screen.getDisplayNearestPoint({x:b.x+b.width/2,y:b.y+b.height/2}).workArea;
  const H = Math.min(Math.max(220, Math.round(Number(h) || 640)), a.height - 24);
  const y = Math.max(a.y + 12, Math.min(b.y, a.y + a.height - H - 12));
  if (b.height === H && b.y === y) return;
  pomoWin.setBounds({ x: b.x, y, width: b.width, height: H });
});

/* ---------------- 生命周期 ---------------- */

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) showPet();
  });

  app.whenReady().then(async () => {
    // Windows 上要有 AppUserModelID，系统通知才会真的弹出来
    app.setAppUserModelId('com.quizcopilot.pet');

    // file:// 页面默认拿不到通知权限，这里放行
    // 语音消息要录音：麦克风放行；摄像头只在点了「拍摄」后的 60 秒内放行
    try {
      session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
        if (permission === 'notifications') { callback(true); return; }
        if (permission === 'media') {
          const types = (details && details.mediaTypes) || [];
          const wantsVideo = types.indexOf('video') >= 0;
          const wantsAudio = types.indexOf('audio') >= 0;
          if (wantsVideo) { callback(cameraWanted(wc) && !wantsAudio); return; }
          callback(!types.length || wantsAudio);
          return;
        }
        callback(false);
      });
      /* 某些 Electron 版本只问 check 不问 request：两条路都要给出一致的答案。 */
      session.defaultSession.setPermissionCheckHandler((wc, permission, origin, details) => {
        if (permission === 'notifications') return true;
        if (permission === 'media') {
          const kind = String((details && details.mediaType) || '');
          /* 摄像头单独卡；音频交给 request handler 放行。
             这里返回 true 只是「允许发起请求」，最终仍由上面那道处理。 */
          return kind === 'video' ? cameraWanted(wc) : true;
        }
        return true;
      });
    } catch (e) {}

    initFocus();
    initDiet();
    /* 覆盖层鼠标接管的兜底：不依赖渲染层 mousemove 是否还收得到 */
    startOverlayHitPoll();

    /* 健康检查（不是「兜底重发」）。
       只做三件便宜的事：覆盖层该在置顶层就别掉出去、房间有人就该可见、
       以及把当前期望的穿透状态对齐一次（状态没变时这一步什么都不写）。
       以前这里是「每 5 秒强制重发一次接管」，和轮询、抬升叠在一起，
       空闲时也在不停地重建分层窗口 —— 那正是拖动断掉的来源之一。 */
    setInterval(() => {
      try {
        const ov = peerHub && peerHub.overlay;
        if (!ov || ov.isDestroyed()) return;
        /* 「该不该显示」只有一个判据：peer-hub 自己算（房间有人 + 没静音 +
           没在隐身）。以前这里手抄了一份 !muted，加隐身状态后两处就会打架。 */
        const wantVisible = !!(peerHub && typeof peerHub.overlayWanted === 'function' && peerHub.overlayWanted());
        if (wantVisible && !ov.isVisible()) ov.showInactive();
        if (!peerHub.holdBelow && !ov.isAlwaysOnTop()) {
          try { ov.setAlwaysOnTop(true, 'screen-saver'); } catch (e) {}
          peerTrace('[overlay] topmost-restored');
        }
        if (!ov.isVisible() || overlayDragging) return;
        if (overlayShouldTakeNow() === true) overlayMouse.set(false, 'health');
        else overlayMouse.ensure('health');
      } catch (e) {}
    }, 2000);

    /* 锁屏/睡眠会重建桌面合成层，覆盖层的穿透位可能被系统重置，
       而缓存仍记着旧值，于是之后再也不下发。这里把缓存全部作废，
       让下一轮 120ms 轮询重新判定，并在光标落在宠物上时强制重发。 */
    try {
      powerMonitor.on('suspend', () => { try { if (study) study.onSuspend(); } catch (e) {} });
      powerMonitor.on('resume', () => {
        noteSessionResume('resume');
        try { if (study) study.onResume(); } catch (e) {}
      });
      powerMonitor.on('unlock-screen', () => noteSessionResume('unlock'));
    } catch (e) {}

    /* 诊断：每 20 秒抓一份全量状态；Ctrl+Alt+F9 手动抓一份，
       并顺带问系统「这几只宠物所在地上，最顶层是谁」。 */
    setInterval(() => {
      const ov = peerHub && peerHub.overlay;
      if (!ov || ov.isDestroyed() || !ov.isVisible()) return;
      dumpOverlayState('auto', false);
    }, 20000);
    try {
      const hot = globalShortcut.register('Control+Alt+F9', () => { dumpOverlayState('manual', true); });
      peerTrace('[state] hotkey ' + (hot ? 'ok' : 'fail'));
    } catch (e) {}

    /* 有窗口重新获得焦点时抬一次层级；快照高频时不再反复抬，避免远端闪烁 */
    /* 自己的面板/设置/功能窗获得焦点时，宠物要让路。
       注意「让路」只是把面板那块矩形排除出接管范围，**不**把覆盖层降级：
       以前这里调 setAlwaysOnTop(false)，一旦焦点事件漏了（面板被销毁、
       焦点落到别的进程、blur 没来），覆盖层就永远掉在浏览器下面 ——
       桌面上还看得见两只宠物，却怎么点都点不动，只能重启。 */
    const ownUiWindows = () => [peerPanelWin, settingsWin, pomoWin, todoWin, dietWin, wardrobeWin, welcomeWin]
      .filter((w) => w && !w.isDestroyed());
    const isOwnUi = (w) => !!w && ownUiWindows().some((x) => x === w);
    const setOverlayHold = (hold, src) => {
      if (!peerHub) return;
      const on = hold === true;
      if (peerHub.holdBelow === on) {
        if (on && src) overlayHoldBounds = src.getBounds();
        return;
      }
      peerHub.holdBelow = on;
      if (on && src) overlayHoldBounds = src.getBounds();
      if (!on) overlayHoldBounds = null;
      peerTrace('[overlay] hold=' + (on ? 1 : 0) +
        ' win=' + (src && src.getTitle ? String(src.getTitle()).slice(0, 24) : '-'));
      if (on) {
        /* 先把整窗设成穿透，保证这次点击落在面板上；
           面板之外如果正好有宠物，60ms 的轮询会重新接管，仍然拖得动。 */
        overlayMouse.set(true, 'hold');
      } else {
        if (!peerHub.overlay || peerHub.overlay.isDestroyed()) return;
        if (overlayShouldTakeNow() === true) overlayMouse.set(false, 'hold-clear');
        else overlayMouse.ensure('hold-clear');
        try { peerHub.raise(); } catch (e) {}
      }
    };
    app.on('browser-window-focus', (e, win) => {
      try {
        if (!peerHub) return;
        if (win && peerHub.overlay && win === peerHub.overlay) return;
        setOverlayHold(isOwnUi(win), win);
      } catch (err) {}
    });
    /* 焦点离开我们的窗口（切到浏览器、桌面）后恢复置顶；
       延时一点是因为焦点切换时 getFocusedWindow 可能还是旧值。 */
    app.on('browser-window-blur', () => {
      setTimeout(() => {
        try {
          const f = BrowserWindow.getFocusedWindow();
          setOverlayHold(isOwnUi(f), f);
        } catch (e) {}
      }, 160);
    });
    /* 焦点事件本身不可靠：面板被 destroy、点了别的进程、系统弹窗都可能
       让 focus/blur 少来一次。每 600ms 拿「真实的前台窗口」对一次账，
       对不上就自己纠正 —— 这是「宠物还在、就是拖不动」的最终保险。 */
    setInterval(() => {
      try {
        if (!peerHub) return;
        let f = null;
        try { f = BrowserWindow.getFocusedWindow(); } catch (e) {}
        const shouldHold = isOwnUi(f);
        if (shouldHold) {
          const b = f.getBounds();
          const o = overlayHoldBounds;
          if (!o || o.x !== b.x || o.y !== b.y || o.width !== b.width || o.height !== b.height) {
            overlayHoldBounds = b;
            /* 面板被拖走了：新位置之外如果有宠物，立刻恢复可拖 */
            if (overlayShouldTakeNow() === true) overlayMouse.set(false, 'hold-move');
          }
        } else if (peerHub.holdBelow) {
          peerTrace('[overlay] hold-stuck cleared');
          setOverlayHold(false, null);
        }
      } catch (e) {}
    }, 600);

    // 先按存下来的大小算好机器人边界，再建窗口，首帧就不会按错尺寸贴边
    /* 首次运行 = 配置文件还不存在。必须在任何 saveConfig 之前判断，
       否则第一次写盘就把自己变成「老用户」，向导永远不弹。 */
    const freshInstall = !fs.existsSync(configFile());
    const bootCfg = loadConfig();
    applyPetScale(bootCfg.petScale);

    // 快捷键要在建托盘之前装好：菜单里的提示直接照着当前配置画
    // 藏起来以后还能叫回来：全局快捷键，任何界面都生效
    shortcutBindings = require('./shortcut-manager').registerShortcuts(globalShortcut, [
      ['CommandOrControl+Alt+Q', toggleWin],
      ['CommandOrControl+Alt+P', openPomo],
      ['CommandOrControl+Alt+T', openTodo],
      ['CommandOrControl+Alt+D', openDiet],
      ['CommandOrControl+Alt+O', togglePeers],
      ['CommandOrControl+Alt+M', openPeerPanel],
      ['CommandOrControl+Alt+H', toggleWin],
      ['CommandOrControl+Alt+Shift+X', () => { try { panicAll(); } catch (e) {} }]
    ], (key, fallback) => console.warn('[shortcut]', key, fallback ? 'fallback: ' + fallback : 'unavailable'));
    initAnswerHotkey();

    createWindow();
    createTray();
    startPetHoverPoll();

    /* 更新脚本替完文件后会写这个标记并重新拉起桌宠。
       起来后说一句「更到哪个版本了」，否则用户只看到它自己重启，不知道成没成。 */
    try {
      const flag = path.join(app.getPath('userData'), 'update-done.flag');
      if (fs.existsSync(flag)) {
        fs.unlinkSync(flag);
        setTimeout(() => {
          if (!tray || !tray.displayBalloon) return;
          try {
            tray.displayBalloon({
              title: '桌宠已更新',
              content: '现在是 ' + app.getVersion() + '，设置和聊天记录都还在'
            });
          } catch (e) {}
        }, 1800);
      }
    } catch (e) {}

    /* 联机：身份先建（私钥只在主进程），再建访客层窗口 */
    try {
      peerIdentity = await new PeerIdentity({ dir: app.getPath('userData'), safeStorage }).loadOrCreate();
    } catch (e) {
      peerIdentity = null;
    }

    /* 信箱默认关：只有用户显式打开过才在启动时连中继。 */
    if (loadConfig().peerMailbox === true) syncMail().catch(() => {});

    try {
      peerHub = new PeerHub({
        getPetWin: () => win,
        petAnchor: petAnchor,
        getConfig: loadConfig,
        preload: path.join(__dirname, 'preload.js')
      });
      peerHub.on('anchor', (a) => {
        if (win && !win.isDestroyed()) win.webContents.send('pet:anchor', a);
      });
      peerHub.on('input-reset', (event) => resetOverlayInput(!!event.clearRects));
      /* 从隐藏切回可见：原生窗口刚走完一次显示流程，穿透位不可信。
         做一次「反值→目标值」，别让用户看到宠物却点不动。 */
      peerHub.on('shown', () => {
        try {
          const st = overlayMouse.state();
          overlayMouse.reassert('shown', st.want === false);
        } catch (e) {}
      });
      peerHub.start();
    } catch (e) {
      peerHub = null;
    }

    try {
      prank = new PrankRunner({
        getConfig: loadConfig,
        dir: path.join(app.getPath('userData'), 'prank')
      });
    } catch (e) {
      prank = null;
    }

    try {
      updater = new PetUpdater({
        getConfig: loadConfig,
        dir: path.join(app.getPath('userData'), 'updates'),
        appDir: __dirname
      });
      updater.on('state', (s) => {
        if (settingsWin && !settingsWin.isDestroyed()) {
          try { settingsWin.webContents.send('update:state', s); } catch (e) {}
        }
        /* 后台每小时的自动检查也要能推到面板，否则面板的 onUpdate 永远收不到 */
        if (peerPanelWin && !peerPanelWin.isDestroyed()) {
          try { peerPanelWin.webContents.send('update:state', s); } catch (e) {}
        }
        if (!tray) return;
        try {
          if (s.state === 'available') {
            tray.displayBalloon({ title: '发现新版本 ' + s.version, content: '右键桌宠 →「好友与联机」→ 设置 → 自动更新' });
          } else if (s.state === 'staged') {
            tray.displayBalloon({ title: '更新已就绪', content: s.version + ' 会在退出后自动装好' });
          }
        } catch (e) {}
      });
      updater.start();
    } catch (e) {
      updater = null;
    }

    /* 上次更新留下的标记：证明替换成功，给用户一句反馈 */
    try {
      const flag = path.join(app.getPath('userData'), 'update-done.flag');
      if (fs.existsSync(flag)) {
        fs.unlinkSync(flag);
        const v = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version;
        if (tray) tray.displayBalloon({ title: '已更新到 ' + v, content: '新版本已生效' });
      }
    } catch (e) {}

    /* 调试用：PEER_NOTICE_TEST=1 进房 8 秒后发一次「我这边有提醒」 */
    if (process.env.PEER_NOTICE_TEST) {
      setTimeout(() => { peerSend({ action: 'notice' }); }, 8000);
    }

    /* 联机自测：进房后自动发一条消息 + 一次协同，用来验证跨进程链路 */
    if (process.env.PEER_SELFTEST) {
      setTimeout(() => {
        peerSend({ action: 'say', text: '联机自测', emoji: false });
      }, 9000);
      setTimeout(() => {
        peerSend({ action: 'duo', id: 'duo_highfive' });
      }, 10000);
    }

    /* 开机自动进上次的房间：渲染层会发 peer:ready，主进程这边配置也已就绪。
       谁先谁后都行；5 秒兜底只给旧渲染层/脚本异常用，正常路径不等待。
       判定统一走 shouldAutoJoin：总开关、上次是否主动退出、有没有邀请码，
       三个条件必须同时满足，别在这里自己再写一遍。 */
    const bootPeer = loadConfig();
    /* 默认先进大厅；设置里关掉后回上次的房间。
       第一次安装没有 peerLastRoom，也进大厅，而不是停在引导页。 */
    const bootTarget = chooseBoot(bootPeer);
    if (win && bootTarget) {
      bootJoin = {
        invite: bootTarget.invite,
        lobby: bootTarget.lobby,
        fired: false
      };
      maybeBootJoin();
      setTimeout(() => {
        if (bootJoin && !bootJoin.fired) {
          rendererReady = true;
          maybeBootJoin();
        }
      }, 5000);
    }

    /* 登录项可能被系统清理（换目录、清理启动项、更新后路径变了）。
       每次启动按配置校正一次；失败不打扰用户，设置页会显示真实状态。 */
    /* 每次启动校正一次登录项。放到启动完成之后做：
       PowerShell 启动要几百毫秒，别让它卡住窗口出现。
       开发态（electron.exe 直接跑源码）不自动写启动项，否则每改一行代码都会
       把开发目录塞进开机启动；打包版改名成 QuizCopilot.exe 后照常生效。 */
    if (bootCfg.peerAutoStart && !/[\\/]electron(\.exe)?$/i.test(process.execPath)) {
      setTimeout(() => { try { applyAutoStart(true); } catch (e) {} }, 3000);
    }

    /* 第一次装：等桌宠先露个脸，再弹五步向导。老用户（有配置文件）不打扰。 */
    if (freshInstall) {
      setTimeout(() => { try { openWelcome(); } catch (e) {} }, 1600);
    }

    // 前台换了软件就跟一句，说什么是 81-lines.js 里的事
    appWatch.on('change', (info) => {
      if (win && !win.isDestroyed()) win.webContents.send('pet:app', info);
      /* 刚切到浏览器/视频/游戏：等窗口层级稳定后把桌宠提一次，
         否则全屏切过去的一瞬间会被压在下面。 */
      if (info && TOP_GUARD_KEYS.has(info.key)) setTimeout(raisePet, 900);
      /* 前台是录屏/会议/演示工具时，让客人回避，别出现在别人的画面里 */
      if (peerHub) {
        const proc = String((info && info.proc) || '');
        const hide = loadConfig().peerIdleHide !== false &&
          /obs64|obs32|powerpnt|zoom|teams|webex|vlc|wmplayer/i.test(proc);
        peerHub.setMuted(hide);
      }
    });
    appWatch.start();
    startTopGuard();

    // 浏览器桥：状态、页面快照、答题结果都推给渲染层
    bridge.on('status', (s) => {
      if (win && !win.isDestroyed()) win.webContents.send('pet:bridge', s);
      const on = !!(s && s.connected);
      // 刚连上：把桌宠这边的答题设置推过去，两边不会各说各话
      if (on && !bridgeWasOn) setTimeout(() => pushAnswerConfig(loadConfig()), 200);
      bridgeWasOn = on;
    });
    bridge.on('page', (p) => {
      if (win && !win.isDestroyed()) win.webContents.send('pet:page', p);
    });
    bridge.on('result', (r) => {
      notifyAnswerResult(r);
      if (win && !win.isDestroyed()) win.webContents.send('pet:result', r);
    });
    {
      bridge.start(Number(bootCfg.bridgePort) || BRIDGE_PORT, bootCfg.bridgeToken || '');
    }

    // 第一次启动把配置写出来，方便直接改文件
    if (!fs.existsSync(configFile())) saveConfig(DEFAULT_CONFIG);

    // 调试用：POMO_SHOT=路径 时自动开番茄窗、截一张图、退出
    if (process.env.POMO_SHOT) {
      setTimeout(() => {
        openPomo();
        const w = pomoWin;
        if (!w) return;
        w.webContents.once('did-finish-load', () => {
          setTimeout(async () => {
            try {
              const img = await w.capturePage();
              fs.writeFileSync(process.env.POMO_SHOT, img.toPNG());
              const errs = await w.webContents.executeJavaScript(
                'JSON.stringify(window.__petErrors || [])'
              );
              console.log('pomo-errors:', errs);
            } catch (err) {
              console.error('pomo capture failed', err);
            }
            app.quit();
          }, 1400);
        });
      }, 500);
    }

    // 调试用：TODO_SHOT=路径 时开待办窗、塞两条数据、截图、退出（配合 PET_TMP_PROFILE 用）
    if (process.env.TODO_SHOT) {
      setTimeout(() => {
        openTodo();
        const w = todoWin;
        if (!w) return;
        w.webContents.once('did-finish-load', () => {
          setTimeout(async () => {
            try {
              await w.webContents.executeJavaScript(
                "window.__QC.pomo.run('add',{title:'交报告',catId:'study',dueAt:Date.now()+2*3600e3})" +
                ".then(function(){return window.__QC.pomo.run('reminderAdd',{title:'喝水',dueAt:Date.now()+25*60e3});})" +
                ".then(function(){return window.__QC.pomo.run('reminderAdd',{title:'开会',dueAt:Date.now()+70*60e3});})"
              );
              await new Promise((r) => setTimeout(r, 600));
              const img = await w.capturePage();
              fs.writeFileSync(process.env.TODO_SHOT, img.toPNG());
              const errs = await w.webContents.executeJavaScript(
                'JSON.stringify(window.__petErrors || [])'
              );
              console.log('todo-errors:', errs);
            } catch (err) {
              console.error('todo capture failed', err);
            }
            app.quit();
          }, 1200);
        });
      }, 500);
    }

    // 调试用：DIET_SHOT=路径 时开饮食窗、塞两顿数据、截三张图（主界面 / 详情 / 改这顿）
    if (process.env.DIET_SHOT) {
      setTimeout(() => {
        try {
          if (!dietEngine) initDiet();
          dietEngine.addMeal({ slot: 'breakfast', items: [{ name: '燕麦片', grams: 40 }, { name: '牛奶', grams: 250 }] });
          dietEngine.addMeal({ slot: 'lunch', items: [{ name: '米饭', grams: 200 }, { name: '番茄炒蛋', grams: 250 }, { name: '鸡腿', grams: 100 }] });
          dietEngine.addWater({ ml: 600 });
          const kd = (n) => { const x = new Date(); x.setDate(x.getDate() - n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
          dietEngine.addWeight({ kg: 70.9, date: kd(7) });
          dietEngine.addWeight({ kg: 70.4, date: kd(3) });
          dietEngine.addWeight({ kg: 69.7, date: kd(0) });
        } catch (e) {}
        openDiet();
        const w = dietWin;
        if (!w) return;
        w.webContents.once('did-finish-load', () => {
          setTimeout(async () => {
            try {
              const base = process.env.DIET_SHOT;
              const main = await w.capturePage();
              fs.writeFileSync(base, main.toPNG());

              // 拖一张图进来，截「图片预览」状态
              await w.webContents.executeJavaScript(
                "(function(){var d=new DataTransfer();d.setData('text/html','<img src=\"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==\">');document.dispatchEvent(new DragEvent('drop',{dataTransfer:d,bubbles:true,cancelable:true}));})()"
              );
              await new Promise((r) => setTimeout(r, 260));
              fs.writeFileSync(base.replace(/\.png$/, '-image.png'), (await w.capturePage()).toPNG());
              await w.webContents.executeJavaScript("document.querySelector('[data-img-clear]').click()");

              await w.webContents.executeJavaScript("document.querySelector('[data-detail]').click()");
              await new Promise((r) => setTimeout(r, 320));
              fs.writeFileSync(base.replace(/\.png$/, '-detail.png'), (await w.capturePage()).toPNG());

              // 滚到底，截体重折线
              await w.webContents.executeJavaScript("var b=document.querySelector('.sheet-body');b.scrollTop=b.scrollHeight");
              await new Promise((r) => setTimeout(r, 260));
              fs.writeFileSync(base.replace(/\.png$/, '-weight.png'), (await w.capturePage()).toPNG());

              await w.webContents.executeJavaScript("document.querySelector('[data-sheet-close]').click();document.querySelector('[data-edit-meal]').click()");
              await new Promise((r) => setTimeout(r, 320));
              fs.writeFileSync(base.replace(/\.png$/, '-edit.png'), (await w.capturePage()).toPNG());

              const errs = await w.webContents.executeJavaScript('JSON.stringify(window.__petErrors || [])');
              console.log('diet-errors:', errs);
            } catch (err) {
              console.error('diet capture failed', err);
            }
            app.quit();
          }, 1400);
        });
      }, 500);
    }

    // 调试用：APP_TEST=1 每 13 秒推一个「换了软件」，打印没说时的原因
    if (process.env.APP_TEST) {
      const keys = ['music', 'ai', 'game', 'note'];
      let i = 0;
      setTimeout(() => {
        const t = setInterval(async () => {
          const k = keys[i % keys.length];
          i++;
          try {
            const why = await win.webContents.executeJavaScript(
              "window.__QC.chat.appWhy('" + k + "')"
            );
            console.log('APP_WHY=' + k + ':' + why);
            win.webContents.send('pet:app', { key: k, name: k });
          } catch (e) {}
          if (i >= keys.length) clearInterval(t);
        }, 13000);
      }, 6000);
    }

    // 调试用：BADGE_TEST=1 验证「点计时牌只开番茄钟，不会顺手弹出聊天面板」
    if (process.env.BADGE_TEST) {
      setTimeout(async () => {
        try {
          const out = await win.webContents.executeJavaScript(
            "(function(){" +
            "var s=document.getElementById('qc-pet-host').shadowRoot;" +
            "var b=s.querySelector('.qc-pomo');" +
            "if(!b) return 'no-badge';" +
            "b.dataset.on='1';" +
            "['pointerdown','pointerup'].forEach(function(t){b.dispatchEvent(new PointerEvent(t,{bubbles:true}));});" +
            "b.dispatchEvent(new MouseEvent('click',{bubbles:true}));" +
            "return JSON.stringify({chat:!!(window.__QC.chatPanel&&window.__QC.chatPanel.isOpen())});" +
            "})()"
          );
          console.log('BADGE_TEST=' + out);
        } catch (e) {
          console.log('BADGE_TEST_ERROR=' + e.message);
        }
        app.quit();
      }, 1500);
    }

    // 调试用：BRIDGE_MOCK=1 假装扩展连上来，验证「双击 → 答题 → 气泡」整条链
    if (process.env.BRIDGE_MOCK) {
      setTimeout(() => {
        const WebSocket = require('ws');
        const ws = new WebSocket('ws://127.0.0.1:' + (bridge.port || BRIDGE_PORT));
        ws.on('open', () => {
          ws.send(JSON.stringify({ t: 'hello', v: 1, browser: 'mock' }));
          ws.send(JSON.stringify({
            t: 'page',
            page: { url: 'https://leetcode.cn/problems/two-sum/', title: '两数之和', quiz: { count: 5, done: 0 } }
          }));
        });
        ws.on('message', (buf) => {
          const m = JSON.parse(String(buf));
          if (m.t !== 'cmd') return;
          console.log('MOCK_CMD=' + m.action);
          ws.send(JSON.stringify({ t: 'res', id: m.id, ok: true, data: { count: 5 } }));
        });
        setTimeout(() => send({ type: 'solve' }), 900);
      }, 1600);
    }

    // 调试用：PET_FAKE_APP=music 直接推一条「换了软件」，不用真去开网易云
    if (process.env.PET_FAKE_APP) {
      setTimeout(() => {
        if (win && !win.isDestroyed()) {
          win.webContents.send('pet:app', { key: process.env.PET_FAKE_APP, name: '测试' });
        }
      }, 3200);
    }

    // 调试用：BUBBLE_TEST=1 验证「便签在左边时气泡翻到右边」
    if (process.env.BUBBLE_TEST) {
      setTimeout(async () => {
        try {
          send({ type: 'bubbleSide', dir: 'right' });
          send({ type: 'say', text: '便签放这儿了，别忘了', ms: 8000 });
          await new Promise((r) => setTimeout(r, 700));
          const info = await win.webContents.executeJavaScript(
            "(function(){var s=document.getElementById('qc-pet-host').shadowRoot;" +
            "var b=s.querySelector('.qc-bot-bubble'),r=s.querySelector('.qc-bot');" +
            "if(!b||!r)return '{}';var rb=b.getBoundingClientRect(),rr=r.getBoundingClientRect();" +
            "return JSON.stringify({bubbleX:Math.round(rb.x),bubbleW:Math.round(rb.width)," +
            "robotX:Math.round(rr.x),rightOfRobot:rb.x>rr.right-2,opacity:getComputedStyle(b).opacity});})()"
          );
          console.log('BUBBLE_TEST=' + info);
          if (process.env.BUBBLE_SHOT) {
            const shot = await win.capturePage({ x: 428, y: 250, width: 520, height: 190 });
            fs.writeFileSync(process.env.BUBBLE_SHOT, shot.toPNG());
          }
        } catch (e) {
          console.log('BUBBLE_TEST_ERROR=' + e.message);
        }
        app.quit();
      }, 1600);
    }

    // 调试用：RESULT_SHOT=路径 模拟一次答题完成，看绿勾 / 盖章 / 可点的详情
    if (process.env.RESULT_SHOT) {
      setTimeout(async () => {
        try {
          const kind = process.env.RESULT_KIND || 'ok';
          const payload = kind === 'warn'
            ? { ok: true, filled: 4, total: 6, answered: 6, conflict: 2 }
            : kind === 'error'
              ? { ok: false, reason: 'error', error: '模型返回超时' }
              : { ok: true, filled: 5, total: 5, answered: 5, conflict: 0 };
          win.webContents.send('pet:result', payload);
          await new Promise((r) => setTimeout(r, 900));
          const info = await win.webContents.executeJavaScript(
            "(function(){var s=document.getElementById('qc-pet-host').shadowRoot;" +
            "var b=s.querySelector('.qc-bot'),t=s.querySelector('.qc-bot-bubble-txt');" +
            "return JSON.stringify({state:b&&b.dataset.state,act:b&&b.querySelector('.qc-bot-bubble').dataset.act," +
            "text:t?t.textContent:'',stamp:!!b&&!!b.querySelector('.qc-bot-stamp')});})()"
          );
          console.log('RESULT_TEST=' + info);
          const shot = await win.capturePage({ x: 40, y: 230, width: 560, height: 220 });
          fs.writeFileSync(process.env.RESULT_SHOT, shot.toPNG());
        } catch (e) {
          console.log('RESULT_SHOT_ERROR=' + e.message);
        }
        app.quit();
      }, 1500);
    }

    // 调试用：MOOD_SHOT=路径 看「使劲」表情（> < + 汗 + 身体倾斜）
    if (process.env.MOOD_SHOT) {
      setTimeout(async () => {
        try {
          send({ type: 'mood', name: 'strain' });
          send({ type: 'pull', dir: 'left' });
          await new Promise((r) => setTimeout(r, 900));
          const shot = await win.capturePage({ x: 428, y: 296, width: 120, height: 116 });
          fs.writeFileSync(process.env.MOOD_SHOT, shot.resize({ width: 600, height: 580, quality: 'best' }).toPNG());
          const errs = await win.webContents.executeJavaScript(
            'JSON.stringify(window.__petErrors||[])'
          );
          console.log('mood-errors:', errs);
        } catch (e) {
          console.log('MOOD_SHOT_ERROR=' + e.message);
        }
        app.quit();
      }, 1400);
    }

    // 调试用：REVIEW_TEST=1 强制跑一次晚间汇总，看便签内容
    if (process.env.REVIEW_TEST) {
      process.env.PET_NO_WALK = '1';
      setTimeout(async () => {
        focusEngine.command('add', { title: '物理作业' });
        focusEngine.command('add', { title: '写周报' });
        saveFocus();
        broadcastFocus();
        const info = focusEngine.dueDailyReview(Date.now(), '00:00');
        console.log('REVIEW_INFO=' + JSON.stringify(info));
        if (info) {
          saveFocus();
          fireDailyReview(info);
        }
        setTimeout(async () => {
          const list = [...notes.values()];
          console.log('REVIEW_NOTES=' + list.length);
          try {
            if (process.env.NOTE_SHOT && list[0]) {
              fs.writeFileSync(process.env.NOTE_SHOT, (await list[0].capturePage()).toPNG());
            }
          } catch (e) {}
          app.quit();
        }, 2500);
      }, 1200);
    }

    // 调试用：REMIND_CHAT=1 验证对话建提醒，以及无时间的句子仍走模型
    if (process.env.REMIND_CHAT) {
      setTimeout(async () => {
        try {
          const r1 = await win.webContents.executeJavaScript(
            'window.petAPI.chatSend([{role:"user",content:"明天九点提醒我交报告"}])'
          );
          const r2 = await win.webContents.executeJavaScript(
            'window.petAPI.chatSend([{role:"user",content:"你还记得我吗"}])'
          );
          console.log('REMIND_CHAT=' + JSON.stringify({
            r1,
            r2: { ok: r2.ok, error: r2.error, reminder: !!r2.reminder },
            count: focusEngine.data.reminders.length
          }));
        } catch (e) {
          console.log('REMIND_CHAT_ERROR=' + e.message);
        }
        setTimeout(() => app.quit(), 300);
      }, 2200);
    }

    // 调试用：REMIND_TEST=1 建一条 1.5 秒后的提醒，验证只弹一次、关掉不再来
    if (process.env.REMIND_TEST) {
      if (!process.env.PET_WALK) process.env.PET_NO_WALK = '1';
      setTimeout(() => {
        const id = 'rtest';
        focusEngine.data.reminders.push({
          id,
          title: '测试提醒',
          dueAt: Date.now() + 1500,
          createdAt: Date.now(),
          firedAt: null,
          missedAt: null,
          doneAt: null,
          dismissedAt: null,
          taskId: ''
        });
        setTimeout(async () => {
          const list = [...notes.values()];
          const out = {
            notes: list.length,
            visible: list.some((w) => w.isVisible()),
            fired: !!focusEngine.data.reminders[0].firedAt
          };
          if (win && !win.isDestroyed()) out.win = win.getBounds();
          if (list[0] && !list[0].isDestroyed()) out.note = list[0].getBounds();
          try {
            if (process.env.NOTE_SHOT && list[0]) {
              const img = await list[0].capturePage();
              fs.writeFileSync(process.env.NOTE_SHOT, img.toPNG());
            }
          } catch (e) {}
          focusEngine.command('reminderDismiss', { id });
          const second = focusEngine.dueReminders();
          closeNote(id);
          out.afterClose = second.length;
          console.log('REMIND_TEST=' + JSON.stringify(out));
          setTimeout(() => app.quit(), 400);
        }, Number(process.env.REMIND_WAIT) || 4200);
      }, 900);
    }

    // 调试用：PET_RECENTER=1 时回右下角，并打印机器人真实的 DOM 坐标
    if (process.env.PET_RECENTER) {
      setTimeout(async () => {
        recenter();
        await new Promise((r) => setTimeout(r, 400));
        const b = win.getBounds();
        let dom = '{}';
        try {
          dom = await win.webContents.executeJavaScript(
            "(function(){var h=document.getElementById('qc-pet-host');" +
            "if(!h||!h.shadowRoot)return '{}';" +
            "var e=h.shadowRoot.querySelector('.qc-bot');if(!e)return '{}';" +
            "var r=e.getBoundingClientRect();" +
            "return JSON.stringify({x:r.x,y:r.y,w:r.width,h:r.height,iw:innerWidth,ih:innerHeight,dpr:devicePixelRatio});})()"
          );
        } catch (e) {}
        console.log('RECENTER_TEST=' + JSON.stringify({
          bounds: b,
          dom: JSON.parse(dom),
          workArea: screen.getPrimaryDisplay().workArea
        }));

        // 顺带验一下右边到底会不会把气泡砍掉
        try {
          const info = await win.webContents.executeJavaScript(
            "(function(){var s=document.getElementById('qc-pet-host').shadowRoot;" +
            "var bot=s.querySelector('.qc-bot');" +
            "window.__QC.mascot.say('这是一句比较长的测试台词，看看气泡会不会跑到右边被砍掉',0,false);" +
            "bot.dataset.bubble='right';" +   // say 之后强行置上，验证尾巴也钉在右边
            "var bb=s.querySelector('.qc-bot-bubble').getBoundingClientRect();" +
            "return JSON.stringify({left:bot.style.left,attr:bot.dataset.bubble||'(none)'," +
            "bub:{x:Math.round(bb.x),w:Math.round(bb.width),right:Math.round(bb.right)},iw:innerWidth});})()"
          );
          console.log('BUBBLE_TEST=' + info);
          try {
            await new Promise((r) => setTimeout(r, 300));
            const shot = await win.capturePage();
            fs.writeFileSync('D:/Temp/bubble-check.png', shot.toPNG());
          } catch (e) {}
        } catch (e) {}

        setTimeout(() => app.quit(), 300);
      }, 900);
    }

    // 调试用：CHAT_SHOT=路径 时打开聊天面板并截图
    if (process.env.CHAT_SHOT) {
      setTimeout(async () => {
        try {
          await win.webContents.executeJavaScript('window.__QC.chatPanel.open()');
          // CHAT_VIEW=chat 时先塞两个会话，验证列表→对话的布局
          if (process.env.CHAT_VIEW === 'chat') {
            await win.webContents.executeJavaScript(
              "(function(){" +
              "var store={active:'c2',convs:[" +
              "{id:'c1',name:'小助手',persona:'chat',icon:'💬',at:Date.now()-3600000,msgs:[" +
              "{role:'user',content:'今天有点累',at:1},{role:'assistant',content:'那就先歇十分钟，我帮你计时？',at:2}]}," +
              "{id:'c2',name:'物理复习',persona:'study',icon:'📚',at:Date.now(),msgs:[" +
              "{role:'user',content:'帮我把动量守恒理一遍',at:1}," +
              "{role:'assistant',content:'先看有没有外力：合外力为零才守恒。然后写初末状态的总动量相等。',at:2}," +
              "{role:'user',content:'那碰撞呢',at:3}," +
              "{role:'assistant',content:'完全弹性碰撞动能也守恒；非弹性只有动量守恒。',at:4}]}]};" +
              "localStorage.setItem('qc.chat.v3',JSON.stringify(store));" +
              "window.__QC.chatPanel.close();window.__QC.chatPanel.open();" +
              "window.__QC.chatPanel.setView('chat');" +
              "})()"
            );
            await new Promise((r) => setTimeout(r, 400));
          }
          if (process.env.CHAT_VIEW === 'new') {
            await win.webContents.executeJavaScript(
              "window.__QC.S.shadow.querySelector('[data-new]').click()"
            );
            await new Promise((r) => setTimeout(r, 300));
          }
          if (process.env.CHAT_TEST) {
            await win.webContents.executeJavaScript(
              "(function(){var s=document.getElementById('qc-pet-host').shadowRoot;" +
              "var i=s.querySelector('.qc-chat-in input');i.value='你好，你是谁';" +
              "s.querySelector('[data-send]').click();})()"
            );
            await new Promise((r) => setTimeout(r, 1500));
          }
          await new Promise((r) => setTimeout(r, 600));
          const img = await win.capturePage();
          fs.writeFileSync(process.env.CHAT_SHOT, img.toPNG());
          const errs = await win.webContents.executeJavaScript(
            'JSON.stringify(window.__petErrors || [])'
          );
          console.log('chat-errors:', errs);
        } catch (err) {
          console.error('chat capture failed', err);
        }
        app.quit();
      }, 1200);
    }

    // 调试用：SIDE_TEST=1 把窗口推到左缘，验证气泡会翻到右边
    if (process.env.SIDE_TEST) {
      win.webContents.once('did-finish-load', () => {
        setTimeout(async () => {
          try {
            const a = screen.getPrimaryDisplay().workArea;
            win.setBounds({ x: a.x - PET_BOX.left + 6, y: 300, width: WIN_W, height: WIN_H });
            tellSide();
            await new Promise((r) => setTimeout(r, 350));
            const info = await win.webContents.executeJavaScript(
              "(function(){" +
              "window.__QC.mascot.say('靠左的时候气泡应该翻到右边，不能被切掉',0,false);" +
              "var b=document.getElementById('qc-pet-host').shadowRoot.querySelector('.qc-bot');" +
              "return JSON.stringify({attr:b.dataset.bubble||'(none)'});})()"
            );
            console.log('SIDE_TEST=' + info);
            await new Promise((r) => setTimeout(r, 400));
            const img = await win.capturePage();
            fs.writeFileSync('D:/Temp/side-test.png', img.toPNG());
          } catch (e) { console.error(e); }
          app.quit();
        }, 1200);
      });
    }

    // 调试用：PET_DIAG=1 输出窗口/屏幕/夹取结果到文件
    if (process.env.PET_DIAG) {
      win.webContents.once('did-finish-load', () => {
        setTimeout(() => {
          const b = win.getBounds();
          const d = screen.getPrimaryDisplay();
          const dp = defaultPos();
          const lines = [
            'bounds=' + JSON.stringify(b),
            'display=' + JSON.stringify({ bounds: d.bounds, workArea: d.workArea, scale: d.scaleFactor }),
            'PET_BOX=' + JSON.stringify(PET_BOX),
            'defaultPos=' + JSON.stringify(dp),
            'clamped=' + JSON.stringify(clampToScreen(dp.x, dp.y)),
            'state=' + JSON.stringify(state)
          ];
          try { fs.writeFileSync('D:/Temp/pet-diag.txt', lines.join('\n')); } catch (e) {}
          console.log('PET_DIAG done');
          app.quit();
        }, 800);
      });
    }

    // 调试用：LEFT_TEST=1 直接把窗口推到左极限，看系统认不认这个坐标
    if (process.env.LEFT_TEST) {
      win.webContents.once('did-finish-load', () => {
        setTimeout(async () => {
          const a = screen.getPrimaryDisplay().workArea;
          const limit = clampToScreen(a.x - 2000, 400);
          win.setBounds({ x: limit.x, y: limit.y, width: WIN_W, height: WIN_H });
          await new Promise((r) => setTimeout(r, 300));
          let dom = '{}';
          try {
            dom = await win.webContents.executeJavaScript(
              "(function(){var h=document.getElementById('qc-pet-host').shadowRoot;" +
              "var r=h.querySelector('.qc-bot').getBoundingClientRect();" +
              "return JSON.stringify({x:r.x,y:r.y});})()"
            );
          } catch (e) {}
          console.log('LEFT_TEST=' + JSON.stringify({
            want: limit,
            got: win.getBounds(),
            dom: JSON.parse(dom),
            workArea: a
          }));
          app.quit();
        }, 900);
      });
    }

    // 调试用：SETTINGS_SHOT=路径 时打开设置窗口并截图
    if (process.env.SETTINGS_SHOT) {
      setTimeout(() => {
        openSettings();
        const w = settingsWin;
        if (!w) return;
        w.webContents.once('did-finish-load', () => {
          setTimeout(async () => {
            try {
              /* 调试用：SETTINGS_PANE=peer 时先切到指定分页再截图 */
              if (process.env.SETTINGS_PANE) {
                const pane = String(process.env.SETTINGS_PANE).replace(/[^a-z]/g, '');
                if (pane) {
                  const sel = '[data-pane="' + pane + '"]';
                  await w.webContents.executeJavaScript(
                    '(function(){var b=document.querySelector(' + JSON.stringify(sel) + ');if(b)b.click();})()'
                  );
                  await new Promise((r) => setTimeout(r, 450));
                }
              }
              /* 调试用：SETTINGS_SCROLL=1 滚到底，用来验收分页下半截 */
              if (process.env.SETTINGS_SCROLL) {
                await w.webContents.executeJavaScript(
                  '(function(){var b=document.querySelector(".body");if(b)b.scrollTop=b.scrollHeight;' +
                  'var a=document.querySelector(".body > section:not([hidden])");if(a)a.scrollTop=a.scrollHeight;})()'
                );
                await new Promise((r) => setTimeout(r, 300));
              }
              const img = await w.capturePage();
              fs.writeFileSync(process.env.SETTINGS_SHOT, img.toPNG());
              console.log('settings-shot ok');
            } catch (err) {
              console.error('settings shot failed', err);
            }
            app.quit();
          }, 900);
        });
      }, 400);
    }

    // 调试用：PANEL_SHOT=路径 打开联机面板并截图
    if (process.env.PANEL_SHOT) {
      setTimeout(() => {
        openPeerPanel();
        const w = peerPanelWin;
        if (!w) return;
        w.webContents.once('did-finish-load', () => {
          const wait = Math.max(500, Number(process.env.PANEL_SHOT_MS) || 900);
          setTimeout(async () => {
            try {
              /* 调试用：PANEL_JOIN=<邀请码> 走一遍「粘贴邀请码 → 点加入」 */
              if (process.env.PANEL_JOIN) {
                const code = JSON.stringify(String(process.env.PANEL_JOIN));
                await w.webContents.executeJavaScript(
                  "(function(){var i=document.getElementById('obCode');var b=document.getElementById('obJoin');" +
                  "if(!i||!b)return 0;i.value=" + code + ";b.click();return 1;})()"
                );
                await new Promise((r) => setTimeout(r, 1500));
                const st = await w.webContents.executeJavaScript(
                  "(function(){var m=document.getElementById('mTitle');" +
                  "return JSON.stringify({onboard:!document.querySelector('.onboard').hidden," +
                  "title:m?m.textContent:''});})()"
                );
                console.log('panel-join:', st);
              }
              /* 自动发一条：验收面板输入 → 网络 → 对方面板这条链路 */
              if (process.env.PANEL_SEND) {
                const text = JSON.stringify(String(process.env.PANEL_SEND).slice(0, 40));
                await w.webContents.executeJavaScript(
                  "(function(){var i=document.getElementById('text');var b=document.getElementById('btnSend');" +
                  "if(!i||!b)return 0;i.value=" + text + ";b.click();return 1;})()"
                );
                await new Promise((r) => setTimeout(r, 700));
                /* 调试用：确认「我发的话」也在我自己桌宠头顶冒泡 */
                if (process.env.PANEL_ECHO_CHECK) {
                  const bub = await win.webContents.executeJavaScript(
                    "(function(){var h=document.querySelector('#qc-pet-host');var sr=h&&h.shadowRoot;" +
                    "var b=sr&&sr.querySelector('.qc-bot-bubble');" +
                    "return JSON.stringify({show:b?b.dataset.show:''," +
                    "txt:b?((b.querySelector('.qc-bot-bubble-txt')||b).textContent||''):''});})()"
                  );
                  console.log('say-bubble:', bub);
                  if (process.env.PANEL_MAIN_SHOT) {
                    try {
                      const im = await win.capturePage();
                      fs.writeFileSync(process.env.PANEL_MAIN_SHOT, im.toPNG());
                      console.log('main-shot ok');
                    } catch (e) {}
                  }
                }
              }
              if (process.env.PANEL_TAB) {
                const tab = String(process.env.PANEL_TAB).replace(/[^a-z]/g, '');
                await w.webContents.executeJavaScript(
                  "(function(){var b=document.querySelector('.tabs [data-tab=\"" + tab + "\"]');if(b)b.click();})()"
                );
                await new Promise((r) => setTimeout(r, 500));
              }
              if (process.env.PANEL_DIAG) {
                const d = await w.webContents.executeJavaScript(
                  "(function(){var o=document.querySelector('.onboard');var b=document.getElementById('obJoin');" +
                  "var r=b?b.getBoundingClientRect():null;return JSON.stringify({" +
                  "win:[innerWidth,innerHeight]," +
                  "app:document.querySelector('.app').clientHeight," +
                  "main:document.querySelector('.main').clientHeight," +
                  "pane:document.querySelector('.pane').clientHeight," +
                  "chat:document.getElementById('tab-chat').clientHeight," +
                  "onboard:[o.clientHeight,o.scrollHeight]," +
                  "join:r?[Math.round(r.top),Math.round(r.bottom)]:null});})()"
                );
                console.log('panel-diag:', d);
              }
              const img = await w.capturePage();
              fs.writeFileSync(process.env.PANEL_SHOT, img.toPNG());
              console.log('panel-shot ok');
            } catch (err) {
              console.error('panel shot failed', err);
            }
            app.quit();
          }, wait);
        });
      }, 400);
    }

    // 调试用：CLEAR_POMO=1 清掉残留的计时（测试时种进去的）
    if (process.env.CLEAR_POMO) {
      win.webContents.once('did-finish-load', () => {
        setTimeout(async () => {
          try {
            await win.webContents.executeJavaScript(
              "(function(){var s=JSON.parse(localStorage.getItem('qc.pet.store')||'{}');" +
              "delete s.qcPomo;localStorage.setItem('qc.pet.store',JSON.stringify(s));return 'ok';})()"
            );
            console.log('CLEAR_POMO=ok');
          } catch (e) { console.error(e); }
          app.quit();
        }, 900);
      });
    }

    // 调试用：WARDROBE_SHOT=路径 打开装扮面板并截图
    if (process.env.WARDROBE_SHOT) {
      setTimeout(async () => {
        try {
          send({ type: 'wardrobe' });
          await new Promise((r) => setTimeout(r, 700));
          const img = await win.capturePage();
          fs.writeFileSync(process.env.WARDROBE_SHOT, img.toPNG());
          const errs = await win.webContents.executeJavaScript(
            'JSON.stringify(window.__petErrors || [])'
          );
          console.log('wardrobe-errors:', errs);
        } catch (err) {
          console.error('wardrobe shot failed', err);
        }
        app.quit();
      }, 1300);
    }

    /* 调试用：PERF_TEST=<动作id> 播一个表演并每 500ms 采样状态 */
    if (process.env.PERF_TEST) {
      setTimeout(() => {
        const id = String(process.env.PERF_TEST);
        send({ type: 'perform', id: id });
        const t0 = Date.now();
        if (process.env.PERF_FOCUS) {
          setTimeout(() => {
            try {
              win.webContents.executeJavaScript(
                "(function(){var b=document.querySelector('#qc-pet-host').shadowRoot.querySelector('.qc-bot');" +
                "b.dataset.focus='1';return 1;})()"
              );
              console.log('perf-focus injected');
            } catch (e) {}
          }, 2000);
        }
        if (process.env.PERF_MOOD) {
          setTimeout(() => {
            try {
              win.webContents.executeJavaScript(
                "window.__QC.mascot.setMood(" + JSON.stringify(String(process.env.PERF_MOOD)) + ")"
              );
              console.log('perf-mood injected');
            } catch (e) {}
          }, 2000);
        }
        const iv = setInterval(async () => {
          try {
            const st = await win.webContents.executeJavaScript(
              "(function(){var h=document.querySelector('#qc-pet-host');var sr=h&&h.shadowRoot;" +
              "var b=sr&&sr.querySelector('.qc-bot');if(!b)return 'none';" +
              "return JSON.stringify({p:b.dataset.performance||'',st:b.dataset.state||''," +
              "mood:b.dataset.mood||'',stage:b.dataset.stage||'',prep:b.dataset.preparing||''});})()"
            );
            const b = win.getBounds();
            console.log('perf', Date.now() - t0, st, 'h=' + b.height);
          } catch (e) {}
        }, 500);
        setTimeout(() => { clearInterval(iv); app.quit(); }, 14000);
      }, 2600);
    }

    /* 调试用：PEER_LOOK_TEST=1 进房 8 秒后给自己换一套装，
       验证 appearance 消息会不会同步到对面（不是只靠 hello 带一次）。 */
    if (process.env.PEER_LOOK_TEST) {
      setTimeout(() => {
        try {
          win.webContents.executeJavaScript(
            "(function(){var h=document.querySelector('#qc-pet-host');var sr=h&&h.shadowRoot;" +
            "var b=sr&&sr.querySelector('.qc-bot');if(!b)return 0;" +
            "b.dataset.skin='mint';b.dataset.hat='crown';return 1;})()"
          ).then((n) => console.log('look-test applied=' + n));
        } catch (e) {}
      }, 8000);
    }

    /* 调试用：PEER_SHAKE_SELFTEST=1 晃自己的桌宠窗口，验证 SetWindowPos 真生效。
       不碰别人的前台窗口 —— 测试时最容易误伤的就是这一点。 */
    if (process.env.PEER_SHAKE_SELFTEST && prank) {
      setTimeout(() => {
        try {
          prank._ensureFiles();
          const buf = win.getNativeWindowHandle();
          const hwnd = buf.length >= 8
            ? buf.readBigUInt64LE(0).toString()
            : String(buf.readUInt32LE(0));
          console.log('shake-selftest hwnd=' + hwnd);
          execFile(
            'powershell.exe',
            ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden',
              '-File', prank.shakeFile, '-Hwnd', hwnd, '-Dx', '8', '-Times', '4'],
            { windowsHide: true, timeout: 8000 },
            (err, so, se) => {
              console.log('shake-selftest out=' + String(so).trim() +
                ' err=' + String(se).trim().slice(0, 160));
              app.quit();
            }
          );
        } catch (e) {
          console.log('shake-selftest failed: ' + e.message);
          app.quit();
        }
      }, 1500);
    }

    /* 调试用：PEER_FAKE=1 + PEERS_SHOT=路径，喂 3 个假成员，截一张访客层然后退出。
       这是 M1 的离线验收：不用联网就能验证坐标、入场、气泡和透明度。 */
    if (process.env.PEERS_SHOT) {
      const shotMs = Math.max(400, Number(process.env.PEERS_SHOT_MS) || 4200);
      setTimeout(async () => {
        try {
          const w = peerHub && peerHub.overlay;
          if (w && !w.isDestroyed()) {
            const img = await w.capturePage();
            fs.writeFileSync(process.env.PEERS_SHOT, img.toPNG());
            /* 调试用：替身接触结束后，本体的 opacity 必须回到 1 */
            if (process.env.PEER_CHECK_MAIN && win && !win.isDestroyed()) {
              const op = await win.webContents.executeJavaScript(
                "(function(){var h=document.querySelector('#qc-pet-host');var sr=h&&h.shadowRoot;" +
                "var b=sr&&sr.querySelector('.qc-bot');" +
                "return b?JSON.stringify({op:getComputedStyle(b).opacity,inline:b.style.opacity}):'none';})()"
              );
              console.log('main-ghost:', op);
            }
            const errs = await w.webContents.executeJavaScript(
              'JSON.stringify(window.__petErrors || [])'
            );
            const count = await w.webContents.executeJavaScript(
              "(function(){var h=document.querySelector('#qc-pet-host');" +
              "return h&&h.shadowRoot?h.shadowRoot.querySelectorAll('.qc-peer').length:-1;})()"
            );
            const props = await w.webContents.executeJavaScript(
              "(function(){var h=document.querySelector('#qc-pet-host');var sr=h&&h.shadowRoot;" +
              "if(!sr)return 'no-shadow';" +
              "return JSON.stringify({portal:sr.querySelectorAll('.qc-peer-portal').length," +
              "door:sr.querySelectorAll('.qc-peer-door').length," +
              "dust:sr.querySelectorAll('.qc-peer-dust').length," +
              "burst:sr.querySelectorAll('.qc-peer-burst').length," +
              "queue:sr.querySelectorAll('[data-queue]').length," +
              "self:sr.querySelectorAll('[data-self]').length," +
              "entering:sr.querySelectorAll('[data-entering]').length," +
              "epic:sr.querySelectorAll('.qc-epic').length," +
              "stats:(window.__QC&&window.__QC.director)?window.__QC.director.stats:null});})()"
            );
            console.log('peers-count:', count);
            console.log('peers-props:', props);
            /* 逐只节点的实际落点：入场和替身接触出问题时，只有这个能说明它在哪 */
            const boxes = await w.webContents.executeJavaScript(
              "(function(){var h=document.querySelector('#qc-pet-host');var sr=h&&h.shadowRoot;" +
              "if(!sr)return '[]';var out=[];sr.querySelectorAll('.qc-peer').forEach(function(n){" +
              "var sb=n.querySelector('.qc-peer-scale');var r=(sb||n).getBoundingClientRect();" +
              "out.push({nick:(n.querySelector('.qc-name')||{}).textContent||''," +
              "x:Math.round(r.x),y:Math.round(r.y),op:getComputedStyle(n).opacity," +
              /* opb 是本体（.qc-peer-scale）的透明度：隐身只看这一层，根节点仍是 1 */
              "hid:n.dataset.hid||'',opb:getComputedStyle(n.querySelector('.qc-peer-scale')||n).opacity," +
              "sk:((n.querySelector('.qc-bot')||{}).dataset||{}).skin||''," +
              "hat:((n.querySelector('.qc-bot')||{}).dataset||{}).hat||''," +
              "anims:(n.getAnimations?n.getAnimations().map(function(a){return Math.round(a.currentTime||0)+'/'+Math.round(a.effect.getTiming().duration);}).join(','):'')," +
              "self:n.dataset.self||'',q:n.dataset.queue||''});});return JSON.stringify(out);})()"
            );
            console.log('peers-boxes:', boxes);
            console.log('peers-errors:', errs);
          } else {
            console.log('peers-shot: no overlay');
          }
        } catch (err) {
          console.error('peers shot failed', err);
        }
        app.quit();
      }, shotMs);
    }

    // 分辨率/显示器变化后重新收进屏幕内
    const restoreOnDisplayChange = () => {
      if (!win) return;
      stage?.restore('display');
      const b = win.getBounds();
      const p = clampToScreen(b.x, b.y);
      moveWindow(win, p.x, p.y, WIN_W, WIN_H);
      state = p;
      writeState();
      tellSide(true);
      if (peerHub) peerHub.reposition();
    };
    screen.on('display-metrics-changed', restoreOnDisplayChange);
    screen.on('display-removed', restoreOnDisplayChange);
    screen.on('display-added', restoreOnDisplayChange);
  });

  app.on('window-all-closed', () => {
    // 托盘常驻，不退出
  });

  app.on('will-quit', () => {
    try { stage?.restore('quit'); } catch (e) {}
    try { roomChat?.flush(); } catch (e) {}
    try { peerGroups?.flushNow(); } catch (e) {}
    /* 「最后在线」平时一分钟才落一次盘，刚好在两次之间退出会丢最近一分钟。
       退出前强制补写一次，好友那边看到的时间才不会停在更早。 */
    try { if (friends) { friends.lastPersist = 0; friends.touch(Date.now()); } } catch (e) {}
    try { peerHub?.close(); } catch (e) {}
    /* 先停订阅再退出：mailbox.close() 会刷盘，别让 outbox 停在半个事务上 */
    try { if (mailService) mailService.stop(); } catch (e) {}
    /* 只有 auto 模式才在退出时替换；notify 模式留给用户自己点 */
    try {
      if (updater && loadConfig().peerUpdateMode === 'auto') updater.applyOnQuit();
    } catch (e) {}
    try { globalShortcut.unregisterAll(); } catch (e) {}
    try { appWatch.stop(); } catch (e) {}
    try { bridge.stop(); } catch (e) {}
  });
}

// marker-test
