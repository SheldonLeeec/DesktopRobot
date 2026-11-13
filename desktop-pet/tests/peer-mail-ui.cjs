/* 信箱 UI：关闭时说清怎么开；开启后显示短 ID、收件箱、同意/拒绝。
   截图用于验收，不进打包。 */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');

const SELF = 'S'.repeat(22);
const FROM = 'F'.repeat(22);
const SHORT = '28T5CY4TQKFFX';
const calls = [];
let state = 'off';
let inbox = [
  { id: 'req-1', from: FROM, nick: '豆豆', comment: '群里见过，一起拍星星吗', at: Date.now() - 120000, shortId: 'AAAA-BBBB-CCCC-D' },
  { id: 'req-2', from: 'G'.repeat(22), nick: '老陈', comment: '', at: Date.now() - 3600000, shortId: 'EEEE-FFFF-GGGG-H' }
];

ipcMain.handle('peer:mail', (_e, a, q) => {
  calls.push({ a, q });
  if (a === 'status') {
    return {
      ok: true,
      status: {
        state,
        reason: state === 'degraded' ? 'transport' : '',
        shortId: state === 'off' ? '' : SHORT,
        display: state === 'off' ? '' : '28T5-CY4T-QKFF-X',
        boxGeneration: 1,
        relays: state === 'ready' ? [{ url: 'wss://relay.damus.io', state: 'ready' }, { url: 'wss://nos.lol', state: 'ready' }] : [],
        counts: { inbox: inbox.length, outbox: 0, blocked: 0, cards: 0 }
      }
    };
  }
  if (a === 'inbox') return { ok: true, list: inbox };
  if (a === 'decide') {
    const hit = inbox.find((x) => x.id === (q && q.id));
    inbox = inbox.filter((x) => x.id !== (q && q.id));
    return hit ? { ok: true } : { ok: false, reason: 'gone' };
  }
  if (a === 'block') return { ok: true };
  if (a === 'retry') return { ok: true };
  if (a === 'lookup') {
    if (q.shortId === 'ZZZZ-ZZZZ-ZZZZ-4') return { ok: true, candidates: [] };
    return { ok: true, candidates: [{ fp: FROM, pub: 'P'.repeat(43), boxPub: 'B'.repeat(64), binding: { shortId: SHORT } }] };
  }
  if (a === 'send-request') return { ok: true };
  if (a === 'card-link') return { ok: true, link: 'qc://add?b=dGVzdA' };
  if (a === 'import-card') {
    return { ok: true, candidate: { fp: FROM, pub: 'P'.repeat(43), boxPub: 'B'.repeat(64), binding: { shortId: SHORT } } };
  }
  if (a === 'rotate') return { ok: true, generation: 2, notified: 1, oldUntil: Date.now() + 9 * 86400000 };
  return { ok: false, reason: 'unknown' };
});

/* 面板轮询的状态：只要能渲染，不需要真房间 */
ipcMain.handle('peer:command', (_e, a) => {
  if (a === 'status') {
    return {
      ok: true,
      status: {
        joined: false, room: '', roomId: '', peers: [], chat: [], unread: 0,
        relays: { ok: 0, total: 0 }, selfFp: SELF, ownerFp: ''
      }
    };
  }
  if (a === 'friends-status') return { ok: true, friends: [], requests: [], note: '' };
  if (a === 'configFull') return { ok: true, cfg: { peerNick: '阿寻', peerMaxPeople: 4 } };
  if (a === 'dm-status') return { ok: true, unread: 0, byFp: {} };
  if (a === 'prankStatus') return { ok: true, status: { panicUntil: 0, level: 1, logs: [] } };
  return { ok: true };
});
ipcMain.handle('peer:chat-look-get', () => ({ ok: true, looks: { room: {}, friends: {} } }));
ipcMain.handle('update:status', () => ({ ok: true, status: {} }));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  let w;
  try {
    w = new BrowserWindow({
      width: 560, height: 660, show: false,
      webPreferences: { offscreen: true, preload: path.resolve(__dirname, '../preload.js') }
    });
    await w.loadFile(path.resolve(__dirname, '../renderer/peer-panel.html'));
    await wait(1400);
    const js = (code) => w.webContents.executeJavaScript(code);
    const text = (sel) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); return el ? el.textContent : ''; })()`);

    /* 1. 页签存在，点进去能看到「未开启」和下一步 */
    assert.equal(await js(`!!document.querySelector('.rail button[data-tab="mail"]')`), true, '要有信箱页签');
    await js(`document.querySelector('.rail button[data-tab="mail"]').click()`);
    await wait(300);
    assert.equal(await js(`document.getElementById('tab-mail').hidden`), false, '信箱页要能打开');
    assert.equal(await text('#mailId'), '未开启');
    assert.match(await text('#mailSub'), /设置里打开/);
    assert.equal(await js(`document.getElementById('mailCopy').disabled`), true, '没开时不能复制');
    assert.match(await text('#mailList'), /收件箱是空的/);

    /* 2. 打开后：短 ID 按 4-4-4-1 显示，收件箱两条 */
    state = 'ready';
    await js(`document.querySelector('.rail button[data-tab="mail"]').click()`);
    await wait(2900);
    assert.equal(await text('#mailId'), '28T5-CY4T-QKFF-X');
    assert.match(await text('#mailSub'), /已连接 2\/2 个中继/);
    assert.equal(await text('#mailCount'), '2');
    assert.equal(await js(`document.getElementById('mailCopy').disabled`), false);

    const rows = await js(`[...document.querySelectorAll('#mailList .mail-row')].map(r => r.textContent)`);
    assert.equal(rows.length, 2, '两条申请都要出现');
    assert.match(rows[0], /豆豆/);
    assert.match(rows[0], /一起拍星星吗/);
    assert.match(rows[1], /老陈/);

    /* 3. 同意：只发一次 decide(accept=true)，行消失，计数变 1 */
    await js(`document.querySelector('#mailList [data-mail-act="allow"]').click()`);
    await wait(600);
    const d = calls.filter((c) => c.a === 'decide');
    assert.equal(d.length, 1);
    assert.equal(d[0].q.accept, true);
    assert.equal(d[0].q.id, 'req-1');
    assert.equal(await text('#mailCount'), '1');
    assert.equal((await js(`document.querySelectorAll('#mailList .mail-row').length`)), 1);

    const dir = path.resolve(__dirname, '../../.tmp-ui');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'peer-mail.png'), (await w.webContents.capturePage()).toPNG());

    /* 4. 按信箱号加好友：查到 1 个 → 确认弹窗 → send-request */
    await js(`document.getElementById('mailAddInput').value = '28T5-CY4T-QKFF-X'`);
    await js(`document.getElementById('mailAddBtn').click()`);
    await wait(600);
    const confirmOpen = await js(`document.getElementById('confirmModal').hidden === false`);
    assert.equal(confirmOpen, true, '查到身份后要先让人核对指纹');
    await js(`document.getElementById('confirmOk').click()`);
    await wait(400);
    const sr = calls.filter((c) => c.a === 'send-request');
    assert.equal(sr.length, 1, '确认后要发一次申请');
    assert.equal(sr[0].q.fp, FROM);

    /* 查不到时给明确说明，不静默 */
    await js(`document.getElementById('mailAddInput').value = 'ZZZZ-ZZZZ-ZZZZ-4'`);
    await js(`document.getElementById('mailAddBtn').click()`);
    await wait(400);
    assert.match(await text('#mailAddTip'), /没找到这个信箱号/);

    /* 5. 换钥：确认后只调一次 rotate */
    await js(`document.getElementById('mailRotate').click()`);
    await wait(300);
    assert.equal(await js(`document.getElementById('confirmModal').hidden === false`), true);
    await js(`document.getElementById('confirmOk').click()`);
    await wait(500);
    assert.equal(calls.filter((c) => c.a === 'rotate').length, 1, '确认后要调 rotate');
    assert.match(await text('#mailAddTip'), /第 2 代/);

    /* 6. 名片链接：粘贴 qc:// 时走 import-card，不查目录 */
    await js(`document.getElementById('mailAddInput').value = 'qc://add?b=dGVzdA'`);
    await js(`document.getElementById('mailAddBtn').click()`);
    await wait(500);
    assert.equal(calls.filter((c) => c.a === 'import-card').length, 1);
    assert.equal(calls.filter((c) => c.a === 'lookup').length >= 1, true);

    /* 7. 关掉信箱：回到「未开启」，不再显示残留申请 */
    state = 'off';
    await js(`document.querySelector('.rail button[data-tab="chat"]').click()`);
    await js(`document.querySelector('.rail button[data-tab="mail"]').click()`);
    await wait(2900);
    assert.equal(await text('#mailId'), '未开启');
    assert.equal(await text('#mailCount'), '0');
    assert.match(await text('#mailList'), /收件箱是空的/);

    console.log('PASS mail UI: 页签 / 未开启说明 / 短 ID / 收件箱 / 同意 / 关闭清空');
    w.destroy();
    app.exit(0);
  } catch (e) {
    console.error('FAIL', e && e.message);
    try { if (w) w.destroy(); } catch (_) {}
    app.exit(1);
  }
});
