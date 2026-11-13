/* ============================================================
 * 火花系统 · 纯计算（M4）
 * ------------------------------------------------------------
 * 不碰 Electron / fs / DOM，也不自己读系统时间。
 *
 * 核心规则（和文档一致的部分）：
 *   - 双方各记一本「活跃日」账，连续段取交集；
 *   - 单方改系统时间只能让自己多一天，对方没有，交集不变；
 *   - 保护卡补一个缺口；冻结期内不检查断签、也不涨天数；
 *   - 火花值 = 已确认活跃日 × 10 + 任务奖励 bonus（确定性，不能由单方刷）；
 *   - 所有日期按 UTC 结算（北京时间每天 08:00 换日）。
 *
 * 简化：深化版里的「逐事件双方确认摘要」没做；互动账本现在维护日级
 * confirmation（收到对方的 spark-day 就确认当天），UI 显示已确认天数。
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.__QC = root.__QC || {}).sparkCalc = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MAX_DAYS = 400;
  /* 一次同步最多带 400 天：30 天位图装不下 100/365 天的徽章，
   直接带日期数组，最坏 400×13≈5.2KB，仍在好友通道 8KB 以内。 */
  const WIRE_DAYS = 400;
  const VALUES = [0, 100, 300, 800, 2000, 5000];
  const LEVEL_NAMES = ['火星', '火苗', '火花', '烈火', '熔岩', '长明'];
  const BADGES = [
    { days: 365, name: '长明' },
    { days: 100, name: '熔岩' },
    { days: 30, name: '烈火' },
    { days: 7, name: '火花' },
    { days: 3, name: '小火苗' }
  ];
  const KINDS = ['msg', 'interact', 'study', 'game', 'visit'];
  const DAILY_CAP = { msg: 1, interact: 1, study: 3, game: 5, visit: 1 };
  const DAY_MS = 24 * 60 * 60 * 1000;

  function dayOf(ms) {
    const d = new Date(Number(ms) || 0);
    if (Number.isNaN(d.getTime())) return '';
    return d.toISOString().slice(0, 10);
  }
  function todayUTC(now) { return dayOf(now); }

  function validDay(s) {
    const v = String(s == null ? '' : s);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const t = Date.parse(v + 'T00:00:00.000Z');
    if (!Number.isFinite(t)) return false;
    /* Date.parse 会把 2026-02-30 归一成 03-02。必须回环比对，
       否则「不存在的日期」会混进活跃日集合，连续段和日历都会错位。 */
    return new Date(t).toISOString().slice(0, 10) === v;
  }

  function dayMs(day) {
    return Date.parse(day + 'T00:00:00.000Z');
  }

  function addDays(day, n) {
    if (!validDay(day)) return '';
    return new Date(dayMs(day) + Number(n) * DAY_MS).toISOString().slice(0, 10);
  }

  function diffDays(a, b) {
    if (!validDay(a) || !validDay(b)) return 0;
    return Math.round((dayMs(a) - dayMs(b)) / DAY_MS);
  }

  function uniqSorted(list, today) {
    const out = [];
    const seen = new Set();
    const cap = today ? addDays(today, -MAX_DAYS) : '';
    for (const raw of (Array.isArray(list) ? list : [])) {
      const d = String(raw || '');
      if (!validDay(d) || seen.has(d)) continue;
      /* 未来日期只容忍一天（时区边界），再多就是改表 */
      if (today && diffDays(d, today) > 1) continue;
      if (cap && d < cap) continue;
      seen.add(d);
      out.push(d);
    }
    out.sort();
    return out;
  }

  function emptyRecord() {
    return {
      own: [],
      peer: [],
      counts: {},
      cards: 0,
      grantedAt: '',
      frozenUntil: '',
      frozenFrom: '',
      frozenDays: [],
      protectedDays: [],
      bonus: 0,
      lastSyncAt: 0,
      remindAt: 0
    };
  }

  function normalizeRecord(rec) {
    const r = rec && typeof rec === 'object' ? rec : emptyRecord();
    r.own = Array.isArray(r.own) ? r.own.slice() : [];
    r.peer = Array.isArray(r.peer) ? r.peer.slice() : [];
    r.counts = r.counts && typeof r.counts === 'object' ? r.counts : {};
    r.cards = Math.max(0, Math.min(2, Math.round(Number(r.cards) || 0)));
    r.grantedAt = validDay(r.grantedAt) ? r.grantedAt : '';
    r.frozenUntil = validDay(r.frozenUntil) ? r.frozenUntil : '';
    r.frozenFrom = validDay(r.frozenFrom) ? r.frozenFrom : '';
    /* 不做未来过滤：normalizeRecord 没有注入时钟，拿真实 now 过滤会把
       测试/跨时区里的冻结日裁掉。只校验格式、去重、限长。 */
    r.frozenDays = uniqSorted(r.frozenDays, '').slice(-MAX_DAYS);
    r.protectedDays = Array.isArray(r.protectedDays) ? r.protectedDays.slice() : [];
    r.bonus = Math.max(0, Math.min(100000, Math.round(Number(r.bonus) || 0)));
    r.lastSyncAt = Number(r.lastSyncAt) || 0;
    r.remindAt = Number(r.remindAt) || 0;
    return r;
  }

  /* 交集：只有双方都记过的日子才算「一起活跃」。 */
  function confirmedDays(rec, today) {
    const r = normalizeRecord(rec);
    const t = validDay(today) ? today : todayUTC(Date.now());
    const own = uniqSorted(r.own, t);
    const peer = new Set(uniqSorted(r.peer, t));
    return own.filter((d) => peer.has(d));
  }

  function streakInfo(days, today) {
    const t = validDay(today) ? today : '';
    const set = new Set(Array.isArray(days) ? days : []);
    let cursor = t;
    let pending = false;
    if (!set.has(t)) {
      cursor = addDays(t, -1);
      pending = true;
    }
    let n = 0;
    while (cursor && set.has(cursor)) {
      n += 1;
      cursor = addDays(cursor, -1);
    }
    return { n: n, pending: n > 0 && pending, today: set.has(t) };
  }

  function bestStreak(days) {
    const list = (Array.isArray(days) ? days : []).slice().sort();
    let best = 0;
    let run = 0;
    let prev = '';
    for (const d of list) {
      if (!validDay(d)) continue;
      run = (prev && diffDays(d, prev) === 1) ? run + 1 : 1;
      if (run > best) best = run;
      prev = d;
    }
    return best;
  }

  function levelOf(value) {
    const v = Math.max(0, Number(value) || 0);
    let lv = 1;
    for (let i = 0; i < VALUES.length; i++) {
      if (v >= VALUES[i]) lv = i + 1;
    }
    return { level: lv, name: LEVEL_NAMES[lv - 1] || LEVEL_NAMES[0], next: VALUES[lv] || 0 };
  }

  function valueOf(days, bonus) {
    return (Array.isArray(days) ? days.length : 0) * 10 + Math.max(0, Math.round(Number(bonus) || 0));
  }

  /* 任务奖励：只加值，不加天数，也不影响连续段。 */
  function addBonus(rec, n) {
    const r = normalizeRecord(rec);
    const add = Math.max(0, Math.min(10000, Math.round(Number(n) || 0)));
    r.bonus = Math.max(0, Math.min(100000, (r.bonus || 0) + add));
    return { ok: true, bonus: r.bonus, added: add };
  }

  function weekStartDay(day) {
    const d = String(day || '');
    if (!validDay(d)) return '';
    const ms = Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
    const dow = (new Date(ms).getUTCDay() + 6) % 7;   // 周一=0
    return addDays(d, -dow);
  }

  function weekDays(day) {
    const start = weekStartDay(day);
    if (!start) return [];
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }

  function badgeOf(streak) {
    for (const b of BADGES) if (streak >= b.days) return b.name;
    return '';
  }

    /* 冻结期间每天结算一次：把已经过去的冻结日记进 frozenDays。
     连续段用它补齐，火花值不用它 —— 冻结是「别断签」，不是「白拿天数」。 */
  function settleFreeze(rec, today) {
  const r = normalizeRecord(rec);
  const t = validDay(today) ? today : todayUTC(Date.now());
  if (!r.frozenFrom || !r.frozenUntil) return { added: 0 };
  const to = addDays(t, -1) < r.frozenUntil ? addDays(t, -1) : r.frozenUntil;
  if (!to || to < r.frozenFrom) return { added: 0 };
  const set = new Set(r.frozenDays);
  let added = 0;
  let d = r.frozenFrom;
  let guard = 0;
  while (d && d <= to && guard++ < MAX_DAYS) {
    if (!set.has(d)) { set.add(d); added += 1; }
    d = addDays(d, 1);
  }
  r.frozenDays = [...set].sort().slice(-MAX_DAYS);
    return { added: added };
  }

  function frozen(rec, today) {
    const r = normalizeRecord(rec);
    return !!(r.frozenUntil && validDay(today) && r.frozenUntil >= today);
  }

  /* 记一天到「自己这本账」。冻结期内不涨；未来超过一天丢弃。 */
  function addOwn(rec, day, today) {
    const r = normalizeRecord(rec);
    const t = validDay(today) ? today : todayUTC(Date.now());
    const d = String(day || '');
    if (!validDay(d)) return { ok: false, reason: 'bad-day' };
    if (diffDays(d, t) > 1) return { ok: false, reason: 'future' };
    if (frozen(r, t)) return { ok: false, reason: 'frozen' };
    if (r.own.indexOf(d) >= 0) return { ok: true, added: false };
    r.own.push(d);
    r.own = uniqSorted(r.own, t);
    return { ok: true, added: true };
  }

  function addPeer(rec, day, today) {
    const r = normalizeRecord(rec);
    const t = validDay(today) ? today : todayUTC(Date.now());
    const d = String(day || '');
    if (!validDay(d) || diffDays(d, t) > 1) return { ok: false, reason: 'bad-day' };
    /* 冻结期内不涨：对方送来的日期也不收，等解冻后的同步再补。 */
    if (frozen(r, t)) return { ok: false, reason: 'frozen' };
    if (r.peer.indexOf(d) >= 0) return { ok: true, added: false };
    r.peer.push(d);
    r.peer = uniqSorted(r.peer, t);
    return { ok: true, added: true };
  }

  /* 一条互动事件 → 当天计数 + 自己这本账。
     每天每类有次数上限；超出只记数，不再影响活跃日。 */
  function applyEvent(rec, event, today) {
    const r = normalizeRecord(rec);
    const t = validDay(today) ? today : todayUTC(Date.now());
    const ev = event || {};
    const kind = KINDS.indexOf(String(ev.kind || '')) >= 0 ? String(ev.kind) : '';
    const day = validDay(ev.day) ? String(ev.day) : t;
    if (!kind) return { ok: false, reason: 'bad-kind' };
    if (diffDays(day, t) > 1) return { ok: false, reason: 'future' };
    if (frozen(r, t)) return { ok: false, reason: 'frozen' };
    const row = r.counts[day] && typeof r.counts[day] === 'object' ? r.counts[day] : {};
    const count = Math.max(0, Number(row[kind]) || 0);
    row[kind] = count + 1;
    r.counts[day] = row;
    /* counts 只留最近 60 天，避免 JSON 无限长 */
    const cutoff = addDays(t, -60);
    for (const d of Object.keys(r.counts)) if (d < cutoff) delete r.counts[d];
    let added = false;
    if (count < (DAILY_CAP[kind] || 1)) {
      const a = addOwn(r, day, t);
      added = !!a.added;
    }
    return { ok: true, added: added, count: row[kind] };
  }

  /* 某天某一类已经记了几次（UI 用「今日已续 / 还差一次」）。 */
  function countOf(rec, day, kind) {
    const r = normalizeRecord(rec);
    const row = r.counts && r.counts[day];
    return row && Number(row[kind]) ? Number(row[kind]) : 0;
  }

  /* 30 天同步载荷：只带日期，不带分数；分数由日期推导，单方改不了。 */
  function syncPayload(rec, today) {
    const days = confirmedDays(rec, today);
    const last = days.length ? days[days.length - 1] : '';
    return {
      days: days.slice(-WIRE_DAYS),
      best: bestStreak(days),
      last: last,
      value: valueOf(days)
    };
  }

  /* 收到对方的同步：并进 peer 集合，只用于扩大交集；不用它覆盖本地。 */
  function mergeSync(rec, payload, today) {
    const r = normalizeRecord(rec);
    const t = validDay(today) ? today : todayUTC(Date.now());
    if (frozen(r, t)) return { added: 0, frozen: true };
    const list = payload && Array.isArray(payload.days) ? payload.days : [];
    let added = 0;
    for (const d of list) {
      if (!validDay(d)) continue;
      if (diffDays(d, t) > 1) continue;
      if (r.peer.indexOf(d) >= 0) continue;
      r.peer.push(d);
      added += 1;
    }
    r.peer = uniqSorted(r.peer, t);
    return { added: added };
  }

  /* 保护卡：连续 ≥7 天断了昨天，且手里有卡 → 补昨天。
     两边各自执行同一条规则，所以交集里也会出现这一天。 */
  function autoProtect(rec, today) {
    const r = normalizeRecord(rec);
    const t = validDay(today) ? today : todayUTC(Date.now());
    if (frozen(r, t)) return { used: false, reason: 'frozen' };
    if (r.cards <= 0) return { used: false, reason: 'no-card' };
    const days = confirmedDays(r, t);
    const set = new Set(days);
    if (set.has(t)) return { used: false, reason: 'today-ok' };
    const yesterday = addDays(t, -1);
    if (set.has(yesterday)) return { used: false, reason: 'not-broken' };
    const before = addDays(t, -2);
    const beforeStreak = streakInfo(days.filter((d) => d <= before), before).n;
    if (beforeStreak < 7) return { used: false, reason: 'too-short' };
    const a = addOwn(r, yesterday, t);
    const b = addPeer(r, yesterday, t);
    if (!a.added && !b.added) return { used: false, reason: 'already' };
    r.cards -= 1;
    if (r.protectedDays.indexOf(yesterday) < 0) r.protectedDays.push(yesterday);
    r.protectedDays = uniqSorted(r.protectedDays, t);
    return { used: true, day: yesterday, left: r.cards };
  }

  /* 发卡：每 30 个账本日一张，最多两张。 */
  function grantCards(rec, today) {
    const r = normalizeRecord(rec);
    const t = validDay(today) ? today : todayUTC(Date.now());
    if (!r.grantedAt) { r.grantedAt = t; return { granted: 0 }; }
    const periods = Math.floor(diffDays(t, r.grantedAt) / 30);
    if (periods <= 0) return { granted: 0 };
    const want = Math.min(2, r.cards + periods);
    const granted = want - r.cards;
    r.cards = want;
    r.grantedAt = addDays(r.grantedAt, periods * 30);
    return { granted: granted };
  }

  function freeze(rec, days, today) {
    const r = normalizeRecord(rec);
    const t = validDay(today) ? today : todayUTC(Date.now());
    const n = Math.max(1, Math.min(7, Math.round(Number(days) || 7)));
    r.frozenUntil = addDays(t, n - 1);
    r.frozenFrom = t;
    return { until: r.frozenUntil, from: r.frozenFrom };
  }

  function unfreeze(rec) {
    const r = normalizeRecord(rec);
    r.frozenUntil = '';
    r.frozenFrom = '';
    return { ok: true };
  }

  /* 30 天日历：active / protected / frozen / empty。 */
  function calendar(rec, today, n) {
    const r = normalizeRecord(rec);
    const t = validDay(today) ? today : todayUTC(Date.now());
    const days = new Set(confirmedDays(r, t));
    const frozenSet = new Set(r.frozenDays || []);
    const prot = new Set(r.protectedDays || []);
    const count = Math.max(1, Math.min(60, Number(n) || 30));
    const out = [];
    for (let i = count - 1; i >= 0; i--) {
      const d = addDays(t, -i);
      let state = 'empty';
      if (frozenSet.has(d)) state = 'frozen';
      else if (days.has(d)) state = prot.has(d) ? 'protected' : 'active';
      /* 未来且在冻结区间里的日子也标出来，用户能看到「这几天不用管」。 */
      else if (d >= t && frozen(r, d)) state = 'frozen';
      out.push({ day: d, state: state, dow: new Date(dayMs(d)).getUTCDay() });
    }
    return out;
  }

  function summary(rec, today) {
    const r = normalizeRecord(rec);
    const t = validDay(today) ? today : todayUTC(Date.now());
    const days = confirmedDays(r, t);
    /* 连续段把冻结日也算上：冻结的意义就是「这几天不算断」。
       价值和天数仍只由真实互动推导，避免冻结变成刷分。 */
    const streakDays = [...new Set(days.concat(r.frozenDays || []))].sort();
    const st = streakInfo(streakDays, t);
    const value = valueOf(days, r.bonus);
    const lv = levelOf(value);
    return {
      days: days,
      dayCount: days.length,
      last: days.length ? days[days.length - 1] : '',
      streak: st.n,
      pending: st.pending,
      today: st.today,
      best: bestStreak(streakDays),
      value: value,
      bonus: r.bonus,
      level: lv.level,
      levelName: lv.name,
      next: lv.next,
      badge: badgeOf(st.n),
      cards: r.cards,
      frozenUntil: r.frozenUntil,
      frozenFrom: r.frozenFrom,
      frozenDays: (r.frozenDays || []).length,
      frozen: frozen(r, t),
      protectedDays: r.protectedDays.slice()
    };
  }

  function sanitizeWire(p) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
    const kind = String(p.k || '');
    if (kind === 'day') {
      const d = String(p.day || '');
      return validDay(d) ? { k: 'day', day: d } : null;
    }
    if (kind === 'sync') {
      const days = Array.isArray(p.days) ? p.days.filter(validDay).slice(-WIRE_DAYS) : [];
      return {
        k: 'sync', days: days,
        best: Math.max(0, Math.min(400, Math.round(Number(p.best) || 0))),
        last: validDay(p.last) ? String(p.last) : '',
        value: Math.max(0, Math.round(Number(p.value) || 0))
      };
    }
    if (kind === 'freeze') {
      const d = String(p.until || '');
      return validDay(d) ? { k: 'freeze', until: d } : null;
    }
    if (kind === 'unfreeze') return { k: 'unfreeze' };
    return null;
  }

  return {
    MAX_DAYS, WIRE_DAYS, VALUES, LEVEL_NAMES, BADGES, KINDS, DAILY_CAP,
    dayOf, todayUTC, validDay, addDays, diffDays, uniqSorted,
    emptyRecord, normalizeRecord, confirmedDays, streakInfo, bestStreak,
    levelOf, valueOf, addBonus, badgeOf, frozen, settleFreeze, addOwn, addPeer, applyEvent, countOf,
    weekStartDay, weekDays,
    syncPayload, mergeSync, autoProtect, grantCards, freeze, unfreeze,
    calendar, summary, sanitizeWire
  };
});
