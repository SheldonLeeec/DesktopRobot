/* 主窗木牌：启动读配置 → 自己脚边立一块牌子；改配置推 pet:cmd 也能换字。
 * 运行：node_modules/.bin/electron tests/pet-note-ui.cjs
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'pet-note-')));
ipcMain.handle('settings:get', () => ({ peerNote: '去睡觉了', petScale: 1 }));
ipcMain.handle('pet:stage', () => ({ ok: true, granted: 0, mode: 'flat' }));
ipcMain.handle('focus:command', () => ({
  settings: { focus: 25, short: 5, long: 15, quietFocus: false },
  current: null, sessions: [], notice: null
}));
ipcMain.handle('peer:command', () => ({ ok: true }));
ipcMain.handle('update:status', () => ({ ok: true, status: {} }));
ipcMain.handle('bridge:status', () => ({ connected: false, page: null }));
ipcMain.on('pet:setInteractive', () => {});
ipcMain.on('pet:scale', () => {});
ipcMain.on('pet:outfitBounds', () => {});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  let w;
  try {
    w = new BrowserWindow({
      width: 990, height: 520, show: false,
      webPreferences: {
        offscreen: true, backgroundThrottling: false,
        preload: path.resolve(__dirname, '../preload.js'),
        /* 和主进程一致：页面整体放大 1.5 倍 */
        zoomFactor: 1.5
      }
    });
    const errors = [];
    w.webContents.on('console-message', (_e, level, message) => {
      if (level >= 2 && !/Electron Security Warning|Content-Security-Policy|Failed to load resource/.test(String(message))) {
        errors.push(message);
      }
    });
    await w.loadFile(path.resolve(__dirname, '../renderer/index.html'));
    await wait(1200);

    const js = (code) => w.webContents.executeJavaScript(code);
    const sign = await js(`(() => {
      const s = window.__QC.S.shadow.querySelector('.qc-sign');
      if (!s) return null;
      const b = s.getBoundingClientRect();
      const t = s.querySelector('.qc-sign-txt');
      return { text: t.textContent, x: b.x, y: b.y, w: b.width, h: b.height, sw: t.scrollWidth, cw: t.clientWidth };
    })()`);
    assert.ok(sign, '启动后应该按配置立起木牌');
    assert.equal(sign.text, '去睡觉了');
    assert.equal(sign.sw, sign.cw, '牌子上的字不能被裁掉');

    /* 提示音：不能因为自动播放策略直接抛异常 */
    assert.equal(await js(`(()=>{try{window.__QC.peerExtra.playDing();return 'ok';}catch(e){return String(e.message);}})()`), 'ok');

    /* 主进程改完留言会把 pet:cmd 推过来 */
    w.webContents.send('pet:cmd', { type: 'note', text: '去吃饭' });
    await wait(200);
    assert.equal(await js(`window.__QC.S.shadow.querySelector('.qc-sign-txt').textContent`), '去吃饭');

    w.webContents.send('pet:cmd', { type: 'note', text: '' });
    await wait(200);
    assert.equal(await js(`!!window.__QC.S.shadow.querySelector('.qc-sign')`), false, '留空要收起牌子');

    /* 截图：再立一块，方便人看位置 */
    w.webContents.send('pet:cmd', { type: 'note', text: '去睡觉了' });
    await wait(250);
    const dir = path.resolve(__dirname, '../../.tmp-ui');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'pet-own-sign.png'), (await w.webContents.capturePage({ x: 380, y: 288, width: 240, height: 140 })).toPNG());

    if (errors.length) throw new Error('渲染层报错：' + errors.join(' | '));
    console.log('PASS pet own sign: boot config, live update, clear');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (w) w.destroy();
    app.exit(process.exitCode || 0);
  }
});
