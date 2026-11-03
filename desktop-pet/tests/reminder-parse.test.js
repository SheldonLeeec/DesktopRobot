const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseReminder } = require('../reminder-parse');

// 2026-11-03 是周二，上午 10:00
const NOW = new Date(2026, 10, 3, 10, 0, 0).getTime();
const at = (y, m, d, h, min) => new Date(y, m - 1, d, h, min, 0, 0).getTime();

function ok(text, due, title) {
  const r = parseReminder(text, NOW);
  assert.equal(r.ok, true, text + ' 应该解析成功，实际 ' + JSON.stringify(r));
  assert.equal(r.dueAt, due, text + ' 时间不对：' + r.whenText);
  if (title !== undefined) assert.equal(r.title, title, text + ' 标题不对');
  return r;
}

test('明天九点提醒我交报告', () => {
  const r = ok('明天九点提醒我交报告', at(2026, 11, 4, 9, 0), '交报告');
  assert.equal(r.whenText, '明天 09:00');
  assert.equal(r.rolled, false);
});

test('周三下午三点半开会（本周三还没过）', () => {
  const r = ok('周三下午三点半开会', at(2026, 11, 4, 15, 30), '开会');
  assert.equal(r.whenText, '明天 15:30');
});

test('周五9点提醒我（没写标题也给时间）', () => {
  const r = ok('周五9点提醒我', at(2026, 11, 6, 9, 0), '（未命名）');
  assert.equal(r.whenText, '大后天 09:00');
});

test('20分钟后喝水', () => {
  const r = ok('20分钟后喝水', at(2026, 11, 3, 10, 20), '喝水');
  assert.equal(r.whenText, '20 分钟后');
});

test('两个小时后取快递', () => {
  const r = ok('两个小时后取快递', at(2026, 11, 3, 12, 0), '取快递');
  assert.equal(r.whenText, '2 小时后');
});

test('半小时后提醒我关火', () => {
  const r = ok('半小时后提醒我关火', at(2026, 11, 3, 10, 30), '关火');
  assert.equal(r.whenText, '30 分钟后');
});

test('今晚八点提醒我遛狗', () => {
  const r = ok('今晚八点提醒我遛狗', at(2026, 11, 3, 20, 0), '遛狗');
  assert.equal(r.whenText, '今天 20:00');
});

test('晚上八点半提醒我', () => {
  ok('晚上八点半提醒我', at(2026, 11, 3, 20, 30), '（未命名）');
});

test('后天3:30 交作业', () => {
  ok('后天3:30 交作业', at(2026, 11, 5, 3, 30), '交作业');
});

test('下周三上午10点开会', () => {
  const r = ok('下周三上午10点开会', at(2026, 11, 11, 10, 0), '开会');
  assert.equal(r.whenText, '下周三 10:00');
});

test('11月20日 14:00 交材料', () => {
  const r = ok('11月20日 14:00 交材料', at(2026, 11, 20, 14, 0), '交材料');
  assert.equal(r.whenText, '11月20日 14:00');
});

test('中午12点吃饭', () => {
  ok('中午12点吃饭', at(2026, 11, 3, 12, 0), '吃饭');
});

test('下午三点一刻提醒我（今天还没到，就是今天）', () => {
  ok('下午三点一刻提醒我', at(2026, 11, 3, 15, 15), '（未命名）');
});

test('凌晨一点提醒我（今天已过，顺延明天）', () => {
  const r = ok('凌晨一点提醒我', at(2026, 11, 4, 1, 0), '（未命名）');
  assert.equal(r.rolled, true);
});

test('没时间不建', () => {
  const r = parseReminder('提醒我交报告', NOW);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no-time');
});

test('说了「今天」但已经过了 → past，不顺延', () => {
  const r = parseReminder('今天九点提醒我', NOW);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'past');
  assert.equal(r.whenText, '今天 09:00');
});

test('只写时刻且已过 → 明天，并标记 rolled', () => {
  const r = ok('九点提醒我', at(2026, 11, 4, 9, 0), '（未命名）');
  assert.equal(r.rolled, true);
  assert.equal(r.whenText, '明天 09:00');
});

test('九点半提醒我', () => {
  ok('九点半提醒我', at(2026, 11, 4, 9, 30), '（未命名）');
});

test('所有结果都对齐到整分钟', () => {
  const messy = new Date(2026, 10, 3, 10, 0, 37).getTime();
  const r = parseReminder('20分钟后喝水', messy);
  assert.equal(r.ok, true);
  assert.equal(r.dueAt % 60000, 0);
});

test('空串与无意义输入', () => {
  assert.equal(parseReminder('', NOW).reason, 'empty');
  assert.equal(parseReminder('   ', NOW).reason, 'empty');
  assert.equal(parseReminder('哈哈', NOW).reason, 'no-time');
});

test('同一输入两次解析结果一致', () => {
  const a = parseReminder('明天九点提醒我交报告', NOW);
  const b = parseReminder('明天九点提醒我交报告', NOW);
  assert.deepEqual(a, b);
});
