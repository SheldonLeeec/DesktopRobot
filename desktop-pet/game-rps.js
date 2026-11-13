/* ============================================================
 * 猜拳（M2）· 纯逻辑
 * ------------------------------------------------------------
 * 3 = 石头，2 = 剪刀，1 = 布；石头胜剪刀、剪刀胜布、布胜石头。
 * 先承诺后揭晓：hash = sha256(choice + '|' + nonce)。
 * 只有主进程用得到 crypto，渲染层不加载这个文件。
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.__QC = root.__QC || {}).rps = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  let crypto = null;
  try { crypto = require('crypto'); } catch (e) {}

  const CHOICES = { ROCK: 3, SCISSORS: 2, PAPER: 1 };
  const NAMES = { 3: '石头', 2: '剪刀', 1: '布' };
  const COMMIT_MS = 10 * 1000;
  const REVEAL_MS = 10 * 1000;
  const RESULT_MS = 2500;
  const WIN_ROUNDS = 2;

  function choiceOf(v) {
    const n = Number(v);
    return n === 1 || n === 2 || n === 3 ? n : 0;
  }

  function hashChoice(choice, nonce) {
    if (!crypto) return '';
    return crypto.createHash('sha256')
      .update(String(choice) + '|' + String(nonce || ''))
      .digest('hex').slice(0, 32);
  }

  function newNonce() {
    if (!crypto) return String(Math.random()).slice(2);
    return crypto.randomBytes(16).toString('base64url');
  }

  function create(players, now) {
    const ids = (players || []).map((p) => (typeof p === 'string' ? p : p && p.fp)).filter(Boolean).slice(0, 2);
    if (ids.length !== 2) return null;
    return {
      phase: 'commit',
      round: 1,
      scores: { [ids[0]]: 0, [ids[1]]: 0 },
      wins: { [ids[0]]: 0, [ids[1]]: 0 },
      commits: {},
      reveals: {},
      choices: {},      // host 私有，只到 result 才进 public
      nonces: {},
      result: null,
      deadline: (Number(now) || 0) + COMMIT_MS,
      nextAt: 0
    };
  }

  function opponents(state) {
    return Object.keys(state.scores);
  }

  function commit(state, fp, h) {
    if (!state || state.phase !== 'commit') return false;
    if (!(fp in state.scores)) return false;
    if (state.commits[fp]) return false;
    if (!/^[0-9a-f]{32}$/.test(String(h || ''))) return false;
    state.commits[fp] = String(h);
    return true;
  }

  function bothCommitted(state) {
    return opponents(state).every((fp) => !!state.commits[fp]);
  }

  function openReveal(state, now) {
    if (!state || state.phase !== 'commit' || !bothCommitted(state)) return false;
    state.phase = 'reveal';
    state.deadline = (Number(now) || 0) + REVEAL_MS;
    return true;
  }

  function reveal(state, fp, choice, nonce, now) {
    if (!state || state.phase !== 'reveal') return false;
    if (!(fp in state.scores)) return false;
    if (state.reveals[fp]) return false;
    const c = choiceOf(choice);
    if (!c) return false;
    const h = hashChoice(c, String(nonce || ''));
    if (!h || h !== state.commits[fp]) {
      state.result = { winner: 'void', why: 'commit-mismatch', a: 0, b: 0 };
      state.phase = 'result';
      state.nextAt = (Number(now) || 0) + RESULT_MS;
      return false;
    }
    state.reveals[fp] = c;
    state.choices[fp] = c;
    state.nonces[fp] = String(nonce || '').slice(0, 64);
    return true;
  }

  function bothRevealed(state) {
    return opponents(state).every((fp) => !!state.reveals[fp]);
  }

  function beat(a, b) {
    return (a === 3 && b === 2) || (a === 2 && b === 1) || (a === 1 && b === 3);
  }

  function resolve(state, now) {
    if (!state || state.phase !== 'reveal' || !bothRevealed(state)) return false;
    const [a, b] = opponents(state);
    const ca = state.reveals[a];
    const cb = state.reveals[b];
    let winner = 'draw';
    if (beat(ca, cb)) winner = a;
    else if (beat(cb, ca)) winner = b;
    state.result = { winner: winner, a: ca, b: cb };
    if (winner !== 'draw' && winner !== 'void') state.wins[winner] = (state.wins[winner] || 0) + 1;
    state.phase = 'result';
    state.nextAt = (Number(now) || 0) + RESULT_MS;
    return true;
  }

  function timeout(state, now) {
    if (!state) return false;
    const t = Number(now) || 0;
    if (state.phase === 'commit' && t >= state.deadline) {
      state.result = { winner: 'draw', why: 'commit-timeout', a: 0, b: 0 };
      state.phase = 'result';
      state.nextAt = t + RESULT_MS;
      return true;
    }
    if (state.phase === 'reveal' && t >= state.deadline) {
      state.result = { winner: 'draw', why: 'reveal-timeout', a: 0, b: 0 };
      state.phase = 'result';
      state.nextAt = t + RESULT_MS;
      return true;
    }
    return false;
  }

  function finished(state) {
    const [a, b] = opponents(state);
    return (state.wins[a] || 0) >= WIN_ROUNDS || (state.wins[b] || 0) >= WIN_ROUNDS;
  }

  function nextRound(state, now) {
    if (!state || state.phase !== 'result') return false;
    if (finished(state)) {
      state.phase = 'done';
      state.deadline = 0;
      state.nextAt = 0;
      return true;
    }
    const t = Number(now) || 0;
    state.round += 1;
    state.phase = 'commit';
    state.commits = {};
    state.reveals = {};
    state.choices = {};
    state.nonces = {};
    state.result = null;
    state.deadline = t + COMMIT_MS;
    state.nextAt = 0;
    return true;
  }

  function publicState(state) {
    if (!state) return {};
    const out = {
      phase: state.phase,
      round: state.round,
      scores: Object.assign({}, state.scores),
      wins: Object.assign({}, state.wins),
      commits: Object.keys(state.commits),
      /* 只告诉 UI「谁已经揭晓」，手势要等两边都揭晓（或进入 result）才公开。
         否则先揭晓的一方会在对手还没揭晓时被看到。 */
      revealed: Object.keys(state.reveals),
      reveals: bothRevealed(state) ? Object.assign({}, state.reveals) : {},
      result: state.result ? Object.assign({}, state.result) : null,
      deadline: state.deadline || 0,
      nextAt: state.nextAt || 0
    };
    if (state.phase === 'result' || state.phase === 'done') {
      out.choices = Object.assign({}, state.choices);
    }
    return out;
  }

  return {
    CHOICES, NAMES, COMMIT_MS, REVEAL_MS, RESULT_MS, WIN_ROUNDS,
    choiceOf, hashChoice, newNonce, create, commit, bothCommitted, openReveal,
    reveal, bothRevealed, resolve, timeout, finished, nextRound, publicState, beat
  };
});
