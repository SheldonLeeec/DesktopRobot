/* ============================================================
 * 房间小游戏 · 会话骨架（M2/M3）
 * ------------------------------------------------------------
 * 只处理「谁在局里、第几轮、现在什么阶段、状态版本是多少」。
 * 猜拳 / 五子棋 / 画猜的规则分别在 game-rps.js、game-gomoku.js、
 * game-draw.js；这里不 require Electron / fs / DOM。
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.__QC = root.__QC || {}).gameSession = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const KINDS = ['rps', 'gomoku', 'draw'];
  const PHASES = ['inviting', 'playing', 'done'];
  const MAX_PLAYERS = 8;
  const OPS = ['invite', 'accept', 'decline', 'state', 'move', 'commit', 'reveal',
    'pick', 'guess', 'guess-note', 'word', 'resign', 'restart', 'sync', 'end', 'leave', 'join'];

  function cleanFp(v) {
    const s = String(v == null ? '' : v);
    return /^[\w-]{22}$/.test(s) ? s : '';
  }
  function cleanNick(v) {
    return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 24) || '朋友';
  }
  function int(v, lo, hi, def) {
    const n = Number(v);
    if (!Number.isFinite(n)) return def;
    const r = Math.round(n);
    return r < lo ? lo : (r > hi ? hi : r);
  }
  function validGid(v) {
    return /^[\w-]{6,32}$/.test(String(v == null ? '' : v));
  }

  function sanitizeMembers(list) {
    const out = [];
    const seen = new Set();
    if (!Array.isArray(list)) return out;
    for (const raw of list) {
      const fp = cleanFp(Array.isArray(raw) ? raw[0] : raw && raw.fp);
      if (!fp || seen.has(fp)) continue;
      seen.add(fp);
      out.push({
        fp: fp,
        nick: cleanNick(Array.isArray(raw) ? raw[1] : raw && raw.nick)
      });
      if (out.length >= MAX_PLAYERS) break;
    }
    return out;
  }

  /* 网络载荷只保留白名单字段。state 里的游戏状态由各游戏自己清洗，
     这里不递归猜它的形状，避免把「画猜答案」误当成普通字符串放行。 */
  function sanitizeWire(p) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
    const s = OPS.indexOf(String(p.s || '')) >= 0 ? String(p.s) : '';
    if (!s) return null;
    const gid = String(p.gid || '');
    if (!validGid(gid)) return null;
    const out = { s: s, gid: gid };
    if (s === 'invite') {
      out.kind = KINDS.indexOf(String(p.kind || '')) >= 0 ? String(p.kind) : '';
      if (!out.kind) return null;
      out.at = int(p.at, 0, 1e15, 0);
    }
    if (s === 'state') {
      out.kind = KINDS.indexOf(String(p.kind || '')) >= 0 ? String(p.kind) : '';
      if (!out.kind) return null;
      out.host = cleanFp(p.host);
      if (!out.host) return null;
      out.phase = PHASES.indexOf(String(p.phase || '')) >= 0 ? String(p.phase) : 'playing';
      out.round = int(p.round, 1, 99, 1);
      out.rounds = int(p.rounds, 1, 99, 1);
      out.rev = int(p.rev, 0, 1e9, 0);
      out.players = sanitizeMembers(p.players);
      out.state = (p.state && typeof p.state === 'object' && !Array.isArray(p.state)) ? p.state : {};
      out.at = int(p.at, 0, 1e15, 0);
    }
    if (s === 'move') {
      out.x = int(p.x, 0, 14, 0);
      out.y = int(p.y, 0, 14, 0);
    }
    if (s === 'commit') out.h = String(p.h || '').slice(0, 64);
    if (s === 'reveal') {
      out.r = int(p.r, 1, 3, 1);
      out.n = String(p.n || '').slice(0, 64);
    }
    if (s === 'pick') out.i = int(p.i, 0, 2, 0);
    if (s === 'guess' || s === 'guess-note') out.text = String(p.text || '').trim().slice(0, 40);
    if (s === 'guess-note') out.fp = cleanFp(p.fp);
    if (s === 'word') {
      out.w = String(p.w || '').slice(0, 12);
      out.words = Array.isArray(p.words) ? p.words.slice(0, 3).map((x) => String(x || '').slice(0, 12)) : [];
      out.turn = int(p.turn, 0, 99, 0);
    }
    return out;
  }

  function create(opts) {
    const o = opts || {};
    if (!validGid(o.gid) || KINDS.indexOf(o.kind) < 0) return null;
    const hostFp = cleanFp(o.hostFp);
    if (!hostFp) return null;
    const players = sanitizeMembers(o.players);
    if (!players.some((p) => p.fp === hostFp)) {
      players.unshift({ fp: hostFp, nick: cleanNick(o.hostNick) });
    }
    return {
      v: 1,
      gid: String(o.gid),
      kind: String(o.kind),
      hostFp: hostFp,
      selfFp: cleanFp(o.selfFp) || hostFp,
      phase: 'playing',
      round: 1,
      rounds: Math.max(1, int(o.rounds, 1, 99, 1)),
      rev: 0,
      players: players.slice(0, MAX_PLAYERS),
      state: {},
      createdAt: Number(o.now) || 0,
      endedAt: 0
    };
  }

  function playerOf(s, fp) {
    return s.players.find((p) => p.fp === fp) || null;
  }

  function isPlayer(s, fp) {
    return !!playerOf(s, fp);
  }

  function addPlayer(s, fp, nick) {
    const id = cleanFp(fp);
    if (!id) return false;
    if (playerOf(s, id)) return false;
    if (s.players.length >= MAX_PLAYERS) return false;
    s.players.push({ fp: id, nick: cleanNick(nick) });
    return true;
  }

  function removePlayer(s, fp) {
    const i = s.players.findIndex((p) => p.fp === fp);
    if (i < 0) return false;
    s.players.splice(i, 1);
    return true;
  }

  function view(s) {
    if (!s) {
      return { active: false, gid: '', kind: '', hostFp: '', selfFp: '', isHost: false,
        isPlayer: false, phase: 'idle', round: 0, rounds: 0, players: [], state: {}, rev: 0 };
    }
    return {
      active: s.phase !== 'done',
      gid: s.gid,
      kind: s.kind,
      hostFp: s.hostFp,
      selfFp: s.selfFp,
      isHost: s.selfFp === s.hostFp,
      isPlayer: isPlayer(s, s.selfFp),
      phase: s.phase,
      round: s.round,
      rounds: s.rounds,
      players: s.players.map((p) => ({ fp: p.fp, nick: p.nick, host: p.fp === s.hostFp, self: p.fp === s.selfFp })),
      state: s.state,
      rev: s.rev
    };
  }

  function toWire(s, now) {
    if (!s) return null;
    return {
      s: 'state',
      gid: s.gid,
      kind: s.kind,
      host: s.hostFp,
      phase: s.phase,
      round: s.round,
      rounds: s.rounds,
      rev: s.rev,
      players: s.players.map((p) => [p.fp, p.nick]),
      state: s.state,
      at: Number(now) || 0
    };
  }

  function applyState(s, wire, selfFp) {
    if (!wire || wire.s !== 'state') return s;
    if (!s || s.gid !== wire.gid) {
      const fresh = create({
        gid: wire.gid, kind: wire.kind, hostFp: wire.host,
        selfFp: selfFp, players: wire.players, rounds: wire.rounds
      });
      if (!fresh) return s;
      fresh.phase = wire.phase;
      fresh.round = wire.round;
      fresh.rev = wire.rev;
      fresh.state = wire.state;
      return fresh;
    }
    if (wire.host !== s.hostFp) return s;          // 不接受的权威
    if (wire.rev < s.rev) return s;                 // 迟到的旧帧
    s.kind = wire.kind;
    s.phase = wire.phase;
    s.round = wire.round;
    s.rounds = wire.rounds;
    s.rev = wire.rev;
    s.players = sanitizeMembers(wire.players);
    s.state = wire.state;
    return s;
  }

  return {
    KINDS, PHASES, OPS, MAX_PLAYERS,
    cleanFp, cleanNick, int, validGid, sanitizeMembers,
    sanitizeWire, create, playerOf, isPlayer, addPlayer, removePlayer,
    view, toWire, applyState
  };
});
