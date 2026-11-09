/* 全窗口文字对比度审计
 * ------------------------------------------------------------
 * 用法：electron tools/audit-ui.js
 *
 * 做法：把文字临时涂成透明 → 截图 → 按每个文本元素的位置取实际像素底色
 * → 算 WCAG 对比度。这样渐变背景、半透明叠层、九宫格边框都能算对，
 * 比纯 DOM 估算（只认 background-color）准得多。
 *
 * 只报「当前可见、且对比度 < 3」的文本，改主题后拿它扫一遍，
 * 能抓到「浅色主题 + 写死浅灰字」这类问题。 */
const { app, BrowserWindow } = require('electron');
const path = require('path');

const CASES = [
  ['settings.html', 480, 990],
  ['todo.html', 420, 566],
  ['diet.html', 420, 640],
  ['peer-panel.html', 560, 700],
  ['pomo.html', 400, 620],
  ['wardrobe.html', 760, 620],
  ['note.html', 260, 172]
];

/* 收集「自己直接带文字」的元素，返回几何 + 前景色；随后把文字涂透明 */
const COLLECT = `(() => {
  const roots = [document];
  for (const n of document.querySelectorAll('*')) if (n.shadowRoot) roots.push(n.shadowRoot);
  const seen = new Set(); const out = [];
  const walk = (root) => {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let t;
    while ((t = w.nextNode())) {
      const txt = (t.textContent || '').trim();
      if (!txt) continue;
      const el = t.parentElement; if (!el) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.3) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 6 || r.height < 6) continue;
      /* 只审当前真正看得见的：滚出视口的、被裁掉的直接跳过，
         否则取样点会被夹到窗口边缘，得到一堆假的深色底。 */
      if (r.top < 4 || r.left < 4 || r.bottom > innerHeight - 4 || r.right > innerWidth - 4) continue;
      if (el.getRootNode().elementFromPoint) {
        const hit = el.getRootNode().elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) continue;
      }
      const fs = parseFloat(cs.fontSize) || 12;
      if (fs < 9) continue;
      const key = Math.round(r.x) + ',' + Math.round(r.y) + ',' + Math.round(r.width) + ',' + Math.round(r.height) + ',' + cs.color;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ x: r.x, y: r.y, w: r.width, h: r.height, color: cs.color, fs: Math.round(fs), txt: txt.slice(0, 12), cls: String(el.className || el.tagName).slice(0, 20) });
    }
  };
  roots.forEach(walk);
  const st = document.createElement('style');
  st.id = '__audit_hide';
  st.textContent = '*,*::before,*::after{-webkit-text-fill-color:transparent!important;color:transparent!important;text-shadow:none!important;caret-color:transparent!important}';
  roots.forEach(root => (root === document ? document.head : root).appendChild(st.cloneNode(true)));
  return out;
})()`;

const parse = (c) => {
  const m = String(c).match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const p = m[1].split(',').map(Number);
  return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
};
const lum = (c) => {
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
};
const ratio = (a, b) => {
  const la = lum(a), lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};

let win = null;
async function open(file, w, h) {
  win = win || new BrowserWindow({
    width: w, height: h, show: true, frame: false, backgroundColor: '#141b26',
    webPreferences: { preload: path.join(__dirname, '..', 'tests', 'mock-settings-preload.cjs'), contextIsolation: false }
  });
  win.setContentSize(w, h);
  await win.loadURL('about:blank');
  await win.loadFile(path.join(__dirname, '..', 'renderer', file));
  /* 衣橱这类窗口会等「样式表 + 主题首帧」都就绪才建界面，
     固定 900ms 撞上它正在重建时会量到旧坐标（取样点全错）。等它自己说 ready。 */
  await win.webContents
    .executeJavaScript('(window.QCTheme && window.QCTheme.ready) || Promise.resolve(1)')
    .catch(() => 1);
  await new Promise((r) => setTimeout(r, 900));
  if (process.env.QC_SKIN) {
    await win.webContents.executeJavaScript(`window.QCTheme.apply(${JSON.stringify({skin:process.env.QC_SKIN,palette:process.env.QC_PAL || 'cream'})})`);
    await new Promise((r) => setTimeout(r, 150));
  }
}

app.whenReady().then(async () => {
  for (const [file, w, h] of CASES) {
    await open(file, w, h);
    const items = await win.webContents.executeJavaScript(COLLECT).catch((e) => []);
    await new Promise((r) => setTimeout(r, 220));
    /* 连拍两张：窗口刚换过尺寸/刚重建 DOM 时，第一张可能是上一帧（整页偏到边框上，
       量出来一堆「深底浅字」的假报警）。取第二张。 */
    await win.capturePage();
    const img = await win.capturePage();
    const size = img.getSize();
    const bmp = img.toBitmap(); // BGRA
    const sx = size.width / w, sy = size.height / h;
    const px = (x, y) => {
      const ix = Math.max(0, Math.min(size.width - 1, Math.round(x * sx)));
      const iy = Math.max(0, Math.min(size.height - 1, Math.round(y * sy)));
      const i = (iy * size.width + ix) * 4;
      return { b: bmp[i], g: bmp[i + 1], r: bmp[i + 2], a: 1 };
    };
    const bad = [];
    for (const it of items) {
      /* 只取中心附近的点：滚动容器里的元素四角可能已经在裁剪区外 */
      const cx = it.x + it.w / 2, cy = it.y + it.h / 2;
      const pts = [[cx, cy], [cx - 2, cy], [cx + 2, cy], [cx, cy - 2], [cx, cy + 2]];
      const samples = pts.map(([x, y]) => px(x, y)).sort((a, b) => lum(a) - lum(b));
      const bg = samples[2] || samples[0]; // 五个点里取中位数，避开边框/图标
      const fg = parse(it.color) || { r: 0, g: 0, b: 0, a: 1 };
      const fgc = fg.a >= 1 ? fg : {
        r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a)
      };
      const cr = ratio(fgc, bg);
      if (cr < 3.0) bad.push({ ...it, cr: Math.round(cr * 100) / 100, bg: 'rgb(' + bg.r + ',' + bg.g + ',' + bg.b + ')' });
    }
    console.log('### ' + file + '  (' + items.length + ' 条文本，' + bad.length + ' 条对比度 < 3)');
    for (const b of bad.slice(0, 12)) console.log('   ' + JSON.stringify({ txt: b.txt, cls: b.cls, fs: b.fs, cr: b.cr, fg: b.color, bg: b.bg }));
    await win.webContents.executeJavaScript(`(() => { const roots = [document, ...[...document.querySelectorAll('*')].map(n => n.shadowRoot).filter(Boolean)]; roots.forEach(root => root.querySelector('#__audit_hide')?.remove()); })()`).catch(() => {});
  }
  if (win) win.destroy();
  app.quit();
});
