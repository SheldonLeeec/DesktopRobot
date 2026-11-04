/* 扩展桥的「按需注入」回归：页面里没有 content script 时，要先注入再重发
 * 用法：node _genbridge.js   退出码 0 = 全过
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { WebSocketServer, WebSocket } = require('./desktop-pet/node_modules/ws');

const PORT = 17461;
const SRC = fs.readFileSync(path.join(__dirname, 'quiz-copilot/bridge.js'), 'utf8')
  .replace('const PORT = 17321;', 'const PORT = ' + PORT + ';');

const results = [];
const rec = (name, ok, detail) => results.push((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));

function makeChrome(opts) {
  const state = { injects: 0, sends: 0 };
  const failTimes = opts.failTimes == null ? 2 : opts.failTimes;
  return {
    state: state,
    api: {
      runtime: {
        getManifest: () => ({
          content_scripts: [{ js: ['content/00-core.js', 'content/90-main.js'] }]
        }),
        onMessage: { addListener() {} },
        lastError: null
      },
      tabs: {
        query: async () => [{ id: 1, active: true, windowId: 1, status: 'complete', url: 'https://example.com/quiz' }],
        sendMessage: async () => {
          state.sends++;
          if (state.sends <= failTimes) throw new Error('Could not establish connection. Receiving end does not exist.');
          return { ok: true, quiz: { count: 1, done: 0 } };
        },
        onActivated: { addListener() {} },
        onUpdated: { addListener() {}, removeListener() {} },
        update: async () => ({}),
        sendMessageTab: null
      },
      scripting: {
        executeScript: async () => {
          state.injects++;
          return [{ frameId: 0, result: null }];
        }
      },
      storage: {
        local: { get: (d, cb) => cb({ bridgeToken: '' }) },
        sync: { set: async () => {} }
      },
      windows: { update: async () => ({}) }
    }
  };
}

function loadBridge(chromeApi) {
  const sandbox = {
    chrome: chromeApi,
    WebSocket: WebSocket,
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    setInterval: setInterval,
    clearInterval: clearInterval,
    URL: URL
  };
  sandbox.self = sandbox;
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: 'bridge.js' });
  return sandbox;
}

function waitFor(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function runCase(name, opts, expect) {
  const { state, api } = makeChrome(opts);
  const wss = new WebSocketServer({ host: '127.0.0.1', port: PORT + (opts.portOffset || 0) });
  const src = SRC.replace('const PORT = ' + PORT + ';', 'const PORT = ' + (PORT + (opts.portOffset || 0)) + ';');
  const sandbox = {
    chrome: api, WebSocket: WebSocket, console: console,
    setTimeout, clearTimeout, setInterval, clearInterval, URL
  };
  sandbox.self = sandbox;
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'bridge.js' });

  const out = await new Promise((resolve) => {
    wss.on('connection', (ws) => {
      ws.on('message', (buf) => {
        let m = null;
        try { m = JSON.parse(String(buf)); } catch (e) { return; }
        if (m.t === 'hello') {
          ws.send(JSON.stringify({ t: 'cmd', id: 'c1', action: 'solve' }));
          return;
        }
        if (m.t === 'res' && m.id === 'c1') resolve({ ws, res: m });
      });
    });
    setTimeout(() => resolve({ ws: null, res: null }), 6000);
  });

  const res = out.res;
  const ok = expect(res, state);
  rec(name, ok, JSON.stringify({ res: res && { ok: res.ok, error: res.error }, injects: state.injects, sends: state.sends }));
  try { out.ws && out.ws.close(); } catch (e) {}
  wss.close();
  await waitFor(120);
}

(async () => {
  await runCase('injects and retries when no receiver', { failTimes: 2, portOffset: 0 },
    (res, st) => !!res && res.ok === true && st.injects === 1);

  await runCase('gives up with no-content-script when injection fails', { failTimes: 99, portOffset: 1 },
    (res, st) => !!res && res.ok === false && res.error === 'no-content-script' && st.injects >= 1 && st.injects <= 2);

  await runCase('does not inject when the script answers first time', { failTimes: 0, portOffset: 2 },
    (res, st) => !!res && res.ok === true && st.injects === 0);

  console.log(results.join('\n'));
  const failed = results.filter((l) => l.startsWith('FAIL')).length;
  console.log('\n' + (results.length - failed) + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
