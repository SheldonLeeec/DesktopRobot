'use strict';
const test = require('node:test');
const assert = require('node:assert');
const S = require('../spark-calc');

const A = 'A'.repeat(22);
const B = 'B'.repeat(22);

function rec(own, peer, extra) {
  const r = S.emptyRecord();
  r.own = own || [];
  r.peer = peer || [];
  return Object.assign(r, extra || {});
}

test('UTC 日界：北京时间 08:00 换日', () => {
  assert.equal(S.todayUTC(Date.parse('2026-11-13T15:59:00Z')), '2026-11-13');
  assert.equal(S.todayUTC(Date.parse('2026-11-14T00:00:00Z')), '2026-11-14');
});

test('连续段：今天在算今天；今天不在、昨天在算「待续」', () => {
  const days = ['2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13'];
  assert.deepEqual(S.streakInfo(days, '2026-11-13'), { n: 4, pending: false, today: true });
  assert.deepEqual(S.streakInfo(days, '2026-11-14'), { n: 4, pending: true, today: false });
  assert.equal(S.streakInfo(days, '2026-11-15').n, 0);
});

test('连续段遇缺口重新算，最长段单独统计', () => {
  const days = ['2026-10-01', '2026-10-02', '2026-10-03', '2026-11-10', '2026-11-11'];
  assert.equal(S.bestStreak(days), 3);
  assert.equal(S.streakInfo(days, '2026-11-11').n, 2);
});

test('只有双方都记过的日子才算活跃：单方改时间不涨', () => {
  const today = '2026-11-13';
  const r = rec([today, '2026-11-12'], ['2026-11-12']);
  assert.deepEqual(S.confirmedDays(r, today), ['2026-11-12']);
  assert.equal(S.summary(r, today).streak, 1, '今天没有交集，只剩昨天那一段');
  assert.equal(S.summary(r, today).pending, true);
});

test('未来日期只容忍一天，再往后丢弃', () => {
  const r = rec();
  assert.equal(S.addOwn(r, '2026-11-15', '2026-11-13').reason, 'future');
  assert.equal(S.addOwn(r, '2026-11-14', '2026-11-13').ok, true);
});

test('每日每类有次数上限：第二条消息只计数不加天', () => {
  const today = '2026-11-13';
  const r = rec();
  const a = S.applyEvent(r, { kind: 'msg', day: today }, today);
  assert.equal(a.added, true);
  const b = S.applyEvent(r, { kind: 'msg', day: today }, today);
  assert.equal(b.added, false);
  assert.equal(b.count, 2);
  assert.equal(S.countOf(r, today, 'msg'), 2);
});

test('火花值由已确认天数推导，等级阈值稳定', () => {
  const days = [];
  for (let i = 0; i < 30; i++) days.push(S.addDays('2026-11-13', -i));
  const r = rec(days, days);
  const s = S.summary(r, '2026-11-13');
  assert.equal(s.dayCount, 30);
  assert.equal(s.value, 300);
  assert.equal(s.level, 3);
  assert.equal(s.levelName, '火花');
  assert.equal(S.levelOf(5000).level, 6);
  assert.equal(S.levelOf(4999).name, '熔岩');
});

test('徽章按连续天数取最高档', () => {
  assert.equal(S.badgeOf(2), '');
  assert.equal(S.badgeOf(3), '小火苗');
  assert.equal(S.badgeOf(7), '火花');
  assert.equal(S.badgeOf(30), '烈火');
  assert.equal(S.badgeOf(365), '长明');
});

test('保护卡：连续 7 天断了昨天，自动补一天并扣卡', () => {
  const today = '2026-11-14';
  const days = [];
  for (let i = 6; i <= 12; i++) days.push('2026-11-' + String(i).padStart(2, '0'));
  // 11-06 ~ 11-12 连续 7 天，11-13（昨天）断签，11-14 今天还没续
  const r = rec(days, days, { cards: 1 });
  const out = S.autoProtect(r, today);
  assert.equal(out.used, true);
  assert.equal(out.day, '2026-11-13');
  assert.equal(r.cards, 0);
  assert.ok(r.protectedDays.indexOf('2026-11-13') >= 0);
  assert.equal(S.summary(r, today).streak, 8, '补上昨天后接到 11-13');
});

test('保护卡不够、连续太短、已冻结都不补', () => {
  const today = '2026-11-14';
  const days = ['2026-11-11', '2026-11-12', '2026-11-13'];
  assert.equal(S.autoProtect(rec(days, days, { cards: 0 }), today).reason, 'no-card');
  assert.equal(S.autoProtect(rec(['2026-11-10', '2026-11-11', '2026-11-12'], ['2026-11-10', '2026-11-11', '2026-11-12'], { cards: 1 }), today).reason, 'too-short');
  const f = rec(days, days, { cards: 1, frozenUntil: '2026-11-20' });
  assert.equal(S.autoProtect(f, today).reason, 'frozen');
});

test('冻结期内不涨天数，解冻后恢复', () => {
  const today = '2026-11-14';
  const r = rec([], [], { frozenUntil: '2026-11-20' });
  assert.equal(S.frozen(r, today), true);
  assert.equal(S.applyEvent(r, { kind: 'msg', day: today }, today).reason, 'frozen');
  assert.equal(S.addOwn(r, today, today).reason, 'frozen');
  S.unfreeze(r);
  assert.equal(S.addOwn(r, today, today).ok, true);
});

test('每 30 账本日发一张保护卡，最多两张', () => {
  const r = rec([], [], { grantedAt: '2026-01-01', cards: 0 });
  assert.deepEqual(S.grantCards(r, '2026-01-31'), { granted: 1 });
  assert.equal(r.cards, 1);
  assert.deepEqual(S.grantCards(r, '2026-03-02'), { granted: 1 });
  assert.equal(r.cards, 2);
  assert.deepEqual(S.grantCards(r, '2026-04-01'), { granted: 0 }, '库存满就不再发');
});

test('同步载荷与合并：只扩 peer 集合，不覆盖本地', () => {
  const today = '2026-11-13';
  const a = rec(['2026-11-01', '2026-11-02'], ['2026-11-01']);
  const payload = S.syncPayload(a, today);
  assert.deepEqual(payload.days, ['2026-11-01']);
  const b = rec(['2026-11-02'], []);
  S.mergeSync(b, payload, today);
  assert.deepEqual(b.peer, ['2026-11-01']);
  assert.deepEqual(S.confirmedDays(b, today), []);
});

test('30 天日历区分 active / protected / frozen / empty', () => {
  const today = '2026-11-13';
  const r = rec(['2026-11-13', '2026-11-12'], ['2026-11-13', '2026-11-12'],
    { protectedDays: ['2026-11-12'], frozenUntil: '2026-11-20' });
  const cal = S.calendar(r, today, 4);
  assert.equal(cal.length, 4);
  assert.equal(cal[3].state, 'active');
  assert.equal(cal[2].state, 'protected');
  assert.equal(cal[1].state, 'empty');
  assert.equal(cal[0].state, 'empty');
  const f = rec([], [], { frozenUntil: '2026-11-20' });
  assert.equal(S.calendar(f, today, 1)[0].state, 'frozen');
});

test('网络载荷清洗：坏日期、超长列表都被挡/截断', () => {
  assert.equal(S.sanitizeWire({ k: 'day', day: '2026-13-01' }), null);
  const s = S.sanitizeWire({ k: 'sync', days: ['2026-11-13', 'bad'], best: 9999 });
  assert.deepEqual(s.days, ['2026-11-13']);
  assert.equal(s.best, 400);
  assert.deepEqual(S.sanitizeWire({ k: 'unfreeze' }), { k: 'unfreeze' });
});
