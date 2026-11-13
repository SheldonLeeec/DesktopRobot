/* 联机自习室面板验收：
   - 房间里有人时出现「一起专注」入口
   - 发起弹层有 25/5、50/10、轮数、自动开始
   - 发起后状态条变成倒计时，详情里有成员和发起人操作
   - 非发起人看到「加入」，点它会发 study-join
   运行：node_modules/.bin/electron tests/peer-study-ui.cjs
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
      canStart: !active,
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
    await wait(1500);
    const js = (c) => w.webContents.executeJavaScript(c);

    /* 1. 没有会话但房间有人：出现轻量入口 */
    assert.equal(await js(`document.getElementById('qcStudyBar') === null`), false, '状态条要挂到聊天页');
    assert.equal(await js(`document.getElementById('qcStudyBar').hidden`), false, '房间里有人时应出现入口');
    assert.ok((await js(`document.getElementById('qcStudyBar').textContent`)).includes('一起专注'));

    /* 2. 打开发起面板 */
    await js(`document.querySelector('#qcStudyBar [data-qs="start"]').click()`);
    await wait(150);
    assert.equal(await js(`document.getElementById('qcStudySheet').hidden`), false, '发起面板要打开');
    assert.ok(await js(`!!document.querySelector('#qcStudySheet [data-mode="25-5"]')`), '要有 25/5');
    assert.ok(await js(`!!document.querySelector('#qcStudySheet [data-mode="50-10"]')`), '要有 50/10');
    assert.ok(await js(`!!document.querySelector('#qcStudySheet [data-mode="custom"]')`), '要有自定义');
    assert.equal(await js(`document.getElementById('qsRounds').value`), '4', '默认四轮');

    /* 2b. 自定义模式：能填 5–120 / 1–30 */
    await js(`document.querySelector('#qcStudySheet [data-mode="custom"]').click()`);
    await wait(100);
    assert.equal(await js(`document.getElementById('qsFocus').value`), '25');
    await js(`document.getElementById('qsFocus').value='30'`);
    await js(`document.getElementById('qsBreak').value='8'`);
    await js(`document.querySelector('#qcStudySheet [data-mode="50-10"]').click()`);
    await wait(100);

    /* 2c. 正在输入时轮询不能把数字冲掉 */
    await js(`document.querySelector('#qcStudySheet [data-mode="custom"]').click()`);
    await wait(120);
    await js(`(() => {
      const el = document.getElementById('qsFocus');
      el.focus(); el.value = '30';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await wait(1500);
    assert.equal(await js(`document.getElementById('qsFocus').value`), '30', '轮询重画不能冲掉正在输入的数字');
    assert.equal(await js(`document.activeElement.id`), 'qsFocus', '重画不能把焦点弄丢');
    await js(`document.getElementById('qsFocus').blur()`);
    await wait(1200);
    assert.equal(await js(`document.getElementById('qsFocus').value`), '30', '失焦后也要保留刚输入的值');

    /* 3. 切到 50/10 再发起：参数要带对 */
    await js(`document.querySelector('#qcStudySheet [data-mode="50-10"]').click()`);
    await wait(100);
    await js(`document.getElementById('qsRounds').value='2'`);
    await js(`document.getElementById('qsStart').click()`);
    await wait(400);
    const made = calls.filter((c) => c.a === 'study-create').pop();
    assert.ok(made, '应调用 study-create');
    assert.deepEqual(made.q.mode, [50, 10], '模式要跟着选择走');
    assert.equal(made.q.rounds, 2, '轮数要跟着输入走');
    assert.equal(made.q.autoAdvance, true, '自动开始下一轮默认开');
    assert.equal(await js(`document.getElementById('qcStudySheet').hidden`), true, '发起后收起面板');

    /* 4. 状态条变成倒计时 + 详情 */
    await wait(1200);
    const barText = await js(`document.getElementById('qcStudyBar').textContent`);
    assert.ok(barText.includes('专注中'), '状态条要显示阶段，实际：' + barText);
    assert.ok(barText.includes('18:00'), '状态条要显示倒计时，实际：' + barText);
    await js(`document.querySelector('#qcStudyBar [data-qs="details"]').click()`);
    await wait(150);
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

    /* 6. 非发起人视角：会话正在进行、自己还没加入 */
    active = true;
    isHost = false;
    joined = false;
    await wait(1300);
    assert.ok((await js(`document.getElementById('qcStudyBar').textContent`)).includes('加入'), '未加入时状态条给「加入」');
    await js(`document.querySelector('#qcStudyBar [data-qs="join"]').click()`);
    await wait(400);
    assert.ok(calls.some((c) => c.a === 'study-join'), '点加入要发 study-join');

    console.log('PASS study UI: entry / start form / custom / countdown / participation / join');
    w.destroy();
    app.exit(0);
  } catch (e) {
    console.error(e && e.stack || e);
    if (w) w.destroy();
    app.exit(1);
  }
});
