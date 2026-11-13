'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { AvatarStore, MAX_BYTES } = require('../peer-avatar');

const FP = 'A'.repeat(22);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 2)]);

function store() {
  return new AvatarStore({ dir: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'qc-ava-')), 'peer-avatar') });
}

test('写入并读回 JPEG', () => {
  const s = store();
  const r = s.put(FP, JPEG);
  assert.equal(r.ok, true);
  assert.deepEqual(s.get(FP), JPEG);
  assert.match(s.dataUrl(FP), /^data:image\/jpeg;base64,/);
  assert.equal(s.has(FP), true);
});

test('PNG 也能存，dataUrl 的 mime 正确', () => {
  const s = store();
  s.put(FP, PNG);
  assert.match(s.dataUrl(FP), /^data:image\/png;base64,/);
});

test('拒非法指纹、空数据、非图片、超限', () => {
  const s = store();
  assert.equal(s.put('../evil', JPEG).reason, 'bad-fp');
  assert.equal(s.put(FP, Buffer.alloc(0)).reason, 'empty');
  assert.equal(s.put(FP, Buffer.from('not an image')).reason, 'bad-image');
  assert.equal(s.put(FP, Buffer.alloc(MAX_BYTES + 1, 0xff)).reason, 'too-big');
});

test('版本由内容决定，换图就变', () => {
  const s = store();
  const v1 = s.put(FP, JPEG).v;
  const v2 = s.put(FP, JPEG).v;
  assert.equal(v1, v2);
  const v3 = s.put(FP, Buffer.concat([JPEG, Buffer.from([1])])).v;
  assert.notEqual(v1, v3);
  assert.equal(s.version(FP), v3);
});

test('list / prune / remove', () => {
  const s = store();
  const other = 'B'.repeat(22);
  s.put(FP, JPEG);
  s.put(other, PNG);
  assert.equal(s.list().length, 2);
  s.prune([FP]);
  assert.equal(s.list().length, 1);
  assert.equal(s.has(other), false);
  assert.equal(s.remove(FP), true);
  assert.equal(s.has(FP), false);
});

test('读不存在或损坏的文件返回空', () => {
  const s = store();
  assert.equal(s.get(FP), null);
  assert.equal(s.dataUrl(FP), '');
  s.put(FP, JPEG);
  fs.writeFileSync(path.join(s.dir, FP + '.jpg'), 'broken');
  assert.equal(s.get(FP), null);
});
