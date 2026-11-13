/* ============================================================
 * 文本信箱：中继连接、AUTH、发布、订阅、退避
 * ------------------------------------------------------------
 * 每个中继一条 WebSocket，状态机：
 *   disconnected → connecting → authenticating → ready → backoff
 * 发布收集每个中继的 OK；至少 1 个 true 算成功，0 个进 outbox（调用方）。
 * 订阅只做「发 REQ、收 EVENT、等 EOSE」，补扫逻辑在 S6。
 *
 * 不依赖 SimplePool：AUTH 的 challenge/重试要自己控制，
 * 池子把这些藏起来反而不好测。WebSocketImpl 可注入，测试用 ws。
 * ============================================================ */
'use strict';

const { verifyEvent } = require('./peer-mail-vendor');

const STATE = Object.freeze({
  OFF: 'off',
  CONNECTING: 'connecting',
  AUTHING: 'authenticating',
  READY: 'ready',
  BACKOFF: 'backoff'
});

const DEFAULTS = Object.freeze({
  connectMs: 6000,
  okMs: 10000,
  eoseMs: 8000,
  authMs: 8000,
  maxBackoff: 30000,
  minBackoff: 1000
});

function fail(reason, detail) {
  const e = new Error(reason);
  e.code = 'QC_TRANSPORT';
  e.reason = reason;
  if (detail !== undefined) e.detail = detail;
  return e;
}

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

function jitter(ms) {
  return Math.floor(ms * (0.5 + Math.random() * 0.5));
}

class RelayLink {
  constructor(cfg) {
    this.url = cfg.url;
    this.box = cfg.box;
    this.signEvent = cfg.signEvent;
    this.log = cfg.log || (() => {});
    /* 优先用注入的实现（主进程传 ws，测试也传 ws）；
       Node 22 起有全局 WebSocket，没注入时兜底用它。
       两样都没有就明确报错，不要静默失败成「连不上」。 */
    this.WS = cfg.WebSocketImpl || (typeof WebSocket !== 'undefined' ? WebSocket : null);
    this.opts = Object.assign({}, DEFAULTS, cfg.opts || {});
    this.ws = null;
    this.state = STATE.OFF;
    this.authed = false;
    this.challenge = '';
    this.tries = 0;
    this.closed = false;
    this.reconnectTimer = 0;
    this.pending = new Map();   // eventId -> {resolve, timer}
    this.subs = new Map();      // subId -> {onEvent, onEose, timer}
    /* 长期订阅：EOSE 之后不关，重连后自动重发 REQ。
       和 query 的区别是「有没有终点」——query 收到 EOSE 就 CLOSE，
       长期订阅必须留着，否则在线推送永远收不到。 */
    this.liveSubs = new Map();  // subId -> {filter, onEvent}
    this.onEvent = cfg.onEvent || (() => {});
    this.onStatus = cfg.onStatus || (() => {});
    this._connectWaiters = [];
    this._connecting = null;   // 正在建立的连接：并发 connect 复用同一个，避免开两条
  }

  /* 事件绑定兼容两种 WebSocket：
     - `ws` 包：ws.on('open', fn)
     - 浏览器 / Node 22 全局 WebSocket：ws.addEventListener('open', fn)
     之前只写了前者，主进程一旦不注入 ws 就会在 new 之后立刻抛 TypeError，
     表现为「连不上」，而且错误里看不出原因。 */
  _listen(ws, name, fn) {
    if (ws && typeof ws.on === 'function') { ws.on(name, fn); return; }
    if (ws && typeof ws.addEventListener === 'function') { ws.addEventListener(name, fn); }
  }

  _setState(s) {
    if (this.state === s) return;
    this.state = s;
    try { this.onStatus({ url: this.url, state: s, authed: this.authed }); } catch (_) {}
  }

  connect() {
    if (this.closed) return Promise.reject(fail('closed'));
    /* 已经可用（或正在认证）就别再开一条。
       以前只判 READY/AUTHING，CONNECTING 时会开第二条：
       两条 socket 各绑一份 _onMessage，this.ws 只指向后一条，
       前一条的 OK 就永远对不上 pending，表现为「发布超时」。 */
    if (this.ws && this.ws.readyState === 1 &&
        (this.state === STATE.READY || this.state === STATE.AUTHING || this.state === STATE.CONNECTING)) {
      return Promise.resolve();
    }
    if (this._connecting) return this._connecting;
    this._connecting = new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { this.ws && this.ws.close(); } catch (_) {}
        reject(fail('connect-timeout'));
      }, this.opts.connectMs);

      if (!this.WS) {
        clearTimeout(timer);
        settled = true;
        reject(fail('no-websocket'));
        return;
      }
      let ws;
      try {
        ws = new this.WS(this.url);
      } catch (e) {
        clearTimeout(timer);
        settled = true;
        reject(fail('connect'));
        return;
      }
      this.ws = ws;
      this._setState(STATE.CONNECTING);

      const done = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) reject(err); else resolve();
      };

      this._listen(ws, 'open', () => {
        this.tries = 0;
        /* 打开就算可用：需要 AUTH 的中继会在收到 AUTH 帧时把状态改成 AUTHING。
           以前这里停在 CONNECTING，会让上层误以为还没连上。 */
        this._setState(STATE.READY);
        /* 重连后服务器不认识旧 subId，必须重新 REQ；
           否则「连上了但收不到」——最难查的一类 bug。 */
        this._resubscribeLive();
        done();
      });
      this._listen(ws, 'message', (buf) => this._onMessage(buf));
      this._listen(ws, 'close', () => {
        this.ws = null;
        this.authed = false;
        if (this.closed) return;
        this._failPending(fail('disconnected'));
        this._setState(STATE.BACKOFF);
        this._scheduleReconnect();
      });
      this._listen(ws, 'error', () => {});
    });
    /* 解析或拒绝后清掉，下次断线重连能重新建 */
    const p = this._connecting;
    p.then(() => { if (this._connecting === p) this._connecting = null; },
           () => { if (this._connecting === p) this._connecting = null; });
    return p;
  }

  _scheduleReconnect() {
    if (this.closed) return;
    this.tries++;
    const base = Math.min(this.opts.maxBackoff, this.opts.minBackoff * Math.pow(2, this.tries - 1));
    const wait = jitter(base);
    this.log('[mail] reconnect in ' + wait + 'ms ' + this.url);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = 0;
      if (this.closed) return;
      this.connect().catch(() => {});
    }, wait);
    /* 不拖住进程退出：主进程还要跑别的定时器，测试也不会挂住 */
    if (this.reconnectTimer.unref) this.reconnectTimer.unref();
  }

  _failPending(err) {
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.resolve({ ok: false, reason: err.reason || 'disconnected' });
    }
    this.pending.clear();
    for (const [, s] of this.subs) {
      clearTimeout(s.timer);
      try { s.onEose({ incomplete: true }); } catch (_) {}
    }
    this.subs.clear();
  }

  _send(msg) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    try {
      this.ws.send(JSON.stringify(msg));
      return true;
    } catch (_) {
      return false;
    }
  }

  _onMessage(raw) {
    /* 两种实现的回调参数不同：
       `ws` 包给 Buffer / ArrayBuffer；浏览器与 Node 全局 WebSocket 给 MessageEvent。
       以前直接 String(buf)，MessageEvent 会变成 "[object MessageEvent]"，JSON 解析失败被静默吞掉，
       表现为「发得出去、收不到 OK」。 */
    let data = raw;
    if (data && typeof data === 'object' && 'data' in data && !ArrayBuffer.isView(data)) data = data.data;
    if (data instanceof ArrayBuffer) data = Buffer.from(data);
    else if (ArrayBuffer.isView(data)) data = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    let msg;
    try { msg = JSON.parse(String(data)); } catch (_) { return; }
    if (!Array.isArray(msg) || !msg.length) return;
    const type = msg[0];

    if (type === 'AUTH') {
      this.challenge = String(msg[1] || '');
      this._authenticate().catch(() => {});
      return;
    }

    if (type === 'OK') {
      const id = String(msg[1] || '');
      const ok = msg[2] === true;
      const info = String(msg[3] || '');
      const p = this.pending.get(id);
      if (p) {
        clearTimeout(p.timer);
        this.pending.delete(id);
        p.resolve({ ok, reason: ok ? '' : (info || 'rejected') });
      }
      return;
    }

    if (type === 'EVENT') {
      const subId = String(msg[1] || '');
      const ev = msg[2];
      if (!ev) return;
      const s = this.subs.get(subId);
      if (s) { try { s.onEvent(ev); } catch (_) {} return; }
      const live = this.liveSubs.get(subId);
      if (live) { try { live.onEvent(ev); } catch (_) {} }
      return;
    }

    if (type === 'EOSE') {
      const subId = String(msg[1] || '');
      /* 长期订阅：EOSE 只代表「历史补完了」，连接继续留着 */
      if (this.liveSubs.has(subId)) return;
      const s = this.subs.get(subId);
      if (s) {
        clearTimeout(s.timer);
        this.subs.delete(subId);
        try { s.onEose({ incomplete: false }); } catch (_) {}
      }
      return;
    }

    if (type === 'CLOSED') {
      const subId = String(msg[1] || '');
      const s = this.subs.get(subId);
      if (s) {
        clearTimeout(s.timer);
        this.subs.delete(subId);
        try { s.onEose({ incomplete: true, reason: String(msg[2] || '') }); } catch (_) {}
      }
      return;
    }
  }

  async _authenticate() {
    if (!this.challenge) return;
    this._setState(STATE.AUTHING);
    const ev = this.signEvent({
      kind: 22242,
      created_at: nowSec(),
      tags: [['relay', this.url], ['challenge', this.challenge]],
      content: ''
    });
    const r = await new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(ev.id);
        resolve({ ok: false, reason: 'auth-timeout' });
      }, this.opts.authMs);
      this.pending.set(ev.id, { resolve, timer });
      if (!this._send(['AUTH', ev])) {
        clearTimeout(timer);
        this.pending.delete(ev.id);
        resolve({ ok: false, reason: 'send' });
      }
    });
    if (r.ok) {
      this.authed = true;
      this._setState(STATE.READY);
    } else {
      this._setState(STATE.CONNECTING);
    }
    return r;
  }

  async publish(event, retried) {
    try {
      await this.connect();
    } catch (e) {
      return { ok: false, reason: (e && e.reason) || 'connect' };
    }
    const r = await new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(event.id);
        resolve({ ok: false, reason: 'ok-timeout' });
      }, this.opts.okMs);
      this.pending.set(event.id, { resolve, timer });
      if (!this._send(['EVENT', event])) {
        clearTimeout(timer);
        this.pending.delete(event.id);
        resolve({ ok: false, reason: 'send' });
      }
    });
    if (!r.ok && r.reason === 'auth-required' && !retried) {
      const a = await this._authenticate();
      if (a.ok) return this.publish(event, true);
    }
    return r;
  }

  /* 长期订阅：EOSE 不关，断线重连后自动重发。返回 close()。 */
  subscribeLive(filter, onEvent) {
    const subId = 'qcl-' + Math.random().toString(36).slice(2, 10);
    this.liveSubs.set(subId, { filter, onEvent });
    if (this.ws && this.ws.readyState === 1) this._send(['REQ', subId, filter]);
    return () => {
      if (!this.liveSubs.has(subId)) return;
      this.liveSubs.delete(subId);
      if (this.ws && this.ws.readyState === 1) this._send(['CLOSE', subId]);
    };
  }

  _resubscribeLive() {
    for (const [subId, live] of this.liveSubs) {
      this._send(['REQ', subId, live.filter]);
    }
  }

  async query(filter, opts) {
    const o = opts || {};
    try {
      await this.connect();
    } catch (e) {
      return { events: [], eose: false, incomplete: true, reason: (e && e.reason) || 'connect' };
    }
    const subId = 'qc-' + Math.random().toString(36).slice(2, 10);
    const events = [];
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.subs.delete(subId);
        this._send(['CLOSE', subId]);
        resolve({ events, eose: false, incomplete: true, reason: 'eose-timeout' });
      }, Number(o.timeout) || this.opts.eoseMs);
      this.subs.set(subId, {
        onEvent: (ev) => {
          try { if (verifyEvent(ev)) events.push(ev); } catch (_) {}
        },
        onEose: (meta) => {
          clearTimeout(timer);
          this._send(['CLOSE', subId]);
          resolve({ events, eose: true, incomplete: !!meta.incomplete, reason: meta.reason });
        },
        timer
      });
      if (!this._send(['REQ', subId, filter])) {
        clearTimeout(timer);
        this.subs.delete(subId);
        resolve({ events: [], eose: false, incomplete: true, reason: 'send' });
      }
    });
  }

  close() {
    this.closed = true;
    this.liveSubs.clear();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = 0;
    }
    this._failPending(fail('closed'));
    try { if (this.ws) this.ws.close(); } catch (_) {}
    this.ws = null;
    this._setState(STATE.OFF);
  }
}

class MailTransport {
  constructor(cfg) {
    const o = cfg || {};
    this.box = o.box;
    if (!this.box || !this.box.priv) throw fail('no-box');
    this.signEvent = o.signEvent;
    if (typeof this.signEvent !== 'function') throw fail('no-signer');
    this.links = (o.relays || []).map((url) => new RelayLink({
      url,
      box: this.box,
      signEvent: this.signEvent,
      WebSocketImpl: o.WebSocketImpl,
      opts: o.opts,
      log: o.log,
      onStatus: (s) => { try { this.emit('status', s); } catch (_) {} }
    }));
    this.seen = new Set();
    this.handlers = { event: [], status: [] };
    this.clock = o.clock || { now: () => Date.now() };
  }

  on(type, cb) {
    if (this.handlers[type]) this.handlers[type].push(cb);
    return this;
  }

  emit(type, payload) {
    for (const cb of this.handlers[type] || []) {
      try { cb(payload); } catch (_) {}
    }
  }

  status() {
    return this.links.map((l) => ({ url: l.url, state: l.state, authed: l.authed }));
  }

  async start() {
    await Promise.all(this.links.map((l) => l.connect().catch(() => {})));
    return this.status();
  }

  async stop() {
    for (const l of this.links) l.close();
  }

  /* 发布到所有中继；至少 1 个 OK 算成功。调用方按 acked=0 进 outbox。 */
  async publish(event) {
    if (!event || typeof event.id !== 'string') throw fail('bad-event');
    if (!this.links.length) return { ok: false, acked: 0, errors: [{ reason: 'no-relay' }] };
    const results = await Promise.all(this.links.map((l) => l.publish(event)));
    const acked = results.filter((r) => r.ok).length;
    const errors = results
      .map((r, i) => (r.ok ? null : { url: this.links[i].url, reason: r.reason }))
      .filter(Boolean);
    return { ok: acked > 0, acked, total: this.links.length, errors };
  }

  /* 查询：合并所有中继的事件，按 id 去重，保留「是否完整」。
     不在这里判业务有效期——外层时间是随机的。 */
  /* 长期订阅：EOSE 不关，断线重连后自动重发。返回 close()。 */
  subscribeLive(filter, onEvent) {
    const subId = 'qcl-' + Math.random().toString(36).slice(2, 10);
    this.liveSubs.set(subId, { filter, onEvent });
    if (this.ws && this.ws.readyState === 1) this._send(['REQ', subId, filter]);
    return () => {
      if (!this.liveSubs.has(subId)) return;
      this.liveSubs.delete(subId);
      if (this.ws && this.ws.readyState === 1) this._send(['CLOSE', subId]);
    };
  }

  _resubscribeLive() {
    for (const [subId, live] of this.liveSubs) {
      this._send(['REQ', subId, live.filter]);
    }
  }

  async query(filter, opts) {
    if (!this.links.length) return { events: [], incomplete: true, reason: 'no-relay' };
    const parts = await Promise.all(this.links.map((l) => l.query(filter, opts)));
    const byId = new Map();
    let incomplete = false;
    for (const p of parts) {
      if (p.incomplete) incomplete = true;
      for (const ev of p.events) if (!byId.has(ev.id)) byId.set(ev.id, ev);
    }
    return { events: Array.from(byId.values()), incomplete };
  }

  /* 实时订阅：所有中继各开一条 REQ，收到的去重后抛给上层。
     返回 close()。 */
  subscribe(filter, onEvent) {
    const seen = this.seen;
    const dispatch = (ev) => {
      if (!ev || typeof ev.id !== 'string' || seen.has(ev.id)) return;
      seen.add(ev.id);
      try { onEvent(ev); } catch (_) {}
    };
    const closers = this.links.map((l) => l.subscribeLive(filter, dispatch));
    return () => { for (const c of closers) c(); };
  }
}

module.exports = { MailTransport, RelayLink, STATE, DEFAULTS };
