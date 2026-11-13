'use strict';
const test = require('node:test');
const assert = require('node:assert');
const S = require('../study-session');

const HOST = 'A'.repeat(22);
const SELF = 'B'.repeat(22);
const PEER = 'C'.repeat(22);
const T0 = 1750000000000;

function make(opts) {
  return S.create(Object.assign({
    sid: 'sid-test-1', hostFp: HOST, hostNick: '小星', selfFp: HOST,
    mode: [25, 5], rounds: 2, now: T0
  }, opts));
}

test('创建：host 自动进成员表，起步是 25 分钟专注', () => {
  const s = make();
  assert.equal(s.phase, S.FOCUS);
  assert.equal(s.round, 1);
  assert.equal(s.members.length, 1);
  assert.equal(s.members[0].fp, HOST);
  assert.equal(S.remaining(s, T0), 25 * 60 * 1000);
});

test('到点推进：focus → break，并报告这一轮走完', () => {
  const s = make();
  const r = S.tick(s, T0 + 25 * 60 * 1000);
  assert.equal(r.changed, true);
  assert.equal(r.completedRound, 1);
  assert.equal(s.phase, S.BREAK);
  assert.equal(S.remaining(s, T0 + 25 * 60 * 1000), 5 * 60 * 1000);
});

test('暂停冻结剩余时间，恢复后继续走', () => {
  const s = make();
  assert.equal(S.pause(s, T0 + 10 * 60 * 1000), true);
  assert.equal(s.phase, S.PAUSED);
  assert.equal(S.remaining(s, T0 + 10 * 60 * 1000), 15 * 60 * 1000);
  // 暂停期间过了一小时也不掉时间
  assert.equal(S.remaining(s, T0 + 70 * 60 * 1000), 15 * 60 * 1000);
  assert.equal(S.resume(s, T0 + 70 * 60 * 1000), true);
  assert.equal(s.phase, S.FOCUS);
  assert.equal(S.remaining(s, T0 + 75 * 60 * 1000), 10 * 60 * 1000);
});

test('两轮跑完进入 done，不再自动开新轮', () => {
  const s = make({ rounds: 1 });
  const at = T0 + 25 * 60 * 1000;
  S.tick(s, at);
  const r = S.tick(s, at + 5 * 60 * 1000);
  assert.equal(r.ended, true);
  assert.equal(s.phase, S.DONE);
  assert.equal(S.remaining(s, at + 60 * 60 * 1000), 0);
  // done 之后 tick 不再改变任何东西
  const after = S.tick(s, at + 120 * 60 * 1000);
  assert.equal(after.changed, false);
});

test('host 离线：当前轮走完，但下一轮不自动开始', () => {
  const s = make({ rounds: 4 });
  s.hostOnline = false;
  S.tick(s, T0 + 25 * 60 * 1000);       // 进入休息
  const r = S.tick(s, T0 + 30 * 60 * 1000);
  assert.equal(r.ended, true);
  assert.equal(s.phase, S.DONE);
  assert.equal(s.round, 1);
});

test('中途加入：从 host 的 remain 对齐，不从头开始', () => {
  const host = make();
  host.remainMs = 18 * 60 * 1000;
  host.baseAt = T0;
  const wire = S.toWire(host, T0);
  const guest = S.applyState(null, wire, T0, SELF, 0);
  assert.equal(guest.sid, host.sid);
  assert.equal(S.remaining(guest, T0), 18 * 60 * 1000);
  assert.equal(guest.selfFp, SELF);
  assert.equal(S.view(guest, T0).joined, false);   // 还不在 members 里
});

test('加入后 view.joined 为 true；成员去重且有上限', () => {
  const s = make();
  assert.equal(S.addMember(s, SELF, '阿满', T0), true);
  assert.equal(S.addMember(s, SELF, '阿满', T0), false);
  assert.equal(S.view(s, T0).joined, true);
  for (let i = 0; i < 20; i++) {
    S.addMember(s, 'D' + String(i).padStart(2, '0') + 'x'.repeat(19), 'p' + i, T0);
  }
  assert.equal(s.members.length, S.LIMITS.maxMembers);
});

test('校准：host 的 remain 覆盖本地漂移', () => {
  const s = make();
  const wire = {
    s: 'state', sid: s.sid, host: HOST, mode: [25, 5], rounds: 2, round: 1,
    phase: 'focus', remain: 20 * 60 * 1000, members: [[HOST, '小星']], auto: true, at: T0
  };
  S.applyState(s, wire, T0 + 5 * 60 * 1000, HOST, 0);
  assert.equal(S.remaining(s, T0 + 5 * 60 * 1000), 20 * 60 * 1000);
});

test('不同 host 的 state 不会覆盖已有会话', () => {
  const s = make();
  const wire = {
    s: 'state', sid: s.sid, host: SELF, mode: [50, 10], rounds: 1, round: 1,
    phase: 'focus', remain: 1000, members: [[SELF, '冒充']], auto: true, at: T0
  };
  const out = S.applyState(s, wire, T0, HOST, 0);
  assert.equal(out.hostFp, HOST);
  assert.equal(S.remaining(out, T0), 25 * 60 * 1000);
});

test('skip 会推进阶段，但不把这一轮当成完成证据', () => {
  const s = make();
  const r = S.skip(s, T0 + 60 * 1000);
  assert.equal(s.phase, S.BREAK);
  assert.equal(r.completedRound, 0);
});

test('载荷清洗：拒绝坏 sid、越界数值，钳住 super-long nick', () => {
  assert.equal(S.sanitizeWire(null), null);
  assert.equal(S.sanitizeWire({ s: 'state', sid: 'x', host: HOST }), null);
  const ok = S.sanitizeWire({
    s: 'state', sid: 'abcdef12', host: HOST, mode: [999, 0], rounds: 99, round: 5,
    phase: 'focus', remain: 999999999, members: [[PEER, 'x'.repeat(80)]], auto: true, at: T0
  });
  assert.equal(ok.mode.focus, S.LIMITS.maxFocus);
  assert.equal(ok.mode.break, S.LIMITS.minBreak);
  assert.equal(ok.rounds, S.LIMITS.maxRounds);
  assert.equal(ok.round, 5);
  assert.equal(ok.remain, S.LIMITS.maxFocus * S.MIN);
  assert.equal(ok.members[0].nick.length, 24);
});

test('toWire → sanitizeWire 往返保持关键字段', () => {
  const s = make();
  S.addMember(s, SELF, '阿满', T0);
  const w = S.toWire(s, T0 + 3 * 60 * 1000);
  const back = S.sanitizeWire(w);
  assert.equal(back.sid, s.sid);
  assert.equal(back.host, HOST);
  assert.equal(back.rounds, s.rounds);
  assert.equal(back.remain, 22 * 60 * 1000);
  assert.equal(back.members.length, 2);
});

/* ---------------- M1 深化：有效参与 ---------------- */

function two(now) {
  return S.create({
    sid: 'sid-two-1', hostFp: HOST, selfFp: HOST, now: now || T0,
    mode: [25, 5], rounds: 1,
    members: [[PEER, '阿满']]
  });
}

test('有效参与：两人都满一轮才算完成，加入太晚只记自己', () => {
  const s = two(T0);
  S.track(s, T0 + 25 * 60 * 1000, new Set([PEER]));
  const r = S.tick(s, T0 + 25 * 60 * 1000);
  assert.equal(r.completedRound, 1);
  assert.deepEqual(r.valid, [HOST, PEER]);
  assert.equal(s.members[0].roundsDone, 1);
  assert.equal(s.members[1].roundsDone, 1);

  const late = S.create({
    sid: 'sid-late-1', hostFp: HOST, selfFp: HOST, now: T0,
    mode: [25, 5], rounds: 1
  });
  S.addMember(late, PEER, '阿满', T0 + 20 * 60 * 1000);
  S.track(late, T0 + 25 * 60 * 1000, new Set([PEER]));
  const r2 = S.tick(late, T0 + 25 * 60 * 1000);
  assert.deepEqual(r2.valid, [HOST], '后 5 分钟加入不算完成');
  assert.equal(late.members[0].roundsDone, 1);
  assert.equal(late.members[1].roundsDone, 0);
});

test('配对重叠不足：各自 80% 也不记双人', () => {
  const s = two(T0);
  const MIN = 60 * 1000;
  s.members[0].segs = [[T0, T0 + 20 * MIN]];
  s.members[0].activeMs = 20 * MIN;
  s.members[1].segs = [[T0 + 5 * MIN, T0 + 25 * MIN]];
  s.members[1].activeMs = 20 * MIN;
  const done = S.completeFocus(s, T0 + 25 * MIN);
  assert.deepEqual(done.valid, [HOST, PEER], '个人都达到 80%');
  assert.equal(done.pairMask, 0, '重叠只有 15 分钟，不够 20 分钟');
  assert.deepEqual(S.validPeersFor(s, HOST), []);
});

test('5 分钟轮需要完整参与', () => {
  const s = S.create({
    sid: 'sid-five-1', hostFp: HOST, selfFp: HOST, now: T0,
    mode: [5, 1], rounds: 1, members: [[PEER, '阿满']]
  });
  S.track(s, T0 + 5 * 60 * 1000 - 5000, new Set([PEER]));
  assert.deepEqual(S.completeFocus(s, T0 + 5 * 60 * 1000).valid, [], '差 5 秒不算完整');
  const ok = S.create({
    sid: 'sid-five-2', hostFp: HOST, selfFp: HOST, now: T0,
    mode: [5, 1], rounds: 1, members: [[PEER, '阿满']]
  });
  S.track(ok, T0 + 5 * 60 * 1000, new Set([PEER]));
  assert.deepEqual(S.completeFocus(ok, T0 + 5 * 60 * 1000).valid, [HOST, PEER]);
});

test('掉线保留 120 秒席位，期间不累计有效时长', () => {
  const s = two(T0);
  S.track(s, T0 + 10 * 1000, new Set([PEER]));
  assert.equal(s.members[1].activeMs, 10 * 1000);
  S.markPresence(s, new Set(), T0 + 10 * 1000);
  assert.equal(s.members[1].online, false);
  assert.equal(s.members[1].leftAt, T0 + 10 * 1000);
  S.track(s, T0 + 60 * 1000, new Set());
  assert.equal(s.members[1].activeMs, 10 * 1000, '离线期间不再增加');
  assert.equal(S.expireSeats(s, T0 + 60 * 1000), 0, '还没到 120 秒');
  assert.equal(S.expireSeats(s, T0 + 10 * 1000 + 121 * 1000), 1, '超时清席位');
  assert.equal(s.members.length, 1);
});

test('state 载荷携带参与度、完成位图与 revision', () => {
  const s = two(T0);
  S.track(s, T0 + 25 * 60 * 1000, new Set([PEER]));
  S.tick(s, T0 + 25 * 60 * 1000);
  const w = S.toWire(s, T0 + 25 * 60 * 1000);
  assert.equal(w.rev, 1);
  assert.equal(w.doneRound, 1);
  assert.equal(w.valid, 3);
  assert.equal(w.pairs, '1');
  assert.equal(w.members[0].length, 7);
  assert.ok(w.members[0][4] >= 25 * 60 * 1000 - 1000);
  const back = S.sanitizeWire(w);
  assert.equal(back.doneRound, 1);
  assert.equal(back.valid, 3);
  assert.equal(back.pairs, 1);
  assert.equal(back.members[1].online, true);
});
