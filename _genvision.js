/* 验证截图答题的视觉请求：请求体里有没有 image_url、返回文本有没有解析出来 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const PORT = 8790;
let seen = null;

const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => {
    seen = JSON.parse(body || '{}');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      model: 'gpt-4o-mini',
      choices: [{ message: { content: '第1题：B —— 因为春天之后是夏天\n第2题：AC' } }],
      usage: { total_tokens: 12 }
    }));
  });
});

const CFG = {
  visionModel: 'gpt-4o-mini',
  visionBaseUrl: 'http://127.0.0.1:' + PORT + '/v1',
  visionApiKey: 'sk-vis',
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: 'sk-main',
  model: 'deepseek-chat'
};

function get(d, cb) {
  const out = Object.assign({}, d || {}, CFG);
  if (typeof cb === 'function') { setTimeout(() => cb(out), 0); return; }
  return Promise.resolve(out);
}

const chrome = new Proxy({
  runtime: { onMessage: { addListener() {} }, onInstalled: { addListener() {} }, onStartup: { addListener() {} }, getManifest: () => ({}), getURL: (p) => p, lastError: null },
  storage: {
    sync: { get, set: (o, cb) => { if (cb) cb(); return Promise.resolve(); } },
    local: { get: (d, cb) => { if (cb) cb({}); return Promise.resolve({}); }, set: () => Promise.resolve() },
    onChanged: { addListener() {} }
  },
  tabs: {
    query: async () => [], sendMessage: async () => ({}), captureVisibleTab: async () => '',
    onActivated: { addListener() {} }, onUpdated: { addListener() {} }
  },
  scripting: { executeScript: async () => [] },
  commands: { onCommand: { addListener() {} } },
  action: { onClicked: { addListener() {} }, setBadgeText() {} }
}, { get(t, k) { return k in t ? t[k] : () => {}; } });

(async () => {
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

  const sandbox = {
    chrome, console, fetch, setTimeout, clearTimeout, setInterval, clearInterval,
    AbortController, URL, JSON, Math, Date, Promise, self: null
  };
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'quiz-copilot/background.js'), 'utf8'), sandbox, { filename: 'background.js' });

  const r = await sandbox.callVision(['data:image/jpeg;base64,AAAA', 'data:image/jpeg;base64,BBBB'], '');
  const parts = seen && seen.messages && seen.messages[1] && seen.messages[1].content;
  const images = Array.isArray(parts) ? parts.filter((p) => p.type === 'image_url') : [];

  const checks = [
    ['请求带了两张图', images.length === 2],
    ['用了视觉模型', seen && seen.model === 'gpt-4o-mini'],
    ['image_url 是 dataURL', !!images[0] && String(images[0].image_url.url).startsWith('data:image/jpeg')],
    ['答案文本解析出来', /第1题/.test(r.text || '')]
  ];
  checks.forEach(([name, ok]) => console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name));
  server.close();
  process.exit(checks.every((c) => c[1]) ? 0 : 1);
})();
