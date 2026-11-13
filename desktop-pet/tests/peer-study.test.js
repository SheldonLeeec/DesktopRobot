'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { StudyService } = require('../peer-study');
const S = require('../study-session');

const HOST = 'A'.repeat(22);
const PEER = 'B'.repeat(22);
const T0 = 1750000000000;

function rig(opts) {
  const o = opts || {};
  const box = { now: T0, sent: [], rounds: [], room: { joined: true, roomId: 'room-1', peers: [{ fp: PEER, nick: '阿满' }] } };
  const svc = new StudyService({
    clock: () => box.now,
    getSelf: () => ({ fp: o.self || HOST, nick: o.nick || '小星' }),
    getRoom: () => box.room,
    send: (p) => { box.sent.push(p); return true; },
    onRound: (info) => box.rounds.push(info),
    log: () => {}
  });
  svc.dispose();   // 单测里手动 tick，不需要真定时器
  return { box, svc };
}

test('建房：有房间有同伴才能开；开完立刻广播 state', () => {
  const { box, svc } = rig();
  const r = svc.create({ mode: [25, 5], rounds: 2 });
  assert.equal(r.ok, true);
  assert.equal(r.view.isHost, true);
  assert.equal(r.view.joined, true);
  assert.equal(box.sent.length, 1);
  assert.equal(box.sent[0].s, 'state');
  assert.equal(box.sent[0].host, HOST);
  assert.equal(box.sent[0].members.length, 1);
});

test('没进房 / 房间只有自己：拒绝并说明原因', () => {
  const { box, svc } = rig();
  box.room = { joined: false, roomId: '', peers: [] };
  assert.equal(svc.create({}).ok, false);
  assert.equal(svc.create({}).reason, 'not-in-room');
  box.room = { joined: true, roomId: 'r', peers: [] };
  assert.equal(svc.create({}).reason, 'no-friend');
});

test('非 host 收到 state 会接管，并把自己标成未加入', () => {
  const { box, svc } = rig({ self: PEER, nick: '阿满' });
  const host = new StudyService({
    clock: () => T0,
    getSelf: () => ({ fp: HOST, nick: '小星' }),
    getRoom: () => ({ joined: true, roomId: 'room-1', peers: [{ fp: PEER, nick: '阿满' }] }),
    send: () => true
  });
  host.dispose();
  host.create({ mode: [25, 5], rounds: 2 });
  const wire = S.toWire(host.session, T0);
  const r = svc.onRemote(wire, HOST);
  assert.equal(r.ok, true);
  assert.equal(svc.status().view.sid, wire.sid);
  assert.equal(svc.status().view.isHost, false);
  assert.equal(svc.status().view.joined, false);
  assert.equal(svc.status().view.remainMs, 25 * 60 * 1000);
});

test('非 host 的 state 被拒；join 只能由 host 处理', () => {
  const { box, svc } = rig({ self: PEER });
  const wire = {
    s: 'state', sid: 'sid-host-1', host: HOST, mode: [25, 5], rounds: 4, round: 1,
    phase: 'focus', remain: 1500000, members: [[HOST, '小星']], auto: true, at: T0
  };
  assert.equal(svc.onRemote(wire, HOST).ok, true);
  // 另一个成员冒充 host 发 state
  /* 自己签发的包不会回到自己，先被 self 守卫挡掉 */
  assert.equal(svc.onRemote(Object.assign({}, wire, { host: PEER }), PEER).reason, 'self');
  // 非 host 收到 join 不处理
  assert.equal(svc.onRemote({ s: 'join', sid: wire.sid, nick: 'x' }, PEER).ok, false);
  assert.equal(box.sent.length, 0);
});

test('host 收到 join：成员表加人并立即广播', () => {
  const { box, svc } = rig();
  svc.create({ mode: [25, 5], rounds: 2 });
  const sid = svc.session.sid;
  box.sent.length = 0;
  const r = svc.onRemote({ s: 'join', sid: sid, nick: '阿满' }, PEER);
  assert.equal(r.ok, true);
  assert.equal(svc.session.members.length, 2);
  assert.equal(box.sent.length, 1);
  assert.equal(box.sent[0].members.length, 2);
});

test('完成一轮：只记一次 onRound，并广播新阶段', () => {
  const { box, svc } = rig();
  svc.create({ mode: [25, 5], rounds: 2 });
  svc.onRemote({ s: 'join', sid: svc.session.sid, nick: '阿满' }, PEER);
  box.sent.length = 0;
  box.now = T0 + 25 * 60 * 1000;
  svc.tick();
  assert.equal(box.rounds.length, 1);
  assert.deepEqual(box.rounds[0].members, [PEER], '只记有效配对');
  assert.equal(box.rounds[0].round, 1);
  assert.equal(box.rounds[0].roundMin, 25);
  assert.equal(svc.session.phase, S.BREAK);
  assert.equal(box.sent.length, 1);
  // 再过一秒不会重复记
  box.now += 1000;
  svc.tick();
  assert.equal(box.rounds.length, 1);
});

test('非 host 不能暂停 / 跳过 / 结束', () => {
  const { svc } = rig({ self: PEER });
  const wire = {
    s: 'state', sid: 'sid-host-1', host: HOST, mode: [25, 5], rounds: 4, round: 1,
    phase: 'focus', remain: 1500000, members: [[HOST, '小星']], auto: true, at: T0
  };
  svc.onRemote(wire, HOST);
  assert.equal(svc.pause().reason, 'not-host');
  assert.equal(svc.skip().reason, 'not-host');
  assert.equal(svc.end().reason, 'not-host');
});

test('host 离开房间：当前轮走完，下一轮不开始', () => {
  const { box, svc } = rig({ self: PEER });
  const wire = {
    s: 'state', sid: 'sid-host-1', host: HOST, mode: [25, 5], rounds: 4, round: 1,
    phase: 'focus', remain: 1500000, members: [[HOST, '小星'], [PEER, '阿满']], auto: true, at: T0
  };
  svc.onRemote(wire, HOST);
  box.room = { joined: true, roomId: 'room-1', peers: [] };   // host 不见了
  box.now = T0 + 25 * 60 * 1000;
  svc.tick();
  assert.equal(svc.session.phase, S.BREAK);
  box.now = T0 + 30 * 60 * 1000;
  svc.tick();
  assert.equal(svc.session.phase, S.DONE);
});

test('换房会清掉旧会话，不会把计时带到新房', () => {
  const { box, svc } = rig();
  svc.create({ mode: [25, 5], rounds: 2 });
  box.room = { joined: true, roomId: 'room-2', peers: [{ fp: PEER, nick: '阿满' }] };
  svc.tick();
  assert.equal(svc.session, null);
});

test('host 收到 end 只认自己的会话，非 host 的 end 被拒', () => {
  const { box, svc } = rig();
  svc.create({ mode: [25, 5], rounds: 2 });
  const sid = svc.session.sid;
  const r = svc.onRemote({ s: 'end', sid: sid }, PEER);
  assert.equal(r.ok, false);
  assert.notEqual(svc.session, null);
  box.sent.length = 0;
  assert.equal(svc.end('test').ok, true);
  assert.equal(svc.session, null);
  assert.equal(box.sent[0].s, 'end');
});

/* 双端联调：不经过 Electron / WebRTC，只用假总线把两个服务接起来。
   验证的是协议语义（谁广播、谁采纳、join 后成员表是否一致），
   真机 NAT / 中继另算，不能拿这条测试冒充「两实例已连通」。 */
test('双端：发起 → 加入 → 暂停 → 结束', () => {
  const a = rig();
  const b = rig({ self: PEER, nick: '阿满' });
  a.svc.send = (p) => { b.svc.onRemote(p, HOST); return true; };
  b.svc.send = (p) => { a.svc.onRemote(p, PEER); return true; };

  assert.equal(a.svc.create({ mode: [25, 5], rounds: 2 }).ok, true);
  assert.equal(b.svc.status().view.active, true, 'guest 应采纳 host 的 state');
  assert.equal(b.svc.status().view.joined, false, '还没 join');

  b.svc.join();
  assert.equal(b.svc.status().view.joined, true, 'join 后应在成员表里');
  assert.equal(a.svc.status().view.members.length, 2, 'host 成员表要加人');

  a.box.now = b.box.now = T0 + 10 * 60 * 1000;
  assert.equal(a.svc.pause().ok, true);
  const paused = b.svc.status().view;
  assert.equal(paused.phase, S.PAUSED, 'guest 应收到暂停');
  assert.equal(paused.remainMs, 15 * 60 * 1000);

  assert.equal(a.svc.resume().ok, true);
  assert.equal(b.svc.status().view.phase, S.FOCUS);

  assert.equal(a.svc.end('test').ok, true);
  assert.equal(b.svc.session, null, 'host 结束，guest 也要收起');
});

/* ---------------- M1 深化：参与度、席位、revision ---------------- */

test('晚加入的人不进这一轮的火花', () => {
  const { box, svc } = rig();
  svc.create({ mode: [25, 5], rounds: 1 });
  box.now = T0 + 20 * 60 * 1000;
  svc.onRemote({ s: 'join', sid: svc.session.sid, nick: '阿满' }, PEER);
  box.now = T0 + 25 * 60 * 1000;
  svc.tick();
  assert.equal(box.rounds.length, 0, '只参与了 5 分钟，不该记');
  assert.equal(svc.session.members[1].roundsDone, 0);
  assert.equal(svc.session.lastValidCount, 1);
});

test('非 host 看到完成状态，也记自己这一侧，重复 state 不重复记', () => {
  const host = rig();
  host.svc.create({ mode: [25, 5], rounds: 1 });
  host.svc.onRemote({ s: 'join', sid: host.svc.session.sid, nick: '阿满' }, PEER);
  host.box.now = T0 + 25 * 60 * 1000;
  host.svc.tick();
  const wire = host.box.sent[host.box.sent.length - 1];
  assert.equal(wire.doneRound, 1);

  const guest = rig({ self: PEER, nick: '阿满' });
  guest.box.room = { joined: true, roomId: 'room-1', peers: [{ fp: HOST, nick: '小星' }] };
  assert.equal(guest.svc.onRemote(wire, HOST).ok, true);
  assert.equal(guest.box.rounds.length, 1);
  assert.deepEqual(guest.box.rounds[0].members, [HOST]);
  guest.svc.onRemote(wire, HOST);
  assert.equal(guest.box.rounds.length, 1, '同一份 state 不重复记');
});

test('旧 revision 的 state 不能覆盖新状态', () => {
  const { svc } = rig({ self: PEER });
  const base = {
    s: 'state', sid: 'sid-rev-1', host: HOST, rev: 5,
    mode: [25, 5], rounds: 2, round: 1, phase: 'focus',
    remain: 1500000, members: [[HOST, '小星'], [PEER, '阿满']],
    auto: true, at: T0
  };
  assert.equal(svc.onRemote(base, HOST).ok, true);
  assert.equal(svc.status().view.rev, 5);
  const old = Object.assign({}, base, { rev: 4, round: 2, phase: 'break' });
  assert.equal(svc.onRemote(old, HOST).reason, 'stale-rev');
  assert.equal(svc.status().view.round, 1, '没有被旧状态改回去');
});

test('成员掉线保留 120 秒席位，超时才移除', () => {
  const { box, svc } = rig();
  svc.create({ mode: [25, 5], rounds: 2 });
  svc.onRemote({ s: 'join', sid: svc.session.sid, nick: '阿满' }, PEER);
  box.now = T0 + 10 * 1000;
  box.room = { joined: true, roomId: 'room-1', peers: [] };
  svc.tick();
  assert.equal(svc.session.members.length, 2, '席位还在');
  assert.equal(svc.session.members[1].online, false);
  box.now = T0 + 10 * 1000 + 121 * 1000;
  svc.tick();
  assert.equal(svc.session.members.length, 1, '超时清掉');
});

test('host 睡眠：会话暂停，恢复后不把睡眠算成专注', () => {
  const { box, svc } = rig();
  svc.create({ mode: [25, 5], rounds: 2 });
  svc.onRemote({ s: 'join', sid: svc.session.sid, nick: '阿满' }, PEER);
  box.now = T0 + 10 * 60 * 1000;
  svc.tick();
  const before = svc.session.remainMs;

  svc.onSuspend();
  assert.equal(svc.session.phase, S.PAUSED, 'host 睡眠要暂停');
  const frozen = svc.session.remainMs;
  assert.ok(frozen <= before);

  box.now = T0 + 8 * 3600 * 1000;
  svc.onResume();
  assert.equal(svc.session.phase, S.PAUSED, '醒来后仍等人点继续');
  assert.equal(svc.session.remainMs, frozen, '睡眠时间不能吃掉剩余时长');
  assert.equal(svc.session.members[0].activeMs, 10 * 60 * 1000, '睡眠不计入有效专注');

  assert.equal(svc.resume().ok, true);
  assert.equal(svc.session.phase, S.FOCUS);
});

test('普通成员睡眠：醒来发 study-sync 对齐', () => {
  const { box, svc } = rig({ self: PEER });
  const wire = {
    s: 'state', sid: 'sid-sleep-1', host: HOST, rev: 1, mode: [25, 5], rounds: 2, round: 1,
    phase: 'focus', remain: 1500000, members: [[HOST, '小星'], [PEER, '阿满']], auto: true, at: T0
  };
  svc.onRemote(wire, HOST);
  svc.onSuspend();
  box.sent.length = 0;
  svc.onResume();
  assert.ok(box.sent.some((p) => p.s === 'sync'), '醒来要请求 host 状态');
});
