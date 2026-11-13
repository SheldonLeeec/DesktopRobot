'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../draw-codec');

test('坐标量化到 0..1000，越界被钳住', () => {
  assert.deepEqual(C.point(-5, 1200), [0, 1000]);
  assert.deepEqual(C.point(12.6, 33.2), [13, 33]);
  assert.deepEqual(C.point('x', null), [0, 0]);
});

test('add 建新笔画，同 sid 追加点', () => {
  const strokes = [];
  assert.equal(C.applyOp(strokes, { op: 'add', sid: 's1', fp: 'A', c: 1, w: 2, pts: [[1, 2], [3, 4]] }), true);
  assert.equal(strokes.length, 1);
  assert.equal(strokes[0].pts.length, 2);
  C.applyOp(strokes, { op: 'add', sid: 's1', pts: [[5, 6]] });
  assert.equal(strokes.length, 1);
  assert.equal(strokes[0].pts.length, 3);
});

test('undo 只回退最后一笔；clear 清空', () => {
  const strokes = [];
  C.applyOp(strokes, { op: 'add', sid: 'a', fp: 'A', pts: [[1, 1]] });
  C.applyOp(strokes, { op: 'add', sid: 'b', fp: 'A', pts: [[2, 2]] });
  assert.equal(C.applyOp(strokes, { op: 'undo', fp: 'A' }), true);
  assert.equal(strokes.length, 1);
  assert.equal(strokes[0].sid, 'a');
  assert.equal(C.applyOp(strokes, { op: 'clear' }), true);
  assert.equal(strokes.length, 0);
});

test('单条消息最多 30 个点', () => {
  const strokes = [];
  const pts = [];
  for (let i = 0; i < 60; i++) pts.push([i, i]);
  C.applyOp(strokes, { op: 'add', sid: 'big', pts: pts });
  assert.equal(strokes[0].pts.length, C.MAX_POINTS_PER_MSG);
});

test('笔画数量上限 200', () => {
  const strokes = [];
  for (let i = 0; i < 205; i++) {
    C.applyOp(strokes, { op: 'add', sid: 's' + i, pts: [[i, i]] });
  }
  assert.equal(strokes.length, C.MAX_STROKES);
});

test('快照分片：每片不超过上限，拼回来顺序不变', () => {
  const strokes = [{ sid: 's1', fp: 'A', c: 1, w: 2, pts: [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5]] }];
  const parts = C.chunks(strokes, 2);
  assert.equal(parts.length, 3);
  assert.deepEqual(parts.map((p) => p.pts.length), [2, 2, 1]);
  const back = [];
  for (const p of parts) {
    C.applyOp(back, Object.assign({ op: 'add' }, p));
  }
  assert.deepEqual(back[0].pts, strokes[0].pts);
});

test('快照分片按 sid 拼回一条笔画', () => {
  let list = C.appendChunk([], { sid: 's1', fp: 'A', c: 1, w: 2, pts: [[10, 10], [20, 20]], idx: 0 });
  list = C.appendChunk(list, { sid: 's1', fp: 'A', c: 1, w: 2, pts: [[30, 30]], idx: 2 });
  assert.equal(list.length, 1);
  assert.deepEqual(list[0].pts, [[10, 10], [20, 20], [30, 30]]);
  const list2 = C.appendChunk(list, { sid: 's2', fp: 'A', c: 2, w: 3, pts: [[1, 2]], idx: 0 });
  assert.equal(list2.length, 2);
  assert.equal(list2[1].c, 2);
});
