/* 聊天时间戳：把「几点几分」补成「昨天 / 11月12日」。
 *
 * 单独成文件，是为了不在 peer-panel.js 里继续堆行数（AGENTS.md：那两个文件「只减不增」）。
 * 纯函数，不碰 DOM / Electron / 系统时间（now 可传），可以被单独测。
 *
 *   today(ts)      -> '14:32'
 *   yesterday(ts)  -> '昨天 14:32'
 *   今年更早        -> '11月12日 14:32'
 *   跨年            -> '2025年11月12日 14:32'
 *   没有 at         -> ''（宁可不写，也不能把「不知道」显示成现在）
 *
 * 按本机日历日算，和火花的 UTC 日界（北京 08:00）无关：聊天是给人看的，昨天就是昨天。
 */
(function () {
  'use strict';

  function atMs(ts) {
    const n = Number(ts);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function hhmm(ts) {
    const d = new Date(atMs(ts) || Date.now());
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  /* 取本地年月日，再用 UTC 拼成天数：做差不受夏令时（23/25 小时的一天）影响 */
  function dayNo(ts) {
    const d = new Date(atMs(ts));
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
  }

  function dayDiff(ts, now) {
    if (!atMs(ts)) return 0;
    return Math.round(dayNo(now == null ? Date.now() : now) - dayNo(ts));
  }

  function dayLabel(ts, now) {
    const diff = dayDiff(ts, now);
    if (diff === 0) return '今天';
    if (diff === 1) return '昨天';
    const d = new Date(atMs(ts));
    const sameYear = d.getFullYear() === new Date(now == null ? Date.now() : now).getFullYear();
    return (sameYear ? '' : d.getFullYear() + '年') +
      (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }

  function whenText(ts, now) {
    if (!atMs(ts)) return '';
    const diff = dayDiff(ts, now);
    if (diff === 0) return hhmm(ts);
    if (diff === 1) return '昨天 ' + hhmm(ts);
    /* 更早写日期；对面时钟快了一天（diff < 0）也照实写日期，
       不能只写时分——那看起来就像今天说的。 */
    return dayLabel(ts, now) + ' ' + hhmm(ts);
  }

  const api = { atMs: atMs, hhmm: hhmm, dayNo: dayNo, dayDiff: dayDiff, dayLabel: dayLabel, whenText: whenText };
  if (typeof window !== 'undefined') window.QCChatTime = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
