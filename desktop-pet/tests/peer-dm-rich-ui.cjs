const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const assert = require('node:assert/strict');

const FP = 'A'.repeat(22);
const now = Date.now();
const calls = [];
let history = {
  ok: true,
  fp: FP,
  nick: '小星星',
  online: true,
  persist: true,
  msgs: [
    { id: 'M1'.repeat(4), at: now - 5000, self: true, text: '未读消息', st: 'sent', rd: false },
    { id: 'M2'.repeat(4), at: now - 4000, self: true, text: '已读消息', st: 'sent', rd: true },
    { id: 'M3'.repeat(4), at: now - 3000, self: true, text: '', st: 'queued', voice: { id: 'v'.repeat(8), dur: 3, pk: 'BFJN' } },
    { id: 'M4'.repeat(4), at: now - 2000, self: false, text: '', img: { id: 'i'.repeat(8), w: 200, h: 100 } },
    { id: 'M5'.repeat(4), at: now - 1000, self: true, text: '', recalled: true },
    { id: 'M6'.repeat(4), at: now - 500, self: false, text: '🙂', emoji: true }
  ]
};

ipcMain.handle('peer:command', (_e, a, q) => {
  calls.push({ a, q });
  if (a === 'status') return { ok: true, status: { joined: true, peers: [], chat: [], unread: 0, roomId: 'R'.repeat(22), roomPersist: false } };
  if (a === 'friends-status') return { ok: true, friends: [{ fp: FP, nick: '小星星', state: 'accepted', online: true }], requests: [], note: '' };
  if (a === 'dm-status') return { ok: true, unread: 0, byFp: {} };
  if (a === 'dm-history') return history;
  if (a === 'dm-read' || a === 'dm-send' || a === 'dm-image' || a === 'dm-recall' || a === 'dm-pref' || a === 'dm-clear') return { ok: true, on: q && q.on };
  if (a === 'configFull') return { ok: true, cfg: { peerNick: '我' } };
  return { ok: true };
});
ipcMain.handle('update:status', () => ({ ok: true, status: {} }));
ipcMain.handle('peer:chat-look-get', () => ({ ok: true, looks: { room: {}, friends: {} } }));
ipcMain.handle('peer:image-thumb', () => ({ ok: true, data: 'data:image/jpeg;base64,AAAA' }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  let w;
  const errors = [];
  try {
    w = new BrowserWindow({ width: 700, height: 820, show: false, webPreferences: { offscreen: true, preload: path.resolve(__dirname, '../preload.js') } });
    w.webContents.on('console-message', (_e, level, msg) => {
      const s = String(msg);
      if (s.includes('Electron Security Warning')) return;
      if (level >= 2) errors.push(s);
    });
    await w.loadFile(path.resolve(__dirname, '../renderer/peer-panel.html'));
    await wait(1300);
    await w.webContents.executeJavaScript(`document.querySelector('#sideFriends [data-dm-fp="${FP}"]').click()`);
    await wait(700);

    /* 新按钮与三种状态 */
    assert.equal(await w.webContents.executeJavaScript(`!!document.getElementById('dmPhoto') && !!document.getElementById('dmEmoji') && !!document.getElementById('dmMore') && !!document.getElementById('dmFile')`), true);
    const texts = await w.webContents.executeJavaScript(`[...document.querySelectorAll('#dmLog .delivery')].map(e=>e.textContent)`);
    assert.ok(texts.includes('未读'), '应有红色未读');
    assert.ok(texts.includes('已读'), '应有灰色已读');
    assert.ok(texts.some((t) => t.includes('发送中')), '语音应显示发送中');
    assert.equal(await w.webContents.executeJavaScript(`!!document.querySelector('#dmLog img[data-img]')`), true, '照片气泡应存在');
    assert.equal(await w.webContents.executeJavaScript(`!!document.querySelector('#dmLog .msg.recalled')`), true, '撤回行应存在');
    assert.equal(await w.webContents.executeJavaScript(`!!document.querySelector('#dmLog .msg.emoji')`), true, '表情消息应存在');

    /* 三个点：持久化开关 + 清空确认 */
    await w.webContents.executeJavaScript(`document.getElementById('dmMore').click()`);
    await wait(150);
    assert.equal(await w.webContents.executeJavaScript(`document.getElementById('convMenu').hidden`), false);
    /* 三个点改成两级目录：先看目录，再进「聊天记录」 */
    assert.ok((await w.webContents.executeJavaScript(`document.getElementById('convMenu').textContent`)).includes('聊天记录'));
    await w.webContents.executeJavaScript(`document.querySelector('#convMenu [data-act="pane"][data-to="log"]').click()`);
    await wait(140);
    assert.ok((await w.webContents.executeJavaScript(`document.getElementById('convMenu').textContent`)).includes('保存聊天记录'));
    await w.webContents.executeJavaScript(`document.querySelector('#convMenu [data-act="persist"]').click()`);
    await wait(150);
    assert.ok(calls.some((c) => c.a === 'dm-pref' && c.q.fp === FP && c.q.on === false), '应发出关闭持久化');

    await w.webContents.executeJavaScript(`document.getElementById('dmMore').click()`);
    await wait(120);
    await w.webContents.executeJavaScript(`document.querySelector('#convMenu [data-act="pane"][data-to="log"]').click()`);
    await wait(140);
    await w.webContents.executeJavaScript(`document.querySelector('#convMenu [data-act="clear"]').click()`);
    await wait(120);
    assert.equal(await w.webContents.executeJavaScript(`document.getElementById('confirmModal').hidden`), false);
    await w.webContents.executeJavaScript(`document.getElementById('confirmCancel').click()`);
    await wait(100);
    assert.equal(calls.some((c) => c.a === 'dm-clear'), false, '取消不应清空');

    /* 表情 */
    await w.webContents.executeJavaScript(`document.getElementById('dmEmoji').click()`);
    await wait(100);
    assert.equal(await w.webContents.executeJavaScript(`document.getElementById('dmEmojiPop').hidden`), false);
    await w.webContents.executeJavaScript(`document.querySelector('#dmEmojiPop button').click()`);
    await wait(200);
    assert.ok(calls.some((c) => c.a === 'dm-send' && c.q.emoji === true), '表情应带 emoji 标记发送');

    /* 右键撤回 */
    await w.webContents.executeJavaScript(`document.querySelector('#dmLog [data-dmid="M1M1M1M1"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:300,clientY:300}))`);
    await wait(120);
    assert.equal(await w.webContents.executeJavaScript(`!!document.querySelector('#msgMenu [data-act="recall"]')`), true);
    await w.webContents.executeJavaScript(`document.querySelector('#msgMenu [data-act="recall"]').click()`);
    await wait(150);
    assert.ok(calls.some((c) => c.a === 'dm-recall' && c.q.id === 'M1M1M1M1'), '应发出撤回');

    assert.deepEqual(errors, [], '面板不应有 console 错误');
    console.log('PASS dm rich UI: photo/emoji/read receipts/recall/menu/confirm');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (w) w.destroy();
    app.exit(process.exitCode || 0);
  }
});
