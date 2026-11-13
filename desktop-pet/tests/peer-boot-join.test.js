'use strict';
/* 开机进房以前靠 did-finish-load + 1500ms；页面先加载完就永远不触发。
   这是源码级回归：谁再把固定等待或单事件监听写回来，测试立刻红。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
const net = fs.readFileSync(path.join(root, 'renderer/peer-net.js'), 'utf8');

test('开机进房改成 peer:ready + 配置双条件，不再用 1500ms 固定等待', () => {
  assert.match(main, /function maybeBootJoin\(\)/);
  assert.match(main, /rendererReady\s*=\s*true/);
  assert.match(main, /bootJoin\s*=\s*\{\s*invite:/);
  assert.match(main, /ipcMain\.on\('peer:ready'/);
  assert.ok(!/once\('did-finish-load',\s*\(\)\s*=>\s*\{\s*setTimeout\([\s\S]{0,120}?1500/.test(main),
    '旧的 did-finish-load + 1500 组合必须删掉');
});

test('页面重载后允许重新进房', () => {
  assert.match(main, /did-start-loading/);
  assert.match(main, /if \(bootJoin\) bootJoin\.fired = false/);
});

test('preload 暴露 peerReady，渲染层脚本就位后上报', () => {
  assert.match(preload, /peerReady:\s*\(\)\s*=>\s*ipcRenderer\.send\('peer:ready'\)/);
  assert.match(net, /api\.peerReady/);
});

test('重连有传输代号保护，只重建信令', () => {
  assert.match(net, /netGen/);
  assert.match(net, /gen !== S\.netGen/);
  assert.match(net, /signal-rejoin/);
  assert.match(net, /function scheduleRejoin\(\)/);
  assert.match(net, /S\.netGen\+\+/);
});

test('里程碑日志 [peer] 正常落盘，不再被白名单吞掉', () => {
  assert.match(main, /'\[peer\] '/);
  assert.match(net, /function milestone\(/);
  assert.match(net, /\[peer\] /);
});
