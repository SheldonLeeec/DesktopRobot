/* ============================================================
 * 换钥链：rot 声明、三签、链验证、信任状态机
 * ------------------------------------------------------------
 * 这是整个方案里安全权重最高的一块。换钥做错 = 攻击者永久接管身份。
 *
 * 规则（docs/peer-online-plan.md §21）：
 *   - 正常轮换要 Ed + 旧箱 + 新箱三签；
 *   - recovery=true 允许缺旧箱签名，但必须 Ed 签、永久标记、好友冻结；
 *   - generation 严格 +1，prev 必须连得上；
 *   - 本地 seen 单调，低代直接拒；同代不同摘要算冲突。
 * ============================================================ */
'use strict';

const crypto = require('node:crypto');
const { PeerIdentity, fingerprintOf } = require('./peer-identity');
const C = require('./peer-mail-canon');
const S = require('./peer-shortid');
const B = require('./peer-mail-binding');
const M = require('./peer-mail-crypto');

const MAX_DEPTH = 32;
const RECEIVE_WINDOW = 9 * 86400000; // 7 天 TTL + 2 天封装回溯

function fail(reason, detail) {
  const e = new Error(reason);
  e.code = 'QC_ROTATE';
  e.reason = reason;
  if (detail !== undefined) e.detail = detail;
  return e;
}

function sha256Hex(text) {
  return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex');
}

function rotDigest(rot) {
  return sha256Hex(C.canonicalRot(rot));
}

/* ---------- 构造与签名 ---------- */

function buildRot(opts) {
  const o = opts || {};
  const identity = o.identity;
  if (!identity || typeof identity.pub !== 'string' || typeof identity.fp !== 'string') {
    throw fail('no-identity');
  }
  const oldBox = o.oldBox;
  const newBox = o.newBox;
  if (!oldBox || !newBox) throw fail('no-box');
  if (typeof oldBox.pub !== 'string' || typeof newBox.pub !== 'string') throw fail('no-box');

  const now = Number.isSafeInteger(o.now) ? o.now : Date.now();
  const oldGeneration = Number.isSafeInteger(o.oldGeneration) ? o.oldGeneration : 1;
  const newGeneration = oldGeneration + 1;
  const effectiveAt = Number.isSafeInteger(o.effectiveAt) ? o.effectiveAt : now;
  const sid = S.fromEdPub(identity.pub);

  const prev = o.prev || null;
  const rot = {
    v: 1,
    edFp: identity.fp,
    edPub: identity.pub,
    shortId: sid.shortId,
    oldBox: oldBox.pub,
    newBox: newBox.pub,
    oldGeneration: oldGeneration,
    newGeneration: newGeneration,
    bindingRevision: Number.isSafeInteger(o.bindingRevision) ? o.bindingRevision : newGeneration,
    effectiveAt: effectiveAt,
    oldReceiveUntil: Number.isSafeInteger(o.oldReceiveUntil)
      ? o.oldReceiveUntil
      : effectiveAt + RECEIVE_WINDOW,
    relayHints: Array.isArray(o.relayHints) ? o.relayHints.slice(0, 3) : [],
    prevRotId: prev ? prev.rotEventId : null,
    prevRotDigest: prev ? prev.rotDigest : null,
    recovery: o.recovery === true
  };
  C.canonicalRot(rot); // 先炸掉不合格字段
  return rot;
}

/* 三签：Ed 证明是本人；旧箱证明交棒；新箱证明持有。
   recovery=true 时旧箱签名必须缺省（有反而判非法）。 */
function signRot(rot, opts) {
  const o = opts || {};
  const identity = o.identity;
  if (!identity || typeof identity.sign !== 'function') throw fail('no-identity');
  const canonical = C.canonicalRot(rot);
  const msg = crypto.createHash('sha256').update(canonical, 'utf8').digest();

  const out = Object.assign({}, rot);
  out.sigEd = identity.sign(canonical);
  if (rot.recovery === true) {
    out.sigOld = null;
  } else {
    if (!o.oldPriv) throw fail('no-old-priv');
    out.sigOld = M.signSchnorr(o.oldPriv, msg);
  }
  if (!o.newPriv) throw fail('no-new-priv');
  out.sigNew = M.signSchnorr(o.newPriv, msg);
  return out;
}

/* ---------- 验证 ---------- */

function verifyRot(rot, opts) {
  const o = opts || {};
  const verifyEd = o.verifyEd || PeerIdentity.verify;
  const verifyBox = o.verifyBox || M.verifySchnorr;

  let canonical;
  try {
    canonical = C.canonicalRot(rot);
  } catch (e) {
    return { ok: false, reason: 'shape', detail: e && e.reason };
  }

  // 指纹必须由 edPub 算出：rot 里同时带两个，任何一个被改都会露馅
  let fp;
  try {
    fp = fingerprintOf(rot.edPub);
  } catch (_) {
    return { ok: false, reason: 'edpub' };
  }
  if (fp !== rot.edFp) return { ok: false, reason: 'edpub-mismatch' };

  // shortId 也必须对得上，防止把一条合法 rot 挪到别的 ID 下
  let sid;
  try {
    sid = S.fromEdPub(rot.edPub);
  } catch (_) {
    return { ok: false, reason: 'edpub' };
  }
  if (sid.shortId !== rot.shortId) return { ok: false, reason: 'shortid-mismatch' };

  if (typeof rot.sigEd !== 'string' || !verifyEd(rot.edPub, canonical, rot.sigEd)) {
    return { ok: false, reason: 'sig-ed' };
  }

  const msg = crypto.createHash('sha256').update(canonical, 'utf8').digest();

  if (rot.recovery === true) {
    // 有旧箱签名却标 recovery，说明要么降级被当正常用，要么正常被降级
    if (rot.sigOld !== null && rot.sigOld !== undefined) {
      return { ok: false, reason: 'recovery-has-sigold' };
    }
  } else {
    if (typeof rot.sigOld !== 'string' || !rot.sigOld) return { ok: false, reason: 'sig-old-missing' };
    if (!verifyBox(rot.sigOld, msg, rot.oldBox)) return { ok: false, reason: 'sig-old' };
  }

  if (typeof rot.sigNew !== 'string' || !rot.sigNew) return { ok: false, reason: 'sig-new-missing' };
  if (!verifyBox(rot.sigNew, msg, rot.newBox)) return { ok: false, reason: 'sig-new' };

  return { ok: true, digest: sha256Hex(canonical), recovery: rot.recovery === true };
}

/* ---------- 链 ---------- */

function findRot(cache, shortId, eventId) {
  const list = cache && cache[shortId];
  if (!Array.isArray(list)) return null;
  for (const row of list) if (row && row.eventId === eventId) return row;
  return null;
}

/* 从 binding 的 prev 往回走，直到 prev=null。
   返回 {ok, complete, recovered, bottom, missingAt}。 */
function verifyChain(binding, ctx) {
  const o = ctx || {};
  const seen = new Set();
  let expect = binding.boxGeneration;
  let prev = binding.prev;
  let recovered = false;

  if (!prev) {
    if (binding.boxGeneration !== 1) {
      return { ok: false, reason: 'chain-gap', complete: false, missingAt: binding.boxGeneration - 1 };
    }
    return { ok: true, complete: true, recovered: false, bottom: 1 };
  }

  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    if (!prev) break;
    if (prev.generation !== expect - 1) {
      return { ok: false, reason: 'chain-gap', complete: false, missingAt: expect - 1 };
    }
    if (seen.has(prev.rotEventId)) {
      return { ok: false, reason: 'chain-cycle', complete: false, missingAt: expect - 1 };
    }
    seen.add(prev.rotEventId);

    const entry = findRot(o.rotCache, binding.shortId, prev.rotEventId);
    if (!entry) {
      // 断在「没能验证的那一代」，不是它要证明的旧一代
      return { ok: false, reason: 'chain-missing', complete: false, missingAt: expect };
    }
    if (entry.digest !== prev.rotDigest) {
      return { ok: false, reason: 'chain-digest', complete: false, missingAt: expect };
    }
    const vr = verifyRot(entry.rot, o);
    if (!vr.ok) {
      return { ok: false, reason: 'rot-invalid', detail: vr.reason, complete: false, missingAt: expect };
    }
    if (vr.recovery) recovered = true;
    if (entry.rot.newGeneration !== expect) {
      return { ok: false, reason: 'chain-generation', complete: false, missingAt: expect };
    }

    expect = entry.rot.oldGeneration;
    prev = entry.rot.prevRotId
      ? { generation: entry.rot.oldGeneration - 1, rotEventId: entry.rot.prevRotId, rotDigest: entry.rot.prevRotDigest }
      : null;
  }

  if (seen.size >= MAX_DEPTH) {
    return { ok: false, reason: 'chain-too-deep', complete: false, missingAt: expect };
  }
  if (expect !== 1) {
    return { ok: false, reason: 'chain-gap', complete: false, missingAt: expect };
  }
  return { ok: true, complete: true, recovered, bottom: 1 };
}

/* ---------- 多 bootstrap 交叉 ---------- */

function crossCheck(candidates, opts) {
  const list = Array.isArray(candidates) ? candidates : [];
  if (!list.length) return { ok: false, reason: 'empty' };
  const valid = [];
  for (const b of list) {
    const v = B.verify(b, opts);
    if (v.ok) {
      valid.push({
        binding: b,
        generation: b.boxGeneration,
        revision: b.revision,
        digest: sha256Hex(C.canonicalBinding(b))
      });
    }
  }
  if (!valid.length) return { ok: false, reason: 'none-valid' };
  valid.sort((a, b2) => (b2.generation - a.generation) || (b2.revision - a.revision));
  const best = valid[0];
  for (const v of valid) {
    if (v.generation === best.generation && v.revision === best.revision && v.digest !== best.digest) {
      return { ok: false, reason: 'bootstrap-disagree', best: best.binding };
    }
  }
  return { ok: true, best: best.binding, generation: best.generation, revision: best.revision };
}

/* ---------- 信任状态机 ---------- */

/* 返回 state：trusted / first-use / unverified-rotation / recovered-pending
              / conflict / revoked / invalid */
function verifyBinding(candidate, ctx) {
  const o = ctx || {};
  const now = Number.isSafeInteger(o.now) ? o.now : Date.now();
  const verifyEd = o.verifyEd || PeerIdentity.verify;

  let target = candidate;
  if (Array.isArray(o.candidates) && o.candidates.length > 1) {
    const cc = crossCheck(o.candidates, { now, verifyEd });
    if (!cc.ok) {
      if (cc.reason === 'bootstrap-disagree') return { state: 'conflict', reason: 'bootstrap-disagree' };
      return { state: 'invalid', reason: cc.reason };
    }
    target = cc.best;
  }

  const base = B.verify(target, { now, verifyEd, expectedShortId: o.expectedShortId });
  if (!base.ok) {
    if (base.reason === 'revoked') return { state: 'revoked', reason: 'revoked' };
    return { state: 'invalid', reason: base.reason };
  }

  const digest = sha256Hex(C.canonicalBinding(target));
  const baseline = o.seen ? o.seen[fingerprintOf(target.edPub)] : null;

  if (baseline) {
    if (target.boxGeneration < baseline.generation) {
      return { state: 'invalid', reason: 'rollback' };
    }
    if (target.boxGeneration === baseline.generation) {
      if (digest !== baseline.bindingDigest) {
        return { state: 'conflict', reason: 'same-generation-different-binding' };
      }
      return { state: 'trusted', generation: target.boxGeneration, digest };
    }
  }

  const chain = verifyChain(target, { rotCache: o.rotCache, verifyEd, verifyBox: o.verifyBox });

  if (!chain.complete) {
    /* 结构性错误（跳代、环、摘要不符、rot 验不过）不是「没拉到」，
       不能退化成 first-use 让用户去核对指纹——那等于把攻击放行。
       只有「事件缺失」才可能是中继没给全，按基线决定要不要冻结。 */
    const structural = ['chain-gap', 'chain-cycle', 'chain-digest',
      'chain-generation', 'rot-invalid', 'chain-too-deep'];
    if (structural.indexOf(chain.reason) >= 0) {
      return { state: 'invalid', reason: chain.reason, missingAt: chain.missingAt };
    }
    if (baseline) return { state: 'unverified-rotation', reason: chain.reason, missingAt: chain.missingAt };
    return { state: 'first-use', reason: chain.reason, chainOk: false };
  }

  if (chain.recovered && !(o.confirmedRecovery && o.confirmedRecovery.indexOf(fingerprintOf(target.edPub)) >= 0)) {
    return { state: 'recovered-pending', reason: 'recovery-unconfirmed' };
  }

  if (!baseline) {
    // 链自洽但没人担保起点：要用户核对完整指纹
    return { state: 'first-use', chainOk: true, generation: target.boxGeneration, digest };
  }

  return { state: 'trusted', generation: target.boxGeneration, digest };
}

/* ---------- 本地 seen ---------- */

function commitSeen(seen, fp, binding, now) {
  if (!seen || typeof seen !== 'object') throw fail('seen-object');
  const t = Number.isSafeInteger(now) ? now : Date.now();
  const digest = sha256Hex(C.canonicalBinding(binding));
  const cur = seen[fp];

  if (!cur) {
    seen[fp] = {
      generation: binding.boxGeneration,
      revision: binding.revision,
      bindingDigest: digest,
      shortId: binding.shortId,
      firstSeenAt: t,
      lastVerifiedAt: t
    };
    return { ok: true, created: true, generation: binding.boxGeneration, digest };
  }

  if (binding.boxGeneration < cur.generation) return { ok: false, reason: 'rollback' };
  if (binding.boxGeneration === cur.generation) {
    if (digest !== cur.bindingDigest) return { ok: false, reason: 'conflict' };
    cur.lastVerifiedAt = t;
    return { ok: true, unchanged: true, generation: cur.generation, digest };
  }

  seen[fp] = {
    generation: binding.boxGeneration,
    revision: binding.revision,
    bindingDigest: digest,
    shortId: binding.shortId,
    firstSeenAt: cur.firstSeenAt || t,
    lastVerifiedAt: t
  };
  return { ok: true, created: false, generation: binding.boxGeneration, digest };
}

/* ---------- 轮换计划（纯计算，不落盘、不发网络） ---------- */

/* 返回下一步要写/要发的全部东西，由调用方按顺序执行：
   写 rot → 发 rot 事件 → 发新 binding → 通知好友 → 停旧箱。 */
/* 轮换分两步：先签 rot，等 rot 事件真的签出来拿到 event.id，
   再建 binding。顺序不能反——binding 的 prev.rotEventId 必须指向
   一条已经存在的事件，否则链从第一步就断了。 */
function planRotation(opts) {
  const o = opts || {};
  const identity = o.identity;
  const oldBox = o.oldBox;
  if (!identity || !oldBox) throw fail('no-identity');
  const newBox = o.newBox || M.generateBox();
  const oldGeneration = Number.isSafeInteger(o.oldGeneration) ? o.oldGeneration : 1;
  const revision = Number.isSafeInteger(o.bindingRevision) ? o.bindingRevision : oldGeneration + 1;

  const rot = buildRot({
    identity,
    oldBox,
    newBox,
    oldGeneration,
    newGeneration: oldGeneration + 1,
    bindingRevision: revision,
    relayHints: o.relayHints,
    prev: o.prev,
    recovery: o.recovery,
    now: o.now
  });
  const signedRot = signRot(rot, {
    identity,
    oldPriv: oldBox.priv,
    newPriv: newBox.priv
  });
  const digest = rotDigest(signedRot);

  return {
    rot: signedRot,
    rotDigest: digest,
    newBox,
    newGeneration: oldGeneration + 1,
    oldReceiveUntil: signedRot.oldReceiveUntil,

    /* rotEventId 是 kind 1040 事件 finalizeEvent 之后的 event.id */
    makeBinding(rotEventId) {
      if (typeof rotEventId !== 'string' || !/^[0-9a-f]{64}$/.test(rotEventId)) {
        throw fail('rot-event-id');
      }
      const binding = B.build({
        identity,
        box: newBox,
        boxGeneration: oldGeneration + 1,
        revision,
        relayHints: o.relayHints,
        capabilities: o.capabilities,
        prev: {
          generation: oldGeneration,
          boxPub: oldBox.pub,
          rotEventId,
          rotDigest: digest
        },
        now: o.now
      });
      return B.sign(binding, identity);
    }
  };
}

module.exports = {
  MAX_DEPTH, RECEIVE_WINDOW,
  buildRot, signRot, verifyRot,
  verifyChain, crossCheck, verifyBinding, commitSeen,
  planRotation, rotDigest, sha256Hex
};
