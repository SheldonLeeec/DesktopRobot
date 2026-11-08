const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

/* 话痨等级只有一个主人：设置页写进 Q.S.chatLevel。
   专注模式以前每帧把它改回 2，「0 = 一句话不说」永远保不住。
   这里用源码约束把这条规则钉住，避免以后又有人顺手改。 */
test('专注模式不再改写用户的 chatLevel，只加静音旁路', () => {
  const src = fs.readFileSync(path.join(__dirname, '../renderer/focus-client.js'), 'utf8');
  assert.ok(!/Q\.S\.chatLevel\s*=/.test(src), 'focus-client 不能赋值 chatLevel');
  assert.match(src, /Q\.S\.chatMuted\s*=/);
});

test('话痨调度在 chatMuted 时直接返回 0', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../quiz-copilot/content/82-chat.js'), 'utf8');
  const i = src.indexOf('function level()');
  assert.ok(i > 0);
  assert.match(src.slice(i, i + 320), /S\.chatMuted[\s\S]{0,40}return 0/);
});
