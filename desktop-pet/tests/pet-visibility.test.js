const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const main = fs.readFileSync(path.join(__dirname, '../main.js'), 'utf8');
const net = fs.readFileSync(path.join(__dirname, '../renderer/peer-net.js'), 'utf8');

test('Ctrl+Alt+H 是显示/隐藏切换，不是只能隐藏', () => {
  assert.match(main, /\['CommandOrControl\+Alt\+H', toggleWin\]/);
  assert.ok(!/hidePet/.test(main), '不要再留一个只 hide 的入口');
  assert.match(main, /function showPet\(\)/);
});

test('重新显示时复位访客层输入和主窗穿透', () => {
  const i = main.indexOf('function showPet()');
  assert.ok(i > 0);
  const block = main.slice(i, i + 700);
  assert.match(block, /resetOverlayInput\(true\)/);
  assert.match(block, /resetPetInput\(\)/);
  assert.match(block, /raisePet\(\)/);
});

test('叮一下发送后本地也播一个铃铛事件', () => {
  assert.match(net, /interactive\('effect', \{ k: 'ding' \}, to, \{ k: 'ding' \}/);
});

test('访客层抬升时不能 moveTop 已隐藏的主窗（Windows 会把它显示出来）', () => {
  const hub = fs.readFileSync(path.join(__dirname, '../peer-hub.js'), 'utf8');
  const i = hub.indexOf('raise() {');
  assert.ok(i > 0);
  const block = hub.slice(i, i + 1400);
  assert.match(block, /pw\.isVisible\(\)/, 'moveTop 前必须判断主窗可见');
  assert.match(block, /if \(pw && !pw\.isDestroyed\(\) && pw\.isVisible\(\)\)/);
});
