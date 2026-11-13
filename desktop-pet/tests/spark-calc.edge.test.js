/* 火花纯计算 · 边界与异常输入
   ------------------------------------------------------------
   UTC 日界、日期合法性、连续段、保护卡、冻结、任务奖励、
   同步载荷与最坏字节数。
   跑法：node --test tests/spark-calc.edge.test.js
*/
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../spark-calc');

const TODAY = '2026-11-14';

function rec(days, peerDays, extra) {
  return Object.assign(S.emptyRecord(), {
    own: days || [],
    peer: peerDays || days || []
  }, extra || {});
}

/* ---------------- 日期 ---------------- */

test('日期合法性：不存在的日子必须拒绝', () => {
  assert.equal(S.validDay('2026-02-30'), false, '2 月没有 30 号');
  assert.equal(S.validDay('2026-04-31'), false);
  assert.equal(S.validDay('2026-13-01'), false);
  assert.equal(S.validDay('2026-00-10'), false);
  assert.equal(S.validDay('2026-1-1'), false, '必须补零');
  assert.equal(S.validDay('2024-02-29'), true, '闰年有 29 号');
  assert.equal(S.validDay('2026-02-29'), false);
  assert.equal(S.validDay(null), false);
});

test('日期加减跨月、跨年、跨闰日都正确', () => {
  assert.equal(S.addDays('2026-01-31', 1), '2026-02-01');
  assert.equal(S.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(S.addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(S.addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(S.addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(S.addDays('不是日期', 1), '');
  assert.equal(S.diffDays('2026-11-14', '2026-11-13'), 1);
  assert.equal(S.diffDays('2026-11-13', '2026-11-14'), -1);
  assert.equal(S.diffDays('坏', '2026-11-14'), 0);
});

test('活跃日过滤：未来只容忍一天，超过 400 天丢弃，去重排序', () => {
  const list = S.uniqSorted([
    '2026-11-14', '2026-11-14', '2026-11-15', '2026-11-16',
    '2024-01-01', '乱写'
  ], TODAY);
  assert.deepEqual(list, ['2026-11-14', '2026-11-15'], '未来 +1 天容忍，+2 天丢弃，超 400 天丢弃');
});

test('连续段：断签、待续、闰日连续', () => {
  const streak = (days, today) => S.streakInfo(days, today).n;
  assert.equal(streak(['2026-11-14'], TODAY), 1);
  assert.equal(streak(['2026-11-13'], TODAY), 1, '昨天还在连续段里');
  assert.equal(streak(['2026-11-12'], TODAY), 0, '前天不算');
  assert.equal(streak(['2024-02-28', '2024-02-29', '2024-03-01'], '2024-03-01'), 3);
  assert.equal(streak(['2026-11-10', '2026-11-11', '2026-11-12'], TODAY), 0);
  assert.equal(S.streakInfo(['2026-11-13'], TODAY).pending, true);
  assert.equal(S.streakInfo(['2026-11-14'], TODAY).pending, false);
  assert.equal(S.bestStreak(['2026-11-01', '2026-11-02', '2026-11-05', '2026-11-06', '2026-11-07']), 3);
});

/* ---------------- 等级与奖励 ---------------- */

test('等级阈值：卡在边界上一档', () => {
  const at = (v) => S.levelOf(v).level;
  assert.equal(at(0), 1);
  assert.equal(at(99), 1);
  assert.equal(at(100), 2);
  assert.equal(at(299), 2);
  assert.equal(at(300), 3);
  assert.equal(at(2000), 5);
  assert.equal(at(999999), 6);
  assert.equal(S.levelOf(NaN).level, 1);
  assert.equal(S.badgeOf(2), '');
  assert.equal(S.badgeOf(3), '小火苗');
  assert.equal(S.badgeOf(365), '长明');
});

test('任务奖励只加值，不加天数，封顶且忽略负数', () => {
  const r = rec(['2026-11-14'], ['2026-11-14']);
  assert.equal(S.valueOf(['2026-11-14']), 10);
  assert.deepEqual(S.addBonus(r, -50), { ok: true, bonus: 0, added: 0 });
  assert.equal(S.addBonus(r, 100).bonus, 100);
  assert.equal(S.summary(r, TODAY).value, 110, '10 天价值 + 100 任务奖励');
  assert.equal(S.summary(r, TODAY).dayCount, 1, '奖励不影响天数');
  for (let i = 0; i < 20; i++) S.addBonus(r, 10000);
  assert.equal(r.bonus, 100000);
});

test('周区间：周日归上一个周一，周一归自己', () => {
  assert.equal(S.weekStartDay('2026-11-15'), '2026-11-09', '周日属于上一周');
  assert.equal(S.weekStartDay('2026-11-16'), '2026-11-16');
  assert.equal(S.weekDays('2026-11-15').length, 7);
  assert.equal(S.weekDays('2026-11-15')[6], '2026-11-15');
  assert.deepEqual(S.weekDays('坏'), []);
});

/* ---------------- 记账 ---------------- */

test('记自己：未来两天拒绝，冻结期拒绝，重复不重复记', () => {
  const r = S.emptyRecord();
  assert.equal(S.addOwn(r, '2026-11-16', TODAY).reason, 'future');
  assert.equal(S.addOwn(r, '2026-11-15', TODAY).ok, true, '时区容差 +1 天');
  assert.equal(S.addOwn(r, '2026-11-15', TODAY).added, false);
  assert.equal(S.addOwn(r, '乱写', TODAY).reason, 'bad-day');
  const f = rec([], [], { frozenUntil: '2026-11-20' });
  assert.equal(S.addOwn(f, TODAY, TODAY).reason, 'frozen');
  assert.equal(S.addPeer(f, TODAY, TODAY).reason, 'frozen');
});

test('每日次数上限：消息 1、专注 3、游戏 5、串门 1', () => {
  const r = S.emptyRecord();
  for (let i = 0; i < 5; i++) S.applyEvent(r, { kind: 'study', day: TODAY }, TODAY);
  assert.equal(S.countOf(r, TODAY, 'study'), 5);
  assert.equal(S.applyEvent(r, { kind: 'game', day: TODAY }, TODAY).count, 1);
  assert.equal(S.applyEvent(r, { kind: '不存在的类型', day: TODAY }, TODAY).reason, 'bad-kind');
  const frozen = rec([], [], { frozenUntil: '2026-11-30' });
  assert.equal(S.applyEvent(frozen, { kind: 'msg', day: TODAY }, TODAY).reason, 'frozen');
});

test('counts 只保留最近 60 天，旧日期被裁掉', () => {
  const r = S.emptyRecord();
  S.applyEvent(r, { kind: 'msg', day: '2026-01-01' }, '2026-01-02');
  assert.ok(r.counts['2026-01-01']);
  S.applyEvent(r, { kind: 'msg', day: TODAY }, TODAY);
  assert.equal(r.counts['2026-01-01'], undefined);
  assert.ok(r.counts[TODAY]);
});

test('同步载荷只带交集日期，不带任务奖励', () => {
  const r = rec(['2026-11-13', '2026-11-14'], ['2026-11-14'], { bonus: 999 });
  const p = S.syncPayload(r, TODAY);
  assert.deepEqual(p.days, ['2026-11-14']);
  assert.equal(p.value, 10, '对方看到的分数只由日期推导');
  p.days = new Array(500).fill('2026-01-01');
  assert.ok(S.syncPayload(rec([], []), TODAY).days.length <= S.WIRE_DAYS);
});

test('合并同步：去重、过滤未来、不覆盖本地', () => {
  const r = rec([], []);
  const a = S.mergeSync(r, { days: ['2026-11-14', '2026-11-14', '2026-11-20', '坏'] }, TODAY);
  assert.equal(a.added, 1);
  assert.deepEqual(r.peer, ['2026-11-14']);
  assert.equal(S.mergeSync(r, { days: ['2026-11-14'] }, TODAY).added, 0);
  const frozen = rec([], [], { frozenUntil: '2026-11-20' });
  assert.equal(S.mergeSync(frozen, { days: ['2026-11-14'] }, TODAY).frozen, true);
});

/* ---------------- 保护卡与冻结 ---------------- */

test('保护卡：没有卡、今天已续、没断签、连续太短都不消耗', () => {
  assert.equal(S.autoProtect(rec([], []), TODAY).reason, 'no-card');
  assert.equal(S.autoProtect(rec([TODAY], [TODAY], { cards: 1 }), TODAY).reason, 'today-ok');
  const days = ['2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13'];
  assert.equal(S.autoProtect(rec(days, days, { cards: 1 }), TODAY).reason, 'not-broken');
  const short = ['2026-11-10', '2026-11-11', '2026-11-12'];
  assert.equal(S.autoProtect(rec(short, short, { cards: 1 }), TODAY).reason, 'too-short');
});

test('保护卡：连续 7 天断昨天时补一天并扣卡', () => {
  /* 11-05 ~ 11-12 连续 8 天，昨天 11-13 断签，今天 11-14 还没续 */
  const days = ['2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08', '2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12'];
  const r = rec(days, days, { cards: 2 });
  const out = S.autoProtect(r, TODAY);
  assert.equal(out.used, true);
  assert.equal(out.day, '2026-11-13');
  assert.equal(r.cards, 1);
  assert.equal(S.summary(r, TODAY).streak, 9, '补上昨天后接到 11-12');
  assert.equal(S.autoProtect(r, TODAY).used, false, '同一天不会再补第二次');
});

test('冻结：1–7 天，期间不涨也不断签，解冻后恢复', () => {
  const r = S.emptyRecord();
  assert.equal(S.freeze(r, 1, TODAY).until, TODAY, '一天就只冻今天');
  assert.equal(S.freeze(r, 99, TODAY).until, '2026-11-20', '最多 7 天');
  assert.equal(S.frozen(r, '2026-11-20'), true);
  assert.equal(S.frozen(r, '2026-11-21'), false);
  /* 冻结前连续 1 天；冻结 7 天后，冻结日要接上连续段，但不增加价值 */
  const f = rec(['2026-11-13'], ['2026-11-13'], {});
  S.freeze(f, 7, TODAY);
  assert.equal(S.summary(f, TODAY).streak, 1);
  S.settleFreeze(f, '2026-11-17');
  const during = S.summary(f, '2026-11-17');
  assert.equal(during.streak, 4, '11-14 ~ 11-16 冻结日接上 11-13');
  assert.equal(during.value, 10, '冻结日不计价值');
  assert.equal(during.dayCount, 1);
  S.unfreeze(f);
  assert.equal(f.frozenUntil, '');
  assert.equal(S.summary(f, '2026-11-17').streak, 4, '解冻后已保住的连续段不消失');
});

test('发卡：每 30 天一张，最多两张', () => {
  const r = S.emptyRecord();
  assert.equal(S.grantCards(r, '2026-01-01').granted, 0, '第一次只记起点');
  assert.equal(S.grantCards(r, '2026-01-30').granted, 0, '不满 30 天');
  assert.equal(S.grantCards(r, '2026-01-31').granted, 1);
  assert.equal(S.grantCards(r, '2026-03-02').granted, 1);
  assert.equal(S.grantCards(r, '2026-05-01').granted, 0, '库存已满不再发');
  assert.equal(r.cards, 2);
});

/* ---------------- 日历与载荷 ---------------- */

test('30 天日历：今天在最后，冻结只标今天及以后', () => {
  const r = rec(['2026-11-14'], ['2026-11-14'], {
    frozenUntil: '2026-11-20',
    protectedDays: ['2026-11-13']
  });
  const cal = S.calendar(r, TODAY, 30);
  assert.equal(cal.length, 30);
  assert.equal(cal[29].day, TODAY);
  assert.equal(cal[29].state, 'active');
  assert.ok(cal.slice(0, 29).every((x) => x.state !== 'frozen'), '历史日期不能被这次冻结染色');
  assert.equal(S.calendar(rec([], [], { frozenUntil: '2026-11-20' }), TODAY, 3)[2].state, 'frozen');
  assert.equal(S.calendar(r, TODAY, 999).length, 60, '上限 60 天');
});

test('同步与冻结载荷：非法值拒绝，合法值钳制', () => {
  assert.equal(S.sanitizeWire(null), null);
  assert.equal(S.sanitizeWire({ k: 'day', day: '2026-02-30' }), null);
  assert.deepEqual(S.sanitizeWire({ k: 'day', day: TODAY }), { k: 'day', day: TODAY });
  assert.equal(S.sanitizeWire({ k: 'freeze', until: '坏' }), null);
  assert.deepEqual(S.sanitizeWire({ k: 'unfreeze' }), { k: 'unfreeze' });
  const sync = S.sanitizeWire({ k: 'sync', days: ['2026-11-14', '坏'], best: 999, value: -5 });
  assert.deepEqual(sync.days, ['2026-11-14']);
  assert.equal(sync.best, 400);
  assert.equal(sync.value, 0);
  assert.equal(S.sanitizeWire({ k: 'unknown' }), null);
});
