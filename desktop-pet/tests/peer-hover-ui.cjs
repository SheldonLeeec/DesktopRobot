/* 命中边界抖动：鼠标在宠物头顶上下 ±3px 来回移动 40 次，
   穿透状态不应反复切换（否则光标会在箭头和 grab 之间闪）。 */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'peer-hover-')));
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

    const rect = await w.webContents.executeJavaScript(`(() => {
      const all = [...window.__QC.S.shadow.querySelectorAll('.qc-peer')];
      const n = all.find(x => (x.querySelector('.qc-name') || {}).textContent === 'A');
      if (!n) return null;
      const r = n.querySelector('.qc-bot').getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    })()`);
    assert.ok(rect, '访客节点应存在');
    console.log('bot rect:', JSON.stringify(rect));

    const cx = Math.round(rect.left + rect.width / 2);
    /* 3px 在命中盒内（内边距 4），6px 在外面但仍在 10px 滞回带内。
       两者交替、每步 45ms（小于 140ms 离开去抖），不应触发释放。 */
    for (let i = 0; i < 40; i++) {
      const y = Math.round(rect.top + (i % 2 ? 3 : 6));
      w.webContents.sendInputEvent({ type: 'mouseMove', x: cx, y });
      await wait(45);
    }

    const flips = mouse.reduce((n, v, i) => (i && v !== mouse[i - 1] ? n + 1 : n), 0);
    console.log('events:', JSON.stringify(mouse), 'flips:', flips);
    assert.ok(mouse.includes(true), '进入命中盒时必须接管');
    assert.ok(flips <= 2, '边界抖动不应反复切换穿透，实际 flips=' + flips);

    /* 真正离开：移到很远，等过去抖窗口，应恢复穿透 */
    const before = mouse.length;
    w.webContents.sendInputEvent({ type: 'mouseMove', x: 900, y: 60 });
    await wait(400);
    assert.equal(mouse.at(-1), false, '离开后应恢复桌面穿透');
    console.log('PASS 命中边界不抖动，离开后恢复穿透');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (w) w.destroy();
    app.exit(process.exitCode || 0);
  }
});
