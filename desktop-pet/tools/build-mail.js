/* ============================================================
 * 把文本信箱的密码学层打成单文件 CJS
 * ------------------------------------------------------------
 * 为什么必须打：增量包（tools/release-pet.js 的 collect()）**不含
 * node_modules**。如果主进程直接 require('nostr-tools')，老用户
 * 更新后会在启动时崩在 MODULE_NOT_FOUND。
 *
 * 产物入库（和 renderer/vendor/trystero.js 同一策略），
 * 这样打包脚本不需要再跑一次构建。
 * ============================================================ */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..');
/* 入口只收第三方能力，不把项目代码打进去：
   项目代码跟着增量包走，bundle 只负责「没有 node_modules 时也能 require」。 */
const ENTRY = path.join(ROOT, 'tools', 'mail-vendor-entry.js');
/* --out 给测试用：构建到临时目录再和入库产物比，避免测试改工作区 */
const outIdx = process.argv.indexOf('--out');
const OUT = outIdx > 0
  ? path.resolve(process.argv[outIdx + 1])
  : path.join(ROOT, 'peer-mail.bundle.cjs');

function nostrVersion() {
  const p = path.join(ROOT, 'node_modules', 'nostr-tools', 'package.json');
  return JSON.parse(fs.readFileSync(p, 'utf8')).version;
}

async function main() {
  const version = nostrVersion();
  const result = await esbuild.build({
    entryPoints: [ENTRY],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    outfile: OUT,
    external: [],
    legalComments: 'none',
    banner: {
      js: '/* 自动生成：node tools/build-mail.js\n' +
        ' * 内含 nostr-tools ' + version + ' 与 @noble/curves，请勿手改。\n' +
        ' * 入口：tools/mail-vendor-entry.js\n' +
        ' */'
    },
    define: {
      __QC_NOSTR_VERSION__: JSON.stringify(version)
    },
    logLevel: 'warning',
    metafile: true
  });

  const buf = fs.readFileSync(OUT);
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  const inputs = Object.keys(result.metafile.inputs).length;
  console.log('bundle ->', path.relative(ROOT, OUT));
  console.log('  nostr-tools', version, '| inputs', inputs, '| bytes', buf.length);
  console.log('  sha256', sha);
}

main().catch((e) => {
  console.error('build-mail failed:', e && e.message ? e.message : e);
  process.exit(1);
});
