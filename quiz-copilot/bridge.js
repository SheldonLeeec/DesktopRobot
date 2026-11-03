/* ============================================================
 * 桌宠桥（扩展侧）
 * 文件：bridge.js
 * ------------------------------------------------------------
 * 桌宠在 127.0.0.1:17321 开了一个 WebSocket 小服务，这里主动连过去。
 * 收到指令就直接复用 background 里已有的「驱动当前标签页」那套，
 * 不在这一层重新实现答题。
 *
 * 指令：solve = 一键解题 / start = 重新读题并作答 / panel = 开合面板
 * ============================================================ */
(function () {
  const PORT = 17321;
  const SNAPSHOT_MS = 6000;
  const RECONNECT_MIN = 3000;
  const RECONNECT_MAX = 30000;

  let ws = null;
  let wait = RECONNECT_MIN;
  let snapTimer = null;
  let lastPage = '';

  function log() {
    try { console.log.apply(console, ['[bridge]'].concat([].slice.call(arguments))); } catch (e) {}
  }

  async function token() {
    try {
      const v = await chrome.storage.local.get({ bridgeToken: '' });
      return String(v.bridgeToken || '');
    } catch (e) {
      return '';
    }
  }

  /* 把一条消息发给当前标签页里的 content script */
  async function toActiveTab(type) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) return { ok: false, error: 'no-tab' };
    try {
      const resp = await chrome.tabs.sendMessage(tab.id, { type });
      return { ok: true, data: resp || null };
    } catch (e) {
      // 这个页面没有 content script（chrome:// 之类），不是错误
      return { ok: false, error: 'no-content-script' };
    }
  }

  async function snapshot() {
    if (!ws || ws.readyState !== 1) return;
    const r = await toActiveTab('QC_PAGE_INFO');
    if (!r.ok) {
      send({ t: 'page', page: { url: '', title: '', quiz: null } });
      lastPage = '';
      return;
    }
    const page = r.data || {};
    const sig = [page.url, page.title, page.quiz && page.quiz.count].join('|');
    send({ t: 'page', page });
    lastPage = sig;
  }

  function send(obj) {
    if (!ws || ws.readyState !== 1) return;
    try { ws.send(JSON.stringify(obj)); } catch (e) {}
  }

  async function onCmd(msg) {
    const action = String(msg.action || '');
    let r;
    if (action === 'solve') r = await toActiveTab('QC_ONEKEY');
    else if (action === 'start') r = await toActiveTab('QC_START');
    else if (action === 'panel') r = await toActiveTab('QC_TOGGLE_PANEL');
    else if (action === 'ping') r = { ok: true, data: { pong: Date.now() } };
    else r = { ok: false, error: 'unknown-action' };

    send({ t: 'res', id: msg.id, ok: r.ok, data: r.data || null, error: r.error || null });

    // 答完立刻刷新一次页面快照，桌宠那边能马上看到题数
    setTimeout(snapshot, 800);
  }

  function scheduleSnapshot() {
    if (snapTimer) clearInterval(snapTimer);
    snapTimer = setInterval(snapshot, SNAPSHOT_MS);
  }

  async function connect() {
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;

    let sock;
    try {
      sock = new WebSocket('ws://127.0.0.1:' + PORT);
    } catch (e) {
      retry();
      return;
    }
    ws = sock;

    sock.onopen = async () => {
      wait = RECONNECT_MIN;
      send({ t: 'hello', v: 1, browser: 'chromium', token: await token() });
      scheduleSnapshot();
      snapshot();
      log('connected');
    };

    sock.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(String(ev.data)); } catch (e) { return; }
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'deny') { log('denied:', msg.reason); try { sock.close(); } catch (e) {} return; }
      if (msg.t === 'cmd') onCmd(msg);
    };

    sock.onclose = () => {
      if (snapTimer) { clearInterval(snapTimer); snapTimer = null; }
      ws = null;
      retry();
    };

    sock.onerror = () => {
      try { sock.close(); } catch (e) {}
    };
  }

  function retry() {
    setTimeout(connect, wait);
    wait = Math.min(RECONNECT_MAX, Math.round(wait * 1.6));
  }

  // service worker 每次被唤醒都跑一遍；已经连着就直接返回
  connect();

  // 切标签 / 页面加载完，立刻补一次快照
  try {
    chrome.tabs.onActivated.addListener(() => { setTimeout(snapshot, 300); });
    chrome.tabs.onUpdated.addListener((id, info) => {
      if (info.status === 'complete') setTimeout(snapshot, 500);
    });
  } catch (e) {}
})();
