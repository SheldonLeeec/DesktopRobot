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

test('访客层抬升时绝不 moveTop 主窗（隐藏窗会被重新显示，拖动中还会抢走指针）', () => {
  const hub = fs.readFileSync(path.join(__dirname, '../peer-hub.js'), 'utf8');
  const i = hub.indexOf('raise() {');
  assert.ok(i > 0);
  const block = hub.slice(i, i + 1600).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.ok(!/\.moveTop\(\)/.test(block), '抬升只允许 setAlwaysOnTop，不允许 moveTop');
});
