/* ============================================================
 * 绑定（Binding）：短 ID ↔ Ed 身份 ↔ 信箱公钥
 * ------------------------------------------------------------
 * 一条 binding 证明「这个 shortId 对应的 Ed 身份，当前用这个 box 收信」。
 * 目录里放它（kind 30078），名片里也放它（qc://add）。
 *
 * 名片**不额外签名**：binding 的 sigEd 已经覆盖了全部字段，
 * 转发一张别人的名片是正常行为，不需要防转发。少一层签名少一个 bug 面。
 * ============================================================ */
'use strict';

const { PeerIdentity } = require('./peer-identity');
const C = require('./peer-mail-canon');
const S = require('./peer-shortid');

const CARD_PREFIX = 'qc://add?b=';
const CARD_MAX = 2048;
const DEFAULT_TTL = 90 * 86400000;   // 90 天有效期
const REFRESH_EVERY = 30 * 86400000; // 30 天刷新一次
const CLOCK_SKEW = 10 * 60 * 1000;   // 10 分钟

function fail(reason, detail) {
  const e = new Error(reason);
  e.code = 'QC_BINDING';
  e.reason = reason;
  if (detail !== undefined) e.detail = detail;
  return e;
}

function defaultCaps() {
  return ['mail-v1', 'receipt', 'recall'];
}

function build(opts) {
  const o = opts || {};
  const identity = o.identity;
  if (!identity || typeof identity.pub !== 'string' || typeof identity.fp !== 'string') {
    throw fail('no-identity');
  }
  const box = o.box;
  if (!box || typeof box.pub !== 'string' || !/^[0-9a-f]{64}$/.test(box.pub)) {
    throw fail('no-box');
  }
  const now = Number.isSafeInteger(o.now) ? o.now : Date.now();
  const sid = S.fromEdPub(identity.pub);
  const hints = Array.isArray(o.relayHints) ? o.relayHints.slice(0, 3) : [];
  const caps = Array.isArray(o.capabilities) ? o.capabilities.slice() : defaultCaps();
  const prev = o.prev === undefined ? null : o.prev;

  const binding = {
    v: 1,
    shortId: sid.shortId,
    edPub: identity.pub,
    boxPub: box.pub,
    boxGeneration: Number.isSafeInteger(o.boxGeneration) ? o.boxGeneration : 1,
    revision: Number.isSafeInteger(o.revision) ? o.revision : 1,
    issuedAt: now,
    expiresAt: Number.isSafeInteger(o.expiresAt) ? o.expiresAt : now + DEFAULT_TTL,
    revoked: o.revoked === true,
    relayHints: hints,
    capabilities: caps,
    prev: prev
  };
  // 先算一次签名串：字段有问题在这里就炸，不要等到发布
  C.canonicalBinding(binding);
  return binding;
}

function sign(binding, identity) {
  if (!identity || typeof identity.sign !== 'function') throw fail('no-identity');
  const canonical = C.canonicalBinding(binding);
  const out = Object.assign({}, binding);
  out.sigEd = identity.sign(canonical);
  return out;
}

/* verifyEd 默认用 PeerIdentity.verify；测试可注入假实现。
   校验顺序固定（§21.3.2 的第 1–2、4–5 步在这里，链在 rotate 模块）。 */
function verify(binding, opts) {
  const o = opts || {};
  const now = Number.isSafeInteger(o.now) ? o.now : Date.now();
  const verifyEd = o.verifyEd || PeerIdentity.verify;

  let canonical;
  try {
    canonical = C.canonicalBinding(binding);
  } catch (e) {
    return { ok: false, reason: 'shape', detail: e && e.reason };
  }
  if (typeof binding.sigEd !== 'string' || !binding.sigEd) {
    return { ok: false, reason: 'sig-missing' };
  }
  let good = false;
  try {
    good = verifyEd(binding.edPub, canonical, binding.sigEd) === true;
  } catch (_) {
    good = false;
  }
  if (!good) return { ok: false, reason: 'sig' };

  // shortId 必须由 edPub 重算得出：改了 edPub 或 shortId 都会在这里露馅
  let sid;
  try {
    sid = S.fromEdPub(binding.edPub);
  } catch (_) {
    return { ok: false, reason: 'edpub' };
  }
  if (sid.shortId !== binding.shortId) return { ok: false, reason: 'shortid-mismatch' };
  if (o.expectedShortId && binding.shortId !== o.expectedShortId) {
    return { ok: false, reason: 'shortid-expected' };
  }

  if (now < binding.issuedAt - CLOCK_SKEW) return { ok: false, reason: 'not-yet' };
  if (now > binding.expiresAt + CLOCK_SKEW) return { ok: false, reason: 'expired' };
  if (binding.revoked === true) return { ok: false, reason: 'revoked' };
  return { ok: true, shortId: binding.shortId, generation: binding.boxGeneration };
}

/* ---------- 名片 ---------- */

function makeCard(binding) {
  // 只装已签名的 binding；不带 cardSig，理由见文件头
  const v = verify(binding);
  if (!v.ok) throw fail('card-unsigned', v.reason);
  const payload = Buffer.from(JSON.stringify(binding), 'utf8').toString('base64url');
  const text = CARD_PREFIX + payload;
  if (text.length > CARD_MAX) throw fail('card-too-long', String(text.length));
  return text;
}

function parseCard(text, opts) {
  const raw = String(text || '').trim();
  if (!raw) return { ok: false, reason: 'empty' };
  if (raw.length > CARD_MAX) return { ok: false, reason: 'too-long' };

  /* 严格匹配：qc://add?b=<base64url>，别的形状一律拒绝。
     用一条正则同时挡掉重复参数、额外参数、非法字符——
     分开写容易漏掉某一种组合（第一版就把 &x=1 归错类了）。 */
  const m = /^qc:\/\/add\?b=([A-Za-z0-9_-]+)$/i.exec(raw);
  if (!m) {
    if (!/^qc:\/\/add\?/i.test(raw)) return { ok: false, reason: 'scheme' };
    if (raw.indexOf('&') >= 0) return { ok: false, reason: 'extra-params' };
    return { ok: false, reason: 'format' };
  }
  const body = m[1];

  let binding;
  try {
    binding = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch (_) {
    return { ok: false, reason: 'json' };
  }
  const v = verify(binding, opts);
  if (!v.ok) return { ok: false, reason: v.reason, detail: v.detail };
  return { ok: true, binding, shortId: v.shortId, generation: v.generation };
}

/* 目录/名片过期判断与刷新时机 */
function needsRefresh(binding, now) {
  const t = Number.isSafeInteger(now) ? now : Date.now();
  return (binding.expiresAt - t) < (DEFAULT_TTL - REFRESH_EVERY);
}

module.exports = {
  CARD_PREFIX, CARD_MAX, DEFAULT_TTL, REFRESH_EVERY, CLOCK_SKEW,
  build, sign, verify, makeCard, parseCard, needsRefresh, defaultCaps
};
