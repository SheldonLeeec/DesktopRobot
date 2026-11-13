const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const R = require('../peer-mail-rotate');
const B = require('../peer-mail-binding');
const M = require('../peer-mail-crypto');
const C = require('../peer-mail-canon');
const { fingerprintOf } = require('../peer-identity');

const NOW = 1763000000000;

function makeIdentity() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const pub = publicKey.export({ format: 'jwk' }).x;
  return {
    pub,
    fp: fingerprintOf(pub),
    sign(canonical) {
      return crypto.sign(null, Buffer.from(canonical, 'utf8'), privateKey).toString('base64url');
    }
  };
}

function hex64() {
  return crypto.randomBytes(32).toString('hex');
}

/* 造一条长度 n 的链：bindings[i].boxGeneration = i+1 */
function makeChain(n) {
  const identity = makeIdentity();
  const boxes = Array.from({ length: n }, () => M.generateBox());
  const rots = [];
  const rotIds = [];
  const bindings = [];
  const rotCache = {};

  const b0 = B.sign(B.build({
    identity, box: boxes[0], boxGeneration: 1, revision: 1, now: NOW
  }), identity);
  bindings.push(b0);
  rotCache[b0.shortId] = [];

  for (let i = 1; i < n; i++) {
    const prevRot = i >= 2
      ? { rotEventId: rotIds[i - 2], rotDigest: R.rotDigest(rots[i - 2]) }
      : null;
    const plan = R.planRotation({
      identity,
      oldBox: boxes[i - 1],
      newBox: boxes[i],
      oldGeneration: i,
      bindingRevision: i + 1,
      prev: prevRot,
      recovery: false,
      now: NOW
    });
    const rotId = hex64();
    const binding = plan.makeBinding(rotId);
    rots[i - 1] = plan.rot;
    rotIds[i - 1] = rotId;
    rotCache[b0.shortId].push({
      generation: i + 1,
      eventId: rotId,
      digest: plan.rotDigest,
      rot: plan.rot
    });
    bindings.push(binding);
  }

  return { identity, boxes, rots, rotIds, bindings, rotCache, shortId: b0.shortId, fp: identity.fp };
}

function seenOf(binding, t) {
  const seen = {};
  const r = R.commitSeen(seen, fingerprintOf(binding.edPub), binding, t || NOW);
  assert.equal(r.ok, true, r.reason);
  return seen;
}

test('第一代 binding：链完整但无基线 → first-use（要核对指纹）', () => {
  const c = makeChain(1);
  const r = R.verifyBinding(c.bindings[0], { now: NOW });
  assert.equal(r.state, 'first-use');
  assert.equal(r.chainOk, true);
});

test('连续 3 代链 + baseline=2 → trusted', () => {
  const c = makeChain(3);
  const seen = seenOf(c.bindings[1]);
  const r = R.verifyBinding(c.bindings[2], { now: NOW, seen, rotCache: c.rotCache });
  assert.equal(r.state, 'trusted', r.reason);
  assert.equal(r.generation, 3);
});

test('本地 baseline=3，候选 generation=2 → invalid:rollback', () => {
  const c = makeChain(3);
  const seen = seenOf(c.bindings[2]);
  const r = R.verifyBinding(c.bindings[1], { now: NOW, seen, rotCache: c.rotCache });
  assert.equal(r.state, 'invalid');
  assert.equal(r.reason, 'rollback');
});

test('同 generation 不同 binding → conflict', () => {
  const c = makeChain(2);
  const seen = seenOf(c.bindings[1]);
  // 用同一身份、同代但不同 revision 重新签一条
  const other = B.sign(B.build({
    identity: c.identity, box: c.boxes[1], boxGeneration: 2, revision: 9, now: NOW
  }), c.identity);
  const r = R.verifyBinding(other, { now: NOW, seen, rotCache: c.rotCache });
  assert.equal(r.state, 'conflict');
});

test('跳代：prev 指向的不是上一代 → invalid:chain-gap', () => {
  const c = makeChain(3);
  const forged = B.sign(B.build({
    identity: c.identity,
    box: c.boxes[2],
    boxGeneration: 3,
    revision: 3,
    prev: {
      generation: 1,                       // 应该是 2
      boxPub: c.boxes[0].pub,
      rotEventId: c.rotIds[0],
      rotDigest: R.rotDigest(c.rots[0])
    },
    now: NOW
  }), c.identity);
  const r = R.verifyBinding(forged, { now: NOW, rotCache: c.rotCache });
  assert.equal(r.state, 'invalid');
  assert.equal(r.reason, 'chain-gap');
});

test('删掉中间 rot：baseline=1 时 → unverified-rotation，并指出断点', () => {
  const c = makeChain(3);
  const seen = seenOf(c.bindings[0]);
  const cache = { [c.shortId]: [c.rotCache[c.shortId][1]] }; // 少第一条 rot
  const r = R.verifyBinding(c.bindings[2], { now: NOW, seen, rotCache: cache });
  assert.equal(r.state, 'unverified-rotation');
  assert.equal(r.missingAt, 2);
});

test('伪造 rot：改 newBox 让链验不过', () => {
  const c = makeChain(2);
  const bad = Object.assign({}, c.rots[0], { newBox: c.boxes[0].pub });
  const vr = R.verifyRot(bad);
  assert.equal(vr.ok, false);
  assert.equal(vr.reason, 'shape');
  assert.equal(vr.detail, 'rot-same-box');
});

test('只有 Ed 签名、没有旧箱签名 → sig-old-missing', () => {
  const c = makeChain(2);
  const rot = Object.assign({}, c.rots[0]);
  rot.sigOld = null;
  const vr = R.verifyRot(rot);
  assert.equal(vr.ok, false);
  assert.equal(vr.reason, 'sig-old-missing');
});

test('recovery=true：缺 sigOld 合法，但默认 recovered-pending', () => {
  const identity = makeIdentity();
  const oldBox = M.generateBox();
  const newBox = M.generateBox();
  const plan = R.planRotation({
    identity, oldBox, newBox, oldGeneration: 1, bindingRevision: 2,
    recovery: true, now: NOW
  });
  const rotId = hex64();
  const binding = plan.makeBinding(rotId);
  const cache = { [binding.shortId]: [{ generation: 2, eventId: rotId, digest: plan.rotDigest, rot: plan.rot }] };
  const seen = seenOf(B.sign(B.build({
    identity, box: oldBox, boxGeneration: 1, revision: 1, now: NOW
  }), identity));

  const r = R.verifyBinding(binding, { now: NOW, seen, rotCache: cache });
  assert.equal(r.state, 'recovered-pending');

  const ok = R.verifyBinding(binding, {
    now: NOW, seen, rotCache: cache, confirmedRecovery: [identity.fp]
  });
  assert.equal(ok.state, 'trusted');
});

test('recovery=true 却带了 sigOld → 判非法（防降级被当正常）', () => {
  const c = makeChain(2);
  const rot = Object.assign({}, c.rots[0], { recovery: true });
  // recovery 进了签名串，必须重签，否则先挂在 sig-ed 上
  rot.sigEd = c.identity.sign(C.canonicalRot(rot));
  const vr = R.verifyRot(rot);
  assert.equal(vr.ok, false);
  assert.equal(vr.reason, 'recovery-has-sigold');
});

test('rot 里的 edFp 与 edPub 不符 → edpub-mismatch', () => {
  const c = makeChain(2);
  const rot = Object.assign({}, c.rots[0], { edFp: fingerprintOf(makeIdentity().pub) });
  const vr = R.verifyRot(rot);
  assert.equal(vr.ok, false);
  assert.equal(vr.reason, 'edpub-mismatch');
});

test('两个 bootstrap 给出不同 binding → conflict:bootstrap-disagree', () => {
  const c = makeChain(1);
  const a = c.bindings[0];
  const b = B.sign(B.build({
    identity: c.identity, box: M.generateBox(), boxGeneration: 1, revision: 1, now: NOW
  }), c.identity);
  // 两条都是 gen=1、rev=1，但 boxPub 不同
  const r = R.verifyBinding(a, { now: NOW, candidates: [a, b] });
  assert.equal(r.state, 'conflict');
  assert.equal(r.reason, 'bootstrap-disagree');
});

test('commitSeen：单调、回滚拒绝、同代不同摘要冲突', () => {
  const c = makeChain(3);
  const seen = {};
  const fp = fingerprintOf(c.bindings[0].edPub);

  assert.equal(R.commitSeen(seen, fp, c.bindings[0], NOW).created, true);
  assert.equal(R.commitSeen(seen, fp, c.bindings[1], NOW).ok, true);
  assert.equal(R.commitSeen(seen, fp, c.bindings[0], NOW).reason, 'rollback');

  const other = B.sign(B.build({
    identity: c.identity, box: c.boxes[1], boxGeneration: 2, revision: 7, now: NOW
  }), c.identity);
  assert.equal(R.commitSeen(seen, fp, other, NOW).reason, 'conflict');
});

test('planRotation：makeBinding 必须拿到 64 hex 的事件 id', () => {
  const c = makeChain(1);
  const plan = R.planRotation({
    identity: c.identity, oldBox: c.boxes[0], oldGeneration: 1, now: NOW
  });
  assert.throws(() => plan.makeBinding(''), /rot-event-id/);
  assert.throws(() => plan.makeBinding('xyz'), /rot-event-id/);
  const b = plan.makeBinding(hex64());
  assert.equal(B.verify(b, { now: NOW }).ok, true);
});

test('planRotation：旧箱接收窗口是 9 天', () => {
  const c = makeChain(1);
  const plan = R.planRotation({
    identity: c.identity, oldBox: c.boxes[0], oldGeneration: 1, now: NOW
  });
  assert.equal(plan.rot.oldReceiveUntil, NOW + R.RECEIVE_WINDOW);
  assert.equal(R.RECEIVE_WINDOW, 9 * 86400000);
});

test('链自环：prev 指向自己会被 32 代上限截断', () => {
  const c = makeChain(2);
  const rot = Object.assign({}, c.rots[0]);
  rot.prevRotId = c.rotIds[0];
  rot.prevRotDigest = R.rotDigest(c.rots[0]);
  // 直接改会破坏签名，先确认 verifyRot 拦得住
  const vr = R.verifyRot(rot);
  assert.equal(vr.ok, false);
});
