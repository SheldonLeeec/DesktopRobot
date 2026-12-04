/* 面板信息架构 + 弹层位置验收
   ------------------------------------------------------------
   这一组盯的是「归纳」和「位置」两件事：
   1) 新功能不许再各占一块：标题栏只有 ⋯，自习/游戏收进「聊天信息 → 一起」，
      火花和亲密关系按「人」打开，不再有全局列表。
   2) 弹层以整个面板为坐标、水平垂直都居中，拉伸窗口后仍然居中。
   3) 状态没读到时不许冒充「你不在房间」；主进程是旧版本要直说。

   运行：electron tests/peer-dialog-center-ui.cjs
*/
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'peer-dialog-')));
app.commandLine.appendSwitch('disable-gpu');

const SELF = 'S'.repeat(22);
const PEER = 'P'.repeat(22);

let gameReply = null;
let studyReply = null;

function peers() {
  return [{ fp: PEER, nick: '阿满', state: 'present', note: '', act: '', actn: '', av: { k: 'preset', i: 'fox', v: '' } }];
}

function goodGame() {
  return {
    ok: true,
    view: { active: false, state: {}, players: [] },
    room: { joined: true, roomId: 'room-dlg', count: 1 },
    canInvite: true, invite: null, needsSnapshot: false, snapshot: null,
    strokes: [], strokeSeq: 0, snapVersion: 0
  };
}

function goodStudy() {
  return {
    ok: true,
    view: {
      active: false, sid: '', phase: 'idle', round: 0, rounds: 0, remainMs: 0, totalMs: 0,
      mode: { focus: 25, break: 5 }, members: [], hostFp: '', selfFp: SELF, isHost: false, joined: false
    },
    room: { joined: true, roomId: 'room-dlg', count: 1 },
    canStart: true, reason: ''
  };
}

ipcMain.handle('peer:command', (_e, a) => {
  if (a === 'status') {
    return {
      ok: true,
      status: {
        joined: true, roomId: 'room-dlg', room: '弹层测试群', selfFp: SELF,
        peers: peers(), chat: [], unread: 0, roomPersist: false
      }
    };
  }
  if (a === 'game-status') return gameReply || { ok: false, reason: 'init' };
  if (a === 'study-status') return studyReply || { ok: false, reason: 'init' };
  if (a === 'spark-status') {
    return {
      ok: true, today: '2026-11-14', remind: true, tasks: { daily: [], weekly: [] },
      pairs: [{ fp: PEER, nick: '阿满', display: '阿满', streak: 9, value: 320, level: 2, levelName: '小火', best: 12, cards: 1, confirmedDays: 9, calendar: [] }]
    };
  }
  if (a === 'spark-detail') return { ok: true, fp: PEER, calendar: [], confirmedDays: 9 };
  if (a === 'bond-status') return { ok: true, bonds: [], incoming: [], outgoing: [], limits: {} };
  if (a === 'friends-status') return { ok: true, friends: [{ fp: PEER, nick: '阿满', display: '阿满', state: 'accepted', online: true }] };
  if (a === 'groups-list') return { ok: true, groups: [{ roomId: 'room-dlg', invite: 'QC2.dlg', name: '弹层测试群', alias: '弹层测试群', lobby: false }], active: 'room-dlg' };
  if (a === 'chat-log-load') return { ok: true, msgs: [], persist: false };
  if (a === 'dm-status') return { ok: true, unread: 0, byFp: {} };
  if (a === 'avatar-list') return { ok: true, list: [] };
  if (a === 'avatar-self') return { ok: true, av: { k: 'preset', i: 'moon', v: '' }, data: '' };
  if (a === 'configFull') return { ok: true, cfg: { peerNick: '阿寻', peerLastRoom: 'QC2.dlg' } };
  return { ok: true };
});
ipcMain.handle('update:status', () => ({ ok: true, status: {} }));
ipcMain.handle('appearance:get', () => ({ ok: true, appearance: {} }));
ipcMain.handle('peer:chat-look-get', () => ({ ok: true, looks: { room: {}, friends: {} } }));
ipcMain.handle('peer:mail', () => ({ ok: true, state: 'off' }));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const HELPERS = `(() => {
  const rect = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
  window.__D = {
    r: (sel) => { const e = document.querySelector(sel); return e ? rect(e) : null; },
    vis(sel) {
      const e = document.querySelector(sel);
      if (!e) return false;
      const b = e.getBoundingClientRect();
      return b.width > 0 && b.height > 0 && getComputedStyle(e).display !== 'none';
    },
    txt: (sel) => { const e = document.querySelector(sel); return e ? (e.textContent || '') : ''; },
    parentIs: (sel, cls) => { const e = document.querySelector(sel); return !!(e && e.parentElement && e.parentElement.matches(cls)); },
    off(sel, maskSel) {
      const c = document.querySelector(sel), m = document.querySelector(maskSel);
      if (!c || !m) return null;
      const a = rect(c), b = rect(m);
      return { x: (a.l + a.r) / 2 - (b.l + b.r) / 2, y: (a.t + a.b) / 2 - (b.t + b.b) / 2,
        cw: a.w, ch: a.h, mw: b.w, mh: b.h };
    }
  };
  return true;
})()`;

app.whenReady().then(async () => {
  let w = null;
  try {
    w = new BrowserWindow({
      width: 760, height: 820, show: false,
      webPreferences: { offscreen: true, preload: path.resolve(__dirname, '../preload.js') }
    });
    await w.loadFile(path.resolve(__dirname, '../renderer/peer-panel.html'));
    await wait(1700);
    const js = (c) => w.webContents.executeJavaScript(c);
    const D = (expr) => js(`window.__D.${expr}`);
    await js(HELPERS);

    /* ---------- 1. 归纳：没有为每个新功能再加一块地 ---------- */
    assert.equal(await js(`document.getElementById('qsOpen') === null`), true, '不该有独立的自习按钮');
    assert.equal(await js(`document.getElementById('qgOpen') === null`), true, '不该有独立的游戏按钮');
    assert.equal(await js(`document.getElementById('qcStudyBar') === null`), true, '不该有自习活动条');
    assert.equal(await js(`document.getElementById('qgBar') === null`), true, '不该有游戏活动条');
    assert.equal(await js(`document.getElementById('sparkMini') === null`), true, '不该有全局火花入口');
    assert.equal(await js(`document.getElementById('bondMini') === null`), true, '不该有全局关系入口');
    assert.equal(await D('vis("#chatMore")'), true, '⋯ 要在');

    /* ---------- 2. ⋯ → 聊天信息 → 一起 ---------- */
    gameReply = goodGame();
    studyReply = goodStudy();
    await js(`document.getElementById('chatMore').click()`);
    await wait(500);
    assert.equal(await D('vis("#groupInfo")'), true, '⋯ 应打开聊天信息');
    const rows = await js(`[...document.querySelectorAll('#giPlay [data-gi]')].map((e) => e.dataset.gi + ':' + e.querySelector('.v').textContent)`);
    assert.equal(rows.length, 2, '「一起」下要正好两行：' + JSON.stringify(rows));
    assert.ok(rows[0].startsWith('study:'), '第一行是自习：' + rows[0]);
    assert.ok(rows[1].startsWith('game:'), '第二行是游戏：' + rows[1]);
    if (process.env.QC_DIALOG_SHOT) {
      /* 截图前先触发一次查询，让两行都显示正常态（离屏窗口的定时轮询会被跳过） */
      await js(`document.querySelector('#giPlay [data-gi="game"]').click()`);
      await wait(500);
      await js(`document.getElementById('qgClose').click()`);
      await wait(300);
      await js(`window.__qcStudy.open()`);
      await wait(400);
      await js(`document.getElementById('qsClose').click()`);
      await wait(300);
      fs.writeFileSync(path.resolve(__dirname, '../../docs/ia-drawer.png'), (await w.capturePage()).toPNG());
      console.log('wrote docs/ia-drawer.png');
    }

    /* ---------- 3. 自习：一行点开，表单全可改 ---------- */
    await js(`document.querySelector('#giPlay [data-gi="study"]').click()`);
    await wait(400);
    assert.equal(await D('vis("#qcStudySheet")'), true, '自习弹层要打开');
    const presets = await js(`[...document.querySelectorAll('#qcStudySheet [data-preset]')].map((b) => b.dataset.preset)`);
    assert.deepEqual(presets, ['15-5', '25-5', '45-10', '60-10'], '常用节奏要覆盖不同时长');
    const inputs = await js(`[...document.querySelectorAll('#qcStudySheet input')].map((e) => e.id)`);
    assert.deepEqual(inputs, ['qsFocus', 'qsBreak', 'qsRounds'], '三个数字都能手改：' + JSON.stringify(inputs));
    if (process.env.QC_DIALOG_SHOT) {
      fs.writeFileSync(path.resolve(__dirname, '../../docs/ia-study.png'), (await w.capturePage()).toPNG());
      console.log('wrote docs/ia-study.png');
    }

    /* ---------- 4. 游戏：一行点开桌面，读失败能重试 ---------- */
    await js(`document.getElementById('qsClose').click()`);
    await wait(200);
    gameReply = { ok: false, reason: 'status-fail' };
    await js(`document.querySelector('#giPlay [data-gi="game"]').click()`);
    /* 上一帧还是好的：给它 3 秒的新鲜期过完，再要求显示失败态 */
    await wait(3600);
    let lobby = await D('txt("#qgLobby")');
    assert.ok(lobby.indexOf('先进入一个房间') < 0, '读不到状态时不能冒充「你不在房间」：' + lobby);
    assert.ok(lobby.indexOf('重试') >= 0, '失败要能重试：' + lobby);
    gameReply = goodGame();
    await js(`document.querySelector('#qgLobby [data-qg="retry"]').click()`);
    await wait(800);
    assert.equal(await js(`document.querySelectorAll('#qgLobby [data-qg-game]').length`), 3, '重试成功后要出现三种游戏');

    /* ---------- 5. 居中：默认 / 拉宽 / 最小 / 拉高 ---------- */
    const sizes = [[760, 820], [1120, 620], [600, 480], [900, 1000]];
    for (const [W, H] of sizes) {
      w.setSize(W, H);
      await wait(420);
      const off = await D('off("#qgMask .qg-card", "#qgMask")');
      assert.ok(off, W + 'x' + H + ' 拿不到弹层几何');
      assert.ok(Math.abs(off.x) < 2, W + 'x' + H + ' 游戏卡片要水平居中：' + JSON.stringify(off));
      assert.ok(Math.abs(off.y) < 2, W + 'x' + H + ' 游戏卡片要垂直居中：' + JSON.stringify(off));
      assert.ok(off.ch <= off.mh + 1 && off.cw <= off.mw + 1, W + 'x' + H + ' 卡片不能溢出：' + JSON.stringify(off));
    }
    await js(`document.getElementById('qgClose').click()`);
    await wait(200);

    /* 弹层挂在整个面板上：切页签也不该被藏起来 */
    await js(`window.__qcStudy.open()`);
    await wait(400);
    assert.equal(await D('parentIs("#qcStudySheet", ".app")'), true, '弹层要挂在 .app 上');
    await js(`document.getElementById('tab-chat').hidden = true`);
    await wait(120);
    assert.equal(await D('vis("#qcStudySheet")'), true, '切页签后弹层仍要可见');
    await js(`document.getElementById('tab-chat').hidden = false`);
    for (const [W, H] of sizes) {
      w.setSize(W, H);
      await wait(380);
      const off = await D('off("#qcStudySheet .qs-card", "#qcStudySheet")');
      assert.ok(Math.abs(off.x) < 2 && Math.abs(off.y) < 2, W + 'x' + H + ' 自习卡片要居中：' + JSON.stringify(off));
    }
    await js(`document.getElementById('qsClose').click()`);
    await wait(200);

    /* ---------- 6. 火花 / 亲密关系：按人打开，没有全局列表 ---------- */
    assert.equal(await js(`document.getElementById('sparkList') === null`), true, '火花不再有全好友列表');
    assert.equal(await js(`document.getElementById('bondList') === null`), true, '关系不再有全关系列表');

    await js(`window.__qcSpark.open('${PEER}')`);
    await wait(600);
    assert.equal(await D('vis("#sparkMask")'), true, '火花弹层要打开');
    const spkTitle = await D('txt("#sparkTitle")');
    assert.ok(spkTitle.includes('阿满'), '标题要是「和阿满」：' + spkTitle);
    let off = await D('off("#sparkMask .spk-card", "#sparkMask")');
    assert.ok(off && Math.abs(off.x) < 2 && Math.abs(off.y) < 2, '火花卡片要居中：' + JSON.stringify(off));
    if (process.env.QC_DIALOG_SHOT) {
      fs.writeFileSync(path.resolve(__dirname, '../../docs/ia-spark.png'), (await w.capturePage()).toPNG());
      console.log('wrote docs/ia-spark.png');
    }
    await js(`document.getElementById('sparkClose').click()`);
    await wait(200);

    await js(`window.__qcBond.open('${PEER}')`);
    await wait(600);
    assert.equal(await D('vis("#bondMask")'), true, '关系弹层要打开');
    const bndTitle = await D('txt("#bondTitle")');
    assert.ok(bndTitle.includes('阿满'), '关系标题要是这个人：' + bndTitle);
    assert.ok((await D('txt("#bondBody")')).includes('和 阿满 绑定'), '没关系的人打开就是绑定表单');
    off = await D('off("#bondMask .bnd-card", "#bondMask")');
    assert.ok(off && Math.abs(off.x) < 2 && Math.abs(off.y) < 2, '关系卡片要居中：' + JSON.stringify(off));
    if (process.env.QC_DIALOG_SHOT) {
      const img = await w.webContents.capturePage();
      fs.writeFileSync(path.resolve(__dirname, '../../docs/ia-bond.png'), img.toPNG());
      console.log('wrote docs/ia-bond.png');
    }
    await js(`document.getElementById('bondClose').click()`);
    await wait(200);

    /* ---------- 7. 主进程是旧版本：抽屉里要直说 ---------- */
    gameReply = { ok: false, reason: 'unknown' };
    studyReply = { ok: false, reason: 'unknown' };
    /* 上一帧成功的状态有 5 秒新鲜期：等它过期，再手动触发一次查询
       （离屏窗口里定时轮询会被 document.hidden 跳过） */
    await wait(5200);
    await js(`window.__qcStudy.open()`);
    await wait(700);
    await js(`document.getElementById('qsClose').click()`);
    await wait(200);
    await js(`document.getElementById('chatMore').click()`);
    await wait(700);
    const staleRows = await js(`[...document.querySelectorAll('#giPlay [data-gi]')].map((e) => e.querySelector('.v').textContent)`);
    assert.ok(staleRows.some((t) => t.includes('旧版本')), '抽屉里要直说桌宠是旧版本：' + JSON.stringify(staleRows));

    console.log('PASS dialog center: consolidate / study form / game retry / center@4sizes / per-friend spark+bond / stale main');
    w.destroy();
    app.exit(0);
  } catch (e) {
    console.error(e && e.stack || e);
    try { w && w.destroy(); } catch (err) {}
    app.exit(1);
  }
});
