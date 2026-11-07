/* ============================================================
 * 「自动更新」设置页回归测试
 * ------------------------------------------------------------
 * 跑法：node_modules/electron/dist/electron.exe tests/peer-update-ui.cjs
 *
 * 修的两个现象：
 *   1) 点「立即检查」只显示 http-404 这种机器码，用户不知道出了什么事；
 *   2) 点「下载并安装」显示 bad-sender（入口搬到联机面板后权限没跟着改）。
 * 这里真开一个面板窗口，验证失败提示是能看懂、能行动的中文。
 * ============================================================ */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert/strict');

const root = path.resolve(__dirname, '..');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'peer-upd-')));

let checkResult = { ok: false, reason: 'http-404' };
let installResult = { ok: false, reason: 'bad-sender' };
let savedPatch = null;

ipcMain.handle('peer:command', (_e, action, arg) => {
  if (action === 'set') savedPatch = arg;
  if (action === 'status') {
    return { ok: true, status: { joined: false, peers: [], chat: [] } };
  }
  if (action === 'configFull') return { ok: true, cfg: { peerNick: '测试', peerMaxPeople: 4 } };
  return { ok: true };
});
ipcMain.handle('update:status', () => ({
  ok: true, status: { version: '0.22.1', writable: true, staged: '' }
}));
ipcMain.handle('update:check', () => checkResult);
ipcMain.handle('update:install', () => installResult);
ipcMain.handle('update:rollback', () => ({ ok: false, reason: 'no-backup' }));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (w) => w.webContents.executeJavaScript(
  `document.getElementById('updStatus').textContent`
);

app.whenReady().then(async () => {
  let w;
  try {
    w = new BrowserWindow({
      width: 700, height: 780, show: false,
      webPreferences: {
        offscreen: true,
        backgroundThrottling: false,
        preload: path.join(root, 'preload.js')
      }
    });
    await w.loadFile(path.join(root, 'renderer', 'peer-panel.html'));
    await wait(350);
    await w.webContents.executeJavaScript(
      `document.querySelector('[data-tab="set"]').click()`
    );
    await wait(250);

    /* 1. 立即检查：404 要说清楚是更新源不可访问，别甩机器码 */
    await w.webContents.executeJavaScript(`document.getElementById('updCheck').click()`);
    await wait(200);
    const t1 = await text(w);
    assert.match(t1, /更新源上没找到版本索引/, '404 要翻译成人话');
    assert.match(t1, /当前版本照常用/, '要告诉用户本地版本不受影响');
    assert.doesNotMatch(t1, /http-404/, '不应再把机器码直接显示给用户');

    /* 2. 下载并安装：bad-sender 要给可操作建议 */
    await w.webContents.executeJavaScript(`document.getElementById('updInstall').click()`);
    await wait(200);
    const t2 = await text(w);
    assert.match(t2, /没能安装/);
    assert.match(t2, /窗口校验没过/, 'bad-sender 应提示重新打开面板');
    assert.doesNotMatch(t2, /bad-sender/, '不应再显示 bad-sender 原文');

    /* 3. 后台每小时推送的 error 也要走同一套文案 */
    w.webContents.send('update:state', { state: 'error', reason: 'http-404', version: '0.22.1' });
    await wait(200);
    const t3 = await text(w);
    assert.match(t3, /检查失败：更新源上没找到版本索引/);
    assert.doesNotMatch(t3, /http-404/);

    /* 4. 正常的「已是最新版本」不能被动坏 */
    checkResult = { ok: true, state: 'latest', version: '0.22.1' };
    await w.webContents.executeJavaScript(`document.getElementById('updCheck').click()`);
    await wait(200);
    assert.match(await text(w), /已是最新版本/);

    /* 5. 0.22.2 新增的「更新源」输入框要真的能保存 */
    const hasBase = await w.webContents.executeJavaScript(
      `!!document.getElementById('sUpdBase')`
    );
    assert.equal(hasBase, true, '设置页要有更新源输入框');
    await w.webContents.executeJavaScript(`(() => {
      document.getElementById('sUpdBase').value = 'https://mirror.example/releases.json';
      document.getElementById('btnSave').click();
      return true;
    })()`);
    await wait(200);
    assert.equal(savedPatch && savedPatch.peerUpdateBase,
      'https://mirror.example/releases.json', '保存时要带上更新源');

    console.log('PASS: 自动更新 404/bad-sender 提示人话化、更新源可保存、后台推送正常');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (w) w.destroy();
    app.exit(process.exitCode || 0);
  }
});
