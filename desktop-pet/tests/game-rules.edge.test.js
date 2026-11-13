/* 小游戏规则与编解码 · 边界与异常输入
   ------------------------------------------------------------
   覆盖猜拳 / 五子棋 / 画猜 / 会话骨架 / 笔迹编解码：
   越界落子、错误承诺、超时、满员、答案泄漏、点位截断。
   跑法：node --test tests/game-rules.edge.test.js
*/
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../game-rps');
const G = require('../game-gomoku');
const D = require('../game-draw');
const W = require('../game-words');
const GS = require('../game-session');
const C = require('../draw-codec');
const P = require('../peer-proto');

const A = 'A'.repeat(22);
const B = 'B'.repeat(22);
const Cc = 'C'.repeat(22);
const T0 = 1750000000000;

function seqRng(list) {
  let i = 0;
  return () => list[i++ % list.length];
}

/* ---------------- 猜拳 ---------------- */

test('猜拳：非法手势与重复承诺都拒绝', () => {
  assert.equal(R.choiceOf('3'), 3);
  assert.equal(R.choiceOf(4), 0);
  assert.equal(R.choiceOf(0), 0);
  assert.equal(R.choiceOf(NaN), 0);

  const s = R.create([A, B], T0);
  assert.equal(R.commit(s, A, 'not-a-hash'), false);
  const h = R.hashChoice(1, 'nonce-1');
  assert.match(h, /^[0-9a-f]{32}$/);
  assert.equal(R.commit(s, A, h), true);
  assert.equal(R.commit(s, A, h), false, '同一人不能改承诺');
  assert.equal(R.commit(s, Cc, R.hashChoice(2, 'x')), false, '非玩家不能承诺');
});

test('猜拳：承诺与揭晓不一致判作废，不给人赢', () => {
  const s = R.create([A, B], T0);
  R.commit(s, A, R.hashChoice(1, 'n1'));
  R.commit(s, B, R.hashChoice(3, 'n2'));
  assert.equal(R.openReveal(s, T0 + 1000), true);
  assert.equal(R.reveal(s, A, 2, 'n1', T0 + 2000), false, '换手势必须失败');
  assert.equal(s.phase, 'result');
  assert.equal(s.result.winner, 'void');
  assert.equal(s.wins[A], 0);
  assert.equal(s.wins[B], 0);
});

test('猜拳：没进揭晓阶段不能提前亮手势', () => {
  const s = R.create([A, B], T0);
  R.commit(s, A, R.hashChoice(1, 'n1'));
  assert.equal(R.reveal(s, A, 1, 'n1', T0 + 100), false);
  assert.equal(s.phase, 'commit');
  assert.deepEqual(R.publicState(s).reveals, {}, '公开状态不能带手势');
  assert.equal(R.publicState(s).choices, undefined, 'result 之前不能有 choices');
});

test('猜拳：三局两胜，超时判平，下一轮清空承诺', () => {
  const s = R.create([A, B], T0);
  const play = (ca, cb) => {
    R.commit(s, A, R.hashChoice(ca, 'a'));
    R.commit(s, B, R.hashChoice(cb, 'b'));
    R.openReveal(s, T0);
    R.reveal(s, A, ca, 'a', T0);
    R.reveal(s, B, cb, 'b', T0);
    assert.equal(R.resolve(s, T0), true);
  };
  play(3, 2);
  R.nextRound(s, T0 + 3000);
  assert.equal(s.phase, 'commit');
  assert.deepEqual(s.commits, {});
  assert.equal(s.round, 2);
  play(1, 3);
  assert.equal(R.finished(s), true, '两胜就结束');
  assert.equal(R.nextRound(s, T0 + 6000), true);
  assert.equal(s.phase, 'done');
  assert.equal(R.nextRound(s, T0 + 7000), false, '已结束不能再开一轮');

  const t = R.create([A, B], T0);
  assert.equal(R.timeout(t, T0 + 9999), false, '没到点不算超时');
  assert.equal(R.timeout(t, T0 + 10000), true);
  assert.equal(t.phase, 'result');
  assert.equal(t.result.why, 'commit-timeout');
  assert.equal(t.result.winner, 'draw');
});

test('猜拳：揭晓后公开双方手势，结果字段完整', () => {
  const s = R.create([A, B], T0);
  R.commit(s, A, R.hashChoice(3, 'a'));
  R.commit(s, B, R.hashChoice(2, 'b'));
  R.openReveal(s, T0);
  assert.equal(R.bothRevealed(s), false);
  R.reveal(s, A, 3, 'a', T0);
  assert.equal(R.publicState(s).reveals[A], undefined, '只有一方揭晓时仍要藏着');
  R.reveal(s, B, 2, 'b', T0);
  const pub = R.publicState(s);
  assert.deepEqual(pub.reveals, { [A]: 3, [B]: 2 });
  assert.equal(pub.phase, 'reveal', 'resolve 之前还是 reveal');
  R.resolve(s, T0);
  const done = R.publicState(s);
  assert.equal(done.result.winner, A);
  assert.deepEqual(done.choices, { [A]: 3, [B]: 2 });
});

/* ---------------- 五子棋 ---------------- */

test('五子棋：越界、占位、抢手、非玩家全部拒绝', () => {
  const s = G.create([A, B], T0);
  assert.equal(G.place(s, A, -1, 0, T0).reason, 'out-of-board');
  assert.equal(G.place(s, A, 0, 15, T0).reason, 'out-of-board');
  assert.equal(G.place(s, A, 0.4, 0.4, T0).ok, true, '小数坐标取整');
  assert.equal(G.place(s, B, 0, 0, T0).reason, 'occupied');
  assert.equal(G.place(s, A, 1, 0, T0).reason, 'not-your-turn');
  assert.equal(G.place(s, Cc, 1, 0, T0).reason, 'not-player');
});

test('五子棋：四个方向都能判胜，边角不越界', () => {
  const dirs = [
    [[1, 0], 0, 0],
    [[0, 1], 0, 0],
    [[1, 1], 0, 0],
    [[1, -1], 0, 4]
  ];
  for (const [[dx, dy], x0, y0] of dirs) {
    const s = G.create([A, B], T0);
    /* 白棋全部下在最后一行，四条线都在上半区，不会挡住 A */
    for (let i = 0; i < 4; i++) {
      G.place(s, A, x0 + dx * i, y0 + dy * i, T0);
      G.place(s, B, i, 14, T0);
    }
    assert.equal(s.winner, 0, '四子还不该结束');
    G.place(s, A, x0 + dx * 4, y0 + dy * 4, T0);
    assert.equal(s.winner, 1, '方向 ' + dx + ',' + dy + ' 应判胜');
    assert.equal(s.reason, 'five');
  }
});

test('五子棋：认输、超时、重开', () => {
  const s = G.create([A, B], T0);
  assert.equal(G.resign(s, Cc), false, '非玩家不能认输');
  assert.equal(G.resign(s, A), true);
  assert.equal(s.winner, 2);
  assert.equal(G.place(s, B, 0, 0, T0).reason, 'finished');

  const t = G.create([A, B], T0);
  assert.equal(G.timeout(t, T0 + G.MOVE_MS - 1), false);
  assert.equal(G.timeout(t, T0 + G.MOVE_MS), true);
  assert.equal(t.winner, 2, '轮到黑方时超时，白方胜');
  assert.equal(t.reason, 'timeout');

  assert.equal(G.restart(t, T0 + G.MOVE_MS + 1000), true);
  assert.equal(t.winner, 0);
  assert.equal(t.seq, 0);
  assert.equal(t.board.length, G.CELLS);
  assert.equal(t.board.every((v) => v === 0), true);
});

test('五子棋：满盘判定只看格子，不依赖最后一手', () => {
  assert.equal(G.full(new Array(G.CELLS).fill(1)), true);
  const b = new Array(G.CELLS).fill(1);
  b[0] = 0;
  assert.equal(G.full(b), false);
  const s = G.create([A, B], T0);
  const pub = G.publicState(s);
  assert.equal(pub.board.length, 225);
  assert.equal(pub.colors[A], 1);
  assert.equal(pub.colors[B], 2);
});

/* ---------------- 画猜 ---------------- */

function drawRoom(n) {
  const players = [];
  for (let i = 0; i < n; i++) players.push({ fp: 'P' + i + 'x'.repeat(20), nick: 'p' + i });
  return { players, state: D.create(players, T0, { rng: seqRng([0.1, 0.4, 0.7, 0.95]) }) };
}

test('画猜：人数决定每人画几次，少于 2 人不成局', () => {
  assert.equal(D.create([A], T0), null);
  assert.equal(D.create(null, T0), null);
  const two = drawRoom(2).state;
  assert.equal(two.perPerson, 2);
  assert.equal(D.totalRounds(two), 4);
  const eight = drawRoom(8).state;
  assert.equal(eight.perPerson, 1);
  assert.equal(D.totalRounds(eight), 8);
});

test('画猜：选词越界/换人/重复选都拒绝', () => {
  const { players, state } = drawRoom(3);
  const [a, b] = players.map((p) => p.fp);
  assert.equal(state.choices.length, 3, '正常应给三个候选');
  assert.equal(D.pickWord(state, b, 0, T0), false, '只有轮到的人能选');
  assert.equal(D.pickWord(state, a, 99, T0), true, '越界下标钳到最后一个候选');
  assert.equal(state.word, state.choices[2]);
  assert.equal(D.pickWord(state, a, 0, T0), false, '已经选过');
  assert.equal(state.wordLen, Array.from(state.word).length);
});

test('画猜：画画的人不能猜，猜错不计分，猜到按剩余时间给分', () => {
  const { players, state } = drawRoom(2);
  const [a, b] = players.map((p) => p.fp);
  D.pickWord(state, a, 0, T0);
  assert.equal(D.guess(state, a, state.word, T0).reason, 'drawer-cannot-guess');
  assert.equal(D.guess(state, b, '完全不对', T0).correct, false);
  assert.equal(state.scores[b], 0);
  const r = D.guess(state, b, state.word, T0 + 30000);
  assert.equal(r.ok, true);
  assert.equal(r.score, 160, '剩余 30 秒：100 + 30×2');
  assert.equal(D.guess(state, b, state.word, T0 + 31000).reason, 'already-guessed');
});

test('画猜：所有人猜中即结束本轮，画的人拿 50×人数', () => {
  const { players, state } = drawRoom(3);
  const [a, b, c] = players.map((p) => p.fp);
  D.pickWord(state, a, 0, T0);
  D.guess(state, b, state.word, T0);
  const r = D.guess(state, c, state.word, T0);
  assert.equal(r.done, true);
  D.finishRound(state, T0 + 1000);
  assert.equal(state.phase, 'result');
  assert.equal(state.scores[a], 100, '两个猜中 → 画的人 +100');
});

test('画猜：公开状态任何时候都不带答案和候选', () => {
  const { players, state } = drawRoom(2);
  const [a] = players.map((p) => p.fp);
  D.pickWord(state, a, 0, T0);
  const early = D.publicState(state, T0 + 1000);
  assert.equal(early.word, undefined);
  assert.equal(early.choices, undefined);
  assert.equal(early.answer, '');
  assert.equal(early.wordLen, 0, '前半程不公布字数');
  const late = D.publicState(state, T0 + 40000);
  assert.equal(late.wordLen, state.wordLen, '过半程公布字数');
  assert.ok(late.hint.includes('_'), '过半程给提示');
  const result = D.publicState(Object.assign({}, state, { phase: 'result', answer: '猫' }), T0);
  assert.equal(result.answer, '猫', '结算后才公开答案');
});

test('画猜：私词只发给当前画的人', () => {
  const { players, state } = drawRoom(2);
  const [a, b] = players.map((p) => p.fp);
  assert.deepEqual(D.privateFor(state, a).choices.length, 3);
  assert.equal(D.privateFor(state, b), null);
  D.pickWord(state, a, 0, T0);
  assert.equal(D.privateFor(state, a).word, state.word);
});

test('画猜：中途离开只作废本轮，剩一人直接结束', () => {
  const { players, state } = drawRoom(3);
  const [a, b, c] = players.map((p) => p.fp);
  D.pickWord(state, a, 0, T0);
  assert.equal(D.removePlayer(state, 'X'.repeat(22), T0).changed, false, '不在局里的人不影响');
  const r1 = D.removePlayer(state, b, T0 + 1000);
  assert.equal(r1.done, false);
  assert.equal(state.drawerFp, a, '走的是猜的人，画的人不变');
  assert.equal(state.order.length, 2);
  const r2 = D.removePlayer(state, a, T0 + 2000);
  assert.equal(r2.done, true, '只剩一个人就结束');
  assert.equal(state.phase, 'done');
});

test('画猜：结算阶段有人离开只收缩列表，不重开一轮', () => {
  const { players, state } = drawRoom(3);
  const [a, b] = players.map((p) => p.fp);
  D.pickWord(state, a, 0, T0);
  D.finishRound(state, T0 + 1000);
  const r = D.removePlayer(state, b, T0 + 2000);
  assert.equal(r.done, false);
  assert.equal(state.phase, 'result');
  assert.equal(state.turn, 0);
});

test('词库：标点、大小写、全角都能归一', () => {
  assert.equal(W.matches('猫', '猫咪。'), true);
  assert.equal(W.matches('番茄', '西红柿'), true);
  assert.equal(W.matches('番茄', ' 西 红 柿 '), true, '空白会被去掉');
  assert.equal(W.matches('猫', ''), false);
  assert.equal(W.matches('不存在的词', '不存在的词'), false);
  assert.equal(W.normalize('ＡＢＣ！'), 'abc');
  assert.equal(W.pick(3, seqRng([0.1, 0.4, 0.7])).length, 3);
  const many = Array.from({ length: 30 }, (_, i) => (i + 0.5) / 30);
  assert.equal(W.pick(99, seqRng(many)).length, 8, '上限 8');
});

/* ---------------- 会话骨架 ---------------- */

test('会话骨架：非法 gid / 类型 / host 拒绝', () => {
  assert.equal(GS.create({ gid: 'x', kind: 'draw', hostFp: A }), null);
  assert.equal(GS.create({ gid: 'g-abcdef', kind: 'chess', hostFp: A }), null);
  assert.equal(GS.create({ gid: 'g-abcdef', kind: 'draw', hostFp: '短' }), null);
  const s = GS.create({ gid: 'g-abcdef', kind: 'draw', hostFp: A, players: [{ fp: B, nick: '阿满' }] });
  assert.equal(s.players.length, 2, 'host 自动补进玩家表');
  assert.equal(GS.isPlayer(s, A), true);
});

test('会话骨架：玩家表去重且封顶 8 人', () => {
  const players = [];
  for (let i = 0; i < 12; i++) players.push({ fp: 'Q' + i + 'x'.repeat(20), nick: 'p' + i });
  players.push({ fp: players[0].fp, nick: '重复' });
  const s = GS.create({ gid: 'g-abcdef', kind: 'draw', hostFp: A, players: players });
  assert.equal(s.players.length, 8);
  assert.equal(GS.addPlayer(s, 'R'.repeat(22), '第九人'), false);
  assert.equal(GS.addPlayer(s, A, '重复 host'), false);
  assert.equal(GS.removePlayer(s, A), true);
  assert.equal(GS.isPlayer(s, A), false);
});

test('会话骨架：旧 rev 的 state 不会覆盖新状态', () => {
  let s = GS.create({ gid: 'g-abcdef', kind: 'gomoku', hostFp: A, players: [{ fp: B, nick: '阿满' }] });
  const frame = (rev, round) => GS.sanitizeWire({
    s: 'state', gid: 'g-abcdef', kind: 'gomoku', host: A, rev: rev,
    players: [[A, '小星'], [B, '阿满']], state: { turn: round }, phase: 'playing',
    round: round, rounds: 2, at: T0
  });
  s = GS.applyState(s, frame(5, 2), A);
  assert.equal(s.rev, 5);
  assert.equal(s.round, 2);
  s = GS.applyState(s, frame(4, 1), A);
  assert.equal(s.rev, 5, '旧帧不能回退 rev');
  assert.equal(s.round, 2);
});

test('会话骨架：8 人画猜状态在 game 的 1024 字节预算内', () => {
  const { players, state } = drawRoom(8);
  const s = GS.create({
    gid: 'g-abcdef', kind: 'draw', hostFp: players[0].fp,
    players: players, rounds: D.totalRounds(state), now: T0
  });
  s.state = D.publicState(state, T0);
  const v = P.validateEnvelope({
    v: 2, type: 'game', roomEpoch: 'e1', sessionId: 's1', seq: 1,
    payload: GS.toWire(s, T0)
  });
  assert.equal(v.ok, true, v.reason);
  assert.ok(v.size <= P.MAX_BYTES.game, '实际 ' + v.size + ' 字节');
});

test('会话骨架：载荷白名单丢弃未知字段', () => {
  const w = GS.sanitizeWire({
    s: 'guess', gid: 'g-abcdef', text: '  答案  ', evil: 'x'.repeat(100),
    __proto__: { hacked: true }
  });
  assert.equal(w.text, '答案');
  assert.equal(w.evil, undefined);
  assert.equal({}.hacked, undefined, '原型不能被污染');
  assert.equal(GS.sanitizeWire({ s: 'guess', gid: 'bad' }), null);
  assert.equal(GS.sanitizeWire({ s: 'unknown', gid: 'g-abcdef' }), null);
  assert.equal(GS.sanitizeWire({ s: 'queue', gid: 'g-abcdef' }), null, '队列不是协议操作');
});

/* ---------------- 笔迹编解码 ---------------- */

test('笔迹：坐标钳到 0..1000，NaN 归 0', () => {
  assert.equal(C.q('abc'), 0);
  assert.equal(C.q(-5), 0);
  assert.equal(C.q(5000), 1000);
  assert.equal(C.q(3.6), 4);
  assert.deepEqual(C.point(NaN, Infinity), [0, 0], '非有限数一律归 0');
});

test('笔迹：单条消息最多 30 点，单条笔画最多 2048 点', () => {
  const op = { op: 'add', sid: 's1', pts: [] };
  for (let i = 0; i < 50; i++) op.pts.push([i, i]);
  const strokes = [];
  assert.equal(C.applyOp(strokes, op), true);
  assert.equal(strokes[0].pts.length, C.MAX_POINTS_PER_MSG);
  for (let k = 0; k < 100; k++) C.applyOp(strokes, op);
  assert.equal(strokes[0].pts.length, C.MAX_POINTS_PER_STROKE);
});

test('笔迹：没有 sid / 没有点 / 未知操作都不改画布', () => {
  const strokes = [];
  assert.equal(C.applyOp(strokes, { op: 'add', pts: [[1, 1]] }), false);
  assert.equal(C.applyOp(strokes, { op: 'add', sid: 's', pts: [] }), false);
  assert.equal(C.applyOp(strokes, { op: 'move', sid: 's' }), false);
  assert.equal(C.applyOp(null, { op: 'clear' }), false);
  assert.equal(C.applyOp(strokes, { op: 'clear' }), false, '空画布清屏不算变化');
});

test('笔迹：撤销按 sid，没有 sid 时按作者', () => {
  const strokes = [];
  C.applyOp(strokes, { op: 'add', sid: 'a1', fp: A, pts: [[1, 1]] });
  C.applyOp(strokes, { op: 'add', sid: 'b1', fp: B, pts: [[2, 2]] });
  assert.equal(C.applyOp(strokes, { op: 'undo', sid: 'b1' }), true);
  assert.equal(strokes.length, 1);
  C.applyOp(strokes, { op: 'add', sid: 'b2', fp: B, pts: [[3, 3]] });
  assert.equal(C.applyOp(strokes, { op: 'undo', fp: B }), true, '按作者撤销最后一笔');
  assert.equal(strokes.length, 1);
  assert.equal(C.applyOp(strokes, { op: 'undo', fp: Cc }), false);
});

test('笔迹：笔画数量上限 200，超出丢弃', () => {
  const strokes = [];
  for (let i = 0; i < 250; i++) C.applyOp(strokes, { op: 'add', sid: 's' + i, pts: [[i % 1000, 1]] });
  assert.equal(strokes.length, C.MAX_STROKES);
});

test('笔迹快照：乱序分片能拼回原位，缺片不会画进 undefined', () => {
  let list = C.appendChunk([], { sid: 's1', fp: A, c: 1, w: 2, idx: 0, pts: [[1, 1], [2, 2]] });
  list = C.appendChunk(list, { sid: 's1', c: 1, w: 2, idx: 4, pts: [[5, 5]] });
  assert.equal(list[0].pts.length, 5, '缺片用上一个点补平，后面的点不被挤走');
  assert.deepEqual(list[0].pts[4], [5, 5], '后到的分片要落在自己的下标上');
  assert.equal(list[0].pts.some((p) => !p), false);
  list = C.appendChunk(list, { sid: 's1', c: 1, w: 2, idx: 2, pts: [[3, 3]] });
  assert.equal(list[0].pts.length, 5, '补片不能挤掉后面的点');
  assert.deepEqual(list[0].pts[2], [3, 3], '补到空位上的点要落在正确下标');
  assert.equal(list[0].pts.some((p) => !p), false, '不能有 undefined 点');
  list = C.appendChunk(list, { sid: 's1', c: 9, w: 2, idx: 0, pts: [[9, 9]] });
  assert.deepEqual(list[0].pts, [[9, 9]], 'idx=0 表示从头重传');
  assert.equal(list[0].c, 1, '重传不覆盖已有颜色');
});

test('笔迹分片：空笔画跳过，每片不超过上限', () => {
  const strokes = [
    { sid: 'a', fp: A, c: 1, w: 2, pts: [] },
    { sid: 'b', fp: A, c: 1, w: 2, pts: new Array(50).fill([1, 1]) }
  ];
  const parts = C.chunks(strokes, 24);
  assert.equal(parts.length, 3);
  assert.ok(parts.every((p) => p.pts.length <= 24));
  assert.deepEqual(parts.map((p) => p.idx), [0, 24, 48]);
  assert.equal(parts[2].n, 50);
});
