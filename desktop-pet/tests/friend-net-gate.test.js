'use strict';
/* 好友通道的 8192 闸门是语音/照片能否送达的命门。
   这是源码级回归：以后谁把它改回 4096，测试会立刻红。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');

test('好友通道渲染层闸门与主进程一致，且超长会报错而不是静默吞', () => {
  const src = fs.readFileSync(path.join(root, 'renderer/friend-net.js'), 'utf8');
  assert.match(src, /const FRIEND_MAX = 8192/);
  assert.match(src, /length>FRIEND_MAX/);
  assert.match(src, /friends-error/);
  assert.equal(src.includes('<=4096'), false, '不能再留 4096 的旧闸门');
});

test('好友通道白名单包含私聊的文本/语音/回执/照片/撤回', () => {
  const src = fs.readFileSync(path.join(root, 'peer-friends.js'), 'utf8');
  for (const t of ['dm', 'dmv', 'dma', 'dmr', 'dmi', 'dmx']) {
    assert.ok(src.includes("m.type==='" + t + "'"), '缺 ' + t);
  }
});
