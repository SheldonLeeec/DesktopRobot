const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

/* preload 里 invoke 的每个通道，主进程都必须有 handle。
   照片缩略图就是因为漏了 handle，面板一直显示「照片读取失败」——
   这类错误测试里一旦自己 mock 通道就永远发现不了，所以单独盯着源码。 */
test('preload 的每个 invoke 通道都有主进程处理器', () => {
  const pre = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
  /* handler 可能被抽到 peer-photo-save.js 这类模块里，不能只扫 main.js。 */
  const handled = new Set();
  for (const f of fs.readdirSync(root)) {
    if (!f.endsWith('.js')) continue;
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    for (const m of src.matchAll(/ipcMain\.handle\('([^']+)'/g)) handled.add(m[1]);
  }
  const invoke = [...new Set([...pre.matchAll(/ipcRenderer\.invoke\('([^']+)'/g)].map((m) => m[1]))];
  const missing = invoke.filter((ch) => !handled.has(ch));
  assert.deepEqual(missing, [], '缺少 ipcMain.handle：' + missing.join(', '));
});

test('照片缩略图/原图通道必须直接注册，不能只藏在 peer:command 分支里', () => {
  const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  assert.match(main, /ipcMain\.handle\('peer:image-thumb'/);
  assert.match(main, /ipcMain\.handle\('peer:image-full'/);
});
