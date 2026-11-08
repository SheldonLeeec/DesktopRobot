/* 好友面板缩放手柄：拖动右下角要发 resize IPC，并在松手时落盘通知。
 * 运行：node_modules/.bin/electron tests/peer-panel-resize-ui.cjs
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'panel-resize-')));

const events = [];
ipcMain.on('peer-panel:resize', (_e, size) => events.push({ t: 'resize', size }));
ipcMain.on('peer-panel:resize-end', () => events.push({ t: 'end' }));
ipcMain.handle('peer:command', (_e, a) => {
  if (a === 'status') return { ok: true, status: { joined: true, peers: [], chat: [] } };
  if (a === 'friends-status') return { ok: true, friends: [], requests: [], note: '' };
  if (a === 'configFull') return { ok: true, cfg: { peerNick: '我', peerMaxPeople: 4 } };
  return { ok: true };
});
ipcMain.handle('update:status', () => ({ ok: true, status: {} }));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  let w;
  try {
    w = new BrowserWindow({
      width: 560, height: 660, show: false,
      webPreferences: { offscreen: true, preload: path.resolve(__dirname, '../preload.js') }
    });
    await w.loadFile(path.resolve(__dirname, '../renderer/peer-panel.html'));
    await wait(700);

    const has = await w.webContents.executeJavaScript(
      `!!(window.petAPI && window.petAPI.peerPanelResize && document.getElementById('grip'))`
    );
    assert.equal(has, true, '面板要有缩放手柄和对应接口');

    await w.webContents.executeJavaScript(`(() => {
      const g = document.getElementById('grip');
      const r = g.getBoundingClientRect();
      const mk = (type, x, y) => new PointerEvent(type, {
        bubbles: true, cancelable: true, button: 0, pointerId: 1,
        clientX: x, clientY: y
      });
      g.dispatchEvent(mk('pointerdown', r.right, r.bottom));
      g.dispatchEvent(mk('pointermove', r.right + 60, r.bottom + 40));
      g.dispatchEvent(mk('pointerup', r.right + 60, r.bottom + 40));
      return true;
    })()`);
    await wait(200);

    const resize = events.filter((e) => e.t === 'resize').pop();
    assert.ok(resize, '拖动时要发出 resize');
    assert.equal(resize.size.width, 620);
    assert.ok(resize.size.height >= 700 && resize.size.height <= 710, '高度应跟着鼠标增加 40：' + resize.size.height);
    assert.ok(events.some((e) => e.t === 'end'), '松手要通知主进程保存尺寸');

    console.log('PASS panel resize: grip, drag delta, resize-end');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (w) w.destroy();
    app.exit(process.exitCode || 0);
  }
});
