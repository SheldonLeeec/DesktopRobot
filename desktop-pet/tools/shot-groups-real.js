/* 真实面板截图：竖栏 / 群列表 / 浏览未加入 / 聊天信息 / 我的名片 / 资料卡。
   用假 IPC 喂数据，不连网；输出到 docs/，用于文档与视觉回归。 */
'use strict';
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, '..', 'docs');
const SELF = 'S'.repeat(22);
const PEER = 'P'.repeat(22);
const FRIEND = 'F'.repeat(22);
const ROOM = 'room-main01';
const ROOM2 = 'room-side02';
const state = { joined: true, roomId: ROOM };
const groups = [
  { roomId: 'lobby-room01', invite: 'QC2.lobby', name: '大厅', alias: '大厅', lobby: true, addedAt: 0, lastAt: 0, lastCount: 5, lastCountAt: Date.now(), muted: false, roomNick: '', unread: 0 },
  { roomId: ROOM, invite: 'QC2.main', name: '我的群', alias: '群一', addedAt: 1, lastAt: 3, lastCount: 2, lastCountAt: Date.now() - 3600000, muted: false, roomNick: '', unread: 0, invited: [{ fp: FRIEND, at: Date.now() }] },
  { roomId: ROOM2, invite: 'QC2.side', name: '群聊 side', alias: '夜猫子', addedAt: 2, lastAt: 2, lastCount: 4, lastCountAt: Date.now() - 7200000, muted: true, roomNick: '', unread: 3 },
  { roomId: 'room-third3', invite: 'QC2.third', name: '群聊 thir', alias: '', addedAt: 3, lastAt: 1, lastCount: 0, lastCountAt: 0, muted: false, roomNick: '', unread: 0 }
];

ipcMain.handle('peer:command', (_e, a, q) => {
  if (a === 'status') return {
    ok: true,
    status: {
      joined: state.joined, roomId: state.roomId, room: '群一', selfFp: SELF, ownerFp: SELF,
      peers: [
        { fp: PEER, nick: '阿满', state: 'present', note: '在写代码', act: 'video', actn: '哔哩哔哩', av: { k: 'preset', i: 'fox', v: '' } },
        { fp: 'B'.repeat(22), nick: '豆豆', state: 'present', note: '', act: '', actn: '', av: { k: 'preset', i: 'rabbit', v: '' } },
        { fp: 'C'.repeat(22), nick: '老陈', state: 'suspect', note: '', act: '', actn: '', av: null }
      ],
      chat: [
        { id: 'm1', at: Date.now() - 60000, fp: PEER, nick: '阿满', text: '晚上一起看电影？', sys: false },
        { id: 'm2', at: Date.now() - 30000, fp: 'self', nick: '阿寻', text: '好呀，我把作业写完就来', self: true, sys: false,
          quote: { id: 'm1', nick: '阿满', text: '晚上一起看电影？', kind: 'text' } },
        /* 名片消息：截图里要能看到那张卡 */
        { id: 'm3', at: Date.now() - 12000, fp: PEER, nick: '阿满', text: '[名片] 小星', self: false,
          card: { fp: FRIEND, nick: '小星', bio: '跑完再写代码', tags: ['跑步', '代码'],
            av: { k: 'preset', i: 'cat', v: '' }, pub: '' } }
      ], unread: 0, roomPersist: false
    }
  };
  if (a === 'groups-list') return { ok: true, groups, active: state.roomId };
  if (a === 'chat-log-load') return { ok: true, msgs: [{ id: 'h1', nick: '小星', text: '上次聊到哪了', at: Date.now() - 60000 }] };
  if (a === 'friends-status') return {
    ok: true, requests: [], note: '', recos: [],
    groupInvites: [{ id: 'gi1', from: FRIEND, fromNick: '小满', name: '周末爬山', invite: 'QC2.' + 'K'.repeat(22) + '.' + 'S'.repeat(22) + '.' + 'F'.repeat(22), at: Date.now() }],
    friends: [
      { fp: FRIEND, nick: '小星', display: '小满', alias: '小满', state: 'accepted', online: true, bio: '跑完再写', tags: ['跑步', '代码'], av: { k: 'preset', i: 'cat', v: '' }, pinAt: 1, lastSeenAt: Date.now(), lastSeenText: '刚刚' },
      { fp: 'D'.repeat(22), nick: 'Zacky', display: 'Zacky', alias: '', state: 'accepted', online: false, bio: '', tags: [], av: null, pinAt: 0, lastSeenAt: Date.now() - 720000, lastSeenText: '12 分钟前' }
    ]
  };
  if (a === 'dm-status') return { ok: true, unread: 0, byFp: {} };
  if (a === 'dm-history') return {
    ok: true, fp: q.fp, nick: '小星', online: true, persist: true,
    msgs: [
      { id: 'd1', at: Date.now() - 120000, text: '今晚一起看电影？', self: false },
      { id: 'd2', at: Date.now() - 60000, text: '好呀，我买票', self: true }
    ]
  };
  if (a === 'avatar-list') return { ok: true, list: [] };
  if (a === 'avatar-self') return { ok: true, av: { k: 'preset', i: 'moon', v: '' }, data: '' };
  if (a === 'configFull') return { ok: true, cfg: { peerNick: '阿寻', peerBio: '写代码，偶尔跑步', peerTags: '代码|跑步|夜猫子', peerNote: '去吃饭，半小时回来', peerLastRoom: 'QC2.main' } };
  return { ok: true };
});
ipcMain.handle('update:status', () => ({ ok: true, status: {} }));
ipcMain.handle('peer:chat-look-get', () => ({ ok: true, looks: { room: {}, friends: {} } }));
ipcMain.handle('peer:mail', () => ({ ok: true, state: 'off' }));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const win = new BrowserWindow({
    width: 760, height: 820, show: true, frame: false,
    backgroundColor: '#141822', hasShadow: false,
    webPreferences: { preload: path.join(ROOT, 'preload.js'), backgroundThrottling: false }
  });
  await win.loadFile(path.join(ROOT, 'renderer', 'peer-panel.html'));
  win.webContents.setZoomFactor(1);
  win.focus();
  await wait(1600);
  const js = (c) => win.webContents.executeJavaScript(c);
  const shot = async (name) => {
    win.webContents.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 });
    await wait(120);
    const img = await win.capturePage();
    fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG());
    console.log('shot', name, img.getSize().width + 'x' + img.getSize().height);
  };

  await shot('groups-real-joined');

  /* 右键菜单 + 引用条 */
  await js(`document.querySelector('#log .msg[data-mid="m1"]')
    .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 620, clientY: 430 }))`);
  await wait(220);
  await shot('groups-real-msgmenu');
  await js(`document.querySelector('#msgMenu [data-act="quote"]').click()`);
  await wait(220);
  await shot('groups-real-quote');
  await js(`document.getElementById('quoteClose').click()`);
  await wait(150);

  /* 有字时输入框右端露出发送键 */
  await js(`(()=>{const t=document.getElementById('text');
    t.value='明天八点在大厅集合，我带上相机';
    t.dispatchEvent(new Event('input',{bubbles:true}));t.focus();})()`);
  await wait(220);
  await shot('groups-real-typing');
  await js(`(()=>{const t=document.getElementById('text');t.value='';
    t.dispatchEvent(new Event('input',{bubbles:true}));t.blur();})()`);
  await wait(150);

  await js(`document.querySelector('[data-group="${ROOM2}"]').click()`);
  await wait(400);
  await shot('groups-real-browse');

  await js(`document.querySelector('[data-group="${ROOM}"]').click()`);
  await wait(300);
  await js(`document.getElementById('chatMore').click()`);
  await wait(400);
  await shot('groups-real-info');

  await js(`document.querySelector('#groupInfo [data-invite]').click()`);
  await wait(450);
  await shot('groups-real-invite');
  await js(`document.getElementById('ifClose').click()`);
  await wait(250);

  await js(`document.getElementById('giBack').click()`);
  await wait(350);
  await js(`document.getElementById('railMe').click()`);
  await wait(350);
  await shot('groups-real-me');

  await js(`document.getElementById('cardMask').hidden = true`);
  await js(`document.querySelector('#members [data-peer-fp] .mava').click()`);
  await wait(350);
  await shot('groups-real-card');

  await js(`document.getElementById('cardMask').hidden = true`);
  /* ＋ 里的「个人名片」 */
  await js(`document.getElementById('btnMore').click()`);
  await wait(200);
  await shot('groups-real-more');
  await js(`document.querySelector('#morePop [data-more="card"]').click()`);
  await wait(400);
  await shot('groups-real-cardpick');
  await js(`document.getElementById('cardPickMask').hidden = true`);

  await js(`document.getElementById('btnNewGroup').click()`);
  await wait(350);
  await shot('groups-real-pick');

  await js(`document.getElementById('gpJoin').click()`);
  await wait(280);
  await shot('groups-real-join');
  await js(`document.getElementById('groupPickMask').hidden = true`);

  await js(`document.getElementById('btnNewGroup').click()`);
  await wait(250);
  await js(`document.getElementById('gpNew').click()`);
  await wait(350);
  await shot('groups-real-newgroup');

  await js(`document.getElementById('newGroupMask').hidden = true`);
  await js(`document.querySelector('#sideFriends [data-dm-fp]').click()`);
  await wait(500);
  await shot('groups-real-dm');
  await js(`document.getElementById('dmPlus').click()`);
  await wait(260);
  await shot('groups-real-dm-more');

  win.destroy();
  app.exit(0);
});
