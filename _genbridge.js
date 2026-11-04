/* 扩展桥回归：
 *   1) 页面里没有 content script → 先补注入再重发
 *   2) 注入也不行 → 明确报 no-content-script
 *   3) 能直连时不要乱注入
 *   4) 顶层 0 题、iframe 里有时 → 指令要发给那个 frame
 * 用法：node _genbridge.js   退出码 0 = 全过
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { WebSocketServer, WebSocket } = require('./desktop-pet/node_modules/ws');

const PORT = 17461;
const SRC = fs.readFileSync(path.join(__dirname, 'quiz-copilot/bridge.js'), 'utf8');

const results = [];
const rec = (name, ok, detail) => results.push((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));

const FRAME_ID = 7;
const PAUSE = (ms) => new Promise((r) => setTimeout(r, ms));

function makeChrome(opts) {
  const state = { injects: 0, sends: 0, solvedFrame: null };
  const failTimes = opts.failTimes == null ? 0 : opts.failTimes;

  const api = {
    runtime: {
      getManifest: () => ({ content_scripts: [{ js: ['content/00-core.js', 'content/90-main.js'] }] }),
      onMessage: { addListener() {} },
      lastError: null
    },
    tabs: {
      query: async () => [{ id: 1, active: true, windowId: 1, status: 'complete', url: 'https://example.com/quiz' }],
      sendMessage: async (tabId, msg, o) => {
        state.sends++;
        if (state.sends <= failTimes) {
          throw new Error('Could not establish connection. Receiving end does not exist.');
        }
        const frameId = o && o.frameId != null ? o.frameId : 0;
        if (msg.type === 'QC_COUNT') {
          return { n: frameId === 0 ? (opts.topCount || 0) : (opts.frameCount || 0) };
        }
        if (msg.type === 'QC_ONEKEY') {
          state.solvedFrame = frameId;
          return { ok: true };
        }
        return { ok: true };
      },
      onActivated: { addListener() {} },
      onUpdated: { addListener() {}, removeListener() {} },
      update: async () => ({})
    },
    scripting: {
      executeScript: async (arg) => {
        state.injects++;
        if (arg && typeof arg.func === 'function') {
          return [
            { frameId: 0, result: opts.topCount || 0 },
            { frameId: FRAME_ID, result: opts.frameCount || 0 }
          ];
        }
        return [{ frameId: 0, result: null }];
      }
    },
    storage: {
      local: { get: (d, cb) => cb({ bridgeToken: '' }) },
      sync: { set: async () => {} }
    },
    windows: { update: async () => ({}) }
  };
  return { state, api };
}

async function runCase(name, opts, expect) {
  const port = PORT + (opts.portOffset || 0);
  const src = SRC.replace('const PORT = 17321;', 'const PORT = ' + port + ';');
  const { state, api } = makeChrome(opts);
  const wss = new WebSocketServer({ host: '127.0.0.1', port: port });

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
    setTimeout(() => resolve({ ws: null, res: null }), 8000);
  });

  const ok = expect(out.res, state);
  rec(name, ok, JSON.stringify({
    res: out.res && { ok: out.res.ok, error: out.res.error },
    injects: state.injects, sends: state.sends, frame: state.solvedFrame
  }));
  try { out.ws && out.ws.close(); } catch (e) {}
  wss.close();
  await PAUSE(150);
}

(async () => {
  await runCase('注入后重发（页面里原本没有脚本）', { failTimes: 2, topCount: 0, portOffset: 0 },
    (res, st) => !!res && res.ok === true && st.injects >= 1);

  await runCase('注入也失败 → 明确报错', { failTimes: 99, portOffset: 1 },
    (res, st) => !!res && res.ok === false && res.error === 'no-content-script' && st.injects >= 1);

  await runCase('能直连时不注入', { failTimes: 0, topCount: 1, portOffset: 2 },
    (res, st) => !!res && res.ok === true && st.injects === 0 && st.solvedFrame === 0);

  await runCase('题目在 iframe 里 → 指令发给那一帧', { failTimes: 0, topCount: 0, frameCount: 2, portOffset: 3 },
    (res, st) => !!res && res.ok === true && st.solvedFrame === FRAME_ID && st.injects >= 1);

  console.log(results.join('\n'));
  const failed = results.filter((l) => l.startsWith('FAIL')).length;
  console.log('\n' + (results.length - failed) + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
