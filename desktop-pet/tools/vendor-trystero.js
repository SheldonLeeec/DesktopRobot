/* ============================================================
 * 把 trystero 打成 IIFE（一次性，产物入库）
 * ------------------------------------------------------------
 * 为什么要打包：file:// 页面的 origin 是 null，Chromium 会按 CORS
 * 拦掉 <script type="module"> 和 import()。trystero 是纯 ESM，
 * 不打包根本进不了渲染层。
 *
 * 用法：node tools/vendor-trystero.js
 * 产物：renderer/vendor/trystero.js（挂到 window.Trystero）
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'renderer', 'vendor', 'trystero.js');

async function main() {
  const pkgPath = require.resolve('trystero/package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const entry = path.join(path.dirname(pkgPath), 'dist', 'index.mjs');

  if (!fs.existsSync(entry)) {
    throw new Error('找不到 trystero 入口：' + entry);
  }

  const result = await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    format: 'iife',
    globalName: 'Trystero',
    platform: 'browser',
    target: ['chrome128'],
    minify: true,
    legalComments: 'none',
    write: false,
    define: { 'process.env.NODE_ENV': '"production"' }
  });

  const code = result.outputFiles[0].text;
  const sha = crypto.createHash('sha256').update(code).digest('hex');

  const banner =
    '/* trystero ' + pkg.version + ' · ' + (pkg.license || 'MIT') + '\n' +
    ' * 由 tools/vendor-trystero.js 生成，不要手改。\n' +
    ' * 升级流程：改 package.json 版本 → node tools/vendor-trystero.js → 提交产物。\n' +
    ' * sha256:' + sha + '\n' +
    ' */\n';

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, banner + code, 'utf8');

  // 自检：产物必须是浏览器能直接跑的 IIFE，不能残留 CommonJS 的 require
  const text = fs.readFileSync(OUT, 'utf8');
  if (/\brequire\(/.test(text)) throw new Error('产物里还有 require()，format 选错了');
  if (!/joinRoom/.test(text)) throw new Error('产物里没有 joinRoom，入口选错了');

  console.log('trystero ' + pkg.version + ' → ' + path.relative(ROOT, OUT));
  console.log('大小 ' + (Buffer.byteLength(text) / 1024).toFixed(1) + ' KB');
  console.log('sha256 ' + sha);
}

main().catch((e) => {
  console.error(String((e && e.message) || e));
  process.exit(1);
});
