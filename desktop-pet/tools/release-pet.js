/* ============================================================
 * 打代码级更新包
 * ------------------------------------------------------------
 * 产物（dist/）：
 *   desktop-pet-<ver>.zip    只有程序文件，不含 node_modules
 *   desktop-pet-<ver>.json   manifest（逐文件 sha256）
 *   desktop-pet-<ver>.sig    manifest 的 Ed25519 分离签名
 *
 * 用法：node tools/release-pet.js ["更新说明"]
 * 前置：tools/release-key.local.json（node tools/make-release-key.js 生成）
 * ============================================================ */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const KEY = path.join(__dirname, 'release-key.local.json');

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function walk(dir, out) {
  for (const name of fs.readdirSync(path.join(ROOT, dir))) {
    const rel = dir + '/' + name;
    const abs = path.join(ROOT, rel);
    const st = fs.statSync(abs);
    if (st.isDirectory()) {
      if (name === 'node_modules' || name === 'dist') continue;
      walk(rel, out);
    } else if (st.isFile()) {
      /* 本地预览 / 调试文件（*.local.*）不进增量包：
         它们只在本机有用，带上只会增加体积和误触风险。 */
      if (/\.(map|log|png|jpg|zip)$/i.test(name) || /\.local\./i.test(name)) continue;
      out.push(rel);
    }
  }
}

function collect() {
  const files = [];
  for (const name of fs.readdirSync(ROOT)) {
    const abs = path.join(ROOT, name);
    if (!fs.statSync(abs).isFile()) continue;
    /* .cjs 是文本信箱的依赖 bundle：漏了它，增量更新后 require 会失败 */
    if (!/\.(js|cjs|vbs|cmd|json)$/.test(name)) continue;
    if (name === 'package-lock.json') continue;
    if (/\.local\./i.test(name)) continue;
    files.push(name);
  }
  walk('renderer', files);
  /* 诊断用的 PowerShell 小工具：手动抓取状态时会调用它问系统「最顶层是谁」。
     必须一起打包，否则整包里这条能力会静默失效。 */
  if (fs.existsSync(path.join(ROOT, 'tools', 'win-top.ps1'))) files.push('tools/win-top.ps1');
  return files.sort();
}

function main() {
  if (!fs.existsSync(KEY)) {
    console.error('缺少签名私钥：先运行 node tools/make-release-key.js');
    process.exit(1);
  }

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const version = String(pkg.version || '');
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    console.error('package.json 里的 version 不合法：' + version);
    process.exit(1);
  }

  const major = parseInt(String((pkg.devDependencies || {}).electron || '45').replace(/[^\d.]/g, ''), 10) || 45;
  const notes = String(process.argv[2] || '').slice(0, 400);
  const files = collect();

  fs.mkdirSync(DIST, { recursive: true });
  const stage = path.join(DIST, 'stage-' + version);
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(stage, { recursive: true });

  const entries = [];
  for (const rel of files) {
    const src = path.join(ROOT, rel);
    const dst = path.join(stage, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    const buf = fs.readFileSync(src);
    entries.push({ path: rel, size: buf.length, sha256: sha256(buf) });
  }

  const zip = path.join(DIST, 'desktop-pet-' + version + '.zip');
  try { fs.unlinkSync(zip); } catch (e) {}
  execFileSync('powershell.exe', [
    '-NoProfile', '-Command',
    'Compress-Archive -Path (Join-Path \'' + stage + '\' \'*\') -DestinationPath \'' + zip + '\' -Force'
  ], { windowsHide: true });

  const zipBuf = fs.readFileSync(zip);
  const manifest = {
    schemaVersion: 1,
    version: version,
    platform: process.platform,
    arch: process.arch,
    electronRange: '>=' + major + ' <' + (major + 1),
    createdAt: new Date().toISOString(),
    notes: notes,
    zipSha256: sha256(zipBuf),
    files: entries
  };

  const mPath = path.join(DIST, 'desktop-pet-' + version + '.json');
  const mBuf = Buffer.from(JSON.stringify(manifest, null, 2), 'utf8');
  fs.writeFileSync(mPath, mBuf);

  const jwk = JSON.parse(fs.readFileSync(KEY, 'utf8'));
  const priv = crypto.createPrivateKey({ key: jwk, format: 'jwk' });
  const sig = crypto.sign(null, mBuf, priv);
  const sPath = path.join(DIST, 'desktop-pet-' + version + '.sig');
  fs.writeFileSync(sPath, sig.toString('base64url'), 'utf8');

  fs.rmSync(stage, { recursive: true, force: true });

  console.log('版本 ' + version + ' · ' + entries.length + ' 个文件');
  console.log('  ' + path.relative(ROOT, zip) + '  ' + (zipBuf.length / 1024).toFixed(1) + ' KB');
  console.log('  ' + path.relative(ROOT, mPath));
  console.log('  ' + path.relative(ROOT, sPath));
  console.log('');
  console.log('发布：');
  console.log('  gh release create pet-v' + version + ' \\');
  console.log('    "' + zip + '" "' + mPath + '" "' + sPath + '" \\');
  console.log('    --title "桌宠 ' + version + '" --notes "' + (notes || '更新说明') + '"');
}

/* 被测试 require 时只导出 collect，不真的发版 */
if (require.main === module) main();

module.exports = { collect };
