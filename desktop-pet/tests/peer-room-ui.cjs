/* 房间层级 UI：房间卡、房主标识、入房申请、成员头像。
   这些是「用户一眼要知道我在哪、还有谁、有人要进来吗」的信息，
   以前分散在状态栏和好友页签里，或者根本没有。 */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');

const OWNER = 'O'.repeat(22);
const SELF = 'S'.repeat(22);
const PEER = 'P'.repeat(22);
const calls = [];
let joined = true;
let requests = [{ id: 'req-room-1', fp: 'D'.repeat(22), nick: '豆豆', expires: Date.now() + 60000 }];

ipcMain.handle('peer:command', (_e, a, q) => {
  calls.push({ a, q });
  if (a === 'status') {
    return {
      ok: true,
      status: {
        joined, room: 'ABC123', roomId: 'R'.repeat(22),
        ownerFp: OWNER, selfFp: SELF,
        peers: [
          { fp: OWNER, nick: '小星', state: 'present', owner: true, note: '在写代码', act: '', actn: '' },
          { fp: PEER, nick: '阿满', state: 'present', owner: false, note: '', act: 'video', actn: '哔哩哔哩' }
        ],
        chat: [
          { id: 'm1', at: Date.now() - 60000, fp: PEER, nick: '阿满', text: '晚上一起看电影？', sys: false },
          { id: 'm2', at: Date.now() - 30000, fp: 'self', nick: '阿寻', text: '好呀，我把作业写完就来', self: true, sys: false }
        ],
        unread: 0, relays: { ok: 6, total: 6 }, roomPersist: false
      }
    };
  }
  if (a === 'friends-status') {
    return {
      ok: true,
      friends: [
        { fp: PEER, nick: '阿满', state: 'accepted', online: true },
        { fp: 'F'.repeat(22), nick: 'Zacky', state: 'accepted', online: false, lastSeenText: '12 分钟前' }
      ],
      requests, note: ''
    };
  }
  if (a === 'friends-answer') {
    requests = requests.filter((x) => x.id !== (q && q.id));
    return { ok: true };
  }
  if (a === 'configFull') {
    return { ok: true, cfg: { peerNick: '阿寻', peerMaxPeople: 4, peerBubbleSkin: 'plain', peerChatFont: 'm' } };
  }
  if (a === 'dm-status') return { ok: true, unread: 0, byFp: {} };
  if (a === 'prankStatus') return { ok: true, status: { panicUntil: 0, level: 1, logs: [] } };
  if (a === 'invite') return { ok: true, invite: 'QC2.xxxx.yyyy.zzzz' };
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

    const text = (sel) => w.webContents.executeJavaScript(
      `(() => { const el = document.querySelector(${JSON.stringify(sel)}); return el ? el.textContent : ''; })()`);

    /* 1. 房间卡：房间号 + 关系 + 本机人数（3 人 / 上限 4） */
    const card = await text('#roomCard');
    assert.match(card, /ABC123/, '房间卡要显示完整房间号，实际：' + card);
    assert.match(card, /小星、阿满/, '房间卡要说明和谁在一起，实际：' + card);
    assert.match(card, /3\/4/, '要显示本机人数/上限，实际：' + card);

    /* 2. 房主标识只出现在房主身上，自己不是房主 */
    const ownerChips = await w.webContents.executeJavaScript(
      `[...document.querySelectorAll('#members .mrow')].map(r => [r.querySelector('.mnick')?.textContent, !!r.querySelector('.mrole:not(.me)')])`);
    assert.deepEqual(ownerChips.find((x) => x[0] === '小星'), ['小星', true], '房主要带标识');
    assert.deepEqual(ownerChips.find((x) => x[0] === '阿满'), ['阿满', false], '普通成员不带房主标识');
    assert.deepEqual(ownerChips.find((x) => x[0] === '阿寻'), ['阿寻', false], '自己不是房主时不带房主标识');

    /* 3. 成员头像是昵称首字，不是灰点 */
    const avatars = await w.webContents.executeJavaScript(
      `[...document.querySelectorAll('#members .mrow')].map(r => [
        r.querySelector('.mnick')?.textContent || '',
        r.querySelector('.mava i')?.textContent || ''
      ])`);
    assert.equal(avatars.length, 3, '自己 + 两位成员');
    for (const [nick, ch] of avatars) {
      assert.equal(ch, Array.from(nick)[0], '头像应该是「' + nick + '」的首字，实际：' + ch);
    }

    /* 4. 先截一张「有待处理申请」的图，再点同意 */
    const dir = path.resolve(__dirname, '../../.tmp-ui');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'room-panel.png'), (await w.webContents.capturePage()).toPNG());

    assert.equal(await w.webContents.executeJavaScript(`document.getElementById('roomReqs').hidden`), false,
      '有入房申请时侧栏要显示');
    const reqText = await text('#roomReqs');
    assert.match(reqText, /豆豆/, '要写清是谁要进房');
    assert.match(reqText, /申请加入/);
    await w.webContents.executeJavaScript(`document.querySelector('#roomReqs [data-friend-action="allow"]').click()`);
    await wait(200);
    assert.ok(calls.some((c) => c.a === 'friends-answer' && c.q.accept === true && c.q.id === 'req-room-1'),
      '同意要把 requestId 和 accept=true 发回去');
    assert.equal(await w.webContents.executeJavaScript(`document.getElementById('roomReqs').hidden`), true,
      '处理完申请要立刻收起');

    fs.writeFileSync(path.join(dir, 'room-panel-after.png'), (await w.webContents.capturePage()).toPNG());

    /* 5. 没进房的空状态：房间卡给下一步，不显示申请区 */
    joined = false;
    await wait(1200);
    const offCard = await text('#roomCard');
    assert.match(offCard, /还没进房间/, '未进房时房间卡要说明状态，实际：' + offCard);
    assert.equal(await w.webContents.executeJavaScript(`document.getElementById('roomReqs').hidden`), true,
      '没进房时不应该显示入房申请');
    fs.writeFileSync(path.join(dir, 'room-panel-empty.png'), (await w.webContents.capturePage()).toPNG());

    console.log('PASS room UI: 房间卡 / 房主标识 / 成员头像 / 入房申请同意 / 空状态 / 截图');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (w) w.destroy();
    app.exit(process.exitCode || 0);
  }
});
