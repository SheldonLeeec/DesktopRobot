'use strict';
const test = require('node:test');
const assert = require('node:assert');
const G = require('../game-gomoku');

const A = 'A'.repeat(22);
const B = 'B'.repeat(22);
const T0 = 1750000000000;

function make() {
  return G.create([{ fp: A }, { fp: B }], T0);
}

test('黑先：A 第一手，B 不能抢先', () => {
  const s = make();
  assert.equal(s.turn, 1);
  assert.equal(G.place(s, B, 7, 7, T0).reason, 'not-your-turn');
  assert.equal(G.place(s, A, 7, 7, T0).ok, true);
  assert.equal(s.turn, 2);
});

test('非法落子：越界、占用、非玩家', () => {
  const s = make();
  assert.equal(G.place(s, A, -1, 0, T0).reason, 'out-of-board');
  assert.equal(G.place(s, A, 15, 0, T0).reason, 'out-of-board');
  assert.equal(G.place(s, A, 3, 3, T0).ok, true);
  assert.equal(G.place(s, B, 3, 3, T0).reason, 'occupied');
  assert.equal(G.place(s, 'C'.repeat(22), 4, 4, T0).reason, 'not-player');
});

test('横向五连判胜', () => {
  const s = make();
  for (let i = 0; i < 4; i++) {
    G.place(s, A, i, 0, T0);
    G.place(s, B, i, 1, T0);
  }
  const r = G.place(s, A, 4, 0, T0);
  assert.equal(r.winner, 1);
  assert.equal(s.reason, 'five');
  assert.equal(G.place(s, A, 5, 0, T0).reason, 'finished');
});

test('纵向、斜向、反斜向都能判胜', () => {
  for (const dir of [[0, 1], [1, 1], [1, -1]]) {
    const s = make();
    for (let i = 0; i < 4; i++) {
      const ax = 5 + dir[0] * i;
      const ay = 7 + dir[1] * i;
      const bx = i;
      const by = 14;
      G.place(s, A, ax, ay, T0);
      G.place(s, B, bx, by, T0);
    }
    const r = G.place(s, A, 5 + dir[0] * 4, 7 + dir[1] * 4, T0);
    assert.equal(r.winner, 1, '方向 ' + dir.join(','));
  }
});

test('长连（6 子）也算胜', () => {
  /* 正常对局在第五子就结束了，构造一个已有 6 子的棋盘直接测判定。 */
  const board = new Array(G.CELLS).fill(0);
  for (let i = 0; i < 6; i++) board[7 * G.N + i] = 1;
  assert.equal(G.checkWin(board, 4, 7, 1), true);
  assert.equal(G.checkWin(board, 0, 7, 1), true);
});

test('认输、超时、重开', () => {
  const s = make();
  assert.equal(G.resign(s, B), true);
  assert.equal(s.winner, 1);
  assert.equal(s.reason, 'resign');

  const t = make();
  assert.equal(G.timeout(t, T0 + G.MOVE_MS - 1), false);
  assert.equal(G.timeout(t, T0 + G.MOVE_MS), true);
  assert.equal(t.winner, 2);        // 轮到黑，黑超时，白胜
  assert.equal(t.reason, 'timeout');

  G.restart(t, T0 + G.MOVE_MS + 1000);
  assert.equal(t.winner, 0);
  assert.equal(t.turn, 1);
  assert.equal(t.board.every((v) => v === 0), true);
});

test('棋盘压成 base64 后可还原 225 格', () => {
  const s = make();
  G.place(s, A, 7, 7, T0);
  const raw = Buffer.from(Uint8Array.from(s.board)).toString('base64');
  assert.equal(raw.length, 300);
  const back = Array.from(Buffer.from(raw, 'base64'));
  assert.deepEqual(back, s.board);
});
