/* ============================================================
 * DEVLOG.md 登记簿工具
 * ------------------------------------------------------------
 *   node tools/devlog.js pending            看「待发布」区有哪些改动
 *   node tools/devlog.js release [版本号]   把「待发布」落成一版（自动加分割线）
 *   node tools/devlog.js digest [版本号]    生成 release-pet.js 要的一句话说明
 *   node tools/devlog.js check              对比 git 提交，找改了但没登记的
 *
 * 只动 DEVLOG.md 里 <!-- RECORDS-BEGIN --> 以下的记录区，上面的说明不碰。
 * release 的版本号默认取 desktop-pet/package.json，和它不一致会拒绝执行。
 * ============================================================ */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../..');
const PET = path.join(ROOT, 'desktop-pet');
const FILE = path.join(ROOT, 'DEVLOG.md');
const BEGIN_RE = /^<!--\s*RECORDS-BEGIN.*$/m;

function die(msg) {
  console.error('\n✗ ' + msg + '\n');
  process.exit(1);
}

function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

function load() {
  if (!fs.existsSync(FILE)) die('找不到 DEVLOG.md');
  const md = fs.readFileSync(FILE, 'utf8').replace(/\r\n/g, '\n');
  const m = md.match(BEGIN_RE);
  if (!m) die('DEVLOG.md 里找不到 <!-- RECORDS-BEGIN ... --> 标记行');
  const cut = m.index + m[0].length;
  return { head: md.slice(0, cut), body: md.slice(cut) };
}

function splitSections(body) {
  const parts = body.split(/^## /m);
  const pre = parts.shift() || '';
  const sections = parts.map((p) => {
    const nl = p.indexOf('\n');
    return {
      title: (nl < 0 ? p : p.slice(0, nl)).trim(),
      content: nl < 0 ? '' : p.slice(nl + 1)
    };
  });
  return { pre, sections };
}

/* 去掉内容尾部空白和多余的分隔线，重建时统一加 */
function trimTail(c) {
  let lines = c.replace(/[ \t]+$/gm, '').replace(/\s+$/, '').split('\n');
  while (lines.length && /^-{3,}$/.test((lines[lines.length - 1] || '').trim())) lines.pop();
  while (lines.length && !(lines[lines.length - 1] || '').trim()) lines.pop();
  return lines.join('\n');
}

/* 标题形如「22:40 · Claude · 一句话」；只有两段时当成「时间 · 一句话」 */
function entriesOf(content) {
  return content
    .split(/^### /m)
    .slice(1)
    .map((p) => {
      const nl = p.indexOf('\n');
      const title = (nl < 0 ? p : p.slice(0, nl)).trim();
      const seg = title.split('·').map((s) => s.trim()).filter(Boolean);
      let time = '';
      let who = '';
      let subject = title;
      if (seg.length >= 3) {
        time = seg[0];
        who = seg[1];
        subject = seg.slice(2).join(' · ');
      } else if (seg.length === 2) {
        time = seg[0];
        subject = seg[1];
      }
      return { title, time, who, subject, body: nl < 0 ? '' : p.slice(nl + 1) };
    });
}

function save(head, sections) {
  const chunks = sections.map((s) => '## ' + s.title + '\n' + trimTail(s.content) + '\n');
  fs.writeFileSync(FILE, head + '\n\n' + chunks.join('\n---\n\n') + '\n');
}

function pendingSection(sections) {
  const s = sections.find((x) => /^待发布/.test(x.title));
  if (!s) die('DEVLOG.md 里没有「## 待发布」这一节');
  return s;
}

function showDigest(sections, ver) {
  const sec = ver ? sections.find((s) => s.title.includes(ver)) : pendingSection(sections);
  if (!sec) die('DEVLOG 里找不到版本 ' + ver);
  const ent = entriesOf(sec.content);
  if (!ent.length) {
    console.log('（没有条目）');
    return [];
  }
  console.log('一句话（传给 release-pet.js，会按 ；拆成网页条目）：\n');
  console.log('  ' + ent.map((e) => e.subject).join('；'));
  console.log('\n明细（改写 CHANGELOG 那一节的素材）：\n');
  for (const e of ent) {
    const who = e.who ? '〔' + e.who + '〕' : '';
    console.log('  - ' + e.subject + ' ' + who);
    for (const line of e.body.split('\n')) {
      const t = line.trim();
      if (!t) continue;
      console.log('      ' + t.replace(/^-\s*/, ''));
    }
  }
  console.log('\n共 ' + ent.length + ' 条' + (ver ? '（' + ver + '）' : '（待发布）'));
  return ent;
}

function cmdPending() {
  const { body } = load();
  const { sections } = splitSections(body);
  const ent = showDigest(sections, null);
  if (!ent.length) console.log('提示：改了东西就往上加一条，别等发版。');
}

function cmdDigest(args) {
  const { body } = load();
  const { sections } = splitSections(body);
  const ver = args.find((a) => !/^--/.test(a)) || null;
  showDigest(sections, ver);
}

function cmdRelease(args) {
  const pkgVer = require(path.join(PET, 'package.json')).version;
  const plain = args.filter((a) => !/^--/.test(a));
  const ver = plain.find((a) => /^\d+\.\d+\.\d+$/.test(a)) || pkgVer;
  const dateArg = plain.find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a));
  const date = dateArg || today();
  const force = args.includes('--force');

  if (!/^\d+\.\d+\.\d+$/.test(ver)) die('版本号格式不对：' + ver + '（要 x.y.z）');
  if (ver !== pkgVer && !force) {
    die(
      '版本号 ' + ver + ' 和 desktop-pet/package.json 的 ' + pkgVer + ' 不一致。\n' +
      '  发版前先把 package.json 的 version 改好；确实要落别的号，加 --force。'
    );
  }

  const { head, body } = load();
  const { sections } = splitSections(body);
  const sec = pendingSection(sections);
  if (sections.some((s) => s.title.includes(ver))) die('DEVLOG 里已经有 ' + ver + ' 这一节了');
  const ent = entriesOf(sec.content);
  if (!ent.length) die('「待发布」是空的，没有可落的改动。先登记再发版。');

  const idx = sections.indexOf(sec);
  /* 「新条目插在这行」的锚点只属于待发布区，落版后要摘掉 */
  sec.content = sec.content.replace(/^<!--\s*新条目插在下面[^\n]*-->[ \t]*\n+/m, '');
  sections[idx].title = '桌宠 ' + ver + ' · ' + date + ' · 已发布';
  sections.splice(idx, 0, {
    title: '待发布',
    content: '\n<!-- 新条目插在下面这一行之后，最新的在最上面 -->\n\n（暂无）'
  });
  save(head, sections);

  console.log('✓ 已落版：桌宠 ' + ver + ' · ' + date + ' · 已发布（含 ' + ent.length + ' 条改动）');
  console.log('  DEVLOG.md 顶部已自动插入新的「待发布」区。\n');
  showDigest(sections, ver);
  console.log('\n下一步：把上面的条目改写成 CHANGELOG.md 的 `## [桌宠 ' + ver + '] - ' + date + '` 一节。');
}

function git(cmd) {
  try {
    return execSync('git ' + cmd, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch (e) {
    return '';
  }
}

function cmdCheck() {
  const { body } = load();
  const records = body.replace(/[#*`>|]/g, ' ');

  const log = git('log --format=%h%x09%s');
  if (!log) {
    console.log('拿不到 git 记录（可能还没初始化仓库）。跳过提交核对。');
  } else {
    const lines = log.split('\n').filter(Boolean);
    const lastRel = lines.find((l) => /\tchore\(release\)/.test(l));
    const lastHash = lastRel ? lastRel.split('\t')[0] : '';
    const range = lastHash ? lastHash + '..HEAD' : 'HEAD';
    const subjects = git('log ' + range + ' --format=%h%x09%s').split('\n').filter(Boolean);

    if (!subjects.length) {
      console.log('自上次发版（' + (lastHash || '仓库起点') + '）以来没有新提交。');
    } else {
      const STOP = new Set([
        '修复', '更新', '调整', '优化', '新增', '支持', '问题', '版本', '发布', '移除',
        '改为', '增加', '减少', '重构', '文档', '功能', '接口', '面板', '窗口', '记录',
        '统一', '修正', '补充', '改进', '完善'
      ]);
      const tokens = (s) => {
        const tail = s.includes(':') ? s.slice(s.indexOf(':') + 1) : s;
        const cn = tail.match(/[\u4e00-\u9fa5]{2,}/g) || [];
        const en = tail.match(/[A-Za-z][A-Za-z0-9_.-]{2,}/g) || [];
        return cn.concat(en).filter((t) => !STOP.has(t));
      };
      let miss = 0;
      console.log('自上次发版（' + lastHash + '）以来 ' + subjects.length + ' 条提交：\n');
      for (const line of subjects) {
        const [hash, subj] = line.split('\t');
        const hits = tokens(subj || '').filter((t) => records.includes(t));
        const ok = hits.length > 0;
        if (!ok) miss++;
        console.log('  ' + (ok ? '✓' : '✗') + ' ' + hash + '  ' + subj + (ok ? '' : '   ← DEVLOG 里没找到'));
      }
      console.log('');
      if (miss) {
        console.log('有 ' + miss + ' 条提交在 DEVLOG.md 里找不到对应字样，可能是：');
        console.log('  a) 真漏登记了 → 补一条；b) 措辞不同 → 属正常，人工确认一眼即可。');
      } else {
        console.log('提交和登记大致对得上。');
      }
    }
  }

  const dirty = git('status --porcelain');
  if (dirty) {
    const { sections } = splitSections(body);
    const ent = entriesOf(pendingSection(sections).content);
    if (!ent.length) {
      console.log('\n⚠ 工作区有未提交的改动，但「待发布」是空的。改完记得登记一条。');
    }
  }
}

const cmd = process.argv[2] || 'pending';
const args = process.argv.slice(3);
if (cmd === 'pending') cmdPending();
else if (cmd === 'digest') cmdDigest(args);
else if (cmd === 'release') cmdRelease(args);
else if (cmd === 'check') cmdCheck();
else {
  console.log('用法：');
  console.log('  node tools/devlog.js pending            看「待发布」有哪些改动');
  console.log('  node tools/devlog.js release [版本号]   落成一版并加分割线');
  console.log('  node tools/devlog.js digest [版本号]    生成一句话说明');
  console.log('  node tools/devlog.js check              找改了但没登记的提交');
}
