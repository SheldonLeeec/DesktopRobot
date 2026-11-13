'use strict';
const test = require('node:test');
const assert = require('node:assert');
const R = require('../game-rps');

const A = 'A'.repeat(22);
const B = 'B'.repeat(22);
const T0 = 1750000000000;

function make() {
  return R.create([{ fp: A }, { fp: B }], T0);
}

function bothCommit(s, ca, cb, now) {
  const na = 'na';
  const nb = 'nb';
  R.commit(s, A, R.hashChoice(ca, na));
  R.commit(s, B, R.hashChoice(cb, nb));
  R.openReveal(s, now);
  return { na, nb };
}

test('承诺：双方都交 hash 后才进入揭晓', () => {
  const s = make();
  assert.equal(R.commit(s, A, R.hashChoice(3, 'x')), true);
  assert.equal(R.bothCommitted(s), false);
  assert.equal(R.openReveal(s, T0), false);
  assert.equal(R.commit(s, B, R.hashChoice(2, 'y')), true);
  assert.equal(R.bothCommitted(s), true);
  assert.equal(R.openReveal(s, T0 + 1000), true);
  assert.equal(s.phase, 'reveal');
});

test('石头胜剪刀，比分记给赢家', () => {
  const s = make();
  const { na, nb } = bothCommit(s, 3, 2, T0 + 1000);
  assert.equal(R.reveal(s, A, 3, na, T0 + 1000), true);
  assert.equal(R.reveal(s, B, 2, nb, T0 + 1000), true);
  assert.equal(R.resolve(s, T0 + 2000), true);
  assert.equal(s.result.winner, A);
  assert.equal(s.wins[A], 1);
});

test('平局不加分，下一轮清空承诺', () => {
  const s = make();
  const { na, nb } = bothCommit(s, 3, 3, T0 + 1000);
  R.reveal(s, A, 3, na, T0 + 1000);
  R.reveal(s, B, 3, nb, T0 + 1000);
  R.resolve(s, T0 + 2000);
  assert.equal(s.result.winner, 'draw');
  assert.equal(R.nextRound(s, T0 + 3000), true);
  assert.equal(s.round, 2);
  assert.deepEqual(s.commits, {});
  assert.equal(s.phase, 'commit');
});

test('揭晓与承诺不一致：本轮作废，不给分', () => {
  const s = make();
  const { nb } = bothCommit(s, 3, 2, T0 + 1000);
  R.reveal(s, A, 1, 'wrong-nonce', T0 + 1000);   // 与承诺不符
  assert.equal(s.result.winner, 'void');
  assert.equal(s.phase, 'result');
  assert.equal(s.wins[A], 0);
  assert.equal(s.wins[B], 0);
  assert.equal(R.reveal(s, B, 2, nb, T0 + 1000), false, '作废后不再收揭晓');
});

test('三局两胜：先赢两轮进入 done', () => {
  const s = make();
  for (let i = 0; i < 2; i++) {
    const { na, nb } = bothCommit(s, 3, 2, T0 + 1000);
    R.reveal(s, A, 3, na, T0 + 1000);
    R.reveal(s, B, 2, nb, T0 + 1000);
    R.resolve(s, T0 + 2000);
    R.nextRound(s, T0 + 3000);
  }
  assert.equal(s.wins[A], 2);
  assert.equal(s.phase, 'done');
  assert.equal(s.round, 2, '赢满两轮后不再开第三轮');
});

test('超时：承诺超时判平，揭晓超时也判平', () => {
  const s = make();
  assert.equal(R.timeout(s, T0 + R.COMMIT_MS), true);
  assert.equal(s.result.why, 'commit-timeout');
  assert.equal(s.wins[A], 0);

  const t = make();
  const { na } = bothCommit(t, 3, 2, T0 + 1000);
  R.reveal(t, A, 3, na, T0 + 1000);
  assert.equal(R.timeout(t, T0 + 1000 + R.REVEAL_MS), true);
  assert.equal(t.result.why, 'reveal-timeout');
});

test('公开状态在结果前不泄露手势', () => {
  const s = make();
  const { na, nb } = bothCommit(s, 3, 2, T0 + 1000);
  R.reveal(s, A, 3, na, T0 + 1000);
  R.reveal(s, B, 2, nb, T0 + 1000);
  const before = R.publicState(s);
  assert.equal(before.choices, undefined, '揭晓前不能带 choices');
  R.resolve(s, T0 + 2000);
  const after = R.publicState(s);
  assert.equal(after.choices[A], 3);
  assert.equal(after.result.winner, A);
});
