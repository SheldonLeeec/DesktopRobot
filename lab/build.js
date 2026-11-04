/* 生成「模拟考场」两个页面：把抽取用的 content 脚本内联进去，方便在没有扩展时也能测
 * 用：node lab/build.js && node lab/run.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const C = (f) => fs.readFileSync(path.join(ROOT, 'quiz-copilot/content', f), 'utf8');
const FILES = ['00-core.js', '10-choice.js', '15-text.js', '20-blank.js', '30-match.js', '40-extract.js', '42-code.js'];
const scripts = FILES.map((f) => `<script>\n${C(f)}\n</script>`).join('\n');

const STUB = `
window.__local = {};
var __store = { autoFill: true, showFab: false, apiKey: 'x', autoPage: false };
window.chrome = {
  runtime: {
    getManifest: function () { return { version: '1.27.2' }; },
    getURL: function (p) { return p; },
    sendMessage: function (m, cb) { if (cb) setTimeout(function () { cb({ ok: true }); }, 0); },
    onMessage: { addListener: function () {} },
    lastError: null
  },
  storage: {
    sync: {
      get: function (d, cb) { var o = {}; for (var k in d) o[k] = (k in __store) ? __store[k] : d[k]; if (cb) setTimeout(function () { cb(o); }, 0); },
      set: function (o, cb) { for (var k in o) __store[k] = o[k]; if (cb) setTimeout(cb, 0); }
    },
    local: {
      get: function (d, cb) { var o = {}; if (typeof d === 'string') o[d] = window.__local[d]; if (cb) setTimeout(function () { cb(o); }, 0); },
      set: function (o, cb) { for (var k in o) window.__local[k] = o[k]; if (cb) setTimeout(cb, 0); },
      remove: function (k, cb) { delete window.__local[k]; if (cb) setTimeout(cb, 0); }
    },
    onChanged: { addListener: function () {} }
  }
};
`;

const quizBlock = (name, stem, opts, id) => `
  <div class="que" id="${id}">
    <div class="qtext">${stem}</div>
    <fieldset>
      ${opts.map((t, i) => `<label><input type="radio" name="${name}" id="${name}_${i}">${t}</label>`).join('\n      ')}
    </fieldset>
  </div>`;

const top = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>模拟考场 · 反读取</title>
<style>
  body { max-width: 860px; margin: 32px auto; font: 15px/1.65 system-ui; color: #1b1f27; }
  section { border: 1px solid #ccd3e0; border-radius: 10px; padding: 14px 18px; margin: 16px 0; }
  h2 { font-size: 15px; margin: 0 0 8px; }
  .tag { font-size: 12px; color: #667085; font-weight: 400; }
  fieldset { border: 0; padding: 0; margin: 8px 0 0; }
  label { display: block; padding: 2px 0; }
  canvas { border: 1px dashed #b9c2d4; width: 100%; max-width: 640px; height: auto; }
  #out { background: #0f1420; color: #d7e3ff; padding: 12px; border-radius: 8px; white-space: pre-wrap; font: 12px/1.6 ui-monospace, Consolas, monospace; }
</style></head>
<body>
<h1>模拟考场：五种“读不到”的写法</h1>
<p class="tag">对照组 + 防复制 + Shadow DOM + Canvas 渲染 + 跨域 iframe。用于验证读题能力。</p>

<section id="s-normal">
  <h2>A 普通题 <span class="tag">对照：应该能读到</span></h2>
  ${quizBlock('normal', 'Which planet is known as the Red Planet?', ['Mars', 'Venus', 'Jupiter'], 'q-normal')}
</section>

<section id="s-noselect" style="user-select:none;-webkit-user-select:none" onselectstart="return false" oncopy="return false" oncontextmenu="return false">
  <h2>B 防复制 <span class="tag">user-select:none + 拦 copy / 右键</span></h2>
  ${quizBlock('noselect', 'Which gas do plants take in during photosynthesis?', ['Oxygen', 'Carbon dioxide', 'Nitrogen'], 'q-noselect')}
</section>

<section id="s-shadow">
  <h2>C Shadow DOM <span class="tag">内容在 shadow root 里</span></h2>
  <quiz-card id="card"></quiz-card>
</section>

<section id="s-canvas">
  <h2>D Canvas 渲染 <span class="tag">题干和选项都画在画布上，DOM 里只有空 radio</span></h2>
  <canvas id="cv" width="640" height="130"></canvas>
  <fieldset>
    <label><input type="radio" name="canvas" id="canvas_0"></label>
    <label><input type="radio" name="canvas" id="canvas_1"></label>
    <label><input type="radio" name="canvas" id="canvas_2"></label>
  </fieldset>
</section>

<section id="s-cross">
  <h2>E 跨域 iframe <span class="tag">题目在 127.0.0.2:8802 的框里</span></h2>
  <iframe id="fr" src="http://127.0.0.2:8802/quiz-frame.html" style="width:100%;height:190px;border:1px solid #ccd3e0;border-radius:8px"></iframe>
</section>

<section id="s-same">
  <h2>F 同源 iframe <span class="tag">题目在 srcdoc 框里：应该能读到</span></h2>
  <iframe id="same" style="width:100%;height:170px;border:1px solid #ccd3e0;border-radius:8px"></iframe>
</section>

<pre id="out">running</pre>
<script>
  /* C. Shadow DOM 题目 */
  var card = document.getElementById('card');
  var sr = card.attachShadow({ mode: 'open' });
  sr.innerHTML = '<div class="qtext">Which season follows winter?</div>' +
    '<fieldset>' +
    '<label><input type="radio" name="shadow" id="shadow_0">Spring</label>' +
    '<label><input type="radio" name="shadow" id="shadow_1">Autumn</label>' +
    '</fieldset>';

  /* D. Canvas 画出来的题干和选项 */
  var cv = document.getElementById('cv');
  var cx = cv.getContext('2d');
  cx.font = '16px system-ui';
  cx.fillStyle = '#1b1f27';
  cx.fillText('Which keyword declares a block-scoped variable in JavaScript?', 12, 30);
  cx.font = '15px system-ui';
  ['var', 'let', 'const'].forEach(function (t, i) { cx.fillText((i + 1) + ') ' + t, 28, 62 + i * 22); });

  /* F. 同源 iframe 题目 */
  document.getElementById('same').srcdoc = '<div class="qtext">Which unit measures electric current?</div>' +
    '<fieldset><label><input type="radio" name="same">Ampere</label>' +
    '<label><input type="radio" name="same">Volt</label></fieldset>';
</script>
${STUB}
${scripts}
<script>
(async function () {
  const out = document.getElementById('out');
  const Q = window.__QC;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  await sleep(600);

  const cardEl = document.getElementById('card');
  const srRoot = cardEl.shadowRoot;
  const all = Q.extractAll();
  const rows = [];
  const rec = (name, ok, detail) => rows.push((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));

  const near = (container, stemRe) =>
    all.filter((q) => {
      if (!q.root) return false;
      if (container === 'shadow') return srRoot && srRoot.contains(q.root) && stemRe.test(q.stem);
      const box = document.querySelector(container);
      return box && box.contains(q.root) && stemRe.test(q.stem);
    }).length;

  rec('A 普通题', near('#s-normal', /Red Planet/) === 1, '期望 1');
  rec('B 防复制（user-select:none）', near('#s-noselect', /photosynthesis/) === 1, '期望 1');
  rec('C Shadow DOM', near('shadow', /follows winter/) === 1, '期望 1');
  rec('F 同源 iframe', all.filter((q) => q.root && q.root.ownerDocument !== document && /electric current/.test(q.stem)).length === 1, '期望 1');

  const canvasBox = document.querySelector('#s-canvas');
  const canvasQs = all.filter((q) => q.root && canvasBox && canvasBox.contains(q.root));
  rec('D Canvas（已知读不到）', canvasQs.length === 0, '现在读到 ' + canvasQs.length + ' 道，题干是画上去的');

  const fr = document.getElementById('fr');
  let readable = false;
  try { readable = !!fr.contentDocument; } catch (e) { readable = false; }
  const f = Q.countFrames();
  rec('E 跨域 iframe（顶层读不到，符合预期）', !readable, 'frames total=' + f.total + ' readable=' + f.readable);

  const lines = rows.slice();
  lines.push('');
  lines.push('全部题目 ' + all.length + ' 道：');
  all.forEach(function (q, i) {
    lines.push('  ' + (i + 1) + '. [' + (q.root && q.root.ownerDocument === document ? 'top' : 'frame') + '] ' +
      String(q.stem).slice(0, 44) + ' / opts=' + (q.options ? q.options.length : 0));
  });
  lines.push('');
  lines.push('本页诊断: ' + Q.noQuestionBrief());
  out.textContent = 'RESULT\\n' + lines.join('\\n') + '\\nDONE';
})();
</script>
</body></html>`;

const frame = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>跨域题目框</title>
<style>body{margin:10px;font:15px/1.6 system-ui}label{display:block}</style></head>
<body>
<div class="qtext">Which data structure uses FIFO order?</div>
<fieldset>
  <label><input type="radio" name="cross" id="cross_0">Stack</label>
  <label><input type="radio" name="cross" id="cross_1">Queue</label>
</fieldset>
<pre id="out">running</pre>
${STUB}
${scripts}
<script>
(async function () {
  const Q = window.__QC;
  await new Promise((r) => setTimeout(r, 200));
  let n = 0, stem = '';
  try {
    const qs = Q.extractAll();
    n = qs.length;
    stem = qs[0] ? qs[0].stem.slice(0, 40) : '';
  } catch (e) { stem = 'ERR ' + e.message; }
  document.getElementById('out').textContent = '框内自测: ' + n + ' 题 | ' + stem;
})();
</script>
</body></html>`;

fs.writeFileSync(path.join(__dirname, 'hostile.html'), top, 'utf8');
fs.writeFileSync(path.join(__dirname, 'quiz-frame.html'), frame, 'utf8');
console.log('written lab/hostile.html, lab/quiz-frame.html');
