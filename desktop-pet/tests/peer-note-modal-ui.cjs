/* 木牌弹窗必须盖在聊天区之上：既不能透出气泡，按钮也要点得到。
   （聊天区是 z-index:1 的定位元素，弹窗不写层级就会被压在下面。）
   运行：node_modules/.bin/electron tests/peer-note-modal-ui.cjs */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const assert = require('node:assert/strict');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const now = Date.now();
const chat = [
  { id: 'm1', at: now - 3000, self: false, nick: '小星', text: '出门上课' },
  { id: 'm2', at: now - 2000, self: true, nick: '我', text: '好' }
];
ipcMain.handle('peer:command', (_e, a) => {
  if (a === 'configFull') return { ok: true, cfg: { peerNick: '我', peerBubbleSkin: 'plain', peerChatFont: 'm' } };
  if (a === 'status') return { ok: true, status: { joined: true, peers: [{ fp: 'P'.repeat(22), nick: '小星' }], chat, unread: 0, roomId: 'R'.repeat(22) } };
  if (a === 'friends-status') return { ok: true, friends: [], requests: [], note: '' };
  if (a === 'dm-status') return { ok: true, unread: 0, byFp: {} };
  return { ok: true };
});
ipcMain.handle('update:status', () => ({ ok: true, status: {} }));
ipcMain.handle('appearance:get', () => ({ ok: true }));
ipcMain.handle('peer:chat-look-get', () => ({ ok: true, looks: { room: {}, friends: {} } }));

app.whenReady().then(async () => {
  let w;
  try {
    w = new BrowserWindow({ width: 700, height: 780, show: false, webPreferences: { offscreen: true, preload: path.resolve(__dirname, '../preload.js') } });
    await w.loadFile(path.resolve(__dirname, '../renderer/peer-panel.html'));
    await wait(1300);
    w.webContents.setZoomFactor(1);
    await wait(300);
    const js = (c) => w.webContents.executeJavaScript(c);

    await js(`document.getElementById('myNote').click()`);
    await wait(300);
    assert.equal(await js(`document.getElementById('noteModal').hidden`), false, '点木牌要打开弹窗');

    /* 1) 层级：弹窗必须在聊天区之上 */
    const modalZ = Number(await js(`getComputedStyle(document.getElementById('noteModal')).zIndex`));
    const logZ = Number(await js(`getComputedStyle(document.getElementById('log')).zIndex`));
    assert.ok(modalZ > logZ, `弹窗 z-index(${modalZ}) 必须高于聊天区(${logZ})`);

    /* 2) 命中测试：按钮中心点到的必须还是按钮本身，不是底下的气泡 */
    const hit = await js(`(() => {
      const b = document.getElementById('noteSave').getBoundingClientRect();
      const el = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return { id: el && el.id, cls: el && el.className };
    })()`);
    assert.equal(hit.id, 'noteSave', '「立起来」按钮中心点被别的东西挡住了：' + JSON.stringify(hit));

    /* 3) 弹窗空白处（遮罩）也不能让气泡穿透 */
    const overBubble = await js(`(() => {
      const m = document.getElementById('noteModal').getBoundingClientRect();
      const el = document.elementFromPoint(m.left + 12, m.top + 12);
      return { id: el && el.id, isBubble: !!(el && el.closest && el.closest('.bubble')) };
    })()`);
    assert.equal(overBubble.isBubble, false, '遮罩上仍能点到气泡：' + JSON.stringify(overBubble));

    /* 4) 关掉之后聊天区要能正常点（弹窗不能留下透明遮挡） */
    await js(`document.getElementById('noteModal').click()`);
    await wait(200);
    assert.equal(await js(`document.getElementById('noteModal').hidden`), true, '点遮罩应关闭');

    console.log('PASS note modal: 盖在聊天区之上，按钮可点，遮罩不漏气泡');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (w) w.destroy();
    app.exit(process.exitCode || 0);
  }
});
