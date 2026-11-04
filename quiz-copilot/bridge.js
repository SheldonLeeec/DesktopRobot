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
  let connected = false;

  function log() {
    try { console.log.apply(console, ['[bridge]'].concat([].slice.call(arguments))); } catch (e) {}
  }

  /* 桌宠在不在，直接决定网页里要不要显示小机器人。
     每次连上/断开都广播一遍，已经打开的标签页不用刷新就能跟着变。 */
  async function broadcast(on) {
    try {
      const tabs = await chrome.tabs.query({});
      for (const t of tabs) {
        if (!t || !t.id) continue;
        chrome.tabs.sendMessage(t.id, { type: 'QC_BRIDGE', on: !!on }).catch(() => {});
      }
    } catch (e) {}
  }

  function setConnected(on) {
    const next = !!on;
    if (connected === next) return;
    connected = next;
    broadcast(next);
  }

  async function token() {
    try {
      const v = await chrome.storage.local.get({ bridgeToken: '' });
      return String(v.bridgeToken || '');
    } catch (e) {
      return '';
    }
  }

  /* 页面正在跳转时 content script 会短暂消失（D2L 每翻一页整页重载）。
     这种「接不上」不该当成真的没有脚本：等它加载完再试两次。 */
  function waitTabReady(tabId, ms) {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        try { chrome.tabs.onUpdated.removeListener(onUpd); } catch (e) {}
        resolve();
      };
      const onUpd = (id, info) => {
        if (id === tabId && info && info.status === 'complete') finish();
      };
      try { chrome.tabs.onUpdated.addListener(onUpd); } catch (e) {}
      setTimeout(finish, ms || 1500);
    });
  }

  /* 标签页在扩展装好/重载之前就打不开了，或者脚本启动时崩了，
     里面就不会有 content script。这时按需把脚本注进去，别直接报「进不去」。 */
  function contentFiles() {
    try {
      const m = chrome.runtime.getManifest();
      const cs = (m.content_scripts || [])[0];
      return (cs && cs.js) || [];
    } catch (e) {
      return [];
    }
  }

  async function injectInto(tabId, allFrames, frameId) {
    const files = contentFiles();
    if (!files.length) return false;
    const target = allFrames
      ? { tabId: tabId, allFrames: true }
      : (frameId != null ? { tabId: tabId, frameIds: [frameId] } : { tabId: tabId });
    try {
      await chrome.scripting.executeScript({ target: target, files: files });
      return true;
    } catch (e) {
      return false;
    }
  }

  /* 题目可能在跨域 iframe 里：顶层永远是 0 题，得问每个 frame 自己要。
     返回题目最多的那个 frameId（0 是顶层）。 */
  const frameOfTab = new Map();
  async function pickFrame(tab) {
    try {
      const rs = await chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        world: 'ISOLATED',
        func: () => {
          try {
            if (!window.__QC || !window.__QC.extractAll) return -1;
            return window.__QC.extractAll().length;
          } catch (e) {
            return -2;
          }
        }
      });
      let best = null;
      for (const r of rs || []) {
        const n = Number(r.result);
        if (n > 0 && (!best || n > best.n)) {
          best = { frameId: r.frameId == null ? 0 : r.frameId, n: n };
        }
      }
      return best;
    } catch (e) {
      return null;
    }
  }

  const NO_RECEIVER = /Receiving end does not exist|Could not establish connection/i;

  /* 注入失败过的标签页，半分钟内别再试（chrome:// 这种永远注入不进去） */
  const badInject = new Map();
  const BAD_TTL = 30000;

  async function sendToTab(tab, type, frameId, arg) {
    let injected = false;
    const opts = frameId == null ? {} : { frameId: frameId };
    const msg = arg && typeof arg === 'object' ? Object.assign({ type: type }, arg) : { type: type };
    for (let i = 0; i < 4; i++) {
      try {
        const resp = await chrome.tabs.sendMessage(tab.id, msg, opts);
        return { ok: true, data: resp || null };
      } catch (e) {
        const why = String((e && e.message) || e);
        const noReceiver = NO_RECEIVER.test(why);

        // 真的没有接收方：先补注入一次（页面可能是扩展之前打开的）
        if (noReceiver && !injected) {
          injected = true;
          const recent = badInject.get(tab.id);
          if (!(recent && Date.now() - recent < BAD_TTL)) {
            const ok = await injectInto(tab.id, false, frameId);
            if (ok) {
              badInject.delete(tab.id);
              await new Promise((r) => setTimeout(r, 450));
              continue;
            }
            badInject.set(tab.id, Date.now());
          }
        }
        // 注入过了还是接不上：说明这页跑不了脚本，同样先记下，别每 6 秒试一次
        if (noReceiver && injected) badInject.set(tab.id, Date.now());
        if (i >= 3) break;
        // 页面正在跳转就等它加载完，否则小睡一下再试
        if (i === 0 && tab.status === 'loading') await waitTabReady(tab.id, 1500);
        else await new Promise((r) => setTimeout(r, 350 + i * 350));
      }
    }
    return { ok: false, error: 'no-content-script' };
  }

  /* 截图答题：视觉模型由 background 注入，桥只负责「滚 → 截 → 发」 */
  let visionHook = null;
  function setVision(fn) {
    visionHook = typeof fn === 'function' ? fn : null;
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function shotModeOn() {
    try {
      const v = await chrome.storage.sync.get({ shotMode: false });
      return !!v.shotMode;
    } catch (e) {
      return false;
    }
  }

  /* 一页一页往下滚着截，最多 5 张；相邻两张留 14% 重叠，别把题切两半 */
  async function captureShots(tab, frameId) {
    const shots = [];
    let prep = null;
    try {
      const r = await sendToTab(tab, 'QC_SHOT_PREP', frameId);
      prep = (r.ok && r.data) || null;
      const vh = Math.max(240, Number(prep && prep.vh) || 0);
      const maxY = Math.max(0, Number(prep && prep.max) || 0);
      const step = Math.max(160, Math.round(vh * 0.86));
      const count = Math.min(5, Math.max(1, Math.ceil((maxY + vh) / step)));

      for (let i = 0; i < count; i++) {
        const y = Math.min(maxY, i * step);
        await sendToTab(tab, 'QC_SHOT_SCROLL', frameId, { y: y });
        await sleep(280);
        let url = '';
        try {
          url = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 72 });
        } catch (e) {
          url = '';
        }
        if (url) shots.push(url);
      }
    } finally {
      await sendToTab(tab, 'QC_SHOT_DONE', frameId);
    }
    return shots;
  }

  async function runShot(tab) {
    const frameId = frameOfTab.get(tab.id);
    const shots = await captureShots(tab, frameId);
    if (!shots.length) throw new Error('截不到画面：窗口可能被最小化，或浏览器不允许截图');
    if (!visionHook) throw new Error('截图通道没接好，去扩展页点一下 ↻ 重载扩展');
    const r = await visionHook(shots, '');
    const text = String((r && r.text) || '').trim();
    if (!text) throw new Error('视觉模型返回了空内容');
    return text;
  }

  async function runShotFlow(tab) {
    try {
      const text = await runShot(tab);
      // 面板里也留一份，点「详情」能看全文
      try { await sendToTab(tab, 'QC_SHOT_ANSWER', frameOfTab.get(tab.id), { text: text }); } catch (e) {}
      report({ ok: true, shot: true, text: text });
    } catch (e) {
      report({ ok: false, shot: true, reason: 'shot', error: String((e && e.message) || e) });
    }
  }

  /* 把一条消息发给当前标签页里的 content script */
  async function toActiveTab(type) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) return { ok: false, error: 'no-tab' };
    return sendToTab(tab, type);
  }

  async function activeTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab && tab.id ? tab : null;
  }

  /* 答题前先分工：顶层有题就发顶层；顶层 0 题但某个 iframe 里有题，
     就把脚本注进去、指令直接发给那个 frame（跨域框只能这样碰到）。 */
  async function solveInTab(tab, type) {
    const c = await sendToTab(tab, 'QC_COUNT');
    if (c.ok && c.data && Number(c.data.n) > 0) {
      frameOfTab.delete(tab.id);
      return sendToTab(tab, type);
    }

    const injected = await injectInto(tab.id, true);
    if (injected) {
      // 子框架要读完 storage 才知道 autoFill 开没开，等一小会儿再发指令
      await new Promise((r) => setTimeout(r, 260));
      const best = await pickFrame(tab);
      if (best) {
        frameOfTab.set(tab.id, best.frameId);
        return sendToTab(tab, type, best.frameId);
      }
    }
    return sendToTab(tab, type);
  }

  async function snapshot() {
    if (!ws || ws.readyState !== 1) return;
    const r = await toActiveTab('QC_PAGE_INFO');
    if (!r.ok) {
      // 页面正在跳转时接不上很正常，别把上一次的题目信息清空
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

  /* 桌宠是设置的中心：它把答题相关的开关推过来，这里落到 storage，
     content script 自己的 onChanged 会接住，不用额外通知 */
  async function applyConfig(arg) {
    const a = arg && typeof arg === 'object' ? arg : {};
    const patch = {};
    if ('autoFill' in a) patch.autoFill = !!a.autoFill;
    if ('autoPage' in a) patch.autoPage = !!a.autoPage;
    if ('pageLimit' in a) patch.pageLimit = Math.max(1, Math.min(200, Math.round(Number(a.pageLimit) || 30)));
    if ('hideWithBridge' in a) patch.hideWithBridge = a.hideWithBridge !== false;
    if ('showFab' in a) patch.showFab = a.showFab !== false;
    // 截图答题：视觉模型可以跟上面的文本模型完全不是一家
    if ('shotMode' in a) patch.shotMode = !!a.shotMode;
    if ('visionModel' in a) patch.visionModel = String(a.visionModel || '').slice(0, 80);
    if ('visionBaseUrl' in a) patch.visionBaseUrl = String(a.visionBaseUrl || '').slice(0, 200);
    if ('visionApiKey' in a) patch.visionApiKey = String(a.visionApiKey || '').slice(0, 200);

    // 和设置页同样的联动：翻页必须填；不填就不翻页
    if (patch.autoPage) patch.autoFill = true;
    if (patch.autoFill === false) patch.autoPage = false;

    try {
      await chrome.storage.sync.set(patch);
      return { ok: true, data: patch };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  }

  /* 桌宠点「详情」：把浏览器叫到前台，再只开不合地打开面板 */
  async function openPanelAndFocus() {
    const tab = await activeTab();
    if (!tab) return { ok: false, error: 'no-tab' };
    try { await chrome.tabs.update(tab.id, { active: true }); } catch (e) {}
    try { if (tab.windowId) await chrome.windows.update(tab.windowId, { focused: true }); } catch (e) {}
    // 题目在 iframe 里的话，面板也在那个框里
    return sendToTab(tab, 'QC_OPEN_PANEL', frameOfTab.get(tab.id));
  }

  async function onCmd(msg) {
    const action = String(msg.action || '');
    let r;
    if (action === 'solve' || action === 'start') {
      const tab = await activeTab();
      if (!tab) {
        r = { ok: false, error: 'no-tab' };
      } else if (await shotModeOn()) {
        /* 截图要滚页面、调视觉模型，十几秒起步：先回话，结果走 QC_RESULT */
        r = { ok: true, data: { shot: true } };
        runShotFlow(tab);
      } else {
        r = await solveInTab(tab, action === 'solve' ? 'QC_ONEKEY' : 'QC_START');
      }
    }
    else if (action === 'panel') {
      const tab = await activeTab();
      r = tab
        ? await sendToTab(tab, 'QC_TOGGLE_PANEL', frameOfTab.get(tab.id))
        : { ok: false, error: 'no-tab' };
    }
    else if (action === 'panel-open') r = await openPanelAndFocus();
    else if (action === 'config') r = await applyConfig(msg.arg);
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
      setConnected(true);
      // 补发断线期间攒下的答题结果（hello 先走）
      while (pendingReports.length) {
        try { sock.send(JSON.stringify(pendingReports.shift())); } catch (e) { break; }
      }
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
      setConnected(false);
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

  /* 给 background 用：页面里答完了、出错了，顺路捎给桌宠。
     网页机器人被藏起来时，这是唯一能告诉用户「做完了」的通道。 */
  const pendingReports = [];

  function report(result) {
    const payload = { t: 'result', result: result || null };
    if (ws && ws.readyState === 1) {
      try { ws.send(JSON.stringify(payload)); } catch (e) {}
      // 最终结果出来就补一次页面快照，桌宠的设置页/兜底逻辑能马上看到 done
      if (result && !result.stage) setTimeout(snapshot, 400);
      return;
    }
    // service worker 刚醒 / 正在重连：先排队，连上后补发，别把「做完了」弄丢
    pendingReports.push(payload);
    if (pendingReports.length > 20) pendingReports.shift();
    connect();
  }

  try {
    self.QCBridge = { connected: () => connected, report: report, setVision: setVision };
  } catch (e) {}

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
