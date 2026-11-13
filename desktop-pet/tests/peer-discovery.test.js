'use strict';
/* 发现策略是纯逻辑：中继列表、重连排期、hello 重试时刻。
   这些常量一旦被改错，表现是“重启后等一分钟”，很难在 UI 测试里发现。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const D = require('../peer-discovery');

test('留空中继时用 6 个内置中继，全部是 wss 且不重复', () => {
  const r = D.resolveRelayUrls('');
  assert.equal(r.source, 'default');
  assert.equal(r.urls.length, 6);
  assert.equal(new Set(r.urls).size, 6);
  for (const u of r.urls) assert.match(u, /^wss:\/\/[^\s]+$/);
});

test('内置中继必须是 Trystero 默认列表的子集，老客户端才能碰面', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '../node_modules/@trystero-p2p/nostr/dist/index.mjs'), 'utf8');
  for (const u of D.DEFAULT_RELAY_URLS) {
    const host = u.replace(/^wss:\/\//, '');
    assert.ok(src.includes('"' + host + '"'), '默认列表里没有 ' + host);
  }
});

test('用户填了中继就只用用户的，不与内置混用', () => {
  const r = D.resolveRelayUrls('wss://relay.example.com');
  assert.equal(r.source, 'user');
  assert.deepEqual(r.urls, ['wss://relay.example.com']);
});

test('非法、重复、超量的中继被过滤，最多 6 条', () => {
  const r = D.resolveRelayUrls(
    'https://x wss://b.example wss://b.example wss://c.example wss://d.example ' +
    'wss://e.example wss://f.example wss://g.example wss://h.example');
  assert.equal(r.source, 'user');
  assert.deepEqual(r.urls, [
    'wss://b.example', 'wss://c.example', 'wss://d.example',
    'wss://e.example', 'wss://f.example', 'wss://g.example'
  ]);
});

test('重连排期：6/12/24 秒，第 4 次不再排', () => {
  const p = D.createRejoinPlan({ random: () => 0 });
  assert.deepEqual(p.next(0), { attempt: 1, baseMs: 6000, jitterMs: 0, delayMs: 6000 });
  assert.deepEqual(p.next(0), { attempt: 2, baseMs: 12000, jitterMs: 0, delayMs: 12000 });
  assert.deepEqual(p.next(0), { attempt: 3, baseMs: 24000, jitterMs: 0, delayMs: 24000 });
  assert.equal(p.next(0), null);
  assert.equal(p.reason(), 'exhausted');
  assert.equal(p.isStopped(), true);
});

test('抖动有上限，且不会超过 600ms', () => {
  const p = D.createRejoinPlan({ random: () => 0.5 });
  const step = p.next(0);
  assert.equal(step.jitterMs, 300);
  assert.equal(step.delayMs, 6300);
  assert.ok(step.jitterMs <= D.REJOIN_JITTER_MS);
});

test('已经有人（哪怕还没验签）就绝不重连', () => {
  const p = D.createRejoinPlan({ random: () => 0 });
  assert.equal(p.next(1), null);
  assert.equal(p.isStopped(), true);
  assert.equal(p.reason(), 'peer');
});

test('reset 后可以重新排；stop 后不再排', () => {
  const p = D.createRejoinPlan({ random: () => 0 });
  assert.ok(p.next(0));
  p.notePeer();
  assert.equal(p.next(0), null);
  p.reset();
  assert.deepEqual(p.next(0), { attempt: 1, baseMs: 6000, jitterMs: 0, delayMs: 6000 });

  const q = D.createRejoinPlan({ random: () => 0 });
  q.stop('leave');
  assert.equal(q.next(0), null);
  assert.equal(q.reason(), 'leave');
});

test('hello 重试时刻严格递增，且落在 10 秒内', () => {
  assert.deepEqual(Array.from(D.HELLO_RETRY_AT), [2000, 5500, 10000]);
  for (let i = 1; i < D.HELLO_RETRY_AT.length; i++) {
    assert.ok(D.HELLO_RETRY_AT[i] > D.HELLO_RETRY_AT[i - 1]);
  }
});
