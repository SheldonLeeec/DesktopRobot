/* 设置开关：点一下应即时保存，切到别的页再回来不能被磁盘值盖回去 */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert/strict');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'peer-settings-')));

let cfg = { peerNick: '测试', peerMaxPeople: 4 };
const patches = [];
ipcMain.handle('peer:command', (_e, action, arg) => {
  if (action === 'status') return { ok: true, status: { joined: false, peers: [], chat: [] } };
  if (action === 'configFull') return { ok: true, cfg };
  if (action === 'set') {
    patches.push(arg);
    cfg = Object.assign({}, cfg, arg || {});
    return { ok: true, cfg };
  }
  return { ok: true };
});
ipcMain.handle('update:status', () => ({ ok: true, status: { version: '0.22.6', writable: true, staged: '' } }));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  let w;
  try {
    w = new BrowserWindow({
      width: 1080, height: 760, show: false,
      webPreferences: {
        offscreen: true, backgroundThrottling: false,
        preload: path.resolve(__dirname, '../preload.js')
      }
    });
    await w.loadFile(path.resolve(__dirname, '../renderer/peer-panel.html'));
    await wait(700);

    const js = (code) => w.webContents.executeJavaScript(code);
    const tab = (name) => js(`document.querySelector('.tabs button[data-tab="${name}"]').click()`);
    const swOn = () => js(`document.getElementById('swHideReceipts').classList.contains('on')`);

    await tab('set');
    await wait(300);
    assert.equal(await swOn(), false, '默认应为关闭');

    await js(`document.getElementById('swHideReceipts').click()`);
    await wait(300);
    assert.equal(await swOn(), true, '点一下应打开');
    assert.ok(patches.some((p) => p && p.peerHideReceipts === true), '开关应即时保存，而不是等「保存」按钮');

    await tab('chat');
    await wait(250);
    await tab('set');
    await wait(350);
    assert.equal(await swOn(), true, '切页回来不能被磁盘值盖掉');

    /* 再关一次，同样要即时落盘 */
    await js(`document.getElementById('swHideReceipts').click()`);
    await wait(300);
    assert.equal(await swOn(), false);
    assert.ok(patches.some((p) => p && p.peerHideReceipts === false), '关闭也要即时保存');

    console.log('PASS 设置开关即时保存，切页不再自动关闭');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (w) w.destroy();
    app.exit(process.exitCode || 0);
  }
});
