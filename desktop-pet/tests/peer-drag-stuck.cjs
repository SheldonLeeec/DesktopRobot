/* 复现「快拖之后彻底拖不动」：
   拖动过程中如果 pointerup 丢失（浏览器抢焦点、系统弹窗、窗口层级变化），
   渲染层会残留 drag 状态。之后再按下去会被 `if (drag) return` 直接拒绝，
   于是这只宠物就永远拖不动了——正好对应「打开/关闭浏览器后怎么都拖不动」。 */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'peer-stuck-')));
ipcMain.handle('peer:command', () => ({ ok: true }));
const mouse = [];
ipcMain.on('peer:mouse', (_e, on) => mouse.push(on));
ipcMain.on('peer:hit-rects', () => {});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  let w;
  try {
    w = new BrowserWindow({
      width: 1000, height: 800, show: false,
      webPreferences: { offscreen: true, backgroundThrottling: false, preload: path.resolve(__dirname, '../preload.js') }
    });
    await w.loadFile(path.resolve(__dirname, '../renderer/peers.html'));

    const data = {
      peers: [{ fp: 'p1', nick: 'A', nx: .3, ny: .5, entering: false }],
      events: [],
      cfg: { entrance: 'off', showName: true },
      viewport: { area: { x: 0, y: 0, width: 1000, height: 800 }, bounds: { x: 0, y: 0, width: 1000, height: 800 } }
    };
    w.webContents.send('peer:data', data);
    await wait(900);

    const read = () => w.webContents.executeJavaScript(`(() => {
      const all = [...window.__QC.S.shadow.querySelectorAll('.qc-peer')];
      const n = all.find(x => (x.querySelector('.qc-name') || {}).textContent === 'A');
      if (!n) return null;
      const m = new DOMMatrix(getComputedStyle(n).transform);
      return { x: m.m41, y: m.m42 };
    })()`);

    const before = await read();
    assert.ok(before, '节点应存在');
    console.log('start:', JSON.stringify(before));

    /* 第一次拖动：按下并移动，然后故意不发送 mouseUp */
    w.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(before.x), y: Math.round(before.y - 35) });
    await wait(90);
    w.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(before.x), y: Math.round(before.y - 35), button: 'left', clickCount: 1 });
    w.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(before.x + 60), y: Math.round(before.y - 35 + 30), movementX: 60, movementY: 30 });
    await wait(250);
    const mid = await read();
    console.log('after first drag (no mouseUp):', JSON.stringify(mid));
    assert.ok(Math.abs(mid.x - (before.x + 60)) < 5, '第一次拖动应生效');

    /* 模拟浏览器抢焦点，pointerup 永久丢失；然后用户再次尝试拖动 */
    await wait(400);
    w.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(mid.x), y: Math.round(mid.y - 35) });
    await wait(90);
    w.webContents.sendInputEvent({ type: 'mouseDown', x: Math.round(mid.x), y: Math.round(mid.y - 35), button: 'left', clickCount: 1 });
    w.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(mid.x + 80), y: Math.round(mid.y - 35 + 40), movementX: 80, movementY: 40 });
    await wait(250);
    w.webContents.sendInputEvent({ type: 'mouseUp', x: Math.round(mid.x + 80), y: Math.round(mid.y - 35 + 40), button: 'left', clickCount: 1 });
    await wait(200);

    const after = await read();
    console.log('after second drag:', JSON.stringify(after));
    assert.ok(Math.abs(after.x - (mid.x + 80)) < 5,
      'pointerup 丢失后，下一次按下必须能重新开始拖动（实际 x=' + after.x + '，期望 ' + (mid.x + 80) + '）');

    assert.ok(mouse.includes(true), '拖动时必须接管鼠标');
    console.log('PASS pointerup 丢失后仍可重新拖动');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (w) w.destroy();
    app.exit(process.exitCode || 0);
  }
});
