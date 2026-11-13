'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { SparkService } = require('../peer-spark');

const A = 'A'.repeat(22);
const B = 'B'.repeat(22);
const T0 = Date.parse('2026-11-13T10:00:00Z');
const SAFE = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from('enc:' + s, 'utf8'),
  decryptString: (b) => b.toString('utf8').slice(4)
};

function rig(opts) {
  const o = opts || {};
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-spark-'));
  const box = { now: o.now || T0, sent: [], notes: [], friends: o.friends || [
    { fp: B, nick: '阿满', display: '阿满', state: 'accepted', online: true }
  ] };
  const svc = new SparkService({
    file: path.join(dir, 'sparks.json'),
    ledgerFile: path.join(dir, 'ledger.json'),
    safe: SAFE,
    identity: { fp: A },
    getFriends: () => ({
      status: () => ({ friends: box.friends }),
      send: (fp, type, data) => { box.sent.push({ fp: fp, type: type, data: data }); return true; }
    }),
    getConfig: () => ({ peerSparkRemind: false }),
    clock: () => box.now,
    notify: (text) => box.notes.push(text),
    log: () => {}
  });
  svc.dispose();
  return { box, svc, dir };
}

test('记一条私聊：自己账本加一天，并给对方发 spark-day', () => {
  const { box, svc } = rig();
  const r = svc.record({ kind: 'msg', peerFp: B, sourceId: 'dm:m1', at: T0 });
  assert.equal(r.ok, true);
  assert.equal(r.added, true);
  assert.equal(box.sent.length, 1);
  assert.equal(box.sent[0].type, 'spark-day');
  assert.deepEqual(box.sent[0].data, { day: '2026-11-13' });

  const st = svc.status();
  assert.equal(st.pairs.length, 1);
  assert.equal(st.pairs[0].dayCount, 0, '对方还没确认，交集还是空的');
});

test('同一条消息重复投递不重复记', () => {
  const { box, svc } = rig();
  svc.record({ kind: 'msg', peerFp: B, sourceId: 'dm:m1', at: T0 });
  const r = svc.record({ kind: 'msg', peerFp: B, sourceId: 'dm:m1', at: T0 });
  assert.equal(r.duplicate, true);
  assert.equal(box.sent.length, 1);
});

test('收到对方的 spark-day 后才算一天；连续两天', () => {
  const { box, svc } = rig();
  svc.record({ kind: 'msg', peerFp: B, sourceId: 'dm:m1', at: T0 });
  svc.onMessage(B, { type: 'spark-day', data: { day: '2026-11-13' } });
  let st = svc.status().pairs[0];
  assert.equal(st.dayCount, 1);
  assert.equal(st.streak, 1);
  assert.equal(st.today, true);

  box.now = T0 + 86400000;
  svc.record({ kind: 'msg', peerFp: B, sourceId: 'dm:m2', at: box.now });
  svc.onMessage(B, { type: 'spark-day', data: { day: '2026-11-14' } });
  st = svc.status().pairs[0];
  assert.equal(st.dayCount, 2);
  assert.equal(st.streak, 2);
  assert.equal(st.value, 20);
});

test('单方多记一天不会涨：交集只认双方都有', () => {
  const { box, svc } = rig();
  svc.record({ kind: 'msg', peerFp: B, sourceId: 'dm:m1', at: T0 });
  svc.onMessage(B, { type: 'spark-day', data: { day: '2026-11-13' } });
  box.now = T0 + 86400000;
  svc.record({ kind: 'msg', peerFp: B, sourceId: 'dm:m2', at: box.now });
  const st = svc.status().pairs[0];
  assert.equal(st.dayCount, 1, '14 号只有自己记了，不算');
  assert.equal(st.streak, 1);
  assert.equal(st.pending, true, '今天没续，显示待续');
});

test('同步：收到对方 400 天内的日期后取交集', () => {
  const { svc } = rig();
  svc.onMessage(B, { type: 'spark-sync', data: {
    days: ['2026-11-11', '2026-11-12', '2026-11-13'], best: 3, last: '2026-11-13', value: 30
  } });
  const st = svc.status().pairs[0];
  assert.equal(st.dayCount, 0, '本地还没记，交集为空');
});

test('冻结：期间不涨天数，解冻后恢复', () => {
  const { box, svc } = rig();
  const f = svc.freeze(B, 7);
  assert.equal(f.ok, true);
  assert.equal(box.sent[0].type, 'spark-freeze');
  assert.equal(svc.status().pairs[0].frozen, true);
  const r = svc.record({ kind: 'msg', peerFp: B, sourceId: 'dm:m1', at: T0 });
  assert.equal(r.added, false);
  assert.equal(svc.unfreeze(B).ok, true);
  assert.equal(svc.status().pairs[0].frozen, false);
  assert.equal(svc.record({ kind: 'msg', peerFp: B, sourceId: 'dm:m2', at: T0 }).added, true);
});

test('非好友不记账；没有好友时状态为空', () => {
  const { svc } = rig({ friends: [] });
  assert.equal(svc.record({ kind: 'msg', peerFp: B, sourceId: 'dm:x' }).reason, 'not-friend');
  assert.deepEqual(svc.status().pairs, []);
});

test('重启后从加密文件和账本恢复日期', () => {
  const { box, svc, dir } = rig();
  svc.record({ kind: 'msg', peerFp: B, sourceId: 'dm:m1', at: T0 });
  svc.onMessage(B, { type: 'spark-day', data: { day: '2026-11-13' } });
  const again = new SparkService({
    file: path.join(dir, 'sparks.json'),
    ledgerFile: path.join(dir, 'ledger.json'),
    safe: SAFE, identity: { fp: A },
    getFriends: () => ({ status: () => ({ friends: box.friends }), send: () => true }),
    getConfig: () => ({}), clock: () => box.now, notify: () => {}, log: () => {}
  });
  again.dispose();
  assert.equal(again.status().pairs[0].dayCount, 1);
});

test('详情：30 天日历与今日计数', () => {
  const { svc } = rig();
  svc.record({ kind: 'msg', peerFp: B, sourceId: 'dm:m1', at: T0 });
  svc.record({ kind: 'msg', peerFp: B, sourceId: 'dm:m2', at: T0 });
  const d = svc.detail(B);
  assert.equal(d.ok, true);
  assert.equal(d.calendar.length, 30);
  assert.equal(d.countsToday.msg, 2);
  assert.equal(d.summary.dayCount, 0);
});
