/* 好友面板的多屏位置记忆：只测纯函数（挑屏 + 夹取），
   真正的窗口落位由 tests/peer-social-ui.cjs 之外的真机验收覆盖。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pickDisplay, fitPanel, normalizePlacement, placementFromBounds } = require('../peer-panel-place');

const D1 = { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
const D2 = { id: 2, workArea: { x: 1920, y: 0, width: 1280, height: 984 } };

test('上次那块屏还在就用它，哪怕桌宠在另一块屏', () => {
  const d = pickDisplay([D1, D2], { displayId: 2, x: 2100, y: 120 }, { x: 400, y: 900 });
  assert.equal(d.id, 2);
});

test('屏幕 id 变了就按上次坐标找最近的一块', () => {
  const d = pickDisplay([D1, D2], { displayId: 99, x: 2100, y: 120 }, { x: 400, y: 900 });
  assert.equal(d.id, 2);
});

test('副屏被拔掉：按坐标回落到主屏，不会把窗口留在屏幕外', () => {
  const d = pickDisplay([D1], { displayId: 2, x: 2100, y: 120 }, { x: 400, y: 900 });
  assert.equal(d.id, 1);
  const fit = fitPanel({ x: 2100, y: 120, width: 560, height: 660 }, d.workArea, null);
  assert.equal(fit.x, 1920 - 560 - 8);
  assert.ok(fit.y >= 8 && fit.y <= 1040 - 660 - 8);
});

test('第一次打开：贴桌宠上方，并且完整落在工作区里', () => {
  const fit = fitPanel({ width: 560, height: 660 }, D1.workArea, { x: 400, y: 900 });
  assert.equal(fit.width, 560);
  assert.equal(fit.height, 660);
  assert.ok(fit.x >= 8 && fit.x + fit.width <= 1920 - 8);
  assert.ok(fit.y >= 8 && fit.y + fit.height <= 1040 - 8);
});

test('记住的尺寸比当前屏还大：缩到工作区以内', () => {
  const fit = fitPanel({ width: 1100, height: 1000, x: 2000, y: 20 }, D2.workArea, null);
  assert.equal(fit.width, 1100);
  assert.equal(fit.height, 984 - 16);
  assert.ok(fit.y >= 8);
});

test('窗口坐标被夹回工作区边界', () => {
  const fit = fitPanel({ width: 560, height: 660, x: -5000, y: 99999 }, D1.workArea, null);
  assert.equal(fit.x, 8);
  assert.equal(fit.y, 1040 - 660 - 8);
});

test('老配置文件只有宽高：补默认值，按第一次打开处理', () => {
  const p = normalizePlacement({ width: 600, height: 700 });
  assert.equal(p.width, 600);
  assert.equal(p.height, 700);
  assert.equal(p.x, null);
  assert.equal(p.y, null);
  assert.equal(p.displayId, null);
});

test('配置文件损坏 / 空值：回到默认尺寸，不抛异常', () => {
  for (const bad of [null, undefined, {}, { width: 'x', height: null }, [], 'hi']) {
    const p = normalizePlacement(bad);
    assert.equal(p.width, 620);
    assert.equal(p.height, 700);
    assert.equal(p.x, null);
  }
});

test('关窗时写出的格式能被下次原样读回来', () => {
  const saved = placementFromBounds({ x: 2100, y: 120, width: 620, height: 700 }, D2);
  assert.deepEqual(saved, { width: 620, height: 700, x: 2100, y: 120, displayId: 2 });
  const back = normalizePlacement(saved);
  assert.deepEqual(back, saved);
});
