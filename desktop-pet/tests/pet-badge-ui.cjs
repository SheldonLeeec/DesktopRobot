const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'pet-badge-')));
ipcMain.handle('settings:get', () => ({ petScale: 1 }));
ipcMain.handle('pet:stage', () => ({ ok: true, granted: 0, mode: 'flat' }));
ipcMain.handle('focus:command', () => ({ current: null, sessions: [], notice: null, settings: {} }));
ipcMain.handle('peer:command', (_e, a) => {
  if (a === 'status') return { ok: true, status: { joined: false, peers: [], chat: [], unread: 0 } };
  if (a === 'dm-status') return { ok: false };
  return { ok: true };
});
ipcMain.handle('update:status', () => ({ ok: true, status: {} }));
ipcMain.handle('bridge:status', () => ({ connected: false, page: null }));
ipcMain.on('pet:setInteractive', () => {});
ipcMain.on('pet:scale', () => {});
ipcMain.on('pet:outfitBounds', () => {});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  let w;
  try {
    w = new BrowserWindow({ width: 990, height: 520, show: false, webPreferences: { offscreen: true, preload: path.resolve(__dirname, '../preload.js') } });
    await w.loadFile(path.resolve(__dirname, '../renderer/index.html'));
    await wait(1800);

    await w.webContents.executeJavaScript(`window.__QC.petBadge.setRoom(2); window.__QC.petBadge.setDm(3);`);
    await wait(100);
    assert.equal(await w.webContents.executeJavaScript(`window.__QC.petBadge.count()`), 5);
    assert.equal(await w.webContents.executeJavaScript(`window.__QC.S.shadow.querySelector('.qc-unread').textContent`), '5');
    assert.ok((await w.webContents.executeJavaScript(`window.__QC.S.shadow.querySelector('.qc-unread').hidden`)) === false);

    w.webContents.send('pet:cmd', { type: 'badge', dm: 4 });
    await wait(120);
    assert.equal(await w.webContents.executeJavaScript(`window.__QC.petBadge.count()`), 6, '主进程推送的私聊未读应合并');
    assert.deepEqual(await w.webContents.executeJavaScript(`window.__QC.petBadge.split()`), { room: 2, dm: 4 });
    const label = await w.webContents.executeJavaScript(`(window.__QC.mascot && window.__QC.mascot.getEl ? window.__QC.mascot.getEl() : window.__QC.S.shadow.querySelector('.qc-bot')).getAttribute('aria-label')`);
    assert.ok(String(label || '').includes('私聊') || String(label || '').includes('房间'), 'aria 标签应拆分房间/私聊：' + label);

    await w.webContents.executeJavaScript(`window.__QC.petBadge.setDm(0)`);
    await wait(80);
    assert.equal(await w.webContents.executeJavaScript(`window.__QC.petBadge.count()`), 2);
    console.log('PASS pet badge: room + dm counts combine, pushed dm badge works');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (w) w.destroy();
    app.exit(process.exitCode || 0);
  }
});
