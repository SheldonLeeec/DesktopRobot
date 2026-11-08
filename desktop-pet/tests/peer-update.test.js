const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { safeRel, verifyManifest, electronOk, PetUpdater, sourceUrls, DEFAULT_SOURCE } = require('../peer-update');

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
  const u = mkUpdater({ peerUpdateBase: 'https://api.github.com/repos/a/b/releases?per_page=20' });
  const restore = fakeFetch(null, 403);
  try {
    const r = await u.check({ force: true });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'rate');
  } finally { restore(); }
});

test('公开镜像 403 是「链接不完整」，不能误报成配额用完', async () => {
  const u = mkUpdater({ peerUpdateBase: 'https://mirror.example/releases.json' });
  const restore = fakeFetch(null, 403);
  try {
    const r = await u.check({ force: true });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'http-403');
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

/* 自动更新的按钮在「好友与联机」面板里，曾经只有 status / check 认面板，
   安装、回滚还只认旧设置窗口 → 点「下载并安装」永远回 bad-sender。
   main.js 依赖 electron 不能直接 require，这里对源码做结构性回归检查。 */
test('五个更新 IPC 入口都认联机面板', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  for (const name of ['update:status', 'update:check', 'update:apply', 'update:install', 'update:rollback']) {
    const start = src.indexOf("ipcMain.handle('" + name + "'");
    assert.notEqual(start, -1, '找不到 ' + name);
    const end = src.indexOf('\n});', start);
    assert.notEqual(end, -1, name + ' 没找到 handler 结尾');
    const body = src.slice(start, end);
    assert.match(body, /updateSenderOk\(e\)/, name + ' 没用 updateSenderOk');
    assert.doesNotMatch(body, /!isSettingsSender\(e\)/, name + ' 又退回只认旧设置窗口');
  }
});

/* ---------------- 0.22.2：公开镜像更新源 ---------------- */

test('sourceUrls 保留 sharecode，且目录前缀会补出索引路径', () => {
  assert.deepEqual(
    sourceUrls('https://host.example/releases.json?sharecode=ABC'),
    ['https://host.example/releases.json?sharecode=ABC']
  );
  assert.deepEqual(
    sourceUrls('https://host.example/?sharecode=ABC'),
    ['https://host.example/releases.json?sharecode=ABC',
      'https://host.example/releases?sharecode=ABC']
  );
  assert.deepEqual(
    sourceUrls('https://api.github.com/repos/a/b/releases?per_page=20'),
    ['https://api.github.com/repos/a/b/releases?per_page=20']
  );
  assert.deepEqual(sourceUrls('http://plain.example/'), []);
  assert.deepEqual(sourceUrls('not a url'), []);
});

test('更新源优先级：设置页 > 环境变量 > 内置默认', () => {
  const u = new PetUpdater({ app: { getVersion: () => '0.22.2' },
    getConfig: () => ({}), dir: os.tmpdir(), appDir: os.tmpdir() });
  const old = process.env.PET_UPDATE_BASE;
  try {
    delete process.env.PET_UPDATE_BASE;
    assert.equal(u._base(), DEFAULT_SOURCE);
    assert.equal(DEFAULT_SOURCE.slice(0, 8), 'https://');
    process.env.PET_UPDATE_BASE = 'https://env.example/r.json';
    assert.equal(u._base(), 'https://env.example/r.json');
    u.getConfig = () => ({ peerUpdateBase: 'https://cfg.example/r.json' });
    assert.equal(u._base(), 'https://cfg.example/r.json');
  } finally {
    if (old === undefined) delete process.env.PET_UPDATE_BASE;
    else process.env.PET_UPDATE_BASE = old;
  }
});

test('相对资产地址继承索引的 sharecode，跨域绝对地址不受影响', () => {
  const u = new PetUpdater({ app: { getVersion: () => '0.22.2' },
    getConfig: () => ({}), dir: os.tmpdir(), appDir: os.tmpdir() });
  u._sourceUrl = 'https://host.example/releases.json?sharecode=ABC';
  assert.equal(u._resolveAsset('desktop-pet-0.22.2.zip'),
    'https://host.example/desktop-pet-0.22.2.zip?sharecode=ABC');
  assert.equal(u._resolveAsset('https://cdn.other.com/x.zip?a=1'),
    'https://cdn.other.com/x.zip?a=1');
});

test('reschedule 立刻按新配置重排；关掉自动更新就清掉定时器', () => {
  const u = mkUpdater({ peerUpdateMode: 'notify', peerUpdateEvery: 60 });
  u.timer = setTimeout(() => {}, 60000);
  const old = u.timer;
  u.reschedule();
  assert.notEqual(u.timer, old, '旧定时器必须被换掉');
  assert.ok(u.timer, '新模式不是 off 时应排上下一次');
  clearTimeout(u.timer);
  u.timer = null;

  const off = mkUpdater({ peerUpdateMode: 'off', peerUpdateEvery: 60 });
  off.timer = setTimeout(() => {}, 60000);
  const old2 = off.timer;
  off.reschedule();
  assert.equal(off.timer, null, '关闭后不应再排');
  clearTimeout(old2);
});

test('更新脚本直接重启 electron.exe，不依赖 .vbs 文件关联', () => {
  const u = mkUpdater();
  u.state.staged = u.appDir;
  u._writable = () => true;
  let lines = null;
  u._runScript = (l) => { lines = l; };
  assert.equal(u.applyOnQuit(), true);
  const script = lines.join('\n');
  assert.ok(script.includes('node_modules\\electron\\dist\\electron.exe'), '要直接起 electron');
  assert.ok(script.includes('$launch'), '要定义重启入口');
  assert.ok(script.includes('& $launch'), '失败与成功路径都要调用重启');
  assert.ok(!/Start-Process -FilePath \$vbs/.test(script), '不能再依赖 .vbs 关联');
});
