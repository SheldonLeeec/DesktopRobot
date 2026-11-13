const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const S = require('../peer-shortid');

test('测试向量：4 组固定输入（与计划 §21.1 一致）', () => {
  const cases = [
    ['000000000000000', '000000000000', '0000000000000'],
    ['FFFFFFFFFFFFFFF', 'ZZZZZZZZZZZZ', 'ZZZZZZZZZZZZC'],
    ['123456789ABCDEF', '28T5CY4TQKFF', '28T5CY4TQKFFX'],
    ['DEADBEEFCAFEBAB', 'VTPVXVYAZTXB', 'VTPVXVYAZTXBP']
  ];
  for (const [hex, data, full] of cases) {
    const r = S.fromHashPrefix(hex);
    assert.equal(r.data12, data, hex);
    assert.equal(r.shortId, full, hex);
    assert.equal(r.display, full.slice(0, 4) + '-' + full.slice(4, 8) + '-' + full.slice(8, 12) + '-' + full.slice(12));
  }
});

test('校验：正确 ID 通过，改一位失败', () => {
  const good = '28T5CY4TQKFFX';
  assert.equal(S.validate(good).ok, true);
  assert.equal(S.validate('28T5CY4TQKFF0').ok, false);
  assert.equal(S.validate('28T5CY4TQKFF').reason, 'length');
  assert.equal(S.validate('28T5CY4TQKFFU').reason, 'alphabet');
});

test('归一化：小写、连字符、空格、I/L/O 都接受', () => {
  assert.equal(S.normalize('28t5-cy4t qkffx'), '28T5CY4TQKFFX');
  assert.equal(S.normalize('28T5CY4TQKFFX'), '28T5CY4TQKFFX');
  const withI = S.normalize('I8T5CY4TQKFFX');
  assert.equal(withI[0], '1');
  const withO = S.normalize('O8T5CY4TQKFFX');
  assert.equal(withO[0], '0');
});

test('归一化后的输入能通过校验（用户从聊天里复制带连字符的 ID）', () => {
  assert.equal(S.validate('28t5-cy4t-qkff-x').ok, true);
  assert.equal(S.validate(' 28T5 CY4T QKFF X ').ok, true);
});

test('fromEdPub：32 字节公钥 → 13 位 ID，稳定且可校验', () => {
  const raw = crypto.randomBytes(32);
  const pub = raw.toString('base64url');
  const a = S.fromEdPub(pub);
  const b = S.fromEdPub(pub);
  assert.equal(a.shortId, b.shortId);
  assert.equal(a.shortId.length, 13);
  assert.equal(S.validate(a.shortId).ok, true);
  assert.match(a.display, /^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]$/);
});

test('fromEdPub：不同公钥 → 不同 ID；非 32 字节拒绝', () => {
  const a = S.fromEdPub(crypto.randomBytes(32).toString('base64url'));
  const b = S.fromEdPub(crypto.randomBytes(32).toString('base64url'));
  assert.notEqual(a.shortId, b.shortId);
  assert.throws(() => S.fromEdPub(Buffer.alloc(31).toString('base64url')), /edpub-length/);
});

test('fromEdPub：输入是解码后的字节，不是 base64url 字符串本身', () => {
  // 同一把钥匙的两种写法必须得到同一个 ID
  const raw = crypto.randomBytes(32);
  const b64 = raw.toString('base64url');
  const b64pad = raw.toString('base64');
  assert.equal(S.fromEdPub(b64).shortId, S.fromEdPub(b64pad).shortId);
});

test('Luhn：校验位不参与计算（换个校验位不影响数据位结果）', () => {
  const data = '28T5CY4TQKFF';
  const k = S.luhnMod32(data);
  assert.equal(S.ALPHABET[k], 'X');
  // 数据位换一位，校验位必须变
  assert.notEqual(S.luhnMod32('28T5CY4TQKFG'), k);
});

test('display：不足 13 位原样返回，不抛错', () => {
  assert.equal(S.display('ABC'), 'ABC');
  assert.equal(S.display('28T5CY4TQKFFX'), '28T5-CY4T-QKFF-X');
});
