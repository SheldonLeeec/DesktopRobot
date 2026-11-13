/* 亲密关系纯计算 · 边界与异常输入
   ------------------------------------------------------------
   字素截断、纪念日（含 2 月 29）、额度与冷却、同款比较、
   记录归一化、协议载荷清洗。
   跑法：node --test tests/bond-calc.edge.test.js
*/
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../bond-calc');

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-11-14T10:00:00Z');
const A = 'A'.repeat(22);
const Bf = 'B'.repeat(22);
const PAIR = B.pairKey(A, Bf);
const ID = 'a'.repeat(32);

/* ---------------- 称呼 ---------------- */

test('称呼按字素截断：emoji、组合字、ZWJ 都算一个', () => {
  assert.equal(B.graphemeCount('👨‍👩‍👧‍👦'), 1, '家庭 emoji 是一个字素');
  assert.equal(B.graphemeCount('é'), 1, '组合字符算一个');
  assert.equal(B.sliceGraphemes('👨‍👩‍👧‍👦小星星星星', 3), '👨‍👩‍👧‍👦小星');
  assert.equal(B.sanitizeNickname('  \u0001小\u0002星  '), '小星', '控制字符要去掉');
  assert.equal(B.graphemeCount(B.sanitizeNickname('一二三四五六七八')), B.MAX_NICK);
  assert.equal(B.sanitizeNickname(null), '');
});

test('纪念日只收合法月日，02-29 保留', () => {
  assert.equal(B.sanitizeMonthDay('02-29'), '02-29');
  assert.equal(B.sanitizeMonthDay('02-30'), '');
  assert.equal(B.sanitizeMonthDay('04-31'), '');
  assert.equal(B.sanitizeMonthDay('13-01'), '');
  assert.equal(B.sanitizeMonthDay('00-10'), '');
  assert.equal(B.sanitizeMonthDay('2-2'), '');
  assert.equal(B.sanitizeMonthDay('12-31'), '12-31');
  assert.equal(B.sanitizeMonthDay(''), '');
});

test('纪念日倒计时：今天、明天、跨年、闰年 02-29', () => {
  const today = B.nextAnniversary('11-14', NOW);
  assert.equal(today.isToday, true);
  assert.equal(today.daysLeft, 0);
  const tomorrow = B.nextAnniversary('11-15', NOW);
  assert.equal(tomorrow.daysLeft, 1);
  const nextYear = B.nextAnniversary('01-01', Date.parse('2026-12-31T10:00:00Z'));
  assert.equal(nextYear.daysLeft, 1, '跨年回到 2027-01-01');
  const leap = B.nextAnniversary('02-29', Date.parse('2026-02-27T10:00:00Z'));
  assert.equal(leap.daysLeft, 1, '平年按 02-28 提醒');
  assert.equal(B.nextAnniversary('坏', NOW), null);
});

test('在一起天数至少 1，未来时间也不出现 0 或负数', () => {
  assert.equal(B.daysSince(0, NOW), 1);
  assert.equal(B.daysSince(NOW, NOW), 1);
  assert.equal(B.daysSince(NOW - 2 * DAY, NOW), 3);
  assert.equal(B.daysSince(NOW + 5 * DAY, NOW), 1, '时钟回拨也显示 1 天');
});

/* ---------------- 等级 ---------------- */

test('等级与称号：阈值卡边、越界钳制，每种类型有自己的文案', () => {
  assert.equal(B.levelOf(0), 1);
  assert.equal(B.levelOf(199), 1);
  assert.equal(B.levelOf(200), 2);
  assert.equal(B.levelOf(800), 3);
  assert.equal(B.levelOf(5000), 5);
  assert.equal(B.levelOf(-100), 1);
  assert.equal(B.titleOf('cp', 5), '挚爱');
  assert.equal(B.titleOf('best', 3), '好朋友');
  assert.equal(B.titleOf('bro', 5), '过命');
  assert.equal(B.titleOf('family', 1), '初识');
  assert.equal(B.titleOf('cp', 99), '挚爱', '等级越界取最后一档');
  assert.equal(B.titleOf('cp', 0), '初识');
  assert.equal(B.levelFloor(5), 5000);
  assert.equal(B.levelNext(5), 0);
  assert.equal(B.levelNext(1), 200);
});

/* ---------------- 额度与冷却 ---------------- */

function bond(over) {
  return Object.assign({
    bondId: ID, peerFp: Bf, type: 'cp', state: 'active',
    since: NOW - 10 * DAY, generation: 1, endedAt: 0
  }, over || {});
}

test('额度：只算已生效和我主动发起的，收到的邀请不占名额', () => {
  const incoming = bond({ state: 'offered', incoming: true });
  assert.equal(B.countType([incoming], 'cp', true), 1);
  assert.equal(B.countType([incoming], 'cp', false), 0);
  const outgoing = bond({ state: 'offered', incoming: false });
  assert.equal(B.countType([outgoing], 'cp', false), 1);
  assert.equal(B.canOffer([incoming], Bf, 'cp', NOW).reason, 'pending', '同一人已有待回应邀请');
  assert.equal(B.canAccept([incoming], 'cp').ok, true, '收到的邀请不挡同意');
  assert.equal(B.canAccept([bond()], 'cp').reason, 'limit');
});

test('发起前置：同类型满额、同一个人只能有一段、冷却 7 天', () => {
  assert.equal(B.canOffer([], Bf, 'cp', NOW).ok, true);
  assert.equal(B.canOffer([], Bf, '不认识', NOW).reason, 'bad-type');
  assert.equal(B.canOffer([], '', 'cp', NOW).reason, 'bad-peer');
  assert.equal(B.canOffer([bond({ type: 'cp' })], 'C'.repeat(22), 'cp', NOW).reason, 'limit');
  assert.equal(B.canOffer([bond({ type: 'best' })], Bf, 'cp', NOW).reason, 'already-bound', '已经有关系就不能再加第二种');

  const pending = bond({ type: 'best', state: 'offered' });
  assert.equal(B.canOffer([pending], Bf, 'best', NOW).reason, 'pending', '还没满额时提示待回应');
  assert.equal(B.canOffer([bond({ state: 'offered' })], Bf, 'cp', NOW).reason, 'limit', 'cp 只有一位，主动邀请先占名额');

  const ended6 = bond({ state: 'ended', endedAt: NOW - 6 * DAY });
  assert.equal(B.canOffer([ended6], Bf, 'cp', NOW).reason, 'cooldown');
  const ended7 = bond({ state: 'ended', endedAt: NOW - 7 * DAY });
  assert.equal(B.canOffer([ended7], Bf, 'cp', NOW).ok, true, '满 7 天可以重绑');
  const otherType = bond({ type: 'best', state: 'ended', endedAt: NOW - DAY });
  assert.equal(B.canOffer([otherType], Bf, 'cp', NOW).ok, true, '冷却只挡同一类型');
});

/* ---------------- 同款 ---------------- */

test('同款：双方都开、至少一个槽位相同、不能都是空', () => {
  assert.equal(B.sameOutfit({ outfit: 'red' }, { outfit: 'red' }, true), true);
  assert.equal(B.sameOutfit({ outfit: 'red' }, { outfit: 'red' }, false), false, '没开就不比');
  assert.equal(B.sameOutfit({ outfit: 'red' }, { outfit: 'blue' }, true), false);
  assert.equal(B.sameOutfit({ outfit: 'none', hat: 'none' }, { outfit: 'none', hat: 'none' }, true), false, '都空不算同款');
  assert.equal(B.sameOutfit({ outfit: 'red', hat: 'cap' }, { outfit: 'red', hat: 'cap' }, true), true);
  assert.equal(B.sameOutfit({ outfit: 'red', hat: 'cap' }, { outfit: 'red' }, true), false, '一个槽位不同就不算');
  assert.equal(B.wearOf({ outfit: 'bad id!', hat: '<script>' }).outfit, 'none');
  assert.equal(B.wearOf(null).hat, 'none');
});

/* ---------------- 记录归一化 ---------------- */

test('关系记录：非法 id/类型直接丢弃，数值钳制', () => {
  assert.equal(B.normalizeBond({ bondId: '短', type: 'cp' }), null);
  assert.equal(B.normalizeBond({ bondId: ID, type: '不明' }), null);
  const b = B.normalizeBond({
    bondId: ID, peerFp: A, type: 'cp', state: '乱写', since: NOW - 5 * DAY,
    generation: 99999, intimacy: -100, daily: { '2026-11-14': 999, '坏': 5 }
  });
  assert.equal(b.state, 'offered', '未知状态退回 offered');
  assert.equal(b.generation, 9999);
  assert.equal(b.intimacy, 0);
  assert.equal(b.daily['2026-11-14'], B.DAILY_CAP);
  assert.equal(b.daily['坏'], undefined);
  assert.equal(b.anniversary, B.monthDayOf(NOW - 5 * DAY), '没给纪念日就从在一起那天取月日');
});

test('墓碑：只认 32 位 id，generation 至少 1', () => {
  assert.equal(B.normalizeTombstone({ bondId: 'bad' }), null);
  const t = B.normalizeTombstone({ bondId: ID, pairKey: PAIR, type: 'cp', generation: 0, endedAt: 5 });
  assert.equal(t.generation, 1);
  assert.equal(t.endedAt, 5);
});

test('摘要：双方算出来一样，换一代就不同', () => {
  const d1 = B.commitDigest(ID, 'cp', PAIR, 1);
  const d2 = B.commitDigest(ID, 'cp', B.pairKey(Bf, A), 1);
  assert.equal(d1, d2);
  assert.match(d1, /^[0-9a-f]{32}$/);
  assert.notEqual(d1, B.commitDigest(ID, 'cp', PAIR, 2));
  assert.notEqual(d1, B.commitDigest(ID, 'best', PAIR, 1));
});

/* ---------------- 协议载荷 ---------------- */

test('offer 载荷：缺摘要、时间越界、类型非法都拒绝', () => {
  const base = {
    k: 'offer', bondId: ID, type: 'cp', since: NOW - DAY,
    generation: 1, digest: 'b'.repeat(32), nickname: '小满', anniversary: '11-14'
  };
  assert.equal(B.sanitizeWire(base, NOW).k, 'offer');
  assert.equal(B.sanitizeWire(Object.assign({}, base, { digest: '' }), NOW), null);
  assert.equal(B.sanitizeWire(Object.assign({}, base, { type: 'x' }), NOW), null);
  assert.equal(B.sanitizeWire(Object.assign({}, base, { since: NOW - 500 * DAY }), NOW), null, '太久以前');
  assert.equal(B.sanitizeWire(Object.assign({}, base, { since: NOW + 2 * DAY }), NOW), null, '未来太远');
  assert.equal(B.sanitizeWire(Object.assign({}, base, { bondId: 'x' }), NOW), null);
  const clamped = B.sanitizeWire(Object.assign({}, base, { generation: 99999 }), NOW);
  assert.equal(clamped.generation, 9999);
  assert.equal(clamped.nickname, '小满');
});

test('accept/commit/decline/sync/wear 载荷清洗', () => {
  assert.deepEqual(
    B.sanitizeWire({ k: 'accept', bondId: ID, digest: 'c'.repeat(32) }, NOW),
    { k: 'accept', bondId: ID, digest: 'c'.repeat(32) }
  );
  assert.equal(B.sanitizeWire({ k: 'accept', bondId: ID, digest: 'bad' }, NOW).digest, '', '摘要非法留空，由上层比对拒绝');
  assert.equal(B.sanitizeWire({ k: 'sync', bondId: ID, type: 'cp', state: 'weird' }, NOW), null);
  assert.equal(B.sanitizeWire({ k: 'sync', bondId: ID, type: 'cp', state: 'active', generation: 3 }, NOW).generation, 3);
  assert.deepEqual(
    B.sanitizeWire({ k: 'wear', bondId: ID, off: true }, NOW),
    { k: 'wear', bondId: ID, off: true }
  );
  assert.equal(B.sanitizeWire({ k: 'wear', bondId: ID, outfit: 'bad char' }, NOW).outfit, 'none');
  assert.equal(B.sanitizeWire({ k: 'unknown', bondId: ID }, NOW), null);
  assert.equal(B.sanitizeWire(null, NOW), null);
});
