/* 聊天时间戳的真窗口验收：
 * 今天只写 HH:MM，昨天写「昨天 HH:MM」，更早写「11月12日 HH:MM」，跨年补年份；
 * 跨天处还要有一条分隔（今天 / 昨天 / 11月12日），让人一眼看出对话断在哪儿。
 * 群聊和私聊两套渲染各验一遍。
 * 运行：env -u ELECTRON_RUN_AS_NODE ./node_modules/electron/dist/electron.exe tests/peer-chat-dates-ui.cjs
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'peer-chat-dates-')));

const now = new Date();
/* 用本地日历日构造，别用 now - 86400000：跑在凌晨时那种写法容易落到两天前 */
const at = (daysAgo, h, m) => new Date(
  now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, h, m, 0, 0
).getTime();

const T_TODAY = at(0, 9, 5);
const T_YESTERDAY = at(1, 21, 8);
const T_OLD = at(4, 9, 30);
const T_LAST_YEAR = new Date(now.getFullYear() - 1, 11, 24, 20, 15).getTime();

const hm = (t) => {
  const d = new Date(t);
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
};
const md = (t) => {
  const d = new Date(t);
  return (d.getMonth() + 1) + '月' + d.getDate() + '日';
};
const ymd = (t) => {
  const d = new Date(t);
  return d.getFullYear() + '年' + md(t);
};
const sameYear = (t) => new Date(t).getFullYear() === now.getFullYear();
const oldLabel = sameYear(T_OLD) ? md(T_OLD) : ymd(T_OLD);
const lastYearLabel = ymd(T_LAST_YEAR);

const PEER = 'peer1';
const chat = [
  { at: T_LAST_YEAR, id: 'y1', fp: PEER, nick: '阿满', text: '去年的消息' },
  { at: T_OLD, id: 'o1', fp: PEER, nick: '阿满', text: '几天前的消息' },
  { at: T_YESTERDAY, id: 'd1', fp: PEER, nick: '阿满', text: '昨天的消息' },
  { at: T_TODAY, id: 't1', fp: 'self', nick: '我', text: '今天的消息', self: true },
  /* 没有时间戳的旧记录：不能编成「现在」，也不能画 1970 年 */
  { at: 0, id: 'x1', fp: PEER, nick: '阿满', text: '没有时间的消息' }
];

const dm = [
  { at: T_OLD, id: 'dm2', fp: 'self', nick: '我', text: '更早的一句', self: true, st: 'sent', rd: true },
  { at: T_YESTERDAY, id: 'dm1', fp: PEER, nick: '阿满', text: '昨天私聊的一句', st: 'sent', rd: true },
  { at: T_TODAY, id: 'dm3', fp: PEER, nick: '阿满', text: '刚刚', st: 'sent' }
];

ipcMain.handle('peer:command', (_e, a) => {
  if (a === 'status') {
    return { ok: true, status: { joined: true, room: '测试房间', peers: [], chat } };
  }
  if (a === 'friends-status') {
    return { ok: true, friends: [{ fp: PEER, nick: '阿满', state: 'accepted', online: true }], requests: [], note: '' };
  }
  if (a === 'configFull') return { ok: true, cfg: { peerNick: '我' } };
  if (a === 'dm-history') return { ok: true, nick: '阿满', online: true, msgs: dm };
  if (a === 'dm-status') return { ok: true, unread: 0, byFp: {}, mail: false };
  if (a === 'spark-status') return { ok: true, pairs: [], tasks: {}, remind: true };
  if (a === 'bond-status') return { ok: true, bonds: [], incoming: [], limits: {} };
  if (a === 'study-status') return { ok: true, view: { active: false }, room: { joined: true }, canStart: false, reason: '' };
  if (a === 'game-status') return { ok: true, view: { active: false }, room: { joined: true }, canInvite: false, invite: null };
  return { ok: true };
});
ipcMain.handle('update:status', () => ({ ok: true, status: {} }));
ipcMain.handle('peer:chat-look-get', () => ({ ok: true, looks: { room: {}, friends: {} } }));
ipcMain.handle('appearance:get', () => ({ ok: true, appearance: {} }));
ipcMain.handle('peer:mail', () => ({ ok: true, status: { state: 'off' }, list: [] }));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  let w;
  let bad = 0;
  try {
    w = new BrowserWindow({
      width: 720, height: 800, show: false,
      webPreferences: { offscreen: true, preload: path.resolve(__dirname, '../preload.js') }
    });
    const errors = [];
    w.webContents.on('console-message', (_e, level, message) => {
      if (level >= 2 && !/Electron Security Warning|Content-Security-Policy/.test(String(message))) {
        errors.push(message);
      }
    });
    await w.loadFile(path.resolve(__dirname, '../renderer/peer-panel.html'));
    await wait(1400);

    const js = (code) => w.webContents.executeJavaScript(code);

    /* ---------- 群聊 ---------- */
    const group = await js(`(() => ({
      seps: [...document.querySelectorAll('#log .daysep span')].map((e) => e.textContent),
      who: [...document.querySelectorAll('#log .msg:not(.sys) .who')].map((e) => e.textContent),
      msgs: document.querySelectorAll('#log .msg:not(.sys)').length,
      sepIsNotMsg: document.querySelectorAll('#log .daysep.msg').length
    }))()`);

    assert.deepEqual(group.seps, [lastYearLabel, oldLabel, '昨天', '今天'],
      '跨天分隔要按时间顺序各出现一次：' + JSON.stringify(group.seps));
    assert.equal(group.sepIsNotMsg, 0, '分隔条不能带 .msg 类（否则会被当成一条消息）');
    assert.equal(group.msgs, 5, '五条消息都要画出来：' + group.msgs);

    const who = group.who;
    assert.equal(who[0], '阿满 · ' + lastYearLabel + ' ' + hm(T_LAST_YEAR), '跨年消息要带年份：' + who[0]);
    assert.equal(who[1], '阿满 · ' + oldLabel + ' ' + hm(T_OLD), '更早的消息要带日期：' + who[1]);
    assert.equal(who[2], '阿满 · 昨天 ' + hm(T_YESTERDAY), '昨天的消息要写「昨天」：' + who[2]);
    assert.equal(who[3], '我 · ' + hm(T_TODAY), '今天的消息只写时间：' + who[3]);
    assert.equal(who[4], '阿满', '没有时间戳就别写时间：' + who[4]);
    assert.ok(who.every((t) => t.indexOf('1970') < 0), '不能把缺失时间显示成 1970：' + JSON.stringify(who));

    if (process.env.QC_DATES_SHOT) {
      fs.writeFileSync(path.resolve(__dirname, '../../docs/chat-dates-group.png'),
        (await w.webContents.capturePage()).toPNG());
    }

    /* ---------- 私聊 ---------- */
    await js(`document.querySelector('.fmini[data-dm-fp="${PEER}"]').click()`);
    await wait(900);
    assert.equal(await js(`document.getElementById('tab-dm').hidden`), false, '私聊页要打开');

    const d = await js(`(() => ({
      seps: [...document.querySelectorAll('#dmLog .daysep span')].map((e) => e.textContent),
      who: [...document.querySelectorAll('#dmLog .msg:not(.sys) .who')].map((e) => e.textContent),
      msgs: document.querySelectorAll('#dmLog .msg:not(.sys)').length
    }))()`);

    assert.deepEqual(d.seps, [oldLabel, '昨天', '今天'],
      '私聊也要有跨天分隔：' + JSON.stringify(d.seps));
    assert.equal(d.msgs, 3, '三条私聊都要画出来：' + d.msgs);
    assert.equal(d.who[0], '我 · ' + oldLabel + ' ' + hm(T_OLD), '私聊更早的消息要带日期：' + d.who[0]);
    assert.equal(d.who[1], '阿满 · 昨天 ' + hm(T_YESTERDAY), '私聊昨天要写「昨天」：' + d.who[1]);
    assert.equal(d.who[2], '阿满 · ' + hm(T_TODAY), '私聊今天只写时间：' + d.who[2]);

    /* ---------- 布局：分隔条不能撑出横向滚动 ---------- */
    const over = await js(`(() => {
      const log = document.getElementById('dmLog');
      return { over: log.scrollWidth > log.clientWidth + 1,
        firstTop: log.firstElementChild.getBoundingClientRect().top,
        logTop: log.getBoundingClientRect().top };
    })()`);
    assert.equal(over.over, false, '分隔条不能让消息区横向滚动');
    assert.ok(over.firstTop >= over.logTop - 1, '分隔条不能被挤到消息区上边界外');

    if (process.env.QC_DATES_SHOT) {
      fs.writeFileSync(path.resolve(__dirname, '../../docs/chat-dates-dm.png'),
        (await w.webContents.capturePage()).toPNG());
    }

    assert.deepEqual(errors, [], '控制台不该有报错：' + JSON.stringify(errors));
    console.log('PASS chat dates: ' + JSON.stringify({ group: group.seps, dm: d.seps }));
  } catch (e) {
    bad = 1;
    console.error(e);
  } finally {
    if (w) w.destroy();
    app.exit(bad);
  }
});
