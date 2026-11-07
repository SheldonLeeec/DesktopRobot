'use strict';

/* 用真实系统鼠标输入（SetCursorPos + mouse_event）打覆盖层同款窗口，
   验证 pointerdown / pointermove / pointerup 会不会被送达。

   为什么必须这么做：sendInputEvent 是直接注入渲染进程的，
   绕过了 Windows 的窗口命中、层叠、激活逻辑，永远测不出
   「窗口在视觉上看得见、但系统不把鼠标给它」这一类问题。 */

const { app, BrowserWindow, screen } = require('electron');
const { execFileSync } = require('child_process');
const path = require('path');

const PS = path.join(__dirname, 'win-drag.ps1');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let events = [];

function realDrag(x1, y1, x2, y2) {
  execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', PS,
    '-X1', String(x1), '-Y1', String(y1), '-X2', String(x2), '-Y2', String(y2)],
    { encoding: 'utf8', windowsHide: true });
}

const PAGE = `<!doctype html><html><body style="margin:0;background:transparent">
<div id="pad" style="position:fixed;inset:0;background:rgba(0,0,0,0.01);cursor:grab"></div>
<script>
  const log = (s) => console.log('PE ' + s);
  window.addEventListener('pointerdown', e => log('down ' + e.clientX + ',' + e.clientY + ' id=' + e.pointerId));
  window.addEventListener('pointermove', e => log('move ' + e.clientX + ',' + e.clientY));
  window.addEventListener('pointerup', e => log('up ' + e.clientX + ',' + e.clientY));
  window.addEventListener('pointercancel', e => log('cancel'));
  window.addEventListener('lostpointercapture', e => log('lostcapture'));
  window.addEventListener('mousedown', e => log('mdown'));
  window.addEventListener('mouseup', e => log('mup'));
  window.addEventListener('mouseleave', e => log('leave'));
  window.addEventListener('blur', e => log('blur'));
  log('ready');
</script></body></html>`;

let fail = 0;
function expectCase(name, want) {
  const got = {
    down: events.filter((e) => e.startsWith('down')).length,
    move: events.filter((e) => e.startsWith('move')).length,
    up: events.filter((e) => e.startsWith('up')).length
  };
  const ok = got.down >= want.down && got.move >= want.move && got.up >= want.up;
  if (!ok) fail++;
  console.log((ok ? '  ok   ' : '  FAIL ') + name + '  down=' + got.down + ' move=' + got.move + ' up=' + got.up +
    (ok ? '' : '  期望至少 down=' + want.down + ' move=' + want.move + ' up=' + want.up));
  return ok;
}

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const d = screen.getPrimaryDisplay();
  const b = d.bounds;
  const X = b.x + 160, Y = b.y + 160, W = 760, H = 520;

  const overlay = new BrowserWindow({
    x: X, y: Y, width: W, height: H,
    frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
    resizable: false, movable: false, minimizable: false, maximizable: false,
    fullscreenable: false, skipTaskbar: true, focusable: false, alwaysOnTop: true, show: false,
    webPreferences: { backgroundThrottling: false, contextIsolation: true }
  });
  overlay.setAlwaysOnTop(true);
  overlay.setIgnoreMouseEvents(true, { forward: true });
  overlay.setContentProtection(false);

  overlay.webContents.on('console-message', (...args) => {
    let msg = '';
    for (const a of args) {
      if (typeof a === 'string' && a.startsWith('PE ')) { msg = a.slice(3); break; }
      if (a && typeof a === 'object' && typeof a.message === 'string' && a.message.startsWith('PE ')) { msg = a.message.slice(3); break; }
    }
    if (msg) events.push(msg);
  });

  await overlay.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(PAGE));
  overlay.showInactive();
  await sleep(500);

  const cx = X + Math.round(W / 2), cy = Y + Math.round(H / 2);

  console.log('真实鼠标输入 → 覆盖层同款窗口  (' + X + ',' + Y + ' ' + W + 'x' + H + ')');

  /* 0. 先确认穿透时确实收不到（对照组：证明这套测试有区分力） */
  events = [];
  overlay.setIgnoreMouseEvents(true, { forward: true });
  await sleep(150);
  realDrag(cx, cy, cx + 80, cy + 40);
  await sleep(200);
  const throughCount = events.filter((e) => e.startsWith('down')).length;
  console.log((throughCount === 0 ? '  ok   ' : '  FAIL ') + '对照组：穿透状态下收不到 pointerdown  down=' + throughCount);
  if (throughCount !== 0) fail++;

  /* 1. 取消穿透后，真实拖动必须完整送达 */
  events = [];
  overlay.setIgnoreMouseEvents(false);
  await sleep(200);
  realDrag(cx, cy, cx + 120, cy + 60);
  await sleep(300);
  expectCase('取消穿透后的真实拖动', { down: 1, move: 3, up: 1 });

  /* 2. 模拟「打开浏览器」：另一个窗口获得焦点并盖在同一区域 */
  events = [];
  const browser = new BrowserWindow({
    x: X, y: Y, width: W, height: H, frame: true, show: true,
    webPreferences: { contextIsolation: true }
  });
  await browser.loadURL('data:text/html,<h1>browser</h1>');
  browser.show();
  browser.focus();
  await sleep(400);
  overlay.setIgnoreMouseEvents(false);
  await sleep(150);
  realDrag(cx, cy, cx + 120, cy + 60);
  await sleep(300);
  expectCase('另一个窗口获得焦点后（覆盖层仍置顶）', { down: 1, move: 3, up: 1 });

  /* 3. 抬升之后 */
  events = [];
  overlay.moveTop();
  overlay.setAlwaysOnTop(true);
  await sleep(300);
  realDrag(cx + 20, cy + 20, cx + 140, cy + 80);
  await sleep(300);
  expectCase('moveTop + setAlwaysOnTop 之后', { down: 1, move: 3, up: 1 });

  /* 4. 拖动过程中来回切穿透（旧轮询每 120ms 就在干这事） */
  events = [];
  overlay.setIgnoreMouseEvents(false);
  await sleep(150);
  const switcher = setInterval(() => {
    overlay.setIgnoreMouseEvents(true, { forward: true });
    overlay.setIgnoreMouseEvents(false);
  }, 120);
  realDrag(cx, cy, cx + 160, cy + 90);
  clearInterval(switcher);
  await sleep(400);
  const c4 = expectCase('拖动过程中反复切穿透', { down: 1, up: 1 });
  if (!c4) {
    console.log('       事件序列: ' + events.slice(0, 14).join(' | '));
  }

  /* 5. 关闭浏览器窗口后 */
  events = [];
  browser.close();
  await sleep(400);
  overlay.setIgnoreMouseEvents(false);
  await sleep(150);
  realDrag(cx, cy, cx + 100, cy + 50);
  await sleep(300);
  expectCase('关掉另一个窗口之后', { down: 1, move: 3, up: 1 });

  console.log('\n=== 汇总 ===');
  console.log('失败用例 ' + fail);
  app.exit(fail ? 1 : 0);
});
