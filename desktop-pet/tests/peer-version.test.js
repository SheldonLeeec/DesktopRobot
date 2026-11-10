'use strict';
/* 版本比较与右键菜单标题排版（纯逻辑，不启动 Electron）。 */
const test = require('node:test');
const assert = require('node:assert');
const { state, menuTitle, width } = require('../peer-version');

test('对方版本相对本机的四种状态', () => {
  assert.equal(state('0.26.0', '0.27.1'), 'older');
  assert.equal(state('0.27.1', '0.27.1'), 'same');
  assert.equal(state('0.28.0', '0.27.1'), 'newer');
  assert.equal(state('', '0.27.1'), 'unknown');
  assert.equal(state('abc', '0.27.1'), 'unknown');
  assert.equal(state('0.27.2', '0.27.1'), 'newer');
});

test('菜单标题：昵称在左，版本在右，整行宽度稳定', () => {
  const line = menuTitle('小星星', '0.27.1', 30);
  assert.ok(line.startsWith('小星星'));
  assert.ok(line.endsWith('v0.27.1'));
  assert.ok(line.includes('\u3000'), '用全角空格把版本顶到右边');
  assert.equal(width(line), 30);

  const long = menuTitle('一个特别特别特别长的昵称', '0.27.1', 30);
  assert.ok(long.endsWith('v0.27.1'));
  assert.ok(width(long) <= 40, '昵称过长时不要把菜单撑爆');
});

test('没有版本号时显示「版本未知」，旧版也能看懂', () => {
  const line = menuTitle('阿蓝', '', 30);
  assert.ok(line.startsWith('阿蓝'));
  assert.ok(line.endsWith('版本未知'));
});
