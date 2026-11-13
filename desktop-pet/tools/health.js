/* ============================================================
 * 代码体检（tools/health.js）
 * ------------------------------------------------------------
 * 只做静态统计，不跑 Electron、不改文件。用来回答三个问题：
 *   1. 哪些文件已经大到不该再往里加东西
 *   2. 哪些模块没有任何入口引用（死代码候选）
 *   3. 哪些代码块在两个文件里重复出现
 *
 * 用法：
 *   node tools/health.js           报告，永远退出 0
 *   node tools/health.js --strict  有 ERROR 时退出 1（给 CI / 发版前用）
 *   node tools/health.js --json    机器可读
 *
 * 阈值是「提醒线」，不是「立刻重构线」。超线只说明下次改动
 * 应该往外抽，而不是必须马上拆。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', '.git', '_scratch']);

/* 单文件行数：超过 WARN 提醒，超过 ERROR 视为结构问题 */
const LINE_WARN = 1200;
const LINE_ERROR = 3000;

/* 已知的动态加载：theme.js 用 script 标签注入，静态扫描看不到 */
const DYNAMIC_RENDERER = new Set(['cloud-theme.js']);

function walk(dir, out) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.isDirectory()) {
      if (SKIP_DIRS.has(ent.name)) continue;
      walk(path.join(dir, ent.name), out);
    } else if (ent.isFile() && ent.name.endsWith('.js')) {
      out.push(path.join(dir, ent.name));
    }
  }
}

function rel(p) {
  return path.relative(ROOT, p).split(path.sep).join('/');
}

function read(p) {
  return fs.readFileSync(p, 'utf8');
}

function collectFiles() {
  const all = [];
  for (const name of fs.readdirSync(ROOT, { withFileTypes: true })) {
    if (name.isFile() && name.name.endsWith('.js') && !name.name.endsWith('.local.js')) {
      all.push(path.join(ROOT, name.name));
    }
  }
  for (const sub of ['renderer', 'tests', 'tools']) {
    const dir = path.join(ROOT, sub);
    if (fs.existsSync(dir)) walk(dir, all);
  }
  return all;
}

/* 只统计「产品代码」：测试和工具不计入行数告警 */
function isProductFile(p) {
  const r = rel(p);
  return !r.startsWith('tests/') && !r.startsWith('tools/');
}

function countLines(files) {
  return files.map((p) => {
    const text = read(p);
    return { file: rel(p), lines: text.split(/\r?\n/).length, bytes: Buffer.byteLength(text) };
  }).sort((a, b) => b.lines - a.lines);
}

function ipcStats() {
  const main = path.join(ROOT, 'main.js');
  if (!fs.existsSync(main)) return { total: 0, byDomain: [] };
  const text = read(main);
  const channels = [...text.matchAll(/ipcMain\.(?:handle|on)\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
  const byDomain = {};
  for (const c of channels) {
    const domain = c.split(/[:-]/)[0];
    byDomain[domain] = (byDomain[domain] || 0) + 1;
  }
  return {
    total: channels.length,
    byDomain: Object.entries(byDomain).sort((a, b) => b[1] - a[1])
  };
}

function htmlRefs() {
  const used = new Set();
  const dir = path.join(ROOT, 'renderer');
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.html')) continue;
    const text = read(path.join(dir, name));
    for (const m of text.matchAll(/<script[^>]+src=["']([^"']+)["']/g)) {
      let p = m[1].replace(/^\.\//, '');
      if (p.startsWith('renderer/')) p = p.slice('renderer/'.length);
      used.add(p);
    }
  }
  return used;
}

function orphans(files) {
  const refs = new Map();
  for (const f of files) {
    const text = read(f);
    for (const m of text.matchAll(/require\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
      let p = path.normalize(path.join(path.dirname(f), m[1]));
      if (!p.endsWith('.js')) p += '.js';
      if (!fs.existsSync(p)) continue;
      if (!refs.has(p)) refs.set(p, []);
      refs.get(p).push(rel(f));
    }
  }
  const html = htmlRefs();
  const entry = new Set(['main.js', 'preload.js']);
  const out = [];
  for (const f of files) {
    const r = rel(f);
    if (r.startsWith('tests/') || r.startsWith('tools/')) continue;
    if (entry.has(r)) continue;
    if (r.startsWith('renderer/')) {
      const base = r.slice('renderer/'.length);
      if (html.has(base) || DYNAMIC_RENDERER.has(base)) continue;
      out.push({ file: r, kind: 'renderer', refs: [] });
      continue;
    }
    const list = refs.get(f);
    if (!list) out.push({ file: r, kind: 'main', refs: [] });
  }
  return out;
}

/* 6 行滑窗找跨文件重复。短行、注释行不参与，避免误报。 */
function duplicates(files, win) {
  const W = win || 6;
  const seen = new Map();
  const hits = [];
  for (const f of files) {
    const r = rel(f);
    if (r.startsWith('tests/') || r.startsWith('tools/')) continue;
    const lines = read(f)
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 12 && !l.startsWith('//') && !l.startsWith('*') && !l.startsWith('/*'));
    for (let i = 0; i + W <= lines.length; i++) {
      const key = lines.slice(i, i + W).join('\n');
      if (key.length < 120) continue;
      const prev = seen.get(key);
      if (prev) {
        if (prev.file !== r) hits.push({ a: prev.file + ':' + prev.line, b: r + ':' + (i + 1) });
      } else {
        seen.set(key, { file: r, line: i + 1 });
      }
    }
  }
  const pairs = {};
  for (const h of hits) {
    const k = h.a.split(':')[0] + ' <-> ' + h.b.split(':')[0];
    pairs[k] = (pairs[k] || 0) + 1;
  }
  return {
    total: hits.length,
    pairs: Object.entries(pairs).sort((a, b) => b[1] - a[1]),
    samples: hits.slice(0, 5)
  };
}

function main() {
  const args = process.argv.slice(2);
  const strict = args.includes('--strict');
  const json = args.includes('--json');

  const files = collectFiles();
  const sizes = countLines(files);
  const product = sizes.filter((x) => isProductFile(path.join(ROOT, x.file)));
  const totalLines = sizes.reduce((n, x) => n + x.lines, 0);

  const errors = [];
  const warnings = [];
  for (const x of product) {
    if (x.lines >= LINE_ERROR) errors.push(`${x.file} ${x.lines} 行（阈值 ${LINE_ERROR}）`);
    else if (x.lines >= LINE_WARN) warnings.push(`${x.file} ${x.lines} 行（阈值 ${LINE_WARN}）`);
  }

  const ipc = ipcStats();
  const dead = orphans(files);
  const dups = duplicates(files);

  const report = {
    generatedAt: new Date().toISOString(),
    files: files.length,
    totalLines,
    productFiles: product.length,
    topFiles: product.slice(0, 12),
    ipc,
    orphans: dead,
    duplicates: dups,
    errors,
    warnings
  };

  if (json) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    if (strict && errors.length) process.exitCode = 1;
    return;
  }

  console.log('');
  console.log('桌宠代码体检 · ' + new Date().toLocaleString('zh-CN'));
  console.log('');
  console.log('文件 ' + files.length + ' 个，共 ' + totalLines + ' 行；产品代码 ' + product.length + ' 个文件');
  console.log('IPC 通道 ' + ipc.total + ' 个：' + ipc.byDomain.slice(0, 8).map(([k, v]) => k + ' ' + v).join(' · '));
  console.log('');

  console.log('最大的 10 个产品文件');
  for (const x of product.slice(0, 10)) {
    console.log('  ' + String(x.lines).padStart(6) + ' 行  ' + x.file);
  }
  console.log('');

  if (errors.length) {
    console.log('ERROR（结构问题，建议尽快往外抽）');
    for (const e of errors) console.log('  - ' + e);
    console.log('');
  }
  if (warnings.length) {
    console.log('WARN（下次改动优先往外抽）');
    for (const w of warnings) console.log('  - ' + w);
    console.log('');
  }
  if (!errors.length && !warnings.length) {
    console.log('行数：没有超标文件');
    console.log('');
  }

  console.log('没有任何入口引用的模块（死代码候选）');
  if (!dead.length) console.log('  无');
  for (const d of dead) console.log('  - ' + d.file + '（' + d.kind + '）');
  console.log('');

  console.log('跨文件重复：' + dups.total + ' 处（6 行窗口）');
  for (const [pair, n] of dups.pairs.slice(0, 6)) console.log('  ' + String(n).padStart(4) + '  ' + pair);
  console.log('');

  if (errors.length) {
    console.log('结论：有 ' + errors.length + ' 个文件超过 ' + LINE_ERROR + ' 行。');
    console.log('      先别急着拆，优先把新功能放进独立模块，等这一轮功能冻结再动。');
  } else {
    console.log('结论：没有超过 ' + LINE_ERROR + ' 行的文件。');
  }
  console.log('');

  if (strict && errors.length) process.exitCode = 1;
}

main();
