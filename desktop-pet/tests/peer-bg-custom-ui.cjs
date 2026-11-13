/* 自定义背景要「一切进来就显示」，不能切走再切回来才出现。
   之前异步回包用全局默认值（cfg.peerChatBg）比对，会话自己设的图会被当成过期丢掉；
   第二次进来命中缓存才出现 —— 就是这个 bug。
   运行：node_modules/.bin/electron tests/peer-bg-custom-ui.cjs */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const assert = require('node:assert/strict');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const FP_A = 'A'.repeat(22);
const FP_B = 'B'.repeat(22);
const BG_A = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const BG_B = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
/* 关键：全局默认留空，背景只在会话自己那份里 */
const cfg = { peerNick: '我', peerBubbleSkin: 'plain', peerChatBg: '', peerChatBgBlur: 6, peerChatBgDim: 20, peerChatBgFit: 'cover', peerChatFont: 'm' };
const looks = {
  room: { bg: 'bg-aaaa1111' },
  friends: { [FP_A]: { bg: 'bg-bbbb2222' } }
};

ipcMain.handle('peer:command', (_e, a) => {
  if (a === 'configFull') return { ok: true, cfg: Object.assign({}, cfg) };
  if (a === 'status') return { ok: true, status: { joined: true, peers: [], chat: [], unread: 0, roomId: 'R'.repeat(22) } };
  if (a === 'friends-status') {
    return { ok: true, friends: [
      { fp: FP_A, nick: '小星', state: 'accepted', online: true },
      { fp: FP_B, nick: '老陈', state: 'accepted', online: true }
    ], requests: [], note: '' };
  }
  if (a === 'dm-status') return { ok: true, unread: 0, byFp: {} };
  if (a === 'dm-history') return { ok: true, nick: '小星', online: true, msgs: [], persist: true };
  if (a === 'dm-read') return { ok: true };
  return { ok: true };
});
ipcMain.handle('update:status', () => ({ ok: true, status: {} }));
ipcMain.handle('appearance:get', () => ({ ok: true }));
ipcMain.handle('peer:chat-look-get', () => ({ ok: true, looks }));
ipcMain.handle('peer:chat-look-set', (_e, k, p) => {
  const cur = k === 'room' ? looks.room : (looks.friends[k] || {});
  Object.assign(cur, p || {});
  if (k === 'room') looks.room = cur; else looks.friends[k] = cur;
  return { ok: true, looks };
});
/* 故意留 120ms 延迟：真实环境也要走一次 IPC + 读盘 */
ipcMain.handle('peer:chat-bg-get', async (_e, id) => {
  await wait(120);
  if (id === 'bg-aaaa1111') return { ok: true, data: 'data:image/png;base64,' + BG_A };
  if (id === 'bg-bbbb2222') return { ok: true, data: 'data:image/png;base64,' + BG_B };
  return { ok: false, reason: 'missing' };
});

app.whenReady().then(async () => {
  let w;
  try {
    w = new BrowserWindow({ width: 700, height: 780, show: false, webPreferences: { offscreen: true, preload: path.resolve(__dirname, '../preload.js') } });
    await w.loadFile(path.resolve(__dirname, '../renderer/peer-panel.html'));
    await wait(1300);
    w.webContents.setZoomFactor(1);
    const js = (c) => w.webContents.executeJavaScript(c);
    const bgVar = () => js(`getComputedStyle(document.body).getPropertyValue('--chat-bg')`);
    const bgOn = () => js(`getComputedStyle(document.body).getPropertyValue('--chat-bg-on').trim()`);

    /* 1) 进面板就是房间：房间的自定义背景要直接出来 */
    await wait(400);
    assert.equal(await bgOn(), '1', '自定义背景层要打开');
    assert.match(await bgVar(), /data:image\/png/, '房间的自定义背景要立即显示，不用切走再回来');
    assert.match(await bgVar(), new RegExp(BG_A.slice(0, 24)), '显示的应该是房间那张图');

    /* 2) 进私聊 A：换成 A 自己的图（这一步以前是空白） */
    await js(`document.querySelector('[data-dm-fp="${FP_A}"]').click()`);
    await wait(500);
    assert.match(await bgVar(), new RegExp(BG_B.slice(0, 24)), '私聊 A 的自定义背景要立即显示');

    /* 3) 私聊 B 没设过：不能残留 A 的图 */
    await js(`document.getElementById('dmBack').click()`);
    await wait(300);
    await js(`document.querySelector('[data-dm-fp="${FP_B}"]').click()`);
    await wait(400);
    assert.equal(await bgOn(), '0', '没设过背景的会话不该有背景层');
    assert.ok(!/data:image/.test(await bgVar()), '私聊 B 不能继承 A 的图');

    /* 4) 回房间：还是房间那张（这次走缓存，也要对） */
    await js(`document.getElementById('dmBack').click()`);
    await wait(400);
    assert.match(await bgVar(), new RegExp(BG_A.slice(0, 24)), '回房间要恢复房间的图');

    console.log('PASS custom bg: 会话一切进来就显示，不残留上一个聊天的图');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (w) w.destroy();
    app.exit(process.exitCode || 0);
  }
});
