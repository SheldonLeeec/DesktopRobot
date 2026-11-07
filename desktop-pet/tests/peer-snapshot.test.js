const { test } = require('node:test');
const assert = require('node:assert/strict');
const { diffState } = require('../peer-snapshot');

test('只报真正变化的字段', () => {
  const a = { main: { visible: true, ign: 0 }, renderer: { nodes: 2 } };
  const b = { main: { visible: true, ign: 1 }, renderer: { nodes: 2 } };
  assert.deepEqual(diffState(a, b), ['main.ign: 0 → 1']);
});

test('空值/缺字段也能比', () => {
  assert.deepEqual(diffState({ a: 1 }, { a: 2, b: 3 }), ['a: 1 → 2', 'b: (无) → 3']);
  assert.deepEqual(diffState(null, { a: 1 }), ['a: (无) → 1']);
});

test('数组整体比较，不逐项展开', () => {
  const a = { rows: [{ x: 1 }, { x: 2 }] };
  const b = { rows: [{ x: 1 }, { x: 9 }] };
  const d = diffState(a, b);
  assert.equal(d.length, 1);
  assert.match(d[0], /^rows: /);
});

test('时间戳与心跳年龄不算差异', () => {
  const a = { t: 1, age: 100, main: { age: 100, seq: 1, visible: true } };
  const b = { t: 2, age: 900, main: { age: 900, seq: 9, visible: true } };
  assert.deepEqual(diffState(a, b), []);
});

test('差异条目数有上限，避免日志爆掉', () => {
  const a = {}, b = {};
  for (let i = 0; i < 40; i++) { a['k' + i] = 0; b['k' + i] = 1; }
  assert.equal(diffState(a, b, 5).length, 5);
});
