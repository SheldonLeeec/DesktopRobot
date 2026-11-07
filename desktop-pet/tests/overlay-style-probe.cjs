/* 系统层探针：直接读取覆盖层窗口的扩展样式，验证
   「我们以为已经取消穿透」和「Windows 实际状态」是否一致。

   背景：0.22.8 的日志里出现 take=1 / ignore=false，但渲染层再也收不到
   pointerdown。如果此时 WS_EX_TRANSPARENT 仍然挂着，就是 Electron 的
   setIgnoreMouseEvents 没真正生效 —— 这是自动化 sendInputEvent 这类
   做法永远测不出来的东西。

   这个脚本不需要移动用户鼠标，只读窗口样式。 */

'use strict';

const { app, BrowserWindow, screen } = require('electron');
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const PS = path.join(__dirname, 'win-style-probe.ps1');
const results = [];
let fails = 0;

function hwndOf(win) {
  const buf = win.getNativeWindowHandle();
  return buf.length === 8 ? buf.readBigUInt64LE(0) : BigInt(buf.readUInt32LE(0));
}

function probe(win) {
  const h = hwndOf(win).toString();
  const out = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', PS, '-Hwnd', h], {
    encoding: 'utf8',
    windowsHide: true
  });
  return JSON.parse(out.trim().split(/\r?\n/).filter(Boolean).pop());
}

function check(name, win, wantTransparent) {
  const p = probe(win);
  const ok = p.transparent === wantTransparent;
  if (!ok) fails++;
  results.push({ name, want: wantTransparent ? 'transparent' : 'interactive', got: p.transparent ? 'transparent' : 'interactive', ok, exStyle: p.exStyle, layered: p.layered, topmost: p.topmost });
  console.log((ok ? '  ok   ' : '  FAIL ') + name + '  want=' + (wantTransparent ? '穿透' : '可点') +
    '  actual=' + (p.transparent ? '穿透' : '可点') + '  ex=' + p.exStyle +
    ' layered=' + p.layered + ' topmost=' + p.topmost);
  return p;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const d = screen.getPrimaryDisplay();
  const b = d.bounds;
  const win = new BrowserWindow({
    x: b.x + 100,
    y: b.y + 100,
    width: 600,
    height: 400,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    focusable: false,
    alwaysOnTop: true,
    show: false,
    webPreferences: { backgroundThrottling: false }
  });
  win.setAlwaysOnTop(true);
  win.setIgnoreMouseEvents(true, { forward: true });
  await win.loadURL('data:text/html,<body style="background:transparent">probe</body>');
  win.showInactive();
  await sleep(400);

  console.log('覆盖层样式探针（真实 Win32 扩展样式）');
  console.log('hwnd=' + hwndOf(win).toString() + '  class=' + probe(win).class);

  /* 1. 初始穿透 */
  check('初始 setIgnoreMouseEvents(true)', win, true);

  /* 2. 取消穿透 */
  win.setIgnoreMouseEvents(false);
  await sleep(150);
  check('setIgnoreMouseEvents(false)', win, false);

  /* 3. 反复切换 30 轮（真实使用里 120ms 轮询会不停切） */
  for (let i = 0; i < 30; i++) {
    win.setIgnoreMouseEvents(true, { forward: true });
    win.setIgnoreMouseEvents(false);
  }
  await sleep(200);
  check('连续切换 30 轮后', win, false);

  /* 4. 抬升层级（打开浏览器后我们就是这么干的） */
  win.moveTop();
  win.setAlwaysOnTop(true);
  await sleep(200);
  check('moveTop + setAlwaysOnTop 之后', win, false);

  /* 5. 隐藏再显示（房间没人时 _hide，有人时 _show） */
  win.hide();
  await sleep(120);
  win.showInactive();
  await sleep(250);
  check('hide + showInactive 之后', win, false);

  /* 6. 内容保护（peerNoCapture 默认开启） */
  try { win.setContentProtection(true); } catch (e) {}
  await sleep(200);
  check('setContentProtection(true) 之后', win, false);

  /* 7. 内容保护 + 抬升 + 隐藏显示 组合 */
  win.setContentProtection(true);
  win.moveTop();
  win.setAlwaysOnTop(true);
  win.hide();
  await sleep(120);
  win.showInactive();
  await sleep(300);
  check('内容保护+抬升+隐藏显示 组合', win, false);

  /* 8. 同一 tick 内连切 20 次（轮询与 mousemove 抢写时会出现） */
  for (let i = 0; i < 20; i++) { win.setIgnoreMouseEvents(true); win.setIgnoreMouseEvents(false); }
  win.setIgnoreMouseEvents(true);
  win.setIgnoreMouseEvents(false);
  await sleep(200);
  check('同 tick 抢写 20 次', win, false);

  /* 9. 再切真穿透，确认探针不是恒 false */
  win.setIgnoreMouseEvents(true, { forward: true });
  await sleep(200);
  check('再看一次 setIgnoreMouseEvents(true)', win, true);

  console.log('\n=== 汇总 ===');
  console.log('用例 ' + results.length + '  失败 ' + fails);
  if (fails) {
    console.log('\n哪些操作把「可点」状态弄丢了：');
    for (const r of results) if (!r.ok) console.log(' - ' + r.name + '  ex=' + r.exStyle);
  }
  app.exit(fails ? 1 : 0);
});
