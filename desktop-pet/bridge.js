/* ============================================================
 * 浏览器桥（主进程）
 * ------------------------------------------------------------
 * 桌宠在 127.0.0.1 上开一个 WebSocket 小服务，浏览器扩展的
 * background 主动连过来。桌宠只说「做什么」，具体动作由扩展
 * 里已有的消息分发执行（QC_ONEKEY / QC_START / QC_TOGGLE_PANEL）。
 *
 * 这里不含任何答题逻辑，只做搬运：
 *   pet  ──cmd{action}──▶  extension  ──chrome.tabs.sendMessage──▶  页面
 *   pet  ◀──res{ok,data}──  extension
 * ============================================================ */
const { WebSocketServer } = require('ws');
const { EventEmitter } = require('events');

const DEFAULT_PORT = 17321;
const HEARTBEAT_MS = 20000;   // 扩展的 service worker 会休眠，靠它保活
const CMD_TIMEOUT = 30000;    // 答题要调模型，给足时间

class Bridge extends EventEmitter {
  constructor() {
    super();
    this.wss = null;
    this.clients = new Set();
    this.seq = 0;
    this.pending = new Map();
    this.page = null;         // 扩展上报的当前页面
    this.port = 0;
    this.token = '';
    this.hb = null;
  }

  get connected() {
    return this.clients.size > 0;
  }

  status() {
    return {
      connected: this.connected,
      port: this.port,
      page: this.page,
      clients: this.clients.size
    };
  }

  start(port = DEFAULT_PORT, token = '') {
    if (this.wss) return this.status();
    this.token = String(token || '');

    try {
      this.wss = new WebSocketServer({
        host: '127.0.0.1',
        port,
        // 只认本机；不校验 Origin 是因为扩展的 service worker 不一定带
        perMessageDeflate: false
      });
    } catch (e) {
      this.emit('error', e);
      return this.status();
    }

    this.wss.on('listening', () => {
      this.port = this.wss.address().port;
      this.emit('status', this.status());
    });
    this.wss.on('error', (e) => this.emit('error', e));
    this.wss.on('connection', (ws, req) => this._onConn(ws, req));

    if (this.hb) clearInterval(this.hb);
    this.hb = setInterval(() => this._beat(), HEARTBEAT_MS);
    return this.status();
  }

  stop() {
    if (this.hb) { clearInterval(this.hb); this.hb = null; }
    for (const ws of this.clients) {
      try { ws.close(); } catch (e) {}
    }
    this.clients.clear();
    if (this.wss) {
      try { this.wss.close(); } catch (e) {}
      this.wss = null;
    }
    this.port = 0;
  }

  _onConn(ws, req) {
    ws._qcAlive = true;
    ws._qcHello = false;
    ws.on('pong', () => { ws._qcAlive = true; });

    ws.on('message', (buf) => {
      let msg;
      try { msg = JSON.parse(String(buf)); } catch (e) { return; }
      if (!msg || typeof msg !== 'object') return;

      if (msg.t === 'hello') {
        if (this.token && String(msg.token || '') !== this.token) {
          try { ws.send(JSON.stringify({ t: 'deny', reason: 'bad-token' })); } catch (e) {}
          try { ws.close(); } catch (e) {}
          return;
        }
        ws._qcHello = true;
        ws._qcBrowser = String(msg.browser || '').slice(0, 24);
        this.clients.add(ws);
        try { ws.send(JSON.stringify({ t: 'welcome', v: 1 })); } catch (e) {}
        this.emit('status', this.status());
        return;
      }

      if (!ws._qcHello) return;   // 没握手的一律不理

      if (msg.t === 'page') {
        const p = msg.page && typeof msg.page === 'object' ? msg.page : null;
        if (!p) return;
        this.page = {
          url: String(p.url || '').slice(0, 500),
          title: String(p.title || '').slice(0, 200),
          v: String(p.v || '').slice(0, 20),
          quiz: p.quiz && typeof p.quiz === 'object'
            ? {
                count: Number(p.quiz.count) || 0,
                current: Number(p.quiz.current) || 0,
                done: Number(p.quiz.done) || 0
              }
            : null,
          // 扩展里实际生效的答题开关：设置页打开时照着它显示
          cfg: p.cfg && typeof p.cfg === 'object'
            ? {
                autoFill: p.cfg.autoFill !== false,
                autoPage: !!p.cfg.autoPage,
                pageLimit: Number(p.cfg.pageLimit) || 30,
                hideWithBridge: p.cfg.hideWithBridge !== false,
                showFab: p.cfg.showFab !== false
              }
            : null,
          at: Date.now()
        };
        this.emit('page', this.page);
        this.emit('status', this.status());
        return;
      }

      /* 页面答完 / 出错：网页机器人藏起来时靠它给桌宠报信 */
      if (msg.t === 'result') {
        const r = msg.result && typeof msg.result === 'object' ? msg.result : null;
        if (!r) return;
        this.emit('result', r);
        return;
      }

      if (msg.t === 'res') {
        const id = String(msg.id || '');
        const p = this.pending.get(id);
        if (!p) return;
        this.pending.delete(id);
        clearTimeout(p.timer);
        p.resolve({ ok: !!msg.ok, data: msg.data, error: msg.error });
        return;
      }
    });

    const drop = () => {
      if (ws._qcHello) {
        this.clients.delete(ws);
        this.emit('status', this.status());
      }
    };
    ws.on('close', drop);
    ws.on('error', drop);
  }

  _beat() {
    for (const ws of this.clients) {
      if (ws._qcAlive === false) {
        try { ws.terminate(); } catch (e) {}
        this.clients.delete(ws);
        this.emit('status', this.status());
        continue;
      }
      ws._qcAlive = false;
      try { ws.ping(); } catch (e) {}
    }
  }

  /* 给扩展发一条指令，等它回结果 */
  send(action, arg, timeout = CMD_TIMEOUT) {
    const ws = [...this.clients].pop();   // 最近连上的那个
    if (!ws) return Promise.resolve({ ok: false, error: 'offline' });

    const id = 'c' + (++this.seq);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve({ ok: false, error: 'timeout' });
      }, timeout);
      this.pending.set(id, { resolve, timer });
      try {
        ws.send(JSON.stringify({ t: 'cmd', id, action, arg: arg || null }));
      } catch (e) {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve({ ok: false, error: 'send-failed' });
      }
    });
  }
}

module.exports = { Bridge, DEFAULT_PORT };
