'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { InteractionLedger, pairKey, eventId } = require('../interaction-ledger');

const A = 'A'.repeat(22);
const B = 'B'.repeat(22);
const SAFE = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from('enc:' + s, 'utf8'),
  decryptString: (b) => b.toString('utf8').slice(4)
};

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'qc-ledger-'));
}

test('pairKey 与顺序无关，eventId 稳定', () => {
  assert.equal(pairKey(A, B), pairKey(B, A));
  assert.equal(pairKey(A, B).length, 32);
  const id1 = eventId('dm:m1', 'msg', pairKey(A, B));
  const id2 = eventId('dm:m1', 'msg', pairKey(B, A));
  assert.equal(id1, id2);
  assert.notEqual(id1, eventId('dm:m2', 'msg', pairKey(A, B)));
});

test('同一业务 ID 重复投递只记一次', () => {
  const dir = tmp();
  const l = new InteractionLedger({ file: path.join(dir, 'l.json'), safe: SAFE, owner: A });
  const pk = pairKey(A, B);
  const r1 = l.append({ kind: 'msg', pairKey: pk, sourceId: 'dm:m1', at: Date.parse('2026-11-13T10:00:00Z') });
  assert.equal(r1.ok, true);
  assert.equal(r1.duplicate, undefined);
  const r2 = l.append({ kind: 'msg', pairKey: pk, sourceId: 'dm:m1', at: Date.parse('2026-11-13T11:00:00Z') });
  assert.equal(r2.duplicate, true);
  assert.equal(l.list(pk).length, 1);
  assert.deepEqual(l.days(pk), ['2026-11-13']);
});

test('UTC 日期与证据摘要写进事件，确认状态默认 pending', () => {
  const dir = tmp();
  const l = new InteractionLedger({ file: path.join(dir, 'l.json'), safe: SAFE, owner: A });
  const e = l.append({
    kind: 'study', pairKey: pairKey(A, B), sourceId: 'study:s1:2',
    at: Date.parse('2026-11-13T23:30:00Z')
  }).event;
  assert.equal(e.calendarDay, '2026-11-13');
  assert.equal(e.calendarZone, 'UTC');
  assert.equal(e.confirmation, 'pending');
  assert.equal(e.evidenceDigest.length, 32);
});

test('加密落盘后可重新读回；owner 不匹配则忽略', () => {
  const dir = tmp();
  const file = path.join(dir, 'l.json');
  const l = new InteractionLedger({ file: file, safe: SAFE, owner: A });
  l.append({ kind: 'game', pairKey: pairKey(A, B), sourceId: 'game:g1:end', at: Date.parse('2026-11-13T10:00:00Z') });
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(raw.owner, A);
  assert.ok(raw.data && Buffer.from(raw.data, 'base64').toString('utf8').startsWith('enc:'));

  const back = new InteractionLedger({ file: file, safe: SAFE, owner: A });
  assert.equal(back.list().length, 1);
  const other = new InteractionLedger({ file: file, safe: SAFE, owner: B });
  assert.equal(other.list().length, 0);
});

test('坏事件被拒；clear 只清指定 pair', () => {
  const dir = tmp();
  const l = new InteractionLedger({ file: path.join(dir, 'l.json'), safe: SAFE, owner: A });
  assert.equal(l.append({ kind: 'msg', pairKey: 'bad', sourceId: 'x' }).ok, false);
  assert.equal(l.append({ kind: 'nope', pairKey: pairKey(A, B), sourceId: 'x' }).ok, false);
  const C = 'C'.repeat(22);
  l.append({ kind: 'msg', pairKey: pairKey(A, B), sourceId: 'dm:1', at: Date.parse('2026-11-13T10:00:00Z') });
  l.append({ kind: 'msg', pairKey: pairKey(A, C), sourceId: 'dm:2', at: Date.parse('2026-11-13T10:00:00Z') });
  assert.equal(l.list(pairKey(A, B)).length, 1);
  l.clear(pairKey(A, B));
  assert.equal(l.list(pairKey(A, B)).length, 0);
  assert.equal(l.list(pairKey(A, C)).length, 1);
});
