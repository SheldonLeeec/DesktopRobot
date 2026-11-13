/* 输入区收纳 / 引用 / 回到最新 / 拍摄入口的真窗口验收：
   - 输入行只剩「语音 / 输入 / 表情 / ＋」，相册、拍摄、名片收进 ＋
   - 右键消息能引用，引用条、发送参数、气泡里的引用块都要对
   - 私聊同样能引用
   - 往上滚之后右下角出现「回到最新」，点了回到底部并消失
   运行：node_modules/.bin/electron tests/peer-quote-ui.cjs
*/
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');

app.setPath('userData', fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'peer-quote-ui-')));

const SELF = 'S'.repeat(22);
const PEER = 'P'.repeat(22);
const ROOM = 'room-quote01';
const calls = [];
const now = Date.now();
const chat = [];
for (let i = 0; i < 30; i++) {
  chat.push({ at: now - 300000 + i * 1000, id: 'f' + i, fp: PEER, nick: '阿满', text: '填充 ' + i, self: false });
}
chat.push({ at: now - 20000, id: 'm1', fp: PEER, nick: '阿满', text: '今晚一起看片子吗', self: false });
chat.push({ at: now - 10000, id: 'm2', fp: SELF, nick: '我', text: '好呀', self: true });

const dmMsgs = [];
for (let i = 0; i < 30; i++) {
  dmMsgs.push({ id: 'df' + i, at: now - 400000 + i * 1000, text: '私聊填充 ' + i, self: i % 2 === 0 });
}
dmMsgs.push({ id: 'd1', at: now - 60000, text: '在忙吗', self: false });
dmMsgs.push({ id: 'd2', at: now - 30000, text: '刚写完', self: true });

ipcMain.handle('peer:command', (_e, a, q) => {
  calls.push({ a, q });
  if (a === 'status') {
    return {
      ok: true,
      status: {
        joined: true, roomId: ROOM, room: '引用测试群', selfFp: SELF,
        peers: [{ fp: PEER, nick: '阿满', state: 'present', note: '', act: '', actn: '', av: { k: 'preset', i: 'fox', v: '' } }],
        chat: chat.slice(), unread: 0, roomPersist: false
      }
    };
  }
  if (a === 'say') {
    chat.push({
      at: Date.now(), id: 'self' + chat.length, fp: 'self', nick: '我',
      text: q.text, self: true, quote: q.quote || null
    });
    return { ok: true };
  }
  if (a === 'groups-list') return { ok: true, groups: [{ roomId: ROOM, invite: 'QC2.main', name: '引用测试群', alias: '引用测试群', lobby: false }], active: ROOM };
  if (a === 'chat-log-load') return { ok: true, msgs: [], persist: false };
  if (a === 'friends-status') {
    return {
      ok: true, requests: [], note: '', recos: [], groupInvites: [],
      friends: [{ fp: PEER, nick: '阿满', display: '阿满', alias: '', state: 'accepted', online: true, bio: '', tags: [], av: { k: 'preset', i: 'fox', v: '' }, pinAt: 1, lastSeenAt: now, lastSeenText: '刚刚' }]
    };
  }
  if (a === 'dm-status') return { ok: true, unread: 0, byFp: {} };
  if (a === 'dm-history') return { ok: true, fp: q.fp, nick: '阿满', online: true, persist: true, msgs: dmMsgs.slice() };
  if (a === 'dm-send') {
    dmMsgs.push({ id: 'd' + (dmMsgs.length + 1), at: Date.now(), text: q.text, self: true, quote: q.quote || null });
    return { ok: true };
  }
  if (a === 'avatar-list') return { ok: true, list: [] };
  if (a === 'avatar-self') return { ok: true, av: { k: 'preset', i: 'moon', v: '' }, data: '' };
  if (a === 'configFull') return { ok: true, cfg: { peerNick: '阿寻', peerLastRoom: 'QC2.main' } };
  return { ok: true };
});
ipcMain.handle('update:status', () => ({ ok: true, status: {} }));
ipcMain.handle('peer:chat-look-get', () => ({ ok: true, looks: { room: {}, friends: {} } }));
ipcMain.handle('peer:mail', () => ({ ok: true, state: 'off' }));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  let w;
  try {
    w = new BrowserWindow({
      width: 760, height: 820, show: false,
      webPreferences: { offscreen: true, preload: path.resolve(__dirname, '../preload.js') }
    });
    await w.loadFile(path.resolve(__dirname, '../renderer/peer-panel.html'));
    await wait(1600);
    const js = (c) => w.webContents.executeJavaScript(c);

    /* 1. 输入行：左边语音，右边表情 + ＋，中间只有输入框 */
    assert.equal(await js(`!!document.getElementById('btnPhoto') || !!document.getElementById('btnCard')`), false,
      '照片 / 名片不能再单独占输入行');
    assert.equal(await js(`document.querySelector('.inputrow').firstElementChild.id`), 'btnVoice', '最左是语音');
    assert.equal(await js(`document.querySelector('.inputrow').lastElementChild.id`), 'btnMore', '最右是 ＋');
    assert.equal(await js(`document.querySelector('.inputrow').children.length`), 4, '一排只有四个元素');
    const wText = await js(`document.getElementById('text').getBoundingClientRect().width`);
    assert.ok(wText > 120, '输入框不能被按钮挤没了，实际 ' + wText);

    /* 2. ＋ 面板：相册 / 拍摄 / 名片 */
    await js(`document.getElementById('btnMore').click()`);
    await wait(120);
    assert.equal(await js(`document.getElementById('morePop').hidden`), false, '＋ 应打开收纳面板');
    assert.equal(await js(`document.querySelectorAll('#morePop [data-more]').length`), 3, '三项');
    await js(`document.getElementById('btnMore').click()`);
    await wait(80);
    assert.equal(await js(`document.getElementById('morePop').hidden`), true, '再点一次收起');

    /* 3. 拍摄入口：弹层要先出来（没有摄像头时里面给提示，不能什么都不发生） */
    await js(`document.getElementById('btnMore').click()`);
    await wait(100);
    await js(`document.querySelector('#morePop [data-more="camera"]').click()`);
    await wait(300);
    assert.equal(await js(`document.getElementById('camMask').hidden`), false, '拍摄要弹摄像头');
    await js(`document.getElementById('camClose').click()`);
    await wait(150);
    assert.equal(await js(`document.getElementById('camMask').hidden`), true, '关掉要收起');

    /* 4. 群聊引用：右键 → 引用 → 引用条 → 发送参数 */
    await js(`document.querySelector('#log .msg[data-mid="m1"]')
      .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 200, clientY: 300 }))`);
    await wait(120);
    assert.ok(await js(`!!document.querySelector('#msgMenu [data-act="quote"]')`), '右键菜单要有「引用」');
    await js(`document.querySelector('#msgMenu [data-act="quote"]').click()`);
    await wait(120);
    assert.equal(await js(`document.getElementById('quoteBar').hidden`), false, '引用条要出现');
    assert.ok((await js(`document.getElementById('quoteText').textContent`)).includes('今晚一起看片子'),
      '引用条要写清引的是哪句');
    assert.ok((await js(`document.getElementById('quoteWho').textContent`)) === '阿满', '引用条要有说话人');
    await js(`(()=>{const t=document.getElementById('text');t.value='几点';t.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('btnSend').click();})()`);
    await wait(500);
    const said = calls.filter((c) => c.a === 'say').pop();
    assert.equal(said.q.quote && said.q.quote.id, 'm1', '发送时要带上引用的原消息 id');
    assert.ok(said.q.quote.text.includes('今晚一起看片子'), '引用摘要要跟着消息走');
    assert.equal(await js(`document.getElementById('quoteBar').hidden`), true, '发完要收掉引用条');
    await wait(1300);
    assert.ok(await js(`!!document.querySelector('#log .q-ref[data-quote-id="m1"]')`), '自己那条消息上要画出引用块');

    /* 5. 收到一条带引用的消息（对方也用了新版本） */
    chat.push({
      at: Date.now(), id: 'in-q1', fp: PEER, nick: '阿满', text: '八点行不行',
      self: false, quote: { id: 'm2', nick: '我', text: '好呀', kind: 'text' }
    });
    await wait(1400);
    assert.ok(await js(`!!document.querySelector('#log .msg[data-mid="in-q1"] .q-ref')`), '入站引用要能显示');

    /* 6. 回到最新：滚上去出现，点了回底并消失 */
    await js(`(()=>{const l=document.getElementById('log');l.scrollTop=0;l.dispatchEvent(new Event('scroll'));})()`);
    await wait(150);
    assert.equal(await js(`document.getElementById('chatLatest').hidden`), false, '离开底部要出现回到最新');
    await js(`document.getElementById('chatLatest').click()`);
    await wait(700);
    assert.equal(await js(`document.getElementById('chatLatest').hidden`), true, '回到底部后要收起');

    /* 7. 私聊：同样能引用 */
    await js(`document.querySelector('#sideFriends [data-dm-fp="${PEER}"]').click()`);
    await wait(800);
    assert.equal(await js(`document.getElementById('tab-dm').hidden`), false, '应进入私聊');
    /* 私聊的 ＋ 必须是输入行那颗，别和标题栏的 ⋯ 撞 id */
    assert.equal(await js(`document.querySelector('#dmComposer .inputrow').lastElementChild.id`), 'dmPlus',
      '私聊最右是 ＋');
    await js(`document.getElementById('dmPlus').click()`);
    await wait(150);
    assert.equal(await js(`document.getElementById('dmMorePop').hidden`), false, '私聊 ＋ 也要打开收纳面板');
    assert.equal(await js(`document.querySelectorAll('#dmMorePop [data-more]').length`), 3, '同样三项');
    await js(`document.getElementById('dmPlus').click()`);
    await wait(100);
    await js(`document.querySelector('#dmLog .msg[data-dmid="d1"]')
      .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 220, clientY: 320 }))`);
    await wait(120);
    assert.ok(await js(`!!document.querySelector('#msgMenu [data-act="quote"]')`), '私聊右键也要能引用');
    await js(`document.querySelector('#msgMenu [data-act="quote"]').click()`);
    await wait(120);
    assert.equal(await js(`document.getElementById('dmQuoteBar').hidden`), false, '私聊引用条要出现');
    await js(`(()=>{const t=document.getElementById('dmText');t.value='不忙';t.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('dmSend').click();})()`);
    await wait(800);
    const dsaid = calls.filter((c) => c.a === 'dm-send').pop();
    assert.equal(dsaid.q.quote && dsaid.q.quote.id, 'd1', '私聊发送要带上引用');
    assert.ok(await js(`!!document.querySelector('#dmLog .q-ref[data-quote-id="d1"]')`), '私聊气泡上要有引用块');

    /* 8. 私聊也有回到最新 */
    await js(`(()=>{const l=document.getElementById('dmLog');l.scrollTop=0;l.dispatchEvent(new Event('scroll'));})()`);
    await wait(150);
    assert.equal(await js(`document.getElementById('dmLatest').hidden`), false, '私聊离开底部也要出现回到最新');

    console.log('PASS quote UI: composer / more / camera entry / quote / latest');
    w.destroy();
    app.exit(0);
  } catch (e) {
    console.error(e && e.stack || e);
    if (w) w.destroy();
    app.exit(1);
  }
});
