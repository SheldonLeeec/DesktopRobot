/* 增量包的文件清单：.cjs bundle 漏了，老用户更新后信箱会静默不可用。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { collect } = require('../tools/release-pet');

test('增量包包含信箱的服务端文件与依赖 bundle', () => {
  const files = collect();
  for (const f of [
    'peer-mail-canon.js',
    'peer-mail-crypto.js',
    'peer-mail-vendor.js',
    'peer-mailbox.js',
    'peer-shortid.js',
    'peer-mail-binding.js',
    'peer-mail-rotate.js',
    'peer-mail-transport.js',
    'peer-mail-inbox.js',
    'peer-mail-dm.js',
    'peer-mail-service.js',
    'peer-mail.bundle.cjs'
  ]) {
    assert.equal(files.indexOf(f) >= 0, true, '缺文件：' + f);
  }
});

test('增量包不带源码目录和 node_modules', () => {
  const files = collect();
  assert.equal(files.some((f) => f.indexOf('tests/') === 0), false);
  assert.equal(files.some((f) => f.indexOf('node_modules/') === 0), false);
  assert.equal(files.some((f) => f.indexOf('.local.') >= 0), false);
});
