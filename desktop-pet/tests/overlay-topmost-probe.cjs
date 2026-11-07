'use strict';

/* 验证 moveTop()/setAlwaysOnTop() 对 WS_EX_TOPMOST 的真实影响。
   探针直接读 Win32 扩展样式，不依赖 Electron 自己的 isAlwaysOnTop()。 */

const { app, BrowserWindow, screen } = require('electron');
const { execFileSync } = require('child_process');
const path = require('path');

const PS = path.join(__dirname, 'win-style-probe.ps1');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function hwndOf(win) {
  const buf = win.getNativeWindowHandle();
  return (buf.length === 8 ? buf.readBigUInt64LE(0) : BigInt(buf.readUInt32LE(0))).toString();
}

function style(win) {
  const out = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', PS, '-Hwnd', hwndOf(win)],
    { encoding: 'utf8', windowsHide: true });
  return JSON.parse(out.trim().split(/\r?\n/).filter(Boolean).pop());
}

let fail = 0;
function expect(name, win, wantTopmost) {
  const s = style(win);
  const ok = s.topmost === wantTopmost;
  if (!ok) fail++;
  console.log((ok ? '  ok   ' : '  FAIL ') + name + '  topmost=' + s.topmost + '  (期望 ' + wantTopmost + ')  ex=' + s.exStyle);
  return s;
}

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const b = screen.getPrimaryDisplay().bounds;
  const win = new BrowserWindow({
    x: b.x + 120, y: b.y + 120, width: 520, height: 320,
    frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
    resizable: false, movable: false, skipTaskbar: true, focusable: false,
    alwaysOnTop: true, show: false,
    webPreferences: { backgroundThrottling: false }
  });
  win.setAlwaysOnTop(true);
  win.setIgnoreMouseEvents(true, { forward: true });
  await win.loadURL('data:text/html,<body style="background:transparent"></body>');
  win.showInactive();
  await sleep(400);

  console.log('WS_EX_TOPMOST 真实状态（这决定覆盖层会不会被浏览器盖住）');
  console.log('electron isAlwaysOnTop() = ' + win.isAlwaysOnTop());

  expect('创建后', win, true);

  /* 关键：我们每次抬升都是 moveTop() 再 setAlwaysOnTop(true) */
  win.moveTop();
  await sleep(120);
  const afterMove = expect('只调 moveTop() 之后', win, true);

  win.setAlwaysOnTop(true);
  await sleep(150);
  expect('moveTop 之后再 setAlwaysOnTop(true)', win, true);

  /* 试图强制重设：先关再开 */
  win.setAlwaysOnTop(false);
  win.setAlwaysOnTop(true);
  await sleep(150);
  expect('setAlwaysOnTop(false) → (true) 强制重设', win, true);

  /* raise() 现在的实现就是这两步 */
  win.moveTop();
  win.setAlwaysOnTop(true);
  await sleep(150);
  const afterRaise = expect('raise() 的完整实现', win, true);

  console.log('\n=== 结论 ===');
  console.log('moveTop 之后 topmost=' + afterMove.topmost + '，再 setAlwaysOnTop(true) 后 topmost=' + afterRaise.topmost);
  if (!afterMove.topmost && !afterRaise.topmost) {
    console.log('→ 确认缺陷：moveTop() 会清掉 WS_EX_TOPMOST，而随后的 setAlwaysOnTop(true) 因为 Electron 内部状态仍是 true 被当成无操作，窗口永久失去置顶。');
  }
  console.log('失败用例 ' + fail);
  app.exit(0);
});
