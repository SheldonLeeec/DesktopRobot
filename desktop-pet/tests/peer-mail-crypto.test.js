const { test } = require('node:test');
const assert = require('node:assert/strict');
const M = require('../peer-mail-crypto');

const A = M.generateBox();
const B = M.generateBox();
const C = M.generateBox();

test('capabilities：库的四个能力都在', () => {
  const c = M.capabilities();
  assert.equal(c.nip44, true);
  assert.equal(c.nip59, true);
  assert.equal(c.finalizeEvent, true);
  assert.equal(c.verifyEvent, true);
  // 版本号在开发环境应能读到；bundle 环境由构建注入
  assert.match(c.version, /^\d+\.\d+\.\d+$/);
});

test('box：生成 32 字节私钥与 x-only 公钥', () => {
  assert.equal(A.priv.length, 32);
  assert.match(A.pub, /^[0-9a-f]{64}$/);
  assert.notEqual(A.pub, B.pub);
});

test('box：从种子恢复得到同一把钥匙', () => {
  const again = M.boxFromSeed(A.priv);
  assert.equal(again.pub, A.pub);
  assert.throws(() => M.boxFromSeed(new Uint8Array(31)), /bad-private-key/);
});

test('NIP-44：往返一致（含中文与 emoji）', () => {
  for (const text of ['hello', '你好，世界', '😀'.repeat(50), '中'.repeat(1200)]) {
    const c = M.nip44Encrypt(A.priv, B.pub, text);
    assert.equal(M.nip44Decrypt(B.priv, A.pub, c), text);
  }
});

test('NIP-44：空串被明确拒绝（库不接受空明文）', () => {
  // 业务层也不会发空消息；这里锁住行为，避免退化成笼统的 'encrypt'
  assert.throws(() => M.nip44Encrypt(A.priv, B.pub, ''), /empty-plaintext/);
});

test('NIP-44：同一明文两次加密密文不同（nonce 随机）', () => {
  const a = M.nip44Encrypt(A.priv, B.pub, 'same text');
  const b = M.nip44Encrypt(A.priv, B.pub, 'same text');
  assert.notEqual(a, b);
});

test('NIP-44：篡改任意一字节都必须失败，且错误不区分原因', () => {
  const c = M.nip44Encrypt(A.priv, B.pub, 'tamper me');
  const buf = Buffer.from(c, 'base64');
  const positions = [0, 2, Math.floor(buf.length / 2), buf.length - 1];
  for (const i of positions) {
    const bad = Buffer.from(buf);
    bad[i] ^= 0xff;
    assert.throws(() => M.nip44Decrypt(B.priv, A.pub, bad.toString('base64')), /decrypt-failed/);
  }
});

test('NIP-44：错误私钥失败，不泄漏原因', () => {
  const c = M.nip44Encrypt(A.priv, B.pub, 'secret');
  assert.throws(() => M.nip44Decrypt(C.priv, A.pub, c), /decrypt-failed/);
});

test('NIP-44：非法公钥/空载荷/非字符串都被拒', () => {
  assert.throws(() => M.nip44Encrypt(A.priv, 'zz', 'x'), /bad-peer-pub/);
  assert.throws(() => M.nip44Encrypt(A.priv, B.pub, 123), /plaintext-type/);
  assert.throws(() => M.nip44Decrypt(B.priv, A.pub, ''), /decrypt-failed/);
});

test('wrapDM：外层 kind 1059、只有一个 p 标签、时间在过去两天内', () => {
  const before = M.nowSec();
  const { event } = M.wrapDM({
    content: 'hello',
    senderPriv: A.priv,
    recipientBox: B.pub
  });
  const after = M.nowSec();
  assert.equal(event.kind, 1059);
  assert.equal(event.tags.length, 1);
  assert.equal(event.tags[0][0], 'p');
  assert.equal(event.tags[0][1], B.pub);
  assert.ok(event.created_at <= after, 'created_at 不能是未来');
  assert.ok(event.created_at >= before - 2 * 86400 - 600, 'created_at 不能早于两天前');
  assert.equal(M.verifyEventSig(event), true);
});

test('unwrapDM：正确接收者能拿到原文与发件箱', () => {
  const { event } = M.wrapDM({ content: '你好', senderPriv: A.priv, recipientBox: B.pub });
  const r = M.unwrapDM(event, B.priv);
  assert.equal(r.ok, true);
  assert.equal(r.content, '你好');
  assert.equal(r.senderBox, A.pub);
  assert.equal(r.rumor.kind, 4013);
});

test('unwrapDM：错误接收者、篡改内容、错误 kind 都失败', () => {
  const { event } = M.wrapDM({ content: 'x', senderPriv: A.priv, recipientBox: B.pub });
  assert.equal(M.unwrapDM(event, C.priv).ok, false);

  const tampered = Object.assign({}, event, { content: event.content.slice(0, -8) + 'AAAAAAAA' });
  assert.equal(M.unwrapDM(tampered, B.priv).ok, false);

  const wrongKind = Object.assign({}, event, { kind: 1 });
  assert.equal(M.unwrapDM(wrongKind, B.priv).reason, 'kind');

  assert.equal(M.unwrapDM(null, B.priv).reason, 'event-object');
});

test('wrapDM：内层超 8KiB 直接拒绝，不截断', () => {
  assert.throws(() => M.wrapDM({
    content: 'x'.repeat(9 * 1024),
    senderPriv: A.priv,
    recipientBox: B.pub
  }), /inner-too-large/);
});

test('wrapDM：外层事件不超过 32KiB', () => {
  const { event } = M.wrapDM({
    content: '中'.repeat(2400),
    senderPriv: A.priv,
    recipientBox: B.pub
  });
  assert.ok(M.eventBytes(event) <= 32 * 1024);
});

test('signEvent：created_at 必须是秒且为正', () => {
  assert.throws(() => M.signEvent({ kind: 30078, created_at: 0, tags: [], content: '' }, A.priv), /event-time/);
  // 毫秒时间戳会超出安全范围检查之外，但事件会明显是未来；这里只验证正常秒可用
  const e = M.signEvent({
    kind: 30078, created_at: M.nowSec(), tags: [['d', 'x']], content: '{}'
  }, A.priv);
  assert.equal(M.verifyEventSig(e), true);
  assert.match(e.id, /^[0-9a-f]{64}$/);
});

test('verifyBusinessSignature：正确签名通过，改一个字节失败', () => {
  const { verifyBusinessSignature } = M;
  const crypto = require('node:crypto');
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const pub = publicKey.export({ format: 'jwk' }).x;
  const canonical = '["QC-TEST",1,"x"]';
  const sig = crypto.sign(null, Buffer.from(canonical, 'utf8'), privateKey).toString('base64url');

  assert.equal(verifyBusinessSignature({ fromPub: pub }, canonical, sig), true);
  assert.equal(verifyBusinessSignature({ fromPub: pub }, canonical + ' ', sig), false);
  assert.equal(verifyBusinessSignature({ fromPub: 'bad' }, canonical, sig), false);
});
