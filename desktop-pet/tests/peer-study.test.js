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
  assert.equal(svc.onRemote(Object.assign({}, wire, { host: PEER }), PEER).reason, 'not-authority');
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
  box.sent.length = 0;
  box.now = T0 + 25 * 60 * 1000;
  svc.tick();
  assert.equal(box.rounds.length, 1);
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
