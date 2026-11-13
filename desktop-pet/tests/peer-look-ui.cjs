/* 聊天外观入口回归：只在聊天页「⋯」里，分两级目录，改的是当前会话。
   运行：node_modules/.bin/electron tests/peer-look-ui.cjs */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');

/* 数量不写死：以主进程白名单为准，加皮肤/背景时这里自动跟上，
   但 UI 漏接一个就会被抓出来 */
const MAIN = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
const pick = (name) => {
  const m = MAIN.match(new RegExp('const ' + name + ' = \\{([^}]*)\\}'));
  return [...m[1].matchAll(/"([a-z]+)":/g)].map((x) => x[1]);
};
const SKIN_IDS = pick('CHAT_SKINS');
const BG_IDS = pick('CHAT_BG_IDS');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const calls = [];
const looks = { room: {}, friends: {} };
const cfg = {
  peerNick: '我', peerBubbleSkin: 'plain', peerChatBg: '', peerChatBgBlur: 6,
  peerChatBgDim: 20, peerChatBgFit: 'cover', peerChatFont: 'm'
};

ipcMain.handle('peer:command', (_e, a, q) => {
  calls.push({ a, q });
  if (a === 'configFull') return { ok: true, cfg: Object.assign({}, cfg) };
  if (a === 'set') { Object.assign(cfg, q || {}); return { ok: true, cfg: Object.assign({}, cfg) }; }
  if (a === 'status') return { ok: true, status: { joined: true, peers: [{ fp: 'P'.repeat(22), nick: '小星' }], chat: [], unread: 0, roomId: 'R'.repeat(22), roomPersist: true } };
  if (a === 'friends-status') {
    return { ok: true, friends: [{ fp: 'A'.repeat(22), nick: '小星', state: 'accepted', online: true }], requests: [], note: '' };
  }
  if (a === 'dm-status') return { ok: true, unread: 0, byFp: {} };
  if (a === 'dm-history') return { ok: true, nick: '小星', online: true, msgs: [], persist: true };
  if (a === 'dm-read') return { ok: true };
  return { ok: true };
});
ipcMain.handle('update:status', () => ({ ok: true, status: {} }));
ipcMain.handle('appearance:get', () => ({ ok: true }));
ipcMain.handle('peer:chat-look-get', () => ({ ok: true, looks }));
ipcMain.handle('peer:chat-look-set', (_e, key, patch) => {
  calls.push({ a: 'look-set', key, patch });
  const cur = key === 'room' ? looks.room : (looks.friends[key] || {});
  const next = Object.assign({}, cur, patch || {});
  if (key === 'room') looks.room = next; else looks.friends[key] = next;
  return { ok: true, looks };
});
ipcMain.handle('peer:chat-look-reset', (_e, key, only) => {
  const cur = key === 'room' ? looks.room : (looks.friends[key] || {});
  if (only === 'bg') { for (const f of ['bg', 'blur', 'dim', 'fit']) delete cur[f]; }
  else if (key === 'room') looks.room = {};
  else delete looks.friends[key];
  return { ok: true, looks };
});
const BG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
ipcMain.handle('peer:chat-bg-save', () => ({ ok: true, id: 'bg-aaaa1111', lum: 0.3 }));
ipcMain.handle('peer:chat-bg-get', () => ({ ok: true, data: 'data:image/png;base64,' + BG }));

app.whenReady().then(async () => {
  let w;
  try {
    w = new BrowserWindow({ width: 720, height: 820, show: false, webPreferences: { offscreen: true, preload: path.resolve(__dirname, '../preload.js') } });
    await w.loadFile(path.resolve(__dirname, '../renderer/peer-panel.html'));
    await wait(1100);
    w.webContents.setZoomFactor(1);
    const js = (c) => w.webContents.executeJavaScript(c);
    const menuRows = () => js(`[...document.querySelectorAll('#convMenu button[data-act]')].map(b => b.dataset.act + ':' + (b.textContent || '').trim())`);

    /* 1) 设置页里已经没有「聊天外观」这一块了 */
    await js(`document.querySelector('[data-tab="set"]').click()`);
    await wait(220);
    const setText = await js(`document.getElementById('tab-set').textContent`);
    assert.ok(!setText.includes('气泡皮肤'), '设置页不该再出现气泡皮肤');
    assert.ok(!setText.includes('聊天背景'), '设置页不该再出现聊天背景');
    assert.equal(await js(`!!document.getElementById('skinList')`), false);
    await js(`document.querySelector('[data-tab="chat"]').click()`);
    await wait(220);

    /* 2) 三个点 = 聊天信息；外观从抽屉里的「聊天背景 / 气泡」进 */
    await js(`document.getElementById('chatMore').click()`);
    await wait(220);
    assert.equal(await js(`document.getElementById('groupInfo').hidden`), false, '⋯ 应打开聊天信息');
    assert.ok((await js(`document.getElementById('groupInfo').textContent`)).includes('聊天背景 / 气泡'));
    await js(`document.getElementById('giLook').click()`);
    await wait(220);

    /* 3) 外观页：返回 + 皮肤/背景/字号 */
    const lookRows = await menuRows();
    assert.equal(lookRows.length, 4, '外观页应是 返回 + 皮肤/背景/字号：' + JSON.stringify(lookRows));
    assert.ok(lookRows[0].startsWith('back:'), '第一项要是返回');
    assert.match(lookRows[1], /^skin:气泡皮肤/);
    assert.match(lookRows[2], /^bg:聊天背景/);
    assert.match(lookRows[3], /^font:聊天字号/);
    assert.equal(await js(`document.getElementById('convMenu').hidden`), false, '换目录不应该把菜单关掉');

    /* 4) 选皮肤：立刻生效 + 只落到这个会话 */
    await js(`document.querySelector('#convMenu [data-act="skin"]').click()`);
    await wait(180);
    const skinRows = await menuRows();
    assert.equal(skinRows.length, SKIN_IDS.length + 1, '返回 + 全部皮肤（主进程白名单 ' + SKIN_IDS.length + ' 款）');
    const shownSkins = await js(`[...document.querySelectorAll('#convMenu [data-act="pick-skin"]')].map(b => b.dataset.v)`);
    assert.deepEqual(shownSkins.slice().sort(), SKIN_IDS.slice().sort(), '皮肤列表要和主进程白名单一致');
    await js(`document.querySelector('#convMenu [data-act="pick-skin"][data-v="cat"]').click()`);
    await wait(300);
    assert.equal(await js(`document.body.dataset.bubble`), 'cat');
    assert.equal(looks.room.skin, 'cat', '皮肤要写进房间这一份');
    assert.ok(calls.some((c) => c.a === 'look-set' && c.key === 'room' && c.patch.skin === 'cat'));
    assert.equal(await js(`document.getElementById('convMenu').hidden`), false, '选完留在原地，方便继续调');
    assert.match(await js(`document.querySelector('#convMenu [data-act="pick-skin"][data-v="cat"]').textContent`), /✓/);

    /* 5) 字号 */
    await js(`document.querySelector('#convMenu [data-act="back"]').click()`);
    await wait(160);
    await js(`document.querySelector('#convMenu [data-act="font"]').click()`);
    await wait(160);
    await js(`document.querySelector('#convMenu [data-act="pick-font"][data-v="l"]').click()`);
    await wait(250);
    assert.equal(await js(`document.body.dataset.chatfont`), 'l');
    assert.equal(looks.room.font, 'l');

    /* 6) 背景：从另一项进浮层 */
    await js(`document.querySelector('#convMenu [data-act="back"]').click()`);
    await wait(160);
    await js(`document.querySelector('#convMenu [data-act="bg"]').click()`);
    await wait(250);
    assert.equal(await js(`document.getElementById('bgPop').hidden`), false, '背景浮层要弹出来');
    assert.equal(await js(`document.querySelectorAll('#bgPopList .bgpick[data-pop-bg]').length`), BG_IDS.length + 1,
      '「无」+ 全部预设（主进程白名单 ' + BG_IDS.length + ' 张）');
    const shownBg = await js(`[...document.querySelectorAll('#bgPopList [data-pop-bg]')].map(b => b.dataset.popBg).filter(Boolean)`);
    assert.deepEqual(shownBg.slice().sort(), BG_IDS.slice().sort(), '背景列表要和主进程白名单一致');
    assert.match(await js(`document.getElementById('bgPopWho').textContent`), /房间聊天/);
    await js(`document.querySelector('#bgPop [data-pop-bg="stars"]').click()`);
    await wait(250);
    assert.equal(await js(`document.body.dataset.chatbg`), 'stars');
    assert.equal(looks.room.bg, 'stars');

    /* 7) 再进外观页：目录项要带当前值 */
    await js(`document.getElementById('chatMore').click()`);
    await wait(220);
    if (!(await js(`document.getElementById('groupInfo').hidden`))) {
      await js(`document.getElementById('giLook').click()`);
      await wait(220);
    }
    assert.match(await js(`document.querySelector('#convMenu [data-act="skin"]').textContent`), /猫/);

    console.log('PASS chat look: 入口只在⋯里 / 两级目录 / 皮肤·背景·字号按会话存');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (w) w.destroy();
    app.exit(process.exitCode || 0);
  }
});
