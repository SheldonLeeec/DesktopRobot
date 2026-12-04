/* ============================================================
 * 联机协议（纯逻辑）
 * ------------------------------------------------------------
 * 不碰 Electron，不碰 DOM，Node 和渲染层都能加载。
 * 房间码/邀请在 peer-identity.js（要 crypto）；这里只管：
 *   - 信封校验（白名单类型、限长、限深、禁 __proto__）
 *   - seq / 事件去重 / 令牌桶 / 成员表
 *   - 坐标归一化、版本比较、文本清洗
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.__QC = root.__QC || {}).proto = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = 2;

  /* 消息类型白名单。新增类型必须同时在这里和 MAX_BYTES/COST 里登记，
     否则会被当成未知类型丢掉 —— 这是故意的，宁可丢也不能放行。 */
  const TYPES = new Set([
    'hello', 'state', 'appearance', 'action', 'chat', 'recall', 'img', 'voice',
    'duo', 'effect', 'prank', 'friend', 'ack', 'ping', 'pong', 'bye', 'ava',
    /* 联机自习室：会话状态 + join/leave/sync/end。载荷见 study-session.js。 */
    'study',
    /* 小游戏：低频状态/落子/猜词，以及画猜的高频笔迹分片。 */
    'game', 'draw'
  ]);

  const MAX_BYTES = {
    hello: 8192, state: 1024, appearance: 4096, action: 1024, chat: 4096,
    /* 聊天正文最长 1200 个字（按字素算）。1200 个中文 ≈ 2.4KB UTF-8，
       1200 个 emoji ≈ 9.6KB，仍远低于 trystero 在 16KB 附近切文件提案的阈值。
       图片是一张照片切出来的一片 —— 两者不是一个量级。
       12000 字符的 base64 + JSON 外壳 ≈ 12.2KB，安全。 */
    img: 13000, recall: 512,
    /* 语音片比图片小一档：10000 字符 base64 + 时长/波形/序号，
       整条信封约 10.6KB。trystero 在 16KB 附近会改走文件提案，
       访客层只接了 onMessage，越过那条线就会静默丢包。 */
    voice: 11600,
    duo: 1024, effect: 1024, prank: 1024, friend: 1024, ack: 1024, ping: 128, pong: 128, bye: 128,
    /* 头像：96×96 JPEG 约 3-6KB，base64 后 4-8KB。上限压到 8200，
       再大就说明不是我们裁过的图，直接拒。 */
    ava: 8200,
    /* 小游戏：state 里可能带 225 格棋盘（base64 300 字符）或 8 人分数。
       实测 8 人画猜最坏 941 字节，1024 够用；超了就说明 state 里塞了不该塞的东西。 */
    game: 1024,
    /* 画猜笔迹：一批最多 30 个点，单条完整信封控制在 2KB 以内。 */
    draw: 2048,
    /* 自习室：8 个成员 + 模式/轮次/剩余毫秒，最坏情况约 700 字节。
       给 1024 留余量，但别把它变成第二个聊天通道。 */
    study: 1024
  };

  /* scan() 的字符串上限默认 512。图片分片和聊天正文各放宽一档：
     按类型放宽，而不是整体放宽 —— 别让聊天消息也能塞进 12KB 文本。 */
  const MAX_STRING = { img: 12288, chat: 2600, voice: 10240, ava: 7000, study: 600, game: 800, draw: 1800 };

  /* 令牌桶消耗：聊天和动作最贵，心跳免费。
     图片按「片」记 1 —— 它实际走 peer-net 里单独的一只大桶（capacity 220）：
     一张 300KB 的照片就是 30-80 片，混在聊天这只 40 容量的桶里会被整片丢掉。 */
  const COST = {
    state: 1, appearance: 2, action: 4, chat: 8, recall: 2, img: 1, voice: 1, duo: 6,
    effect: 8, prank: 8, friend: 8, ack: 1, ping: 0, pong: 0, bye: 1, hello: 4, ava: 3,
    /* 10 秒一次广播 + 少量 join/leave；记 2 是给 phase 变化时的连发留余量。 */
    study: 2,
    /* 游戏状态 5 秒一次 + 落子/猜词事件；笔迹最便宜，单独一只桶。 */
    game: 4, draw: 1
  };

  const PEER_STATE = {
    AUTH: 'authenticating',
    ARRIVING: 'arriving',
    PRESENT: 'present',
    SUSPECT: 'suspect',
    LEAVING: 'leaving'
  };

  const WEAR_SLOTS = ['hat', 'ears', 'neck', 'outfit', 'prop'];
  const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }
  function clamp(v, lo, hi) {
    const n = Number(v);
    if (!Number.isFinite(n)) return lo;
    return n < lo ? lo : (n > hi ? hi : n);
  }
  function clampNum(v, lo, hi, def) {
    const n = Number(v);
    if (!Number.isFinite(n)) return def;
    return n < lo ? lo : (n > hi ? hi : n);
  }
  function str(v, max) {
    return String(v == null ? '' : v).slice(0, max);
  }

  /* 按字素截断：别把 emoji 切成半个 */
  const seg = (typeof Intl !== 'undefined' && Intl.Segmenter)
    ? new Intl.Segmenter('zh', { granularity: 'grapheme' })
    : null;
  function graphemes(s) {
    if (seg) return Array.from(seg.segment(s), (x) => x.segment);
    return Array.from(s);
  }

  function sanitizeText(s, max) {
    const limit = max == null ? 200 : max;
    const t = String(s == null ? '' : s)
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const g = graphemes(t);
    return g.length > limit ? g.slice(0, limit).join('') : t;
  }

  /* ---------------- 头像与标签 ----------------
   * 头像有三种来源：预设 id、照片（本地缓存按版本取）、首字兜底。
   * 协议里只传「是哪一种 / 预设 id / 照片版本」；照片本体走 ava 消息，
   * 不塞进 hello —— 老版本 hello 上限 8192，塞图会让它直接丢弃整条握手。
   */
  const AVATAR_PRESETS = ['cat', 'fox', 'bear', 'rabbit', 'panda', 'penguin',
    'frog', 'owl', 'chick', 'whale', 'clover', 'moon'];

  /* 名片：微信那种「个人名片」消息。
     带 pub 是为了让收到的人能直接加好友；不带也能看，只是加不了。
     这里只做「能安全显示」的清洗，不校验 pub 与 fp 的对应关系 ——
     真正加好友时会走签名校验，名片本身只是一张展示卡。 */
  function sanitizeCard(c) {
    if (!isPlainObject(c)) return null;
    const fp = String(c.fp || '');
    if (!/^[\w-]{22}$/.test(fp)) return null;
    return {
      fp: fp,
      nick: sanitizeText(c.nick, 24) || '朋友',
      bio: sanitizeText(c.bio, 40),
      tags: sanitizeTags(c.tags),
      av: sanitizeAvatar(c.av),
      pub: /^[\w-]{43}$/.test(String(c.pub || '')) ? String(c.pub) : ''
    };
  }

  /* 引用：微信式「回复某条消息」。
     只带展示需要的四样东西 —— 原消息 id、说话人昵称、一段摘要、类型。
     正文不带原消息全文：一条 1200 字的消息被引用一次就翻倍，
     而且引用块本来就只显示一行。原消息在本地找不到时，
     这段摘要仍然能把上下文说清楚。 */
  const QUOTE_KINDS = ['text', 'img', 'voice', 'card'];
  function sanitizeQuote(q) {
    if (!isPlainObject(q)) return null;
    const kind = QUOTE_KINDS.indexOf(String(q.kind || '')) >= 0 ? String(q.kind) : 'text';
    const nick = sanitizeText(q.nick, 24) || '有人';
    const text = sanitizeChatText(q.text, 80);
    if (!text) return null;
    return {
      id: String(q.id || '').slice(0, 64),
      nick: nick,
      text: text,
      kind: kind
    };
  }

  function sanitizeAvatar(v) {
    if (!v || typeof v !== 'object') return null;
    const k = v.k === 'photo' ? 'photo' : (v.k === 'preset' ? 'preset' : '');
    if (!k) return null;
    if (k === 'preset') {
      const i = str(v.i, 16);
      return AVATAR_PRESETS.indexOf(i) >= 0 ? { k: 'preset', i: i, v: '' } : null;
    }
    const ver = /^[0-9a-f]{8,16}$/.test(String(v.v || '')) ? String(v.v) : '';
    return { k: 'photo', i: '', v: ver };
  }

  /* 标签：最多 5 个、每个 8 字、去重、去掉井号和标点开头的空串。
     存成数组而不是逗号串 —— 标签里允许出现逗号（「跑步, 夜跑」是两件事还是
     一个词，只有用户知道），用分隔符会把它拆坏。 */
  function sanitizeTags(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const raw of list) {
      const t = sanitizeText(String(raw == null ? '' : raw).replace(/^#+/, ''), 8);
      if (!t) continue;
      if (out.indexOf(t) >= 0) continue;
      out.push(t);
      if (out.length >= 5) break;
    }
    return out;
  }

  /* 聊天正文和昵称不一样：要保留换行。
     只统一换行符、去掉控制字符、收拾行尾空格和空行，再按字素限长。
     以前套用 sanitizeText 会把 \s+ 全压成空格，Shift+Enter 分的段全丢。 */
  /* ---------------- 语音波形 ----------------
   * 聊天记录每 60ms 会随状态帧走一遍 IPC，波形不能存成数字数组：
   * 一条语音 48 个 0..1 的小数，500 条记录就是几万个数字。
   * 压成「一根竖条一个字符」之后，32 根条只占 32 字节，
   * 视觉上仍然是真实波形。
   */
  const PK_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

  function packPeaks(list, n) {
    const k = Math.max(1, Math.min(64, n || 32));
    const src = Array.isArray(list) ? list.filter((x) => Number.isFinite(Number(x))) : [];
    if (!src.length) return '';
    const out = [];
    for (let i = 0; i < k; i++) {
      const v = Number(src[Math.min(src.length - 1, Math.floor((i * src.length) / k))]) || 0;
      out.push(PK_ALPHABET[Math.max(0, Math.min(63, Math.round(v * 63)))]);
    }
    return out.join('');
  }

  function unpackPeaks(s, max) {
    const str = String(s || '');
    const out = [];
    const cap = max == null ? 64 : max;
    for (let i = 0; i < str.length && out.length < cap; i++) {
      const idx = PK_ALPHABET.indexOf(str[i]);
      if (idx < 0) continue;
      out.push(idx / 63);
    }
    return out;
  }

  function sanitizeChatText(s, max) {
    const limit = max == null ? 1200 : max;
    const t = String(s == null ? '' : s)
      .replace(/\r\n?/g, '\n')
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
      .replace(/[ \t\u00a0]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    const g = graphemes(t);
    return g.length > limit ? g.slice(0, limit).join('') : t;
  }

  /* ---------------- 信封校验 ---------------- */

  /* 递归检查：深度、键数、数组长度、字符串长度、非有限数、原型污染键 */
  function scan(v, depth, maxDepth, maxStr) {
    if (depth > maxDepth) return 'depth';
    if (v === null) return null;
    const t = typeof v;
    if (t === 'string') return v.length > (maxStr || 512) ? 'string' : null;
    if (t === 'number') return Number.isFinite(v) ? null : 'number';
    if (t === 'boolean') return null;
    if (Array.isArray(v)) {
      if (v.length > 64) return 'array';
      for (let i = 0; i < v.length; i++) {
        const r = scan(v[i], depth + 1, maxDepth, maxStr);
        if (r) return r;
      }
      return null;
    }
    if (t === 'object') {
      const keys = Object.keys(v);
      if (keys.length > 32) return 'keys';
      for (const k of keys) {
        if (FORBIDDEN_KEYS.has(k)) return 'proto';
        const r = scan(v[k], depth + 1, maxDepth, maxStr);
        if (r) return r;
      }
      return null;
    }
    return 'type';
  }

  /**
   * 校验一条信封。通过返回 {ok:true, value, size}，否则 {ok:false, reason}。
   * reason 是稳定字符串，日志和回执都直接用它，不要拼中文句子。
   */
  function validateEnvelope(o, opts) {
    const maxDepth = (opts && opts.maxDepth) || 4;
    if (!isPlainObject(o)) return { ok: false, reason: 'not-object' };
    if (o.v !== VERSION) return { ok: false, reason: 'version' };
    if (typeof o.type !== 'string' || !TYPES.has(o.type)) return { ok: false, reason: 'type' };
    if (typeof o.roomEpoch !== 'string' || o.roomEpoch.length < 1 || o.roomEpoch.length > 64) {
      return { ok: false, reason: 'epoch' };
    }
    if (typeof o.sessionId !== 'string' || o.sessionId.length < 1 || o.sessionId.length > 64) {
      return { ok: false, reason: 'session' };
    }
    if (!Number.isInteger(o.seq) || o.seq < 0 || o.seq > 0xffffffff) {
      return { ok: false, reason: 'seq' };
    }
    if (o.eventId != null && (typeof o.eventId !== 'string' || o.eventId.length > 64)) {
      return { ok: false, reason: 'event' };
    }
    if (o.to != null && (typeof o.to !== 'string' || o.to.length > 64)) {
      return { ok: false, reason: 'to' };
    }
    if (!isPlainObject(o.payload)) return { ok: false, reason: 'payload' };

    const bad = scan(o.payload, 0, maxDepth, MAX_STRING[o.type] || 512);
    if (bad) return { ok: false, reason: bad };

    let size = 0;
    try { size = JSON.stringify(o).length; } catch (e) { return { ok: false, reason: 'json' }; }
    const cap = MAX_BYTES[o.type] || 1024;
    if (size > cap) return { ok: false, reason: 'size' };

    return { ok: true, value: o, size: size };
  }

  /* ---------------- seq / 去重 / 限流 ---------------- */

  /* 每个 (sessionId, type) 一条单调线；重连换 session 时整体清掉 */
  class SeqWindow {
    constructor() { this.map = new Map(); }
    key(sessionId, type) { return sessionId + '|' + type; }
    accept(sessionId, type, seq) {
      if (!Number.isInteger(seq) || seq < 0) return false;
      const k = this.key(sessionId, type);
      const last = this.map.has(k) ? this.map.get(k) : -1;
      if (seq <= last) return false;
      this.map.set(k, seq);
      return true;
    }
    reset(sessionId) {
      if (sessionId == null) { this.map.clear(); return; }
      for (const k of this.map.keys()) if (k.indexOf(sessionId + '|') === 0) this.map.delete(k);
    }
  }

  /* 事件去重：Map 的插入顺序就是 LRU 顺序，超过上限从头踢 */
  class EventDeduper {
    constructor(opts) {
      const o = opts || {};
      this.max = o.max || 1024;
      this.ttlMs = o.ttlMs || 300000;
      this.map = new Map();
    }
    seen(eventId, now) {
      if (!eventId) return false;
      const t = now == null ? Date.now() : now;
      this.prune(t);
      if (this.map.has(eventId)) {
        // 命中就挪到队尾并刷新时间：Map 的插入顺序必须始终等于时间顺序，
        // 否则 prune() 的 break 会提前停，后面过期的反而删不掉。
        this.map.delete(eventId);
        this.map.set(eventId, t);
        return true;
      }
      this.map.set(eventId, t);
      while (this.map.size > this.max) {
        const first = this.map.keys().next();
        if (first.done) break;
        this.map.delete(first.value);
      }
      return false;
    }
    prune(now) {
      const t = now == null ? Date.now() : now;
      for (const [k, at] of this.map) {
        if (t - at <= this.ttlMs) break;   // 插入有序，后面只会更新
        this.map.delete(k);
      }
    }
    clear() { this.map.clear(); }
  }

  /* 令牌桶。key 一般是 peerId，也可以是 'global' */
  class RateLimiter {
    constructor(opts) {
      const o = opts || {};
      this.capacity = o.capacity || 40;
      this.refillPerSec = o.refillPerSec || 12;
      this.buckets = new Map();
    }
    take(key, cost, now) {
      const t = now == null ? Date.now() : now;
      const c = cost == null ? 1 : cost;
      let b = this.buckets.get(key);
      if (!b) { b = { at: t, n: this.capacity }; this.buckets.set(key, b); }
      const dt = Math.max(0, t - b.at) / 1000;
      b.n = Math.min(this.capacity, b.n + dt * this.refillPerSec);
      b.at = t;
      if (b.n < c) return false;
      b.n -= c;
      return true;
    }
    reset(key) {
      if (key == null) this.buckets.clear();
      else this.buckets.delete(key);
    }
  }

  /* ---------------- 成员表 ---------------- */

  function sanitizeWear(w) {
    const out = {};
    if (!isPlainObject(w)) return out;
    for (const k of WEAR_SLOTS) {
      if (w[k] != null) out[k] = str(w[k], 24);
    }
    return out;
  }

  class PeerTable {
    constructor(opts) {
      const o = opts || {};
      this.max = clampNum(o.max, 1, 24, 4);
      this.suspectAfterMs = o.suspectAfterMs || 12000;
      this.removeAfterMs = o.removeAfterMs || 20000;
      this.peers = new Map();
    }

    get size() { return this.peers.size; }
    has(peerId) { return this.peers.has(peerId); }
    setMax(n) { this.max = clampNum(n, 1, 24, this.max); }

    /* 房满返回 false。调用方应该回一条拒绝并断开该 peer。 */
    add(peerId, now) {
      if (this.peers.has(peerId)) return true;
      if (this.peers.size >= this.max) return false;
      this.peers.set(peerId, {
        peerId: peerId,
        fp: '', nick: '', skin: 'blue', wear: {}, petScale: 1, area: null, caps: [],
        nx: 0.5, ny: 0.9, st: 'idle', md: '', mv: 0, away: 0,
        /* 他主动收起了桌宠（隐身）。0/1 —— 和 away（窗口不可见）不是一回事：
           away 是「人不在电脑前」，hid 是「人在，但不想露脸」。 */
        hid: 0,
        note: '', act: '', actn: '',
        ver: '',
        bio: '', tags: [], av: null,
        sessionId: '', state: PEER_STATE.AUTH,
        firstSeen: now || 0, lastSeen: now || 0, lastAt: 0
      });
      return true;
    }

    /**
     * 把一条已通过 validateEnvelope 的信封折进成员表。
     * 返回该成员的最新快照；成员不存在返回 null。
     */
    apply(peerId, env, now) {
      const p = this.peers.get(peerId);
      if (!p) return null;
      const t = now == null ? Date.now() : now;
      p.lastSeen = t;
      p.sessionId = str(env.sessionId, 64);
      const q = env.payload || {};

      switch (env.type) {
        case 'hello':
          p.fp = str(q.fp, 64);
          p.nick = sanitizeText(q.nick, 24);
          p.skin = str(q.skin, 16) || 'blue';
          p.wear = sanitizeWear(q.wear);
          p.petScale = clampNum(q.petScale, 0.5, 1.5, 1);
          p.area = Array.isArray(q.area) && q.area.length === 2
            ? [clampNum(q.area[0], 1, 32768, 1920), clampNum(q.area[1], 1, 32768, 1080)]
            : null;
          p.caps = Array.isArray(q.caps) ? q.caps.slice(0, 16).map((x) => str(x, 16)) : [];
          /* 版本号只收 x.y.z：右键菜单要拿它和本机比，
             乱七八糟的字符串不进成员表。老版本没有这个字段，留空。 */
          p.ver = /^\d+\.\d+\.\d+$/.test(String(q.ver || '')) ? String(q.ver).slice(0, 16) : '';
          /* 留言与活动也随 hello 带一次：人多时后进来的人不用等 3 秒心跳
             才知道「他挂着去睡觉的牌子」。老版本没有这两个字段，忽略即可。 */
          p.note = sanitizeText(q.note, 24);
          p.act = str(q.act, 16);
          p.actn = sanitizeText(q.actn, 24);
          /* 签名 / 标签 / 头像：老版本没有这三个字段，读到的就是空值，
             面板自动退回「首字 + 只有昵称」的旧样子。 */
          p.bio = sanitizeText(q.bio, 40);
          p.tags = sanitizeTags(q.tags);
          p.av = sanitizeAvatar(q.av);
          /* 握手时就已经隐身的人：老版本没有这个字段，读到 undefined 就是 0。 */
          p.hid = q.hid ? 1 : 0;
          if (p.state === PEER_STATE.AUTH) p.state = PEER_STATE.ARRIVING;
          break;

        case 'state':
          p.nx = clamp(q.nx, 0, 1);
          p.ny = clamp(q.ny, 0, 1);
          p.st = str(q.st, 16) || 'idle';
          p.md = str(q.md, 16);
          p.mv = q.mv ? 1 : 0;
          p.away = q.away ? 1 : 0;
          /* 留言是「人写的字」，活动是「软件名」：一个按字素截断，
             一个只认短标识。两者都不该进聊天记录，也不该带窗口标题。 */
          p.note = sanitizeText(q.note, 24);
          p.act = str(q.act, 16);
          p.actn = sanitizeText(q.actn, 24);
          /* 隐身随每次 state 心跳同步；不写会「收起一次就一直显示隐身」。 */
          p.hid = q.hid ? 1 : 0;
          p.lastAt = Number.isFinite(q.at) ? q.at : p.lastAt;
          if (p.state === PEER_STATE.AUTH || p.state === PEER_STATE.ARRIVING) {
            p.state = PEER_STATE.PRESENT;
          } else if (p.state === PEER_STATE.SUSPECT) {
            p.state = PEER_STATE.PRESENT;   // 复活
          }
          break;

        case 'appearance':
          if (q.skin != null) p.skin = str(q.skin, 16) || p.skin;
          if (q.wear != null) p.wear = sanitizeWear(q.wear);
          if (q.petScale != null) p.petScale = clampNum(q.petScale, 0.5, 1.5, p.petScale);
          /* 换签名 / 标签 / 头像不必重发整条 hello：外观消息本来就在广播
             「我变了」，把这几个字段挂在这里，老版本忽略即可。 */
          if (q.bio != null) p.bio = sanitizeText(q.bio, 40);
          if (q.tags != null) p.tags = sanitizeTags(q.tags);
          if (q.av != null) p.av = sanitizeAvatar(q.av);
          break;

        case 'bye':
          p.state = PEER_STATE.LEAVING;
          break;

        default:
          /* action / chat / duo / effect / prank / ack / ping / pong
             只刷新 lastSeen，具体处理交给上层 */
          break;
      }
      return this.snapshot(peerId);
    }

    touch(peerId, now) {
      const p = this.peers.get(peerId);
      if (p) p.lastSeen = now == null ? Date.now() : now;
    }

    remove(peerId) { this.peers.delete(peerId); }

    setState(peerId, state) {
      const p = this.peers.get(peerId);
      if (p) p.state = state;
    }

    /* 超时扫描：先标 suspect（灰点），再移除 */
    sweep(now) {
      const t = now == null ? Date.now() : now;
      const lost = [];
      const removed = [];
      for (const [id, p] of this.peers) {
        const age = t - p.lastSeen;
        if (age >= this.removeAfterMs) {
          this.peers.delete(id);
          removed.push(id);
          continue;
        }
        if (age >= this.suspectAfterMs && p.state !== PEER_STATE.SUSPECT && p.state !== PEER_STATE.LEAVING) {
          p.state = PEER_STATE.SUSPECT;
          lost.push(id);
        }
      }
      return { lost: lost, removed: removed };
    }

    snapshot(peerId) {
      const p = this.peers.get(peerId);
      if (!p) return null;
      return {
        peerId: p.peerId, fp: p.fp, nick: p.nick, skin: p.skin,
        wear: Object.assign({}, p.wear), petScale: p.petScale, area: p.area, caps: p.caps.slice(),
        nx: p.nx, ny: p.ny, st: p.st, md: p.md, mv: p.mv, away: p.away,
        hid: p.hid ? 1 : 0,
        note: p.note, act: p.act, actn: p.actn, ver: p.ver,
        bio: p.bio, tags: p.tags.slice(), av: p.av ? Object.assign({}, p.av) : null,
        state: p.state, lastSeen: p.lastSeen
      };
    }

    list() {
      const out = [];
      for (const id of this.peers.keys()) out.push(this.snapshot(id));
      return out;
    }

    clear() { this.peers.clear(); }
  }

  /* ---------------- 坐标 ---------------- */

  function normalizeAnchor(point, area, margin) {
    const m = margin || {};
    const mx = m.x == null ? 0.02 : m.x;
    const my = m.y == null ? 0.02 : m.y;
    if (!area || !(area.width > 0) || !(area.height > 0)) {
      return { nx: 0.5, ny: 1 - my };
    }
    return {
      nx: clamp((point.x - area.x) / area.width, mx, 1 - mx),
      ny: clamp((point.y - area.y) / area.height, my, 1 - my)
    };
  }

  function denormalizePoint(nx, ny, area) {
    const a = area || { x: 0, y: 0, width: 1, height: 1 };
    return {
      x: a.x + clamp(nx, 0, 1) * a.width,
      y: a.y + clamp(ny, 0, 1) * a.height
    };
  }

  /* ---------------- 版本 ---------------- */

  function parseVersion(v) {
    const m = String(v == null ? '' : v).trim().replace(/^v/i, '')
      .match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/);
    if (!m) return null;
    return { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] || '' };
  }

  function compareVersion(a, b) {
    const x = parseVersion(a);
    const y = parseVersion(b);
    if (!x || !y) return 0;
    if (x.major !== y.major) return x.major < y.major ? -1 : 1;
    if (x.minor !== y.minor) return x.minor < y.minor ? -1 : 1;
    if (x.patch !== y.patch) return x.patch < y.patch ? -1 : 1;
    if (x.pre === y.pre) return 0;
    if (!x.pre) return 1;
    if (!y.pre) return -1;
    return x.pre < y.pre ? -1 : 1;
  }

  /* ---------------- 网络进阶：中继与 TURN ----------------
   * 两段都是用户手填的文本，格式定死在这里，出错时报得清楚一点。
   *   中继：每行一个 ws:// 或 wss:// 地址（也可以逗号分隔）
   *   TURN：turn:host:port|用户名|密码，凭据可以省略；每行一个
   * 为什么不用 JSON：设置页要能让人手改 config.json，
   * 而 JSON 里的转义最容易把人劝退。
   */
  const MAX_RELAYS = 6;
  const MAX_TURNS = 4;

  function parseRelayUrls(text) {
    const out = [];
    const seen = new Set();
    const list = String(text == null ? '' : text).split(/[\s,;]+/);
    for (const raw of list) {
      const u = raw.trim();
      if (!u) continue;
      if (!/^wss?:\/\/[^\s]+$/i.test(u)) continue;   // 只认 WebSocket，别把 https 当地址
      if (seen.has(u)) continue;
      seen.add(u);
      out.push(u);
      if (out.length >= MAX_RELAYS) break;
    }
    return out;
  }

  function parseTurnServers(text) {
    const out = [];
    const list = String(text == null ? '' : text).split(/\r?\n|;/);
    for (const raw of list) {
      const line = raw.trim();
      if (!line) continue;
      const parts = line.split('|').map((s) => s.trim());
      const url = parts[0];
      if (!/^turns?:[^\s]+$/i.test(url)) continue;
      const one = { urls: url };
      if (parts[1]) one.username = parts[1].slice(0, 64);
      if (parts[2]) one.credential = parts[2].slice(0, 128);
      out.push(one);
      if (out.length >= MAX_TURNS) break;
    }
    return out;
  }

  return {
    VERSION, TYPES, MAX_BYTES, MAX_STRING, COST, PEER_STATE, WEAR_SLOTS,
    packPeaks, unpackPeaks, PK_ALPHABET,
    parseRelayUrls, parseTurnServers, MAX_RELAYS, MAX_TURNS,
    isPlainObject, clamp, clampNum, str, graphemes, sanitizeText, sanitizeChatText,
    AVATAR_PRESETS, sanitizeAvatar, sanitizeTags, sanitizeCard, sanitizeQuote,
    validateEnvelope, SeqWindow, EventDeduper, RateLimiter, PeerTable,
    sanitizeWear, normalizeAnchor, denormalizePoint, parseVersion, compareVersion
  };
});
