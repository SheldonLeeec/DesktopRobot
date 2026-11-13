'use strict';
/* 从 pet-peer.log 里量「开机进房 → 看见第一个人」花了多久。
   用法：node tools/measure-join.cjs [日志路径]
   默认读系统临时目录下的 pet-peer.log（主进程和 hub 都写这里）。 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const file = process.argv[2] || path.join(os.tmpdir(), 'pet-peer.log');

function ts(line) {
  const t = Date.parse(line.slice(0, 24));
  return Number.isFinite(t) ? t : null;
}

function pct(sorted, p) {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i];
}

let text = '';
try {
  text = fs.readFileSync(file, 'utf8');
} catch (e) {
  console.error('读不到日志：' + file);
  process.exit(1);
}

const rows = [];
let begin = null;
for (const line of text.split(/\r?\n/)) {
  const t = ts(line);
  if (t == null) continue;
  if (line.includes('[peer] join-begin')) {
    begin = t;
    continue;
  }
  if (line.includes('[peer] discovery-ok') && begin != null) {
    rows.push({ ms: t - begin, at: new Date(begin).toISOString() });
    begin = null;
  }
}

if (!rows.length) {
  console.log('没有找到成对的 [peer] join-begin / [peer] discovery-ok。');
  console.log('先运行一次桌宠，并确认日志里出现 [peer] 开头的行：' + file);
  process.exit(0);
}

const all = rows.map((r) => r.ms).sort((a, b) => a - b);
for (const r of rows) {
  console.log(new Date(r.at).toLocaleString() + '  ' + (r.ms / 1000).toFixed(1) + 's');
}
console.log('---');
console.log('样本 ' + rows.length + ' 次');
console.log('p50 ' + (pct(all, 50) / 1000).toFixed(1) + 's' +
  '   p95 ' + (pct(all, 95) / 1000).toFixed(1) + 's' +
  '   最快 ' + (all[0] / 1000).toFixed(1) + 's' +
  '   最慢 ' + (all[all.length - 1] / 1000).toFixed(1) + 's');
