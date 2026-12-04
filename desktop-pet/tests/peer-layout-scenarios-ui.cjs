/* 联机面板 · 多场景布局验收
   ------------------------------------------------------------
   不是功能测试，是「显示会不会坏」：
   - 窄窗口 / 矮窗口
   - 24 字昵称、8 人成员表、8 人画猜、12 位好友
   - 自习条和游戏条同时出现
   - 弹层叠加时的层级
   - 文字溢出、横向滚动、控件互相压住
   运行：electron tests/peer-layout-scenarios-ui.cjs
*/
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'peer-layout-')));
app.commandLine.appendSwitch('disable-gpu');

const SELF = 'S'.repeat(22);
const PEERS = Array.from({ length: 7 }, (_, i) => 'P' + i + 'x'.repeat(20));
/* 火花要 12 位不同好友，避免 Map 按指纹去重后只剩 7 个 */
const SPARK_FPS = Array.from({ length: 12 }, (_, i) => 'K' + i + 'x'.repeat(20));
const LONG = '很长的昵称一二三四五六七八九十甲乙丙丁';
/* 昵称和消息都塞一段会执行的 HTML：任何一处忘了转义，__xss 就会被置 1。 */
const XSS = '<img src=x onerror="window.__xss=1">';
const ROOM = 'room-layout';
/* 接近协议上限的一条消息：换行、emoji 组合、RTL 覆盖字符都在里面。 */
const LONG_MSG = ('这是一条很长的消息，用来检查换行和滚动，不应该把聊天区撑宽。').repeat(30) +
  ' 👨‍👩‍👧‍👦 🇨🇳 \u202eRTL\u202c ' + 'x'.repeat(120);

const calls = [];
let emptyRoom = false;

function peerList() {
  return PEERS.map((fp, i) => ({
    fp, nick: i === 6 ? XSS : (LONG.slice(0, 20) + i).slice(0, 24),
    display: i === 6 ? XSS : (LONG.slice(0, 20) + i).slice(0, 24),
    state: 'present', note: '', act: '', actn: '', av: { k: 'preset', i: 'fox', v: '' },
    online: i < 6,
    av: i === 6 ? { k: 'preset', i: '__proto__' } : { k: 'preset', i: 'fox', v: '' }
  }));
}

function studyView() {
  const members = [{ fp: SELF, nick: '我自己', self: true, host: true, roundsDone: 3, activeMs: 21 * 60000, online: true, valid: true }]
    .concat(PEERS.map((fp, i) => ({
      fp, nick: i === 6 ? XSS : (LONG.slice(0, 20) + i).slice(0, 24), self: false, host: false,
      roundsDone: 2, activeMs: (18 + i) * 60000, online: i < 5, valid: i < 4
    })));
  return {
    active: true, sid: 'sid-layout-1', hostFp: SELF, selfFp: SELF, isHost: true, joined: true,
    phase: 'focus', round: 3, rounds: 8, remainMs: 18 * 60 * 1000 + 34000, totalMs: 25 * 60000,
    mode: { focus: 25, break: 5 }, members, autoAdvance: true, hostOnline: true,
    done: false, doneRound: 2, lastValidCount: 6, focusNeedMs: 20 * 60000,
    myActiveMs: 21 * 60000, myValid: true, rev: 12
  };
}

let drawer = SELF;
function gameView() {
  const players = [{ fp: SELF, nick: '我自己' }].concat(PEERS.map((fp, i) => ({ fp, nick: i === 6 ? XSS : (LONG.slice(0, 20) + i).slice(0, 24) })));
  const scores = {};
  players.forEach((p, i) => { scores[p.fp] = i * 40; });
  return {
    active: true, gid: 'g-layout-1', kind: 'draw', hostFp: SELF, selfFp: SELF,
    isHost: true, isPlayer: true, phase: 'playing', round: 3, rounds: 8,
    players, private: drawer === SELF ? { word: '小猫' } : null,
    state: {
      phase: 'draw', perPerson: 1, turn: 2, total: 8, drawerFp: drawer, wordLen: 2,
      hint: '_ _', guessed: [PEERS[0]], scores, lastCorrect: null, answer: '',
      deadline: Date.now() + 45000, nextAt: 0
    },
    guesses: Array.from({ length: 6 }, (_, i) => ({
      fp: PEERS[i % PEERS.length], text: '一个非常长的错误答案' + i
    })),
    spectators: 2, hostOnline: true, rev: 20
  };
}

function sparkPairs() {
  return Array.from({ length: 12 }, (_, i) => ({
    fp: i === 0 ? SELF : SPARK_FPS[i],
    nick: '好友' + i, display: (LONG.slice(0, 20) + i).slice(0, 24),
    online: i % 2 === 0, streak: i === 0 ? 128 : i % 9,
    value: 1200 + i * 10, bonus: 50, level: 3 + (i % 3), levelName: '烈火',
    dayCount: 100 + i, best: 30 + i, today: i === 0, pending: false,
    cards: 1, frozen: false, frozenUntil: '', protectedDays: [],
    confirmedDays: 90 + i, calendar: [], countsToday: { msg: 1 }
  }));
}

function calendar() {
  const out = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(Date.UTC(2026, 10, 14) - i * 86400000);
    const day = d.toISOString().slice(0, 10);
    let state = 'empty';
    if (i === 0) state = 'active';
    else if (i === 1) state = 'protected';
    else if (i === 2) state = 'frozen';
    else if (i % 3 === 0) state = 'active';
    out.push({ day, state, dow: d.getUTCDay() });
  }
  return out;
}

function bondBonds() {
  return [
    {
      bondId: 'a'.repeat(32), fp: PEERS[0], nick: '阿满', display: (LONG.slice(0, 20) + '满').slice(0, 24),
      online: true, type: 'cp', typeLabel: '情侣', frame: '双心框', typeNote: '一个人只能有一位情侣',
      state: 'active', incoming: false, since: Date.now() - 128 * 86400000, days: 128,
      intimacy: 860, level: 4, title: '亲密', levelFloor: 800, levelNext: 2000,
      anniversary: { md: '11-14', daysLeft: 0, isToday: true }, anniversaryMd: '11-14',
      nickname: '一二三四五六', shareWear: true, sameOutfit: true, endDelivered: true
    },
    {
      bondId: 'b'.repeat(32), fp: PEERS[1], nick: '豆豆', display: (LONG.slice(0, 20) + '豆').slice(0, 24),
      online: false, type: 'best', typeLabel: '闺蜜 / 死党', frame: '同款框', typeNote: '最多两位',
      state: 'active', incoming: false, since: Date.now() - 40 * 86400000, days: 40,
      intimacy: 120, level: 1, title: '初识', levelFloor: 0, levelNext: 200,
      anniversary: { md: '12-01', daysLeft: 17, isToday: false }, anniversaryMd: '12-01',
      nickname: '', shareWear: false, sameOutfit: false, endDelivered: true
    }
  ];
}

ipcMain.handle('peer:command', (_e, a, q) => {
  calls.push({ a, q });
  if (a === 'status') {
    if (emptyRoom) {
      return { ok: true, status: { joined: true, roomId: ROOM, room: '空房间', selfFp: SELF, peers: [], chat: [], unread: 0, roomPersist: false } };
    }
    return {
      ok: true,
      status: {
        joined: true, roomId: ROOM, room: '布局测试群', selfFp: SELF,
        peers: peerList(),
        chat: [
          { id: 'c-long-1', fp: PEERS[0], nick: LONG, text: LONG_MSG, at: Date.now() - 60000 },
          { id: 'c-long-2', self: true, fp: SELF, nick: '我', text: '收到，短消息在这', at: Date.now() - 30000 },
          { id: 'c-xss', fp: PEERS[6], nick: XSS, text: XSS, at: Date.now() - 10000 }
        ],
        unread: 0, roomPersist: false
      }
    };
  }
  if (a === 'study-status') {
    if (emptyRoom) return { ok: true, view: { active: false, phase: 'idle', members: [] }, room: { joined: true, roomId: ROOM, count: 0 }, canStart: false, reason: 'no-friend' };
    return { ok: true, view: studyView(), room: { joined: true, roomId: ROOM, count: 7 }, canStart: false, reason: 'busy' };
  }
  if (a === 'game-status') {
    if (emptyRoom) return { ok: true, view: { active: false, phase: 'idle', players: [] }, invite: null, canInvite: false, needsSnapshot: false, strokes: [], strokeSeq: 0 };
    return {
      ok: true, view: gameView(), invite: null, canInvite: false,
      needsSnapshot: false, snapshot: null, snapVersion: 0, strokes: [], strokeSeq: 0
    };
  }
  if (a === 'spark-status') {
    if (emptyRoom) return { ok: true, today: '2026-11-14', pairs: [], tasks: { daily: [], weekly: [] }, remind: true, zone: 'UTC' };
    return {
      ok: true, today: '2026-11-14', remind: true, zone: 'UTC',
      pairs: sparkPairs(),
      tasks: {
        daily: [
          { key: 'msg', label: '说句话', target: 1, progress: 1, reward: 10, done: true, claimed: true },
          { key: 'study', label: '一起专注', target: 1, progress: 1, reward: 15, done: true, claimed: false },
          { key: 'game', label: '玩一局', target: 1, progress: 0, reward: 8, done: false, claimed: false }
        ],
        weekly: [
          { key: 'meet', label: '常见面', target: 5, progress: 4, reward: 50, card: 1, done: false, claimed: false },
          { key: 'study', label: '专注周', target: 10, progress: 7, reward: 60, done: false, claimed: false }
        ]
      }
    };
  }
  if (a === 'spark-detail') {
    const fp = (q && q.fp) || PEERS[0];
    const p = sparkPairs().find((x) => x.fp === fp) || sparkPairs()[0];
    return {
      ok: true, fp, today: '2026-11-14', calendar: calendar(),
      confirmedDays: p.confirmedDays, countsToday: { msg: 2, study: 1 },
      summary: { streak: p.streak, pending: false, today: true, best: p.best, value: p.value, level: p.level, levelName: p.levelName, badge: '熔岩', cards: p.cards, frozen: false, dayCount: p.dayCount }
    };
  }
  if (a === 'bond-status') {
    if (emptyRoom) return { ok: true, bonds: [], incoming: [], outgoing: [], limits: {}, remind: true };
    return {
      ok: true, today: '2026-11-14', bonds: bondBonds(), incoming: [], outgoing: [],
      limits: {
        cp: { used: 1, incoming: 0, limit: 1, label: '情侣' },
        best: { used: 1, incoming: 0, limit: 2, label: '闺蜜 / 死党' },
        bro: { used: 0, incoming: 0, limit: 2, label: '兄弟 / 搭子' },
        family: { used: 0, incoming: 0, limit: 4, label: '家人' }
      },
      remind: true, maxNick: 6
    };
  }
  if (a === 'friends-status') {
    return { ok: true, requests: [], note: '', recos: [], groupInvites: [], friends: peerList() };
  }
  if (a === 'groups-list') return { ok: true, groups: [{ roomId: ROOM, invite: 'QC2.main', name: '布局测试群', alias: '布局测试群', lobby: false }], active: ROOM };
  if (a === 'chat-log-load') return { ok: true, msgs: [], persist: false };
  if (a === 'dm-status') return { ok: true, unread: 0, byFp: {} };
  if (a === 'avatar-list') return { ok: true, list: [] };
  if (a === 'avatar-self') return { ok: true, av: { k: 'preset', i: 'moon', v: '' }, data: '' };
  if (a === 'configFull') return { ok: true, cfg: { peerNick: '我自己', peerLastRoom: 'QC2.main' } };
  return { ok: true };
});
ipcMain.handle('update:status', () => ({ ok: true, status: {} }));
ipcMain.handle('appearance:get', () => ({ ok: true, appearance: {} }));
ipcMain.handle('peer:chat-look-get', () => ({ ok: true, looks: { room: {}, friends: {} } }));
ipcMain.handle('peer:mail', () => ({ ok: true, state: 'off' }));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const HELPERS = `(() => {
  window.__L = {
    r(sel) {
      const e = document.querySelector(sel);
      if (!e) return null;
      const b = e.getBoundingClientRect();
      return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height };
    },
    rs(sel) {
      return [...document.querySelectorAll(sel)].map((e) => {
        const b = e.getBoundingClientRect();
        return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height,
          txt: (e.textContent || '').slice(0, 24) };
      });
    },
    ov(a, b) {
      if (!a || !b) return false;
      return a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
    },
    hOver(sel) {
      const e = document.querySelector(sel);
      if (!e) return { miss: true };
      return { sw: e.scrollWidth, cw: e.clientWidth, over: e.scrollWidth > e.clientWidth + 1 };
    },
    vis(sel) {
      const e = document.querySelector(sel);
      if (!e) return false;
      const b = e.getBoundingClientRect();
      const s = getComputedStyle(e);
      return b.width > 0 && b.height > 0 && s.display !== 'none' && s.visibility !== 'hidden';
    },
    inside(sel, box) {
      const e = document.querySelector(sel);
      if (!e || !box) return false;
      const b = e.getBoundingClientRect();
      return b.left >= box.l - 1 && b.right <= box.r + 1 && b.top >= box.t - 1 && b.bottom <= box.b + 1;
    },
    textOver(sel) {
      const e = document.querySelector(sel);
      if (!e) return { miss: true };
      return { sw: e.scrollWidth, cw: e.clientWidth, over: e.scrollWidth > e.clientWidth + 1 };
    },
    zi(sel) {
      const e = document.querySelector(sel);
      return e ? Number(getComputedStyle(e).zIndex) || 0 : -1;
    },
    at(x, y) {
      const e = document.elementFromPoint(x, y);
      if (!e) return '';
      return (e.id || '') + '|' + (e.className || '');
    },
    color(sel) {
      const e = document.querySelector(sel);
      return e ? getComputedStyle(e).color : '';
    }
  };
  return true;
})()`;

function pairOverlaps(list) {
  const bad = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      const hit = a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
      if (hit) bad.push([a.txt || i, b.txt || j]);
    }
  }
  return bad;
}

app.whenReady().then(async () => {
  let w;
  try {
    w = new BrowserWindow({
      width: 760, height: 820, show: false,
      webPreferences: { offscreen: true, preload: path.resolve(__dirname, '../preload.js') }
    });
    await w.loadFile(path.resolve(__dirname, '../renderer/peer-panel.html'));
    await wait(1800);
    const js = (c) => w.webContents.executeJavaScript(c);
    const L = (expr) => js(`window.__L.${expr}`);
    await js(HELPERS);

    /* ---------- A. 标准窗口：标题栏只多两颗小药丸，不再有活动条 ---------- */
    const tab = await L('r("#tab-chat")');
    assert.ok(tab && tab.w > 200, '聊天区要有尺寸');
    assert.equal(await js(`document.getElementById('qcStudyBar') === null`), true, '不该再有自习活动条');
    assert.equal(await js(`document.getElementById('qgBar') === null`), true, '不该再有游戏活动条');
    assert.equal(await L('vis("#qcStudyChip")'), true, '有会话时自习药丸要出现');
    assert.equal(await L('vis("#qgChip")'), true, '有对局时游戏药丸要出现');
    const sb = await L('r("#qcStudyChip")');
    const gb = await L('r("#qgChip")');
    assert.equal(await L(`ov(${JSON.stringify(sb)}, ${JSON.stringify(gb)})`), false, '两颗药丸不能重叠');
    assert.equal(await L(`inside("#qcStudyChip", ${JSON.stringify(tab)})`), true, '自习药丸不能超出聊天区');
    assert.equal(await L(`inside("#qgChip", ${JSON.stringify(tab)})`), true, '游戏药丸不能超出聊天区');

    for (const sel of ['#tab-chat', 'body', '.app']) {
      const o = await L(`hOver("${sel}")`);
      assert.equal(o.over, false, sel + ' 不该出现横向滚动：' + JSON.stringify(o));
    }
    const logH = (await L('r("#tab-chat .logwrap")')).h;
    assert.ok(logH > 180, '只剩药丸之后消息区应该更高，实际 ' + logH);

    /* 药丸上的字不能被压没：宽度至少放得下时间 */
    assert.ok(sb.w >= 44 && gb.w >= 44, '药丸不能窄到看不清：' + JSON.stringify({ sb, gb }));

    /* ---------- B. 自习详情：8 人 + 24 字昵称 ---------- */
    await js(`document.getElementById('qcStudyChip').click()`);
    await wait(500);
    assert.equal(await L('vis("#qcStudySheet")'), true);
    /* 弹层以整个面板为坐标（不是聊天区）：切页签不消失，窗口缩放也不跑位。
       注意 .app 有主题边框，inset:0 落在它的 padding box 里，所以只比包含关系。 */
    const app0 = await L('r(".app")');
    const sheet = await L('r("#qcStudySheet")');
    assert.equal(await L(`inside("#qcStudySheet", ${JSON.stringify(app0)})`), true, '自习弹层不能超出面板');
    assert.ok(sheet.w > tab.w + 10, '弹层要覆盖整个面板而不是只有聊天区：' + sheet.w + ' vs ' + tab.w);
    const card = await L('r("#qcStudySheet .qs-card")');
    /* 必须是真居中：以前贴底，窗口越高卡片越靠下 */
    assert.ok(Math.abs((card.l + card.r) / 2 - (sheet.l + sheet.r) / 2) < 2, '卡片要水平居中：' + JSON.stringify(card));
    assert.ok(Math.abs((card.t + card.b) / 2 - (sheet.t + sheet.b) / 2) < 2, '卡片要垂直居中：' + JSON.stringify(card));
    assert.ok(card.h <= sheet.h + 1, '卡片高度不能超过弹层：' + card.h + ' vs ' + sheet.h);
    assert.ok(card.w >= 260, '窄窗口下卡片也不能被压没：' + card.w);

    const rows = await L('rs("#qsBody .qs-m")');
    assert.equal(rows.length, 8, '8 个成员都要列出');
    assert.deepEqual(pairOverlaps(rows), [], '成员行不能互相压住');
    for (const r of rows) assert.ok(r.r <= card.r + 1, '成员行不能超出卡片右边界');
    const bodyBox = await L('r("#qsBody")');
    assert.ok(bodyBox.w > 0 && bodyBox.h > 0);
    const scrollInfo = await js('(()=>{const b=document.querySelector("#qcStudySheet .qs-bd");return {need:b.scrollHeight>b.clientHeight,h:b.clientHeight,sh:b.scrollHeight};})()');
    assert.ok(scrollInfo.sh >= scrollInfo.h, '详情内容不能被裁掉');
    if (scrollInfo.need) {
      await js('document.querySelector("#qcStudySheet .qs-bd").scrollTop = 40');
      await wait(1300);
      const afterTop = await js('document.querySelector("#qcStudySheet .qs-bd").scrollTop');
      assert.equal(afterTop, 40, '轮询重画后滚动位置不能被重置');
    }
    await js('document.getElementById("qsEnd").scrollIntoView({block:"end"})');
    await wait(200);
    const btns = await L('rs("#qsPause, #qsSkip, #qsEnd")');
    assert.equal(btns.length, 3);
    assert.equal(btns.every((x) => x.w > 20 && x.h > 20), true, '三个操作都要可点');
    assert.deepEqual(pairOverlaps(btns), [], '操作按钮不能互相重叠');
    for (const b of btns) assert.ok(b.r <= card.r + 1 && b.b <= card.b + 1, '按钮不能超出卡片');

    /* ---------- C. 画猜舞台：8 人 + 猜错 + 观战 ---------- */
    await js(`document.getElementById('qgChip').click()`);
    await wait(500);
    assert.equal(await L('vis("#qgMask")'), true, '药丸先打开大厅');
    await js(`document.querySelector('#qgLobby [data-qg="open"]').click()`);
    await wait(900);
    assert.equal(await L('vis("#qgStage")'), true, '游戏舞台要打开');
    const stage = await L('r("#qgStage")');
    assert.ok(Math.abs(stage.w - tab.w) < 2 && Math.abs(stage.h - tab.h) < 2, '舞台要正好覆盖聊天区');
    assert.equal(await L(`inside("#qgStage", ${JSON.stringify(tab)})`), true);

    const canvas = await L('r("#qgDraw")');
    assert.ok(canvas.w > 100 && canvas.h > 60, '画布要有尺寸');
    assert.ok(Math.abs(canvas.w / canvas.h - 4 / 3) < 0.06, '画布比例应保持 4:3：' + (canvas.w / canvas.h));
    assert.ok(canvas.r <= stage.r + 1, '画布不能超出舞台');

    const tools = await L('rs("#qgTools button")');
    assert.ok(tools.length >= 9, '工具栏按钮要全部在');
    assert.deepEqual(pairOverlaps(tools), [], '工具栏按钮不能互相压住');
    for (const t of tools) assert.ok(t.r <= stage.r + 1, '工具按钮不能出界');

    const scores = await L('rs("#qgDrawScores .qg-score")');
    assert.equal(scores.length, 8, '8 个玩家都要有分数行');
    assert.deepEqual(pairOverlaps(scores), [], '分数行不能重叠');
    for (const s of scores) assert.ok(s.r <= stage.r + 1, '分数行不能出界');

    const guesses = await L('r("#qgGuesses")');
    assert.equal(await L('hOver("#qgGuesses")').then((o) => o.over), false, '猜错列表不能横向溢出');
    assert.ok(guesses.h > 10 && guesses.h < 120, '六条猜错不应撑成一整屏：' + guesses.h);

    const footText = await js(`document.getElementById('qgDrawFoot').textContent`);
    assert.ok(footText.includes('观战 2'), '底栏要写观战人数：' + footText);
    assert.equal(await L('textOver("#qgDrawFoot")').then((o) => o.over), false, '底栏不能横向溢出');
    assert.equal(await L('vis("#qgStageClose")'), true, '关闭按钮要在');

    /* ---------- D. 叠层：舞台 + 自习弹层 ---------- */
    await js(`document.getElementById('qcStudyChip').click()`);
    await wait(400);
    assert.equal(await L('vis("#qcStudySheet")'), true);
    assert.equal(await L('vis("#qgStage")'), true);
    const zStage = await L('zi("#qgStage")');
    const zSheet = await L('zi("#qcStudySheet")');
    assert.ok(zStage > zSheet, '游戏舞台应盖在自习弹层之上：' + zStage + ' vs ' + zSheet);
    const mid = await L('at(' + (tab.l + tab.w / 2) + ',' + (tab.t + tab.h / 2) + ')');
    assert.ok(mid.indexOf('qg') >= 0, '点击应落在最上层的游戏舞台：' + mid);
    const zs = await js('({ study: window.__L.zi("#qcStudySheet"), stage: window.__L.zi("#qgStage"), gameMask: window.__L.zi("#qgMask"), spark: window.__L.zi("#sparkMask"), bond: window.__L.zi("#bondMask") })');
    assert.ok(zs.study < zs.stage && zs.stage < zs.gameMask && zs.gameMask < zs.spark && zs.spark < zs.bond,
      '弹层层级顺序应为 自习 < 游戏舞台 < 游戏邀请 < 火花 < 关系：' + JSON.stringify(zs));

    await js(`document.getElementById('qgStageClose').click()`);
    await wait(300);
    assert.equal(await L('vis("#qgStage")'), false);
    assert.equal(await L('vis("#qcStudySheet")'), true, '关掉舞台后自习弹层还在');
    await js(`document.getElementById('qsClose').click()`);
    await wait(200);

    /* ---------- E. 窄 + 矮窗口 ---------- */
    /* 主进程给面板设的下限是 600×480，这里就用真实最小值测 */
    w.setSize(600, 480);
    await wait(700);
    const tab2 = await L('r("#tab-chat")');
    /* 600 是主进程给的硬下限，扣掉导航 56 + 侧栏 186 + 内边距后约 274。 */
    assert.ok(tab2.w > 240, '最小窗口下聊天区仍要有可用宽度：' + tab2.w);
    const overList = await js(`(() => {
      const tab = document.getElementById('tab-chat');
      const tr = tab.getBoundingClientRect();
      const bad = [];
      for (const e of document.querySelectorAll('#tab-chat *')) {
        const r = e.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.right > tr.right + 1) {
          bad.push({ cls: e.className || e.id, right: Math.round(r.right), tabRight: Math.round(tr.right) });
        }
      }
      return { tab: { w: Math.round(tr.width) }, bodyOver: tab.scrollWidth > tab.clientWidth + 1, bad: bad.slice(0, 8) };
    })()`);
    assert.equal(overList.bodyOver, false, '窄窗口不能横向滚动：' + JSON.stringify(overList));
    const sb2 = await L('r("#qcStudyChip")');
    const gb2 = await L('r("#qgChip")');
    assert.equal(await L(`ov(${JSON.stringify(sb2)}, ${JSON.stringify(gb2)})`), false, '窄窗口两颗药丸仍不能重叠');
    assert.equal(await L(`inside("#qcStudyChip", ${JSON.stringify(tab2)})`), true);
    assert.equal(await L(`inside("#qgChip", ${JSON.stringify(tab2)})`), true);
    const logH2 = (await L('r("#tab-chat .logwrap")')).h;
    assert.ok(logH2 > 80, '窄矮窗口消息区仍要能看：' + logH2);

    /* QC_LAYOUT_SHOT=1 时留一张最小窗口的截图，方便肉眼看挤不挤 */
    if (process.env.QC_LAYOUT_SHOT) {
      const img = await w.webContents.capturePage();
      fs.writeFileSync(path.resolve(__dirname, '../../docs/layout-min-bars.png'), img.toPNG());
      console.log('wrote docs/layout-min-bars.png');
    }

    await js(`document.getElementById('qcStudyChip').click()`);
    await wait(400);
    const app2 = await L('r(".app")');
    const sheet2 = await L('r("#qcStudySheet")');
    const card2 = await L('r("#qcStudySheet .qs-card")');
    assert.ok(card2.w <= sheet2.w + 1, '窄窗口卡片不能溢出弹层：' + card2.w + ' vs ' + sheet2.w);
    assert.ok(card2.h <= sheet2.h + 1, '矮窗口卡片不能溢出弹层：' + card2.h + ' vs ' + sheet2.h);
    assert.ok(card2.w >= 220, '卡片不能被压没：' + card2.w);
    assert.ok(Math.abs((card2.l + card2.r) / 2 - (app2.l + app2.r) / 2) < 2, '最小窗口里卡片仍要水平居中');
    assert.ok(Math.abs((card2.t + card2.b) / 2 - (app2.t + app2.b) / 2) < 2, '最小窗口里卡片仍要垂直居中');
    if (process.env.QC_LAYOUT_SHOT) {
      const img = await w.webContents.capturePage();
      fs.writeFileSync(path.resolve(__dirname, '../../docs/layout-min-study.png'), img.toPNG());
      console.log('wrote docs/layout-min-study.png');
    }
    const qsBad = await js(`(() => {
      const body = document.getElementById('qsBody');
      const br = body.getBoundingClientRect();
      const tw = document.createTreeWalker(body, NodeFilter.SHOW_TEXT); const texts = []; let tn; while ((tn = tw.nextNode())) { const rg = document.createRange(); rg.selectNodeContents(tn); const tr = rg.getBoundingClientRect(); if (tr.width > 0 && tr.right > br.right + 1) texts.push({ t: (tn.textContent||'').slice(0,20), right: Math.round(tr.right), w: Math.round(tr.width) }); } window.__textBad = texts.slice(0,6);
      return [...body.querySelectorAll('*')].filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.right > br.right + 1;
      }).slice(0, 8).map((e) => ({ cls: e.className || e.id, right: Math.round(e.getBoundingClientRect().right), lim: Math.round(br.right), w: Math.round(e.getBoundingClientRect().width) }));
    })()`);
    const qsOver = await L('hOver("#qsBody")');
    const textBad = await js('window.__textBad || []');
    assert.ok(qsOver.sw <= qsOver.cw + 2, '弹层内部不能横向滚动：' + JSON.stringify(qsOver) + ' ' + JSON.stringify(qsBad) + ' ' + JSON.stringify(textBad));
    /* 最矮窗口下详情一定放不下：必须能滚到底，而且底部按钮能露出来 */
    const sc = await js('(()=>{const b=document.querySelector("#qcStudySheet .qs-bd");return {need:b.scrollHeight>b.clientHeight};})()');
    assert.equal(sc.need, true, '480 高的窗口里 8 人详情应该需要滚动');
    await js('document.querySelector("#qcStudySheet .qs-bd").scrollTop = 99999');
    await wait(200);
    const endBtn = await L('r("#qsEnd")');
    const card3 = await L('r("#qcStudySheet .qs-card")');
    assert.ok(endBtn.b <= card3.b + 1 && endBtn.b > card3.t, '滚到底后结束按钮要完整露出：' + JSON.stringify(endBtn) + ' / ' + JSON.stringify(card3));
    await js(`document.getElementById('qsClose').click()`);
    await wait(200);

    /* ---------- F. 火花：12 位好友 + 任务 + 30 天日历 ---------- */
    await js(`window.__qcSpark.open('${SPARK_FPS[1]}')`);
    await wait(500);
    assert.equal(await L('vis("#sparkMask")'), true);
    const spk = await L('r("#sparkMask .spk-card")');
    assert.ok(spk.w <= app2.w + 1 && spk.h <= app2.h + 1, '火花卡片不能溢出面板：' + JSON.stringify(spk));
    assert.ok(Math.abs((spk.l + spk.r) / 2 - (app2.l + app2.r) / 2) < 2, '火花卡片要水平居中');
    assert.ok(Math.abs((spk.t + spk.b) / 2 - (app2.t + app2.b) / 2) < 2, '火花卡片要垂直居中');
    assert.equal(await L('hOver("#sparkMask")').then((o) => o.over), false, '火花弹层不能横向滚动');
    assert.equal(await js(`document.getElementById('sparkList') === null`), true, '不再有全好友列表');
    const spkTitle = await js(`document.getElementById('sparkTitle').textContent`);
    assert.ok(spkTitle.includes('的火花'), '标题要是「和某人」：' + spkTitle);
    const taskRows = await L('rs("#sparkTasks .spk-task")');
    assert.equal(taskRows.length, 5, '今日 3 条 + 本周 2 条');
    assert.deepEqual(pairOverlaps(taskRows), [], '任务行不能重叠');
    const nameInfo = await js(`(() => {
      const e = document.getElementById('sparkTitle');
      const s = getComputedStyle(e);
      const r = e.getBoundingClientRect();
      const p = e.parentElement.getBoundingClientRect();
      return { clip: s.textOverflow, inside: r.right <= p.right + 1 };
    })()`);
    assert.equal(nameInfo.clip, 'ellipsis', '长昵称要用省略号');
    assert.equal(nameInfo.inside, true, '标题不能撑出弹层');
    await wait(300);
    const cells = await L('rs("#sparkDetail .spk-cell")');
    assert.equal(cells.length, 30, '30 天日历');
    assert.ok(Math.abs(cells[0].t - cells[6].t) < 1, '前 7 个格子应在同一行');
    assert.ok(cells[7].t > cells[0].t + 2, '第 8 个格子换行');
    const detail = await L('r("#sparkDetail")');
    for (const c of cells) assert.ok(c.r <= detail.r + 1, '日历格子不能超出详情区');
    assert.equal(await L('hOver("#sparkDetail")').then((o) => o.over), false, '详情区不能横向滚动');
    await js(`document.getElementById('sparkClose').click()`);
    await wait(200);

    /* ---------- G. 亲密关系：长称呼 + 合影按钮 ---------- */
    await js(`window.__qcBond.open('${PEERS[0]}')`);
    await wait(900);
    assert.equal(await L('vis("#bondMask")'), true);
    const bcard = await L('r("#bondMask .bnd-card")');
    assert.ok(bcard.w <= app2.w + 1 && bcard.h <= app2.h + 1, '关系卡片不能溢出面板：' + JSON.stringify(bcard));
    assert.ok(Math.abs((bcard.l + bcard.r) / 2 - (app2.l + app2.r) / 2) < 2, '关系卡片要水平居中');
    assert.ok(Math.abs((bcard.t + bcard.b) / 2 - (app2.t + app2.b) / 2) < 2, '关系卡片要垂直居中');
    assert.equal(await L('hOver("#bondMask")').then((o) => o.over), false, '关系弹层不能横向滚动');

    const title = await L('r("#bondBody .bnd-title")');
    assert.ok(title.w > 0 && title.h < 60, '称呼标题不能撑成多行：' + title.h);
    const stats = await L('rs("#bondBody .bnd-stats > div")');
    assert.equal(stats.length, 4, '四项数据');
    assert.deepEqual(pairOverlaps(stats), [], '四项数据不能互相压住');
    for (const s of stats) assert.ok(s.r <= bcard.r + 1, '数据块不能出界');

    const photo = await L('r("[data-bnd=\\"photo\\"]")');
    const end = await L('r("[data-bnd=\\"end\\"]")');
    assert.ok(photo && end, '合影与解除按钮都要在');
    assert.equal(await L(`ov(${JSON.stringify(photo)}, ${JSON.stringify(end)})`), false, '合影按钮不能压住解除按钮');
    assert.ok(photo.b <= end.t + 1, '合影按钮应在解除按钮上方');
    assert.ok(photo.r <= bcard.r + 1 && end.r <= bcard.r + 1, '按钮不能出界');

    const nick = await L('r("#bndNick")');
    const day = await L('r("#bndDay")');
    assert.ok(nick.w > 60 && day.w > 60, '称呼与纪念日输入框要有可用宽度');
    assert.equal(await L(`ov(${JSON.stringify(nick)}, ${JSON.stringify(day)})`), false, '两个输入框不能重叠');
    assert.ok(nick.r <= bcard.r + 1 && day.r <= bcard.r + 1);

    /* ---------- H. 深色主题：布局不塌、标题仍有对比 ---------- */
    await js(`(() => {
      const s = document.documentElement.style;
      s.setProperty('--qc-bg-1', '#171c25');
      s.setProperty('--qc-bg-2', '#1b202b');
      s.setProperty('--qc-text', '#e8ecf4');
      s.setProperty('--qc-sub', '#8b95a7');
      s.setProperty('--qc-soft', 'rgba(255,255,255,.06)');
      s.setProperty('--qc-line', 'rgba(255,255,255,.14)');
      return true;
    })()`);
    await wait(300);
    const darkTitle = await L('color("#bondBody .bnd-title")');
    assert.ok(/rgb\((23[0-9]|2[0-9]{2}|1[5-9][0-9])/.test(darkTitle), '深色主题下标题要是浅色：' + darkTitle);
    assert.equal(await L('hOver("#bondMask")').then((o) => o.over), false, '换主题后不能冒出横向滚动');
    const bcard2 = await L('r("#bondMask .bnd-card")');
    const bmask2 = await L('r("#bondMask")');
    assert.ok(bcard2.h <= bmask2.h + 1, '换主题后卡片高度不能溢出弹层：' + bcard2.h + ' vs ' + bmask2.h);

    /* ---------- H2. 火花 + 关系同时打开：层级与关闭顺序 ---------- */
    await js(`window.__qcSpark.open('${SPARK_FPS[1]}')`);
    await wait(500);
    await js(`window.__qcBond.open('${PEERS[0]}')`);
    await wait(700);
    assert.equal(await L('vis("#sparkMask")'), true, '火花应还开着');
    assert.equal(await L('vis("#bondMask")'), true, '关系应打开');
    const zPair = { spark: await L('zi("#sparkMask")'), bond: await L('zi("#bondMask")') };
    assert.ok(zPair.bond > zPair.spark, '后打开的关系应盖在火花上：' + JSON.stringify(zPair));
    const hitInBond = await js(`(() => { const e = document.elementFromPoint(${Math.round(tab2.l + tab2.w / 2)}, ${Math.round(tab2.t + tab2.h / 2)}); return !!(e && e.closest && e.closest('#bondMask')); })()`);
    assert.equal(hitInBond, true, '点击应命中关系层');
    await js(`document.getElementById('bondClose').click()`);
    await wait(300);
    assert.equal(await L('vis("#bondMask")'), false);
    assert.equal(await L('vis("#sparkMask")'), true, '关掉关系后火花还在，不能被一起关掉');
    await js(`document.getElementById('sparkClose').click()`);
    await wait(200);

    /* ---------- I. 长消息：换行、RTL、emoji 都不能撑破聊天区 ---------- */
    const logBox = await L('r("#log")');
    const bubbles = await L('rs("#log .bubble")');
    assert.ok(bubbles.length >= 2, '长消息和短消息都要渲染');
    for (const b of bubbles) {
      assert.ok(b.r <= logBox.r + 1, '气泡不能超出消息区右边界：' + JSON.stringify(b) + ' / ' + JSON.stringify(logBox));
      assert.ok(b.w <= logBox.w + 1, '气泡不能比消息区还宽');
    }
    const longBubble = bubbles[0];
    assert.ok(longBubble.h > 60, '长消息应该换行成多行，而不是被裁成一行');
    assert.equal(await L('hOver("#log")').then((o) => o.over), false, '长消息不能让消息区横向滚动');
    assert.deepEqual(pairOverlaps(bubbles), [], '相邻消息不能互相压住');
    const scrolled = await js('(()=>{const l=document.getElementById("log");l.scrollTop=l.scrollHeight;return {top:l.scrollTop,sh:l.scrollHeight,ch:l.clientHeight};})()');
    assert.ok(scrolled.top > 0, '消息超过一屏时必须能滚到底：' + JSON.stringify(scrolled));

    /* ---------- J. 缩放：150% / 200% 下布局不塌 ---------- */
    w.setSize(1200, 800);
    await wait(400);
    for (const z of [1.5, 2]) {
      w.webContents.setZoomFactor(z);
      await wait(600);
      const zTab = await L('r("#tab-chat")');
      assert.ok(zTab.w > 200, z + 'x 下聊天区仍有宽度：' + zTab.w);
      const zBody = await L('hOver("body")');
      assert.equal(zBody.over, false, z + 'x 下整页不能横向滚动：' + JSON.stringify(zBody));
      const zs1 = await L('r("#qcStudyChip")');
      const zg1 = await L('r("#qgChip")');
      assert.equal(await L(`ov(${JSON.stringify(zs1)}, ${JSON.stringify(zg1)})`), false, z + 'x 下两条活动条不能重叠');
      assert.equal(await L(`inside("#qcStudyChip", ${JSON.stringify(zTab)})`), true, z + 'x 下自习药丸不能出界');
      assert.equal(await L(`inside("#qgChip", ${JSON.stringify(zTab)})`), true, z + 'x 下游戏药丸不能出界');
      const zLog = await L('hOver("#log")');
      assert.equal(zLog.over, false, z + 'x 下消息区不能横向滚动');
      if (z === 2) {
        /* 200% 是最坏的可访问性场景：弹层仍要在视口里，并且能滚到底。 */
        await js(`document.getElementById('qcStudyChip').click()`);
        await wait(500);
        const zCard = await L('r("#qcStudySheet .qs-card")');
        const zSheet = await L('r("#qcStudySheet")');
        assert.ok(zCard.h <= zSheet.h + 1, '200% 下自习卡片不能超出弹层：' + zCard.h + ' vs ' + zSheet.h);
        assert.ok(zCard.w <= zSheet.w + 1, '200% 下自习卡片不能超宽：' + zCard.w + ' vs ' + zSheet.w);
        assert.ok(Math.abs((zCard.t + zCard.b) / 2 - (zSheet.t + zSheet.b) / 2) < 2, '200% 下卡片仍要垂直居中');
        assert.ok(Math.abs((zCard.l + zCard.r) / 2 - (zSheet.l + zSheet.r) / 2) < 2, '200% 下卡片仍要水平居中');
        const zScroll = await js('(()=>{const b=document.querySelector("#qcStudySheet .qs-bd");return {need:b.scrollHeight>b.clientHeight,h:b.clientHeight,sh:b.scrollHeight};})()');
        assert.ok(zScroll.sh >= zScroll.h, '200% 下详情不能丢内容');
        await js('document.querySelector("#qcStudySheet .qs-bd").scrollTop = 99999');
        await wait(200);
        const zEnd = await L('r("#qsEnd")');
        assert.ok(zEnd.b <= zCard.b + 1 && zEnd.b > zCard.t, '200% 下滚到底要能看到结束按钮');
        await js(`document.getElementById('qsClose').click()`);
        await wait(200);
      }
    }

    w.webContents.setZoomFactor(1);
    await wait(300);

    /* ---------- K. XSS：昵称和消息只能是文本 ---------- */
    assert.equal(await js('window.__xss || 0'), 0, '恶意 HTML 被执行了');
    assert.equal(await js('document.body.textContent.indexOf("[object Object]")'), -1, '原型键名不能把头像渲染成对象');
    assert.equal(await js('document.querySelectorAll(\'img[src="x"]\').length'), 0, '注入出了真的 img 元素');
    const bodyText = await js('document.body.textContent');
    assert.ok(bodyText.indexOf('<img src=x') >= 0, '恶意字符串应作为纯文本显示');

    /* ---------- L. 空房间：药丸收起，抽屉里如实说「先进一个群」 ---------- */
    emptyRoom = true;
    await wait(8200);
    assert.equal(await L('vis("#qcStudyChip")'), false, '空房间不该显示自习药丸');
    assert.equal(await L('vis("#qgChip")'), false, '空房间不该显示游戏药丸');
    await js(`document.getElementById('chatMore').click()`);
    await wait(600);
    const emptyRows = await js(`[...document.querySelectorAll('#giPlay [data-gi]')].map((e) => e.querySelector('.v').textContent)`);
    assert.equal(emptyRows.length, 2, '抽屉里仍要有「一起」两行：' + JSON.stringify(emptyRows));
    assert.ok(emptyRows.every((t) => t.length > 0), '空状态也要有一句人话，不能是空壳：' + JSON.stringify(emptyRows));
    const emptyHost = await L('r("#giPlay")');
    assert.ok(emptyHost && emptyHost.w > 100, '「一起」那一块要有宽度：' + JSON.stringify(emptyHost));
    assert.equal(await L('hOver("body")').then((o) => o.over), false, '空状态不能冒出横向滚动');
    assert.equal(await js('window.__xss || 0'), 0);
    console.log('PASS layout UI: chips / study-8 / draw-8 / overlay / narrow / spark / bond / dark / long-text / zoom');
    w.destroy();
    app.exit(0);
  } catch (e) {
    console.error(e && e.stack || e);
    if (w) w.destroy();
    app.exit(1);
  }
});
