'use strict';
/* ============================================================
 * 版本号：比较 + 右键菜单标题排版
 * ------------------------------------------------------------
 * 纯逻辑，不碰 Electron。菜单是原生 Windows 菜单，
 * 不能像 HTML 那样用一个 flex 把版本推到右边，
 * 所以用「全角空格补足显示列宽」的方式排成两栏。
 * ============================================================ */
const { compareVersion } = require('./peer-proto');

/* 这个人的版本相对我是什么状态 */
function state(peerVer, myVer) {
  const p = String(peerVer || '').trim();
  if (!/^\d+\.\d+\.\d+$/.test(p)) return 'unknown';
  const c = compareVersion(p, String(myVer || ''));
  if (c < 0) return 'older';
  if (c > 0) return 'newer';
  return 'same';
}

/* 显示列宽：中文/全角算 2，英文数字算 1 */
function width(s) {
  let w = 0;
  for (const ch of String(s || '')) w += ch.charCodeAt(0) > 0xff ? 2 : 1;
  return w;
}

/* 菜单第一行：昵称在左，版本在右。
   columns 是整行的目标显示列宽，用全角空格（2 列）补齐；
   昵称太长时不硬补，至少留两个空格，别把菜单撑到屏幕外。 */
function menuTitle(nick, ver, columns) {
  const name = String(nick || '这位朋友').slice(0, 24);
  const right = ver ? 'v' + String(ver).slice(0, 16) : '版本未知';
  const target = Math.max(18, Math.min(40, Number(columns) || 30));
  const gap = target - width(name) - width(right);
  if (gap < 2) return name + '　' + right;
  const full = Math.floor(gap / 2);
  const rest = gap - full * 2;
  return name + '　'.repeat(full) + (rest ? ' ' : '') + right;
}

module.exports = { state, menuTitle, width };
