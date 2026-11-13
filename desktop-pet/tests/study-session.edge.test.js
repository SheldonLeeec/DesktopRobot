/* 自习室纯逻辑 · 边界与异常输入
   ------------------------------------------------------------
   这里只打「正常路径之外」：越界参数、时间跳变、成员进出、
   位图重排、脏载荷、8 人最坏字节数。
   跑法：node --test tests/study-session.edge.test.js
*/
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../study-session');
const P = require('../peer-proto');

const T0 = 1750000000000;
const A = 'A'.repeat(22);
const B = 'B'.repeat(22);
const C = 'C'.repeat(22);
const D = 'D'.repeat(22);

function make(opts) {
  return S.create(Object.assign({
    sid: 'sid-edge-1', hostFp: A, selfFp: A, now: T0, mode: [25, 5], rounds: 2
  }, opts || {}));
}

/* ---------------- 参数钳制 ---------------- */

test('模式与轮数越界全部钳到合法区间', () => {
  assert.deepEqual(S.normMode([1, 999]), { focus: 5, break: 30 });
  assert.deepEqual(S.normMode([-5, -5]), { focus: 5, break: 1 });
  assert.deepEqual(S.normMode([NaN, Infinity]), { focus: 25, break: 5 });
  assert.deepEqual(S.normMode('不是数组'), { focus: 25, break: 5 });
  assert.deepEqual(S.normMode(null), { focus: 25, break: 5 }, 'null 不能变成最小档');
  assert.deepEqual(S.normMode([null, null]), { focus: 25, break: 5 });

  const s = make({ rounds: 99, mode: [0, 0] });
  assert.equal(s.rounds, S.LIMITS.maxRounds);
  assert.equal(s.mode.focus, S.LIMITS.minFocus);
  assert.equal(make({ rounds: -3 }).rounds, 1);
  assert.equal(make({ rounds: 'abc' }).rounds, 4, '非数字用默认值');
});

test('达标线：5 分钟轮要完整，25 分钟轮 80%，120 分钟轮仍有 80%', () => {
  assert.equal(S.focusNeedMs(5), 5 * 60000 - 3000);
  assert.equal(S.focusNeedMs(25), 20 * 60000);
  assert.equal(S.focusNeedMs(120), 96 * 60000);
  assert.equal(S.focusNeedMs(0), S.focusNeedMs(25), '非法值退回默认 25');
});

test('create 缺 sid 或 host 直接失败', () => {
  assert.equal(S.create({ sid: '', hostFp: A }), null);
  assert.equal(S.create({ sid: 'sid-ok-1', hostFp: '太短' }), null);
  assert.equal(S.create({ sid: 'sid-ok-1', hostFp: A, members: [] }).members.length, 1, 'host 自动补进成员表');
});

/* ---------------- 位图 ---------------- */

test('8 人的配对下标唯一且落在 28 位内', () => {
  const set = new Set();
  for (let i = 0; i < 8; i++) {
    for (let j = i + 1; j < 8; j++) set.add(S.pairIndex(8, i, j));
  }
  assert.equal(set.size, 28);
  assert.equal(Math.min(...set), 0);
  assert.equal(Math.max(...set), 27);
  assert.equal(S.popcount(0xfffffff), 28);
  assert.equal(S.pairIndex(8, 5, 2), S.pairIndex(8, 2, 5), '交换次序结果一致');
});

test('成员离开后位图跟着重排，不能把「完成」挂到别人身上', () => {
  const s = make({ members: [[B, '阿满'], [C, '豆豆'], [D, '小禾']] });
  /* A、C、D 完成，B 没完成：valid=0b1110（B 是 1 号位） */
  s.validMask = 0b1101;   // A / C / D，B 没完成
  s.pairMask = (1 << S.pairIndex(4, 0, 2)) | (1 << S.pairIndex(4, 0, 3)) | (1 << S.pairIndex(4, 2, 3));
  s.lastValidCount = 3;
  assert.equal(S.validFps(s).length, 3);

  assert.equal(S.removeMember(s, B), true);
  assert.deepEqual(S.validFps(s), [A, C, D], '三个人的完成状态要跟人走，不是跟下标走');
  assert.deepEqual(S.validPeersFor(s, A).sort(), [C, D].sort(), 'A 和 C、D 的配对仍然有效');
  assert.equal(S.validPeersFor(s, C).length, 2, 'C 这一侧的配对也要重算');
  assert.equal(s.lastValidCount, 3);
});

test('休息阶段新人加入，不改变已有成员的完成状态和配对', () => {
  const s = make({ members: [[B, '阿满']] });
  s.validMask = 0b11;
  s.pairMask = 1 << S.pairIndex(2, 0, 1);
  assert.equal(S.addMember(s, C, '豆豆', T0 + 1000), true);
  assert.deepEqual(S.validFps(s), [A, B], 'C 还没参与，不能被算完成');
  assert.deepEqual(S.validPeersFor(s, A), [B], 'A 的配对仍然只指向 B');
  assert.equal(S.validPeersFor(s, C).length, 0);
});

test('满 8 人后拒绝第 9 人，重复加入不新增', () => {
  const s = make();
  for (let i = 1; i <= 7; i++) assert.equal(S.addMember(s, 'F' + i + 'x'.repeat(20), 'p' + i, T0), true);
  assert.equal(s.members.length, 8);
  assert.equal(S.addMember(s, 'G' + 'x'.repeat(21), '第九人', T0), false);
  assert.equal(S.addMember(s, A, '改名', T0), false, '已在表里的人返回 false 但会更新昵称');
  assert.equal(s.members[0].nick, '改名');
});

/* ---------------- 时间 ---------------- */

test('从 0 开始的会话也能推进（baseAt=0 不等于暂停）', () => {
  const s = make({ now: 0, mode: [5, 1], rounds: 2 });
  assert.equal(S.remaining(s, 0), 5 * 60000);
  const r = S.tick(s, 5 * 60000);
  assert.equal(r.changed, true);
  assert.equal(s.phase, S.BREAK);
});

test('一次 tick 最多推进一个阶段，不会把整局跑完', () => {
  const s = make({ mode: [5, 1], rounds: 3 });
  const r = S.tick(s, T0 + 10 * 60 * 60000);
  assert.equal(r.changed, true);
  assert.equal(s.phase, S.BREAK, '只到休息，不会连跳到结束');
  assert.equal(s.round, 1);
});

test('剩余时间不会变成负数，暂停后停住', () => {
  const s = make();
  assert.equal(S.remaining(s, T0 + 999 * 60000), 0);
  S.pause(s, T0 + 60000);
  assert.equal(S.remaining(s, T0 + 999 * 60000), 24 * 60000);
  assert.equal(S.pause(s, T0 + 60000), false, '重复暂停返回 false');
  assert.equal(S.resume(s, T0 + 120000), true);
  assert.equal(S.remaining(s, T0 + 120000), 24 * 60000);
  assert.equal(S.resume(s, T0 + 120000), false, '不是暂停态时 resume 返回 false');
});

test('休息中暂停，恢复后回到休息而不是专注', () => {
  const s = make({ mode: [5, 1], rounds: 2 });
  S.tick(s, T0 + 5 * 60000);
  assert.equal(s.phase, S.BREAK);
  S.pause(s, T0 + 5 * 60000 + 10000);
  assert.equal(s.pausedPhase, S.BREAK);
  S.resume(s, T0 + 5 * 60000 + 20000);
  assert.equal(s.phase, S.BREAK);
  assert.equal(S.remaining(s, T0 + 5 * 60000 + 20000), 50000);
});

/* ---------------- 专注统计 ---------------- */

test('有效时长按焦点阶段累计，封顶一轮时长', () => {
  const s = make({ mode: [5, 1], rounds: 1, members: [[B, '阿满']] });
  S.track(s, T0 + 60000, new Set([B]));
  assert.equal(s.members[0].activeMs, 60000);
  assert.equal(s.members[1].activeMs, 60000);
  S.track(s, T0 + 10 * 60000, new Set([B]));
  assert.equal(s.members[0].activeMs, 5 * 60000, '不能超过一轮专注');
});

test('暂停和休息阶段不累计，离线成员也不累计', () => {
  const s = make({ mode: [5, 1], rounds: 2, members: [[B, '阿满']] });
  S.track(s, T0 + 30000, new Set([B]));
  S.pause(s, T0 + 30000);
  S.track(s, T0 + 60000, new Set([B]));
  assert.equal(s.members[0].activeMs, 30000, '暂停期间不涨');

  S.resume(s, T0 + 60000);
  S.markPresence(s, new Set(), T0 + 60000);
  S.track(s, T0 + 90000, new Set());
  assert.equal(s.members[1].activeMs, 30000, '离线的人不再累计');
  assert.equal(s.members[0].activeMs, 60000, '在线的人继续累计');
});

test('跳过一轮不算完成，并清掉上一轮的完成位图', () => {
  const s = make({ mode: [5, 1], rounds: 2, members: [[B, '阿满']] });
  S.track(s, T0 + 5 * 60000, new Set([B]));
  const r = S.skip(s, T0 + 5 * 60000);
  assert.equal(r.completedRound, 0);
  assert.equal(s.phase, S.BREAK);
  assert.equal(s.validMask, 0);
  assert.equal(s.pairMask, 0);
  assert.equal(s.lastValidCount, 0);
  assert.equal(s.members[0].roundsDone, 0);
  assert.equal(s.members[1].activeMs, 0, '跳过时清空本轮时长');
});

test('host 永远在线；掉线席位超时才移除，host 永不移除', () => {
  const s = make({ members: [[B, '阿满']] });
  S.markPresence(s, new Set(), T0 + 1000);
  assert.equal(s.members[0].online, true, 'host 不在 live 集合也保持在线');
  assert.equal(s.members[1].online, false);
  assert.equal(S.expireSeats(s, T0 + 122000), 1);
  assert.equal(s.members.length, 1);
  S.markPresence(s, new Set(), T0 + 200000);
  assert.equal(S.expireSeats(s, T0 + 999000), 0, '只剩 host 时没有可移除的');
});

/* ---------------- 脏载荷 ---------------- */

test('sanitizeWire 拒绝非对象、缺字段、非法 sid/host', () => {
  assert.equal(S.sanitizeWire(null), null);
  assert.equal(S.sanitizeWire([]), null);
  assert.equal(S.sanitizeWire('字符串'), null);
  assert.equal(S.sanitizeWire({ s: 'nope', sid: 'sid-ok-1' }), null);
  assert.equal(S.sanitizeWire({ s: 'state', sid: 'x' }), null, 'sid 太短');
  assert.equal(S.sanitizeWire({ s: 'state', sid: 'sid-ok-1' }), null, '缺 host');
  assert.equal(S.sanitizeWire({ s: 'state', sid: 'sid-ok-1', host: '短' }), null);
  assert.equal(S.sanitizeWire({ s: 'join', sid: 'sid-ok-1' }).s, 'join');
});

test('sanitizeWire 把 state 的所有数值钳进范围', () => {
  const w = S.sanitizeWire({
    s: 'state', sid: 'sid-ok-1', host: A, rev: 1e12, mode: [999, -1],
    rounds: 99, round: 99, phase: '乱写', remain: 99999999, at: -5,
    doneRound: 999, valid: 'ffff', pairs: 'zzz', paused: '乱写',
    members: [[B, 'x'.repeat(80), -1, 99, 1e12, 0, -1]]
  });
  assert.equal(w.mode.focus, 120);
  assert.equal(w.mode.break, 1);
  assert.equal(w.rounds, 8);
  assert.equal(w.round, 8, 'round 不能超过 rounds');
  assert.equal(w.phase, 'focus', '非法阶段退回 focus');
  assert.equal(w.remain, 120 * 60000);
  assert.equal(w.at, 0);
  assert.equal(w.doneRound, 8);
  assert.equal(w.valid, 255);
  assert.equal(w.pairs, 0, '非法十六进制当 0');
  assert.equal(w.paused, '');
  assert.equal(w.members[0].nick.length, 24);
  assert.equal(w.members[0].roundsDone, 8, 'roundsDone 封顶到 8');
  assert.equal(w.members[0].activeMs, 120 * 60000, 'activeMs 封顶');
  assert.equal(w.members[0].online, false, '离线标记保留');
});

test('8 人最坏情况的状态仍然在 study 的 1024 字节预算内', () => {
  const members = [];
  for (let i = 0; i < 8; i++) {
    members.push(['M' + String(i).padStart(2, '0') + 'x'.repeat(19), '很长的昵称'.repeat(4).slice(0, 24)]);
  }
  const s = make({ members: members, rounds: 8, mode: [120, 30] });
  s.rev = 999999999;
  s.round = 8;
  s.phase = S.BREAK;
  s.remainMs = 30 * 60000;
  s.baseAt = T0;
  s.validMask = 255;
  s.pairMask = 0xfffffff;
  s.lastValidCount = 8;
  s.members.forEach((m) => { m.joinedAt = 1750000000000; m.activeMs = 7200000; m.roundsDone = 8; });
  const wire = S.toWire(s, T0 + 1000);
  const v = P.validateEnvelope({
    v: 2, type: 'study', roomEpoch: 'epoch-1', sessionId: 'sess-1', seq: 1, payload: wire
  });
  assert.equal(v.ok, true, '最坏情况应通过信封校验：' + v.reason);
  assert.ok(v.size <= P.MAX_BYTES.study, '实际 ' + v.size + ' 字节');
});

test('toWire 的 pairs 用十六进制字符串，sanitizeWire 能还原', () => {
  const s = make({ members: [[B, '阿满']] });
  s.validMask = 3;
  s.pairMask = 1;
  const w = S.toWire(s, T0);
  assert.equal(w.pairs, '1');
  const back = S.sanitizeWire(w);
  assert.equal(back.valid, 3);
  assert.equal(back.pairs, 1);
});

/* ---------------- 状态合并 ---------------- */

test('applyState：新会话采纳，同会话换 host 拒绝，旧 rev 不降级', () => {
  const s = make();
  const base = S.sanitizeWire({
    s: 'state', sid: 'sid-other-9', host: B, rev: 5, mode: [50, 10], rounds: 4,
    round: 2, phase: 'focus', remain: 1000, members: [[B, '阿满']], at: T0
  });
  /* 换了一个 sid：应该新建，而不是合并 */
  const fresh = S.applyState(s, base, T0 + 100, A, 0);
  assert.notEqual(fresh, s);
  assert.equal(fresh.sid, 'sid-other-9');
  assert.equal(fresh.hostFp, B);
  assert.equal(fresh.round, 2);
  assert.equal(fresh.rev, 5);

  /* 同一个 sid 但换 host：保持原样 */
  const same = S.applyState(fresh, S.sanitizeWire(Object.assign({}, base, { host: C })), T0 + 200, A, 0);
  assert.equal(same.hostFp, B, '权威不能被换掉');
});

test('applyState 的 delta 只会缩短剩余时间，负数当 0', () => {
  const s = make();
  const w = S.sanitizeWire({
    s: 'state', sid: s.sid, host: A, rev: 9, mode: [25, 5], rounds: 2,
    round: 1, phase: 'focus', remain: 10000, members: [[A, '小星']], at: T0
  });
  S.applyState(s, w, T0 + 500, A, 300);
  assert.equal(S.remaining(s, T0 + 500), 9700);
  S.applyState(s, w, T0 + 600, A, -999);
  assert.equal(S.remaining(s, T0 + 600), 10000);
});

test('view 在没有会话时给出稳定默认值', () => {
  const v = S.view(null, T0);
  assert.equal(v.active, false);
  assert.equal(v.phase, 'idle');
  assert.equal(v.joined, false);
  assert.equal(v.focusNeedMs, S.focusNeedMs(25));
  const s = make({ members: [[B, '阿满']] });
  assert.equal(S.view(s, T0).joined, true, 'host 默认在会话里');
  s.selfFp = C;
  assert.equal(S.view(s, T0).joined, false, '不在成员表里的旁观者');
});


test('finish 标记 host 离开，view 里 cancelled 与 active 一致', () => {
  const s = make();
  assert.equal(S.finish(s, T0 + 1000, 'host-leave'), true);
  const v = S.view(s, T0 + 1000);
  assert.equal(v.done, true);
  assert.equal(v.cancelled, true);
  assert.equal(v.active, false);
  assert.equal(S.finish(s, T0 + 2000, 'normal'), true);
  assert.equal(S.view(s, T0 + 2000).cancelled, false, '普通结束不算取消');
});
