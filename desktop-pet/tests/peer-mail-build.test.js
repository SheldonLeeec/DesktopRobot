const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const BUNDLE = path.join(ROOT, 'peer-mail.bundle.cjs');

/* bundle 只装第三方能力（nostr-tools + @noble/curves），
   项目代码不进 bundle —— 它跟着增量包走。
   这里验证的是：没有 node_modules 时，这个文件能独立跑起来。 */

test('bundle 存在且不是空壳', () => {
  assert.ok(fs.existsSync(BUNDLE), '先跑 node tools/build-mail.js');
  const st = fs.statSync(BUNDLE);
  assert.ok(st.size > 100 * 1024, 'size=' + st.size);
});

test('bundle 里没有对 nostr-tools / @noble 的运行时 require（必须全打进去）', () => {
  const s = fs.readFileSync(BUNDLE, 'utf8');
  assert.equal(/require\(\s*["']nostr-tools["']\s*\)/.test(s), false);
  assert.equal(/require\(\s*["']@noble\/curves[^"']*["']\s*\)/.test(s), false);
});

test('bundle 能加载，信箱用到的五项能力都在', () => {
  const V = require(BUNDLE);
  assert.equal(typeof V.nip44.v2.encrypt, 'function');
  assert.equal(typeof V.nip59.wrapEvent, 'function');
  assert.equal(typeof V.finalizeEvent, 'function');
  assert.equal(typeof V.verifyEvent, 'function');
  assert.equal(typeof V.schnorr.sign, 'function');
  assert.equal(typeof V.getPublicKey, 'function');
});

test('bundle 的 NIP-44 / NIP-59 能真正往返', () => {
  const V = require(BUNDLE);
  const a = crypto.randomBytes(32);
  const b = crypto.randomBytes(32);
  const aPub = V.getPublicKey(a);
  const bPub = V.getPublicKey(b);
  const text = '你好，bundle';

  const conv1 = V.nip44.v2.utils.getConversationKey(a, bPub);
  const c = V.nip44.v2.encrypt(text, conv1);
  const conv2 = V.nip44.v2.utils.getConversationKey(b, aPub);
  assert.equal(V.nip44.v2.decrypt(c, conv2), text);

  const rumor = {
    kind: 4013,
    created_at: Math.floor(Date.now() / 1000),
    tags: [['p', bPub]],
    content: text
  };
  const wrapped = V.nip59.wrapEvent(rumor, a, bPub);
  assert.equal(V.verifyEvent(wrapped), true);
  const un = V.nip59.unwrapEvent(wrapped, b);
  assert.equal(un.content, text);
  assert.equal(un.pubkey, aPub);
});

test('bundle 在没有任何 node_modules 的目录里也能加载', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-mail-bundle-'));
  try {
    const copy = path.join(dir, 'peer-mail.bundle.cjs');
    fs.copyFileSync(BUNDLE, copy);
    // 这个目录里没有 node_modules；如果 bundle 漏打依赖，这里会 MODULE_NOT_FOUND
    const out = execFileSync(process.execPath, ['-e', `
      const V = require('./peer-mail.bundle.cjs');
      const a = require('node:crypto').randomBytes(32);
      const b = require('node:crypto').randomBytes(32);
      const aPub = V.getPublicKey(a), bPub = V.getPublicKey(b);
      const c = V.nip44.v2.encrypt('isolated', V.nip44.v2.utils.getConversationKey(a, bPub));
      const p = V.nip44.v2.decrypt(c, V.nip44.v2.utils.getConversationKey(b, aPub));
      process.stdout.write(JSON.stringify({ p, schnorr: typeof V.schnorr.sign }));
    `], { cwd: dir, encoding: 'utf8' });
    const r = JSON.parse(out);
    assert.equal(r.p, 'isolated');
    assert.equal(r.schnorr, 'function');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('bundle 与源码一致：构建到临时目录再比对，不改工作区', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-mail-build-'));
  try {
    const out = path.join(dir, 'check.cjs');
    execFileSync(process.execPath, [
      path.join(ROOT, 'tools', 'build-mail.js'), '--out', out
    ], { cwd: ROOT, stdio: 'pipe' });
    const a = fs.readFileSync(BUNDLE);
    const b = fs.readFileSync(out);
    assert.equal(b.length, a.length, 'bundle 大小与源码不一致，先跑 npm run build:mail');
    assert.equal(
      require('node:crypto').createHash('sha256').update(b).digest('hex'),
      require('node:crypto').createHash('sha256').update(a).digest('hex'),
      'bundle 过期，先跑 npm run build:mail'
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('vendor 在没有 node_modules 时自动回退到 bundle', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-mail-vendor-'));
  try {
    fs.copyFileSync(BUNDLE, path.join(dir, 'peer-mail.bundle.cjs'));
    fs.copyFileSync(path.join(ROOT, 'peer-mail-vendor.js'), path.join(dir, 'peer-mail-vendor.js'));
    const out = execFileSync(process.execPath, ['-e', `
      const V = require('./peer-mail-vendor');
      const a = require('node:crypto').randomBytes(32);
      const pub = V.getPublicKey(a);
      // 能拿到真实实现就说明回退成功；抛错会以非零退出码返回
      process.stdout.write(JSON.stringify({ pub: pub.length, sign: typeof V.schnorr.sign }));
    `], { cwd: dir, encoding: 'utf8' });
    const r = JSON.parse(out);
    assert.equal(r.pub, 64);
    assert.equal(r.sign, 'function');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
