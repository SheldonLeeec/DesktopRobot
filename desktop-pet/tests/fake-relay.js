/* ============================================================
 * 本地假中继：只实现测试需要的 NIP-01 / NIP-42 子集
 * ------------------------------------------------------------
 * 支持：EVENT / REQ / EOSE / CLOSE / AUTH / OK / NOTICE
 * 可选：requireAuth（未认证拒绝）、dropRate（丢事件）、
 *       store（是否保留历史）、delay（延迟推送）
 * 不连外网，端口随机，测试结束 close()。
 * ============================================================ */
'use strict';

const { WebSocketServer } = require('ws');
const { verifyEvent, matchFilter } = require('nostr-tools');

function rnd() {
  return Math.random().toString(36).slice(2);
}

async function startRelay(opts) {
  const o = opts || {};
  const wss = new WebSocketServer({ port: o.port || 0, host: '127.0.0.1' });
  await new Promise((resolve, reject) => {
    wss.once('listening', resolve);
    wss.once('error', reject);
  });
  const events = [];
  const sockets = new Set();
  const stats = { connections: 0, events: 0, reqs: 0, auths: 0, rejected: 0, dropped: 0 };
  let requireAuth = o.requireAuth === true;
  let dropRate = Number(o.dropRate) || 0;
  let store = o.store !== false;

  function send(ws, msg) {
    try { ws.send(JSON.stringify(msg)); } catch (_) {}
  }

  function matches(ev, filter) {
    try { return matchFilter(filter, ev); } catch (_) { return false; }
  }

  wss.on('connection', (ws) => {
    stats.connections++;
    sockets.add(ws);
    const challenge = rnd() + rnd();
    ws._authed = !requireAuth;
    ws._challenge = challenge;
    ws._subs = new Map();

    // 要求认证的中继一上来就发 challenge
    if (requireAuth) send(ws, ['AUTH', challenge]);

    ws.on('message', (buf) => {
      let msg;
      try { msg = JSON.parse(String(buf)); } catch (_) { return; }
      if (!Array.isArray(msg) || !msg.length) return;
      const type = msg[0];

      if (type === 'AUTH') {
        const ev = msg[1] || {};
        stats.auths++;
        let ok = false;
        try {
          ok = verifyEvent(ev) && ev.kind === 22242 &&
            (ev.tags || []).some((t) => t[0] === 'challenge' && t[1] === challenge);
        } catch (_) { ok = false; }
        if (ok) ws._authed = true;
        else stats.rejected++;
        send(ws, ['OK', ev.id || '', ok, ok ? '' : 'auth failed']);
        return;
      }

      if (type === 'EVENT') {
        const ev = msg[1] || {};
        stats.events++;
        if (requireAuth && !ws._authed) {
          stats.rejected++;
          send(ws, ['OK', ev.id || '', false, 'auth-required']);
          send(ws, ['AUTH', challenge]);
          return;
        }
        let ok = false;
        try { ok = verifyEvent(ev); } catch (_) { ok = false; }
        if (!ok) {
          stats.rejected++;
          send(ws, ['OK', ev.id || '', false, 'invalid: signature']);
          return;
        }
        if (dropRate > 0 && Math.random() < dropRate) {
          stats.dropped++;
          // 假装没收到：不回 OK，让客户端走超时/重试
          return;
        }
        if (store && !events.some((x) => x.id === ev.id)) events.push(ev);
        send(ws, ['OK', ev.id, true, '']);
        // 推给匹配的订阅
        for (const other of sockets) {
          if (other.readyState !== 1 || !other._subs) continue;
          for (const [subId, filter] of other._subs) {
            if (matches(ev, filter)) send(other, ['EVENT', subId, ev]);
          }
        }
        return;
      }

      if (type === 'REQ') {
        const subId = msg[1];
        const filters = msg.slice(2);
        stats.reqs++;
        if (requireAuth && !ws._authed) {
          stats.rejected++;
          send(ws, ['CLOSED', subId, 'auth-required']);
          send(ws, ['AUTH', challenge]);
          return;
        }
        ws._subs.set(subId, filters[0] || {});
        if (store) {
          for (const ev of events) {
            if (filters.some((f) => matches(ev, f))) send(ws, ['EVENT', subId, ev]);
          }
        }
        send(ws, ['EOSE', subId]);
        return;
      }

      if (type === 'CLOSE') {
        ws._subs.delete(msg[1]);
        return;
      }
    });

    ws.on('close', () => {
      sockets.delete(ws);
    });
    ws.on('error', () => {});
  });

  return {
    wss,
    stats,
    events,
    get url() {
      return 'ws://127.0.0.1:' + wss.address().port;
    },
    get port() {
      return wss.address().port;
    },
    setRequireAuth(v) { requireAuth = !!v; },
    /* 模拟断线：所有连接立刻断开，客户端应自行重连并重发订阅 */
    dropAll() { for (const ws of sockets) { try { ws.terminate(); } catch (_) {} } sockets.clear(); },
    setDropRate(v) { dropRate = Number(v) || 0; },
    setStore(v) { store = !!v; },
    close() {
      for (const ws of sockets) { try { ws.terminate(); } catch (_) {} }
      sockets.clear();
      /* wss.close 在还有半开连接时可能不回调；加 1 秒兜底，
         否则单个测试挂住会拖死整个 node --test。 */
      return new Promise((resolve) => {
        let done = false;
        const finish = () => { if (!done) { done = true; resolve(); } };
        const timer = setTimeout(finish, 1000);
        if (timer.unref) timer.unref();
        try {
          wss.close(() => { clearTimeout(timer); finish(); });
        } catch (_) {
          clearTimeout(timer);
          finish();
        }
      });
    }
  };
}

module.exports = { startRelay };
