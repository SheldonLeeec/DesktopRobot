const { test } = require('node:test');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { Bridge } = require('../bridge');

const PORT = 17399;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

function client(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket('ws://127.0.0.1:' + PORT);
    ws.on('open', () => {
      ws.send(JSON.stringify({ t: 'hello', v: 1, browser: 'mock', token: token || '' }));
      resolve(ws);
    });
    ws.on('error', reject);
  });
}

test('握手、页面快照、下发指令、回结果', async () => {
  const b = new Bridge();
  b.start(PORT, '');
  await pause(150);

  const statuses = [];
  b.on('status', (s) => statuses.push(s.connected));

  const ws = await client();
  await pause(120);
  assert.equal(b.connected, true, '握手后应该算已连接');
  assert.ok(statuses.includes(true));

  // 扩展上报页面
  let gotPage = null;
  b.on('page', (p) => { gotPage = p; });
  ws.send(JSON.stringify({
    t: 'page',
    page: { url: 'https://leetcode.cn/problems/two-sum/', title: '两数之和', quiz: { count: 3, done: 0 } }
  }));
  await pause(120);
  assert.equal(gotPage.quiz.count, 3);
  assert.equal(b.status().page.title, '两数之和');

  // 模拟扩展执行：收到 cmd 就回一个带题数的结果
  ws.on('message', (buf) => {
    const m = JSON.parse(String(buf));
    if (m.t !== 'cmd') return;
    ws.send(JSON.stringify({ t: 'res', id: m.id, ok: true, data: { count: 3, action: m.action } }));
  });

  const r = await b.send('solve');
  assert.equal(r.ok, true);
  assert.equal(r.data.action, 'solve');
  assert.equal(r.data.count, 3);

  ws.close();
  await pause(120);
  assert.equal(b.connected, false, '断开后要更新状态');
  b.stop();
});

test('令牌不对直接拒绝', async () => {
  const b = new Bridge();
  b.start(PORT + 1, 'secret');
  await pause(150);

  const ws = new WebSocket('ws://127.0.0.1:' + (PORT + 1));
  let denied = null;
  await new Promise((res) => {
    ws.on('open', () => {
      ws.send(JSON.stringify({ t: 'hello', v: 1, token: 'wrong' }));
    });
    ws.on('message', (buf) => {
      const m = JSON.parse(String(buf));
      if (m.t === 'deny') denied = m.reason;
      res();
    });
    ws.on('close', () => res());
  });
  await pause(100);
  assert.equal(denied, 'bad-token');
  assert.equal(b.connected, false);
  b.stop();
});

test('没连扩展时发指令立刻返回 offline', async () => {
  const b = new Bridge();
  b.start(PORT + 2, '');
  await pause(150);
  const r = await b.send('solve');
  assert.equal(r.ok, false);
  assert.equal(r.error, 'offline');
  b.stop();
});

test('指令超时会返回 timeout，不会一直挂着', async () => {
  const b = new Bridge();
  b.start(PORT + 3, '');
  await pause(150);
  const ws = await new Promise((resolve) => {
    const s = new WebSocket('ws://127.0.0.1:' + (PORT + 3));
    s.on('open', () => {
      s.send(JSON.stringify({ t: 'hello', v: 1 }));
      resolve(s);
    });
  });
  await pause(120);
  // 故意不回
  const r = await b.send('solve', null, 300);
  assert.equal(r.ok, false);
  assert.equal(r.error, 'timeout');
  ws.close();
  b.stop();
});
