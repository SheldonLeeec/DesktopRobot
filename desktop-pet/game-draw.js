/* ============================================================
 * 你画我猜（M3）· 纯逻辑
 * ------------------------------------------------------------
 * 2–8 人，轮流出题、画、猜；每人画 perPerson 次（≤4 人 2 次，>4 人 1 次）。
 * 答案只存在 host 的 state 里：publicState 永远不含 word / choices，
 * 由 peer-game 另外点对点发给画的人。
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.__QC = root.__QC || {}).drawGame = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const Words = (typeof require === 'function') ? require('./game-words') : null;

  const PICK_MS = 10 * 1000;
  const ROUND_MS = 60 * 1000;
  const RESULT_MS = 5 * 1000;

  function words() {
    return Words || (typeof globalThis !== 'undefined' && globalThis.__QC && globalThis.__QC.drawWords) || null;
  }

  function idsOf(players) {
    return (players || []).map((p) => (typeof p === 'string' ? p : p && p.fp)).filter(Boolean).slice(0, 8);
  }

  function totalRounds(state) {
    return state.order.length * state.perPerson;
  }

  function hintFor(state, now) {
    if (!state || state.phase !== 'draw' || !state.word) return '';
    const chars = Array.from(state.word);
    const left = Math.max(0, state.deadline - (Number(now) || 0));
    if (left > ROUND_MS / 2) return '';
    if (left > 15 * 1000) return chars.map(() => '_').join(' ');
    return chars.map((c, i) => (i === 0 ? c : '_')).join(' ');
  }

  function beginTurn(state, index, now, rng) {
    const t = Number(now) || 0;
    state.turn = index;
    state.drawerFp = state.order[index % state.order.length];
    state.phase = 'pick';
    state.choices = words() ? words().pick(3, rng) : [];
    state.word = '';
    state.wordLen = 0;
    state.hint = '';
    state.guessed = [];
    state.lastCorrect = null;
    state.answer = '';
    state.deadline = t + PICK_MS;
    state.nextAt = 0;
    return state;
  }

  function create(players, now, opts) {
    const o = opts || {};
    const order = idsOf(players);
    if (order.length < 2) return null;
    const perPerson = order.length <= 4 ? 2 : 1;
    const state = {
      phase: 'pick',
      order: order,
      perPerson: perPerson,
      turn: 0,
      drawerFp: '',
      choices: [],
      word: '',
      wordLen: 0,
      hint: '',
      guessed: [],
      scores: {},
      lastCorrect: null,
      answer: '',
      deadline: 0,
      nextAt: 0
    };
    for (const fp of order) state.scores[fp] = 0;
    beginTurn(state, 0, now, o.rng);
    return state;
  }

  function pickWord(state, fp, i, now) {
    if (!state || state.phase !== 'pick') return false;
    if (fp !== state.drawerFp) return false;
    const idx = Math.max(0, Math.min(2, Math.round(Number(i) || 0)));
    const w = state.choices[idx];
    if (!w) return false;
    state.word = w;
    state.wordLen = Array.from(w).length;
    state.hint = '';
    state.phase = 'draw';
    state.deadline = (Number(now) || 0) + ROUND_MS;
    state.guessed = [];
    state.lastCorrect = null;
    return true;
  }

  function autoPick(state, now) {
    if (!state || state.phase !== 'pick') return false;
    return pickWord(state, state.drawerFp, 0, now);
  }

  function guessers(state) {
    return state.order.filter((fp) => fp !== state.drawerFp);
  }

  function allGuessed(state) {
    const gs = guessers(state);
    return gs.length > 0 && gs.every((fp) => state.guessed.indexOf(fp) >= 0);
  }

  /* 返回 {ok, correct, score, done}；只有 host 调。 */
  function guess(state, fp, text, now) {
    if (!state || state.phase !== 'draw') return { ok: false, reason: 'not-drawing' };
    if (!(fp in state.scores)) return { ok: false, reason: 'not-player' };
    if (fp === state.drawerFp) return { ok: false, reason: 'drawer-cannot-guess' };
    if (state.guessed.indexOf(fp) >= 0) return { ok: false, reason: 'already-guessed' };
    const W = words();
    if (!W || !W.matches(state.word, text)) return { ok: false, correct: false };
    const left = Math.max(0, state.deadline - (Number(now) || 0));
    const score = 100 + Math.floor(left / 1000) * 2;
    state.scores[fp] = (state.scores[fp] || 0) + score;
    state.guessed.push(fp);
    state.lastCorrect = { fp: fp, score: score, at: Number(now) || 0 };
    return { ok: true, correct: true, score: score, done: allGuessed(state) };
  }

  function finishRound(state, now) {
    if (!state || state.phase !== 'draw') return false;
    state.phase = 'result';
    state.answer = state.word;
    state.nextAt = (Number(now) || 0) + RESULT_MS;
    state.deadline = 0;
    const bonus = 50 * state.guessed.length;
    if (bonus) state.scores[state.drawerFp] = (state.scores[state.drawerFp] || 0) + bonus;
    return true;
  }

  function nextRound(state, now) {
    if (!state || state.phase !== 'result') return false;
    const next = state.turn + 1;
    if (next >= totalRounds(state)) {
      state.phase = 'done';
      state.deadline = 0;
      state.nextAt = 0;
      return true;
    }
    beginTurn(state, next, now);
    return true;
  }

  /* 有玩家离开：只作废当前这一轮，不结束整局。
     画的人走了 -> 本轮作废、下一位画；猜的人走了 -> 剩下的继续。 */
  function removePlayer(state, fp, now) {
    if (!state || !state.order) return { changed: false, done: false };
    const id = String(fp || '');
    const i = state.order.indexOf(id);
    if (i < 0) return { changed: false, done: false };
    const wasDrawer = state.drawerFp === id;
    state.order.splice(i, 1);
    delete state.scores[id];
    state.guessed = state.guessed.filter((x) => x !== id);
    if (state.order.length < 2) {
      state.phase = 'done';
      state.deadline = 0;
      state.nextAt = 0;
      state.drawerFp = '';
      return { changed: true, done: true };
    }
    if (state.phase === 'done') return { changed: true, done: true };
    if (state.phase === 'result') {
      state.turn = Math.max(0, Math.min(state.turn, state.order.length - 1));
      return { changed: true, done: false };
    }
    if (wasDrawer) {
      const next = i >= state.order.length ? 0 : i;
      beginTurn(state, next, now);
      state.lastAborted = { fp: id, at: Number(now) || 0 };
      return { changed: true, done: false, aborted: true };
    }
    /* 走的是猜的人：轮次下标可能前移，按当前画的人重新对齐。 */
    state.turn = Math.max(0, state.order.indexOf(state.drawerFp));
    if (state.phase === 'draw' && allGuessed(state)) {
      finishRound(state, now);
      return { changed: true, done: false, finished: true };
    }
    return { changed: true, done: false };
  }

  function publicState(state, now) {
    if (!state) return {};
    /* 字数也是提示：前半程不公布，时间过半才显示。 */
    const left = Math.max(0, state.deadline - (Number(now) || 0));
    const showLen = state.phase === 'result' || state.phase === 'done' ||
      (state.phase === 'draw' && left <= ROUND_MS / 2);
    return {
      phase: state.phase,
      /* 不重复发 order：players 的顺序就是出场顺序，省下 8 个指纹的字节。 */
      perPerson: state.perPerson,
      turn: state.turn,
      total: totalRounds(state),
      drawerFp: state.drawerFp,
      wordLen: showLen ? state.wordLen : 0,
      hint: hintFor(state, now),
      guessed: state.guessed.slice(),
      scores: Object.assign({}, state.scores),
      lastCorrect: state.lastCorrect ? Object.assign({}, state.lastCorrect) : null,
      answer: (state.phase === 'result' || state.phase === 'done') ? state.answer : '',
      deadline: state.deadline,
      nextAt: state.nextAt
    };
  }

  /* 只发给画的人：选词阶段给三个候选，画的过程中给答案。 */
  function privateFor(state, fp) {
    if (!state || fp !== state.drawerFp) return null;
    if (state.phase === 'pick') return { choices: state.choices.slice(0, 3) };
    if (state.phase === 'draw') return { word: state.word };
    return null;
  }

  return {
    PICK_MS, ROUND_MS, RESULT_MS,
    create, totalRounds, pickWord, autoPick, guess, finishRound, nextRound, removePlayer,
    publicState, privateFor, hintFor, guessers, allGuessed
  };
});
