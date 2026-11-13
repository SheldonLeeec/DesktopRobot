const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const B = require('../peer-mail-binding');
const S = require('../peer-shortid');

function makeIdentity() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const pub = publicKey.export({ format: 'jwk' }).x;
  return {
    pub,
    fp: 'F'.repeat(22),
    sign(canonical) {
      return crypto.sign(null, Buffer.from(canonical, 'utf8'), privateKey).toString('base64url');
    }
  };
}

function makeBox() {
  return { pub: crypto.randomBytes(32).toString('hex') };
}

function signed(over) {
  const id = makeIdentity();
  const box = makeBox();
  const b = B.build(Object.assign({ identity: id, box }, over || {}));
  return { binding: B.sign(b, id), identity: id, box };
}

test('build + sign + verify：正常绑定通过', () => {
  const { binding } = signed();
  const r = B.verify(binding);
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.shortId, binding.shortId);
  assert.equal(r.generation, 1);
});

test('build：shortId 由 Ed 公钥算出，不是调用方传入', () => {
  const id = makeIdentity();
  const b = B.build({ identity: id, box: makeBox() });
  assert.equal(b.shortId, S.fromEdPub(id.pub).shortId);
});

test('verify：未签名、改任一字段都失败', () => {
  const { binding } = signed();
  const noSig = Object.assign({}, binding);
  delete noSig.sigEd;
  assert.equal(B.verify(noSig).reason, 'sig-missing');

  for (const patch of [
    { boxPub: crypto.randomBytes(32).toString('hex') },
    { revision: binding.revision + 1 },
    { boxGeneration: 2 },
    { revoked: true },
    { relayHints: ['wss://evil.example'] },
    { expiresAt: binding.expiresAt + 1000 }
  ]) {
    assert.equal(B.verify(Object.assign({}, binding, patch)).ok, false, JSON.stringify(patch));
  }
});

test('verify：shortId 与 edPub 不匹配会被抓出来', () => {
  const { binding } = signed();
  const other = S.fromEdPub(crypto.randomBytes(32).toString('base64url')).shortId;
  const tampered = Object.assign({}, binding, { shortId: other });
  // 改 shortId 后签名先失败；这里直接测「签名重算但 shortId 不符」的分支
  const r = B.verify(tampered, {
    verifyEd: () => true // 跳过签名，只看 shortId 重算
  });
  assert.equal(r.reason, 'shortid-mismatch');
});

test('verify：过期、未生效、撤销三种状态', () => {
  const now = 1763000000000;
  const { binding } = signed({ now });
  assert.equal(B.verify(binding, { now }).ok, true);
  assert.equal(B.verify(binding, { now: now + B.DEFAULT_TTL + 20 * 60 * 1000 }).reason, 'expired');
  assert.equal(B.verify(binding, { now: now - 20 * 60 * 1000 }).reason, 'not-yet');

  const revoked = signed({ revoked: true, now });
  assert.equal(B.verify(revoked.binding, { now }).reason, 'revoked');
});

test('verify：expectedShortId 不匹配直接拒绝', () => {
  const { binding } = signed();
  const other = S.fromEdPub(crypto.randomBytes(32).toString('base64url')).shortId;
  assert.equal(B.verify(binding, { expectedShortId: other }).reason, 'shortid-expected');
});

test('名片：往返一致，字段完整', () => {
  const { binding } = signed({ relayHints: ['wss://a.example'], capabilities: ['mail-v1'] });
  const card = B.makeCard(binding);
  assert.ok(card.startsWith('qc://add?b='));
  assert.ok(card.length <= B.CARD_MAX);

  const r = B.parseCard(card);
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.shortId, binding.shortId);
  assert.deepEqual(r.binding.relayHints, ['wss://a.example']);
  assert.deepEqual(r.binding.capabilities, ['mail-v1']);
});

test('名片：篡改载荷、换 scheme、额外参数都失败', () => {
  const { binding } = signed();
  const card = B.makeCard(binding);
  const body = card.slice(B.CARD_PREFIX.length);

  // 改一个字符（保持合法 base64url）
  const i = Math.floor(body.length / 2);
  const swapped = body[i] === 'A' ? 'B' : 'A';
  const bad = body.slice(0, i) + swapped + body.slice(i + 1);
  assert.equal(B.parseCard(B.CARD_PREFIX + bad).ok, false);

  assert.equal(B.parseCard('https://x/?b=' + body).reason, 'scheme');
  assert.equal(B.parseCard(card + '&x=1').reason, 'extra-params');
  assert.equal(B.parseCard(card + '&b=' + body).reason, 'extra-params');
  assert.equal(B.parseCard('qc://add?b=').reason, 'format');
  assert.equal(B.parseCard('').reason, 'empty');
});

test('名片：超长直接拒绝', () => {
  const { binding } = signed();
  const card = B.makeCard(binding);
  assert.equal(B.parseCard(card + 'A'.repeat(B.CARD_MAX)).reason, 'too-long');
});

test('needsRefresh：剩余不足 60 天时该刷新', () => {
  const now = 1763000000000;
  const { binding } = signed({ now });
  assert.equal(B.needsRefresh(binding, now), false);
  assert.equal(B.needsRefresh(binding, now + 40 * 86400000), true);
});

test('build：没有身份或 box 时拒绝，不生成半成品', () => {
  assert.throws(() => B.build({}), /no-identity/);
  assert.throws(() => B.build({ identity: makeIdentity() }), /no-box/);
  assert.throws(() => B.build({ identity: makeIdentity(), box: { pub: 'zz' } }), /no-box/);
});
