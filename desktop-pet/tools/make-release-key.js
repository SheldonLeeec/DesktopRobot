/* ============================================================
 * 生成发布签名密钥
 * ------------------------------------------------------------
 * 私钥写到 tools/release-key.local.json（已 gitignore），
 * 公钥打印出来，粘到 peer-update.js 的 PUB_KEY。
 *
 * 用法：node tools/make-release-key.js [--force]
 * ============================================================ */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, 'release-key.local.json');

if (fs.existsSync(OUT) && process.argv.indexOf('--force') < 0) {
  console.error('已存在 ' + OUT + '；要覆盖请加 --force');
  process.exit(1);
}

const pair = crypto.generateKeyPairSync('ed25519');
const jwk = pair.privateKey.export({ format: 'jwk' });
const pub = pair.publicKey.export({ format: 'jwk' }).x;

fs.writeFileSync(OUT, JSON.stringify(jwk, null, 2), 'utf8');

console.log('私钥已写入 ' + OUT + '（不要提交）');
console.log('');
console.log('把下面这行粘到 desktop-pet/peer-update.js 的 PUB_KEY：');
console.log("const PUB_KEY = '" + pub + "';");
