/* 亲密关系面板验收：
   - 侧栏入口显示待回应邀请 / 关系数
   - 好友行出现类型标，同款时加配对边框
   - 私聊头显示称呼
   - 关系卡显示在一起天数、火花、亲密度、纪念日
   - 同意邀请、改称呼、改纪念日、同款开关、发出邀请、解除都走 IPC
   运行：node_modules/.bin/electron tests/peer-bond-ui.cjs
*/
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'peer-bond-ui-')));

const SELF = 'S'.repeat(22);
const B = 'B'.repeat(22);
const C = 'C'.repeat(22);
const D = 'D'.repeat(22);
const ROOM = 'room-bond001';
const calls = [];
let savedPhoto = null;

function ann(md, daysLeft) {
  return { md: md, daysLeft: daysLeft, isToday: daysLeft === 0, at: Date.now() + daysLeft * 86400000 };
}

const state = {
  remind: true,
  active: [{
    bondId: 'a'.repeat(32), fp: B, nick: '阿满', display: '阿满', online: true,
    av: { k: 'preset', i: 'fox', v: '' }, type: 'cp', typeLabel: '情侣', frame: '双心框',
    typeNote: '一个人只能有一位情侣', state: 'active', incoming: false, recovered: false,
    since: Date.now() - 127 * 86400000, days: 128, intimacy: 1240, level: 3, title: '恋爱中',
    levelFloor: 800, levelNext: 2000, anniversary: ann('11-13', 364), anniversaryMd: '11-13',
    nickname: '满满', shareWear: true, sameOutfit: true, endDelivered: true
  }],
  incoming: [{
    bondId: 'b'.repeat(32), fp: C, nick: '豆豆', display: '豆豆', online: false,
    av: { k: 'preset', i: 'bear', v: '' }, type: 'family', typeLabel: '家人', frame: '暖屋框',
    typeNote: '最多四位，家里人', state: 'offered', incoming: true, recovered: false,
    since: Date.now() - 86400000, days: 1, intimacy: 0, level: 1, title: '初识',
    levelFloor: 0, levelNext: 200, anniversary: ann('11-13', 364), anniversaryMd: '11-13',
    nickname: '', shareWear: false, sameOutfit: false, endDelivered: false
  }],
  outgoing: []
};

function limits() {
  return {
    cp: { used: state.active.filter((b) => b.type === 'cp').length, limit: 1, label: '情侣' },
    best: { used: state.active.filter((b) => b.type === 'best').length, limit: 2, label: '闺蜜 / 死党' },
    bro: { used: state.active.filter((b) => b.type === 'bro').length, limit: 2, label: '兄弟 / 搭子' },
    family: { used: state.active.filter((b) => b.type === 'family').length, limit: 4, label: '家人' }
  };
}

function friend(fp, nick, av) {
  return { fp: fp, nick: nick, display: nick, alias: '', state: 'accepted', online: true,
    bio: '', tags: [], av: av, pinAt: 0, lastSeenAt: Date.now(), lastSeenText: '刚刚' };
}

ipcMain.handle('peer:command', (_e, a, q) => {
  calls.push({ a: a, q: q });
  if (a === 'status') {
    return { ok: true, status: { joined: true, roomId: ROOM, room: '关系测试群', selfFp: SELF,
      peers: [], chat: [], unread: 0, roomPersist: false } };
  }
  if (a === 'bond-status') {
    return { ok: true, today: '2026-11-14', bonds: state.active, incoming: state.incoming,
      outgoing: state.outgoing, limits: limits(), remind: state.remind, maxNick: 6,
      note: '关系只有你们两个人看得到' };
  }
  if (a === 'bond-accept') {
    const i = state.incoming.findIndex((x) => x.bondId === q.bondId);
    if (i >= 0) {
      const b = state.incoming.splice(i, 1)[0];
      b.state = 'active';
      state.active.push(b);
    }
    return { ok: true };
  }
  if (a === 'bond-decline') {
    state.incoming = state.incoming.filter((x) => x.bondId !== q.bondId);
    return { ok: true };
  }
  if (a === 'bond-offer') {
    state.outgoing.push({
      bondId: 'c'.repeat(32), fp: q.fp, nick: '新朋友', display: '新朋友', online: true,
      type: q.type, typeLabel: '关系', frame: '合照框', typeNote: '邀请已发出',
      state: 'offered', incoming: false, since: Date.now(), days: 1,
      intimacy: 0, level: 1, title: '初识', anniversary: ann('11-14', 0),
      anniversaryMd: '11-14', nickname: q.nickname || '', shareWear: false, sameOutfit: false
    });
    return { ok: true };
  }
  if (a === 'bond-nick') {
    const b = state.active.find((x) => x.bondId === q.bondId);
    if (b) b.nickname = String(q.nickname || '').slice(0, 6);
    return { ok: true, nickname: b ? b.nickname : '' };
  }
  if (a === 'bond-anniversary') {
    const b = state.active.find((x) => x.bondId === q.bondId);
    if (b) { b.anniversaryMd = q.day; b.anniversary = ann(q.day, 3); }
    return { ok: true, anniversary: q.day };
  }
  if (a === 'bond-wear-share') {
    const b = state.active.find((x) => x.bondId === q.bondId);
    if (b) b.shareWear = q.on === true;
    return { ok: true, shareWear: b ? b.shareWear : false };
  }
  if (a === 'bond-end') {
    state.active = state.active.filter((x) => x.bondId !== q.bondId);
    return { ok: true, delivered: true };
  }
  if (a === 'bond-remind') { state.remind = q.on === true; return { ok: true, on: state.remind }; }
  if (a === 'spark-status') {
    return { ok: true, today: '2026-11-14', remind: true, zone: 'UTC', pairs: [{
      fp: B, nick: '阿满', display: '阿满', online: true, streak: 37, pending: false,
      today: true, best: 37, value: 370, level: 3, levelName: '烈火', next: 800,
      badge: '烈火', cards: 0, frozen: false, frozenUntil: '', dayCount: 37, last: '2026-11-14'
    }] };
  }
  if (a === 'groups-list') return { ok: true, groups: [{ roomId: ROOM, invite: 'QC2.main', name: '关系测试群', alias: '关系测试群', lobby: false }], active: ROOM };
  if (a === 'chat-log-load') return { ok: true, msgs: [], persist: false };
  if (a === 'friends-status') {
    return { ok: true, requests: [], note: '', recos: [], groupInvites: [], friends: [
      friend(B, '阿满', { k: 'preset', i: 'fox', v: '' }),
      friend(C, '豆豆', { k: 'preset', i: 'bear', v: '' }),
      friend(D, '小北', { k: 'preset', i: 'moon', v: '' })
    ] };
  }
  if (a === 'dm-status') return { ok: true, unread: 0, byFp: {} };
  if (a === 'dm-history') return { ok: true, fp: q.fp, nick: '阿满', online: true, persist: true, msgs: [] };
  if (a === 'avatar-list') return { ok: true, list: [] };
  if (a === 'avatar-self') return { ok: true, av: { k: 'preset', i: 'moon', v: '' }, data: '' };
  if (a === 'configFull') return { ok: true, cfg: { peerNick: '阿寻', peerLastRoom: 'QC2.main' } };
  return { ok: true };
});
ipcMain.handle('peer:image-data-save', (_e, q) => { savedPhoto = q; return { ok: true, path: 'x.png' }; });
ipcMain.handle('update:status', () => ({ ok: true, status: {} }));
ipcMain.handle('appearance:get', () => ({ ok: true, appearance: {} }));
ipcMain.handle('peer:chat-look-get', () => ({ ok: true, looks: { room: {}, friends: {} } }));
ipcMain.handle('peer:mail', () => ({ ok: true, state: 'off' }));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  let w;
  try {
    w = new BrowserWindow({
      width: 760, height: 900, show: false,
      webPreferences: { offscreen: true, preload: path.resolve(__dirname, '../preload.js') }
    });
    await w.loadFile(path.resolve(__dirname, '../renderer/peer-panel.html'));
    await wait(2200);
    const js = (c) => w.webContents.executeJavaScript(c);

    /* 1. 没有「所有关系」的总入口 */
    assert.equal(await js(`document.getElementById('bondMini') === null`), true, '不该再有全局关系入口');

    /* 2. 好友行：B 是情侣，C 有邀请；同款给 B 加配对边框 */
    await wait(1200);
    assert.equal(await js(`document.querySelector('.fmini[data-dm-fp="${B}"]').classList.contains('bnd-pair')`), true, '同款要有配对边框');
    assert.equal(await js(`document.querySelector('.fmini[data-dm-fp="${C}"]').classList.contains('bnd-pair')`), false, '没有同款不加边框');
    const bTag = await js(`(()=>{const e=document.querySelector('.fmini[data-dm-fp="${B}"] .bnd-tag');return e?e.textContent:'';})()`);
    assert.ok(bTag.includes('💞'), '有关系的人行上要有 💞：' + bTag);
    const cTag = await js(`(()=>{const e=document.querySelector('.fmini[data-dm-fp="${C}"] .bnd-tag');return e?e.textContent+'|'+e.className:'';})()`);
    assert.ok(cTag.includes('邀请') && cTag.includes('hot'), '有待回应的邀请要高亮：' + cTag);

    /* 3. 点 B 行上的 💞：只显示和 B 的关系 */
    await js(`document.querySelector('.fmini[data-dm-fp="${B}"] .bnd-tag').click()`);
    await wait(900);
    assert.equal(await js(`document.getElementById('bondMask').hidden`), false, '面板要打开');
    assert.ok((await js(`document.getElementById('bondTitle').textContent`)).includes('阿满'), '标题要是这个人');
    const body = await js(`document.getElementById('bondBody').textContent`);
    assert.ok(body.includes('在一起 128 天'), '关系卡要显示天数');
    assert.ok(body.includes('满满 · 情侣'), '标题优先用我给 TA 的称呼');
    assert.ok(body.includes('Lv3 · 恋爱中'), '关系卡要显示等级称号');
    assert.ok(body.includes('纪念日'), '关系卡要显示纪念日');
    assert.ok(body.includes('双心框'), '关系卡要显示合照框');
    assert.equal(await js(`document.getElementById('bondRemind').classList.contains('on')`), true);
    assert.ok(!body.includes('豆豆'), '不该把别人的关系列进来');
    await js(`document.getElementById('bondClose').click()`);
    await wait(200);

    /* 3b. 私聊头的 💞 也是按人打开 */
    await js(`document.querySelector('.fmini[data-dm-fp="${B}"]').click()`);
    await wait(900);
    assert.equal(await js(`document.getElementById('dmName').textContent`), '阿满');
    const dmChip = await js(`(()=>{const b=document.querySelector('.bnd-dm');return b?b.textContent:'';})()`);
    assert.equal(dmChip, '满满');
    await js(`document.querySelector('.bnd-dm').click()`);
    await wait(500);
    assert.ok((await js(`document.getElementById('bondTitle').textContent`)).includes('阿满'), '私聊头点开也是这个人');

    /* 4. 同意 C 的邀请：只影响 C 这一段 */
    await js(`document.getElementById('bondClose').click()`);
    await wait(200);
    await js(`document.querySelector('.fmini[data-dm-fp="${C}"] .bnd-tag').click()`);
    await wait(700);
    const inc = await js(`document.getElementById('bondBody').textContent`);
    assert.ok(inc.includes('等你回应'), '要有邀请区');
    assert.ok(inc.includes('想和你成为「家人」'), '邀请要写清类型');
    await js(`document.querySelector('[data-bnd="accept"]').click()`);
    await wait(900);
    const body2 = await js(`document.getElementById('bondBody').textContent`);
    assert.ok(!body2.includes('等你回应'), '同意后邀请区消失');
    assert.ok(body2.includes('在一起'), '同意后直接变成关系卡');

    /* 5. 改称呼（只改 B） */
    await js(`document.getElementById('bondClose').click()`);
    await wait(200);
    await js(`document.querySelector('.fmini[data-dm-fp="${B}"] .bnd-tag').click()`);
    await wait(600);
    const beforeNick = calls.filter((c) => c.a === 'bond-nick').length;
    await js(`(()=>{const i=document.getElementById('bndNick');i.value='小满';i.focus();})()`);
    await js(`document.querySelector('[data-bnd="save-nick"]').click()`);
    await wait(700);
    assert.ok(calls.filter((c) => c.a === 'bond-nick').length > beforeNick, '改称呼要发 IPC');
    const nickCall = calls.filter((c) => c.a === 'bond-nick').pop();
    assert.ok(nickCall.q.bondId, '要带 bondId');
    assert.equal(await js(`document.getElementById('bndNick').value`), '小满');
    assert.ok((await js(`document.getElementById('bondBody').textContent`)).includes('小满 · 情侣'), '改称呼后标题跟着变');

    /* 6. 改纪念日 */
    const beforeDay = calls.filter((c) => c.a === 'bond-anniversary').length;
    await js(`(()=>{const i=document.getElementById('bndDay');i.value='11-20';i.focus();})()`);
    await js(`document.querySelector('[data-bnd="save-day"]').click()`);
    await wait(700);
    assert.ok(calls.filter((c) => c.a === 'bond-anniversary').length > beforeDay, '改纪念日要发 IPC');
    const dayCall = calls.filter((c) => c.a === 'bond-anniversary').pop();
    assert.equal(dayCall.q.day, '11-20');

    /* 7. 同款开关 */
    const beforeWear = calls.filter((c) => c.a === 'bond-wear-share').length;
    await js(`document.querySelector('[data-bnd="wear"]').click()`);
    await wait(700);
    assert.ok(calls.filter((c) => c.a === 'bond-wear-share').length > beforeWear, '同款开关要发 IPC');
    assert.equal(calls.filter((c) => c.a === 'bond-wear-share').pop().q.on, false, '默认开启，点一下关掉');

    /* 7b. 保存合影 */
    assert.ok(await js(`!!document.querySelector('[data-bnd="photo"]')`), '关系卡要有保存合影');
    await js(`document.querySelector('[data-bnd="photo"]').click()`);
    await wait(900);
    assert.ok(savedPhoto && /^data:image\/png;base64,/.test(savedPhoto.dataUrl), '要生成 PNG dataURL');
    assert.ok(savedPhoto.dataUrl.length > 1000, '合影不能是空图');
    await js(`document.getElementById('bondClose').click()`);
    await wait(200);

    /* 8. 和 D 绑定：从私聊头进去（D 还没有任何关系） */
    await js(`document.querySelector('.fmini[data-dm-fp="${D}"]').click()`);
    await wait(1300);
    await js(`document.querySelector('.bnd-dm').click()`);
    await wait(500);
    const dBind = await js(`document.getElementById('bondBody').textContent`);
    assert.ok(dBind.includes('和 小北 绑定'), '没关系的人打开就是绑定表单：' + dBind.slice(0, 60));
    assert.ok(!dBind.includes('在一起'), '没关系的人不该看到别人的关系卡');
    await js(`(()=>{document.querySelector('[data-bnd="type"][data-type="best"]').click();})()`);
    await wait(300);
    await js(`(()=>{const i=document.getElementById('bndInviteNick');i.value='北北';})()`);
    await js(`document.querySelector('[data-bnd="invite"]').click()`);
    await wait(700);
    const offer = calls.filter((c) => c.a === 'bond-offer').pop();
    assert.ok(offer, '要发邀请');
    assert.equal(offer.q.fp, D, '邀请只能发给当前这个人');
    assert.equal(offer.q.type, 'best');
    assert.equal(offer.q.nickname, '北北');

    /* 9. 解除：确认框在测试里直接放行 */
    await js(`document.getElementById('bondClose').click()`);
    await wait(200);
    await js(`document.querySelector('.fmini[data-dm-fp="${B}"] .bnd-tag').click()`);
    await wait(600);
    await js(`(()=>{window.confirm=()=>true;return true;})()`);
    const beforeEnd = calls.filter((c) => c.a === 'bond-end').length;
    await js(`document.querySelector('[data-bnd="end"]').click()`);
    await wait(1000);
    assert.ok(calls.filter((c) => c.a === 'bond-end').length > beforeEnd, '解除要发 IPC');
    const body3 = await js(`document.getElementById('bondBody').textContent`);
    assert.ok(!body3.includes('在一起 128 天'), '解除后关系卡立刻消失');
    assert.ok(body3.includes('和 阿满 绑定'), '解除后回到绑定表单：' + body3.slice(0, 40));

    console.log('PASS bond UI: per-friend / tags / dm-chip / accept / card / nick / day / wear / photo / invite / end');
    w.destroy();
    app.exit(0);
  } catch (e) {
    console.error(e && e.stack || e);
    if (w) w.destroy();
    app.exit(1);
  }
});
