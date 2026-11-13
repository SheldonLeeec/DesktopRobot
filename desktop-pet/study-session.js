/* ============================================================
 * 联机自习室 · 纯逻辑（M1）
 * ------------------------------------------------------------
 * 不 require Electron / fs / DOM，也不自己读系统时间：
 * 所有函数都收一个 now（毫秒），方便单测用假时钟推进。
 *
 * 计时口径：不传「结束时刻」，传「还剩多少毫秒」。
 * 两端的墙钟可能差几分钟，但消息延迟通常只有几百毫秒，
 * 用 remain 换算本地截止时间，就不怕对方改系统时间。
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.__QC = root.__QC || {}).studySession = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const FOCUS = 'focus';
  const BREAK = 'break';
  const PAUSED = 'paused';
  const DONE = 'done';
  const PHASES = [FOCUS, BREAK, PAUSED, DONE];

  const LIMITS = {
    minFocus: 5, maxFocus: 120,
    minBreak: 1, maxBreak: 30,
    maxRounds: 8, maxMembers: 8
  };

  const MIN = 60 * 1000;

  function num(v, lo, hi, def) {
    const n = Number(v);
    if (!Number.isFinite(n)) return def;
    return n < lo ? lo : (n > hi ? hi : n);
  }

  function int(v, lo, hi, def) {
    return Math.round(num(v, lo, hi, def));
  }

  function cleanNick(v) {
    return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 24) || '朋友';
  }

  function cleanFp(v) {
    const s = String(v == null ? '' : v);
    return /^[\w-]{22}$/.test(s) ? s : '';
  }

  function normMode(m) {
    const a = Array.isArray(m) ? m : [m && m.focus, m && m.break];
    return {
      focus: int(a[0], LIMITS.minFocus, LIMITS.maxFocus, 25),
      break: int(a[1], LIMITS.minBreak, LIMITS.maxBreak, 5)
    };
  }

  function normMembers(list, now) {
    const out = [];
    const seen = new Set();
    if (!Array.isArray(list)) return out;
    for (const raw of list) {
      const fp = cleanFp(Array.isArray(raw) ? raw[0] : raw && raw.fp);
      if (!fp || seen.has(fp)) continue;
      seen.add(fp);
      const nick = cleanNick(Array.isArray(raw) ? raw[1] : raw && raw.nick);
      out.push({
        fp: fp,
        nick: nick,
        joinedAt: int(Array.isArray(raw) ? raw[2] : raw && raw.joinedAt, 0, 1e15, now),
        roundsDone: int(Array.isArray(raw) ? raw[3] : raw && raw.roundsDone, 0, LIMITS.maxRounds, 0)
      });
      if (out.length >= LIMITS.maxMembers) break;
    }
    return out;
  }

  function memberOf(s, fp) {
    return s.members.find((m) => m.fp === fp) || null;
  }

  function addMember(s, fp, nick, now) {
    const id = cleanFp(fp);
    if (!id) return false;
    if (memberOf(s, id)) {
      const m = memberOf(s, id);
      if (nick) m.nick = cleanNick(nick);
      return false;
    }
    if (s.members.length >= LIMITS.maxMembers) return false;
    s.members.push({ fp: id, nick: cleanNick(nick), joinedAt: now, roundsDone: 0 });
    return true;
  }

  function removeMember(s, fp) {
    const id = cleanFp(fp);
    const i = s.members.findIndex((m) => m.fp === id);
    if (i < 0) return false;
    s.members.splice(i, 1);
    return true;
  }

  /**
   * 新建一轮会话。host 一定是第一个成员；其他成员由 host 按 join 消息补进来。
   * 返回 null 表示参数不成立（没有 sid / host）。
   */
  function create(opts) {
    const o = opts || {};
    const sid = String(o.sid || '').slice(0, 32);
    const hostFp = cleanFp(o.hostFp);
    if (!sid || !hostFp) return null;
    const now = Number(o.now) || 0;
    const mode = normMode(o.mode);
    const rounds = int(o.rounds, 1, LIMITS.maxRounds, 4);
    const members = normMembers(o.members, now);
    if (!memberOf({ members: members }, hostFp)) {
      members.unshift({ fp: hostFp, nick: cleanNick(o.hostNick), joinedAt: now, roundsDone: 0 });
    }
    return {
      v: 1,
      sid: sid,
      hostFp: hostFp,
      selfFp: cleanFp(o.selfFp) || hostFp,
      mode: mode,
      rounds: rounds,
      round: 1,
      phase: FOCUS,
      remainMs: mode.focus * MIN,
      baseAt: now,
      pausedPhase: '',
      autoAdvance: o.autoAdvance !== false,
      hostOnline: o.hostOnline !== false,
      startedAt: now,
      endedAt: 0,
      members: members.slice(0, LIMITS.maxMembers)
    };
  }

  function isRunning(s) {
    return !!s && (s.phase === FOCUS || s.phase === BREAK) && s.baseAt > 0;
  }

  function remaining(s, now) {
    if (!s) return 0;
    if (!isRunning(s)) return Math.max(0, Math.round(s.remainMs || 0));
    const dt = Math.max(0, (Number(now) || 0) - s.baseAt);
    return Math.max(0, Math.round((s.remainMs || 0) - dt));
  }

  function totalOf(s, phase) {
    if (!s) return 0;
    return ((phase === BREAK ? s.mode.break : s.mode.focus) * MIN);
  }

  function pause(s, now) {
    if (!s || !isRunning(s)) return false;
    s.remainMs = remaining(s, now);
    s.pausedPhase = s.phase;
    s.phase = PAUSED;
    s.baseAt = 0;
    return true;
  }

  function resume(s, now) {
    if (!s || s.phase !== PAUSED) return false;
    s.phase = s.pausedPhase || FOCUS;
    s.pausedPhase = '';
    s.baseAt = Number(now) || 0;
    return true;
  }

  /* 把「当前阶段结束」这件事推进一格。返回本轮是否真的走完（用于记账）。
     hostOnline=false 时只允许走完当前轮，不再自动开下一轮。 */
  function advance(s, now) {
    if (!s) return { completedRound: 0, ended: false };
    const t = Number(now) || 0;
    if (s.phase === FOCUS) {
      const completedRound = s.round;
      s.phase = BREAK;
      s.remainMs = s.mode.break * MIN;
      s.baseAt = t;
      return { completedRound: completedRound, ended: false };
    }
    if (s.phase === BREAK) {
      if (s.round < s.rounds && s.autoAdvance && s.hostOnline !== false) {
        s.round += 1;
        s.phase = FOCUS;
        s.remainMs = s.mode.focus * MIN;
        s.baseAt = t;
        return { completedRound: 0, ended: false };
      }
      s.phase = DONE;
      s.remainMs = 0;
      s.baseAt = 0;
      s.endedAt = t;
      return { completedRound: 0, ended: true };
    }
    return { completedRound: 0, ended: false };
  }

  /* 主进程每秒调一次；到点才推进，不靠 setInterval 的精度。 */
  function tick(s, now) {
    if (!s) return { completedRound: 0, ended: false, changed: false };
    if (!isRunning(s)) return { completedRound: 0, ended: false, changed: false };
    if (remaining(s, now) > 0) return { completedRound: 0, ended: false, changed: false };
    const r = advance(s, now);
    r.changed = true;
    return r;
  }

  /* host 点「跳过」：当前阶段直接算结束。
     跳过的 focus 也算完成过（轮次已经走完），但不该被当成「一起专注了」的证据，
     所以 completedRound 用 0 返回，调用方不要记账。 */
  function skip(s, now) {
    if (!s || !isRunning(s)) return { completedRound: 0, ended: false, changed: false };
    const r = advance(s, now);
    r.completedRound = 0;
    r.changed = true;
    return r;
  }

  function finish(s, now) {
    if (!s) return false;
    s.phase = DONE;
    s.remainMs = 0;
    s.baseAt = 0;
    s.endedAt = Number(now) || 0;
    return true;
  }

  /* ---------- 网络载荷 ---------- */

  const KINDS = ['state', 'join', 'leave', 'sync', 'end'];

  /* 只收协议里允许的字段；mode/rounds/remain 全部钳到合法范围。
     返回 null 表示这条消息不该进状态机（而不是「用默认值兜底」）。 */
  function sanitizeWire(p) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
    const s = KINDS.indexOf(String(p.s || '')) >= 0 ? String(p.s) : '';
    if (!s) return null;
    const sid = String(p.sid || '').slice(0, 32);
    if (!/^[\w-]{6,32}$/.test(sid)) return null;
    const out = { s: s, sid: sid };
    if (s === 'state') {
      const host = cleanFp(p.host);
      if (!host) return null;
      out.host = host;
      out.mode = normMode(p.mode);
      out.rounds = int(p.rounds, 1, LIMITS.maxRounds, 4);
      out.round = int(p.round, 1, out.rounds, 1);
      out.phase = PHASES.indexOf(String(p.phase || '')) >= 0 ? String(p.phase) : FOCUS;
      out.remain = int(p.remain, 0, LIMITS.maxFocus * MIN, 0);
      out.members = normMembers(p.members, 0);
      out.auto = p.auto !== false;
      out.at = int(p.at, 0, 1e15, 0);
    }
    if (s === 'join' || s === 'leave') {
      out.nick = cleanNick(p.nick);
    }
    return out;
  }

  function toWire(s, now) {
    if (!s) return null;
    return {
      s: 'state',
      sid: s.sid,
      host: s.hostFp,
      mode: [s.mode.focus, s.mode.break],
      rounds: s.rounds,
      round: s.round,
      phase: s.phase,
      remain: remaining(s, now),
      members: s.members.map((m) => [m.fp, m.nick, m.joinedAt, m.roundsDone]),
      auto: s.autoAdvance,
      at: Number(now) || 0
    };
  }

  /* 收到 host 的 state：以 host 的 remain 为准重建本地基线。
     传了 delta 就把传输耗时减掉，避免每次校准都多走几百毫秒。 */
  function applyState(s, wire, now, selfFp, delta) {
    if (!wire || wire.s !== 'state') return s;
    const t = Number(now) || 0;
    const adjust = Math.max(0, Number(delta) || 0);
    if (!s || s.sid !== wire.sid) {
      const fresh = create({
        sid: wire.sid,
        hostFp: wire.host,
        selfFp: selfFp,
        mode: wire.mode,
        rounds: wire.rounds,
        autoAdvance: wire.auto,
        now: t,
        members: wire.members
      });
      if (!fresh) return s;
      fresh.round = wire.round;
      fresh.phase = wire.phase;
      fresh.remainMs = Math.max(0, wire.remain - adjust);
      fresh.baseAt = (wire.phase === FOCUS || wire.phase === BREAK) ? t : 0;
      fresh.pausedPhase = wire.phase === PAUSED ? FOCUS : '';
      fresh.startedAt = wire.at || t;
      return fresh;
    }
    // 同一个会话：只接受同一个 host 的 state。
    if (wire.host !== s.hostFp) return s;
    s.mode = wire.mode;
    s.rounds = wire.rounds;
    s.round = wire.round;
    s.phase = wire.phase;
    s.remainMs = Math.max(0, wire.remain - adjust);
    s.baseAt = (wire.phase === FOCUS || wire.phase === BREAK) ? t : 0;
    s.pausedPhase = wire.phase === PAUSED ? (s.pausedPhase || FOCUS) : '';
    s.autoAdvance = wire.auto;
    s.members = wire.members;
    s.hostOnline = true;
    return s;
  }

  function view(s, now) {
    if (!s) {
      return {
        active: false, sid: '', hostFp: '', selfFp: '', isHost: false, joined: false,
        phase: 'idle', round: 0, rounds: 0, remainMs: 0, totalMs: 0,
        mode: { focus: 25, break: 5 }, members: [], autoAdvance: true,
        hostOnline: true, done: false
      };
    }
    const isHost = s.selfFp === s.hostFp;
    return {
      active: s.phase !== DONE,
      sid: s.sid,
      hostFp: s.hostFp,
      selfFp: s.selfFp,
      isHost: isHost,
      joined: isHost || !!memberOf(s, s.selfFp),
      phase: s.phase,
      round: s.round,
      rounds: s.rounds,
      remainMs: remaining(s, now),
      totalMs: totalOf(s, s.phase === PAUSED ? (s.pausedPhase || FOCUS) : s.phase),
      mode: { focus: s.mode.focus, break: s.mode.break },
      members: s.members.map((m) => ({
        fp: m.fp, nick: m.nick, self: m.fp === s.selfFp,
        host: m.fp === s.hostFp, roundsDone: m.roundsDone
      })),
      autoAdvance: s.autoAdvance,
      hostOnline: s.hostOnline !== false,
      done: s.phase === DONE
    };
  }

  return {
    FOCUS, BREAK, PAUSED, DONE, PHASES, LIMITS, MIN,
    normMode, sanitizeWire, create, remaining, totalOf,
    pause, resume, tick, skip, finish, advance,
    addMember, removeMember, memberOf,
    toWire, applyState, view
  };
});
