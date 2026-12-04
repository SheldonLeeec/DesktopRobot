/* 一起自习 · 面板验收（入口收进「⋯ → 一起」之后）
   ------------------------------------------------------------
   - 标题栏不再有独立的 📚 按钮、也没有整条状态条
   - 入口在「⋯（聊天信息）→ 一起自习」，一行状态
   - 发起表单全可改：4 个常用节奏 + 专注/休息/轮数三个输入
   - 发起后标题栏出现一颗带倒计时的药丸，点开才是详情
   - 非发起人看到「加入这轮」
   运行：electron tests/peer-study-ui.cjs
*/
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'peer-study-ui-')));

const SELF = 'S'.repeat(22);
const PEER = 'P'.repeat(22);
const ROOM = 'room-study01';
const calls = [];
let active = false;
let isHost = true;
let joined = true;

function idleView() {
  return {
    active: false, sid: '', hostFp: '', selfFp: SELF, isHost: false, joined: false,
    phase: 'idle', round: 0, rounds: 0, remainMs: 0, totalMs: 0,
    mode: { focus: 25, break: 5 }, members: [], autoAdvance: true,
    hostOnline: true, done: false
  };
}

function liveView() {
  return {
    active: true, sid: 'sid-study-1', hostFp: isHost ? SELF : PEER, selfFp: SELF,
    isHost: isHost, joined: joined, phase: 'focus', round: 1, rounds: 4,
    remainMs: 18 * 60 * 1000, totalMs: 25 * 60 * 1000,
    mode: { focus: 25, break: 5 },
    members: [
      { fp: isHost ? SELF : PEER, nick: isHost ? '阿寻' : '阿满', self: isHost, host: true, roundsDone: 0, activeMs: 12 * 60000, online: true, valid: false },
      { fp: isHost ? PEER : SELF, nick: isHost ? '阿满' : '阿寻', self: !isHost, host: false, roundsDone: 0, activeMs: 12 * 60000, online: true, valid: false }
    ],
    autoAdvance: true, hostOnline: true, done: false,
    myActiveMs: 12 * 60000, focusNeedMs: 20 * 60000, lastValidCount: 0
  };
}

ipcMain.handle('peer:command', (_e, a, q) => {
  calls.push({ a, q });
  if (a === 'status') {
    return {
      ok: true,
      status: {
        joined: true, roomId: ROOM, room: '自习测试群', selfFp: SELF,
        peers: [{ fp: PEER, nick: '阿满', state: 'present', note: '', act: '', actn: '', av: { k: 'preset', i: 'fox', v: '' } }],
        chat: [], unread: 0, roomPersist: false
      }
    };
  }
  if (a === 'study-status') {
    return {
      ok: true,
      view: active ? liveView() : idleView(),
      room: { joined: true, roomId: ROOM, count: 1 },
      canStart: !active && joined,
      reason: active ? 'busy' : ''
    };
  }
  if (a === 'study-create') {
    active = true;
    isHost = true;
    joined = true;
    return { ok: true, view: liveView() };
  }
  if (a === 'study-join') {
    active = true;
    isHost = false;
    joined = true;
    return { ok: true, view: liveView() };
  }
  if (a === 'study-leave') {
    active = false;
    isHost = true;
    joined = false;
    return { ok: true };
  }
  if (a === 'groups-list') return { ok: true, groups: [{ roomId: ROOM, invite: 'QC2.main', name: '自习测试群', alias: '自习测试群', lobby: false }], active: ROOM };
  if (a === 'chat-log-load') return { ok: true, msgs: [], persist: false };
  if (a === 'friends-status') return { ok: true, requests: [], note: '', recos: [], groupInvites: [], friends: [] };
  if (a === 'dm-status') return { ok: true, unread: 0, byFp: {} };
  if (a === 'avatar-list') return { ok: true, list: [] };
  if (a === 'avatar-self') return { ok: true, av: { k: 'preset', i: 'moon', v: '' }, data: '' };
  if (a === 'configFull') return { ok: true, cfg: { peerNick: '阿寻', peerLastRoom: 'QC2.main' } };
  return { ok: true };
});
ipcMain.handle('update:status', () => ({ ok: true, status: {} }));
ipcMain.handle('appearance:get', () => ({ ok: true, appearance: {} }));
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

    /* 1. 归纳：标题栏只有 ⋯，没有多出来的按钮 / 状态条 */
    assert.equal(await js(`document.getElementById('qsOpen') === null`), true, '不该再有独立的 📚 按钮');
    assert.equal(await js(`document.getElementById('qcStudyBar') === null`), true, '不该再有整条状态条');
    assert.equal(await js(`document.getElementById('qcStudyChip').hidden`), true, '没会话时药丸要藏着');
    assert.equal(await js(`document.getElementById('chatMore').hidden`), false, '⋯ 要在');

    /* 2. ⋯ → 一起自习 */
    await js(`document.getElementById('chatMore').click()`);
    await wait(400);
    assert.equal(await js(`document.getElementById('groupInfo').hidden`), false, '⋯ 应打开聊天信息');
    const row = await js(`document.querySelector('#giPlay [data-gi="study"]').textContent`);
    assert.ok(row.includes('一起自习'), '抽屉里要有「一起自习」这一行：' + row);
    assert.ok(row.includes('发起一轮'), '房间里有人时应提示可以发起：' + row);
    await js(`document.querySelector('#giPlay [data-gi="study"]').click()`);
    await wait(300);
    assert.equal(await js(`document.getElementById('qcStudySheet').hidden`), false, '发起面板要打开');

    /* 3. 表单全可改：4 个常用节奏 + 三个输入 */
    const presets = await js(`[...document.querySelectorAll('#qcStudySheet [data-preset]')].map((b) => b.dataset.preset)`);
    assert.deepEqual(presets, ['15-5', '25-5', '45-10', '60-10'], '常用节奏要能覆盖不同时长：' + presets);
    for (const id of ['qsFocus', 'qsBreak', 'qsRounds']) {
      assert.ok(await js(`!!document.getElementById('${id}')`), '缺少输入框 ' + id);
    }
    assert.equal(await js(`document.getElementById('qsFocus').value`), '25', '默认专注 25 分钟');
    assert.equal(await js(`document.getElementById('qsRounds').value`), '4', '默认四轮');

    /* 3b. 点预设只改数字，不锁死模式 */
    await js(`document.querySelector('#qcStudySheet [data-preset="45-10"]').click()`);
    await wait(150);
    assert.equal(await js(`document.getElementById('qsFocus').value`), '45');
    assert.equal(await js(`document.getElementById('qsBreak').value`), '10');

    /* 3c. 直接手改：37 / 8 / 3 都要能发出去 */
    await js(`(() => {
      const set = (id, v) => { const el = document.getElementById(id); el.focus(); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
      set('qsFocus', '37'); set('qsBreak', '8'); set('qsRounds', '3');
      return true;
    })()`);
    await wait(300);
    assert.equal(await js(`document.getElementById('qsFocus').value`), '37', '输入的数字不能被轮询冲掉');
    assert.equal(await js(`document.activeElement.id`), 'qsRounds', '焦点不应该被重画弄丢');

    await js(`document.getElementById('qsStart').click()`);
    await wait(500);
    const made = calls.filter((c) => c.a === 'study-create').pop();
    assert.ok(made, '应调用 study-create');
    assert.deepEqual(made.q.mode, [37, 8], '自己填的时长要原样带过去：' + JSON.stringify(made.q));
    assert.equal(made.q.rounds, 3, '轮数要跟着输入走');
    assert.equal(made.q.autoAdvance, true, '自动开始下一轮默认开');
    assert.equal(await js(`document.getElementById('qcStudySheet').hidden`), true, '发起后收起面板');

    /* 4. 标题栏药丸：倒计时 + 点开是详情 */
    await wait(1300);
    assert.equal(await js(`document.getElementById('qcStudyChip').hidden`), false, '有会话时药丸要出现');
    const chip = await js(`document.getElementById('qcStudyChip').textContent`);
    assert.ok(chip.includes('18:00'), '药丸要显示倒计时：' + chip);
    assert.ok(await js(`document.getElementById('qcStudyChip').title.includes('专注中')`), '悬停要说清阶段');
    await js(`document.getElementById('qcStudyChip').click()`);
    await wait(300);
    const sheetText = await js(`document.getElementById('qsBody').textContent`);
    assert.ok(sheetText.includes('阿满'), '详情里要列出成员');
    assert.ok(sheetText.includes('发起人'), '详情里要标出发起人');
    assert.ok(sheetText.includes('12 分'), '详情里要显示有效专注分钟');
    assert.ok(sheetText.includes('需要 20 分钟'), '25 分钟轮的达标线是 80%');
    assert.ok(await js(`!!document.getElementById('qsPause')`), '发起人要有暂停');
    assert.ok(await js(`!!document.getElementById('qsSkip')`), '发起人要有跳过');
    assert.ok(await js(`!!document.getElementById('qsEnd')`), '发起人要有结束');

    /* 5. 暂停按钮发 study-pause */
    await js(`document.getElementById('qsPause').click()`);
    await wait(300);
    assert.ok(calls.some((c) => c.a === 'study-pause'), '点暂停要发 study-pause');
    await js(`document.getElementById('qsClose').click()`);
    await wait(150);

    /* 6. 非发起人视角：会话在进行、自己还没加入 */
    active = true;
    isHost = false;
    joined = false;
    await wait(1400);
    assert.equal(await js(`document.getElementById('qcStudyChip').hidden`), false, '未加入也能看到正在进行的这轮');
    await js(`document.getElementById('qcStudyChip').click()`);
    await wait(300);
    assert.ok(await js(`!!document.getElementById('qsJoin')`), '未加入时要给「加入这轮」');
    await js(`document.getElementById('qsJoin').click()`);
    await wait(400);
    assert.ok(calls.some((c) => c.a === 'study-join'), '点加入要发 study-join');

    console.log('PASS study UI: menu entry / custom form / chip / details / join');
    w.destroy();
    app.exit(0);
  } catch (e) {
    console.error(e && e.stack || e);
    if (w) w.destroy();
    app.exit(1);
  }
});
