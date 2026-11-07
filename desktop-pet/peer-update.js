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

const API = 'https://api.github.com/repos/sheldonlecc/quiz-copilot/releases?per_page=20';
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
    this.timer = null;
    this.lastError = '';
  }

  start() {
    this._load();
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

  async _tick() {
    try { await this.check({}); } catch (e) {}
    this._next();
  }

  _base() {
    return process.env.PET_UPDATE_BASE || '';
  }

  async _fetchReleases() {
    const base = this._base();
    const url = base ? base.replace(/\/+$/, '') + '/releases' : API;
    const headers = {
      'User-Agent': 'quizcopilot-pet-updater',
      Accept: 'application/vnd.github+json'
    };
    if (this.state.etag) headers['If-None-Match'] = this.state.etag;

    const res = await fetch(url, { headers: headers, signal: AbortSignal.timeout(15000) });
    if (res.status === 304) return { ok: true, list: null, cached: true };
    if (res.status === 403 || res.status === 429) return { ok: false, reason: 'rate' };
    if (!res.ok) return { ok: false, reason: 'http-' + res.status };

    const etag = res.headers.get('etag');
    if (etag) { this.state.etag = etag; this._save(); }

    let list = null;
    try { list = await res.json(); } catch (e) { return { ok: false, reason: 'json' }; }
    return { ok: true, list: Array.isArray(list) ? list : [], cached: false };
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

      const mBuf = await this._download(mAsset.browser_download_url, MAX_MANIFEST);
      const sBuf = await this._download(sAsset.browser_download_url, MAX_SIG);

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

      const zBuf = await this._download(zAsset.browser_download_url, MAX_ZIP);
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

  _runCmd(lines) {
    const file = path.join(this.dir, 'update-' + Date.now() + '.cmd');
    fs.writeFileSync(file, lines.join('\r\n') + '\r\n', 'utf8');
    const child = spawn('cmd.exe', ['/c', file], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true
    });
    child.unref();
    return file;
  }

  /* 等自己这个 PID 消失的批处理片段。
     不能用 find "1234" —— tasklist 的内存列里也可能出现 1234，
     会让脚本永远等下去。改用 CSV + 带引号的 "PID"。 */
  _waitSelf() {
    return [
      'set n=0',
      ':wait',
      'tasklist /FI "PID eq ' + process.pid + '" /FO CSV /NH 2>nul | find "\\"' + process.pid + '\\"" >nul',
      'if errorlevel 1 goto go',
      'set /a n+=1',
      'if %n% GEQ 120 goto fail',
      'timeout /t 1 /nobreak >nul',
      'goto wait',
      ':go'
    ];
  }

  /* 退出时应用。写入一个等进程退出的 cmd，然后返回 true 让调用方 quit。 */
  applyOnQuit() {
    if (!this.state.staged || !fs.existsSync(this.state.staged)) return false;
    if (!this._writable()) {
      this.lastError = 'not-writable';
      return false;
    }

    const bak = path.join(this.dir, 'backup');
    const flag = path.join(this.app.getPath('userData'), 'update-done.flag');
    const fail = path.join(this.app.getPath('userData'), 'update-failed.flag');
    const lines = [
      '@echo off',
      'setlocal',
      ...this._waitSelf(),
      'if exist "' + bak + '" rd /s /q "' + bak + '"',
      'robocopy "' + this.appDir + '" "' + bak + '" /E /XD node_modules tests tools dist .git /NFL /NDL /NJH /NJS >nul',
      'robocopy "' + this.state.staged + '" "' + this.appDir + '" /E /NFL /NDL /NJH /NJS >nul',
      'if errorlevel 8 goto fail',
      'if exist "' + fail + '" del /q "' + fail + '"',
      'echo %DATE% %TIME% > "' + flag + '"',
      'start "" /D "' + this.appDir + '" "' + path.join(this.appDir, 'launch.vbs') + '"',
      'exit /b 0',
      ':fail',
      /* 复制失败就把备份倒回去，别留一个半新半旧的目录 */
      'robocopy "' + bak + '" "' + this.appDir + '" /E /NFL /NDL /NJH /NJS >nul',
      'echo %DATE% %TIME% robocopy failed > "' + fail + '"',
      'exit /b 1'
    ];
    try {
      this._runCmd(lines);
      return true;
    } catch (e) {
      this.lastError = 'spawn';
      return false;
    }
  }

  rollback() {
    const bak = path.join(this.dir, 'backup');
    if (!fs.existsSync(bak)) return { ok: false, reason: 'no-backup' };
    if (!this._writable()) return { ok: false, reason: 'not-writable' };
    const lines = [
      '@echo off',
      'setlocal',
      ...this._waitSelf(),
      'robocopy "' + bak + '" "' + this.appDir + '" /E /NFL /NDL /NJH /NJS >nul',
      'if errorlevel 8 exit /b 1',
      'start "" /D "' + this.appDir + '" "' + path.join(this.appDir, 'launch.vbs') + '"',
      'exit /b 0'
    ];
    try {
      this._runCmd(lines);
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: 'spawn' };
    }
  }

  status() {
    const cfg = this.getConfig();
    return {
      version: this.app.getVersion(),
      mode: cfg.peerUpdateMode || 'notify',
      every: Number(cfg.peerUpdateEvery) || 0,
      lastCheck: this.state.lastCheck || 0,
      staged: this.state.version || '',
      skip: this.state.skip || '',
      error: this.lastError,
      writable: this._writable()
    };
  }
}

module.exports = { PetUpdater, safeRel, verifyManifest, electronOk, sha256, PUB_KEY };
