/* ============================================================
 * 文本信箱：规范化与签名串（纯逻辑，不依赖 nostr-tools）
 * ------------------------------------------------------------
 * 这一层只做一件事：把业务对象变成**唯一的字符串**。
 * 所有签名、哈希、去重都以这里的输出为准；任何地方直接
 * JSON.stringify(对象) 都会因为键顺序不同而签出两个结果。
 *
 * 设计约定（与 docs/peer-online-plan.md §20.6 / §21.2 对应）：
 *   - 磁盘和 IPC 里 data 是对象，签名时转成**定长数组**；
 *   - 缺字段填 null，遇到 undefined 直接抛错（不静默丢）；
 *   - 整数必须安全，NaN/Infinity 抛错；
 *   - 文本在进入这里之前已经做过 NFC（见 normalizeText）。
 * ============================================================ */
'use strict';

const crypto = require('node:crypto');

/* 每种消息的 data 字段顺序。这里是唯一权威：
   新增字段必须同时改表、改测试向量、升 v。 */
const DATA_FIELDS = Object.freeze({
  offer: ['requestId', 'proposedRelationId', 'secret', 'nick', 'binding', 'comment'],
  accept: ['requestId', 'selectedOfferId', 'relationId', 'secretCommitment'],
  decline: ['requestId', 'relationId', 'reasonCode'],
  cancel: ['requestId', 'relationId'],
  remove: ['relationId', 'reasonCode'],
  recommend: ['card', 'comment'],
  dm: ['msgId', 'senderEpoch', 'seq', 'text', 'emoji'],
  received: ['refs'],
  read: ['refs'],
  recall: ['targetId', 'originalSenderEpoch'],
  'key-update': ['rotation'],
  'key-ack': ['rotationId', 'result']
});

const MAIL_TYPES = Object.freeze(Object.keys(DATA_FIELDS));

/* refs 里每一项的定长形状：[type, id, relationId, result] */
const REF_FIELDS = Object.freeze(['type', 'id', 'relationId', 'result']);
const REF_RESULTS = Object.freeze([
  'durable', 'session', 'rejected:expired', 'rejected:quota', 'rejected:unknown-relation'
]);

/* 预算（§20.5）：正文 1200 个字素，内层 JSON 8KiB，外层事件 32KiB */
const LIMITS = Object.freeze({
  textGraphemes: 1200,
  innerBytes: 8 * 1024,
  eventBytes: 32 * 1024,
  refs: 20,
  commentGraphemes: 200,
  nickGraphemes: 24
});

function fail(reason, detail) {
  const e = new Error(reason);
  e.code = 'QC_CANON';
  e.reason = reason;
  if (detail !== undefined) e.detail = detail;
  return e;
}

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/* ---------- 文本 ---------- */

/* NFC 在业务层做一次，canon 层不再动。
   这样同一个词只有一种字节表示，签名才稳定。 */
function normalizeText(v) {
  return String(v == null ? '' : v).normalize('NFC');
}

/* 按字素计数：emoji 算 1，不按 UTF-16 code unit 算 2。
   Intl.Segmenter 不可用时退回 Array.from，至少不会把 emoji 拆开。 */
function countGraphemes(v) {
  const s = String(v == null ? '' : v);
  if (!s) return 0;
  try {
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
      const seg = new Intl.Segmenter('zh', { granularity: 'grapheme' });
      let n = 0;
      for (const _ of seg.segment(s)) n++;
      return n;
    }
  } catch (_) { /* 退化 */ }
  return Array.from(s).length;
}

function utf8Bytes(v) {
  return Buffer.byteLength(String(v == null ? '' : v), 'utf8');
}

/* ---------- 稳定序列化 ---------- */

/* 键按 UTF-16 码元排序；数组保序。
   任何 JSON 表示不了的值都抛错，而不是被静默丢掉。 */
function stableStringify(value) {
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'boolean') return value ? 'true' : 'false';
  if (t === 'number') {
    if (!Number.isFinite(value)) throw fail('non-finite-number', String(value));
    return JSON.stringify(value);
  }
  if (t === 'string') return JSON.stringify(value);
  if (t === 'undefined') throw fail('undefined-value');
  if (Array.isArray(value)) {
    return '[' + value.map((v) => stableStringify(v)).join(',') + ']';
  }
  if (t === 'object') {
    const keys = Object.keys(value).sort();
    const parts = [];
    for (const k of keys) {
      if (value[k] === undefined) throw fail('undefined-field', k);
      parts.push(JSON.stringify(k) + ':' + stableStringify(value[k]));
    }
    return '{' + parts.join(',') + '}';
  }
  throw fail('unsupported-type', t);
}

/* ---------- 通用校验 ---------- */

function requireString(obj, key, maxGraphemes) {
  const v = obj[key];
  if (typeof v !== 'string') throw fail('field-type', key);
  if (maxGraphemes != null && countGraphemes(v) > maxGraphemes) throw fail('field-too-long', key);
  return v;
}

function requireInt(obj, key, min, max) {
  const v = obj[key];
  if (!Number.isSafeInteger(v)) throw fail('field-int', key);
  if (min != null && v < min) throw fail('field-range', key);
  if (max != null && v > max) throw fail('field-range', key);
  return v;
}

function requireBool(obj, key) {
  const v = obj[key];
  if (typeof v !== 'boolean') throw fail('field-bool', key);
  return v;
}

/* refs：每项定长数组，按 (type,id) 排序后签名。
   排序是为了「同一批回执换个顺序」不被算成另一条消息。 */
function tupleRefs(list) {
  if (!Array.isArray(list)) throw fail('refs-array');
  if (list.length > LIMITS.refs) throw fail('refs-too-many');
  const rows = list.map((r) => {
    if (!Array.isArray(r) || r.length !== REF_FIELDS.length) throw fail('ref-shape');
    const [type, id, relationId, result] = r;
    if (typeof type !== 'string' || !type) throw fail('ref-type');
    if (typeof id !== 'string' || !id) throw fail('ref-id');
    if (typeof relationId !== 'string') throw fail('ref-relation');
    if (REF_RESULTS.indexOf(result) < 0) throw fail('ref-result', String(result));
    return [type, id, relationId, result];
  });
  rows.sort((a, b) => (a[0] + '\u0000' + a[1] < b[0] + '\u0000' + b[1] ? -1 : 1));
  return rows;
}

/* data 对象 → 定长数组。缺字段填 null，多字段抛错。 */
function dataTuple(type, data) {
  const fields = DATA_FIELDS[type];
  if (!fields) throw fail('unknown-type', String(type));
  if (!isPlainObject(data)) throw fail('data-object');
  for (const k of Object.keys(data)) {
    if (fields.indexOf(k) < 0) throw fail('data-extra-field', k);
  }
  return fields.map((k) => {
    const v = data[k];
    if (v === undefined) return null;
    if (v === null) return null;
    if (k === 'refs') return tupleRefs(v);
    if (typeof v === 'number' && !Number.isFinite(v)) throw fail('data-non-finite', k);
    if (typeof v === 'undefined') throw fail('data-undefined', k);
    return v;
  });
}

/* ---------- MailEnvelope ---------- */

const MAIL_FIELDS = Object.freeze([
  'v', 'type', 'from', 'fromPub', 'to',
  'senderBox', 'recipientBox', 'boxGeneration',
  'relationshipId', 'id', 'at', 'exp', 'data'
]);

function canonicalMail(env) {
  if (!isPlainObject(env)) throw fail('mail-object');
  for (const k of Object.keys(env)) {
    if (k !== 'sig' && MAIL_FIELDS.indexOf(k) < 0) throw fail('mail-extra-field', k);
  }
  if (env.v !== 1) throw fail('mail-version', String(env.v));
  const type = requireString(env, 'type');
  const from = requireString(env, 'from');
  const fromPub = requireString(env, 'fromPub');
  const to = requireString(env, 'to');
  const senderBox = requireString(env, 'senderBox');
  const recipientBox = requireString(env, 'recipientBox');
  const boxGeneration = requireInt(env, 'boxGeneration', 1);
  const relationshipId = requireString(env, 'relationshipId');
  const id = requireString(env, 'id');
  const at = requireInt(env, 'at', 1);
  const exp = requireInt(env, 'exp', 1);
  if (exp <= at) throw fail('mail-exp', 'exp<=at');

  const tuple = dataTuple(type, env.data);
  return JSON.stringify([
    'QC-MAIL-1', env.v, type, from, fromPub, to,
    senderBox, recipientBox, boxGeneration,
    relationshipId, id, at, exp, tuple
  ]);
}

/* ---------- Binding ---------- */

function canonicalPrev(prev) {
  if (prev === null || prev === undefined) return null;
  if (!isPlainObject(prev)) throw fail('prev-object');
  const keys = Object.keys(prev).sort();
  const want = ['boxPub', 'generation', 'rotDigest', 'rotEventId'];
  if (keys.length !== want.length || keys.some((k, i) => k !== want[i])) throw fail('prev-fields');
  if (!Number.isSafeInteger(prev.generation) || prev.generation < 1) throw fail('prev-generation');
  if (typeof prev.boxPub !== 'string' || !/^[0-9a-f]{64}$/.test(prev.boxPub)) throw fail('prev-box');
  if (typeof prev.rotEventId !== 'string' || !/^[0-9a-f]{64}$/.test(prev.rotEventId)) throw fail('prev-rot-id');
  if (typeof prev.rotDigest !== 'string' || !/^[0-9a-f]{64}$/.test(prev.rotDigest)) throw fail('prev-rot-digest');
  return [prev.generation, prev.boxPub, prev.rotEventId, prev.rotDigest];
}

function canonicalBinding(binding) {
  if (!isPlainObject(binding)) throw fail('binding-object');
  const allowed = ['v', 'shortId', 'edPub', 'boxPub', 'boxGeneration', 'revision',
    'issuedAt', 'expiresAt', 'revoked', 'relayHints', 'capabilities', 'prev', 'sigEd'];
  for (const k of Object.keys(binding)) {
    if (allowed.indexOf(k) < 0) throw fail('binding-extra-field', k);
  }
  if (binding.v !== 1) throw fail('binding-version', String(binding.v));
  const shortId = requireString(binding, 'shortId');
  if (shortId.length !== 13) throw fail('binding-shortid');
  const edPub = requireString(binding, 'edPub');
  const boxPub = requireString(binding, 'boxPub');
  if (!/^[0-9a-f]{64}$/.test(boxPub)) throw fail('binding-box');
  const boxGeneration = requireInt(binding, 'boxGeneration', 1);
  const revision = requireInt(binding, 'revision', 1);
  const issuedAt = requireInt(binding, 'issuedAt', 1);
  const expiresAt = requireInt(binding, 'expiresAt', 1);
  if (expiresAt <= issuedAt) throw fail('binding-exp');
  const revoked = requireBool(binding, 'revoked');
  const hints = binding.relayHints;
  if (!Array.isArray(hints) || hints.length > 3) throw fail('binding-hints');
  for (const h of hints) {
    if (typeof h !== 'string' || !/^wss:\/\//i.test(h)) throw fail('binding-hint-url');
  }
  const caps = binding.capabilities;
  if (!Array.isArray(caps) || caps.length > 16) throw fail('binding-caps');
  for (const c of caps) if (typeof c !== 'string' || !c) throw fail('binding-cap');
  return JSON.stringify([
    'QC-BIND-1', binding.v, shortId, edPub, boxPub,
    boxGeneration, revision, issuedAt, expiresAt, revoked,
    hints.map((h) => h.toLowerCase()).sort(),
    caps.slice().sort(),
    canonicalPrev(binding.prev)
  ]);
}

/* ---------- Rot ---------- */

function canonicalRot(rot) {
  if (!isPlainObject(rot)) throw fail('rot-object');
  const allowed = ['v', 'edFp', 'edPub', 'shortId', 'oldBox', 'newBox',
    'oldGeneration', 'newGeneration', 'bindingRevision',
    'effectiveAt', 'oldReceiveUntil', 'relayHints',
    'prevRotId', 'prevRotDigest', 'recovery',
    'sigEd', 'sigOld', 'sigNew'];
  for (const k of Object.keys(rot)) {
    if (allowed.indexOf(k) < 0) throw fail('rot-extra-field', k);
  }
  if (rot.v !== 1) throw fail('rot-version', String(rot.v));
  const edFp = requireString(rot, 'edFp');
  const edPub = requireString(rot, 'edPub');
  if (!edPub) throw fail('rot-edpub');
  const shortId = requireString(rot, 'shortId');
  if (shortId.length !== 13) throw fail('rot-shortid');
  const oldBox = requireString(rot, 'oldBox');
  const newBox = requireString(rot, 'newBox');
  if (!/^[0-9a-f]{64}$/.test(oldBox) || !/^[0-9a-f]{64}$/.test(newBox)) throw fail('rot-box');
  if (oldBox === newBox) throw fail('rot-same-box');
  const oldGeneration = requireInt(rot, 'oldGeneration', 1);
  const newGeneration = requireInt(rot, 'newGeneration', 2);
  if (newGeneration !== oldGeneration + 1) throw fail('rot-generation-step');
  const bindingRevision = requireInt(rot, 'bindingRevision', 1);
  const effectiveAt = requireInt(rot, 'effectiveAt', 1);
  const oldReceiveUntil = requireInt(rot, 'oldReceiveUntil', 1);
  if (oldReceiveUntil <= effectiveAt) throw fail('rot-receive-window');
  const hints = rot.relayHints;
  if (!Array.isArray(hints) || hints.length > 3) throw fail('rot-hints');
  for (const h of hints) {
    if (typeof h !== 'string' || !/^wss:\/\//i.test(h)) throw fail('rot-hint-url');
  }
  const prevRotId = rot.prevRotId;
  const prevRotDigest = rot.prevRotDigest;
  const hasId = prevRotId !== null && prevRotId !== undefined;
  const hasDigest = prevRotDigest !== null && prevRotDigest !== undefined;
  if (hasId !== hasDigest) throw fail('rot-prev-pair');
  if (hasId) {
    if (typeof prevRotId !== 'string' || !/^[0-9a-f]{64}$/.test(prevRotId)) throw fail('rot-prev-id');
    if (typeof prevRotDigest !== 'string' || !/^[0-9a-f]{64}$/.test(prevRotDigest)) throw fail('rot-prev-digest');
  }
  const recovery = requireBool(rot, 'recovery');
  return JSON.stringify([
    'QC-ROT-1', rot.v, edFp, edPub, shortId,
    oldBox, newBox, oldGeneration, newGeneration,
    bindingRevision, effectiveAt, oldReceiveUntil,
    hints.map((h) => h.toLowerCase()).sort(),
    hasId ? prevRotId : null,
    hasDigest ? prevRotDigest : null,
    recovery
  ]);
}

/* ---------- 摘要 ---------- */

function digest(domain, canonical) {
  return crypto.createHash('sha256')
    .update(String(domain), 'utf8')
    .update('\n', 'utf8')
    .update(String(canonical), 'utf8')
    .digest('hex');
}

/* ---------- 预算 ---------- */

/* 发送前检查：正文按字素、内层按字节。
   超限抛错，调用方转成用户能看懂的提示；这里不截断。 */
function assertBudget(env) {
  const tuple = dataTuple(env.type, env.data);
  if (env.type === 'dm') {
    const text = env.data.text == null ? '' : String(env.data.text);
    if (countGraphemes(text) > LIMITS.textGraphemes) throw fail('text-too-long');
    if (countGraphemes(env.data.emoji ? String(env.data.emoji) : '') > 8) throw fail('emoji-too-long');
  }
  if (env.type === 'offer' || env.type === 'accept') {
    if (env.data.nick != null && countGraphemes(env.data.nick) > LIMITS.nickGraphemes) throw fail('nick-too-long');
  }
  const inner = canonicalMail(env);
  if (utf8Bytes(inner) > LIMITS.innerBytes) throw fail('inner-too-large', String(utf8Bytes(inner)));
  return { innerBytes: utf8Bytes(inner), tuple };
}

module.exports = {
  DATA_FIELDS, MAIL_TYPES, REF_FIELDS, REF_RESULTS, LIMITS,
  normalizeText, countGraphemes, utf8Bytes,
  stableStringify, dataTuple, tupleRefs,
  canonicalMail, canonicalBinding, canonicalRot, canonicalPrev,
  digest, assertBudget
};
