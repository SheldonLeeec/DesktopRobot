/* ============================================================
 * 桌宠外壳（Electron 主进程）
 * ------------------------------------------------------------
 * 只做窗口这一件事：
 *   - 透明、无边框、置顶、不占任务栏
 *   - 拖拽时整窗移动
 *   - 空白处点击穿透（不然会挡住底下所有窗口）
 * 业务逻辑一律不写在这里。
 * ============================================================ */
const { app, BrowserWindow, ipcMain, screen, Tray, Menu, nativeImage, session, globalShortcut } = require('electron');
const path = require('path');
const fs = require('fs');

/* 窗口比机器人本身大一圈：左右两侧都要能放下气泡（气泡最宽 240 + 间距 54）。
   机器人钉在窗口中偏右的位置，靠屏幕左缘时气泡翻到右边也不会被裁 */
const WIN_W = 990;
const WIN_H = 420;
const ZOOM = 1.5;

const CSS_BOT_X = 300;      // 机器人在窗口内的 CSS 横坐标
const CSS_BOT_W = 50;
const CSS_BOT_Y = 210;
const CSS_BOT_H = 52;

let win = null;
let tray = null;
let pomoWin = null;      // 番茄钟窗口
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
  return {
    x: a.x + a.width - PET_BOX.right - 4,
    y: a.y + a.height - PET_BOX.bottom - 4
  };
}

/* 机器人在窗口里的位置（DIP 像素）= CSS 坐标 × 1.5。
   夹边界必须按「机器人的框」算，不能按窗口算——窗口两侧全是给气泡留的空白。 */
const PET_BOX = {
  left: Math.round(CSS_BOT_X * ZOOM),
  top: Math.round(CSS_BOT_Y * ZOOM),
  right: Math.round((CSS_BOT_X + CSS_BOT_W) * ZOOM),
  bottom: Math.round((CSS_BOT_Y + CSS_BOT_H) * ZOOM)
};

/* 任务栏自动隐藏时 workArea 和 bounds 一样高，等于没给任务栏留位置，
   这时候自己补一段，否则机器人会被弹出来的任务栏盖住 */
function bottomReserve(d) {
  return d.workArea.height >= d.bounds.height ? 52 : 0;
}

/* 换显示器 / 分辨率变了以后，别让它停在屏幕外面找不着 */
function clampToScreen(x, y) {
  const center = { x: Math.round(x + WIN_W / 2), y: Math.round(y + WIN_H / 2) };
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

/* 气泡朝哪边：靠屏幕左缘时右边才放得下，其余情况都在左边 */
let bubbleSide = null;

function tellSide(force) {
  if (!win || win.isDestroyed()) return;
  const b = win.getBounds();
  const petX = b.x + PET_BOX.left;
  const a = screen.getDisplayNearestPoint({ x: petX, y: b.y + PET_BOX.top }).workArea;
  const need = Math.round((240 + 54) * ZOOM);     // 气泡最大宽度 + 与机器人间距
  const side = (petX - need < a.x + 4) ? 'right' : 'left';
  if (!force && side === bubbleSide) return;
  bubbleSide = side;
  try { win.webContents.send('pet:side', side); } catch (e) {}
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
    tellSide();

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

function menuTemplate(forTray) {
  const items = [
    { label: '番茄钟面板', click: openPomo },
    { label: '装扮…', click: () => send({ type: 'wardrobe' }) },
    { label: '回到右下角', click: recenter },
    { type: 'separator' },
    { label: '设置…', click: openSettings }
  ];

  // 快速开始和显隐只放在托盘：菜单短一点，少点误触
  if (forTray) {
    items.push({ type: 'separator' });
    items.push(quickPomoSubmenu());
    items.push({ type: 'separator' });
    items.push({ label: '显示 / 隐藏', click: toggleWin });
  }

  items.push({ type: 'separator' });
  items.push({ label: '退出', click: () => app.quit() });
  return items;
}

let hintedHide = false;

function toggleWin() {
  if (!win) return;
  if (win.isVisible()) {
    win.hide();
    // 藏起来就找不回来了（skipTaskbar + 托盘图标可能缩在 ^ 里），所以留一句话
    if (!hintedHide && tray && tray.displayBalloon) {
      hintedHide = true;
      try {
        tray.displayBalloon({
          title: '桌宠收起来了',
          content: '点托盘图标，或按 Ctrl+Alt+Q 叫它回来'
        });
      } catch (e) {}
    }
  } else {
    win.show();
    win.focus();
  }
}

function recenter() {
  if (!win) return;
  const p = defaultPos();
  win.setBounds({ x: p.x, y: p.y, width: WIN_W, height: WIN_H });
  state = p;
  writeState();

  if (!win.isVisible()) win.show();

  // 菜单关闭时系统会重排 z 序，alwaysOnTop 有时不生效，
  // 表现就是「位置对了但看不见」——等菜单收完再提一次层级
  win.setAlwaysOnTop(true);
  win.moveTop();
  if (win.webContents) win.webContents.invalidate();   // 透明窗口移动后偶尔不重绘
  setTimeout(() => {
    if (!win || win.isDestroyed()) return;
    win.setAlwaysOnTop(true);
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
  temperature: 0.7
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

ipcMain.handle('chat:send', async (e, messages) => {
  const cfg = loadConfig();
  if (!cfg.apiKey) return { ok: false, error: 'no-key' };

  const base = String(cfg.baseUrl || '').replace(/\/+$/, '');
  const url = /\/chat\/completions$/i.test(base) ? base : base + '/chat/completions';

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + cfg.apiKey
      },
      body: JSON.stringify({
        model: cfg.model,
        temperature: Number(cfg.temperature) || 0.7,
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

ipcMain.handle('settings:get', () => loadConfig());
ipcMain.handle('settings:save', (e, cfg) => ({ ok: saveConfig(Object.assign({}, DEFAULT_CONFIG, cfg || {})) }));

/* ---------------- 设置窗口 ---------------- */

let settingsWin = null;

function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show();
    settingsWin.focus();
    return;
  }

  settingsWin = new BrowserWindow({
    width: 460,
    height: 420,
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

/* ---------------- 渲染层通信 ---------------- */

/* 记录当前的穿透状态：拖动时反复调用 setIgnoreMouseEvents 会让 Windows
   重建分层窗口，指针捕获被打断，拖到一半就断——所以只在真的变化时才调 */
let ignoreState = true;

ipcMain.on('pet:setInteractive', (e, on) => {
  if (!win || e.sender !== win.webContents) return;
  const ignore = !on;
  if (ignore === ignoreState) return;
  ignoreState = ignore;
  win.setIgnoreMouseEvents(ignore, { forward: true });
});

/* 拖动：主进程直接跟鼠标位置。
   渲染层的 e.screenX 会受页面 zoom 影响（我们用了 1.5），换算容易错，
   干脆完全不信任它——用系统光标坐标，窗口自己贴上去。 */
let followTimer = null;
let followTarget = null;
let followOffset = null;
let sideTick = 0;

function startFollow(target) {
  if (!target || target.isDestroyed()) return;
  const b = target.getBounds();
  const p = screen.getCursorScreenPoint();
  followTarget = target;
  followOffset = { x: p.x - b.x, y: p.y - b.y };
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
      followTarget.setPosition(p.x, p.y);
      // 拖到屏幕左缘时要及时把气泡翻到右边，否则会被屏幕切掉；
      // 每 8 帧（约 64ms）算一次，够跟手也不至于刷爆 IPC
      if (++sideTick % 8 === 0) tellSide();
    } else {
      followTarget.setPosition(nx, ny);
    }
  }, 8);
}

function stopFollow() {
  if (followTimer) { clearInterval(followTimer); followTimer = null; }
  followTarget = null;
  followOffset = null;
}

ipcMain.on('pet:dragStart', (e) => {
  if (!win || e.sender !== win.webContents) return;
  startFollow(win);
});

ipcMain.on('pet:dragMove', () => {});   // 位置已由主进程接管

/* 松手时贴边：离边缘 56px 以内就直接吸过去。
   拖到一半被打断时，也能靠这一下贴住 */
function snapToEdges(p) {
  const d = screen.getDisplayNearestPoint({ x: p.x + PET_BOX.left, y: p.y + PET_BOX.top });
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
  const p = snapToEdges(clampToScreen(b.x, b.y));
  state = p;
  writeState();
  if (p.x !== b.x || p.y !== b.y) win.setPosition(p.x, p.y);

  // 系统偶尔会把窗口撑大（实测出现过 1008×450），尺寸一乱，后面所有换算都会偏
  if (b.width !== WIN_W || b.height !== WIN_H) {
    win.setBounds({ x: p.x, y: p.y, width: WIN_W, height: WIN_H });
  }
  tellSide();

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
ipcMain.on('pet:focus', () => {
  if (!win || win.isDestroyed()) return;
  if (!win.isVisible()) win.show();
  win.setAlwaysOnTop(true);
  win.moveTop();
  win.focus();
});
ipcMain.on('pomo:dragStart', () => startFollow(pomoWin));
ipcMain.on('pomo:dragEnd', () => stopFollow());

/* 窗口跟着卡片高度走：透明区域不会盖住底下的东西 */
ipcMain.on('pomo:resize', (e, h) => {
  if (!pomoWin || pomoWin.isDestroyed()) return;
  const maxH = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea.height - 40;
  const H = Math.max(220, Math.min(Math.round(Number(h) || 640), maxH));
  const b = pomoWin.getBounds();
  if (b.height === H) return;
  pomoWin.setBounds({ x: b.x, y: b.y, width: b.width, height: H });
});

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

    // 第一次启动把配置写出来，方便直接改文件
    if (!fs.existsSync(configFile())) saveConfig(DEFAULT_CONFIG);

    // 藏起来以后还能叫回来：全局快捷键，任何界面都生效
    try {
      globalShortcut.register('CommandOrControl+Alt+Q', toggleWin);
    } catch (e) {}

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
