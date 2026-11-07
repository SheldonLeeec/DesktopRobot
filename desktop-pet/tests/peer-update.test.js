const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { safeRel, verifyManifest, electronOk, PetUpdater } = require('../peer-update');

test('正常的相对路径放行', () => {
  for (const p of ['main.js', 'renderer/peers.js', 'renderer/vendor/trystero.js', 'a/b/c.css']) {
    assert.equal(safeRel(p), true, p);
  }
});

test('绝对路径、盘符、反斜杠、上级目录一律拒绝', () => {
  const bad = [
    '/etc/passwd', 'C:/Windows/x', 'c:x', 'a\\b', '../x', 'a/../../b',
    'a//b', './a', 'a/', 'node_modules/ws/index.js', 'a:b', '', 'x'.repeat(201)
  ];
  for (const p of bad) assert.equal(safeRel(p), false, p);
});

test('electron 主版本区间判断', () => {
  assert.equal(electronOk('>=45 <46', '45.2.1'), true);
  assert.equal(electronOk('>=45 <46', '46.0.0'), false);
  assert.equal(electronOk('>=44', '45.0.0'), true);
  assert.equal(electronOk('', '45.0.0'), true);
});

function manifest(over) {
  return Object.assign({
    schemaVersion: 1,
    version: '0.19.0',
    platform: 'win32',
    electronRange: '>=45 <46',
    files: [{ path: 'main.js', size: 10, sha256: 'a'.repeat(64) }],
    zipSha256: 'b'.repeat(64)
  }, over || {});
}

test('合法 manifest 通过', () => {
  assert.equal(verifyManifest(manifest(), '0.19.0', 'win32', '45.2.1'), '');
});

test('schema / 版本 / 平台不对都拒绝', () => {
  assert.equal(verifyManifest(manifest({ schemaVersion: 2 }), '0.19.0', 'win32', '45.2.1'), 'schema');
  assert.equal(verifyManifest(manifest(), '0.20.0', 'win32'), 'version');
  assert.equal(verifyManifest(manifest(), '0.19.0', 'darwin'), 'platform');
  /* 架构写错必须挡住：arm64 装 x64 的包会直接起不来 */
  const other = process.arch === 'arm64' ? 'x64' : 'arm64';
  assert.equal(verifyManifest(manifest({ arch: other }), '0.19.0', 'win32', '45.2.1'), 'arch');
  assert.equal(verifyManifest(manifest({ arch: process.arch }), '0.19.0', 'win32', '45.2.1'), '');
});

test('文件路径不合法、哈希不是 64 位、大小越界都拒绝', () => {
  assert.equal(verifyManifest(manifest({ files: [{ path: '../x', size: 1, sha256: 'a'.repeat(64) }] }), '0.19.0', 'win32', '45.2.1'), 'path');
  assert.equal(verifyManifest(manifest({ files: [{ path: 'a.js', size: 1, sha256: 'xyz' }] }), '0.19.0', 'win32', '45.2.1'), 'sha');
  assert.equal(verifyManifest(manifest({ files: [{ path: 'a.js', size: -1, sha256: 'a'.repeat(64) }] }), '0.19.0', 'win32', '45.2.1'), 'size');
});

test('重复路径拒绝', () => {
  const f = { path: 'main.js', size: 1, sha256: 'a'.repeat(64) };
  assert.equal(verifyManifest(manifest({ files: [f, Object.assign({}, f)] }), '0.19.0', 'win32', '45.2.1'), 'dup');
});

/* ---------------- check()：用假 fetch，不联网 ---------------- */

function mkUpdater(cfg) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-upd-'));
  return new PetUpdater({
    app: { getVersion: () => '0.18.0', getPath: () => dir },
    getConfig: () => Object.assign({ peerUpdateMode: 'notify', peerUpdateEvery: 0 }, cfg || {}),
    dir,
    appDir: dir
  });
}

function fakeFetch(list, status) {
  const orig = global.fetch;
  global.fetch = async () => ({
    ok: !status || status < 400,
    status: status || 200,
    headers: { get: () => null },
    json: async () => list
  });
  return () => { global.fetch = orig; };
}

test('发现更高版本时返回 available', async () => {
  const u = mkUpdater();
  const restore = fakeFetch([{ tag_name: 'pet-v0.19.0', draft: false, prerelease: false, assets: [] }]);
  try {
    const r = await u.check({ force: true });
    assert.equal(r.ok, true);
    assert.equal(r.state, 'available');
    assert.equal(r.version, '0.19.0');
  } finally { restore(); }
});

test('版本相同或更低时返回 latest', async () => {
  const u = mkUpdater();
  const restore = fakeFetch([
    { tag_name: 'pet-v0.18.0', assets: [] },
    { tag_name: 'pet-v0.17.0', assets: [] }
  ]);
  try {
    assert.equal((await u.check({ force: true })).state, 'latest');
  } finally { restore(); }
});

test('忽略非 pet-v 的发布和预发布', async () => {
  const u = mkUpdater();
  const restore = fakeFetch([
    { tag_name: 'v1.30.0', assets: [] },
    { tag_name: 'pet-v0.20.0', prerelease: true, assets: [] }
  ]);
  try {
    assert.equal((await u.check({ force: true })).state, 'latest');
  } finally { restore(); }
});

test('GitHub 配额用完时返回 rate', async () => {
  const u = mkUpdater();
  const restore = fakeFetch(null, 403);
  try {
    const r = await u.check({ force: true });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'rate');
  } finally { restore(); }
});

test('跳过的版本不再提示', async () => {
  const u = mkUpdater();
  u.state.skip = '0.19.0';
  const restore = fakeFetch([{ tag_name: 'pet-v0.19.0', assets: [] }]);
  try {
    const r = await u.check({ force: true });
    assert.equal(r.state, 'skipped');
  } finally { restore(); }
});

/* ---------------- 资产挑选 ----------------
 * 同一个 Release 里既有「代码更新包」也有「完整包」，两者都以 .zip 结尾。
 * 只按后缀匹配会先命中完整包（156 MB），更新器下下来必然哈希对不上。
 */

test('资产按精确文件名挑，不被完整包抢走', () => {
  const u = new PetUpdater({ app: {}, getConfig: () => ({}), dir: os.tmpdir(), appDir: os.tmpdir() });
  const rel = {
    assets: [
      { name: 'quizcopilot-pet-0.22.0-win-x64.zip' },
      { name: 'desktop-pet-0.22.0.zip' },
      { name: 'desktop-pet-0.22.0.json' },
      { name: 'desktop-pet-0.22.0.sig' }
    ]
  };
  assert.equal(u._asset(rel, '.zip', '0.22.0').name, 'desktop-pet-0.22.0.zip');
  assert.equal(u._asset(rel, '.json', '0.22.0').name, 'desktop-pet-0.22.0.json');
  assert.equal(u._asset(rel, '.sig', '0.22.0').name, 'desktop-pet-0.22.0.sig');
});

test('老版本资产名不一致时退回后缀匹配', () => {
  const u = new PetUpdater({ app: {}, getConfig: () => ({}), dir: os.tmpdir(), appDir: os.tmpdir() });
  const rel = { assets: [{ name: 'pet-update.zip' }] };
  assert.equal(u._asset(rel, '.zip', '0.22.0').name, 'pet-update.zip');
});
