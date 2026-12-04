/* 联机服务层 · 异常与并发
   ------------------------------------------------------------
   不起 Electron、不连 WebRTC，用假总线把 StudyService /
   GameService / SparkService / BondService 接起来，专门打：
   伪造来源、旧帧、重复包、满员、掉线、换房、发送失败、异常时间戳。
   跑法：node --test tests/peer-services.edge.test.js
*/
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { StudyService } = require('../peer-study');
const { GameService } = require('../peer-game');
const { SparkService } = require('../peer-spark');
const { BondService } = require('../peer-bond');
const BC = require('../bond-calc');
const S = require('../study-session');
const SPC = require('../spark-calc');

const A = 'A'.repeat(22);
const B = 'B'.repeat(22);
const Cc = 'C'.repeat(22);
const T0 = 1750000000000;
const DAY = 24 * 60 * 60 * 1000;

function studyRig(opts) {
  const o = opts || {};
  const box = {
    now: T0,
    sent: [],
    throws: false,
    rounds: [],
    room: o.room || { joined: true, roomId: 'room-study', peers: [{ fp: B, nick: '阿满' }] }
  };
  const svc = new StudyService({
    clock: () => box.now,
    getSelf: () => ({ fp: o.self !== undefined ? o.self : A, nick: o.nick || '小星' }),
    getRoom: () => box.room,
    send: (p) => { if (box.throws) throw new Error('boom'); box.sent.push(p); return true; },
    onRound: (info) => box.rounds.push(info),
    log: () => {}
  });
  svc.dispose();
  return { box, svc };
}

/* ---------------- 自习室 ---------------- */

test('自习室：不在房间/没朋友/没身份/已在局中都拒绝发起', () => {
  assert.equal(studyRig({ room: { joined: false, roomId: '', peers: [] } }).svc.create({}).reason, 'not-in-room');
  assert.equal(studyRig({ room: { joined: true, roomId: 'r', peers: [] } }).svc.create({}).reason, 'no-friend');
  assert.equal(studyRig({ self: '', room: { joined: true, roomId: 'r', peers: [{ fp: B }] } }).svc.create({}).reason, 'no-identity');
  const { svc } = studyRig();
  assert.equal(svc.create({ mode: [25, 5], rounds: 2 }).ok, true);
  assert.equal(svc.create({ mode: [25, 5], rounds: 2 }).reason, 'busy');
});

test('自习室：伪造来源与旧 revision 都被挡住', () => {
  const { svc } = studyRig({ self: B });
  const base = {
    s: 'state', sid: 'sid-edge-9', host: A, rev: 5, mode: [25, 5], rounds: 2,
    round: 1, phase: 'focus', remain: 1000, members: [[A, '小星'], [B, '阿满']], at: T0
  };
  assert.equal(svc.onRemote(base, Cc).reason, 'not-authority', '冒充 host');
  assert.equal(svc.onRemote(base, A).ok, true);
  assert.equal(svc.status().view.rev, 5);
  assert.equal(svc.onRemote(Object.assign({}, base, { rev: 4, round: 2 }), A).reason, 'stale-rev');
  assert.equal(svc.status().view.round, 1);
});

test('自习室：两人同时发起，指纹大的一方让位，不会出现两份会话', () => {
  const small = studyRig({ self: A, room: { joined: true, roomId: 'r', peers: [{ fp: B, nick: '阿满' }] } });
  const big = studyRig({ self: B, room: { joined: true, roomId: 'r', peers: [{ fp: A, nick: '小星' }] } });
  small.svc.create({ mode: [25, 5], rounds: 2 });
  big.svc.create({ mode: [25, 5], rounds: 2 });
  const aWire = small.box.sent[small.box.sent.length - 1];
  const bWire = big.box.sent[big.box.sent.length - 1];

  assert.equal(big.svc.onRemote(aWire, A).ok, true, 'B 只有自己，应该让位');
  assert.equal(big.svc.session.sid, aWire.sid);
  assert.equal(small.svc.onRemote(bWire, B).reason, 'other-session', 'A 保留自己的会话');
  assert.equal(small.svc.session.sid, aWire.sid);
});

test('自习室：已经有人加入的会话不让位', () => {
  const { box, svc } = studyRig();
  svc.create({ mode: [25, 5], rounds: 2 });
  svc.onRemote({ s: 'join', sid: svc.session.sid, nick: '阿满' }, B);
  assert.equal(svc.session.members.length, 2);
  const other = {
    s: 'state', sid: 'sid-other-2', host: Cc, rev: 1, mode: [25, 5], rounds: 2,
    round: 1, phase: 'focus', remain: 1000, members: [[Cc, '豆豆']], at: T0
  };
  assert.equal(svc.onRemote(other, Cc).reason, 'other-session');
  assert.equal(svc.session.sid !== 'sid-other-2', true);
});

test('自习室：满 8 人后第 9 个 join 明确回绝', () => {
  const { svc } = studyRig();
  svc.create({ mode: [25, 5], rounds: 2 });
  for (let i = 1; i <= 7; i++) {
    assert.equal(svc.onRemote({ s: 'join', sid: svc.session.sid, nick: 'p' + i }, 'F' + i + 'x'.repeat(20)).ok, true);
  }
  assert.equal(svc.session.members.length, 8);
  assert.equal(svc.onRemote({ s: 'join', sid: svc.session.sid, nick: '第九人' }, 'G' + 'x'.repeat(21)).reason, 'full');
  assert.equal(svc.session.members.length, 8);
});

test('自习室：广播失败不崩，仍保留会话', () => {
  const { box, svc } = studyRig();
  box.throws = true;
  assert.equal(svc.create({ mode: [25, 5], rounds: 2 }).ok, true);
  assert.ok(svc.session);
  box.now = T0 + 1000;
  assert.doesNotThrow(() => svc.tick());
  assert.ok(svc.session);
});

test('自习室：换房直接收尾，非 host 不能暂停/跳过/结束', () => {
  const { box, svc } = studyRig();
  svc.create({ mode: [25, 5], rounds: 2 });
  box.room = { joined: true, roomId: 'room-other', peers: [{ fp: B }] };
  svc.tick();
  assert.equal(svc.session, null);

  const guest = studyRig({ self: B });
  guest.svc.onRemote({
    s: 'state', sid: 'sid-guest-1', host: A, rev: 1, mode: [25, 5], rounds: 2,
    round: 1, phase: 'focus', remain: 1000, members: [[A, '小星'], [B, '阿满']], at: T0
  }, A);
  assert.equal(guest.svc.pause().reason, 'not-host');
  assert.equal(guest.svc.skip().reason, 'not-host');
  assert.equal(guest.svc.end().reason, 'not-host');
  assert.equal(guest.svc.leave().ok, true, '离席是允许的');
  assert.equal(guest.svc.session, null);
});

test('自习室：host 断开 120 秒后本地收尾并标记取消', () => {
  const { box, svc } = studyRig({ self: B, room: { joined: true, roomId: 'r', peers: [{ fp: A, nick: '小星' }] } });
  svc.onRemote({
    s: 'state', sid: 'sid-gone-1', host: A, rev: 1, mode: [25, 5], rounds: 2,
    round: 1, phase: 'focus', remain: 1500000, members: [[A, '小星'], [B, '阿满']], at: T0
  }, A);
  box.room = { joined: true, roomId: 'r', peers: [] };
  box.now = T0 + 1000;
  svc.tick();
  assert.equal(svc.session.phase, 'focus', '只是标记离线');
  box.now = T0 + 122000;
  svc.tick();
  assert.equal(svc.session.phase, S.DONE);
  assert.equal(svc.session.cancelled, true);
});

test('自习室：status 的 canStart 原因稳定', () => {
  assert.equal(studyRig({ room: { joined: false, peers: [] } }).svc.status().reason, 'not-in-room');
  assert.equal(studyRig({ room: { joined: true, peers: [] } }).svc.status().reason, 'no-friend');
  const { svc } = studyRig();
  assert.equal(svc.status().canStart, true);
  svc.create({});
  assert.equal(svc.status().reason, 'busy');
});

/* ---------------- 小游戏 ---------------- */

function gameRig(self, other, opts) {
  const o = opts || {};
  const box = {
    now: T0,
    sent: [],
    draws: [],
    ends: [],
    room: o.room || { joined: true, roomId: 'room-game', peers: [{ fp: other, nick: '阿满' }] }
  };
  const svc = new GameService({
    clock: () => box.now,
    getSelf: () => ({ fp: self, nick: self === A ? '小星' : '阿满' }),
    getRoom: () => box.room,
    send: (p, to) => { box.sent.push({ p, to }); return true; },
    sendDraw: (p, to) => { box.draws.push({ p, to }); return true; },
    onEnd: (info) => box.ends.push(info),
    log: () => {}
  });
  svc.dispose();
  return { box, svc };
}

function gameLink(a, b) {
  a.svc.send = (p, to) => { if (!to || to === B) b.svc.onRemote(p, A); a.box.sent.push(p); return true; };
  b.svc.send = (p, to) => { if (!to || to === A) a.svc.onRemote(p, B); b.box.sent.push(p); return true; };
  a.svc.sendDraw = (p, to) => { if (!to || to === B) b.svc.onStroke(p, A); a.box.draws.push(p); return true; };
  b.svc.sendDraw = (p, to) => { if (!to || to === A) a.svc.onStroke(p, B); b.box.draws.push(p); return true; };
}

function gameStart(kind) {
  const a = gameRig(A, B);
  const b = gameRig(B, A);
  gameLink(a, b);
  assert.equal(a.svc.inviteGame(kind).ok, true);
  assert.equal(b.svc.acceptInvite(b.svc.status(0).invite.gid).ok, true);
  return { a, b };
}

test('小游戏：非法类型、重复邀请、过期邀请、接受自己的邀请', () => {
  const { box, svc } = gameRig(A, B);
  assert.equal(svc.inviteGame('chess').reason, 'bad-kind');
  assert.equal(svc.inviteGame('draw').ok, true);
  assert.equal(svc.inviteGame('draw').reason, 'busy', '邀请还没过期不能再发');
  box.now = T0 + 31 * 1000;
  assert.equal(svc.status(0).invite, null, '30 秒后邀请过期');
  assert.equal(svc.inviteGame('draw').ok, true);

  const solo = gameRig(A, B);
  solo.svc.inviteGame('draw');
  const gid = solo.svc.status(0).invite.gid;
  assert.equal(solo.svc.acceptInvite(gid).reason, 'own-invite');
  assert.equal(solo.svc.declineInvite('wrong').reason, 'no-invite');
});

test('小游戏：房主忽略 state，非房主的 state 被拒', () => {
  const { a, b } = gameStart('gomoku');
  assert.equal(a.svc.onRemote({
    s: 'state', gid: a.svc.session.gid, kind: 'gomoku', host: A, rev: 1,
    players: [[A, '小星'], [B, '阿满']], state: {}, phase: 'playing', round: 1, rounds: 1, at: T0
  }, A).reason, 'self');   // 自发包先被 self 守卫挡掉（host 正常不会收到自己的 state）
  assert.equal(a.svc.onRemote({
    s: 'state', gid: a.svc.session.gid, kind: 'gomoku', host: B, rev: 1,
    players: [[A, '小星'], [B, '阿满']], state: {}, phase: 'playing', round: 1, rounds: 1, at: T0
  }, B).reason, 'not-authority');
  assert.ok(b.svc.session, '客机还在局里');
});

test('小游戏：旧 rev 的 state 不会把棋盘回退', () => {
  const { a, b } = gameStart('gomoku');
  a.svc.input('gomoku-move', { x: 7, y: 7 });
  const rev = b.svc.session.rev;
  assert.ok(rev >= 2);
  const stale = {
    s: 'state', gid: b.svc.session.gid, kind: 'gomoku', host: A, rev: rev - 1,
    players: [[A, '小星'], [B, '阿满']], phase: 'playing', round: 1, rounds: 1, at: T0,
    state: { board: 'A'.repeat(300), turn: 1, seq: 0, last: [-1, -1], winner: 0, reason: '', deadline: T0, colors: {} }
  };
  const before = b.svc.session.state.seq;
  const r = b.svc.onRemote(stale, A);
  assert.equal(r.stale, true);
  assert.equal(b.svc.session.state.seq, before, '旧帧不能覆盖新棋盘');
});

test('小游戏：重连探针不再抛异常，并补发状态/私有词/快照', () => {
  const { a, b } = gameStart('draw');
  a.svc.input('draw-pick', { index: 0 });
  assert.doesNotThrow(() => a.svc.onRemote({ s: 'sync', gid: 'probe-sync' }, B));
  const payloads = a.box.sent.map((x) => (x && x.p) || x);
  assert.ok(payloads.some((x) => x && x.s === 'state'), '探针要回全量状态');
  /* 画布上有笔迹时，探针还会触发快照分片 */
  a.svc.strokeLocal({ op: 'add', sid: 's1', pts: [[1, 1], [2, 2]] });
  a.box.draws.length = 0;
  a.svc.onRemote({ s: 'sync', gid: 'probe-sync' }, B);
  a.svc._pumpSnapshot(a.box.now);
  assert.ok(a.box.draws.some((x) => (x && x.p ? x.p.op : x.op) === 'snapshot'));
});

test('小游戏：非画画的人不能落笔，清屏只允许画的人和房主', () => {
  const { a, b } = gameStart('draw');
  assert.equal(b.svc.strokeLocal({ op: 'add', sid: 'x', pts: [[1, 1]] }).reason, 'not-drawing', '选词阶段不能落笔');
  a.svc.input('draw-pick', { index: 0 });
  assert.equal(b.svc.strokeLocal({ op: 'add', sid: 'x', pts: [[1, 1]] }).reason, 'not-drawer', '别人画的时候不能落笔');
  assert.equal(a.svc.strokeLocal({ op: 'add', sid: 'x', pts: [[1, 1]] }).ok, true);
  assert.equal(b.svc.onStroke({ op: 'add', sid: 'y', pts: [[1, 1]], gid: a.svc.session.gid }, B).reason, 'not-drawer');
  assert.equal(b.svc.onStroke({ op: 'clear', gid: a.svc.session.gid }, B).reason, 'not-drawer', '猜的人不能清屏');
  assert.equal(a.svc.onStroke({ op: 'clear', gid: a.svc.session.gid }, A).ok, true, '房主可以清屏');
});

test('小游戏：猜词失败不推进，猜中才轮转；画画的人不能猜', () => {
  const { a, b } = gameStart('draw');
  a.svc.input('draw-pick', { index: 0 });
  const word = a.svc.game.word;
  assert.equal(b.svc.input('draw-guess', { text: '不对' }).ok, true);
  assert.equal(a.svc.status().view.state.phase, 'draw');
  assert.equal(a.svc.status().view.guesses.length, 1);
  assert.equal(a.svc.input('draw-guess', { text: word }).reason, 'drawer-cannot-guess');
  assert.equal(b.svc.input('draw-guess', { text: word }).ok, true);
  assert.equal(a.svc.status().view.state.phase, 'result');
});

test('小游戏：只剩一个人时画猜结束，棋类判负，猜拳收尾', () => {
  const draw = gameStart('draw');
  draw.b.svc.leaveGame();
  assert.equal(draw.a.svc.session.phase, 'done');
  assert.equal(draw.a.box.ends.length, 1);

  const gomoku = gameStart('gomoku');
  gomoku.b.svc.leaveGame();
  assert.equal(gomoku.a.svc.session.phase, 'done');
  assert.equal(gomoku.a.svc.game.winner, 1, '离开的人判负');

  const rps = gameStart('rps');
  rps.b.svc.leaveGame();
  assert.equal(rps.a.svc.session.phase, 'done');
});

test('小游戏：掉线 90 秒才处理，画猜只作废当前轮', () => {
  const { a, b } = gameStart('draw');
  a.box.room = { joined: true, roomId: 'room-game', peers: [{ fp: B, nick: '阿满' }, { fp: Cc, nick: '豆豆' }] };
  a.svc.onRemote({ s: 'join', gid: a.svc.session.gid }, Cc);
  assert.equal(a.svc.session.players.length, 3);

  a.box.room = { joined: true, roomId: 'room-game', peers: [{ fp: B, nick: '阿满' }] };
  a.box.now = T0 + 30 * 1000;
  a.svc.tick();
  assert.equal(a.svc.session.players.length, 3, '90 秒内保留席位');
  a.box.now = T0 + 125 * 1000;
  a.svc.tick();
  assert.equal(a.svc.session.players.length, 2);
  assert.equal(a.svc.session.phase, 'playing', '画猜不结束整局');
});

test('小游戏：观战人数与快照只给新加入者', () => {
  const { a, b } = gameStart('draw');
  a.svc.input('draw-pick', { index: 0 });
  a.svc.strokeLocal({ op: 'add', sid: 's1', pts: [[1, 1], [2, 2]] });
  const c = gameRig(Cc, A);
  c.box.room = { joined: true, roomId: 'room-game', peers: [{ fp: A, nick: '小星' }, { fp: B, nick: '阿满' }] };
  a.box.room = { joined: true, roomId: 'room-game', peers: [{ fp: B, nick: '阿满' }, { fp: Cc, nick: '豆豆' }] };
  assert.equal(a.svc.status().view.spectators, 1);
  assert.equal(c.svc.joinGame().reason, 'no-game', '没有会话的人先要收到 state');

  a.svc._broadcast(true);
  const lastSent = a.box.sent[a.box.sent.length - 1];
  const wire = lastSent && lastSent.p ? lastSent.p : lastSent;
  assert.equal(c.svc.onRemote(wire, A).ok, true);
  assert.ok(c.svc.session);
  a.svc.send = (p, to) => { if (!to || to === Cc) c.svc.onRemote(p, A); a.box.sent.push(p); return true; };
  a.svc.sendDraw = (p, to) => { if (!to || to === Cc) c.svc.onStroke(p, A); return true; };
  c.svc.send = (p, to) => { a.svc.onRemote(p, Cc); return true; };
  assert.equal(c.svc.joinGame().ok, true);
  assert.equal(a.svc.status().view.spectators, 0);
  a.svc._startSnapshot(Cc);
  for (let i = 0; i < 6; i++) a.svc._pumpSnapshot(a.box.now);
  assert.ok(c.svc.strokes.length > 0, '新玩家应收到笔迹快照');
});

test('小游戏：非画猜不能中途加入，满 8 人拒绝', () => {
  const g = gameStart('gomoku');
  assert.equal(g.b.svc.joinGame().reason, 'not-draw');

  const { a } = gameStart('draw');
  a.svc.input('draw-pick', { index: 0 });
  const peers = [{ fp: B, nick: '阿满' }];
  for (let i = 1; i <= 6; i++) peers.push({ fp: 'F' + i + 'x'.repeat(20), nick: 'p' + i });
  peers.push({ fp: 'G' + 'x'.repeat(21), nick: '第九人' });
  a.box.room = { joined: true, roomId: 'room-game', peers };
  for (const p of peers.slice(1, -1)) {
    a.svc.onRemote({ s: 'join', gid: a.svc.session.gid }, p.fp);
  }
  assert.equal(a.svc.session.players.length, 8);
  assert.equal(a.svc.onRemote({ s: 'join', gid: a.svc.session.gid }, 'G' + 'x'.repeat(21)).reason, 'full');
});

/* ---------------- 火花 ---------------- */

const SAFE = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from('enc:' + s, 'utf8'),
  decryptString: (b) => b.toString('utf8').slice(4)
};

function sparkRig(opts) {
  const o = opts || {};
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-spark-edge-'));
  const box = {
    now: o.now || T0,
    sent: [],
    notes: [],
    friends: o.friends || [{ fp: B, nick: '阿满', display: '阿满', state: 'accepted', online: true }]
  };
  const svc = new SparkService({
    file: path.join(dir, 'sparks.json'),
    ledgerFile: path.join(dir, 'ledger.json'),
    safe: SAFE,
    identity: { fp: A },
    getFriends: () => ({
      status: () => ({ friends: box.friends }),
      send: (fp, type, data) => { box.sent.push({ fp, type, data }); return true; }
    }),
    getConfig: () => ({ peerSparkRemind: false }),
    clock: () => box.now,
    notify: (t) => box.notes.push(t),
    log: () => {}
  });
  svc.dispose();
  return { box, svc, dir };
}

test('火花：非好友、非法类型、重复事件都不记账', () => {
  const { box, svc } = sparkRig();
  assert.equal(svc.record({ kind: 'msg', peerFp: Cc, sourceId: 'x' }).reason, 'not-friend');
  assert.equal(svc.record({ kind: '乱写', peerFp: B, sourceId: 'x' }).reason, 'bad-kind');
  assert.equal(svc.record({ kind: 'msg', peerFp: B, sourceId: 'dm:1', at: T0 }).added, true);
  const before = svc.detail(B).summary.dayCount;
  assert.equal(svc.record({ kind: 'msg', peerFp: B, sourceId: 'dm:1', at: T0 }).duplicate, true);
  assert.equal(svc.detail(B).summary.dayCount, before);
  assert.equal(box.sent.filter((x) => x.type === 'spark-day').length, 1, '重复事件不再同步');
});

test('火花：对端未来时间戳不能清空账本（回归）', () => {
  const { svc } = sparkRig();
  svc.record({ kind: 'msg', peerFp: B, sourceId: 'dm:old', at: Date.now() - 10 * DAY });
  const before = svc.ledger.events.length;
  assert.ok(before >= 1);
  svc.onMessage(B, { type: 'spark-day', data: { day: SPC.todayUTC(Date.now()) } });
  svc.record({ kind: 'msg', peerFp: B, sourceId: 'dm:future', at: Date.now() + 3650 * DAY });
  assert.ok(svc.ledger.events.length >= before, '历史事件不能被未来时间剪掉');
});

test('火花：冻结最长 7 天，解冻清空，冻结期间不收日期', () => {
  const { box, svc } = sparkRig();
  const far = SPC.addDays(svc.today(), 60);
  svc.onMessage(B, { type: 'spark-freeze', data: { until: far } });
  const row = svc._row(B);
  assert.equal(row.frozenUntil, SPC.addDays(svc.today(), 7));
  assert.equal(row.frozenFrom, svc.today());
  const r = svc.onMessage(B, { type: 'spark-day', data: { day: box.now ? svc.today() : svc.today() } });
  assert.equal(r.added, false, '冻结期不收对方的日期');
  svc.onMessage(B, { type: 'spark-unfreeze', data: {} });
  assert.equal(svc._row(B).frozenUntil, '');
});

test('火花：打开面板就结算冻结日，不用等下一分钟', () => {
  const { box, svc } = sparkRig();
  svc.record({ kind: 'msg', peerFp: B, sourceId: 'dm:freeze1', at: T0 });
  svc.freeze(B, 7);
  box.now = T0 + 3 * DAY;
  const row = svc._row(B);
  assert.equal(row.frozenDays.length, 0, '还没结算');
  const st = svc.status().pairs[0];
  assert.equal(row.frozenDays.length, 3, '今天之前的三天冻结日要补进来');
  assert.equal(st.streak, 3, '冻结日接上第 1 天的火花');
  assert.equal(st.value, 10, '冻结日不增加火花值');
});

test('火花：非好友的同步包一律拒绝', () => {
  const { svc } = sparkRig();
  assert.equal(svc.onMessage(Cc, { type: 'spark-day', data: { day: '2026-11-13' } }).reason, 'not-friend');
  assert.equal(svc.onMessage(B, { type: 'spark-sync', data: { days: ['坏'] } }).ok, true);
  assert.equal(svc.onMessage(B, { type: 'unknown', data: {} }).reason, 'unknown');
});

test('火花：recordAll 跳过自己和重复的人', () => {
  const { svc } = sparkRig();
  const out = svc.recordAll('study', [A, B, B, ''], 'study:1:1');
  assert.equal(out.length, 1);
  assert.equal(out[0].ok, true);
});

test('火花：任务进度在好友被删后仍能算，不抛异常', () => {
  const { box, svc } = sparkRig();
  svc.record({ kind: 'msg', peerFp: B, sourceId: 'dm:t', at: T0 });
  box.friends = [];
  assert.doesNotThrow(() => svc.status());
  const st = svc.taskStatus();
  assert.ok(st.daily.length >= 3);
});

test('火花：重启后从密文恢复天数与任务状态', () => {
  const { box, svc, dir } = sparkRig();
  svc.record({ kind: 'msg', peerFp: B, sourceId: 'dm:p', at: T0 });
  const before = svc.detail(B).summary.dayCount;
  const svc2 = new SparkService({
    file: path.join(dir, 'sparks.json'),
    ledgerFile: path.join(dir, 'ledger.json'),
    safe: SAFE,
    identity: { fp: A },
    getFriends: () => ({ status: () => ({ friends: box.friends }) }),
    getConfig: () => ({ peerSparkRemind: false }),
    clock: () => box.now,
    notify: () => {},
    log: () => {}
  });
  svc2.dispose();
  assert.equal(svc2.detail(B).summary.dayCount, before);
  assert.equal(svc2.status().tasks.daily.find((x) => x.key === 'msg').claimed, true);
});

/* ---------------- 关系 ---------------- */

function bondRig(fp, friends, opts) {
  const o = opts || {};
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-bond-edge-'));
  const box = {
    now: o.now || T0,
    friends: new Map(),
    notes: [],
    wear: o.wear || { outfit: 'sailor', hat: 'none' },
    cfg: {},
    file: path.join(dir, 'bonds.json')
  };
  for (const [id, nick] of (friends || [])) {
    box.friends.set(id, { fp: id, nick: nick || id.slice(0, 2), display: nick || id.slice(0, 2), state: 'accepted', online: true });
  }
  const svc = new BondService({
    file: box.file,
    safe: SAFE,
    identity: { fp },
    getFriends: () => ({ status: () => ({ friends: [...box.friends.values()] }) }),
    getConfig: () => box.cfg,
    saveConfig: (c) => { box.cfg = c; },
    clock: () => box.now,
    notify: (t) => box.notes.push(String(t)),
    getWear: () => box.wear,
    log: () => {}
  });
  svc.dispose();
  return { fp, svc, box };
}

function bondBus(nodes) {
  for (const n of nodes) {
    n.svc._send = (fp, type, data) => {
      const to = nodes.find((x) => x.fp === fp);
      if (to) to.svc.onMessage(n.fp, { type, data });
      return true;
    };
  }
}

test('关系：非好友不能发起，类型非法直接拒绝', () => {
  const a = bondRig(A, [[B, '阿满']]);
  assert.equal(a.svc.offer(Cc, 'cp', {}).reason, 'not-friend');
  assert.equal(a.svc.offer(B, 'lover', {}).reason, 'bad-type');
});

test('关系：重复邀请、过期邀请、自己接受自己的邀请', () => {
  const a = bondRig(A, [[B, '阿满']]);
  const b = bondRig(B, [[A, '小星']]);
  a.svc._send = (fp, type, data) => { b.svc.onMessage(A, { type, data }); return true; };
  b.svc._send = () => true;
  assert.equal(a.svc.offer(B, 'cp', {}).ok, true);
  assert.equal(a.svc.offer(B, 'cp', {}).reason, 'limit', 'cp 只有一个名额，主动邀请先占位');
  const id = a.svc.status().outgoing[0].bondId;
  assert.equal(b.svc.accept(id).ok, true, '接收方可以用同一个 id 同意');
  assert.equal(a.svc.accept(id).reason, 'not-incoming', '发起方没有可同意的来信');

});

test('关系：邀请 7 天后过期，不能补同意', () => {
  const a = bondRig(A, [[B, '阿满']]);
  const b = bondRig(B, [[A, '小星']]);
  a.svc._send = (fp, type, data) => { b.svc.onMessage(A, { type, data }); return true; };
  b.svc._send = () => true;
  a.svc.offer(B, 'cp', {});
  const inv = b.svc.status().incoming[0];
  a.box.now = b.box.now = T0 + 8 * 86400000;
  assert.equal(b.svc.accept(inv.bondId).reason, 'expired');
  assert.equal(a.svc.status().outgoing.length, 1, '发起方还留着一条过期记录等清理');
});

test('关系：伪造摘要的邀请被拒，重复 bondId 只认第一条', () => {
  const a = bondRig(A, [[B, '阿满']]);
  const b = bondRig(B, [[A, '小星']]);
  a.svc._send = (fp, type, data) => { b.svc.onMessage(A, { type, data }); return true; };
  const id = BC.newBondId();
  const pk = BC.pairKey(A, B);
  const bad = { k: 'offer', bondId: id, type: 'cp', since: T0, generation: 1, digest: 'f'.repeat(32), nickname: '', anniversary: '11-14' };
  assert.equal(b.svc._onOffer(A, bad).reason, 'bad-digest');

  const good = Object.assign({}, bad, { digest: BC.commitDigest(id, 'cp', pk, 1) });
  assert.equal(b.svc._onOffer(A, good).ok, true);
  assert.equal(b.svc._onOffer(A, good).duplicate, true);
  assert.equal(b.svc.status().incoming.length, 1);
});

test('关系：四步事务完成后两个人的状态一致', () => {
  const a = bondRig(A, [[B, '阿满']]);
  const b = bondRig(B, [[A, '小星']]);
  bondBus([a, b]);
  assert.equal(a.svc.offer(B, 'cp', { nickname: '满满' }).ok, true);
  const id = a.svc.status().outgoing[0].bondId;
  assert.equal(b.svc.accept(id).ok, true);
  assert.equal(a.svc.status().bonds.length, 1);
  assert.equal(b.svc.status().bonds.length, 1);
  assert.equal(a.svc.status().bonds[0].state, 'active');
  assert.equal(b.svc.status().bonds[0].state, 'active');
  assert.ok(a.box.notes.some((x) => x.includes('关系已建立')));
});

test('关系：解除后旧 commit 不能复活，墓碑挡住旧 bondId', () => {
  const a = bondRig(A, [[B, '阿满']]);
  const b = bondRig(B, [[A, '小星']]);
  bondBus([a, b]);
  a.svc.offer(B, 'cp', {});
  const id = a.svc.status().outgoing[0].bondId;
  b.svc.accept(id);
  assert.equal(a.svc.end(id, '结束').ok, true);
  assert.equal(a.svc.status().bonds.length, 0);
  assert.equal(b.svc.status().bonds.length, 0);
  assert.equal(b.svc._onCommit(A, { k: 'commit', bondId: id, digest: '' }).ok, false, '已解除不能再推进');
  b.box.now = T0 + 31 * DAY;
  b.svc.tick();
  assert.equal(b.svc._find(id), null, '30 天后清掉详情');
  assert.equal(b.svc._onOffer(A, {
    k: 'offer', bondId: id, type: 'cp', since: T0, generation: 2,
    digest: BC.commitDigest(id, 'cp', BC.pairKey(A, B), 2), nickname: '', anniversary: '11-14'
  }).reason, 'stale', '墓碑挡住旧 bondId');
});

test('关系：收到的邀请不占额度（回归）', () => {
  const b = bondRig(B, [[A, '小星'], [Cc, '豆豆']]);
  const id = BC.newBondId();
  b.svc._onOffer(A, {
    k: 'offer', bondId: id, type: 'cp', since: T0, generation: 1,
    digest: BC.commitDigest(id, 'cp', BC.pairKey(B, A), 1), nickname: '', anniversary: '11-14'
  });
  assert.equal(b.svc.status().incoming.length, 1);
  assert.equal(b.svc.status().limits.cp.used, 0, '待回应的邀请不占名额');
  assert.equal(b.svc.status().limits.cp.incoming, 1);
  assert.equal(b.svc.offer(Cc, 'cp', {}).ok, true, '仍然可以主动邀请别人');
});

test('关系：同一个人只能有一段；跨类型也算已绑定', () => {
  const a = bondRig(A, [[B, '阿满']]);
  const b = bondRig(B, [[A, '小星']]);
  bondBus([a, b]);
  a.svc.offer(B, 'best', {});
  b.svc.accept(a.svc.status().outgoing[0].bondId);
  assert.equal(a.svc.offer(B, 'cp', {}).reason, 'already-bound');
});

test('关系：亲密度日上限、去重、升级提示', () => {
  const a = bondRig(A, [[B, '阿满']]);
  const b = bondRig(B, [[A, '小星']]);
  bondBus([a, b]);
  a.svc.offer(B, 'cp', {});
  b.svc.accept(a.svc.status().outgoing[0].bondId);
  const id = a.svc.status().bonds[0].bondId;
  for (let i = 0; i < 20; i++) a.svc.note('study', [B], 'study:0:' + i);
  assert.equal(a.svc.detail(id).bond.intimacy, BC.DAILY_CAP, '一天最多 50');
  assert.equal(a.svc.note('study', [B], 'study:0:0').touched, false, '同一 sourceId 不重复加');
  a.box.now = T0 + DAY;
  a.svc.note('study', [B], 'study:1');
  assert.equal(a.svc.detail(id).bond.intimacy, BC.DAILY_CAP + 5, '跨日重置额度');
  for (let d = 2; d <= 30; d++) {
    a.box.now = T0 + d * DAY;
    a.svc.note('study', [B], 'study:' + d);
  }
  assert.equal(a.svc.detail(id).bond.intimacy, 200);
  assert.ok(a.box.notes.some((x) => x.includes('亲密度升到 Lv2')), '到 200 要提示升级');
});

test('关系：称呼 6 字素、纪念日校验、同款关闭时清掉对方穿搭', () => {
  const a = bondRig(A, [[B, '阿满']]);
  const b = bondRig(B, [[A, '小星']]);
  bondBus([a, b]);
  a.svc.offer(B, 'cp', {});
  b.svc.accept(a.svc.status().outgoing[0].bondId);
  const id = a.svc.status().bonds[0].bondId;
  assert.equal(a.svc.setNickname(id, '一二三四五六七八').nickname, '一二三四五六');
  assert.equal(a.svc.setAnniversary(id, '02-30').ok, false);
  assert.equal(a.svc.setAnniversary(id, '02-29').ok, true);
  a.svc.setShareWear(id, true);
  assert.ok(a.svc.detail(id).bond.shareWear);
  a.svc.setShareWear(id, false);
  assert.equal(a.svc.detail(id).bond.sameOutfit, false);
  assert.equal(a.svc._find(id).peerWear, null);
});

test('关系：好友被删除时关系变 ended 并留墓碑', () => {
  const a = bondRig(A, [[B, '阿满']]);
  const b = bondRig(B, [[A, '小星']]);
  bondBus([a, b]);
  a.svc.offer(B, 'cp', {});
  b.svc.accept(a.svc.status().outgoing[0].bondId);
  a.svc.onFriendRemoved(B);
  assert.equal(a.svc.status().bonds.length, 0);
  assert.equal(a.svc.tombstones.length, 1);
  assert.equal(a.svc.bonds[0].state, 'ended', '不静默消失');
});

test('关系：重启后关系与称呼都还在', () => {
  const a = bondRig(A, [[B, '阿满']]);
  const b = bondRig(B, [[A, '小星']]);
  bondBus([a, b]);
  a.svc.offer(B, 'cp', { nickname: '满满' });
  b.svc.accept(a.svc.status().outgoing[0].bondId);
  const id = a.svc.status().bonds[0].bondId;
  a.svc.setNickname(id, '小满');
  const svc2 = new BondService({
    file: a.box.file,
    safe: SAFE,
    identity: { fp: A },
    getFriends: () => ({ status: () => ({ friends: [...a.box.friends.values()] }) }),
    getConfig: () => ({}),
    clock: () => a.box.now,
    notify: () => {},
    getWear: () => a.box.wear,
    log: () => {}
  });
  svc2.dispose();
  assert.equal(svc2.status().bonds.length, 1);
  assert.equal(svc2.status().bonds[0].nickname, '小满');
});

/* ---------------- 房间状态的一帧延迟 ---------------- */
/* 面板上的 joined 来自渲染层快照，偶尔会比 peers 晚一帧；
   只认 joined 会把「人明明在房里」判成没进房，直接弹出「先加入房间」。 */

test('自习室：joined 还没同步但 peers 已在，仍算在房间里', () => {
  const { svc } = studyRig({ room: { joined: false, roomId: 'r', peers: [{ fp: B, nick: '阿满' }] } });
  const st = svc.status();
  assert.equal(st.room.joined, true, '有同房的人就该算在房里');
  assert.equal(st.canStart, true);
  assert.equal(svc.create({}).ok, true, 'create 也要认 peers');
});

test('自习室：真的不在房间时不装懂', () => {
  const { svc } = studyRig({ room: { joined: false, roomId: '', peers: [] } });
  assert.equal(svc.status().room.joined, false);
  assert.equal(svc.status().canStart, false);
  assert.equal(svc.create({}).reason, 'not-in-room');
});

test('小游戏：joined 晚一帧也能发起；邀请过期后 canInvite 恢复', () => {
  const { svc, box } = gameRig(A, B, { room: { joined: false, roomId: 'r', peers: [{ fp: B, nick: '阿满' }] } });
  assert.equal(svc.status().room.joined, true);
  assert.equal(svc.status().canInvite, true);
  assert.equal(svc.inviteGame('rps').ok, true);
  assert.equal(svc.status().canInvite, false, '邀请还挂着时不能再发');
  box.now += 31 * 1000;
  /* 过了 30 秒邀请自动失效：不能因为一个过期对象把入口永久关掉 */
  assert.equal(svc.status().canInvite, true);
  assert.equal(svc.inviteGame('gomoku').ok, true);
});

test('状态查询永不抛：内部数据坏掉也要给可解释的 reason', () => {
  const g = gameRig(A, B);
  g.svc.session = { players: null };
  const gr = g.svc.status();
  assert.equal(gr.ok, false);
  assert.equal(gr.reason, 'status-fail');

  const s = studyRig();
  s.svc.getRoom = () => { throw new Error('boom'); };
  const sr = s.svc.status();
  assert.equal(sr.ok, false);
  assert.equal(sr.reason, 'status-fail');
});
