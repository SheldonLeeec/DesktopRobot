'use strict';

const test = require('node:test');
const assert = require('node:assert');
const B = require('../bond-calc');

const A = 'A'.repeat(22);
const Bp = 'B'.repeat(22);
const T0 = Date.parse('2026-11-14T04:00:00Z');

function rec(over) {
  return B.normalizeBond(Object.assign({
    bondId: 'a'.repeat(32),
    peerFp: Bp,
    type: 'cp',
    state: 'active',
    since: T0,
    generation: 1,
    anniversary: '11-14'
  }, over));
}

test('bondId 是 128 位随机，不是两个人算出来的', () => {
  const a = B.newBondId();
  const b = B.newBondId();
  assert.match(a, /^[a-f0-9]{32}$/);
  assert.notEqual(a, b);
});

test('pairKey 与顺序无关，commitDigest 与输入绑定', () => {
  assert.equal(B.pairKey(A, Bp), B.pairKey(Bp, A));
  const d1 = B.commitDigest('a'.repeat(32), 'cp', B.pairKey(A, Bp), 1);
  const d2 = B.commitDigest('a'.repeat(32), 'cp', B.pairKey(A, Bp), 2);
  assert.notEqual(d1, d2, '换 generation 必须是另一场事务');
});

test('类型额度：cp 1、best 2、bro 2、family 4', () => {
  assert.equal(B.limitOf('cp'), 1);
  assert.equal(B.limitOf('best'), 2);
  assert.equal(B.limitOf('bro'), 2);
  assert.equal(B.limitOf('family'), 4);
  assert.equal(B.typeLabel('cp'), '情侣');
});

test('等级阈值 0 / 200 / 800 / 2000 / 5000，称号按类型换', () => {
  assert.equal(B.levelOf(0), 1);
  assert.equal(B.levelOf(199), 1);
  assert.equal(B.levelOf(200), 2);
  assert.equal(B.levelOf(799), 2);
  assert.equal(B.levelOf(800), 3);
  assert.equal(B.levelOf(2000), 4);
  assert.equal(B.levelOf(5000), 5);
  assert.equal(B.titleOf('cp', 3), '恋爱中');
  assert.equal(B.titleOf('bro', 3), '老铁');
  assert.equal(B.titleOf('family', 5), '血脉');
  assert.equal(B.titleOf('best', 4), '无话不谈');
});

test('称呼按字素截断，最多 6 个，组合 emoji 不拆开', () => {
  assert.equal(B.sanitizeNickname('一二三四五六七'), '一二三四五六');
  assert.equal(B.sanitizeNickname('👨‍👩‍👧‍👦宝宝'), '👨‍👩‍👧‍👦宝宝');
  assert.equal(B.graphemeCount('👨‍👩‍👧‍👦'), 1);
  assert.equal(B.sanitizeNickname('  小 满  '), '小 满');
  assert.equal(B.sanitizeNickname('a\u0000b'), 'ab');
});

test('纪念日 02-29 在平年按 02-28 提醒', () => {
  const leap = B.nextAnniversary('02-29', Date.parse('2028-02-01T00:00:00Z'));
  assert.equal(leap.daysLeft, 28);
  const plain = B.nextAnniversary('02-29', Date.parse('2026-02-01T00:00:00Z'));
  assert.equal(plain.md, '02-29');
  assert.equal(plain.daysLeft, 27, '2026-02-28 减 02-01 = 27 天');
  assert.equal(B.nextAnniversary('11-14', T0).daysLeft, 0);
  assert.equal(B.nextAnniversary('11-15', T0).daysLeft, 1);
  assert.equal(B.nextAnniversary('13-01', T0), null);
  assert.equal(B.sanitizeMonthDay('02-30'), '');
  assert.equal(B.sanitizeMonthDay('2-3'), '');
});

test('在一起的天数：绑定当天算第 1 天', () => {
  assert.equal(B.daysSince(T0, T0), 1);
  assert.equal(B.daysSince(T0, T0 + 24 * 3600 * 1000), 2);
});

test('canOffer 挡住超额、已有关系、重复邀请和 7 天冷却', () => {
  const active = rec({ state: 'active' });
  assert.equal(B.canOffer([active], 'C'.repeat(22), 'cp', T0).reason, 'limit');
  assert.equal(B.canOffer([active], Bp, 'best', T0).reason, 'already-bound');

  const pending = rec({ state: 'offered', peerFp: 'C'.repeat(22), incoming: false });
  assert.equal(B.canOffer([pending], 'C'.repeat(22), 'best', T0).reason, 'pending');

  const ended = rec({ state: 'ended', endedAt: T0 - 3 * B.DAY_MS });
  assert.equal(B.canOffer([ended], Bp, 'cp', T0).reason, 'cooldown');
  assert.equal(B.canOffer([ended], Bp, 'cp', T0 + 7 * B.DAY_MS).ok, true);
  assert.equal(B.canOffer([ended], Bp, 'best', T0).ok, true, '换类型不受旧类型冷却影响');
});

test('收到的邀请不占「我主动发起」的名额，但同意前要算', () => {
  const incoming = rec({ state: 'offered', incoming: true, peerFp: 'C'.repeat(22) });
  assert.equal(B.countType([incoming], 'cp', false), 0);
  assert.equal(B.countType([incoming], 'cp', true), 1);
  assert.equal(B.canAccept([incoming], 'cp').ok, true, '收到的邀请还没生效，不占名额');
  assert.equal(B.canAccept([rec({ state: 'active' })], 'cp').ok, false, '已有生效关系才挡');
});

test('同款只在双方允许、且 assetId 完全一致时成立', () => {
  const mine = { outfit: 'sailor', hat: 'none' };
  assert.equal(B.sameOutfit(mine, { outfit: 'sailor', hat: 'none' }, true), true);
  assert.equal(B.sameOutfit(mine, { outfit: 'sailor', hat: 'none' }, false), false, '没允许就不比');
  assert.equal(B.sameOutfit(mine, { outfit: 'sailor', hat: 'crown' }, true), false);
  assert.equal(B.sameOutfit({ outfit: 'none', hat: 'none' }, { outfit: 'none', hat: 'none' }, true), false);
  assert.equal(B.sameOutfit({ outfit: 'Sailor', hat: 'none' }, { outfit: 'sailor', hat: 'none' }, true), false, '大小写不同不是同一件');
});

test('载荷清洗：坏 bondId / 类型 / 时间都拒，称呼被截断', () => {
  const pk = B.pairKey(A, Bp);
  const bondId = 'b'.repeat(32);
  const digest = B.commitDigest(bondId, 'cp', pk, 1);
  assert.equal(B.sanitizeWire({ k: 'offer', bondId: 'short', type: 'cp' }, T0), null);
  assert.equal(B.sanitizeWire({ k: 'offer', bondId, type: 'xx', digest }, T0), null);
  assert.equal(B.sanitizeWire({ k: 'offer', bondId, type: 'cp', since: T0 + 9 * B.DAY_MS, generation: 1, digest }, T0), null);
  const ok = B.sanitizeWire({
    k: 'offer', bondId, type: 'cp', since: T0, generation: 1, digest,
    nickname: '一二三四五六七八', anniversary: '11-14'
  }, T0);
  assert.equal(ok.nickname, '一二三四五六');
  assert.equal(ok.anniversary, '11-14');
  assert.equal(B.sanitizeWire({ k: 'sync', bondId, state: 'active', type: 'cp' }, T0).state, 'active');
  assert.equal(B.sanitizeWire({ k: 'wear', bondId, off: true }, T0).off, true);
});

test('summary 同时给出等级、称号、天数和纪念日', () => {
  const b = rec({ intimacy: 820 });
  const s = B.summary(b, T0 + 9 * B.DAY_MS);
  assert.equal(s.level, 3);
  assert.equal(s.title, '恋爱中');
  assert.equal(s.days, 10);
  assert.equal(s.anniversary.daysLeft, 356, '11-14 的纪念日已经过了，下一次是明年');
  assert.equal(s.levelNext, 2000);
});
