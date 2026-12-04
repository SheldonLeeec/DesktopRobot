/* 房间小游戏面板验收：
   - 聊天页有游戏入口，打开后三种游戏都在
   - 发起 → game-invite；收到邀请 → 接受 → game-accept
   - 五子棋棋盘可点，落子参数正确
   - 猜拳三个手势可点
   - 你画我猜：画的人看到工具栏，落笔会发 game-stroke
   运行：node_modules/.bin/electron tests/peer-game-ui.cjs
*/
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'peer-game-ui-')));

const SELF = 'S'.repeat(22);
const PEER = 'P'.repeat(22);
const ROOM = 'room-game01';
const calls = [];
let invite = null;
let session = null;
let strokeSeq = 0;
let snapshot = null;

const players = [
  { fp: SELF, nick: '阿寻', self: true, host: true },
  { fp: PEER, nick: '阿满', self: false, host: false }
];

function view() {
  if (!session) {
    return { active: false, gid: '', kind: '', hostFp: '', selfFp: SELF, isHost: false, isPlayer: false,
      phase: 'idle', round: 0, rounds: 0, players: [], state: {}, rev: 0, private: null, selfColor: 0, hostOnline: true };
  }
  return Object.assign({
    active: true, selfFp: SELF, isHost: true, isPlayer: true, round: 1, rounds: 1,
    players: players, rev: 1, private: null, selfColor: 1, hostOnline: true
  }, session);
}

function gomokuState() {
  return {
    board: Buffer.alloc(225).toString('base64'), turn: 1, seq: 0, last: [-1, -1],
    winner: 0, reason: '', deadline: Date.now() + 60000, colors: { [SELF]: 1, [PEER]: 2 }
  };
}

ipcMain.handle('peer:command', (_e, a, q) => {
  calls.push({ a: a, q: q });
  if (a === 'status') {
    return { ok: true, status: { joined: true, roomId: ROOM, room: '游戏测试群', selfFp: SELF,
      peers: [{ fp: PEER, nick: '阿满', state: 'present', note: '', act: '', actn: '' }],
      chat: [], unread: 0, roomPersist: false } };
  }
  if (a === 'game-status') {
    return { ok: true, view: view(), room: { joined: true, roomId: ROOM, count: 1 },
      invite: invite, canInvite: !session && !invite, needsSnapshot: !!snapshot,
      snapshot: snapshot, snapVersion: snapshot ? 1 : 0, strokes: [], strokeSeq: strokeSeq };
  }
  if (a === 'game-invite') return { ok: true };
  if (a === 'game-accept') return { ok: true };
  if (a === 'game-input') return { ok: true };
  if (a === 'game-stroke') { strokeSeq += 1; return { ok: true, seq: strokeSeq }; }
  if (a === 'game-leave') { session = null; return { ok: true }; }
  if (a === 'groups-list') return { ok: true, groups: [{ roomId: ROOM, invite: 'QC2.main', name: '游戏测试群', alias: '游戏测试群', lobby: false }], active: ROOM };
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

    /* 1. 入口 + 大厅：入口在「⋯ → 一起」，标题栏只留药丸 */
    assert.equal(await js(`document.getElementById('qgOpen') === null`), true, '不该再有独立的 🎮 按钮');
    assert.equal(await js(`document.getElementById('qgBar') === null`), true, '不该再有整条状态条');
    await js(`document.getElementById('chatMore').click()`);
    await wait(400);
    assert.ok(await js(`!!document.querySelector('#giPlay [data-gi="game"]')`), '抽屉里要有「房间游戏」');
    await js(`document.querySelector('#giPlay [data-gi="game"]').click()`);
    await wait(300);
    assert.equal(await js(`document.getElementById('qgMask').hidden`), false, '大厅要打开');
    assert.equal(await js(`document.querySelectorAll('#qgLobby [data-qg-game]').length`), 3, '三种游戏都在');

    /* 2. 发起五子棋 */
    await js(`document.querySelector('#qgLobby [data-qg-game="gomoku"]').click()`);
    await wait(300);
    const made = calls.filter((c) => c.a === 'game-invite').pop();
    assert.ok(made, '要发 game-invite');
    assert.equal(made.q.kind, 'gomoku');

    /* 3. 收到邀请 → 接受 */
    invite = { gid: 'g-test-1', kind: 'gomoku', fromFp: PEER, fromNick: '阿满', at: Date.now(), expiresAt: Date.now() + 30000, mine: false };
    await wait(1200);
    assert.ok((await js(`document.getElementById('qgChip').textContent`)).includes('邀请'), '药丸要提示有邀请');
    await js(`document.getElementById('qgChip').click()`);
    await wait(300);
    assert.ok(await js(`!!document.querySelector('#qgLobby [data-qg="accept"]')`), '大厅里要能接受邀请');
    await js(`document.querySelector('#qgLobby [data-qg="accept"]').click()`);
    await wait(300);
    assert.ok(calls.some((c) => c.a === 'game-accept'), '点接受要发 game-accept');

    /* 4. 五子棋棋盘 */
    invite = null;
    session = { gid: 'g-test-1', kind: 'gomoku', hostFp: SELF, phase: 'playing', round: 1, rounds: 1, state: gomokuState() };
    await wait(1000);
    assert.equal(await js(`document.getElementById('qgStage').hidden`), false, '开局后进入棋盘');
    assert.ok(await js(`!!document.getElementById('qgBoard')`), '要有棋盘 canvas');
    await js(`(()=>{const c=document.getElementById('qgBoard');const r=c.getBoundingClientRect();
      const pad=r.width*18/450;const inner=r.width-pad*2;
      c.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.left+pad+inner*(7/14),clientY:r.top+pad+inner*(7/14)}));})()`);
    await wait(400);
    const mv = calls.filter((c) => c.a === 'game-input').pop();
    assert.ok(mv && mv.q.action === 'gomoku-move', '点棋盘要发落子');
    assert.equal(mv.q.arg.x, 7);

    /* 5. 猜拳 */
    session = {
      gid: 'g-test-2', kind: 'rps', hostFp: SELF, phase: 'playing', round: 1, rounds: 1,
      state: { phase: 'commit', round: 1, scores: { [SELF]: 0, [PEER]: 0 }, wins: { [SELF]: 0, [PEER]: 0 },
        commits: [], reveals: {}, result: null, deadline: Date.now() + 10000, nextAt: 0 }
    };
    await wait(1000);
    assert.ok(await js(`!!document.querySelector('#qgRpsBtns [data-rps="3"]')`), '要有三个手势按钮');
    await js(`document.querySelector('#qgRpsBtns [data-rps="3"]').click()`);
    await wait(300);
    const rps = calls.filter((c) => c.a === 'game-input').pop();
    assert.equal(rps.q.action, 'rps-choice');
    assert.equal(rps.q.arg.choice, 3);

    /* 6. 你画我猜：画的人有工具栏，落笔发笔迹 */
    session = {
      gid: 'g-test-3', kind: 'draw', hostFp: SELF, phase: 'playing', round: 1, rounds: 4,
      spectators: 2, private: { word: '猫' },
      state: { phase: 'draw', perPerson: 2, turn: 0, total: 4, drawerFp: SELF, wordLen: 1, hint: '',
        guessed: [], scores: { [SELF]: 0, [PEER]: 0 }, lastCorrect: null, answer: '',
        deadline: Date.now() + 60000, nextAt: 0,
        guesses: [{ fp: PEER, text: '鸟' }] }
    };
    snapshot = [{ sid: 'snap-1', fp: PEER, c: 1, w: 2, pts: [[100, 100], [500, 500]] }];
    await wait(1000);
    assert.ok((await js(`document.getElementById('qgWord').textContent`)).includes('猫'), '画的人要看到词');
    assert.equal(await js(`document.getElementById('qgTools').hidden`), false, '画的人要有工具栏');
    assert.ok((await js(`document.getElementById('qgGuesses').textContent`)).includes('鸟'), '要显示猜错列表');
    assert.ok((await js(`document.getElementById('qgDrawFoot').textContent`)).includes('观战 2'), '要显示观战人数');
    const pix = await js(`(()=>{const c=document.getElementById('qgDraw');const x=c.getContext('2d').getImageData(240,180,1,1).data;return [x[0],x[1],x[2]];})()`);
    assert.ok(pix[0] < 250 || pix[1] < 250 || pix[2] < 250, '快照笔迹要画到画布上');
    const strokeBefore = calls.filter((c) => c.a === 'game-stroke').length;
    await js(`(()=>{const c=document.getElementById('qgDraw');const r=c.getBoundingClientRect();
      const mk=(t,x,y)=>new PointerEvent(t,{bubbles:true,pointerId:1,clientX:r.left+x,clientY:r.top+y});
      c.dispatchEvent(mk('pointerdown',40,40));
      c.dispatchEvent(mk('pointermove',80,70));
      c.dispatchEvent(mk('pointerup',100,90));})()`);
    await wait(500);
    const strokes = calls.filter((c) => c.a === 'game-stroke');
    assert.ok(strokes.length > strokeBefore, '落笔要发 game-stroke');
    assert.equal(strokes[strokes.length - 1].q.op, 'add');

    console.log('PASS game UI: lobby / invite / gomoku / rps / draw / snapshot / guesses / spectators');
    w.destroy();
    app.exit(0);
  } catch (e) {
    console.error(e && e.stack || e);
    if (w) w.destroy();
    app.exit(1);
  }
});
