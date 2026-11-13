/* ============================================================
 * 五子棋（M2）· 纯逻辑
 * ------------------------------------------------------------
 * 15×15，黑先，自由规则（五连及以上胜，无禁手）。
 * 棋盘用 225 个 0/1/2 的数组；上网时由 peer-game 压成 base64。
 * 只判最后一手，不扫全盘。
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.__QC = root.__QC || {}).gomoku = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const N = 15;
  const CELLS = N * N;
  const MOVE_MS = 60 * 1000;

  function create(players, now) {
    const ids = (players || []).map((p) => (typeof p === 'string' ? p : p && p.fp)).filter(Boolean).slice(0, 2);
    if (ids.length !== 2) return null;
    return {
      board: new Array(CELLS).fill(0),
      colors: { [ids[0]]: 1, [ids[1]]: 2 },
      turn: 1,
      seq: 0,
      last: [-1, -1],
      winner: 0,
      reason: '',
      deadline: (Number(now) || 0) + MOVE_MS
    };
  }

  function idx(x, y) { return y * N + x; }
  function inBoard(x, y) { return x >= 0 && x < N && y >= 0 && y < N; }

  function colorOf(state, fp) {
    return state && state.colors ? (state.colors[fp] || 0) : 0;
  }
  function fpOfColor(state, c) {
    for (const fp of Object.keys(state.colors)) if (state.colors[fp] === c) return fp;
    return '';
  }

  /* 从最后一手向四个方向各数两边，任一方向 ≥5 即胜。 */
  function checkWin(board, x, y, color) {
    const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
    for (const [dx, dy] of dirs) {
      let n = 1;
      for (const sign of [1, -1]) {
        let cx = x + dx * sign;
        let cy = y + dy * sign;
        while (inBoard(cx, cy) && board[idx(cx, cy)] === color) {
          n += 1;
          cx += dx * sign;
          cy += dy * sign;
        }
      }
      if (n >= 5) return true;
    }
    return false;
  }

  function full(board) {
    return board.every((v) => v !== 0);
  }

  function place(state, fp, x, y, now) {
    if (!state || state.winner) return { ok: false, reason: 'finished' };
    const c = colorOf(state, fp);
    if (!c) return { ok: false, reason: 'not-player' };
    if (c !== state.turn) return { ok: false, reason: 'not-your-turn' };
    x = Math.round(Number(x));
    y = Math.round(Number(y));
    if (!inBoard(x, y)) return { ok: false, reason: 'out-of-board' };
    const i = idx(x, y);
    if (state.board[i] !== 0) return { ok: false, reason: 'occupied' };

    state.board[i] = c;
    state.seq += 1;
    state.last = [x, y];
    state.deadline = (Number(now) || 0) + MOVE_MS;
    if (checkWin(state.board, x, y, c)) {
      state.winner = c;
      state.reason = 'five';
      return { ok: true, winner: c, reason: 'five' };
    }
    if (full(state.board)) {
      state.winner = 3;
      state.reason = 'full';
      return { ok: true, winner: 3, reason: 'full' };
    }
    state.turn = c === 1 ? 2 : 1;
    return { ok: true };
  }

  function resign(state, fp) {
    if (!state || state.winner) return false;
    const c = colorOf(state, fp);
    if (!c) return false;
    state.winner = c === 1 ? 2 : 1;
    state.reason = 'resign';
    return true;
  }

  function timeout(state, now) {
    if (!state || state.winner) return false;
    if ((Number(now) || 0) < state.deadline) return false;
    const loser = state.turn;
    state.winner = loser === 1 ? 2 : 1;
    state.reason = 'timeout';
    return true;
  }

  function restart(state, now) {
    if (!state) return false;
    state.board = new Array(CELLS).fill(0);
    state.turn = 1;
    state.seq = 0;
    state.last = [-1, -1];
    state.winner = 0;
    state.reason = '';
    state.deadline = (Number(now) || 0) + MOVE_MS;
    return true;
  }

  function publicState(state) {
    if (!state) return {};
    return {
      board: state.board.slice(),
      turn: state.turn,
      seq: state.seq,
      last: state.last.slice(),
      winner: state.winner,
      reason: state.reason,
      deadline: state.deadline,
      colors: Object.assign({}, state.colors)
    };
  }

  return {
    N, CELLS, MOVE_MS,
    create, idx, inBoard, colorOf, fpOfColor, checkWin, full,
    place, resign, timeout, restart, publicState
  };
});
