/* ============================================================
 * 桌宠外壳（Electron 主进程）
 * ------------------------------------------------------------
 * 只做窗口这一件事：
 *   - 透明、无边框、置顶、不占任务栏
 *   - 拖拽时整窗移动
 *   - 空白处点击穿透（不然会挡住底下所有窗口）
 * 业务逻辑一律不写在这里。
 * ============================================================ */
const { app, BrowserWindow, ipcMain, screen, Tray, Menu, nativeImage, session } = require('electron');
const path = require('path');
const fs = require('fs');

/* 窗口比机器人本身大一圈：左边和上边要留给气泡。
   整页再放大 1.5 倍，让 50px 的机器人看起来像 75px 的桌宠 */
const WIN_W = 520;
const WIN_H = 420;
const ZOOM = 1.5;

let win = null;
let tray = null;
let dragOffset = null;
let state = { x: null, y: null };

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
  return { x: a.x + a.width - WIN_W - 16, y: a.y + a.height - WIN_H - 16 };
}

/* 换显示器 / 分辨率变了以后，别让它停在屏幕外面找不着 */
function clampToScreen(x, y) {
  const center = { x: Math.round(x + WIN_W / 2), y: Math.round(y + WIN_H / 2) };
  const a = screen.getDisplayNearestPoint(center).workArea;
  return {
    x: Math.min(Math.max(x, a.x - 24), a.x + a.width - WIN_W + 24),
    y: Math.min(Math.max(y, a.y - 24), a.y + a.height - WIN_H + 24)
  };
}

function createWindow() {
  readState();
  const pos = (state.x == null) ? defaultPos() : clampToScreen(state.x, state.y);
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

  win.setAlwaysOnTop(true);
  win.setMenuBarVisibility(false);
  // 默认整窗穿透；渲染层鼠标移到机器人身上再打开
  win.setIgnoreMouseEvents(true, { forward: true });

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  win.webContents.on('did-finish-load', () => {
    // 放大整页：气泡、动画、点击区域一起等比放大，不用改机器人任何尺寸
    win.webContents.setZoomFactor(ZOOM);

    // 调试用：PET_SHOT=路径 启动时，截一张窗口自身的图然后退出（验证透明通道）
    if (process.env.PET_SHOT) {
      setTimeout(() => send({ type: 'pomo', action: 'focus', min: 25 }), 700);
      setTimeout(async () => {
        try {
          const img = await win.capturePage();
          fs.writeFileSync(process.env.PET_SHOT, img.toPNG());
          const errs = await win.webContents.executeJavaScript(
            'JSON.stringify(window.__petErrors || [])'
          );
          console.log('renderer-errors:', errs);
        } catch (err) {
          console.error('capture failed', err);
        }
        app.quit();
      }, 2400);
    }
  });

  win.once('ready-to-show', () => {
    win.showInactive();   // 出现时不抢焦点
  });

  win.on('closed', () => { win = null; });
}

/* ---------------- 托盘 ---------------- */

function send(cmd) {
  if (win && !win.isDestroyed()) win.webContents.send('pet:cmd', cmd);
}

function pomoSubmenu() {
  return {
    label: '番茄钟',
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

function menuTemplate() {
  return [
    pomoSubmenu(),
    { type: 'separator' },
    { label: '显示 / 隐藏', click: toggleWin },
    { label: '回到右下角', click: recenter },
    { type: 'separator' },
    { label: '退出', click: () => app.quit() }
  ];
}

function toggleWin() {
  if (!win) return;
  if (win.isVisible()) win.hide();
  else win.showInactive();
}

function recenter() {
  if (!win) return;
  const p = defaultPos();
  win.setPosition(p.x, p.y);
  state = p;
  writeState();
  win.showInactive();
}

function createTray() {
  const iconPath = path.join(__dirname, '..', 'quiz-copilot', 'icons', 'icon32.png');
  let img = nativeImage.createFromPath(iconPath);
  if (img.isEmpty()) img = nativeImage.createEmpty();

  tray = new Tray(img.resize({ width: 16, height: 16 }));
  tray.setToolTip('QuizCopilot 桌宠');
  tray.setContextMenu(Menu.buildFromTemplate(menuTemplate()));
  tray.on('click', toggleWin);
}

/* ---------------- 渲染层通信 ---------------- */

ipcMain.on('pet:setInteractive', (e, on) => {
  if (!win || e.sender !== win.webContents) return;
  win.setIgnoreMouseEvents(!on, { forward: true });
});

ipcMain.on('pet:dragStart', (e, sx, sy) => {
  if (!win || e.sender !== win.webContents) return;
  const b = win.getBounds();
  dragOffset = { x: sx - b.x, y: sy - b.y };
});

ipcMain.on('pet:dragMove', (e, sx, sy) => {
  if (!win || !dragOffset || e.sender !== win.webContents) return;
  win.setPosition(Math.round(sx - dragOffset.x), Math.round(sy - dragOffset.y));
});

ipcMain.on('pet:dragEnd', (e) => {
  if (!win || e.sender !== win.webContents) return;
  dragOffset = null;
  const b = win.getBounds();
  const p = clampToScreen(b.x, b.y);
  state = p;
  writeState();
  if (p.x !== b.x || p.y !== b.y) win.setPosition(p.x, p.y);
});

ipcMain.on('pet:ctxmenu', (e) => {
  if (!win || e.sender !== win.webContents) return;
  Menu.buildFromTemplate(menuTemplate()).popup({ window: win });
});

ipcMain.on('pet:quit', () => app.quit());

/* ---------------- 生命周期 ---------------- */

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { win.showInactive(); }
  });

  app.whenReady().then(() => {
    // Windows 上要有 AppUserModelID，系统通知才会真的弹出来
    app.setAppUserModelId('com.quizcopilot.pet');

    // file:// 页面默认拿不到通知权限，这里放行
    try {
      session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
        callback(permission === 'notifications');
      });
    } catch (e) {}

    createWindow();
    createTray();

    // 分辨率/显示器变化后重新收进屏幕内
    screen.on('display-metrics-changed', () => {
      if (!win) return;
      const b = win.getBounds();
      const p = clampToScreen(b.x, b.y);
      win.setPosition(p.x, p.y);
      state = p;
      writeState();
    });
  });

  app.on('window-all-closed', () => {
    // 托盘常驻，不退出
  });
}
