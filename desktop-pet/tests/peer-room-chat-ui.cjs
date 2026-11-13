const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const assert = require('node:assert/strict');
const ROOM = 'R'.repeat(22);
const calls = [];
let prefOn = false;
/* 渲染层没上报房间号时的状态：老版本 / 刚启动就是这个样子。
   持久化开关不能因此变成「还没连上房间」。 */
const state = { roomId: ROOM, joined: true, roomPersist: false };

ipcMain.handle('peer:command', (_e, a, q) => {
  calls.push({ a, q });
  if (a === 'status') {
    return {
      ok: true,
      status: {
        joined: state.joined,
        peers: state.joined ? [{ fp: 'P'.repeat(22), nick: '阿蓝' }] : [],
        chat: [], unread: 0,
        roomId: state.roomId,
        roomPersist: state.joined ? state.roomPersist : prefOn
      }
    };
  }
  if (a === 'friends-status') return { ok: true, friends: [], requests: [], note: '' };
  if (a === 'dm-status') return { ok: true, unread: 0, byFp: {} };
  if (a === 'chat-log-pref') {
    prefOn = q && q.on === true;
    return { ok: true, on: prefOn, roomId: ROOM };
  }
  if (a === 'chat-log-clear') return { ok: true, roomId: q && q.roomId };
  if (a === 'configFull') return { ok: true, cfg: { peerNick: '我' } };
  return { ok: true };
});
ipcMain.handle('update:status', () => ({ ok: true, status: {} }));
ipcMain.handle('peer:chat-look-get', () => ({ ok: true, looks: { room: {}, friends: {} } }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  let w;
  const errors = [];
  try {
    w = new BrowserWindow({ width: 700, height: 780, show: false, webPreferences: { offscreen: true, preload: path.resolve(__dirname, '../preload.js') } });
    w.webContents.on('console-message', (_e, level, msg) => {
      const s = String(msg);
      if (s.includes('Electron Security Warning')) return;
      if (level >= 2) errors.push(s);
    });
    await w.loadFile(path.resolve(__dirname, '../renderer/peer-panel.html'));
    await wait(1400);
    /* 三个点现在是两级目录：先开菜单，再进「聊天记录」 */
    const jsx = (c) => w.webContents.executeJavaScript(c);
    const openLog = async () => {
      await jsx(`document.getElementById('chatMore').click()`);
      await wait(140);
      await jsx(`document.querySelector('#convMenu [data-act="pane"][data-to="log"]').click()`);
      await wait(140);
    };

    assert.equal(await w.webContents.executeJavaScript(`document.getElementById('chatMore').hidden`), false, '进房后聊天页应出现三个点');
    assert.equal(await w.webContents.executeJavaScript(`document.getElementById('dmMore').hidden`), true);

    await jsx(`document.getElementById('chatMore').click()`);
    await wait(140);
    assert.equal(await w.webContents.executeJavaScript(`document.getElementById('convMenu').hidden`), false);
    assert.equal(await w.webContents.executeJavaScript(`document.getElementById('tab-chat').hidden`), false, '点三个点不应把聊天页切走');
    assert.ok((await w.webContents.executeJavaScript(`document.getElementById('convMenu').textContent`)).includes('聊天记录'),
      '三个点的第一级是目录');
    await jsx(`document.querySelector('#convMenu [data-act="pane"][data-to="log"]').click()`);
    await wait(140);
    assert.ok((await w.webContents.executeJavaScript(`document.getElementById('convMenu').textContent`)).includes('保存聊天记录'));
    await w.webContents.executeJavaScript(`document.querySelector('#convMenu [data-act="persist"]').click()`);
    await wait(150);
    assert.ok(calls.some((c) => c.a === 'chat-log-pref' && c.q.roomId === ROOM && c.q.on === true), '应打开当前房间持久化');

    await openLog();
    await w.webContents.executeJavaScript(`document.querySelector('#convMenu [data-act="clear"]').click()`);
    await wait(120);
    assert.equal(await w.webContents.executeJavaScript(`document.getElementById('confirmModal').hidden`), false);
    await w.webContents.executeJavaScript(`document.getElementById('confirmCancel').click()`);
    await wait(100);
    assert.equal(calls.some((c) => c.a === 'chat-log-clear'), false, '取消不应清空');

    await openLog();
    await w.webContents.executeJavaScript(`document.querySelector('#convMenu [data-act="clear"]').click()`);
    await wait(120);
    await w.webContents.executeJavaScript(`document.getElementById('confirmOk').click()`);
    await wait(150);
    assert.ok(calls.some((c) => c.a === 'chat-log-clear' && c.q.roomId === ROOM), '确认后应清空');

    /* 渲染层没上报房间号（老版本 / 刚启动）：不能拦成「还没连上房间」 */
    state.roomId = '';
    state.roomPersist = false;
    prefOn = false;
    await wait(1200);
    await openLog();
    await w.webContents.executeJavaScript(`document.querySelector('#convMenu [data-act="persist"]').click()`);
    await wait(220);
    assert.ok(calls.some((c) => c.a === 'chat-log-pref' && c.q.roomId === '' && c.q.on === true),
      '房间号缺失时也要把开关发出去，让主进程用上次的房间补');
    const toast = await w.webContents.executeJavaScript(`document.getElementById('chatToast').textContent`);
    assert.ok(!toast.includes('还没连上房间'), '不能因为这一帧没带房间号就说没连上');

    /* 没进房时也能改：三个点保留，提示改成「下次进这个房间时生效」 */
    state.joined = false;
    state.roomId = ROOM;
    prefOn = false;
    await wait(1200);
    assert.equal(await w.webContents.executeJavaScript(`document.getElementById('chatMore').hidden`), false,
      '没进房也应能改持久化');
    await openLog();
    await w.webContents.executeJavaScript(`document.querySelector('#convMenu [data-act="persist"]').click()`);
    await wait(220);
    const offlineToast = await w.webContents.executeJavaScript(`document.getElementById('chatToast').textContent`);
    assert.ok(offlineToast.includes('下次进这个房间'), '没进房时的提示要说清什么时候生效：' + offlineToast);

    assert.deepEqual(errors, [], '面板不应有 console 错误');
    console.log('PASS room chat UI: three dots, persist toggle, clear confirm');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (w) w.destroy();
    app.exit(process.exitCode || 0);
  }
});
