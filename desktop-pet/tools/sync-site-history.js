/* ============================================================
 * 把 CHANGELOG 与 dist 里的安装包同步到下载站
 * ------------------------------------------------------------
 * 发版流程的最后一步（在 release-pet.js / pack-dist.js 之后跑）：
 *   node tools/sync-site-history.js
 *
 * 做三件事，全部是「只增不减」：
 *   1. 把 desktop-pet/dist 里的更新包复制到站点（每个约 0.3MB）；
 *   2. 把 dist 里最近两个完整包复制到站点（每个约 156MB，只留最近两个）；
 *   3. 解析 CHANGELOG 生成 history.json，页面用它渲染历史版本列表。
 *
 * 不会删旧文件 —— 历史版本要能继续下载。
 * ============================================================ */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const PET = path.join(ROOT, 'desktop-pet');
const SITE = path.join(ROOT, 'pet-release-site');
const DIST = path.join(PET, 'dist');
const FULL_DIST = path.join(ROOT, 'dist');

function parseChangelog() {
  const md = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  const lines = md.split(/\r?\n/);
  const out = [];
  let cur = null;
  let bullet = -1;
  const clean = (s) => s.replace(/\*\*/g, '').replace(/`/g, '').replace(/\s+/g, ' ').trim();
  for (const raw of lines) {
    const line = raw.trimEnd();
    const m = line.match(/^##\s*\[桌宠\s+(\d+\.\d+\.\d+)\]\s*-\s*(\d{4}-\d{2}-\d{2})/);
    if (m) {
      if (cur) out.push(cur);
      cur = { version: m[1], date: m[2], summary: '', notes: [] };
      bullet = -1;
      continue;
    }
    if (!cur) continue;
    if (/^##\s/.test(line)) { out.push(cur); cur = null; bullet = -1; continue; }
    if (/^###\s/.test(line) || !line.trim()) { bullet = -1; continue; }

    const isBullet = /^\s*-\s+/.test(raw);
    if (isBullet) {
      const t = clean(raw.replace(/^\s*-\s+/, ''));
      if (t.length > 6) { cur.notes.push(t); bullet = cur.notes.length - 1; }
      else bullet = -1;
      continue;
    }
    /* CHANGELOG 里的长句会折到下一行（缩进），要接回去，
       否则页面上会出现「……按 GBK 往管道里写，」这种半句话。
       中文之间不补空格，英文/数字前才补。 */
    if (bullet >= 0 && /^\s{2,}\S/.test(raw)) {
      const add = clean(raw);
      const needSpace = /^[A-Za-z0-9]/.test(add) || /[A-Za-z0-9]$/.test(cur.notes[bullet]);
      cur.notes[bullet] = clean(cur.notes[bullet] + (needSpace ? ' ' : '') + add);
      continue;
    }
    bullet = -1;
    if (!cur.summary && !/^#/.test(line)) {
      const t = clean(line);
      if (t.length > 12) cur.summary = t.slice(0, 180);
    }
  }
  if (cur) out.push(cur);
  /* 单条太长就截断并留省略号，避免一条占满整屏 */
  for (const v of out) {
    v.notes = v.notes.slice(0, 14).map((n) => (n.length > 240 ? n.slice(0, 236) + '…' : n));
  }
  return out;
}

function copyIfExists(src, name) {
  if (!fs.existsSync(src)) return false;
  const dst = path.join(SITE, name);
  if (fs.existsSync(dst) && fs.statSync(dst).size === fs.statSync(src).size) return true;
  fs.copyFileSync(src, dst);
  return true;
}

function main() {
  fs.mkdirSync(SITE, { recursive: true });

  // 1) 更新包：全部保留（体积很小）；清单和签名跟着一起走，方便手动回滚
  for (const f of fs.readdirSync(DIST)) {
    if (/^desktop-pet-\d+\.\d+\.\d+\.zip$/.test(f)) {
      copyIfExists(path.join(DIST, f), f);
      for (const ext of ['.json', '.sig']) {
        const side = f.replace(/\.zip$/, ext);
        if (fs.existsSync(path.join(DIST, side))) copyIfExists(path.join(DIST, side), side);
      }
    }
  }

  // 2) 完整包：只保留最近两个（按 CHANGELOG 顺序）
  const versions = parseChangelog();
  const fulls = versions
    .map((v) => ({ v: v.version, f: 'quizcopilot-pet-' + v.version + '-win-x64.zip' }))
    .filter((x) => fs.existsSync(path.join(FULL_DIST, x.f)))
    .slice(0, 2);
  for (const x of fulls) copyIfExists(path.join(FULL_DIST, x.f), x.f);

  // 3) 历史索引：文件在站点里才算「可下载」
  const seen = new Set();
  const history = [];
  for (const v of versions) {
    if (seen.has(v.version)) continue;
    seen.add(v.version);
    const fullFile = 'quizcopilot-pet-' + v.version + '-win-x64.zip';
    const updateFile = 'desktop-pet-' + v.version + '.zip';
    const hasFull = fs.existsSync(path.join(SITE, fullFile));
    const hasUpdate = fs.existsSync(path.join(SITE, updateFile));
    history.push({
      version: v.version,
      date: v.date,
      summary: v.summary,
      notes: v.notes.slice(0, 14),
      full: hasFull,
      update: hasUpdate,
      fullFile: hasFull ? fullFile : '',
      updateFile: hasUpdate ? updateFile : ''
    });
  }
  fs.writeFileSync(path.join(SITE, 'history.json'), JSON.stringify(history, null, 2) + '\n');

  /* 4) index.html 里写死的兜底文件名 / 版本号也顺手改成最新，
     否则浏览器里 JS 没跑起来（或 releases.json 读不到）时，页面还指着上一版。 */
  try {
    const idx = path.join(SITE, 'index.html');
    if (fs.existsSync(idx) && history.length) {
      const v = history[0].version;
      const before = fs.readFileSync(idx, 'utf8');
      let html = before
        .replace(/quizcopilot-pet-\d+\.\d+\.\d+-win-x64\.zip/g, 'quizcopilot-pet-' + v + '-win-x64.zip')
        .replace(/desktop-pet-\d+\.\d+\.\d+\.zip/g, 'desktop-pet-' + v + '.zip')
        .replace(/当前版本 \d+\.\d+\.\d+[^<]*/, '当前版本 ' + v + ' · 首次安装下完整包，已装过只需更新包');
      if (html !== before) fs.writeFileSync(idx, html);
      console.log('index.html 兜底版本 ->', v, html !== before ? '(已更新)' : '(无需改动)');
    }
  } catch (e) {
    console.log('index.html 兜底版本跳过:', e.message);
  }

  const withFull = history.filter((h) => h.full).map((h) => h.version).join(', ');
  const withUpdate = history.filter((h) => h.update).length;
  console.log('history versions:', history.length);
  console.log('full packages:', withFull || '(none)');
  console.log('update packages:', withUpdate);
}

main();
