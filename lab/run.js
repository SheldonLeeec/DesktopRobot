/* 起两个静态服务（127.0.0.1:8801 / 127.0.0.2:8802），用无头 Chrome 跑 lab/hostile.html
 * 用法：node lab/run.js
 * 注意：必须用异步 spawn —— 用 execFileSync 会把事件循环卡住，本地服务就答不了 Chrome 的请求。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const DIR = __dirname;
const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
].find((f) => fs.existsSync(f));

function serve(host, port) {
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(String(req.url || '/').split('?')[0]).replace(/^\/+/, '') || 'hostile.html';
    const file = path.join(DIR, name);
    if (!file.startsWith(DIR) || !fs.existsSync(file)) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(fs.readFileSync(file));
  });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(port, host, () => resolve(server));
  });
}

function dump(url, budget) {
  return new Promise((resolve) => {
    const p = spawn(CHROME, [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--no-proxy-server',
      '--user-data-dir=' + path.join(DIR, '.chrome-profile'),
      '--virtual-time-budget=' + budget,
      '--dump-dom',
      url
    ]);
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.on('close', () => resolve(out));
    setTimeout(() => {
      try { p.kill(); } catch (e) {}
      resolve(out);
    }, 45000);
  });
}

function resultOf(dom) {
  const m = String(dom || '').match(/<pre id="out">([\s\S]*?)<\/pre>/);
  if (!m) return null;
  return m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
}

(async () => {
  if (!CHROME) {
    console.error('找不到 Chrome / Edge');
    process.exit(2);
  }
  const servers = [];
  try {
    servers.push(await serve('127.0.0.1', 8801));
    servers.push(await serve('127.0.0.2', 8802));

    const dom = await dump('http://127.0.0.1:8801/hostile.html', 9000);
    const text = resultOf(dom);
    console.log(text || '没拿到结果区（页面可能没跑完）');

    const domFrame = await dump('http://127.0.0.2:8802/quiz-frame.html', 5000);
    const frameText = resultOf(domFrame);
    if (frameText) console.log('\n跨域框内单独自测: ' + frameText);
  } finally {
    servers.forEach((s) => { try { s.close(); } catch (e) {} });
  }
})();
