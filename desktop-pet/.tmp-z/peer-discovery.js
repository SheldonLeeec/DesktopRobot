/* ============================================================
 * 联机发现策略（纯逻辑）
 * ------------------------------------------------------------
 * 不碰 Electron、不碰 DOM、不开定时器，Node 和渲染层都能加载。
 * 这里只管三件事：
 *   - 默认中继列表（用户没填时用哪几个）
 *   - 房间发现慢时的重连排期（6/12/24 秒，最多 3 次）
 *   - hello 的重试时刻（2/5.5/10 秒）
 * 定时器和网络由 renderer/peer-net.js 负责。
 * ============================================================ */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(isNode ? require('./peer-proto') : (root.__QC && root.__QC.proto));
  if (isNode) module.exports = api;
  else (root.__QC = root.__QC || {}).discovery = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (P) {
  'use strict';

  /* 本机实测都在 2.2 秒内连上，且全部是 Trystero 默认 29 个的子集。
     satellite / rblb / agentry 与老客户端那 5 个重叠，升级前后仍能碰上。
     用户一旦在设置里填了自己的中继，就以用户的为准，不混用。 */
  const DEFAULT_RELAY_URLS = Object.freeze([
    'wss://nostr.chaima.info',
    'wss://cdn.satellite.earth',
    'wss://nostrcity-club.fly.dev',
    'wss://nostr.christiansass.de',
    'wss://nostr.rblb.it',
    'wss://relay.agentry.com'
  ]);

  const REJOIN_DELAYS = Object.freeze([6000, 12000, 24000]);
  const REJOIN_JITTER_MS = 600;
  /* onJoin 之后的绝对时刻，不是相对上一拍的间隔。 */
  const HELLO_RETRY_AT = Object.freeze([2000, 5500, 10000]);

  /* 和 peer-proto.parseRelayUrls 同规则；只在 proto 没加载时兜底。
     只收 ws/wss、去重、最多 6 条 —— 和 MAX_RELAYS 保持一致。 */
  function fallbackParse(text) {
    const out = [];
    const seen = new Set();
    const list = String(text == null ? '' : text).split(/[\s,;]+/);
    for (const raw of list) {
      const u = raw.trim();
      if (!u) continue;
      if (!/^wss?:\/\/[^\s]+$/i.test(u)) continue;
      if (seen.has(u)) continue;
      seen.add(u);
      out.push(u);
      if (out.length >= 6) break;
    }
    return out;
  }

  function parse(text) {
    return P && typeof P.parseRelayUrls === 'function' ? P.parseRelayUrls(text) : fallbackParse(text);
  }

  /* 用户填了就一票否决（不混默认，行为可预测）；留空才回落到内置列表。 */
  function resolveRelayUrls(text) {
    const user = parse(text);
    return user.length
      ? { urls: user, source: 'user' }
      : { urls: DEFAULT_RELAY_URLS.slice(), source: 'default' };
  }

  /* 只回答“下一次重连排在哪”，timer 与 Net.join 由 peer-net 负责。
     peerCount 用“表里所有人（含未验签）”：只要有连接就绝不再重连。 */
  function createRejoinPlan(opts) {
    const o = opts || {};
    const delays = Array.isArray(o.delays) && o.delays.length ? o.delays : REJOIN_DELAYS;
    const jitterMs = o.jitterMs == null ? REJOIN_JITTER_MS : o.jitterMs;
    const random = typeof o.random === 'function' ? o.random : Math.random;
    let attempt = 0;
    let stopped = false;
    let why = '';

    return {
      reset() { attempt = 0; stopped = false; why = ''; },
      stop(reason) { stopped = true; why = String(reason || 'stopped'); },
      notePeer() { stopped = true; why = 'peer'; },
      isStopped() { return stopped; },
      reason() { return why; },
      attempts() { return attempt; },
      next(peerCount) {
        if (stopped) return null;
        if (peerCount > 0) { stopped = true; why = 'peer'; return null; }
        if (attempt >= delays.length) { stopped = true; why = 'exhausted'; return null; }
        const baseMs = delays[attempt];
        const jitter = Math.round(random() * jitterMs);
        attempt++;
        return { attempt, baseMs, jitterMs: jitter, delayMs: baseMs + jitter };
      }
    };
  }

  return {
    DEFAULT_RELAY_URLS, resolveRelayUrls,
    REJOIN_DELAYS, REJOIN_JITTER_MS, HELLO_RETRY_AT,
    createRejoinPlan
  };
});
