/* ============================================================
 * 把扩展图标做成 Windows 用的 .ico
 * ------------------------------------------------------------
 * 源图：quiz-copilot/icons/icon{16,32,48,128}.png
 * 产物：desktop-pet/build/icon.ico（提交进仓库，打包时直接读）
 *
 * 只做「把现成的 PNG 塞进 ICO 容器」这一件事：Windows Vista 起
 * 支持 PNG 压缩的图标，不需要转 BMP，也不用装图形库。
 *
 * 用法：node tools/make-icon.js
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');

const PET = path.join(__dirname, '..');
const SRC = path.join(PET, '..', 'quiz-copilot', 'icons');
const OUT_DIR = path.join(PET, 'build');
const OUT = path.join(OUT_DIR, 'icon.ico');
const SIZES = [16, 32, 48, 128];

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function build(pics) {
  const count = pics.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);        // reserved
  header.writeUInt16LE(1, 2);        // 1 = icon
  header.writeUInt16LE(count, 4);

  const dir = Buffer.alloc(16 * count);
  let offset = 6 + 16 * count;

  pics.forEach((p, i) => {
    const o = i * 16;
    const side = p.size >= 256 ? 0 : p.size;   // 256 用 0 表示
    dir.writeUInt8(side, o);
    dir.writeUInt8(side, o + 1);
    dir.writeUInt8(0, o + 2);                  // 调色板数
    dir.writeUInt8(0, o + 3);                  // reserved
    dir.writeUInt16LE(1, o + 4);               // planes
    dir.writeUInt16LE(32, o + 6);              // bpp
    dir.writeUInt32LE(p.buf.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += p.buf.length;
  });

  return Buffer.concat([header, dir, ...pics.map((p) => p.buf)]);
}

const pics = [];
for (const size of SIZES) {
  const file = path.join(SRC, 'icon' + size + '.png');
  if (!fs.existsSync(file)) {
    console.warn('缺图，跳过：' + file);
    continue;
  }
  const buf = fs.readFileSync(file);
  if (!buf.subarray(0, 8).equals(PNG_SIG)) {
    throw new Error('不是 PNG：' + file);
  }
  pics.push({ size, buf });
}

if (!pics.length) throw new Error('一张图都没找到，看看 ' + SRC);

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT, build(pics));

console.log('图标尺寸：' + pics.map((p) => p.size).join(' / '));
console.log('产出：' + OUT + '（' + (fs.statSync(OUT).size / 1024).toFixed(1) + ' KB）');
