const { test } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../peer-mail-canon');

const FP = 'A'.repeat(22);
const FP2 = 'B'.repeat(22);
const BOX = 'a'.repeat(64);
const BOX2 = 'b'.repeat(64);
const SID = '28T5CY4TQKFFX';

function mail(over) {
  return Object.assign({
    v: 1,
    type: 'offer',
    from: FP,
    fromPub: 'edpub',
    to: FP2,
    senderBox: BOX,
    recipientBox: BOX2,
    boxGeneration: 1,
    relationshipId: 'rel-1',
    id: 'req-1',
    at: 1763000000000,
    exp: 1763000000000 + 7 * 86400000,
    data: {
      requestId: 'req-1',
      proposedRelationId: 'rel-1',
      secret: 's'.repeat(43),
      nick: '小星',
      binding: null,
      comment: null
    }
  }, over || {});
}

test('stableStringify：键顺序不同，输出相同', () => {
  const a = { b: 1, a: 2, c: { z: 1, y: 2 } };
  const b = { c: { y: 2, z: 1 }, a: 2, b: 1 };
  assert.equal(C.stableStringify(a), C.stableStringify(b));
  assert.equal(C.stableStringify(a), '{"a":2,"b":1,"c":{"y":2,"z":1}}');
});

test('stableStringify：undefined / NaN / Infinity 必须抛错，不静默丢', () => {
  assert.throws(() => C.stableStringify({ a: undefined }), /undefined-field/);
  assert.throws(() => C.stableStringify([1, undefined]), /undefined-value/);
  assert.throws(() => C.stableStringify({ a: NaN }), /non-finite-number/);
  assert.throws(() => C.stableStringify({ a: Infinity }), /non-finite-number/);
});

test('dataTuple：按字段表定长，缺字段填 null，多余字段抛错', () => {
  const t = C.dataTuple('accept', {
    requestId: 'r', selectedOfferId: 'o', relationId: 'rel', secretCommitment: 'c'
  });
  assert.deepEqual(t, ['r', 'o', 'rel', 'c']);
  assert.equal(t.length, C.DATA_FIELDS.accept.length);

  const missing = C.dataTuple('accept', { requestId: 'r' });
  assert.deepEqual(missing, ['r', null, null, null]);

  assert.throws(() => C.dataTuple('accept', { requestId: 'r', nope: 1 }), /data-extra-field/);
  assert.throws(() => C.dataTuple('nope', {}), /unknown-type/);
});

test('dataTuple：undefined 与 null 都变 null，不会出现数组空洞', () => {
  const t = C.dataTuple('dm', {
    msgId: 'm', senderEpoch: 'e', seq: 1, text: 'hi', emoji: undefined
  });
  assert.deepEqual(t, ['m', 'e', 1, 'hi', null]);
  assert.equal(JSON.parse(JSON.stringify(t)).length, 5);
});

test('refs：定长、按 (type,id) 排序、枚举校验', () => {
  const t = C.tupleRefs([
    ['dm', 'm2', 'rel', 'durable'],
    ['dm', 'm1', 'rel', 'session']
  ]);
  assert.deepEqual(t, [
    ['dm', 'm1', 'rel', 'session'],
    ['dm', 'm2', 'rel', 'durable']
  ]);
  assert.throws(() => C.tupleRefs([['dm', 'm1', 'rel']]), /ref-shape/);
  assert.throws(() => C.tupleRefs([['dm', 'm1', 'rel', 'weird']]), /ref-result/);
  const many = Array.from({ length: 21 }, (_, i) => ['dm', 'm' + i, 'rel', 'durable']);
  assert.throws(() => C.tupleRefs(many), /refs-too-many/);
});

test('canonicalMail：字段顺序固定，改任一字段签名串都变', () => {
  const base = C.canonicalMail(mail());
  assert.equal(base, C.canonicalMail(mail()));
  assert.ok(base.startsWith('["QC-MAIL-1",1,"offer"'));
  for (const patch of [
    { id: 'req-2' },
    { at: 1763000000001 },
    { boxGeneration: 2 },
    { senderBox: BOX2 },
    { data: Object.assign({}, mail().data, { nick: '阿满' }) }
  ]) {
    assert.notEqual(C.canonicalMail(mail(patch)), base, JSON.stringify(patch));
  }
});

test('canonicalMail：exp 必须大于 at，额外字段拒绝', () => {
  assert.throws(() => C.canonicalMail(mail({ exp: 1763000000000 })), /mail-exp/);
  assert.throws(() => C.canonicalMail(mail({ extra: 1 })), /mail-extra-field/);
  assert.throws(() => C.canonicalMail(mail({ v: 2 })), /mail-version/);
});

test('canonicalMail：sig 字段不参与签名（可以带也可以不带）', () => {
  const a = C.canonicalMail(mail());
  const b = C.canonicalMail(mail({ sig: 'whatever' }));
  assert.equal(a, b);
});

test('canonicalBinding：prev 为 null 与对象两种形状', () => {
  const base = {
    v: 1, shortId: SID, edPub: 'edpub', boxPub: BOX,
    boxGeneration: 1, revision: 1,
    issuedAt: 1763000000000, expiresAt: 1763000000000 + 86400000,
    revoked: false, relayHints: ['wss://B.example', 'wss://a.example'],
    capabilities: ['mail-v1', 'recall'], prev: null
  };
  const one = C.canonicalBinding(base);
  assert.ok(one.startsWith('["QC-BIND-1",1'));
  // relayHints 与 capabilities 排序后进签名：换顺序不换签名
  const two = C.canonicalBinding(Object.assign({}, base, {
    relayHints: ['wss://a.example', 'wss://B.example'],
    capabilities: ['recall', 'mail-v1']
  }));
  assert.equal(one, two);

  const withPrev = C.canonicalBinding(Object.assign({}, base, {
    boxGeneration: 2, revision: 2,
    prev: { generation: 1, boxPub: BOX, rotEventId: 'c'.repeat(64), rotDigest: 'd'.repeat(64) }
  }));
  assert.notEqual(withPrev, one);
});

test('canonicalBinding：prev 字段必须成对、hex 必须小写 64 位', () => {
  const base = {
    v: 1, shortId: SID, edPub: 'edpub', boxPub: BOX,
    boxGeneration: 2, revision: 2,
    issuedAt: 1, expiresAt: 2, revoked: false,
    relayHints: [], capabilities: [], prev: null
  };
  assert.throws(() => C.canonicalBinding(Object.assign({}, base, {
    prev: { generation: 1, boxPub: BOX, rotEventId: 'c'.repeat(64) }
  })), /prev-fields/);
  assert.throws(() => C.canonicalBinding(Object.assign({}, base, {
    prev: { generation: 1, boxPub: 'A'.repeat(64), rotEventId: 'c'.repeat(64), rotDigest: 'd'.repeat(64) }
  })), /prev-box|prev-fields/);
});

test('canonicalRot：generation 必须严格 +1，prev 必须成对', () => {
  const rot = {
    v: 1, edFp: FP, edPub: 'edpub', shortId: SID,
    oldBox: BOX, newBox: BOX2,
    oldGeneration: 1, newGeneration: 2,
    bindingRevision: 2,
    effectiveAt: 1763000000000,
    oldReceiveUntil: 1763000000000 + 9 * 86400000,
    relayHints: ['wss://r.example'],
    prevRotId: null, prevRotDigest: null,
    recovery: false
  };
  assert.ok(C.canonicalRot(rot).startsWith('["QC-ROT-1",1'));
  assert.throws(() => C.canonicalRot(Object.assign({}, rot, { newGeneration: 3 })), /rot-generation-step/);
  assert.throws(() => C.canonicalRot(Object.assign({}, rot, { prevRotId: 'c'.repeat(64) })), /rot-prev-pair/);
  assert.throws(() => C.canonicalRot(Object.assign({}, rot, { oldBox: BOX2 })), /rot-same-box/);
});

test('canonicalRot：recovery 必须进签名', () => {
  const rot = {
    v: 1, edFp: FP, edPub: 'edpub', shortId: SID, oldBox: BOX, newBox: BOX2,
    oldGeneration: 1, newGeneration: 2, bindingRevision: 2,
    effectiveAt: 1, oldReceiveUntil: 2,
    relayHints: [], prevRotId: null, prevRotDigest: null, recovery: false
  };
  const a = C.canonicalRot(rot);
  const b = C.canonicalRot(Object.assign({}, rot, { recovery: true }));
  assert.notEqual(a, b);
  assert.throws(() => C.canonicalRot(Object.assign({}, rot, { recovery: 'no' })), /field-bool/);
});

test('digest：域分离，不同域不同结果', () => {
  const a = C.digest('QC-SECRET-1', 'x');
  const b = C.digest('QC-MAIL-1', 'x');
  assert.notEqual(a, b);
  assert.equal(a.length, 64);
  assert.equal(a, C.digest('QC-SECRET-1', 'x'));
});

test('字素计数：emoji 算 1，不按 UTF-16 算 2', () => {
  assert.equal(C.countGraphemes('😀'), 1);
  assert.equal(C.countGraphemes('😀😀😀'), 3);
  assert.equal(C.countGraphemes('中文'), 2);
  // 组合字符：一个 e + 组合重音算一个字素
  assert.equal(C.countGraphemes('e\u0301'), 1);
});

test('normalizeText：NFC 后两种写法一致', () => {
  const a = 'e\u0301';
  const b = '\u00e9';
  assert.notEqual(a, b);
  assert.equal(C.normalizeText(a), C.normalizeText(b));
});

test('预算：1200 个 emoji 通过，1201 个拒绝', () => {
  const ok = mail({
    type: 'dm',
    data: { msgId: 'm', senderEpoch: 'e', seq: 1, text: '😀'.repeat(1200), emoji: null }
  });
  assert.doesNotThrow(() => C.assertBudget(ok));
  const bad = mail({
    type: 'dm',
    data: { msgId: 'm', senderEpoch: 'e', seq: 1, text: '😀'.repeat(1201), emoji: null }
  });
  assert.throws(() => C.assertBudget(bad), /text-too-long/);
});

test('预算：1200 个中文字符的 UTF-8 仍在 8KiB 内', () => {
  const env = mail({
    type: 'dm',
    data: { msgId: 'm', senderEpoch: 'e', seq: 1, text: '中'.repeat(1200), emoji: null }
  });
  const r = C.assertBudget(env);
  assert.ok(r.innerBytes <= C.LIMITS.innerBytes, 'innerBytes=' + r.innerBytes);
});

test('预算：超 8KiB 抛错，不截断', () => {
  const env = mail({
    type: 'recommend',
    data: { card: 'x'.repeat(9000), comment: null }
  });
  assert.throws(() => C.assertBudget(env), /inner-too-large/);
});

test('canonicalMail：固定向量（改动必须同步这里）', () => {
  const env = mail();
  const got = C.canonicalMail(env);
  // 这行是防"字段顺序被悄悄重排"的锚点；改协议必须显式改它
  assert.equal(
    got,
    JSON.stringify([
      'QC-MAIL-1', 1, 'offer', FP, 'edpub', FP2,
      BOX, BOX2, 1, 'rel-1', 'req-1', 1763000000000, 1763604800000,
      ['req-1', 'rel-1', 's'.repeat(43), '小星', null, null]
    ])
  );
});
