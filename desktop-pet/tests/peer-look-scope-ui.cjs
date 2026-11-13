/* 每个聊天各自一份背景：房间一套、每个私聊各一套，互不影响。
   运行：node_modules/.bin/electron tests/peer-look-scope-ui.cjs */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const assert = require('node:assert/strict');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const FP_A = 'A'.repeat(22);
const FP_B = 'B'.repeat(22);
const looks = { room: {}, friends: {} };
/* 'ok' = 正常；'no-handler' = 主进程没有 chat-look-* 通道（桌宠还是旧进程） */
let mode = 'ok';

ipcMain.handle('peer:command', (_e, a, q) => {
  if (a === 'configFull') {
    return { ok: true, cfg: { peerNick: '我', peerBubbleSkin: 'plain', peerChatBg: '', peerChatBgBlur: 6, peerChatBgDim: 42, peerChatBgFit: 'cover', peerChatFont: 'm' } };
  }
  if (a === 'status') return { ok: true, status: { joined: true, peers: [], chat: [] } };
  if (a === 'friends-status') {
    return { ok: true, friends: [
      { fp: FP_A, nick: '小星', state: 'accepted', online: true },
      { fp: FP_B, nick: '老陈', state: 'accepted', online: true }
    ], requests: [], note: '' };
  }
  if (a === 'dm-status') return { ok: true, unread: 0, byFp: {} };
  if (a === 'dm-history') return { ok: true, nick: q && q.fp === FP_A ? '小星' : '老陈', online: true, msgs: [], persist: true };
  if (a === 'dm-read') return { ok: true };
  return { ok: true };
});
ipcMain.handle('update:status', () => ({ ok: true, status: {} }));
ipcMain.handle('peer:chat-look-get', () => {
  if (mode === 'no-handler') throw new Error("No handler registered for 'peer:chat-look-get'");
  return { ok: true, looks };
});
ipcMain.handle('peer:chat-look-set', (_e, key, patch) => {
  if (mode === 'no-handler') throw new Error("No handler registered for 'peer:chat-look-set'");
  const cur = key === 'room' ? looks.room : (looks.friends[key] || {});
  const next = Object.assign({}, cur, patch || {});
  if (key === 'room') looks.room = next; else looks.friends[key] = next;
  return { ok: true, looks };
});
ipcMain.handle('peer:chat-look-reset', (_e, key) => {
  if (key === 'room') looks.room = {}; else delete looks.friends[key];
  return { ok: true, looks };
});

app.whenReady().then(async () => {
  let w;
  try {
    w = new BrowserWindow({
      width: 720, height: 820, show: false,
      webPreferences: { offscreen: true, preload: path.resolve(__dirname, '../preload.js') }
    });
    await w.loadFile(path.resolve(__dirname, '../renderer/peer-panel.html'));
    await wait(1100);
    const js = (code) => w.webContents.executeJavaScript(code);
    const bg = () => js(`document.body.dataset.chatbg || ''`);
    /* 新的入口是两级目录：⋯ → 聊天外观 → 聊天背景 */
    const openBg = async (anchor) => {
      await js(`document.getElementById('${anchor}').click()`);
      await wait(200);
      /* 已进房时 ⋯ 打开的是聊天信息抽屉，外观从抽屉里进；未进房才走旧目录 */
      if (!(await js(`document.getElementById('groupInfo').hidden`))) {
        await js(`document.getElementById('giLook').click()`);
        await wait(200);
      }
      await js(`document.querySelector('#convMenu [data-act="pane"][data-to="look"]')?.click()`);
      await wait(160);
      await js(`document.querySelector('#convMenu [data-act="bg"]').click()`);
      await wait(220);
    };

    assert.equal(await bg(), '', '初始没有背景');

    /* 房间聊天：⋯ → 聊天背景 → 星空 */
    await openBg('chatMore');
    assert.equal(await js(`document.getElementById('bgPop').hidden`), false, '背景浮层要弹出来');
    assert.match(await js(`document.getElementById('bgPopWho').textContent`), /房间聊天/);
    await js(`document.querySelector('#bgPop [data-pop-bg="stars"]').click()`);
    await wait(250);
    assert.equal(await bg(), 'stars', '房间背景改成星空');
    assert.equal(looks.room.bg, 'stars', '房间配置要落盘');

    /* 打开私聊 A：还没单独设过，应该回到默认（无背景） */
    await js(`document.querySelector('[data-dm-fp="${FP_A}"]').click()`);
    await wait(400);
    assert.equal(await bg(), '', '私聊 A 不能被房间背景带跑');
    assert.equal(looks.friends[FP_A], undefined);

    /* 私聊 A 设成暮色 */
    await openBg('dmMore');
    assert.match(await js(`document.getElementById('bgPopWho').textContent`), /小星/);
    await js(`document.querySelector('#bgPop [data-pop-bg="dusk"]').click()`);
    await wait(250);
    assert.equal(await bg(), 'dusk', '私聊 A 用暮色');
    assert.equal(looks.friends[FP_A].bg, 'dusk');

    /* 回房间：还是星空 */
    await js(`document.getElementById('dmBack').click()`);
    await wait(400);
    assert.equal(await bg(), 'stars', '回房间要恢复房间自己的背景');

    /* 再打开私聊 A：暮色还在 */
    await js(`document.querySelector('[data-dm-fp="${FP_A}"]').click()`);
    await wait(400);
    assert.equal(await bg(), 'dusk', '私聊 A 的背景要记住');

    /* 打开私聊 B：不受 A 影响，仍是默认 */
    await js(`document.getElementById('dmBack').click()`);
    await wait(300);
    await js(`document.querySelector('[data-dm-fp="${FP_B}"]').click()`);
    await wait(400);
    assert.equal(await bg(), '', '私聊 B 不该继承私聊 A 的背景');

    /* B 点「用默认」没有副作用；A 点「用默认」要把自己那条删掉 */
    await openBg('dmMore');
    await js(`document.getElementById('bgPopReset').click()`);
    await wait(250);
    assert.equal(looks.friends[FP_B], undefined, '没设过的会话点「用默认」保持干净');

    /* 关掉面板再打开（整页重载）：房间和每个私聊的背景都要还在 */
    await w.reload();
    await wait(1100);
    assert.equal(await bg(), 'stars', '重开面板后房间背景要恢复');
    await js(`document.querySelector('[data-dm-fp="${FP_A}"]').click()`);
    await wait(450);
    assert.equal(await bg(), 'dusk', '重开面板后私聊 A 的背景要恢复');
    await js(`document.getElementById('dmBack').click()`);
    await wait(350);


    /* 皮肤也按会话存：房间设猫、私聊 A 设狗，来回切各是各的 */
    const skin = () => js(`document.body.dataset.bubble || ''`);
    const pickSkin = async (anchor, v) => {
      await js(`document.getElementById('${anchor}').click()`);
      await wait(200);
      if (!(await js(`document.getElementById('groupInfo').hidden`))) {
        await js(`document.getElementById('giLook').click()`);
        await wait(200);
      }
      await js(`document.querySelector('#convMenu [data-act="pane"][data-to="look"]')?.click()`);
      await wait(160);
      await js(`document.querySelector('#convMenu [data-act="skin"]').click()`);
      await wait(160);
      await js(`document.querySelector('#convMenu [data-act="pick-skin"][data-v="${v}"]').click()`);
      await wait(260);
      await js(`document.getElementById('convMenu').hidden = true`);
    };
    assert.equal(await skin(), 'plain', '默认是简洁');
    await pickSkin('chatMore', 'cat');
    assert.equal(await skin(), 'cat');
    assert.equal(looks.room.skin, 'cat', '房间皮肤要单独记一份');
    await js(`document.querySelector('[data-dm-fp="${FP_A}"]').click()`);
    await wait(420);
    assert.equal(await skin(), 'plain', '房间换肤不能把私聊也换掉');
    await pickSkin('dmMore', 'dog');
    assert.equal(await skin(), 'dog');
    assert.equal(looks.friends[FP_A].skin, 'dog');
    await js(`document.getElementById('dmBack').click()`);
    await wait(380);
    assert.equal(await skin(), 'cat', '回房间要恢复房间自己的皮肤');
    assert.equal(looks.room.bg, 'stars', '换肤不该顺手改掉背景');

    /* 主进程还是旧版、没有 chat-look-* 通道（连读取都没有）：
       浮层必须自己标出来，点背景也要给提示，不能「点了没反应」 */
    mode = 'no-handler';
    await w.reload();
    await wait(1100);
    const before = await bg();
    await openBg('chatMore');
    assert.equal(await js(`document.getElementById('bgPopTip').classList.contains('warn')`), true,
      '浮层里要标出「背景服务没加载完」');
    await js(`document.querySelector('#bgPop [data-pop-bg="mint"]').click()`);
    await wait(400);
    assert.match(await js(`(document.getElementById('chatToast').textContent || '').trim()`), /重启/,
      '通道缺失时要提示重启桌宠');
    assert.equal(await bg(), before, '失败时不能把当前背景改掉');

    console.log('PASS chat look scope: room / DM A / DM B keep their own backgrounds');
    console.log('PASS chat look persist: 重载后房间与私聊各自的背景都还在');
    console.log('PASS chat look guard: 缺少通道时浮层与提示都写明要重启');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (w) w.destroy();
    app.exit(process.exitCode || 0);
  }
});
