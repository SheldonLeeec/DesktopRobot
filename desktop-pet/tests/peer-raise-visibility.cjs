/* 回归：访客层抬升不能把已隐藏的主窗 moveTop 出来。
 * 运行：node_modules/.bin/electron tests/peer-raise-visibility.cjs
 */
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const { PeerHub } = require('../peer-hub');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'raise-vis-')));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  let pet;
  let hub;
  try {
    pet = new BrowserWindow({ width: 260, height: 200, show: true, frame: false });
    await pet.loadURL('data:text/html,pet');
    hub = new PeerHub({
      getPetWin: () => pet,
      petAnchor: () => {
        const b = pet.getBounds();
        return { x: b.x + b.width / 2, y: b.y + b.height, w: 75, h: 78 };
      },
      getConfig: () => ({ peerNoCapture: false })
    });
    hub.start();
    await wait(500);
    assert.ok(hub.overlay && !hub.overlay.isDestroyed(), '访客层要建起来');
    hub.overlay.showInactive();
    await wait(80);

    pet.hide();
    assert.equal(pet.isVisible(), false);

    /* 以前这里会 pw.moveTop()，Windows 会把隐藏窗口重新显示 */
    hub.raise();
    await wait(250);
    assert.equal(pet.isVisible(), false, '收起后覆盖层抬升不能把桌宠叫回来');

    pet.showInactive();
    hub.raise();
    await wait(150);
    assert.equal(pet.isVisible(), true, '桌宠可见时仍应正常抬升');

    console.log('PASS peer raise: hidden pet stays hidden, visible pet raises');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    try { if (hub) hub.close(); } catch (e) {}
    try { if (pet) pet.destroy(); } catch (e) {}
    app.exit(process.exitCode || 0);
  }
});
