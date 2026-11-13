/* 多群聊 UI：竖栏、群列表、单击浏览/双击加入、聊天信息、我的名片、资料卡。
   这一版把 mock 里的设计落到真实面板；测试只验证「看得见的行为」，
   不复制实现细节。 */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const assert = require('node:assert/strict');

const SELF = 'S'.repeat(22);
const PEER = 'P'.repeat(22);
const FRIEND = 'F'.repeat(22);
const FRIEND2 = 'G'.repeat(22);
const ROOM = 'room-main01';
const ROOM2 = 'room-side02';
const calls = [];
const state = {
  joined: true,
  roomId: ROOM,
  peers: [
    { fp: PEER, nick: '阿满', state: 'present', note: '在写代码', act: '', actn: '', av: { k: 'preset', i: 'fox', v: '' } }
  ]
};

const groups = [
  { roomId: 'lobby-room01', invite: 'QC2.lobby', name: '大厅', alias: '大厅', lobby: true, addedAt: 0, lastAt: 0, lastCount: 3, lastCountAt: Date.now(), muted: false, roomNick: '', unread: 0 },
  { roomId: ROOM, invite: 'QC2.main', name: '我的群', alias: '群一', addedAt: 1, lastAt: 3, lastCount: 2, lastCountAt: Date.now() - 3600000, muted: false, roomNick: '', unread: 0, invited: [{ fp: FRIEND, at: Date.now(), lastAt: Date.now(), delivered: Date.now(), fail: '' }], members: [{ fp: 'H'.repeat(22), nick: '老K', at: Date.now() - 3600000 }] },
  { roomId: ROOM2, invite: 'QC2.side', name: '群聊 side', alias: '夜猫子', addedAt: 2, lastAt: 2, lastCount: 4, lastCountAt: Date.now() - 7200000, muted: true, roomNick: '', unread: 3 },
  { roomId: 'room-third3', invite: 'QC2.third', name: '群聊 thir', alias: '', addedAt: 3, lastAt: 1, lastCount: 0, lastCountAt: 0, muted: false, roomNick: '', unread: 0 }
];

ipcMain.handle('peer:command', (_e, a, q) => {
  calls.push({ a, q });
  if (a === 'status') {
    return {
      ok: true,
      status: {
        joined: state.joined, roomId: state.roomId, room: '群一', selfFp: SELF,
        ownerFp: SELF, peers: state.peers, unread: 0, roomPersist: false,
        chat: [
          { at: Date.now() - 60000, id: 'm1', fp: FRIEND, nick: '小满', text: '在吗', self: false },
          { at: Date.now() - 30000, id: 'm2', fp: FRIEND, nick: '小满', text: '[名片] 老K', self: false,
            card: { fp: 'H'.repeat(22), nick: '老K', bio: '天文摄影', tags: ['观星'], pub: '' } }
        ]
      }
    };
  }
  if (a === 'groups-list') return { ok: true, groups, active: state.roomId };
  if (a === 'createRoom') return {
    ok: true, roomId: 'room-new99',
    invite: 'QC2.' + 'K'.repeat(22) + '.' + 'S'.repeat(22) + '.' + 'F'.repeat(22)
  };
  if (a === 'joinRoom') return { ok: true, roomId: ROOM2 };
  if (a === 'friends-invite-group') return { ok: true };
  /* 撤回要真的从列表里消失，测试才验得到「已过期删不掉」这件事 */
  if (a === 'groups-invite-cancel') {
    const g = groups.find((x) => x.roomId === q.roomId);
    if (g) g.invited = (g.invited || []).filter((x) => x.fp !== q.fp);
    return { ok: true };
  }
  if (a === 'friends-group-invite-dismiss') return { ok: true };
  if (a === 'groups-touch') return { ok: true };
  if (a === 'groups-join') return { ok: true, roomId: q.roomId };
  if (a === 'groups-mute') return { ok: true, muted: q.on };
  if (a === 'groups-rename') return { ok: true, alias: q.alias };
  if (a === 'groups-nick') return { ok: true };
  if (a === 'groups-read') return { ok: true };
  if (a === 'chat-log-load') return { ok: true, msgs: [{ id: 'h1', nick: '小星', text: '上次聊到哪了', at: Date.now() - 60000 }], persist: true };
  if (a === 'chat-log-pref') return { ok: true, on: q.on === true, roomId: q.roomId };
  if (a === 'friends-status') {
    return {
      ok: true, requests: [], note: '', recos: [],
      groupInvites: [{ id: 'gi1', from: FRIEND, fromNick: '小满', name: '周末爬山', invite: 'QC2.' + 'K'.repeat(22) + '.' + 'S'.repeat(22) + '.' + 'F'.repeat(22), at: Date.now() }],
      friends: [
        { fp: FRIEND, nick: '小星', display: '小满', alias: '小满', state: 'accepted', online: true, bio: '跑完再写', tags: ['跑步', '代码'], av: { k: 'preset', i: 'cat', v: '' }, pinAt: 1, lastSeenAt: Date.now(), lastSeenText: '刚刚' },
        { fp: FRIEND2, nick: '阿岩', display: '阿岩', alias: '', state: 'accepted', online: false, bio: '', tags: [], av: null, pinAt: 0, lastSeenAt: Date.now() - 3600000, lastSeenText: '1 小时前' }
      ]
    };
  }
  if (a === 'dm-status') return { ok: true, unread: 0, byFp: {} };
  if (a === 'avatar-list') return { ok: true, list: [{ fp: SELF, v: 'abc12345' }] };
  if (a === 'avatar-get') return { ok: true, data: '' };
  if (a === 'avatar-self') return { ok: true, av: { k: 'preset', i: 'moon', v: '' }, data: '' };
  if (a === 'configFull') {
    return { ok: true, cfg: { peerNick: '阿寻', peerBio: '写代码，偶尔跑步', peerTags: '代码|跑步', peerNote: '去吃饭', peerLastRoom: 'QC2.main' } };
  }
  if (a === 'set') return { ok: true, cfg: {} };
  if (a === 'copyInvite') return { ok: true };
  if (a === 'leave') { state.joined = false; return { ok: true }; }
  return { ok: true };
});
ipcMain.handle('update:status', () => ({ ok: true, status: {} }));
ipcMain.handle('peer:chat-look-get', () => ({ ok: true, looks: { room: {}, friends: {} } }));
ipcMain.handle('peer:mail', () => ({ ok: true, state: 'off' }));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  let w;
  const errors = [];
  try {
    w = new BrowserWindow({
      width: 760, height: 820, show: false,
      webPreferences: { offscreen: true, preload: path.resolve(__dirname, '../preload.js') }
    });
    w.webContents.on('console-message', (_e, level, msg) => {
      const s = String(msg);
      if (s.includes('Electron Security Warning')) return;
      if (level >= 2) errors.push(s);
    });
    await w.loadFile(path.resolve(__dirname, '../renderer/peer-panel.html'));
    await wait(1500);
    const jsx = (c) => w.webContents.executeJavaScript(c);

    /* 1. 竖栏替换顶部页签 */
    assert.equal(await jsx(`!!document.querySelector('.tabs')`), false, '不应再有顶部页签');
    assert.equal(await jsx(`document.querySelectorAll('.rail button[data-tab]').length`), 5, '竖栏应有 5 个导航');

    /* 2. 群列表：三个群，当前群带 live，未读数只在非免打扰群显示数字 */
    assert.equal(await jsx(`document.querySelectorAll('#sideGroups [data-group]').length`), 4);
    assert.equal(await jsx(`document.querySelector('#sideGroups [data-group]').classList.contains('live')`), false);
    const lobbyText = await jsx(`document.querySelector('#sideGroups [data-group]').textContent`);
    assert.ok(lobbyText.includes('大厅'), '第一行应是大厅');
    assert.ok(lobbyText.includes('3/16 人'), '大厅要写清 当前/上限：' + lobbyText);
    assert.ok(lobbyText.includes('单击进入'), '没在大厅时要提示单击进入');
    assert.equal(await jsx(`document.querySelector('[data-group="${ROOM}"]').classList.contains('live')`), true);
    assert.equal(await jsx(`document.querySelector('[data-group="${ROOM2}"] .group-unread').classList.contains('muted')`), true);
    assert.ok((await jsx(`document.getElementById('chatName').textContent`)).includes('群一'));

    /* 3. 单击未加入的群：只浏览，不显示输入框和成员 */
    await jsx(`document.querySelector('[data-group="${ROOM2}"]').click()`);
    await wait(300);
    assert.equal(await jsx(`document.getElementById('browsePane').hidden`), false, '单击应进入浏览态');
    assert.equal(await jsx(`document.getElementById('composer').hidden`), true, '浏览态不能发言');
    assert.ok((await jsx(`document.getElementById('chatSub').textContent`)).includes('双击加入'));
    assert.ok((await jsx(`document.getElementById('browseLog').textContent`)).includes('上次聊到哪了'));

    /* 4. 双击同一个群：发出 groups-join */
    await jsx(`document.querySelector('[data-group="${ROOM2}"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
    await wait(300);
    assert.ok(calls.some((c) => c.a === 'groups-join' && c.q.roomId === ROOM2), '双击应加入群聊');

    /* 5. 点回已加入的群：回到正常聊天 */
    await jsx(`document.querySelector('[data-group="${ROOM}"]').click()`);
    await wait(250);
    assert.equal(await jsx(`document.getElementById('browsePane').hidden`), true);
    /* 浏览别的群时成员区被清空；切回来必须重建，不能被渲染缓存跳过 */
    assert.equal(await jsx(`document.querySelectorAll('#members [data-peer-fp]').length`), 1,
      '切回已加入的群，成员列表要恢复');

    /* 6. 聊天信息抽屉 */
    assert.equal(await jsx(`document.getElementById('groupCount').textContent`), '3',
      '群聊数量只算真实群，不含大厅');
    await jsx(`document.getElementById('chatMore').click()`);
    await wait(250);
    assert.equal(await jsx(`document.getElementById('groupInfo').hidden`), false);
    const info = await jsx(`document.getElementById('groupInfo').textContent`);
    for (const k of ['消息免打扰', '保存聊天记录', '我在本群的昵称', '群邀请码', '退出群聊']) {
      assert.ok(info.includes(k), '聊天信息应包含 ' + k);
    }
    assert.ok(info.includes('待加入'), '发过邀请的好友应显示「待加入」');
    assert.ok(info.includes('小满'), '待加入的应是那位好友');
    /* 离线成员也要在：名册里见过的人不能因为不在线就消失 */
    assert.ok(info.includes('离线'), '离线成员应标「离线」：' + info);
    assert.ok(info.includes('老K'), '离线成员应显示出来');
    assert.ok(info.includes('3 位成员'), '人数要算上离线成员：' + info);

    /* 6.1 「待加入」点一下就重发，右键撤回 —— 不再只能干等它过期 */
    await jsx(`document.querySelector('#groupInfo [data-pending-fp="${FRIEND}"]').click()`);
    await wait(420);
    assert.ok(calls.some((c) => c.a === 'friends-invite-group' && c.q.fp === FRIEND),
      '点「待加入」应重新发邀请');
    /* 6.2 ＋ 直接邀请好友，不再只给邀请码 */
    await jsx(`document.querySelector('#groupInfo [data-invite]').click()`);
    await wait(250);
    assert.equal(await jsx(`document.getElementById('inviteFriendsMask').hidden`), false,
      '＋ 应打开邀请好友选择器');
    assert.equal(await jsx(`document.getElementById('modal').hidden`), true, '不应再弹「复制邀请码」');
    assert.equal(await jsx(`document.querySelectorAll('#ifFriends input').length`), 2, '应列出可邀请的好友');
    /* 已经邀请过的不再禁用：勾上再发一次就是重发 */
    assert.equal(await jsx(`document.querySelector('#ifFriends input[data-if-fp="${FRIEND}"]').disabled`), false,
      '已邀请的人也要能重发');
    assert.ok((await jsx(`document.querySelector('#ifFriends [data-if-fp="${FRIEND}"]').closest('.ng-row').textContent`))
      .includes('重发'), '已邀请的行要提示可以重发');
    await jsx(`document.querySelector('#ifFriends input[data-if-fp="${FRIEND2}"]').click()`);
    await jsx(`document.getElementById('ifSend').click()`);
    await wait(400);
    assert.ok(calls.some((c) => c.a === 'friends-invite-group' && c.q.fp === FRIEND2),
      '应给勾选的好友发邀请');
    assert.ok(calls.some((c) => c.a === 'groups-invite-mark' && c.q.roomId === ROOM),
      '应记下「已邀请」');
    assert.equal(await jsx(`document.getElementById('inviteFriendsMask').hidden`), true);
    await jsx(`document.querySelector('#groupInfo [data-pending-fp="${FRIEND}"]')
      .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))`);
    await wait(200);
    assert.ok(await jsx(`!!document.querySelector('#msgMenu [data-act="invite-cancel"]')`),
      '右键「待加入」应弹出撤回菜单');
    await jsx(`document.querySelector('#msgMenu [data-act="invite-cancel"]').click()`);
    await wait(320);
    assert.ok(calls.some((c) => c.a === 'groups-invite-cancel' && c.q.fp === FRIEND),
      '菜单里点「撤回邀请」应真的撤回');
    await wait(300);
    assert.equal(await jsx(`!!document.querySelector('#groupInfo [data-pending-fp="${FRIEND}"]')`), false,
      '撤回后这一行要立刻从抽屉里消失，不能继续挂「已过期」');

    await jsx(`document.getElementById('giMute').click()`);
    await wait(250);
    assert.ok(calls.some((c) => c.a === 'groups-mute' && c.q.roomId === ROOM), '免打扰应可切换');
    /* 点完必须当场变，不能等退出重进 */
    assert.equal(await jsx(`document.getElementById('giMute').classList.contains('on')`), true,
      '开关要立刻变成开');
    await jsx(`document.getElementById('giPersist').click()`);
    await wait(250);
    assert.ok(calls.some((c) => c.a === 'chat-log-pref' && c.q.roomId === ROOM && c.q.on === true),
      '保存记录应可切换');
    assert.equal(await jsx(`document.getElementById('giPersist').classList.contains('on')`), true,
      '保存记录开关要立刻变成开');

    /* 7. 我的名片：相机角标 + 12 个预设 + 标签 */
    await jsx(`document.getElementById('giBack').click()`);
    await wait(250);
    await jsx(`document.getElementById('railMe').click()`);
    await wait(200);
    assert.ok((await jsx(`document.getElementById('cardPop').textContent`)).includes('我的名片'));
    assert.equal(await jsx(`document.querySelectorAll('#myPresets [data-preset]').length`), 12, '应有 12 个预设头像');
    assert.ok((await jsx(`document.querySelectorAll('#myTags .tag.on').length`)) >= 2, '我的标签应回填');

    /* 8. 成员头像 -> 资料卡；非好友有「＋」 */
    await jsx(`document.getElementById('cardMask').hidden = true`);
    assert.equal(await jsx(`!!document.querySelector('#members [data-add-friend]')`), true, '非好友成员应有加好友按钮');
    await jsx(`document.querySelector('#members [data-peer-fp="${PEER}"] .mava').click()`);
    await wait(200);
    const card = await jsx(`document.getElementById('cardPop').textContent`);
    assert.ok(card.includes('阿满'));
    assert.ok(card.includes('添加好友'));
    assert.ok(card.includes('还没加好友'));

    /* 9. 群邀请不再有「加入/忽略」卡片：收到就直接连 */
    await jsx(`document.getElementById('cardMask').hidden = true`);
    assert.equal(await jsx(`!!document.getElementById('groupInvites')`), false,
      '不应再有群邀请卡容器');
    assert.equal(await jsx(`!!document.querySelector('[data-ginv-join]')`), false);

    /* 10. 好友资料卡：备注/置顶/推荐/删除都在 */
    await jsx(`document.getElementById('cardMask').hidden = true`);
    await jsx(`document.querySelector('#sideFriends [data-dm-fp="${FRIEND}"]').click()`);
    await wait(250);
    assert.ok((await jsx(`document.getElementById('dmName').textContent`)).includes('小满'), '私聊标题应优先用备注');
    await jsx(`document.getElementById('dmAva').click()`);
    await wait(200);
    const fcard = await jsx(`document.getElementById('cardPop').textContent`);
    for (const k of ['备注', '置顶', '推荐', '删除', '发消息']) assert.ok(fcard.includes(k), '好友卡应有 ' + k);

    /* 11. 发起群聊：填名字 + 勾好友 + 发邀请 */
    await jsx(`document.getElementById('cardMask').hidden = true`);
    await jsx(`document.getElementById('btnNewGroup').click()`);
    await wait(250);
    assert.equal(await jsx(`document.getElementById('groupPickMask').hidden`), false,
      '＋ 应先问「新建还是加入」');
    await jsx(`document.getElementById('gpNew').click()`);
    await wait(250);
    assert.equal(await jsx(`document.getElementById('newGroupMask').hidden`), false, '选「发起群聊」应打开建群向导');
    assert.equal(await jsx(`document.querySelectorAll('#ngFriends .ng-row').length`), 2, '应列出好友');
    await jsx(`document.querySelector('#ngFriends input').click()`);
    await jsx(`document.getElementById('ngName').value = '周末爬山'`);
    await jsx(`document.getElementById('ngCreate').click()`);
    await wait(900);
    assert.ok(calls.some((c) => c.a === 'createRoom'), '应创建房间');
    assert.ok(calls.some((c) => c.a === 'groups-rename' && c.q.alias === '周末爬山'), '应写入群名');
    assert.ok(calls.some((c) => c.a === 'friends-invite-group' && c.q.fp === FRIEND2),
      '应给勾选的好友发邀请');
    assert.equal(await jsx(`document.getElementById('newGroupMask').hidden`), true);

    /* 11.5 名片：消息里画成卡片，点头像和点卡片都能开资料卡 */
    await wait(1200);
    assert.equal(await jsx(`document.querySelectorAll('#log .cardmsg').length`), 1,
      '名片消息应画成卡片');
    assert.ok((await jsx(`document.querySelector('#log .cardmsg').textContent`)).includes('老K'),
      '卡片上要有对方昵称');

    await jsx(`document.getElementById('cardMask').hidden = true`);
    await jsx(`document.querySelector('#log .cardmsg').click()`);
    await wait(300);
    assert.equal(await jsx(`document.getElementById('cardMask').hidden`), false,
      '点名片应打开资料卡');
    assert.ok((await jsx(`document.getElementById('cardPop').textContent`)).includes('好友分享的名片'),
      '陌生人名片要标「好友分享的名片」');

    await jsx(`document.getElementById('cardMask').hidden = true`);
    await jsx(`document.querySelector('#log .msg-ava[data-card-fp]').click()`);
    await wait(300);
    assert.equal(await jsx(`document.getElementById('cardMask').hidden`), false,
      '消息里的头像也应能点开资料卡');
    await jsx(`document.getElementById('cardMask').hidden = true`);

    /* 发名片：＋ → 个人名片 → 选好友 → 发出去 */
    await jsx(`document.getElementById('btnMore').click()`);
    await wait(180);
    await jsx(`document.querySelector('#morePop [data-more="card"]').click()`);
    await wait(300);
    assert.equal(await jsx(`document.getElementById('cardPickMask').hidden`), false,
      '名片按钮应打开好友选择器');
    await jsx(`document.querySelector('#cpFriends [data-cp-fp="${FRIEND}"]').click()`);
    await wait(500);
    assert.ok(calls.some((c) => c.a === 'say' && c.q.card && c.q.card.fp === FRIEND),
      '应发出一条带名片的消息');
    assert.equal(await jsx(`document.getElementById('cardPickMask').hidden`), true,
      '发完应关闭选择器');

    /* 12. 一个人也能发言：房间里没人不该把输入框锁死 */
    state.peers = [];
    await wait(1300);
    assert.equal(await jsx(`document.getElementById('text').disabled`), false, '没人时也要能输入');
    assert.equal(await jsx(`document.getElementById('btnSend').disabled`), false, '没人时也要能发送');
    assert.ok((await jsx(`document.getElementById('text').placeholder`)).includes('只有你'),
      '没人时给一句提示，而不是禁言');

    /* 13. ＋ 也能加入别人的群：不再只能从「还没进群」的引导页进 */
    await jsx(`document.getElementById('btnNewGroup').click()`);
    await wait(250);
    await jsx(`document.getElementById('gpJoin').click()`);
    await wait(220);
    assert.equal(await jsx(`document.getElementById('gpJoinBox').hidden`), false, '点加入应展开邀请码输入');
    await jsx(`document.getElementById('gpCode').value = 'QC2.' + 'K'.repeat(22) + '.' + 'S'.repeat(22) + '.' + 'F'.repeat(22)`);
    await jsx(`document.getElementById('gpGo').click()`);
    await wait(600);
    assert.ok(calls.some((c) => c.a === 'joinRoom' && String(c.q.invite).startsWith('QC2.')),
      '应走 joinRoom');
    assert.equal(await jsx(`document.getElementById('groupPickMask').hidden`), true, '加入成功后应关闭弹层');

    assert.deepEqual(errors, [], '面板不应有 console 错误');
    console.log('PASS groups UI: rail / group list / browse-join / info drawer / my card / profile card');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (w) w.destroy();
    app.exit(process.exitCode || 0);
  }
});
