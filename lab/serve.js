/* 给 lab/ 起个静态服务：node lab/serve.js [端口]
 * 打开 http://127.0.0.1:8080/shot-test.html 或 /hostile.html
 * （别用 file:// 打开：扩展默认没有「访问文件网址」权限，脚本注入不进去）
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const DIR = __dirname;
const PORT = Number(process.argv[2]) || 8080;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml'
};

http.createServer((req, res) => {
  const rel = decodeURIComponent(String(req.url || '/').split('?')[0]).replace(/^\/+/, '') || 'hostile.html';
  const file = path.join(DIR, rel);
  if (!file.startsWith(DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 ' + rel);
    return;
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
  res.end(fs.readFileSync(file));
}).listen(PORT, '127.0.0.1', () => {
  console.log('模拟考场已启动：');
  console.log('  截图答题测试   http://127.0.0.1:' + PORT + '/shot-test.html');
  console.log('  反读取测试     http://127.0.0.1:' + PORT + '/hostile.html');
  console.log('Ctrl+C 结束');
});
