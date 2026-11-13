/* ============================================================
 * 亲密关系 · 纯计算（M5）
 * ------------------------------------------------------------
 * 不碰 Electron、不碰 DOM、不读系统时间。
 * 这里只有：类型额度、等级称号、亲密度权重、纪念日、称呼清洗、
 * 协议载荷清洗，以及 canOffer 这类纯判断。
 *
 * 关系是火花的容器，不是火花的替代：
 * 火花天数仍由 spark-calc 算，这里只负责「这段关系叫什么」。
 * ============================================================ */
'use strict';

const crypto = require('crypto');

const DAY_MS = 24 * 60 * 60 * 1000;

const TYPES = ['cp', 'best', 'bro', 'family'];

const TYPE_INFO = {
  cp: { label: '情侣', limit: 1, frame: '双心框', note: '一个人只能有一位情侣' },
  best: { label: '闺蜜 / 死党', limit: 2, frame: '同款框', note: '最多两位，可以有两个最好的朋友' },
  bro: { label: '兄弟 / 搭子', limit: 2, frame: '并肩框', note: '最多两位，一起玩的那种' },
  family: { label: '家人', limit: 4, frame: '暖屋框', note: '最多四位，家里人' }
};

const LIMITS = { cp: 1, best: 2, bro: 2, family: 4 };

/* 等级只看亲密度；称号按类型换文案，但等级数字是同一套。 */
const LEVELS = [0, 200, 800, 2000, 5000];

const TITLES = {
  cp: ['初识', '心动', '恋爱中', '亲密', '挚爱'],
  best: ['初识', '聊得来', '好朋友', '无话不谈', '灵魂搭子'],
  bro: ['初识', '搭子', '老铁', '生死之交', '过命'],
  family: ['初识', '常联系', '一家人', '至亲', '血脉']
};

/* 亲密度只用于称号，作弊动机低；仍然按日封顶，避免一次刷满。 */
const WEIGHTS = { msg: 1, interact: 2, game: 3, visit: 4, study: 5 };
const DAILY_CAP = 50;

const INVITE_TTL = 7 * DAY_MS;
const END_KEEP = 30 * DAY_MS;
const REBIND_BLOCK = 7 * DAY_MS;
const MAX_NICK = 6;
  /* 同时挂着的「别人发给我」的邀请上限。再多也没有 UI 能处理过来。 */
  const MAX_PENDING_IN = 24;

const STATES = ['offered', 'accepting', 'active', 'ended', 'expired', 'declined'];

function sha256(s) {
  return crypto.createHash('sha256').update(String(s)).digest('hex');
}

/* 每次邀请随机 128 位，而不是由两个人算出来：
   同一对好友可以反复绑定/解除，旧 accept 不能把已解除的关系复活。 */
function newBondId() {
  return crypto.randomBytes(16).toString('hex');
}

function pairKey(a, b) {
  const ids = [String(a || ''), String(b || '')].filter(Boolean).sort();
  if (ids.length !== 2) return '';
  return sha256('qc-pair|' + ids.join('|')).slice(0, 32);
}

/* offer / accept / commit 共用的摘要：双方都能独立算出同一个值。
   它证明「我们说的是同一场邀请」，不替代签名（签名在好友通道里）。 */
function commitDigest(bondId, type, pk, generation) {
  return sha256('qc-bond-commit|' + String(bondId) + '|' + String(type) + '|' +
    String(pk) + '|' + String(generation)).slice(0, 32);
}

function sanitizeType(t) {
  const v = String(t || '');
  return TYPES.indexOf(v) >= 0 ? v : '';
}

function typeLabel(t) {
  const info = TYPE_INFO[sanitizeType(t)];
  return info ? info.label : '关系';
}

function limitOf(t) {
  const id = sanitizeType(t);
  return id ? LIMITS[id] : 0;
}

function levelOf(intimacy) {
  const n = Math.max(0, Math.floor(Number(intimacy) || 0));
  let lv = 1;
  for (let i = 0; i < LEVELS.length; i++) if (n >= LEVELS[i]) lv = i + 1;
  return lv;
}

function titleOf(type, level) {
  const t = sanitizeType(type) || 'cp';
  const list = TITLES[t] || TITLES.cp;
  const i = Math.max(1, Math.min(list.length, Math.floor(Number(level) || 1))) - 1;
  return list[i];
}

function levelFloor(level) {
  const i = Math.max(1, Math.min(LEVELS.length, Math.floor(Number(level) || 1))) - 1;
  return LEVELS[i];
}

function levelNext(level) {
  const i = Math.floor(Number(level) || 1);
  return i >= LEVELS.length ? 0 : LEVELS[i];
}

/* 字素切分：一个 emoji 或组合字算一个，不能按 UTF-16 长度切。 */
function graphemes(s) {
  const str = String(s == null ? '' : s);
  if (!str) return [];
  try {
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
      const seg = new Intl.Segmenter('zh', { granularity: 'grapheme' });
      return [...seg.segment(str)].map((x) => x.segment);
    }
  } catch (e) {}
  return Array.from(str);
}

function graphemeCount(s) {
  return graphemes(s).length;
}

function sliceGraphemes(s, n) {
  return graphemes(s).slice(0, Math.max(0, Math.floor(n) || 0)).join('');
}

function sanitizeNickname(v) {
  const clean = String(v == null ? '' : v)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim();
  return sliceGraphemes(clean, MAX_NICK);
}

function isLeap(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(y, m) {
  return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1] || 0;
}

/* 纪念日只存月日。02-29 在平年按 02-28 提醒，和设置页文案一致。 */
function sanitizeMonthDay(v) {
  const m = /^(\d{2})-(\d{2})$/.exec(String(v || ''));
  if (!m) return '';
  const mo = Number(m[1]);
  const d = Number(m[2]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
  const max = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  if (d > max) return '';
  return m[1] + '-' + m[2];
}

function monthDayOf(ms) {
  const d = new Date(Number(ms) || Date.now());
  return String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
}

function utcMidnight(ms) {
  const d = new Date(Number(ms) || Date.now());
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/* 下一次纪念日：今天就是则返回今天（daysLeft=0）。 */
function nextAnniversary(md, now) {
  const day = sanitizeMonthDay(md);
  if (!day) return null;
  const nowMs = Number(now) || Date.now();
  const today = utcMidnight(nowMs);
  const y = new Date(today).getUTCFullYear();
  const mo = Number(day.slice(0, 2));
  const dd = Number(day.slice(3, 5));
  function at(year) {
    let d = dd;
    if (mo === 2 && d === 29 && !isLeap(year)) d = 28;
    return Date.UTC(year, mo - 1, d);
  }
  let next = at(y);
  if (next < today) next = at(y + 1);
  return {
    md: day,
    at: next,
    daysLeft: Math.round((next - today) / DAY_MS),
    isToday: next === today
  };
}

function daysSince(since, now) {
  const a = Number(since) || 0;
  if (!a) return 1;
  return Math.max(1, Math.floor((Number(now) - a) / DAY_MS) + 1);
}

/* ---------------- 记录与额度 ---------------- */

function normalizeBond(rec) {
  const r = rec && typeof rec === 'object' ? rec : {};
  const bondId = /^[a-f0-9]{32}$/.test(String(r.bondId || '')) ? String(r.bondId) : '';
  const type = sanitizeType(r.type);
  if (!bondId || !type) return null;
  const state = STATES.indexOf(String(r.state)) >= 0 ? String(r.state) : 'offered';
  const since = Number(r.since) || 0;
  const generation = Math.max(1, Math.min(9999, Math.floor(Number(r.generation) || 1)));
  const daily = {};
  if (r.daily && typeof r.daily === 'object') {
    for (const k of Object.keys(r.daily)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) continue;
      const n = Math.max(0, Math.min(DAILY_CAP, Math.floor(Number(r.daily[k]) || 0)));
      if (n) daily[k] = n;
    }
  }
  const peerWear = r.peerWear && typeof r.peerWear === 'object' ? {
    outfit: String(r.peerWear.outfit || 'none').slice(0, 24),
    hat: String(r.peerWear.hat || 'none').slice(0, 24)
  } : null;
  return {
    bondId: bondId,
    peerFp: String(r.peerFp || ''),
    type: type,
    state: state,
    since: since,
    activeAt: Number(r.activeAt) || 0,
    endedAt: Number(r.endedAt) || 0,
    createdAt: Number(r.createdAt) || 0,
    expiresAt: Number(r.expiresAt) || 0,
    incoming: r.incoming === true,
    recovered: r.recovered === true,
    generation: generation,
    digest: /^[a-f0-9]{32}$/.test(String(r.digest || '')) ? String(r.digest) : '',
    nickname: sanitizeNickname(r.nickname),
    anniversary: sanitizeMonthDay(r.anniversary) || monthDayOf(since || Date.now()),
    intimacy: Math.max(0, Math.floor(Number(r.intimacy) || 0)),
    daily: daily,
    seen: Array.isArray(r.seen) ? r.seen.filter((x) => /^[a-f0-9]{24}$/.test(String(x))).slice(-800) : [],
    shareWear: r.shareWear === true,
    peerWear: peerWear,
    endDelivered: r.endDelivered === true,
    lastSentAt: Number(r.lastSentAt) || 0,
    lastRemindDay: String(r.lastRemindDay || ''),
    lastWearAt: Number(r.lastWearAt) || 0
  };
}

function normalizeTombstone(t) {
  const r = t && typeof t === 'object' ? t : {};
  if (!/^[a-f0-9]{32}$/.test(String(r.bondId || ''))) return null;
  return {
    bondId: String(r.bondId),
    pairKey: String(r.pairKey || '').slice(0, 32),
    type: sanitizeType(r.type),
    generation: Math.max(1, Math.floor(Number(r.generation) || 1)),
    endedAt: Number(r.endedAt) || 0
  };
}

/* 某个类型已占几个名额。
   includeIncoming=false：只算「我主动的名额」，用于发起前检查；
   includeIncoming=true：连收到的邀请一起算，用于同意前检查。 */
function countType(bonds, type, includeIncoming) {
  const t = sanitizeType(type);
  let n = 0;
  for (const b of (Array.isArray(bonds) ? bonds : [])) {
    if (!b || b.type !== t) continue;
    if (b.state === 'active') { n += 1; continue; }
    if (b.state !== 'offered' && b.state !== 'accepting') continue;
    if (includeIncoming || !b.incoming) n += 1;
  }
  return n;
}

function hasActiveWith(bonds, peerFp) {
  for (const b of (Array.isArray(bonds) ? bonds : [])) {
    if (b && b.peerFp === peerFp && b.state === 'active') return b;
  }
  return null;
}

function pendingWith(bonds, peerFp) {
  for (const b of (Array.isArray(bonds) ? bonds : [])) {
    if (!b || b.peerFp !== peerFp) continue;
    if (b.state === 'offered' || b.state === 'accepting') return b;
  }
  return null;
}

function canOffer(bonds, peerFp, type, now) {
  const t = sanitizeType(type);
  if (!t) return { ok: false, reason: 'bad-type' };
  const fp = String(peerFp || '');
  if (!fp) return { ok: false, reason: 'bad-peer' };
  if (countType(bonds, t, false) >= LIMITS[t]) return { ok: false, reason: 'limit' };
  if (hasActiveWith(bonds, fp)) return { ok: false, reason: 'already-bound' };
  if (pendingWith(bonds, fp)) return { ok: false, reason: 'pending' };
  const at = Number(now) || Date.now();
  for (const b of (Array.isArray(bonds) ? bonds : [])) {
    if (!b || b.peerFp !== fp || b.type !== t || b.state !== 'ended') continue;
    if (at - (b.endedAt || 0) < REBIND_BLOCK) return { ok: false, reason: 'cooldown' };
  }
  return { ok: true };
}

/* 解除后 7 天内不许和同一人重建同一类型。发起和收邀请两个方向都要查，
   否则对方换个新 bondId 发过来就能绕过本机的冷却。 */
function rebindBlocked(bonds, peerFp, type, now) {
  const t = sanitizeType(type);
  const fp = String(peerFp || '');
  if (!t || !fp) return false;
  const at = Number(now) || Date.now();
  return (Array.isArray(bonds) ? bonds : []).some((b) =>
    b && b.peerFp === fp && b.type === t && b.state === 'ended' &&
    at - (b.endedAt || 0) < REBIND_BLOCK);
}

/* 同意前看的是「已生效 + 我自己正在发起的」；别的来信邀请还没占名额，
   否则两个人同时申请 cp 时，第二条会在同意前就被自己挡掉。 */
function canAccept(bonds, type) {
  const t = sanitizeType(type);
  if (!t) return { ok: false, reason: 'bad-type' };
  if (countType(bonds, t, false) >= LIMITS[t]) return { ok: false, reason: 'limit' };
  return { ok: true };
}

/* 同款：只在双方都允许、且 outfit/hat 的稳定 assetId 完全一致时成立。
   颜色相近、同一个槽位都为空都不算。 */
function sameOutfit(mine, theirs, bothAllowed) {
  if (!bothAllowed) return false;
  const a = mine && typeof mine === 'object' ? mine : {};
  const b = theirs && typeof theirs === 'object' ? theirs : {};
  const slots = ['outfit', 'hat'];
  let match = 0;
  for (const k of slots) {
    const x = String(a[k] || 'none');
    const y = String(b[k] || 'none');
    if (x === 'none' && y === 'none') continue;
    if (x !== y) return false;
    match += 1;
  }
  return match > 0;
}

function wearOf(w) {
  const o = w && typeof w === 'object' ? w : {};
  const pick = (v) => {
    const s = String(v || 'none');
    return /^[a-z0-9_-]{1,24}$/i.test(s) ? s : 'none';
  };
  return { outfit: pick(o.outfit), hat: pick(o.hat) };
}

function summary(bond, now) {
  const b = normalizeBond(bond);
  if (!b) return null;
  const at = Number(now) || Date.now();
  const level = levelOf(b.intimacy);
  return {
    level: level,
    title: titleOf(b.type, level),
    levelFloor: levelFloor(level),
    levelNext: levelNext(level),
    days: daysSince(b.since, at),
    anniversary: nextAnniversary(b.anniversary, at)
  };
}

/* ---------------- 协议载荷清洗 ---------------- */

function shortReason(v) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40);
}

function sanitizeWire(payload, nowMs) {
  const p = payload && typeof payload === 'object' ? payload : {};
  const k = String(p.k || '');
  const bondId = /^[a-f0-9]{32}$/.test(String(p.bondId || '')) ? String(p.bondId) : '';
  if (!bondId) return null;
  if (k === 'offer') {
    const type = sanitizeType(p.type);
    if (!type) return null;
    const since = Number(p.since);
    const now = Number(nowMs) || Date.now();
    if (!Number.isFinite(since) || since < now - 400 * DAY_MS || since > now + DAY_MS) return null;
    const generation = Math.max(1, Math.min(9999, Math.floor(Number(p.generation) || 1)));
    const digest = /^[a-f0-9]{32}$/.test(String(p.digest || '')) ? String(p.digest) : '';
    if (!digest) return null;
    return {
      k: 'offer', bondId: bondId, type: type, since: since,
      generation: generation, digest: digest,
      nickname: sanitizeNickname(p.nickname),
      anniversary: sanitizeMonthDay(p.anniversary) || monthDayOf(since)
    };
  }
  if (k === 'accept' || k === 'commit' || k === 'ack' || k === 'endAck') {
    const digest = /^[a-f0-9]{32}$/.test(String(p.digest || '')) ? String(p.digest) : '';
    return { k: k, bondId: bondId, digest: digest };
  }
  if (k === 'decline' || k === 'end') {
    return { k: k, bondId: bondId, reason: shortReason(p.reason) };
  }
  if (k === 'sync') {
    const state = String(p.state || '');
    if (state !== 'active' && state !== 'ended') return null;
    const type = sanitizeType(p.type);
    if (!type) return null;
    const since = Number(p.since) || 0;
    return {
      k: 'sync', bondId: bondId, type: type, state: state, since: since,
      generation: Math.max(1, Math.min(9999, Math.floor(Number(p.generation) || 1))),
      anniversary: sanitizeMonthDay(p.anniversary)
    };
  }
  if (k === 'wear') {
    if (p.off === true) return { k: 'wear', bondId: bondId, off: true };
    const w = wearOf(p);
    return { k: 'wear', bondId: bondId, off: false, outfit: w.outfit, hat: w.hat };
  }
  return null;
}

module.exports = {
  DAY_MS,
  TYPES,
  TYPE_INFO,
  LIMITS,
  LEVELS,
  TITLES,
  WEIGHTS,
  DAILY_CAP,
  INVITE_TTL,
  END_KEEP,
  REBIND_BLOCK,
  MAX_NICK, MAX_PENDING_IN,
  STATES,
  sha256,
  newBondId,
  pairKey,
  commitDigest,
  sanitizeType,
  typeLabel,
  limitOf,
  levelOf,
  titleOf,
  levelFloor,
  levelNext,
  graphemes,
  graphemeCount,
  sliceGraphemes,
  sanitizeNickname,
  sanitizeMonthDay,
  monthDayOf,
  nextAnniversary,
  daysSince,
  normalizeBond,
  normalizeTombstone,
  countType,
  hasActiveWith,
  pendingWith,
  canOffer,
  rebindBlocked,
  canAccept,
  sameOutfit,
  wearOf,
  summary,
  sanitizeWire
};
