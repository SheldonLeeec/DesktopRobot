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

/* ---------------- 隐身：收自己 = 收所有人，并且广播出去 ---------------- */

test('收起桌宠时要通知渲染层 + 访客层，叫回来要复位', () => {
  assert.match(main, /function setPetHiddenByUser\(on\)/);
  assert.match(main, /win\.webContents\.send\('pet:peer-hidden', \{ on: next \}\)/);
  assert.match(main, /peerHub\.setUserHidden\(next\)/);

  const hide = main.indexOf('setPetHiddenByUser(true)');
  const show = main.slice(main.indexOf('function showPet()'), main.indexOf('function showPet()') + 700);
  assert.ok(hide > 0, 'toggleWin 收起时要标隐身');
  assert.match(show, /setPetHiddenByUser\(false\)/, 'showPet 是所有「叫回来」路径的唯一出口');
});

test('隐身时访客层必须一起收：判据只有 peer-hub 一处', () => {
  const hub = fs.readFileSync(path.join(__dirname, '../peer-hub.js'), 'utf8');
  assert.match(hub, /overlayWanted\(\)/);
  assert.match(hub, /this\.userHidden && cfg\.peerHideAll !== false/);
  /* 主进程的健康检查不能再自己抄一份「房间有人就显示」 */
  assert.match(main, /peerHub\.overlayWanted\(\)/);
});

test('隐身期间不接恶作剧（晃窗 / 抢鼠标会作用在不存在的窗口上）', () => {
  assert.match(main, /if \(petHidden\) return \{ ok: false, why: 'hidden', reason: 'hidden' \}/);
  assert.match(net, /if \(S\.hid\) \{ receipt\(env, fp, \{ ok: false, why: 'hidden' \}\); break; \}/);
  assert.match(net, /hidden: '对方正在隐身/);
});

test('对方隐身：本体半透明 + 昵称牌标「隐身中」，特效不播', () => {
  const peers = fs.readFileSync(path.join(__dirname, '../renderer/peers.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '../renderer/peers.css'), 'utf8');
  assert.match(peers, /dataset\.hid = p\.hid \? '1' : '0'/);
  assert.match(peers, /' · 隐身中'/);
  /* 隐身和 away 叠加会淡到看不见，必须互斥 */
  assert.match(peers, /dataset\.away = \(p\.away && !p\.hid\) \? '1' : '0'/);
  assert.match(css, /\.qc-peer\[data-hid="1"\] \.qc-peer-scale \{ opacity:/);
  assert.match(peers, /dataset\.hid === '1'[\s\S]{0,120}ev\.k !== 'chat'/);
});
