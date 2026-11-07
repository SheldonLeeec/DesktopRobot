const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  PeerIdentity, deriveRoomId, makeInvite, parseInvite, canonicalChallenge,
  newRoomKey, newSecret, fingerprintOf
} = require('../peer-identity');

/* 假 safeStorage：只用前缀包装，验证的是「文件里不是明文」这条契约 */
const fakeSafe = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from('enc:' + s, 'utf8'),
  decryptString: (b) => {
    const s = Buffer.from(b).toString('utf8');
    if (s.indexOf('enc:') !== 0) throw new Error('bad-cipher');
    return s.slice(4);
  }
};

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'qc-peer-id-'));
}

test('首次启动生成 22 字符指纹，格式合法', async () => {
  const id = await new PeerIdentity({ dir: tmpDir(), safeStorage: fakeSafe }).loadOrCreate();
  assert.equal(id.fp.length, 22);
  assert.match(id.fp, /^[A-Za-z0-9_-]+$/);
  assert.equal(fingerprintOf(id.pub), id.fp);
});

test('重开能读回同一身份，指纹不变', async () => {
  const dir = tmpDir();
  const a = await new PeerIdentity({ dir, safeStorage: fakeSafe }).loadOrCreate();
  const b = await new PeerIdentity({ dir, safeStorage: fakeSafe }).loadOrCreate();
  assert.equal(a.persistent, true);
  assert.equal(b.persistent, true);
  assert.equal(b.fp, a.fp);
  assert.equal(b.pub, a.pub);
});

test('落盘文件是加密标记，且不出现私钥明文', async () => {
  const dir = tmpDir();
  const id = await new PeerIdentity({ dir, safeStorage: fakeSafe }).loadOrCreate();
  const raw = fs.readFileSync(path.join(dir, 'peer-identity.json'), 'utf8');
  const obj = JSON.parse(raw);
  assert.equal(obj.v, 1);
  assert.equal(obj.enc, true);
  assert.equal(typeof obj.priv, 'string');
  assert.equal(raw.indexOf(id.jwk.d), -1, '私钥 d 不应以明文出现在文件里');
});

test('safeStorage 不可用时不落盘，也不写明文', async () => {
  const dir = tmpDir();
  const id = await new PeerIdentity({
    dir,
    safeStorage: { isEncryptionAvailable: () => false }
  }).loadOrCreate();
  assert.equal(id.persistent, false);
  assert.equal(fs.existsSync(path.join(dir, 'peer-identity.json')), false);
  assert.equal(id.fp.length, 22);
});

test('签名能被自己的公钥验证，改一个字就失败', async () => {
  const id = await new PeerIdentity({ dir: tmpDir(), safeStorage: fakeSafe }).loadOrCreate();
  const msg = 'QC2-CHALLENGE\ne1\ns1\nAAA\nn1\nBBB\nn2';
  const sig = id.sign(msg);
  assert.equal(PeerIdentity.verify(id.pub, msg, sig), true);
  assert.equal(PeerIdentity.verify(id.pub, msg + ' ', sig), false);
});

test('别人拿自己的公钥验不了我的签名', async () => {
  const a = await new PeerIdentity({ dir: tmpDir(), safeStorage: fakeSafe }).loadOrCreate();
  const b = await new PeerIdentity({ dir: tmpDir(), safeStorage: fakeSafe }).loadOrCreate();
  const sig = a.sign('hello');
  assert.equal(PeerIdentity.verify(b.pub, 'hello', sig), false);
});

test('双方算出的挑战串一致，与谁先发起无关', async () => {
  const one = canonicalChallenge({
    roomEpoch: 'e1', sessionId: 's1',
    aFp: 'AAA', aNonce: 'n1', bFp: 'BBB', bNonce: 'n2'
  });
  const two = canonicalChallenge({
    roomEpoch: 'e1', sessionId: 's1',
    aFp: 'BBB', aNonce: 'n2', bFp: 'AAA', bNonce: 'n1'
  });
  assert.equal(one, two);
  assert.match(one, /^QC2-CHALLENGE\ne1\ns1\nAAA\nn1\nBBB\nn2$/);
});

test('房间钥匙换了，roomId 一定不同', async () => {
  const a = deriveRoomId('AAAAAAAAAAAAAAAAAAAAAA');
  const b = deriveRoomId('BBBBBBBBBBBBBBBBBBBBBB');
  assert.equal(a.length, 22);
  assert.notEqual(a, b);
  assert.equal(deriveRoomId('AAAAAAAAAAAAAAAAAAAAAA'), a, '同一把钥匙必须稳定');
});

test('邀请码生成后能原样解回来', async () => {
  const roomKey = newRoomKey();
  const secret = newSecret();
  const coordinatorFp = 'C'.repeat(22);
  const code = makeInvite({ roomKey, secret, coordinatorFp });

  const p = parseInvite('  ' + code + '\n');
  assert.equal(p.ok, true);
  assert.equal(p.roomKey, roomKey);
  assert.equal(p.secret, secret);
  assert.equal(p.coordinatorFp, coordinatorFp);
  assert.equal(p.roomId, deriveRoomId(roomKey));
});

test('旧 QC1 邀请码被拒绝，并明确是 legacy', async () => {
  assert.equal(parseInvite('QC1-7F3K9QX2M4B-4HT2').reason, 'legacy');
  assert.equal(parseInvite('qc1.abc.def.ghi').reason, 'legacy');
});

test('缺字段、长度不对、乱码都拒绝', async () => {
  assert.equal(parseInvite('').reason, 'format');
  assert.equal(parseInvite('QC2.aaa.bbb').reason, 'format');
  assert.equal(parseInvite('QC3.' + 'a'.repeat(22) + '.' + 'b'.repeat(22) + '.' + 'c'.repeat(22)).reason, 'version');
  assert.equal(parseInvite('QC2.short.' + 'b'.repeat(22) + '.' + 'c'.repeat(22)).reason, 'room');
  assert.equal(parseInvite('QC2.' + 'a'.repeat(22) + '.' + 'b'.repeat(21) + '.' + 'c'.repeat(22)).reason, 'secret');
  assert.equal(parseInvite('QC2.' + 'a'.repeat(22) + '.' + 'b'.repeat(22) + '.' + 'c'.repeat(21)).reason, 'fp');
  assert.equal(parseInvite('QC2.' + 'a!'.repeat(11) + '.' + 'b'.repeat(22) + '.' + 'c'.repeat(22)).reason, 'room');
});

/* 手动「加入房间」传的是对象，开机自动进房传的是字符串。
   曾经主进程忘了拆包，String({}) 变成 "[object Object]"，手动加入永远静默失败。 */
test('邀请码：面板对象参数与裸字符串等价', async () => {
  const code = makeInvite({
    roomKey: newRoomKey(), secret: newSecret(), coordinatorFp: 'D'.repeat(22)
  });
  const a = parseInvite(code);
  const b = parseInvite({ invite: code });
  const c = parseInvite({ text: code });
  assert.equal(b.ok, true);
  assert.equal(b.roomId, a.roomId);
  assert.equal(c.roomId, a.roomId);
  assert.equal(parseInvite({}).reason, 'format');
});

/* 从聊天软件粘贴：零宽空格、智能引号、前后说明文字都不该让人白点一次按钮 */
test('邀请码：容忍粘贴带来的零宽字符、引号和前后文字', async () => {
  const code = makeInvite({
    roomKey: newRoomKey(), secret: newSecret(), coordinatorFp: 'E'.repeat(22)
  });
  const expected = parseInvite(code).roomId;
  assert.equal(parseInvite('邀请码：“' + code + '” 快进来').roomId, expected);
  assert.equal(parseInvite(code.slice(0, 20) + '\u200b' + code.slice(20)).roomId, expected);
  assert.equal(parseInvite('\ufeff' + code + '\n').roomId, expected);
});

/* 多复制一个字符必须报错，不能被正则悄悄截断成另一个「合法」房间 */
test('邀请码：多复制字符不会被静默截断', async () => {
  const code = makeInvite({
    roomKey: newRoomKey(), secret: newSecret(), coordinatorFp: 'F'.repeat(22)
  });
  assert.equal(parseInvite(code + 'x').ok, false);
});

/* Electron 45 的 decryptStringAsync 返回 { shouldReEncrypt, result }，
   旧代码直接 JSON.parse(object) 会失败 → 每次启动重建身份 → 好友全部作废。 */
test('异步解密返回 {shouldReEncrypt,result} 时仍能读回原身份', async () => {
  const dir = tmpDir();
  const a = await new PeerIdentity({ dir, safeStorage: fakeSafe }).loadOrCreate();
  const before = a.fp;
  assert.equal(a.persistent, true);

  const electron45 = {
    isAsyncEncryptionAvailable: async () => true,
    isEncryptionAvailable: () => true,
    encryptStringAsync: async (s) => fakeSafe.encryptString(s),
    encryptString: fakeSafe.encryptString,
    decryptStringAsync: async (b) => ({ shouldReEncrypt: false, result: fakeSafe.decryptString(b) }),
    decryptString: fakeSafe.decryptString
  };
  const b = new PeerIdentity({ dir, safeStorage: electron45 });
  assert.equal(await b._read(), true);
  assert.equal(b.fp, before);
  assert.equal(b.persistent, true);
});

/* 多开时两个实例同时启动：后启动的不能把先写好的私钥覆盖掉 */
test('身份文件已存在时 _create 采用已有身份而不是覆盖', async () => {
  const dir = tmpDir();
  const a = await new PeerIdentity({ dir, safeStorage: fakeSafe }).loadOrCreate();
  const fp = a.fp;
  const b = new PeerIdentity({ dir, safeStorage: fakeSafe });
  await b._create();
  assert.equal(b.fp, fp, '必须沿用已有身份的指纹');
  assert.equal(b.persistent, true);
});
