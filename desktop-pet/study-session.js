/* ============================================================
 * 联机自习室 · 纯逻辑（M1）
 * ------------------------------------------------------------
 * 不 require Electron / fs / DOM，也不自己读系统时间：
 * 所有函数都收一个 now（毫秒），方便单测用假时钟推进。
 *
 * 计时口径：不传「结束时刻」，传「还剩多少毫秒」。
 * 两端的墙钟可能差几分钟，但消息延迟通常只有几百毫秒，
 * 用 remain 换算本地截止时间，就不怕对方改系统时间。
 *
 * 完成判定：每名成员记录有效专注区间（paused / 离线不计），
 * 达到本轮 80% 且不少于 5 分钟才算完成；两人还要有足够的重叠区间。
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
    maxRounds: 8, maxMembers: 8,
    seatMs: 120 * 1000
  };

  const MIN = 60 * 1000;
  const MIN_VALID = 5 * MIN;
  const RATIO = 0.8;
  /* tick 是 1 秒一次，最后一段可能差几百毫秒；留 3 秒容差，
     但 5 分钟轮仍然要求「完整参与」。 */
  const TOLERANCE = 3000;

  function num(v, lo, hi, def) {
    /* null 和 undefined 都算「没给」：Number(null) 是 0，
       会让 normMode(null) 静默变成最小档 5/1，而不是默认的 25/5。 */
    if (v == null) return def;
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

  function focusNeedMs(focusMin) {
    const total = Math.max(1, Number(focusMin) || 25) * MIN;
    if (total <= MIN_VALID) return Math.max(0, total - TOLERANCE);
    return Math.min(total, Math.max(MIN_VALID, total * RATIO));
  }

  function normMembers(list, now) {
    const out = [];
    const seen = new Set();
    if (!Array.isArray(list)) return out;
    for (const raw of list) {
      const arr = Array.isArray(raw);
      const fp = cleanFp(arr ? raw[0] : raw && raw.fp);
      if (!fp || seen.has(fp)) continue;
      seen.add(fp);
      const nick = cleanNick(arr ? raw[1] : raw && raw.nick);
      const activeMs = Math.max(0, Math.min(LIMITS.maxFocus * MIN, int(arr ? raw[4] : raw && raw.activeMs, 0, LIMITS.maxFocus * MIN, 0)));
      out.push({
        fp: fp,
        nick: nick,
        joinedAt: int(arr ? raw[2] : raw && raw.joinedAt, 0, 1e15, now),
        roundsDone: int(arr ? raw[3] : raw && raw.roundsDone, 0, LIMITS.maxRounds, 0),
        activeMs: activeMs,
        online: arr ? raw[5] !== 0 : (raw && raw.online !== false),
        leftAt: int(arr ? raw[6] : raw && raw.leftAt, 0, 1e15, 0),
        segs: []
      });
      if (out.length >= LIMITS.maxMembers) break;
    }
    return out;
  }

  function memberOf(s, fp) {
    return s.members.find((m) => m.fp === fp) || null;
  }

  /* 成员表变化后重算位图：validMask 是「第几个成员」，pairMask 是
     「第几对成员」。下标一旦前进或后退，旧位图就会把「完成」挂到别人身上。
     oldMembers 是变化前的指纹顺序，按它还原，再按新下标重新落位。 */
  function remapMasks(s, oldMembers) {
    if (!s || !Array.isArray(oldMembers)) return;
    const index = new Map(s.members.map((m, i) => [m.fp, i]));
    let valid = 0;
    for (let i = 0; i < oldMembers.length; i++) {
      if (!(s.validMask & (1 << i))) continue;
      const ni = index.get(oldMembers[i]);
      if (ni != null) valid |= (1 << ni);
    }
    let pairs = 0;
    for (let i = 0; i < oldMembers.length; i++) {
      if (!(s.validMask & (1 << i))) continue;
      for (let j = i + 1; j < oldMembers.length; j++) {
        if (!(s.validMask & (1 << j))) continue;
        if (!(s.pairMask & (1 << pairIndex(oldMembers.length, i, j)))) continue;
        const a = index.get(oldMembers[i]);
        const b = index.get(oldMembers[j]);
        if (a == null || b == null) continue;
        pairs |= (1 << pairIndex(s.members.length, a, b));
      }
    }
    s.validMask = valid;
    s.pairMask = pairs;
    s.lastValidCount = popcount(valid);
  }

  function addMember(s, fp, nick, now) {
    const id = cleanFp(fp);
    if (!id) return false;
    const old = memberOf(s, id);
    if (old) {
      if (nick) old.nick = cleanNick(nick);
      if (!old.online) { old.online = true; old.leftAt = 0; }
      return false;
    }
    if (s.members.length >= LIMITS.maxMembers) return false;
    const oldFps = s.members.map((m) => m.fp);
    s.members.push({
      fp: id, nick: cleanNick(nick), joinedAt: now, roundsDone: 0,
      activeMs: 0, online: true, leftAt: 0, segs: []
    });
    remapMasks(s, oldFps);
    return true;
  }

  function removeMember(s, fp) {
    const id = cleanFp(fp);
    const i = s.members.findIndex((m) => m.fp === id);
    if (i < 0) return false;
    const oldFps = s.members.map((m) => m.fp);
    s.members.splice(i, 1);
    remapMasks(s, oldFps);
    return true;
  }

  /* 掉线不立刻移除：保留 120 秒席位，回来后还能接上。 */
  function markPresence(s, onlineFps, now) {
    if (!s || !onlineFps) return false;
    let changed = false;
    for (const m of s.members) {
      const on = m.fp === s.hostFp ? true : onlineFps.has(m.fp);
      if (on === m.online) continue;
      m.online = on;
      if (on) {
        m.leftAt = 0;
      } else {
        m.leftAt = now;
        const last = m.segs[m.segs.length - 1];
        if (last && !last[2]) last[2] = now;
      }
      changed = true;
    }
    return changed;
  }

  function expireSeats(s, now) {
    if (!s) return 0;
    const before = s.members.length;
    const oldFps = s.members.map((m) => m.fp);
    s.members = s.members.filter((m) => {
      if (m.fp === s.hostFp) return true;
      if (m.online) return true;
      return !(m.leftAt && now - m.leftAt > LIMITS.seatMs);
    });
    const removed = before - s.members.length;
    if (removed) remapMasks(s, oldFps);
    return removed;
  }

  /* 累计有效专注区间。只有 host 调用；离线、暂停、休息都不计。 */
  function track(s, now, onlineFps) {
    if (!s) return;
    const t = Math.max(Number(now) || 0, Number(s.lastTickAt) || 0);
    if (onlineFps) markPresence(s, onlineFps, t);
    const from = Number(s.lastTickAt) || t;
    s.lastTickAt = t;
    if (s.phase !== FOCUS || !isRunning(s)) return;
    const hardEnd = s.baseAt + s.remainMs;
    const end = Math.min(t, hardEnd);
    if (end <= from) return;
    for (const m of s.members) {
      if (!m.online) continue;
      const start = Math.max(from, m.joinedAt || 0);
      if (end <= start) continue;
      m.activeMs = Math.min(s.mode.focus * MIN, (m.activeMs || 0) + (end - start));
      const last = m.segs[m.segs.length - 1];
      if (last && !last[2] && last[1] >= start - 1) last[1] = end;
      else m.segs.push([start, end, 0]);
    }
  }

  function overlapMs(a, b) {
    let sum = 0;
    for (const x of (a.segs || [])) {
      for (const y of (b.segs || [])) {
        const lo = Math.max(x[0], y[0]);
        const hi = Math.min(x[1], y[1]);
        if (hi > lo) sum += hi - lo;
      }
    }
    return sum;
  }

  /* 成员对在 valid/pairs 位图里的下标：i<j，行优先。 */
  function pairIndex(n, i, j) {
    let a = Math.min(i, j);
    let b = Math.max(i, j);
    let idx = 0;
    for (let k = 0; k < a; k++) idx += n - 1 - k;
    idx += b - a - 1;
    return idx;
  }

  function popcount(n) {
    let x = Math.max(0, Math.floor(Number(n) || 0));
    let c = 0;
    while (x) { c += x & 1; x >>>= 1; }
    return c;
  }

  function completeFocus(s, now) {
    const need = focusNeedMs(s.mode.focus);
    let validMask = 0;
    let pairMask = 0;
    s.members.forEach((m, i) => {
      if (m.activeMs + 1 >= need) validMask |= (1 << i);
    });
    for (let i = 0; i < s.members.length; i++) {
      if (!(validMask & (1 << i))) continue;
      for (let j = i + 1; j < s.members.length; j++) {
        if (!(validMask & (1 << j))) continue;
        if (overlapMs(s.members[i], s.members[j]) + 1 >= need) {
          pairMask |= (1 << pairIndex(s.members.length, i, j));
        }
      }
    }
    s.members.forEach((m, i) => {
      if (validMask & (1 << i)) m.roundsDone = Math.min(s.rounds, (m.roundsDone || 0) + 1);
      /* 不在结算时清 activeMs：休息阶段还要显示「本轮每人专注了多久」。
         下一轮 focus 开始时再清。 */
      const last = m.segs[m.segs.length - 1];
      if (last && !last[2]) last[2] = now;
    });
    s.doneRound = s.round;
    s.validMask = validMask;
    s.pairMask = pairMask;
    s.lastNeedMs = need;
    s.lastValidCount = popcount(validMask);
    s.lastTickAt = now;
    const valid = s.members.filter((m, i) => !!(validMask & (1 << i))).map((m) => m.fp);
    return { valid: valid, needMs: need, validMask: validMask, pairMask: pairMask };
  }

  function validFps(s) {
    if (!s) return [];
    return s.members.filter((m, i) => !!(s.validMask & (1 << i))).map((m) => m.fp);
  }

  /* 我这一侧可以记账的同伴：只算「和我有有效配对」的人。 */
  function validPeersFor(s, fp) {
    if (!s) return [];
    const i = s.members.findIndex((m) => m.fp === fp);
    if (i < 0) return [];
    if (!(s.validMask & (1 << i))) return [];
    const out = [];
    s.members.forEach((m, j) => {
      if (j === i) return;
      if (!(s.validMask & (1 << j))) return;
      const bit = 1 << pairIndex(s.members.length, i, j);
      if (s.pairMask & bit) out.push(m.fp);
    });
    return out;
  }

  /**
   * 新建一轮会话。host 一定是第一个成员；其他成员由 host 按 join 消息补进来。
   * 返回 null 表示参数不成立（没有 sid / host）。
   */
  function create(opts) {
    const o = opts || {};
    const rawSid = String(o.sid || '');
    /* 不静默截断：40 个字符的 id 截成 32 后可能和另一个 id 撞车。 */
    const sid = rawSid.length > 32 ? '' : rawSid;
    const hostFp = cleanFp(o.hostFp);
    /* sid 必须和 sanitizeWire 同一口径：本地建得出、对端收不下的 id
       会让整个 state 被静默丢弃，表现成「发起了但没人看得到」。 */
    if (!/^[\w-]{6,32}$/.test(sid) || !hostFp) return null;
    const now = Number(o.now) || 0;
    const mode = normMode(o.mode);
    const rounds = int(o.rounds, 1, LIMITS.maxRounds, 4);
    const members = normMembers(o.members, now);
    if (!memberOf({ members: members }, hostFp)) {
      members.unshift({
        fp: hostFp, nick: cleanNick(o.hostNick), joinedAt: now, roundsDone: 0,
        activeMs: 0, online: true, leftAt: 0, segs: []
      });
    }
    const host = members.find((m) => m.fp === hostFp);
    if (host) host.online = true;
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
      lastTickAt: now,
      pausedPhase: '',
      autoAdvance: o.autoAdvance !== false,
      hostOnline: o.hostOnline !== false,
      startedAt: now,
      endedAt: 0,
      rev: 1,
      doneRound: 0,
      validMask: 0,
      pairMask: 0,
      lastNeedMs: focusNeedMs(mode.focus),
      lastValidCount: 0,
      cancelled: false,
      members: members.slice(0, LIMITS.maxMembers)
    };
  }

  /* 只看阶段，不看 baseAt：baseAt 在「暂停」时被清成 0，
     但 create(now: 0) 和测试里的假时钟也会从 0 开始 ——
     用 baseAt > 0 判断会把它们误当成暂停，计时永远不走。 */
  function isRunning(s) {
    return !!s && (s.phase === FOCUS || s.phase === BREAK);
  }

  function remaining(s, now) {
    if (!s) return 0;
    if (!isRunning(s)) return Math.max(0, Math.round(s.remainMs || 0));
    /* 用「见过的最大时间」推进：NTP 校时/手动改表把时钟拨回去时，
       倒计时不能跟着倒回去，否则一轮可以被无限延长。 */
    const nowMs = Math.max(Number(now) || 0, Number(s.lastTickAt) || 0);
    const dt = Math.max(0, nowMs - s.baseAt);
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
    s.lastTickAt = Number(now) || 0;
    for (const m of s.members) {
      const last = m.segs[m.segs.length - 1];
      if (last && !last[2]) last[2] = s.lastTickAt;
    }
    return true;
  }

  function resume(s, now) {
    if (!s || s.phase !== PAUSED) return false;
    s.phase = s.pausedPhase || FOCUS;
    s.pausedPhase = '';
    s.baseAt = Number(now) || 0;
    s.lastTickAt = s.baseAt;
    return true;
  }

  /* 把「当前阶段结束」这件事推进一格。
     hostOnline=false 时只允许走完当前轮，不再自动开下一轮。
     opts.skip=true 表示发起人手动跳过：推进阶段但不算完成。 */
  function advance(s, now, opts) {
    if (!s) return { completedRound: 0, ended: false };
    const t = Number(now) || 0;
    if (s.phase === FOCUS) {
      let done = { valid: [], needMs: focusNeedMs(s.mode.focus), validMask: 0, pairMask: 0 };
      if (!(opts && opts.skip)) done = completeFocus(s, t);
      else {
        s.members.forEach((m) => { m.activeMs = 0; m.segs = []; });
        s.validMask = 0;
        s.pairMask = 0;
        s.lastValidCount = 0;
        s.lastTickAt = t;
      }
      s.phase = BREAK;
      s.remainMs = s.mode.break * MIN;
      s.baseAt = t;
      s.lastTickAt = t;
      return {
        completedRound: (opts && opts.skip) ? 0 : s.round,
        ended: false,
        valid: done.valid,
        needMs: done.needMs,
        validMask: done.validMask,
        pairMask: done.pairMask
      };
    }
    if (s.phase === BREAK) {
      if (s.round < s.rounds && s.autoAdvance && s.hostOnline !== false) {
        s.round += 1;
        s.phase = FOCUS;
        s.remainMs = s.mode.focus * MIN;
        s.baseAt = t;
        s.lastTickAt = t;
        s.members.forEach((m) => { m.activeMs = 0; m.segs = []; });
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
    /* 记录时间高水位：即使只调 tick 不调 track，时钟回拨也不会让倒计时倒退。 */
    s.lastTickAt = Math.max(Number(now) || 0, Number(s.lastTickAt) || 0);
    if (!isRunning(s)) return { completedRound: 0, ended: false, changed: false };
    if (remaining(s, now) > 0) return { completedRound: 0, ended: false, changed: false };
    const r = advance(s, now);
    r.changed = true;
    return r;
  }

  /* host 点「跳过」：当前阶段直接算结束，但不该被当成「一起专注了」的证据。 */
  function skip(s, now) {
    if (!s || !isRunning(s)) return { completedRound: 0, ended: false, changed: false };
    const r = advance(s, now, { skip: true });
    r.changed = true;
    return r;
  }

  function finish(s, now, reason) {
    if (!s) return false;
    s.phase = DONE;
    s.remainMs = 0;
    s.baseAt = 0;
    s.endedAt = Number(now) || 0;
    s.cancelled = String(reason || '') === 'host-leave';
    return true;
  }

  /* ---------- 网络载荷 ---------- */

  const KINDS = ['state', 'join', 'leave', 'sync', 'end'];

  function maskOf(v, max) {
    if (typeof v === 'string') {
      const n = parseInt(v, 16);
      return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : 0;
    }
    return Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
  }

  /* 只收协议里允许的字段；mode/rounds/remain 全部钳到合法范围。
     返回 null 表示这条消息不该进状态机（而不是「用默认值兜底」）。 */
  function sanitizeWire(p) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
    const s = KINDS.indexOf(String(p.s || '')) >= 0 ? String(p.s) : '';
    if (!s) return null;
    /* 和 create 同口径：超长 id 不静默截断，避免两个 id 截完撞在一起。 */
    const sid = String(p.sid || '');
    if (!/^[\w-]{6,32}$/.test(sid)) return null;
    const out = { s: s, sid: sid };
    if (s === 'state') {
      const host = cleanFp(p.host);
      if (!host) return null;
      out.host = host;
      out.rev = int(p.rev, 0, 1e9, 0);
      out.mode = normMode(p.mode);
      out.rounds = int(p.rounds, 1, LIMITS.maxRounds, 4);
      out.round = int(p.round, 1, out.rounds, 1);
      out.phase = PHASES.indexOf(String(p.phase || '')) >= 0 ? String(p.phase) : FOCUS;
      out.remain = int(p.remain, 0, LIMITS.maxFocus * MIN, 0);
      out.members = normMembers(p.members, 0);
      out.auto = p.auto !== false;
      out.at = int(p.at, 0, 1e15, 0);
      out.doneRound = int(p.doneRound, 0, out.rounds, 0);
      out.valid = maskOf(p.valid, 255);
      out.pairs = maskOf(p.pairs, 0xfffffff);
      out.paused = PHASES.indexOf(String(p.paused || '')) >= 0 ? String(p.paused) : '';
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
      /* rev=0 也是合法值，不能用 `|| 1` 把它抬成 1。 */
      rev: Number.isFinite(Number(s.rev)) ? Number(s.rev) : 1,
      mode: [s.mode.focus, s.mode.break],
      rounds: s.rounds,
      round: s.round,
      phase: s.phase,
      paused: s.pausedPhase || '',
      remain: remaining(s, now),
      doneRound: s.doneRound || 0,
      valid: s.validMask || 0,
      pairs: (s.pairMask || 0).toString(16),
      members: s.members.map((m) => [
        m.fp, m.nick, m.joinedAt, m.roundsDone,
        Math.round(m.activeMs || 0), m.online ? 1 : 0, m.leftAt || 0
      ]),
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
      fresh.pausedPhase = wire.phase === PAUSED ? (wire.paused || FOCUS) : '';
      fresh.startedAt = wire.at || t;
      fresh.rev = wire.rev || 1;
      fresh.doneRound = wire.doneRound || 0;
      fresh.validMask = wire.valid || 0;
      fresh.pairMask = wire.pairs || 0;
      fresh.lastValidCount = popcount(fresh.validMask);
      fresh.lastTickAt = t;
      return fresh;
    }
    // 同一个会话：只接受同一个 host 的 state。
    if (wire.host !== s.hostFp) return s;
    s.rev = Math.max(s.rev || 0, wire.rev || 0);
    s.mode = wire.mode;
    s.rounds = wire.rounds;
    s.round = wire.round;
    s.phase = wire.phase;
    s.remainMs = Math.max(0, wire.remain - adjust);
    s.baseAt = (wire.phase === FOCUS || wire.phase === BREAK) ? t : 0;
    s.pausedPhase = wire.phase === PAUSED ? (wire.paused || s.pausedPhase || FOCUS) : '';
    s.autoAdvance = wire.auto;
    s.members = wire.members;
    s.doneRound = wire.doneRound || 0;
    s.validMask = wire.valid || 0;
    s.pairMask = wire.pairs || 0;
    s.lastValidCount = popcount(s.validMask);
    s.lastNeedMs = focusNeedMs(s.mode.focus);
    s.lastTickAt = t;
    s.hostOnline = true;
    return s;
  }

  function view(s, now) {
    if (!s) {
      return {
        active: false, sid: '', hostFp: '', selfFp: '', isHost: false, joined: false,
        phase: 'idle', round: 0, rounds: 0, remainMs: 0, totalMs: 0,
        mode: { focus: 25, break: 5 }, members: [], autoAdvance: true,
        hostOnline: true, done: false, cancelled: false,
        doneRound: 0, lastValidCount: 0, focusNeedMs: focusNeedMs(25),
        myActiveMs: 0, myValid: false, rev: 0
      };
    }
    const isHost = s.selfFp === s.hostFp;
    const mine = memberOf(s, s.selfFp);
    const myIndex = s.members.findIndex((m) => m.fp === s.selfFp);
    return {
      active: s.phase !== DONE && !s.cancelled,
      sid: s.sid,
      hostFp: s.hostFp,
      selfFp: s.selfFp,
      isHost: isHost,
      joined: isHost || !!mine,
      phase: s.phase,
      round: s.round,
      rounds: s.rounds,
      remainMs: remaining(s, now),
      totalMs: totalOf(s, s.phase === PAUSED ? (s.pausedPhase || FOCUS) : s.phase),
      mode: { focus: s.mode.focus, break: s.mode.break },
      members: s.members.map((m, i) => ({
        fp: m.fp, nick: m.nick, self: m.fp === s.selfFp,
        host: m.fp === s.hostFp, roundsDone: m.roundsDone,
        activeMs: Math.round(m.activeMs || 0),
        online: m.online !== false,
        valid: myIndex >= 0 ? !!(s.validMask & (1 << i)) : false
      })),
      autoAdvance: s.autoAdvance,
      hostOnline: s.hostOnline !== false,
      done: s.phase === DONE,
      cancelled: !!s.cancelled,
      doneRound: s.doneRound || 0,
      lastValidCount: s.lastValidCount || 0,
      focusNeedMs: s.lastNeedMs || focusNeedMs(s.mode.focus),
      myActiveMs: Math.round((mine && mine.activeMs) || 0),
      myValid: myIndex >= 0 ? !!(s.validMask & (1 << myIndex)) : false,
      rev: s.rev || 0
    };
  }

  return {
    FOCUS, BREAK, PAUSED, DONE, PHASES, LIMITS, MIN, MIN_VALID,
    normMode, focusNeedMs, sanitizeWire, create, remaining, totalOf,
    pause, resume, tick, skip, finish, advance,
    addMember, removeMember, memberOf, markPresence, expireSeats, track,
    completeFocus, validFps, validPeersFor, pairIndex, popcount,
    toWire, applyState, view
  };
});
