'use strict';
const test = require('node:test');
const assert = require('node:assert');
const D = require('../game-draw');
const W = require('../game-words');

const A = 'A'.repeat(22);
const B = 'B'.repeat(22);
const C = 'C'.repeat(22);
const T0 = 1750000000000;

function make(n) {
  const list = [A, B, C].slice(0, n || 2).map((fp) => ({ fp: fp }));
  const s = D.create(list, T0);
  s.choices = ['猫', '狗', '兔子'];
  s.word = '';
  s.wordLen = 0;
  return s;
}

test('两人局：每人画两次，共四轮；第一轮 A 画', () => {
  const s = make(2);
  assert.equal(s.phase, 'pick');
  assert.equal(s.drawerFp, A);
  assert.equal(s.perPerson, 2);
  assert.equal(D.totalRounds(s), 4);
  assert.deepEqual(s.scores, { [A]: 0, [B]: 0 });
});

test('选词：只有画的人能选，选完进入 draw', () => {
  const s = make(2);
  assert.equal(D.pickWord(s, B, 0, T0), false);
  assert.equal(D.pickWord(s, A, 0, T0), true);
  assert.equal(s.word, '猫');
  assert.equal(s.phase, 'draw');
  assert.equal(s.wordLen, 1);
  assert.equal(s.deadline, T0 + D.ROUND_MS);
});

test('猜词：画的人不能猜；猜对按剩余时间给分；重复猜无效', () => {
  const s = make(2);
  D.pickWord(s, A, 0, T0);
  assert.equal(D.guess(s, A, '猫', T0).reason, 'drawer-cannot-guess');
  assert.equal(D.guess(s, B, '狗', T0 + 1000).correct, false);
  const r = D.guess(s, B, '猫', T0 + 20 * 1000);
  assert.equal(r.ok, true);
  assert.equal(r.correct, true);
  assert.equal(r.score, 100 + 40 * 2);
  assert.equal(s.scores[B], 180);
  assert.equal(D.guess(s, B, '猫', T0 + 21 * 1000).reason, 'already-guessed');
});

test('别名也能猜中：番茄 / 西红柿', () => {
  const s = make(2);
  s.choices = ['番茄', '猫', '狗'];
  D.pickWord(s, A, 0, T0);
  assert.equal(W.matches(s.word, '西红柿'), true);
  assert.equal(W.matches(s.word, '番茄'), true);
  assert.equal(W.matches(s.word, '土豆'), false);
});

test('全员猜中：本轮结束，画的人每有一人猜中 +50', () => {
  const s = make(3);          // A 画，B/C 猜
  s.choices = ['猫', '狗', '兔子'];
  D.pickWord(s, A, 0, T0);
  const r1 = D.guess(s, B, '猫', T0 + 10 * 1000);
  assert.equal(r1.done, false);
  const r2 = D.guess(s, C, '猫', T0 + 12 * 1000);
  assert.equal(r2.done, true);
  assert.equal(D.finishRound(s, T0 + 12 * 1000), true);
  assert.equal(s.phase, 'result');
  assert.equal(s.answer, '猫');
  assert.equal(s.scores[A], 100);       // 2 人猜中 × 50
  assert.equal(s.scores[B], 200);       // 100 + 50s×2
  assert.equal(s.scores[C], 196);       // 100 + 48s×2
});

test('无人猜中：画的人不扣分', () => {
  const s = make(2);
  D.pickWord(s, A, 0, T0);
  D.finishRound(s, T0 + D.ROUND_MS);
  assert.equal(s.scores[A], 0);
  assert.equal(s.scores[B], 0);
});

test('下一轮换人；画完所有轮次进入 done', () => {
  const s = make(2);
  for (let i = 0; i < 4; i++) {
    D.pickWord(s, s.drawerFp, 0, T0);
    D.finishRound(s, T0 + 1000);
    D.nextRound(s, T0 + 2000);
  }
  assert.equal(s.phase, 'done');
  assert.equal(s.turn, 3, '停在最后一轮，不再往前推');
});

test('提示：前半程不给字数，过半给下划线，最后 15 秒给首字', () => {
  const s = make(2);
  s.choices = ['长颈鹿', '猫', '狗'];
  D.pickWord(s, A, 0, T0);
  assert.equal(D.hintFor(s, T0 + 10 * 1000), '');
  assert.equal(D.hintFor(s, T0 + 31 * 1000), '_ _ _');
  assert.equal(D.hintFor(s, T0 + 50 * 1000), '长 _ _');
});

test('公开状态不含答案；私有状态只发给画的人', () => {
  const s = make(2);
  const pub1 = D.publicState(s, T0);
  assert.equal(pub1.word, undefined);
  assert.equal(pub1.choices, undefined);
  assert.deepEqual(D.privateFor(s, A), { choices: ['猫', '狗', '兔子'] });
  assert.equal(D.privateFor(s, B), null);
  D.pickWord(s, A, 0, T0);
  const pub2 = D.publicState(s, T0 + 1000);
  assert.equal(pub2.word, undefined);
  assert.equal(pub2.answer, '');
  assert.deepEqual(D.privateFor(s, A), { word: '猫' });
});

test('单词清洗：空白、标点、大小写、全角都不影响判定', () => {
  assert.equal(W.matches('猫', ' 猫。'), true);
  assert.equal(W.matches('猫', '猫!'), true);
  assert.equal(W.matches('可乐', '可 乐'), true);
});

/* ---------------- M3 深化：有人离开只作废本轮 ---------------- */

test('猜的人离开：局继续，轮次下标重新对齐', () => {
  const s = make(3);
  s.choices = ['猫', '狗', '兔子'];
  D.pickWord(s, A, 0, T0);
  assert.equal(s.order.length, 3);
  const r = D.removePlayer(s, C, T0 + 5000);
  assert.equal(r.done, false);
  assert.equal(s.order.length, 2);
  assert.ok(s.scores[C] === undefined, '离开的人不计分');
  assert.equal(s.drawerFp, A);
  assert.equal(s.phase, 'draw');
});

test('画的人离开：本轮作废，下一位接着画', () => {
  const s = make(3);
  s.choices = ['猫', '狗', '兔子'];
  D.pickWord(s, A, 0, T0);
  const r = D.removePlayer(s, A, T0 + 10000);
  assert.equal(r.aborted, true);
  assert.equal(r.done, false);
  assert.equal(s.order.length, 2);
  assert.equal(s.drawerFp, B, '下一位接手');
  assert.equal(s.phase, 'pick');
  assert.ok(s.lastAborted && s.lastAborted.fp === A);
});

test('只剩一个人时直接结束，不再开新轮', () => {
  const s = make(2);
  s.choices = ['猫', '狗', '兔子'];
  D.pickWord(s, A, 0, T0);
  const r = D.removePlayer(s, B, T0 + 1000);
  assert.equal(r.done, true);
  assert.equal(s.phase, 'done');
});
