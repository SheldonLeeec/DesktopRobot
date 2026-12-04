/* 聊天时间戳的纯逻辑验收：今天只写时分，昨天写「昨天」，更早写日期，跨年补年份。
   直接 require 渲染层那份脚本（它同时挂了 window.QCChatTime 和 module.exports）。
   运行：node --test tests/chat-time.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../renderer/peer-chat-time.js');

const at = (y, m, d, h, mi) => new Date(y, m - 1, d, h, mi, 0, 0).getTime();
/* 固定「现在」：2026-11-14 18:30 本地时间 */
const NOW = at(2026, 11, 14, 18, 30);

test('今天：只写几点几分', () => {
  assert.equal(T.whenText(at(2026, 11, 14, 0, 0), NOW), '00:00');
  assert.equal(T.whenText(at(2026, 11, 14, 9, 5), NOW), '09:05');
  assert.equal(T.whenText(at(2026, 11, 14, 18, 30), NOW), '18:30');
  assert.equal(T.whenText(at(2026, 11, 14, 23, 59), NOW), '23:59');
});

test('昨天：写「昨天」，一秒之差跨天也要变', () => {
  assert.equal(T.whenText(at(2026, 11, 13, 21, 8), NOW), '昨天 21:08');
  assert.equal(T.whenText(at(2026, 11, 13, 0, 0), NOW), '昨天 00:00');
  /* 昨天 23:59 和今天 00:00 只差一分钟，但日期不同 */
  const late = at(2026, 11, 13, 23, 59);
  assert.equal(T.whenText(late, NOW), '昨天 23:59');
  assert.equal(T.whenText(late + 60000, NOW), '00:00');
  /* 整整 24 小时前也是昨天（按日历日，不是按 86400 秒） */
  assert.equal(T.whenText(NOW - 24 * 3600 * 1000, NOW), '昨天 18:30');
});

test('今年更早：写月日', () => {
  assert.equal(T.whenText(at(2026, 11, 10, 9, 30), NOW), '11月10日 09:30');
  assert.equal(T.whenText(at(2026, 1, 1, 0, 0), NOW), '1月1日 00:00');
  assert.equal(T.whenText(at(2026, 11, 12, 20, 15), NOW), '11月12日 20:15');
});

test('跨年：补年份', () => {
  assert.equal(T.whenText(at(2025, 12, 24, 20, 15), NOW), '2025年12月24日 20:15');
  assert.equal(T.whenText(at(2024, 2, 29, 8, 0), NOW), '2024年2月29日 08:00');
});

test('跨年那两天：昨天优先于年份', () => {
  /* 1 月 1 日回头看 12 月 31 日：是「昨天」，不是「2025年12月31日」 */
  const newYear = at(2026, 1, 1, 9, 0);
  assert.equal(T.whenText(at(2025, 12, 31, 23, 0), newYear), '昨天 23:00');
  assert.equal(T.whenText(at(2025, 12, 30, 8, 0), newYear), '2025年12月30日 08:00');
});

test('分隔条标签：今天 / 昨天 / 月日 / 年月日', () => {
  assert.equal(T.dayLabel(at(2026, 11, 14, 0, 1), NOW), '今天');
  assert.equal(T.dayLabel(at(2026, 11, 13, 23, 59), NOW), '昨天');
  assert.equal(T.dayLabel(at(2026, 11, 10, 9, 30), NOW), '11月10日');
  assert.equal(T.dayLabel(at(2025, 11, 10, 9, 30), NOW), '2025年11月10日');
});

test('没有时间戳：什么都不写，也不许变成今天', () => {
  for (const bad of [0, null, undefined, '', NaN, -1, 'abc', {}]) {
    assert.equal(T.whenText(bad, NOW), '', '坏值 ' + String(bad) + ' 不该编出时间');
    assert.equal(T.atMs(bad), 0);
  }
  /* 字符串形式的毫秒数要能用（IPC 过后偶尔会是字符串） */
  const s = String(at(2026, 11, 10, 9, 30));
  assert.equal(T.whenText(s, NOW), '11月10日 09:30');
});

test('未来时间：不写「昨天」，跨天就照实写日期', () => {
  /* 时钟轻微不同步时可能出现「几分钟后」的消息 */
  assert.equal(T.whenText(at(2026, 11, 14, 19, 0), NOW), '19:00');
  /* 对面时钟快了一天：照实写 11月15日，不能谎称今天 */
  assert.equal(T.dayLabel(at(2026, 11, 15, 9, 0), NOW), '11月15日');
  assert.equal(T.whenText(at(2026, 11, 15, 9, 0), NOW), '11月15日 09:00');
});

test('dayNo 单调：同一天同一个数，跨天正好差 1', () => {
  const a = T.dayNo(at(2026, 11, 14, 0, 0));
  const b = T.dayNo(at(2026, 11, 14, 23, 59));
  const c = T.dayNo(at(2026, 11, 15, 0, 0));
  assert.equal(a, b);
  assert.equal(c - a, 1);
  assert.equal(T.dayDiff(at(2026, 11, 14, 23, 59), at(2026, 11, 15, 0, 1)), 1);
});

test('hhmm 补零', () => {
  assert.equal(T.hhmm(at(2026, 11, 14, 6, 7)), '06:07');
  assert.equal(T.hhmm(at(2026, 11, 14, 23, 0)), '23:00');
});
