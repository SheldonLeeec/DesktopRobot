/* 上传背景的失败提示回归：三种失败原因必须说三句不同的话。
   1) 主进程没有这个通道（桌宠还是旧进程）→ 提示重启，而不是怪图片
   2) 主进程解码失败 → 提示格式读不出来
   3) 文件本身不是有效图片（扩展名骗人）→ 提示格式读不出来
   运行：node_modules/.bin/electron tests/peer-bg-fail-ui.cjs */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const assert = require('node:assert/strict');

const cfg = {
  peerNick: '我', peerBubbleSkin: 'plain', peerChatBg: '',
  peerChatBgBlur: 6, peerChatBgDim: 20, peerChatBgFit: 'cover', peerChatFont: 'm'
};
/* 由用例切换：'no-handler' | 'decode' | 'ok' */
let mode = 'ok';

ipcMain.handle('peer:command', (_e, a, q) => {
  if (a === 'configFull') return { ok: true, cfg: Object.assign({}, cfg) };
  if (a === 'set') { Object.assign(cfg, q || {}); return { ok: true, cfg: Object.assign({}, cfg) }; }
  if (a === 'status') return { ok: true, status: { joined: true, peers: [], chat: [] } };
  if (a === 'friends-status') return { ok: true, friends: [], requests: [], note: '' };
  if (a === 'dm-status') return { ok: true, unread: 0, byFp: {} };
  return { ok: true };
});
ipcMain.handle('update:status', () => ({ ok: true, status: {} }));
ipcMain.handle('appearance:get', () => ({ ok: true }));
ipcMain.handle('peer:chat-look-get', () => ({ ok: true, looks: { room: {}, friends: {} } }));
ipcMain.handle('peer:chat-look-set', () => ({ ok: true, looks: { room: {}, friends: {} } }));
ipcMain.handle('peer:chat-bg-save', () => {
  if (mode === 'no-handler') {
    /* 和 ipcRenderer.invoke 打到不存在的通道时一致的错误文本 */
    throw new Error("No handler registered for 'peer:chat-bg-save'");
  }
  if (mode === 'decode') return { ok: false, reason: 'decode' };
  return { ok: true, id: 'bg-aaaa1111', lum: 0.4 };
});
ipcMain.handle('peer:chat-bg-get', () => ({ ok: false, reason: 'missing' }));

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* 用 DataTransfer 塞一个 File 进 input，和真实选文件走同一个 change 分支 */
const dropFile = (b64, name, type) => `(async () => {
  const bin = atob('${b64}');
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  const dt = new DataTransfer();
  dt.items.add(new File([arr], '${name}', { type: '${type}' }));
  const input = document.getElementById('bgPopFile');
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
})()`;

app.whenReady().then(async () => {
  let w;
  const seen = [];
  try {
    w = new BrowserWindow({
      width: 700, height: 820, show: false,
      webPreferences: { offscreen: true, preload: path.resolve(__dirname, '../preload.js') }
    });
    /* 主进程抛错时渲染层会收到 "Error invoking remote method ..."，
       这里把它原样交给页面，才测得到真实文本。 */
    await w.loadFile(path.resolve(__dirname, '../renderer/peer-panel.html'));
    await wait(900);
    const js = (code) => w.webContents.executeJavaScript(code);
    const toast = () => js(`(document.getElementById('chatToast').textContent || '').trim()`);

    /* 外观入口在聊天页「⋯ → 聊天外观 → 聊天背景」 */
    await js(`document.getElementById('chatMore').click()`);
    await wait(200);
    if (!(await js(`document.getElementById('groupInfo').hidden`))) {
      await js(`document.getElementById('giLook').click()`);
      await wait(200);
    }
    await js(`document.querySelector('#convMenu [data-act="pane"][data-to="look"]')?.click()`);
    await wait(160);
    await js(`document.querySelector('#convMenu [data-act="bg"]').click()`);
    await wait(280);
    assert.equal(await js(`document.getElementById('bgPop').hidden`), false, '背景浮层要打开');

    /* 1) 通道不存在：必须提示重启，不能怪图片 */
    mode = 'no-handler';
    await js(dropFile(PNG, 'bg.png', 'image/png'));
    await wait(700);
    let t = await toast();
    seen.push(['no-handler', t]);
    assert.match(t, /重启/, '主进程没有通道时要提示重启桌宠，而不是「这张图读不出来」');

    /* 2) 主进程解码失败：说格式 */
    mode = 'decode';
    await js(dropFile(PNG, 'bg.png', 'image/png'));
    await wait(700);
    t = await toast();
    seen.push(['decode', t]);
    assert.match(t, /格式读不出来/, '主进程解码失败要说格式问题');

    /* 3) 扩展名是 .png 但内容是垃圾：渲染层解码失败，也要说格式 */
    mode = 'ok';
    const junk = Buffer.from('这不是图片，只是一段文字。'.repeat(4), 'utf8').toString('base64');
    await js(dropFile(junk, 'fake.png', 'image/png'));
    await wait(900);
    t = await toast();
    seen.push(['junk', t]);
    assert.match(t, /格式读不出来/, '假图片要提示格式读不出来');
    assert.equal(await js(`document.body.dataset.chatbg || ''`), '', '失败时不能把背景切走');

    /* 4) 正常图仍然要能成功（防止前面的改动把成功路径弄坏） */
    await js(dropFile(PNG, 'bg.png', 'image/png'));
    await wait(800);
    t = await toast();
    seen.push(['ok', t]);
    assert.match(t, /背景已应用|已自动加深遮罩/, '正常图必须能应用');

    console.log('PASS bg upload errors:', JSON.stringify(seen));
  } catch (e) {
    console.error('FAIL', JSON.stringify(seen, null, 2));
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (w) w.destroy();
    app.exit(process.exitCode || 0);
  }
});
