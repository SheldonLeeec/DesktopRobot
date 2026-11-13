/* ============================================================
 * 自动更新（主进程）
 * ------------------------------------------------------------
 * 为什么不用 electron-updater：它面向安装包（NSIS），而我们是
 * 「拷文件夹 + 双击 launch.vbs」的绿色分发。这里只替换程序文件，
 * node_modules（里面有 200MB 的 electron）原地保留。
 *
 * 安全边界：
 *   - 更新源是你的 GitHub 仓库；仓库被入侵这个机制挡不住
 *   - manifest 用 Ed25519 分离签名，公钥硬编码在下面
 *   - zip 逐文件校验 sha256；解压前逐条检查路径，拒绝 ../ 和绝对路径
 *   - 默认 notify：只提示，不自动装。测过签名和回滚再开 auto
 * ============================================================ */
'use strict';

const { app } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { EventEmitter } = require('events');
const { compareVersion } = require('./peer-proto');

/* 发布签名公钥（Ed25519，base64url of raw 32 bytes）。
   私钥在 tools/release-key.local.json，已 gitignore。换密钥要同时改这里。 */
const PUB_KEY = 'tKjYQtdbK6LCWSbl43zd-nQXJlZQQzpzY0yGnuKgMc8';

/* 默认更新源。
   2026-11 GitHub 账号被停用后，原来的 api.github.com/repos/.../releases
   对外只回 404，带 token 也回 403 suspended。所以改为公开镜像上的静态索引。
   注意 sharecode：这个站点对每个请求都校验完整分享链接，程序的后台 fetch
   拿不到浏览器会话，因此索引地址和资产地址都必须显式带上它。 */
const DEFAULT_SOURCE =
  'https://quizcopilot-pet-release.app.workbuddy.host/releases.json?sharecode=IDQWVPXGVE';
const MAX_MANIFEST = 256 * 1024;
const MAX_SIG = 512;
const MAX_ZIP = 20 * 1024 * 1024;
const MAX_FILES = 2000;

const EXTRACT_PS = `
param([string]$Zip, [string]$Dest)
Add-Type -AssemblyName System.IO.Compression.FileSystem
$destFull = [System.IO.Path]::GetFullPath($Dest)
$z = [System.IO.Compression.ZipFile]::OpenRead($Zip)
try {
  if ($z.Entries.Count -gt ${MAX_FILES}) { exit 8 }
  $total = 0
  foreach ($e in $z.Entries) {
    if ($e.FullName -match '(^/)|(^[A-Za-z]:)|(\\.\\.)|(:)') { exit 7 }
    $target = [System.IO.Path]::GetFullPath((Join-Path $destFull $e.FullName))
    if (-not $target.StartsWith($destFull, [System.StringComparison]::OrdinalIgnoreCase)) { exit 7 }
    $total += $e.Length
    if ($total -gt 209715200) { exit 8 }
  }
  foreach ($e in $z.Entries) {
    $target = [System.IO.Path]::GetFullPath((Join-Path $destFull $e.FullName))
    if ($e.FullName.EndsWith('/')) {
      if (-not (Test-Path $target)) { New-Item -ItemType Directory -Force -Path $target | Out-Null }
      continue
    }
    $dir = [System.IO.Path]::GetDirectoryName($target)
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    [System.IO.Compression.ZipFileExtensions]::ExtractToFile($e, $target, $true)
  }
} finally { $z.Dispose() }
exit 0
`;

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/* 更新源可以写成三种形式：
   1. 直指 JSON 索引（静态镜像）  .../releases.json?sharecode=xxx  → 原样请求
   2. 站点根/目录前缀             https://host?sharecode=xxx        → 依次试 /releases.json、/releases
   3. 完整 GitHub Releases API    .../releases?per_page=20          → 原样请求
   用 URL 拼而不是字符串拼接，是为了保留 query（sharecode 不能丢）。 */
function sourceUrls(base) {
  let u;
  try { u = new URL(String(base || '')); } catch (e) { return []; }
  if (u.protocol !== 'https:') return [];
  const p = u.pathname.replace(/\/+$/, '');
  if (/\.json$/i.test(p)) return [u.href];
  if (/\/releases$/i.test(p) && u.search) return [u.href];
  const mk = (suffix) => {
    const v = new URL(u.href);
    v.pathname = (p || '') + suffix;
    return v.href;
  };
  return [mk('/releases.json'), mk('/releases')];
}

/* manifest 里的路径必须是我们能安全拼到 staging 下的相对路径 */
function safeRel(p) {
  if (typeof p !== 'string' || !p || p.length > 200) return false;
  if (p.indexOf('\\') !== -1) return false;
  if (p.charAt(0) === '/') return false;
  if (/^[A-Za-z]:/.test(p)) return false;
  if (p.indexOf(':') !== -1) return false;
  if (p.indexOf('\0') !== -1) return false;
  if (p.startsWith('node_modules/')) return false;
  const parts = p.split('/');
  for (const s of parts) {
    if (!s || s === '.' || s === '..') return false;
  }
  return true;
}

/* 只做「主版本落在范围内」的粗略判断，够挡住跨大版本的热更新。
   第二个参数只为测试注入，正常调用不传。 */
function electronOk(range, current) {
  const cur = String(current == null ? (process.versions.electron || '') : current);
  const major = parseInt(cur.split('.')[0], 10);
  if (!Number.isFinite(major)) return false;
  const m = String(range || '').match(/[<>=]+\s*\d+/g);
  if (!m) return true;
  for (const token of m) {
    const t = token.match(/([<>=]+)\s*(\d+)/);
    if (!t) continue;
    const n = parseInt(t[2], 10);
    const op = t[1];
    if (op === '>=' && !(major >= n)) return false;
    if (op === '>' && !(major > n)) return false;
    if (op === '<=' && !(major <= n)) return false;
    if (op === '<' && !(major < n)) return false;
    if (op === '=' && major !== n) return false;
  }
  return true;
}

function verifyManifest(m, ver, platform, electronVersion) {
  if (!m || typeof m !== 'object') return 'not-object';
  if (m.schemaVersion !== 1) return 'schema';
  if (String(m.version) !== String(ver)) return 'version';
  if (m.platform && m.platform !== platform) return 'platform';
  /* 清单里写了 arch 就必须核对：arm64 机器装 x64 的包会直接跑不起来 */
  if (m.arch && m.arch !== process.arch) return 'arch';
  const ev = electronVersion == null ? process.versions.electron : electronVersion;
  if (m.electronRange && !electronOk(m.electronRange, ev)) return 'electron';
  if (!Array.isArray(m.files) || m.files.length > MAX_FILES) return 'files';
  const seen = new Set();
  for (const f of m.files) {
    if (!f || !safeRel(f.path)) return 'path';
    if (seen.has(f.path)) return 'dup';
    seen.add(f.path);
    if (!/^[0-9a-f]{64}$/.test(String(f.sha256 || ''))) return 'sha';
    if (!Number.isFinite(f.size) || f.size < 0 || f.size > MAX_ZIP) return 'size';
  }
  return '';
}

class PetUpdater extends EventEmitter {
  constructor(opts) {
    super();
    const o = opts || {};
    this.app = o.app || app;          // 测试可注入假 app
    this.getConfig = o.getConfig || (() => ({}));
    this.dir = o.dir;
    this.appDir = path.resolve(o.appDir || __dirname);
    this.stateFile = path.join(this.dir, 'update-state.json');
    this.state = { etag: '', lastCheck: 0, skip: '', staged: '', version: '', notes: '' };
    this.busy = false;
    this.applying = false;       // 只能有一次替换在飞
    this.timer = null;
    this.lastError = '';
    this._sourceUrl = '';   // 本次实际取到索引的 URL，用来解析相对资产地址
  }

  start() {
    this._load();
    /* 上次替换失败会留下这个标记。以前写了没人读，用户只看到桌宠「不见了」。 */
    try {
      if (fs.existsSync(path.join(this.app.getPath('userData'), 'update-failed.flag'))) {
        this.lastError = 'update-failed';
      }
    } catch (e) {}
    this._first();
  }

  _load() {
    try {
      const o = JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
      if (o && typeof o === 'object') this.state = Object.assign(this.state, o);
    } catch (e) {}
  }

  _save() {
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(this.stateFile, JSON.stringify(this.state, null, 2), 'utf8');
    } catch (e) {}
  }

  _first() {
    const cfg = this.getConfig();
    if (cfg.peerUpdateMode === 'off') return;
    if (!Number(cfg.peerUpdateEvery)) return;
    const delay = 60000 + Math.floor(Math.random() * 120000);
    this.timer = setTimeout(() => this._tick(), delay);
  }

  _next() {
    const cfg = this.getConfig();
    if (cfg.peerUpdateMode === 'off') return;
    const every = Number(cfg.peerUpdateEvery) || 0;
    if (!every) return;
    const base = every * 60000;
    const jitter = Math.floor((Math.random() * 0.1 - 0.05) * base);
    this.timer = setTimeout(() => this._tick(), Math.max(60000, base + jitter));
  }

  /* 设置页改了「更新方式 / 检查频率」后立刻重排。
     不重排的话，旧的定时器可能还挂在 24 小时后，用户会以为设置没生效。 */
  reschedule() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    this._first();
  }

  async _tick() {
    try { await this.check({}); } catch (e) {}
    this._next();
  }

  /* 优先级：设置页里填的地址 > 环境变量 > 内置公开镜像。
     留空不是「回到 GitHub」，内置默认值本身就是可用的公开源。 */
  _base() {
    const cfg = this.getConfig() || {};
    const fromCfg = String(cfg.peerUpdateBase || '').trim();
    const fromEnv = String(process.env.PET_UPDATE_BASE || '').trim();
    return fromCfg || fromEnv || DEFAULT_SOURCE;
  }

  async _fetchReleases() {
    const urls = sourceUrls(this._base());
    if (!urls.length) return { ok: false, reason: 'source' };
    const headers = {
      'User-Agent': 'quizcopilot-pet-updater',
      Accept: 'application/json, application/vnd.github+json'
    };
    if (this.state.etag) headers['If-None-Match'] = this.state.etag;

    let last = 'source';
    for (const url of urls) {
      let res;
      try {
        res = await fetch(url, { headers: headers, signal: AbortSignal.timeout(15000) });
      } catch (e) {
        last = String((e && e.message) || e).slice(0, 60);
        continue;
      }
      if (res.status === 304) {
        this._sourceUrl = url;
        return { ok: true, list: null, cached: true };
      }
      if (res.status === 429 || (res.status === 403 && /api\.github\.com/.test(url))) {
        last = 'rate';
        continue;
      }
      if (!res.ok) { last = 'http-' + res.status; continue; }

      let list;
      try { list = await res.json(); } catch (e) { last = 'json'; continue; }
      /* 有些静态站对未知路径会回 200 + index.html，必须确认拿到的是数组 */
      if (!Array.isArray(list)) { last = 'json'; continue; }

      this._sourceUrl = url;
      const etag = res.headers.get('etag');
      if (etag) { this.state.etag = etag; this._save(); }
      return { ok: true, list: list, cached: false };
    }
    return { ok: false, reason: last };
  }

  /* releases 索引里的资产地址允许写相对文件名，这样换域名不用改索引。
     同源时把索引 URL 的 query（sharecode）补到资产 URL 上，
     否则站点会回 403「链接不完整」。跨域的绝对地址则原样不动。 */
  _resolveAsset(raw) {
    const s = String(raw || '');
    let src = null;
    try { src = new URL(this._sourceUrl || sourceUrls(this._base())[0]); } catch (e) { return s; }
    let out;
    try { out = new URL(s, src.href); } catch (e) { return s; }
    if (out.protocol !== 'https:') return s;
    if (out.origin === src.origin) {
      src.searchParams.forEach((v, k) => {
        if (!out.searchParams.has(k)) out.searchParams.set(k, v);
      });
    }
    return out.href;
  }

  _pick(list) {
    const rels = (list || []).filter((r) => r && /^pet-v\d/.test(String(r.tag_name || '')) && !r.draft && !r.prerelease);
    rels.sort((a, b) => compareVersion(String(b.tag_name).slice(5), String(a.tag_name).slice(5)));
    return rels[0] || null;
  }

  async check(opts) {
    if (this.busy) return { ok: false, reason: 'busy' };
    this.busy = true;
    try {
      const cfg = this.getConfig();
      if (cfg.peerUpdateMode === 'off' && !(opts && opts.force)) {
        return { ok: true, state: 'off' };
      }

      const cur = this.app.getVersion();
      const r = await this._fetchReleases();
      this.state.lastCheck = Date.now();
      this._save();

      if (!r.ok) {
        this.lastError = r.reason;
        this.emit('state', { state: 'error', reason: r.reason, version: cur });
        return { ok: false, reason: r.reason };
      }
      if (r.cached && !r.list) {
        this.emit('state', { state: 'latest', version: cur });
        return { ok: true, state: 'latest', version: cur };
      }

      const rel = this._pick(r.list);
      if (!rel) {
        this.emit('state', { state: 'latest', version: cur });
        return { ok: true, state: 'latest', version: cur };
      }

      const ver = String(rel.tag_name).slice(5);
      /* 版本号会进路径（staging/<ver>）和脚本，只认三段数字 */
      if (!/^\d+\.\d+\.\d+$/.test(ver)) return { ok: false, reason: 'version' };
      if (compareVersion(ver, cur) <= 0) {
        this.emit('state', { state: 'latest', version: cur });
        return { ok: true, state: 'latest', version: cur };
      }
      if (this.state.skip === ver) {
        this.emit('state', { state: 'skipped', version: ver, current: cur });
        return { ok: true, state: 'skipped', version: ver };
      }

      this.emit('state', {
        state: 'available', version: ver, current: cur,
        notes: String(rel.body || '').slice(0, 400)
      });

      /* notify 模式下也可以被用户手动推进：设置页点「下载并安装」时
         带 stage:true，走同一套验签 + 校验，不因为模式是 notify 就拒绝。 */
      if (cfg.peerUpdateMode === 'auto' || (opts && opts.stage)) return await this.stage(rel, ver);

      return { ok: true, state: 'available', version: ver };
    } finally {
      this.busy = false;
    }
  }

  /* 找资产要按「精确文件名」优先。
     同一个 Release 里还挂着 156 MB 的整包（也以 .zip 结尾），
     只按后缀匹配会先命中整包，更新器就会去下那个 —— 哈希必然对不上。
     老版本发过的资产名不完全一致，所以再留一层后缀兜底。 */
  _asset(rel, ext, ver) {
    const assets = (rel && rel.assets) || [];
    const want = 'desktop-pet-' + ver + ext;
    return assets.find((a) => String(a.name || '') === want) ||
      assets.find((a) => String(a.name || '').endsWith(ext)) || null;
  }

  async _download(url, cap) {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'quizcopilot-pet-updater' },
      signal: AbortSignal.timeout(30000)
    });
    if (!res.ok) throw new Error('http-' + res.status);
    /* 先看声明长度：被劫持的下载源返回 2GB 时，等 arrayBuffer 读完就 OOM 了 */
    const len = Number(res.headers.get('content-length'));
    if (Number.isFinite(len) && len > cap) throw new Error('too-large');
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > cap) throw new Error('too-large');
    return buf;
  }

  async stage(rel, ver) {
    try {
      const mAsset = this._asset(rel, '.json', ver);
      const sAsset = this._asset(rel, '.sig', ver);
      const zAsset = this._asset(rel, '.zip', ver);
      if (!mAsset || !sAsset || !zAsset) return { ok: false, reason: 'assets' };

      const mBuf = await this._download(this._resolveAsset(mAsset.browser_download_url), MAX_MANIFEST);
      const sBuf = await this._download(this._resolveAsset(sAsset.browser_download_url), MAX_SIG);

      const ok = crypto.verify(
        null,
        mBuf,
        crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: PUB_KEY }, format: 'jwk' }),
        Buffer.from(sBuf.toString('utf8').trim(), 'base64url')
      );
      if (!ok) return { ok: false, reason: 'signature' };

      let m = null;
      try { m = JSON.parse(mBuf.toString('utf8')); } catch (e) { return { ok: false, reason: 'manifest-json' }; }
      const bad = verifyManifest(m, ver, process.platform, process.versions.electron);
      if (bad) return { ok: false, reason: 'manifest-' + bad };

      const zBuf = await this._download(this._resolveAsset(zAsset.browser_download_url), MAX_ZIP);
      if (sha256(zBuf) !== String(m.zipSha256 || '')) return { ok: false, reason: 'zip-hash' };

      const staging = path.join(this.dir, 'staging', ver);
      try { fs.rmSync(staging, { recursive: true, force: true }); } catch (e) {}
      fs.mkdirSync(staging, { recursive: true });
      const zipPath = path.join(this.dir, 'pkg-' + ver + '.zip');
      fs.writeFileSync(zipPath, zBuf);

      const psFile = path.join(this.dir, 'extract.ps1');
      fs.writeFileSync(psFile, EXTRACT_PS, 'utf8');
      const code = await new Promise((resolve) => {
        execFile('powershell.exe',
          ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', psFile,
            '-Zip', zipPath, '-Dest', staging],
          { windowsHide: true, timeout: 60000 },
          (err) => resolve(err && typeof err.code === 'number' ? err.code : (err ? -1 : 0))
        );
      });
      try { fs.unlinkSync(zipPath); } catch (e) {}
      if (code !== 0) return { ok: false, reason: 'extract-' + code };

      for (const f of m.files) {
        const p = path.join(staging, f.path);
        let buf;
        try { buf = fs.readFileSync(p); } catch (e) { return { ok: false, reason: 'missing:' + f.path }; }
        if (buf.length !== f.size) return { ok: false, reason: 'size:' + f.path };
        if (sha256(buf) !== f.sha256) return { ok: false, reason: 'hash:' + f.path };
      }

      this.state.staged = staging;
      this.state.version = ver;
      this.state.notes = String(m.notes || '').slice(0, 400);
      this._save();
      this.emit('state', { state: 'staged', version: ver });
      return { ok: true, state: 'staged', version: ver };
    } catch (e) {
      return { ok: false, reason: String((e && e.message) || e).slice(0, 80) };
    }
  }

  _writable() {
    try {
      fs.accessSync(this.appDir, fs.constants.W_OK);
      return true;
    } catch (e) {
      return false;
    }
  }

  /* 生成脚本并后台启动。两个文件配合，各自解决一个问题：
     1. update-xxx.ps1 —— 所有路径都在这里，用 UTF-8 BOM 落盘。
        批处理按 OEM 代码页读文件，中文用户名（C:\Users\张三\...）会被读成乱码，
        这个运行时认 BOM，所以真正的活交给它干。
     2. update-xxx.cmd —— 只有 ASCII，靠 %~dp0 定位同目录的 ps1，
        所以文件夹叫什么名字都不会乱码；它负责把脚本拉起来。
     为什么不让 Node 直接起那个运行时：实测 detached 启动会立刻退出
     （DETACHED_PROCESS 下没有控制台），不 detached 又会在父进程退出时被一起带走。
     cmd 中转两个问题都没有。 */
  _runScript(lines) {
    const stamp = Date.now();
    const ps1 = path.join(this.dir, 'update-' + stamp + '.ps1');
    const cmd = path.join(this.dir, 'update-' + stamp + '.cmd');
    fs.writeFileSync(ps1, '\uFEFF' + lines.join('\r\n') + '\r\n', 'utf8');
    fs.writeFileSync(cmd,
      '@echo off\r\n' +
      'start "" /min powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0update-' +
      stamp + '.ps1' + '"\r\n' +
      'exit /b 0\r\n',
      'ascii');
    const child = spawn('cmd.exe', ['/c', cmd], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true
    });
    child.unref();
    return ps1;
  }

  /* 等自己这个 PID 消失。最多等 2 分钟，超时就照常往下走。 */
  _waitSelf() {
    return [
      '$pid0 = ' + process.pid,
      'for ($i = 0; $i -lt 150; $i++) {',
      '  if (-not (Get-Process -Id $pid0 -ErrorAction SilentlyContinue)) { break }',
      '  Start-Sleep -Milliseconds 800',
      '}'
    ];
  }

  /* PowerShell 单引号字符串：内部单引号要写两遍 */
  _q(v) {
    return "'" + String(v).replace(/'/g, "''") + "'";
  }

  /* 退出时应用。写一个等进程退出的 ps1，然后返回 true 让调用方 quit。 */
  applyOnQuit() {
    if (this.applying) return false;
    if (!this.state.staged || !fs.existsSync(this.state.staged)) return false;
    if (!this._writable()) {
      this.lastError = 'not-writable';
      return false;
    }
    this.applying = true;

    const bak = path.join(this.dir, 'backup');
    const flag = path.join(this.app.getPath('userData'), 'update-done.flag');
    const fail = path.join(this.app.getPath('userData'), 'update-failed.flag');
    const vbs = path.join(this.appDir, 'launch.vbs');
    const lines = [
      '$ErrorActionPreference = "SilentlyContinue"',
      '$app = ' + this._q(this.appDir),
      '$bak = ' + this._q(bak),
      '$stage = ' + this._q(this.state.staged),
      '$flag = ' + this._q(flag),
      '$fail = ' + this._q(fail),
      '$vbs = ' + this._q(vbs),
      /* 直接 Start-Process 一个 .vbs 依赖文件关联：有的机器把 .vbs 关联给了
         记事本 / 被安全软件禁用，于是「更新完了不重启」。显式用 wscript.exe。 */
      '$ws = Join-Path $env:SystemRoot "System32\\wscript.exe"',
      /* 优先直接起 electron.exe：不依赖 .vbs 文件关联，也不依赖 WSH 没被禁用。
         有的机器把 Windows Script Host 关了，Start-Process 一个 vbs 什么都不会发生，
         表现就是「更新完了，桌宠没回来」。 */
      '$exe = Join-Path $app "node_modules\\electron\\dist\\electron.exe"',
      '$launch = { if (Test-Path $exe) { $env:ELECTRON_RUN_AS_NODE = ""; Start-Process -FilePath $exe -ArgumentList (\'"\' + $app + \'"\') -WorkingDirectory $app } else { Start-Process -FilePath $ws -ArgumentList (\'"\' + $vbs + \'"\') } }',
      ...this._waitSelf(),
      'if (Test-Path $bak) { Remove-Item -Recurse -Force $bak -ErrorAction SilentlyContinue }',
      /* 备份必须成功才动程序：备份残缺时升级，出问题就没得回滚 */
      'robocopy $app $bak /E /XD node_modules tests tools dist .git /NFL /NDL /NJH /NJS | Out-Null',
      'if ($LASTEXITCODE -ge 8) {',
      '  Set-Content -Path $fail -Value ("backup-failed " + (Get-Date).ToString("s")) -Encoding UTF8',
      '  & $launch',
      '  exit 1',
      '}',
      'robocopy $stage $app /E /NFL /NDL /NJH /NJS | Out-Null',
      'if ($LASTEXITCODE -ge 8) {',
      /* 复制失败就把备份倒回去，别留一个半新半旧的目录 */
      '  robocopy $bak $app /E /NFL /NDL /NJH /NJS | Out-Null',
      '  Set-Content -Path $fail -Value ("copy-failed " + (Get-Date).ToString("s")) -Encoding UTF8',
      '  & $launch',
      '  exit 1',
      '}',
      'if (Test-Path $fail) { Remove-Item $fail -Force -ErrorAction SilentlyContinue }',
      'Set-Content -Path $flag -Value ((Get-Date).ToString("s")) -Encoding UTF8',
      'Start-Sleep -Seconds 1',
      '& $launch',
      'exit 0'
    ];
    try {
      this._runScript(lines);
      /* 已经交给脚本了，别让 will-quit 再起一个 */
      this.state.staged = '';
      this.state.version = '';
      this._save();
      return true;
    } catch (e) {
      this.applying = false;
      this.lastError = 'spawn';
      return false;
    }
  }

  rollback() {
    if (this.applying) return { ok: false, reason: 'busy' };
    const bak = path.join(this.dir, 'backup');
    if (!fs.existsSync(bak)) return { ok: false, reason: 'no-backup' };
    if (!this._writable()) return { ok: false, reason: 'not-writable' };
    this.applying = true;

    const vbs = path.join(this.appDir, 'launch.vbs');
    const lines = [
      '$ErrorActionPreference = "SilentlyContinue"',
      '$app = ' + this._q(this.appDir),
      '$bak = ' + this._q(bak),
      '$vbs = ' + this._q(vbs),
      '$ws = Join-Path $env:SystemRoot "System32\\wscript.exe"',
      '$exe = Join-Path $app "node_modules\\electron\\dist\\electron.exe"',
      '$launch = { if (Test-Path $exe) { $env:ELECTRON_RUN_AS_NODE = ""; Start-Process -FilePath $exe -ArgumentList (\'"\' + $app + \'"\') -WorkingDirectory $app } else { Start-Process -FilePath $ws -ArgumentList (\'"\' + $vbs + \'"\') } }',
      ...this._waitSelf(),
      'robocopy $bak $app /E /NFL /NDL /NJH /NJS | Out-Null',
      'if ($LASTEXITCODE -ge 8) { exit 1 }',
      'Start-Sleep -Seconds 1',
      '& $launch',
      'exit 0'
    ];
    try {
      this._runScript(lines);
      /* 回滚之后把暂存清掉：否则下次退出又会把坏版本装回来 */
      this.state.staged = '';
      this.state.version = '';
      this._save();
      return { ok: true };
    } catch (e) {
      this.applying = false;
      return { ok: false, reason: 'spawn' };
    }
  }

  status() {
    const cfg = this.getConfig();
    return {
      version: this.app.getVersion(),
      mode: cfg.peerUpdateMode || 'notify',
      every: Number(cfg.peerUpdateEvery) || 0,
      source: this._base(),
      lastCheck: this.state.lastCheck || 0,
      staged: this.state.version || '',
      skip: this.state.skip || '',
      error: this.lastError,
      writable: this._writable()
    };
  }
}

module.exports = { PetUpdater, safeRel, verifyManifest, electronOk, sha256, sourceUrls, PUB_KEY, DEFAULT_SOURCE };
