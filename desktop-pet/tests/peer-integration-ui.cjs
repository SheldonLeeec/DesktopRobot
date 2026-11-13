/* ============================================================
 * 真服务 + 真面板 集成验收
 * ------------------------------------------------------------
 * 和 peer-*-ui.cjs 的区别：那些用手写 mock，能测布局但测不出
 * 「服务层字段改名了、渲染层还在读旧名字」。
 * 这里把真实的 StudyService / GameService / SparkService /
 * BondService 接到 peer:command 上，面板拿到的就是生产形状。
 *
 * 跑法：electron tests/peer-integration-ui.cjs
 * ============================================================ */
'use strict';
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');

const { StudyService } = require('../peer-study');
const { GameService } = require('../peer-game');
const { SparkService } = require('../peer-spark');
const { BondService } = require('../peer-bond');
const BC = require('../bond-calc');
const SC = require('../spark-calc');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'peer-int-'));
app.setPath('userData', DIR);
app.commandLine.appendSwitch('disable-gpu');

const A = 'A'.repeat(22);
const B = 'B'.repeat(22);
const T0 = Date.now();
const DAY = 86400000;

const SAFE = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from('enc:' + s),
  decryptString: (b) => b.toString().slice(4)
};

const room = { joined: true, roomId: 'room-int', peers: [{ fp: B, nick: '阿满' }] };
const friends = [{ fp: B, nick: '阿满', display: '阿满', state: 'accepted', online: true }];
const friendsApi = { status: () => ({ friends }), send: () => true };

/* ---------------- 真服务 ---------------- */

const study = new StudyService({
  clock: () => T0,
  getSelf: () => ({ fp: A, nick: '小星' }),
  getRoom: () => room,
  send: () => true,
  onRound: () => {},
  log: () => {}
});
study.dispose();
assert.equal(study.create({ mode: [25, 5], rounds: 2 }).ok, true);
assert.equal(study.onRemote({ s: 'join', sid: study.session.sid, nick: '阿满' }, B).ok, true);

const game = new GameService({
  clock: () => T0,
  getSelf: () => ({ fp: A, nick: '小星' }),
  getRoom: () => room,
  send: () => true,
  sendDraw: () => true,
  onEnd: () => {},
  log: () => {}
});
game.dispose();
assert.equal(game.inviteGame('draw').ok, true);
const gid = game.invite.gid;
assert.equal(game.onRemote({ s: 'accept', gid: gid }, B).ok, true);
assert.equal(game.input('draw-pick', { index: 0 }).ok, true);
const realWord = game.game && game.game.word;
assert.ok(realWord, 'host 应已选到词');

const spark = new SparkService({
  file: path.join(DIR, 'sparks.json'),
  ledgerFile: path.join(DIR, 'ledger.json'),
  safe: SAFE,
  identity: { fp: A },
  getFriends: () => friendsApi,
  getConfig: () => ({}),
  clock: () => T0,
  notify: () => {},
  log: () => {}
});
if (spark.timer) clearInterval(spark.timer);
spark.timer = null;
const today = SC.todayUTC(T0);
spark.record({ kind: 'msg', peerFp: B, sourceId: 'dm:int-1', at: T0 });
spark.onMessage(B, { type: 'spark-day', data: { day: today } });

const wantDays = BC.daysSince(T0 - 128 * DAY, T0);
const bond = new BondService({
  file: path.join(DIR, 'bonds.json'),
  safe: SAFE,
  identity: { fp: A },
  getFriends: () => friendsApi,
  getConfig: () => ({}),
  saveConfig: () => {},
  clock: () => T0,
  notify: () => {},
  getWear: () => ({ outfit: 'sweater', hat: 'none' }),
  log: () => {}
});
if (bond.timer) clearInterval(bond.timer);
bond.timer = null;
bond.bonds.push(BC.normalizeBond({
  bondId: 'a'.repeat(32), peerFp: B, type: 'cp', state: 'active',
  since: T0 - 128 * DAY, createdAt: T0 - 128 * DAY, activeAt: T0 - 128 * DAY,
  generation: 1, digest: 'b'.repeat(32), nickname: '满满', anniversary: '11-14',
  intimacy: 860, incoming: false, shareWear: false
}));

const calls = [];
ipcMain.handle('peer:command', (_e, a, q) => {
  calls.push(a);
  if (a === 'status') {
    return {
      ok: true,
      status: {
        joined: true, roomId: room.roomId, room: '集成测试群', selfFp: A,
        peers: room.peers, chat: [
          { id: 'm-int-1', fp: B, nick: '阿满', text: '来自真实状态的聊天', at: T0 - 1000 }
        ],
        unread: 0, roomPersist: false
      }
    };
  }
  if (a === 'study-status') return study.status();
  if (a === 'game-status') return game.status(q && q.after);
  if (a === 'spark-status') return spark.status();
  if (a === 'spark-detail') return spark.detail((q && q.fp) || B);
  if (a === 'bond-status') return bond.status();
  if (a === 'bond-detail') return bond.detail((q && q.bondId) || 'a'.repeat(32));
  if (a === 'friends-status') return { ok: true, requests: [], note: '', recos: [], groupInvites: [], friends };
  if (a === 'groups-list') return { ok: true, groups: [{ roomId: room.roomId, invite: 'QC2.int', name: '集成测试群', alias: '集成测试群', lobby: false }], active: room.roomId };
  if (a === 'chat-log-load') return { ok: true, msgs: [], persist: false };
  if (a === 'dm-status') return { ok: true, unread: 0, byFp: {} };
  if (a === 'avatar-list') return { ok: true, list: [] };
  if (a === 'avatar-self') return { ok: true, av: { k: 'preset', i: 'moon', v: '' }, data: '' };
  if (a === 'configFull') return { ok: true, cfg: { peerNick: '我自己', peerLastRoom: 'QC2.int' } };
  return { ok: true };
});
ipcMain.handle('update:status', () => ({ ok: true, status: {} }));
ipcMain.handle('appearance:get', () => ({ ok: true, appearance: {} }));
ipcMain.handle('peer:chat-look-get', () => ({ ok: true, looks: { room: {}, friends: {} } }));
ipcMain.handle('peer:mail', () => ({ ok: true, state: 'off' }));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  let w = null;
  const errors = [];
  try {
    w = new BrowserWindow({
      width: 900, height: 760, show: false,
      webPreferences: {
        preload: path.resolve(__dirname, '../preload.js'),
        offscreen: true,
        contextIsolation: true,
        nodeIntegration: false
      }
    });
    w.webContents.on('console-message', (e) => {
      /* Electron 新版把参数收进事件对象；兼容两种签名。 */
      const level = e && e.level != null ? e.level : arguments[1];
      const message = e && e.message != null ? e.message : arguments[2];
      if (Number(level) >= 3) errors.push(String(message));
    });
    await w.loadFile(path.resolve(__dirname, '../renderer/peer-panel.html'));
    await wait(1400);
    const js = (code) => w.webContents.executeJavaScript(code);

    /* 1. 自习：真实 view 的成员、轮次、剩余时间 */
    assert.equal(await js(`document.getElementById('qcStudyBar').hidden`), false, '自习条应出现');
    const studyText = await js(`document.getElementById('qcStudyBar').textContent`);
    assert.ok(studyText.includes('专注中') && studyText.includes('第 1/2 轮'), '自习条应显示真实阶段与轮次：' + studyText);
    await js(`document.querySelector('#qcStudyBar [data-qs="details"]').click()`);
    await wait(500);
    const qs = await js(`document.getElementById('qsBody').textContent`);
    assert.ok(qs.includes('阿满'), '详情应列出真实成员：' + qs.slice(0, 120));
    assert.ok(qs.includes('第 1/2 轮'), '详情应显示真实轮次：' + qs.slice(0, 120));
    assert.ok(qs.includes('25:00'), '倒计时应来自真实 remainMs：' + qs.slice(0, 160));
    await js(`document.getElementById('qsClose').click()`);

    /* 2. 画猜：真实 private.word 与 stage */
    assert.equal(await js(`document.getElementById('qgBar').hidden`), false, '游戏条应出现');
    await js(`document.querySelector('#qgBar [data-qg="open"]').click()`);
    await wait(900);
    assert.equal(await js(`document.getElementById('qgStage').hidden`), false, '舞台应打开');
    const wordText = await js(`document.getElementById('qgWord').textContent`);
    assert.ok(wordText.includes(realWord), '画者应看到真实词：' + wordText + ' / ' + realWord);
    const scores = await js(`document.querySelectorAll('#qgDrawScores .qg-score').length`);
    assert.equal(scores, 2, '真实会话有 2 位玩家');
    await js(`document.getElementById('qgStageClose').click()`);

    /* 3. 火花：真实 dayCount / 已确认天数 */
    await js(`document.getElementById('sparkMini').click()`);
    await wait(700);
    assert.equal(await js(`document.getElementById('sparkMask').hidden`), false, '火花弹层应打开');
    const spk = await js(`document.getElementById('sparkList').textContent`);
    assert.ok(spk.includes('阿满'), '火花列表应有真实好友：' + spk.slice(0, 120));
    assert.ok(/Lv\d/.test(spk), '应显示真实等级：' + spk.slice(0, 120));
    await js(`document.querySelector('#sparkList .spk-row').click()`);
    await wait(500);
    const spkDetail = await js(`document.getElementById('sparkDetail').textContent`);
    assert.ok(spkDetail.includes('已确认 1 天'), '已确认天数应来自真实账本：' + spkDetail.slice(0, 160));
    await js(`document.getElementById('sparkClose').click()`);

    /* 4. 关系：真实 days / 称呼 */
    await js(`document.getElementById('bondMini').click()`);
    await wait(800);
    assert.equal(await js(`document.getElementById('bondMask').hidden`), false, '关系弹层应打开');
    const bnd = await js(`document.getElementById('bondBody').textContent`);
    assert.ok(bnd.includes('在一起 ' + wantDays + ' 天'), '天数应来自真实 since（' + wantDays + '）：' + bnd.slice(0, 160));
    assert.ok(bnd.includes('满满'), '称呼应来自真实记录：' + bnd.slice(0, 160));
    await js(`document.getElementById('bondClose').click()`);

    /* 5. 四条状态都被面板真实轮询过 */
    for (const a of ['study-status', 'game-status', 'spark-status', 'bond-status']) {
      assert.ok(calls.indexOf(a) >= 0, '面板没有轮询 ' + a);
    }

    /* 6. 渲染层不应该有未捕获异常 */
    const fatal = errors.filter((x) => /Uncaught|TypeError|ReferenceError/.test(x));
    assert.deepEqual(fatal, [], '渲染层异常：' + JSON.stringify(fatal));

    console.log('PASS integration UI: real study / draw / spark / bond');
    w.destroy();
    study.dispose();
    game.dispose();
    if (spark.dispose) spark.dispose();
    bond.dispose();
    app.exit(0);
  } catch (e) {
    console.error(e && e.stack || e);
    try { w && w.destroy(); } catch (err) {}
    app.exit(1);
  }
});
