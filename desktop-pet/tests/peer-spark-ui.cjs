/* 火花面板验收：
   - 好友行出现连续天数徽章，连续不足 3 天不显示
   - 侧栏有火花入口，打开后能看到好友列表和 30 天日历
   - 私聊头出现火花徽章
   - 冻结与提醒开关会发 IPC
   运行：node_modules/.bin/electron tests/peer-spark-ui.cjs
*/
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'peer-spark-ui-')));

const SELF = 'S'.repeat(22);
const B = 'B'.repeat(22);
const C = 'C'.repeat(22);
const ROOM = 'room-spark01';
const calls = [];
let remind = true;

function dayStr(offset) {
  const d = new Date(Date.UTC(2026, 10, 13) + offset * 86400000);
  return d.toISOString().slice(0, 10);
}

function pairB() {
  return { fp: B, nick: '阿满', display: '阿满', online: true, streak: 12, pending: false, today: true,
    best: 20, value: 300, level: 3, levelName: '火花', next: 800, badge: '火花',
    cards: 1, frozen: false, frozenUntil: '', dayCount: 30, last: '2026-11-13' };
}
function pairC() {
  return { fp: C, nick: '豆豆', display: '豆豆', online: false, streak: 2, pending: true, today: false,
    best: 2, value: 20, level: 1, levelName: '火星', next: 100, badge: '',
    cards: 0, frozen: false, frozenUntil: '', dayCount: 2, last: '2026-11-12' };
}

ipcMain.handle('peer:command', (_e, a, q) => {
  calls.push({ a: a, q: q });
  if (a === 'status') {
    return { ok: true, status: { joined: true, roomId: ROOM, room: '火花测试群', selfFp: SELF,
      peers: [], chat: [], unread: 0, roomPersist: false } };
  }
  if (a === 'spark-status') {
    return { ok: true, today: '2026-11-13', remind: remind, pairs: [pairB(), pairC()], zone: 'UTC',
      tasks: {
        daily: [
          { key: 'msg', label: '说句话', target: 1, progress: 1, reward: 10, done: true, claimed: true },
          { key: 'study', label: '一起专注', target: 1, progress: 0, reward: 15, done: false, claimed: false },
          { key: 'game', label: '玩一局', target: 1, progress: 0, reward: 8, done: false, claimed: false }
        ],
        weekly: [
          { key: 'meet', label: '常见面', target: 5, progress: 2, reward: 50, card: 1, done: false, claimed: false },
          { key: 'study', label: '专注周', target: 10, progress: 3, reward: 60, done: false, claimed: false }
        ]
      } };
  }
  if (a === 'spark-detail') {
    const cal = [];
    for (let i = 29; i >= 0; i--) {
      const d = dayStr(-i);
      cal.push({ day: d, state: i < 12 ? 'active' : 'empty', dow: 0 });
    }
    return { ok: true, fp: q.fp, today: '2026-11-13', summary: q.fp === B ? pairB() : pairC(),
      calendar: cal, countsToday: { msg: 1 }, confirmedDays: 9 };
  }
  if (a === 'spark-freeze' || a === 'spark-unfreeze' || a === 'spark-sync') return { ok: true };
  if (a === 'spark-remind') { remind = q.on !== false; return { ok: true, on: remind }; }
  if (a === 'groups-list') return { ok: true, groups: [{ roomId: ROOM, invite: 'QC2.main', name: '火花测试群', alias: '火花测试群', lobby: false }], active: ROOM };
  if (a === 'chat-log-load') return { ok: true, msgs: [], persist: false };
  if (a === 'friends-status') {
    return { ok: true, requests: [], note: '', recos: [], groupInvites: [], friends: [
      { fp: B, nick: '阿满', display: '阿满', alias: '', state: 'accepted', online: true,
        bio: '', tags: [], av: { k: 'preset', i: 'fox', v: '' }, pinAt: 0, lastSeenAt: Date.now(), lastSeenText: '刚刚' },
      { fp: C, nick: '豆豆', display: '豆豆', alias: '', state: 'accepted', online: false,
        bio: '', tags: [], av: { k: 'preset', i: 'bear', v: '' }, pinAt: 0, lastSeenAt: Date.now() - 3600000, lastSeenText: '1 小时前' }
    ] };
  }
  if (a === 'dm-status') return { ok: true, unread: 0, byFp: {} };
  if (a === 'dm-history') return { ok: true, fp: q.fp, nick: '阿满', online: true, persist: true, msgs: [] };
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
    await wait(2000);
    const js = (c) => w.webContents.executeJavaScript(c);

    /* 1. 没有「所有人」的总入口 */
    assert.equal(await js(`document.getElementById('sparkMini') === null`), true, '不该再有全局火花入口');
    assert.equal(await js(`document.getElementById('sparkList') === null`), true, '不该再有全好友列表');

    /* 2. 每个好友行都有一个入口：有天数显示天数，没有天数显示暗的 🔥 */
    await wait(1200);
    const bBadge = await js(`(()=>{const r=document.querySelector('.fmini[data-dm-fp="${B}"] .spk-badge');return r?r.textContent:'';})()`);
    assert.equal(bBadge, '🔥12', '连续 12 天要显示天数');
    const cBadge = await js(`(()=>{const r=document.querySelector('.fmini[data-dm-fp="${C}"] .spk-badge');return r?r.textContent+'|'+r.className:'';})()`);
    /* 只有 2 天、以前完全不显示徽章 —— 现在每个好友都要有一个入口 */
    assert.ok(cBadge.startsWith('🔥2'), '2 天也要有入口：' + cBadge);

    /* 3. 点 B 的徽章：只显示「和 B 的火花」，没有列表 */
    await js(`document.querySelector('.fmini[data-dm-fp="${B}"] .spk-badge').click()`);
    await wait(800);
    assert.equal(await js(`document.getElementById('sparkMask').hidden`), false, '面板要打开');
    assert.ok((await js(`document.getElementById('sparkTitle').textContent`)).includes('阿满'), '标题要是这个人');
    assert.equal(await js(`document.querySelectorAll('#sparkDetail .spk-cell').length`), 30, '30 天日历');
    const tasks = await js(`document.getElementById('sparkTasks').textContent`);
    assert.ok(tasks.includes('说句话'), '要有每日任务');
    assert.ok(tasks.includes('2/5'), '要有每周进度');
    const detail = await js(`document.getElementById('sparkDetail').textContent`);
    assert.ok(detail.includes('火花值 300'), '详情要显示火花值');
    assert.ok(detail.includes('保护卡 1'), '详情要显示保护卡');
    assert.ok(detail.includes('今天已续'), '今天已续要写出来');
    assert.ok(detail.includes('已确认 9 天'), '已确认天数来自日级确认');

    /* 4. 不关弹层，直接看 C：内容换成 C 的 */
    await js(`document.getElementById('sparkClose').click()`);
    await wait(200);
    await js(`document.querySelector('.fmini[data-dm-fp="${C}"] .spk-badge').click()`);
    await wait(500);
    const d2 = await js(`document.getElementById('sparkDetail').textContent`);
    assert.ok(d2.includes('今天还没续') || d2.includes('待续'), '未续要显示待续');

    /* 5. 冻结 / 解冻 IPC（按当前这个人） */
    await js(`document.getElementById('sparkClose').click()`);
    await wait(200);
    await js(`document.querySelector('.fmini[data-dm-fp="${B}"] .spk-badge').click()`);
    await wait(500);
    const froze = calls.filter((c) => c.a === 'spark-freeze').length;
    await js(`document.querySelector('#sparkDetail [data-spk-act="freeze"]').click()`);
    await wait(400);
    assert.ok(calls.filter((c) => c.a === 'spark-freeze').length > froze, '点冻结要发 IPC');
    const freezeArg = calls.filter((c) => c.a === 'spark-freeze').pop();
    assert.equal(freezeArg.q.fp, B, '冻结的必须是当前这个人');

    /* 6. 提醒开关 */
    const before = remind;
    await js(`document.getElementById('sparkRemind').click()`);
    await wait(300);
    assert.notEqual(remind, before, '提醒开关要改配置');

    /* 7. 私聊头徽章：点开的是这个人的火花 */
    await js(`document.getElementById('sparkClose').click()`);
    await wait(300);
    await js(`document.querySelector('.fmini[data-dm-fp="${B}"]').click()`);
    await wait(900);
    const dmText = await js(`document.getElementById('dmName').textContent`);
    assert.equal(dmText, '阿满');
    const dmBadge = await js(`(()=>{const b=document.querySelector('.spk-dm');return b?b.textContent:'';})()`);
    assert.equal(dmBadge, '🔥12');
    await js(`document.querySelector('.spk-dm').click()`);
    await wait(600);
    assert.ok((await js(`document.getElementById('sparkTitle').textContent`)).includes('阿满'), '私聊头点开也要是这个人');
    await js(`document.getElementById('sparkClose').click()`);
    await wait(200);

    console.log('PASS spark UI: per-friend / badges / tasks / confirmed / calendar / freeze / remind / dm head');
    w.destroy();
    app.exit(0);
  } catch (e) {
    console.error(e && e.stack || e);
    if (w) w.destroy();
    app.exit(1);
  }
});
