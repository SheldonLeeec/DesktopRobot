'use strict';
/* ============================================================
 * 私聊（DM）
 * ------------------------------------------------------------
 * 不走房间：加好友时双方已经换过一对 secret，renderer/friend-net.js
 * 用它在 trystero 里开了一条常连的签名通道。私聊直接骑在上面，
 * 所以「不在同一个房间」也能聊，对方在线就收得到。
 *
 * 这里负责四件事：
 *   1. 每个好友一条本地会话（最多 300 条），刷新面板不掉
 *   2. 离线队列：对方不在线就先标「未送达」，等他心跳回来再补发
 *   3. 送达回执：对端落库后回 dma，没回执的过一会儿重发
 *   4. 语音分片：4600 字符一片，拼完交给 peer-voice 落盘
 *
 * 纯 Node，不碰 Electron：voice / friends / notify 都是注入的，
 * 单测里可以换成假的。
 * ============================================================ */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const P = require('./peer-proto');

const rid = () => crypto.randomBytes(16).toString('base64url');
const ID_RE = /^[-\w]{22}$/;
const IID_RE = /^[-\w]{6,48}$/;

const MAX_MSGS = 300;            // 每个好友保留的条数
const MAX_TEXT = 1200;           // 和房间聊天一致
const DM_CHUNK = 4600;           // 每条 dmv 的 base64 长度
const VOICE_MAX_CHUNKS = 60;
const VOICE_MAX_B64 = 1500 * 1000;
const IMG_CHUNK = 6800;          // 每条 dmi 的 base64 长度（签名后 < 8192）
const IMG_MAX_CHUNKS = 90;
const IMG_MAX_B64 = 600000;
const CHUNK_TIMEOUT = 60000;
const RETRY_MS = 12000;
const EXPIRE_MS = 24 * 3600 * 1000;
const VOICE_MIME = /^audio\/(webm|ogg|mp4|x-m4a|mpeg)$/;
const IMG_MIME = /^image\/(jpeg|png|webp)$/;
const RC_BATCH = 20;             // 一条 dmr 最多带多少个已读 id
/* 第一个认识 dmi(照片分片) / dmr(已读回执) / dmx(撤回) 的版本。
   0.27.3 的好友通道只放行 dm/dmv/dma，发过去的分片会被静默丢掉，
   发送方只能看到永远转圈的「发送中」。所以发照片前先看对方版本。 */
const CAP_MIN_VER = '0.27.4';
/* 在线却连着几轮拿不到回执：别再假装排队了，直接判失败给个说法。
   一轮 12 秒，5 轮约 1 分钟；正常分片几十片一两秒就回。 */
const MEDIA_TRIES = 5;

function cleanText(s, max) {
  const limit = max == null ? MAX_TEXT : max;
  const t = String(s == null ? '' : s)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return Array.from(t).slice(0, limit).join('');
}

function cleanVoice(v) {
  if (!v || !IID_RE.test(String(v.id || ''))) return null;
  /* 波形在记录里只存紧凑串：一个竖条一个字符，300 条也不会把 IPC 撑爆 */
  let pk = typeof v.pk === 'string' ? v.pk.slice(0, 64) : '';
  if (!pk && Array.isArray(v.peaks)) pk = P.packPeaks(v.peaks, 32);
  return {
    id: String(v.id),
    dur: Math.max(1, Math.min(120, Math.round(Number(v.dur) || 0))),
    pk: pk
  };
}

function cleanImg(v) {
  if (!v || !IID_RE.test(String(v.id || ''))) return null;
  return {
    id: String(v.id),
    w: Math.max(0, Math.min(20000, Math.round(Number(v.w) || 0))),
    h: Math.max(0, Math.min(20000, Math.round(Number(v.h) || 0)))
  };
}

/* 落盘只留需要的字段：unread 要留（重启后未读还在），rd 只对 self 有意义。 */
function toStored(m) {
  const row = {
    id: String(m.id),
    at: Number(m.at) || 0,
    self: m.self === true,
    text: String(m.text || ''),
    emoji: m.emoji === true,
    /* 名片和引用都要落盘：不然重启后名片卡和「回复的是哪条」全丢了 */
    card: m.card ? P.sanitizeCard(m.card) : null,
    quote: m.quote ? P.sanitizeQuote(m.quote) : null,
    voice: m.voice ? { id: m.voice.id, dur: m.voice.dur, pk: m.voice.pk || '' } : null,
    img: m.img ? { id: m.img.id, w: m.img.w || 0, h: m.img.h || 0 } : null,
    recalled: m.recalled === true,
    st: m.st === 'sent' || m.st === 'failed' ? m.st : 'queued',
    unread: m.unread === true
  };
  if (m.self && (m.rd === true || m.rd === false)) row.rd = m.rd;
  return row;
}

function fromStored(m) {
  if (!m || !ID_RE.test(String(m.id || ''))) return null;
  const row = {
    id: String(m.id),
    at: Number(m.at) || Date.now(),
    self: m.self === true,
    text: cleanText(m.text || ''),
    emoji: m.emoji === true,
    /* 名片消息：正文是兜底文案，真正的展示靠这张卡 */
    card: P.sanitizeCard(m.card),
    quote: P.sanitizeQuote(m.quote),
    voice: cleanVoice(m.voice),
    img: cleanImg(m.img),
    recalled: m.recalled === true,
    st: m.st === 'sent' || m.st === 'failed' ? m.st : 'queued',
    unread: m.unread === true
  };
  if (row.self && (m.rd === true || m.rd === false)) row.rd = m.rd;
  return row;
}

class Dm {
  constructor(o) {
    const opts = o || {};
    this.file = opts.file || '';
    this.friends = opts.friends || null;
    this.voice = opts.voice || null;
    this.images = opts.images || null;
    /* 和好友列表用同一把系统钥匙：聊天记录比好友名单更私密，
       能加密就不要明文躺在 userData 里。测试里不传，退回明文。 */
    this.safe = (opts.safe && typeof opts.safe.isEncryptionAvailable === 'function') ? opts.safe : null;
    /* 可用性只问一次：每次落盘都问一遍既慢又会刷弃用警告 */
    this.canEncrypt = !!(this.safe && this.safe.isEncryptionAvailable());
    this.notify = typeof opts.notify === 'function' ? opts.notify : () => {};
    this.onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : null;
    this.autoFlush = opts.autoFlush !== false;
    this.rows = new Map();      // fp -> { msgs: [] }（内存，包含未落盘的新消息）
    this.diskRows = new Map();  // fp -> [stored]（磁盘真相：关掉持久化时靠它保住旧记录）
    this.prefs = {};            // fp -> false（缺省 true）
    this.owner = '';
    this.reading = '';          // 面板当前正在看哪个好友的会话
    this.pending = new Map();   // 消息 id -> { fp, due, tries }
    this.chunks = new Map();    // (v|i):fp|iid -> 收语音/图片的聚合行
    this.receipts = new Map();  // fp -> Set(待发已读 id)
    this.rcTimer = 0;
    this.statusTimer = 0;
    this.timer = 0;
    this.load();
    if (this.autoFlush) {
      this.timer = setInterval(() => this.flush(), 8000);
      if (this.timer.unref) this.timer.unref();
    }
  }

  /* ---------------- 持久化 ---------------- */

  load() {
    if (!this.file) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (!raw || typeof raw !== 'object') return;
      let body = raw;
      if (raw.enc) {
        if (!this.canEncrypt) return;
        body = JSON.parse(this.safe.decryptString(Buffer.from(String(raw.data || ''), 'base64')));
      }
      if (!body || typeof body !== 'object') return;
      this.rows.clear();
      this.diskRows.clear();
      this.prefs = {};
      this.owner = String(body.owner || raw.owner || '');

      /* prefs 只存「关掉」的会话；缺省是开。v1 没有这个字段，全部按开处理。 */
      const prefs = body.prefs && typeof body.prefs === 'object' ? body.prefs : {};
      for (const fp of Object.keys(prefs)) {
        if (ID_RE.test(fp) && prefs[fp] === false) this.prefs[fp] = false;
      }

      const rows = body.rows && typeof body.rows === 'object' ? body.rows : {};
      let count = 0;
      for (const fp of Object.keys(rows)) {
        if (!ID_RE.test(fp)) continue;
        const rawRow = rows[fp];
        const list = Array.isArray(rawRow) ? rawRow
          : (rawRow && Array.isArray(rawRow.msgs) ? rawRow.msgs : []);
        const msgs = [];
        for (const m of list) {
          const row = fromStored(m);
          if (!row) continue;
          if (!row.text && !row.voice && !row.img && !row.recalled) continue;
          msgs.push(row);
        }
        if (!msgs.length) continue;
        const kept = msgs.slice(-MAX_MSGS);
        this.rows.set(fp, { msgs: kept });
        this.diskRows.set(fp, kept.map(toStored));
        if (++count >= 40) break;
      }
    } catch (e) {}
  }

  save() {
    if (!this.file) return;
    try {
      /* 先铺磁盘旧行：pref=false 的会话不能被这次写盘抹掉。
         再把 pref=true 的会话用内存最新状态覆盖。 */
      const out = {};
      for (const [fp, list] of this.diskRows) {
        if (Array.isArray(list) && list.length) out[fp] = { msgs: list.slice(-MAX_MSGS) };
      }
      for (const [fp, row] of this.rows) {
        if (!this.prefOf(fp)) continue;
        const list = row.msgs.slice(-MAX_MSGS).map(toStored);
        if (list.length) out[fp] = { msgs: list }; else delete out[fp];
      }
      const body = JSON.stringify({ v: 2, owner: this.owner, prefs: this.prefs, rows: out });
      let payload = body;
      if (this.canEncrypt) {
        payload = JSON.stringify({
          v: 2, enc: 1, owner: this.owner,
          data: this.safe.encryptString(body).toString('base64')
        });
      }
      const tmp = this.file + '.tmp';
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(tmp, payload);
      fs.renameSync(tmp, this.file);
      this.diskRows = new Map(Object.entries(out).map(([fp, row]) => [fp, row.msgs.map((x) => Object.assign({}, x))]));
    } catch (e) {}
  }

  /* 这个会话要不要写盘；默认开。 */
  prefOf(fp) {
    return this.prefs[String(fp || '')] !== false;
  }

  setPref(fp, on) {
    const who = String(fp || '');
    if (!ID_RE.test(who)) return false;
    if (on) delete this.prefs[who]; else this.prefs[who] = false;
    if (on) this.markDisk(who);
    this.save();
    this.emitStatus();
    return this.prefOf(who);
  }

  /* 把内存里的最新行同步到「磁盘真相」。
     只在开启持久化时做；关闭时只让 recall/hide 精确修改已存在的那一行，
     不能把关闭期间收到的新消息一起写进去。 */
  markDisk(fp) {
    if (!this.prefOf(fp)) return;
    const who = String(fp || '');
    const r = this.rows.get(who);
    if (!r || !r.msgs.length) this.diskRows.delete(who);
    else this.diskRows.set(who, r.msgs.slice(-MAX_MSGS).map(toStored));
  }

  /* 关闭持久化时，撤回/删除只改磁盘上已经存在的那一条。 */
  markDiskRow(fp, id, mutate) {
    const list = this.diskRows.get(String(fp || ''));
    if (!list) return;
    const hit = list.find((m) => m.id === String(id || ''));
    if (hit && typeof mutate === 'function') mutate(hit);
  }

  clear(fp) {
    const who = String(fp || '');
    const had = this.rows.delete(who);
    this.diskRows.delete(who);
    for (const [id, p] of this.pending) if (p.fp === who) this.pending.delete(id);
    for (const key of Array.from(this.chunks.keys())) {
      if (key.indexOf('|' + who + '|') > 0) this.dropChunk(key);
    }
    this.save();
    this.emitStatus();
    return had;
  }

  emitStatus() {
    if (!this.onStatus || this.statusTimer) return;
    this.statusTimer = setTimeout(() => {
      this.statusTimer = 0;
      try { this.onStatus(this.status()); } catch (e) {}
    }, 200);
    if (this.statusTimer.unref) this.statusTimer.unref();
  }

  setOwner(fp) {
    if (!fp || fp === this.owner) return;
    /* 身份换了（换了机器 / 清过配置）：旧会话不再属于这个人，清掉。 */
    if (this.owner) {
      this.rows.clear();
      this.diskRows.clear();
      this.prefs = {};
      this.pending.clear();
      this.chunks.clear();
      this.receipts.clear();
    }
    this.owner = fp;
    this.save();
    this.emitStatus();
  }

  /* ---------------- 会话 ---------------- */

  row(fp) {
    let r = this.rows.get(fp);
    if (!r) { r = { msgs: [] }; this.rows.set(fp, r); }
    return r;
  }

  has(fp, id) {
    const r = this.rows.get(fp);
    return !!(r && r.msgs.some((m) => m.id === id));
  }

  push(fp, msg) {
    const r = this.row(fp);
    r.msgs.push(msg);
    if (r.msgs.length > MAX_MSGS) r.msgs.splice(0, r.msgs.length - MAX_MSGS);
  }

  history(fp) {
    const r = this.rows.get(String(fp || ''));
    return r ? r.msgs.map((m) => Object.assign({}, m)) : [];
  }

  hide(fp, id) {
    const r = this.rows.get(String(fp || ''));
    if (!r) return { ok: false };
    const i = r.msgs.findIndex((m) => m.id === String(id || ''));
    if (i < 0) return { ok: false };
    r.msgs.splice(i, 1);
    this.pending.delete(String(id || ''));
    /* 删除是隐私动作：即使这个会话关着保存，也要从磁盘里拿掉 */
    if (this.prefOf(fp)) this.markDisk(fp);
    else {
      const list = this.diskRows.get(String(fp || ''));
      if (list) {
        const j = list.findIndex((m) => m.id === String(id || ''));
        if (j >= 0) list.splice(j, 1);
      }
    }
    this.save();
    this.emitStatus();
    return { ok: true };
  }

  /* 未读按「谁最后说话」算：对方发来的一条没读就是 1。
     面板每轮会报自己在看谁，看的那个会话直接算已读。 */
  unreadOf(fp) {
    const r = this.rows.get(fp);
    if (!r) return 0;
    let n = 0;
    for (const m of r.msgs) if (!m.self && m.unread) n++;
    return n;
  }

  /* 把「我在看这个会话」落实到两条路上：
     1) 未读的逐条标掉并发回执；
     2) deep 时把最近一段对方消息的回执再发一遍 —— 回执可能因为通道
        抖动丢过一次，而消息的 unread 早就清了，只靠 1) 永远补不回来。
        对方收到重复回执是幂等的（rd 已是 true 就不再改），多发无害。 */
  markRead(fp, deep) {
    const who = String(fp || '');
    const r = this.rows.get(who);
    if (!r) return 0;
    const ids = [];
    let changed = false;
    for (const m of r.msgs) {
      if (!m.unread) continue;
      m.unread = false;
      changed = true;
      if (!m.self) ids.push(m.id);
    }
    if (deep) {
      for (const m of r.msgs.slice(-40)) {
        if (m.self || m.recalled || m.unread) continue;
        if (ids.indexOf(m.id) < 0) ids.push(m.id);
      }
    }
    if (ids.length) this.queueReceipts(who, ids);
    if (changed) { this.save(); this.emitStatus(); }
    return ids.length;
  }

  /* 已读回执：批量合并，400ms 内只发一条；每条 dmr 最多 20 个 id。 */
  queueReceipts(fp, ids) {
    const who = String(fp || '');
    if (!who || !this.friends) return;
    let set = this.receipts.get(who);
    if (!set) { set = new Set(); this.receipts.set(who, set); }
    for (const id of ids) if (ID_RE.test(String(id || ''))) set.add(String(id));
    if (this.rcTimer) return;
    this.rcTimer = setTimeout(() => this.flushReceipts(), 400);
    if (this.rcTimer.unref) this.rcTimer.unref();
  }

  flushReceipts() {
    this.rcTimer = 0;
    for (const [fp, set] of this.receipts) {
      let guard = 0;
      while (set.size && guard++ < 50) {
        const list = Array.from(set).slice(0, RC_BATCH);
        /* 先发再删：通道没接上时 send 会返回 false，回执留在队里，
           下一轮 setReading 的补发还有机会把它带出去。 */
        let ok = true;
        try { ok = this.friends.send(fp, 'dmr', { refs: list }) !== false; } catch (e) { ok = false; }
        if (!ok) break;
        for (const id of list) set.delete(id);
      }
      if (!set.size) this.receipts.delete(fp);
    }
    /* 还有没发出去的：2 秒后再试一次，别把回执永远压在内存里 */
    if (this.receipts.size && !this.rcTimer) {
      this.rcTimer = setTimeout(() => this.flushReceipts(), 2000);
      if (this.rcTimer.unref) this.rcTimer.unref();
    }
  }

  setReading(fp, on) {
    const next = on ? String(fp || '') : '';
    const switched = next !== this.reading;
    this.reading = next;
    if (!next) return;
    /* 面板每 900ms 报一次「我在看谁」。刚切进来、或者距离上次补发超过
       30 秒，就顺带把回执重发一遍：漏一次不至于让对方永远显示未读。 */
    const now = Date.now();
    const deep = switched || now - (this.rcDeepAt || 0) > 30000;
    if (deep) this.rcDeepAt = now;
    this.markRead(next, deep);
  }

  status() {
    const byFp = {};
    let unread = 0;
    let queued = 0;
    for (const [fp, r] of this.rows) {
      /* 已经删掉的好友不再计入红圈：否则未读永远清不掉，列表里又找不到人 */
      if (this.friends && this.friends.rows && !this.friends.rows.has(fp)) continue;
      const list = r.msgs;
      const last = list[list.length - 1];
      const u = this.unreadOf(fp);
      const q = list.filter((m) => m.self && m.st === 'queued').length;
      unread += u;
      queued += q;
      if (!last) continue;
      byFp[fp] = {
        unread: u,
        queued: q,
        peerVer: this.peerVer(fp),
        /* 面板据此把「未读」标成「已送达」并说明原因，
           不要让人以为已读功能坏了。 */
        peerOld: !this.supports(fp, 'img'),
        lastAt: last.at,
        lastKind: last.img ? 'photo' : last.voice ? 'voice' : last.recalled ? 'recalled' : 'text',
        lastText: last.recalled ? '[已撤回]' : last.img ? '[图片]' : last.voice ? '[语音]' : String(last.text || '').slice(0, 40),
        lastSelf: !!last.self
      };
    }
    return { unread: unread, queued: queued, byFp: byFp };
  }

  /* ---------------- 发送 ---------------- */

  friendOk(fp) {
    const r = this.friends && this.friends.rows ? this.friends.rows.get(fp) : null;
    if (!r) return 'not-friend';
    if (r.state !== 'accepted') return 'not-friend';
    return '';
  }

  online(fp) {
    if (this.friends && typeof this.friends.isOnline === 'function') return this.friends.isOnline(fp);
    return false;
  }

  /* 对方版本：空串 = 没收到过带版本的 presence（0.27.3 及以前，
     或者刚加好友还没心跳）。这时不拦，按「可能支持」处理。 */
  peerVer(fp) {
    try {
      if (this.friends && typeof this.friends.peerVer === 'function') return String(this.friends.peerVer(fp) || '');
    } catch (e) {}
    return '';
  }

  /* 对方认不认识照片/已读/撤回。unknown 时返回 true：宁可让他试一次，
     也不要因为心跳没到就把能发的人拦住。
     好友层能明确判旧（报过 presence 却没带版本）时以它为准。 */
  supports(fp, cap) {
    try {
      if (this.friends && typeof this.friends.peerOld === 'function') return !this.friends.peerOld(fp);
    } catch (e) {}
    const ver = this.peerVer(fp);
    if (!ver) return true;
    return P.compareVersion(ver, CAP_MIN_VER) >= 0;
  }

  sendText(fp, text, opt) {
    const who = String(fp || '');
    const bad = this.friendOk(who);
    if (!who || bad) return { ok: false, reason: bad || 'bad-fp' };
    const body = cleanText(text);
    const card = P.sanitizeCard(opt && opt.card);
    const quote = P.sanitizeQuote(opt && opt.quote);
    if (!body && !card) return { ok: false, reason: 'empty' };
    const msg = {
      id: rid(), at: Date.now(), self: true, text: body,
      emoji: !!(opt && opt.emoji), card: card, quote: quote, voice: null, img: null,
      recalled: false, st: 'queued'
    };
    this.push(who, msg);
    this.save();
    /* 第一次不看在不在线，直接试一把：好友通道可能已经连着，
       只是 presence 还没走到（最多能省 15 秒的等待）。
       投不出去也没关系，回执没来就留在队列里。 */
    this.attempt(who, msg, true);
    this.emitStatus();
    return { ok: true, id: msg.id };
  }

  sendVoice(fp, q) {
    const who = String(fp || '');
    const bad = this.friendOk(who);
    if (!who || bad) return { ok: false, reason: bad || 'bad-fp' };
    if (!this.voice) return { ok: false, reason: 'no-voice' };
    const iid = rid();
    const saved = this.voice.save({
      iid: iid,
      data: q && q.data,
      dur: q && q.dur,
      peaks: q && q.peaks
    });
    if (!saved || !saved.ok) return { ok: false, reason: (saved && saved.reason) || 'save-fail' };
    const msg = {
      id: iid, at: Date.now(), self: true, text: '', emoji: false,
      voice: { id: iid, dur: saved.dur, pk: P.packPeaks(saved.peaks, 32) },
      img: null, recalled: false, st: 'queued'
    };
    this.push(who, msg);
    this.save();
    this.attempt(who, msg, true);
    this.emitStatus();
    return { ok: true, id: iid };
  }

  sendImage(fp, q) {
    const who = String(fp || '');
    const bad = this.friendOk(who);
    if (!who || bad) return { ok: false, reason: bad || 'bad-fp' };
    /* 对方是 0.27.3 及以前：它不认识 dmi，分片会被当成未知类型丢掉。
       与其让照片一直「发送中」，不如当场说清楚。 */
    if (!this.supports(who, 'img')) {
      return { ok: false, reason: 'peer-old', ver: this.peerVer(who) };
    }
    if (!this.images) return { ok: false, reason: 'no-image' };
    const data = String((q && q.data) || '');
    if (!/^data:image\/(jpeg|png|webp);base64,/.test(data)) return { ok: false, reason: 'bad-data' };
    if (data.length > IMG_MAX_B64) return { ok: false, reason: 'too-big' };
    const iid = rid();
    const saved = this.images.save({ iid: iid, data: data, w: Number(q && q.w) || 0, h: Number(q && q.h) || 0 });
    if (!saved || !saved.ok) return { ok: false, reason: (saved && saved.reason) || 'save-fail' };
    const msg = {
      id: iid, at: Date.now(), self: true, text: '', emoji: false, voice: null,
      img: { id: iid, w: saved.w || Number(q && q.w) || 0, h: saved.h || Number(q && q.h) || 0 },
      recalled: false, st: 'queued'
    };
    this.push(who, msg);
    this.save();
    this.attempt(who, msg, true);
    this.emitStatus();
    return { ok: true, id: iid, w: msg.img.w, h: msg.img.h };
  }

  /* 真正投递。投不出去不报错：留在队列里等对方上线。 */
  attempt(fp, msg, force) {
    if (!msg || !msg.self || msg.st === 'sent') return false;
    if (!force && !this.online(fp)) {
      msg.st = 'queued';
      return false;
    }
    if (msg.text) {
      const body = { mid: msg.id, text: msg.text, at: msg.at, emoji: msg.emoji === true };
      if (msg.card) body.card = msg.card;
      if (msg.quote) body.quote = msg.quote;
      this.friends.send(fp, 'dm', body);
    } else if (msg.voice) {
      if (!this.sendVoiceChunks(fp, msg)) return false;
    } else if (msg.img) {
      if (!this.sendImageChunks(fp, msg)) return false;
    } else {
      return false;
    }
    /* 通道是同步的时候（测试里的假传输、同机直连），回执可能在 send() 里
       就已经回来了；这时候再挂重试只会留下一条永远不用的记录。 */
    if (msg.st === 'sent') { this.pending.delete(msg.id); return true; }
    if (msg.st === 'failed') { this.pending.delete(msg.id); return false; }
    const prev = this.pending.get(msg.id);
    const tries = (prev ? prev.tries : 0) + 1;
    /* 在线却一直拿不到回执：0.27.3 会把 dmi 分片当未知类型丢掉，
       发送方却以为还在路上。语音/照片不再无限重试，1 分钟后落成
       失败，面板会显示「发送失败」，比永远转圈可诊断。 */
    if ((msg.voice || msg.img) && this.online(fp) && tries > MEDIA_TRIES) {
      this.fail(fp, msg, 'no-ack');
      return false;
    }
    this.pending.set(msg.id, { fp: fp, due: Date.now() + RETRY_MS, tries });
    return true;
  }

  /* 分片发不出去（音频文件没了、太大、格式不对）时不要假装还在排队：
     直接失败，面板会显示「发送失败」，而不是转 24 小时。 */
  fail(fp, msg, why) {
    if (!msg) return false;
    msg.st = 'failed';
    this.pending.delete(msg.id);
    this.save();
    /* no-ack 不是本地故障，是「对方一直没回执」：多半版本旧。
       直接甩 no-ack 用户看不懂，给一句能行动的。 */
    const hint = why === 'no-ack' ? '对方没有回应，可能版本太旧' : (why || 'unknown');
    try {
      this.notify({ fp: fp, nick: this.nickOf(fp), kind: 'error', text: '发送失败：' + hint });
    } catch (e) {}
    return false;
  }

  sendVoiceChunks(fp, msg) {
    if (!this.voice) return this.fail(fp, msg, 'no-voice');
    const got = this.voice.src(msg.voice.id);
    if (!got || !got.ok) return this.fail(fp, msg, 'voice-missing');
    const m = /^data:(audio\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(got.data);
    if (!m || !VOICE_MIME.test(m[1])) return this.fail(fp, msg, 'voice-bad');
    const b64 = m[2];
    if (b64.length > VOICE_MAX_B64) return this.fail(fp, msg, 'voice-too-big');
    const n = Math.ceil(b64.length / DM_CHUNK);
    if (!n || n > VOICE_MAX_CHUNKS) return this.fail(fp, msg, 'voice-too-big');
    for (let i = 0; i < n; i++) {
      this.friends.send(fp, 'dmv', {
        iid: msg.voice.id,
        idx: i,
        n: n,
        m: m[1],
        d: b64.slice(i * DM_CHUNK, (i + 1) * DM_CHUNK),
        dur: msg.voice.dur,
        /* 波形只跟第一片走：一个 32 字符的串，几乎不占体积 */
        pk: i === 0 ? (msg.voice.pk || '') : undefined
      });
    }
    return true;
  }

  sendImageChunks(fp, msg) {
    if (!this.images) return this.fail(fp, msg, 'no-image');
    const got = this.images.pathOf(msg.img.id);
    if (!got || !got.ok) return this.fail(fp, msg, 'image-missing');
    if (!IMG_MIME.test(got.mime)) return this.fail(fp, msg, 'image-bad');
    const b64 = String(got.b64 || '');
    if (!b64 || b64.length > IMG_MAX_B64) return this.fail(fp, msg, 'image-too-big');
    const n = Math.ceil(b64.length / IMG_CHUNK);
    if (!n || n > IMG_MAX_CHUNKS) return this.fail(fp, msg, 'image-too-big');
    for (let i = 0; i < n; i++) {
      this.friends.send(fp, 'dmi', {
        iid: msg.img.id,
        idx: i,
        n: n,
        m: got.mime,
        d: b64.slice(i * IMG_CHUNK, (i + 1) * IMG_CHUNK),
        w: i === 0 ? msg.img.w : undefined,
        h: i === 0 ? msg.img.h : undefined
      });
    }
    return true;
  }

  ack(fp, ref, ok) {
    if (!this.friends) return;
    this.friends.send(fp, 'dma', { ref: String(ref || ''), ok: ok !== false });
  }

  /* ---------------- 接收 ---------------- */

  receive(fp, m) {
    if (!m || !fp || !m.data || typeof m.data !== 'object') return false;
    if (m.type === 'dm') return this.receiveText(fp, m);
    if (m.type === 'dmv') return this.receiveVoiceChunk(fp, m);
    if (m.type === 'dma') return this.receiveAck(fp, m);
    if (m.type === 'dmr') return this.receiveReceipt(fp, m);
    if (m.type === 'dmi') return this.receiveImageChunk(fp, m);
    if (m.type === 'dmx') return this.receiveRecall(fp, m);
    return false;
  }

  receiveText(fp, m) {
    const q = m.data || {};
    const mid = String(q.mid || '');
    if (!ID_RE.test(mid)) return false;
    const text = cleanText(q.text);
    const card = P.sanitizeCard(q.card);
    const quote = P.sanitizeQuote(q.quote);
    if (!text && !card) return false;
    if (this.has(fp, mid)) { this.ack(fp, mid, true); return true; }
    const msg = {
      id: mid,
      at: Math.max(0, Math.min(Date.now() + 60000, Number(q.at) || Date.now())),
      self: false, text: text, emoji: q.emoji === true, card: card, quote: quote,
      voice: null, img: null, recalled: false,
      unread: this.reading !== fp
    };
    this.push(fp, msg);
    this.save();
    this.ack(fp, mid, true);
    if (!msg.unread) this.queueReceipts(fp, [mid]);
    this.notify({
      fp: fp, nick: this.nickOf(fp), kind: 'text',
      text: card ? ('[名片] ' + card.nick) : text
    });
    this.emitStatus();
    return true;
  }

  receiveVoiceChunk(fp, m) {
    const q = m.data || {};
    const iid = String(q.iid || '');
    const idx = Number(q.idx);
    const n = Number(q.n);
    const mime = String(q.m || '').toLowerCase();
    if (!IID_RE.test(iid)) return false;
    if (!Number.isInteger(idx) || !Number.isInteger(n)) return false;
    if (n < 1 || n > VOICE_MAX_CHUNKS || idx < 0 || idx >= n) return false;
    if (!VOICE_MIME.test(mime)) return false;
    const d = String(q.d || '');
    if (!d.length || d.length > DM_CHUNK) return false;

    const key = 'v|' + fp + '|' + iid;
    let row = this.chunks.get(key);
    if (!row) {
      /* 同时收的语音/图片最多 8 条：多人一起发时不至于把内存吃光 */
      if (this.chunks.size >= 8) this.dropChunk(this.chunks.keys().next().value);
      row = { kind: 'voice', iid: iid, fp: fp, n: n, mime: mime, parts: new Array(n), got: 0, bytes: 0, dur: 0, pk: '' };
      row.timer = setTimeout(() => this.dropChunk(key), CHUNK_TIMEOUT);
      if (row.timer.unref) row.timer.unref();
      this.chunks.set(key, row);
    }
    if (row.n !== n || row.mime !== mime) return false;
    row.dur = Math.max(row.dur, Math.max(0, Math.min(120, Number(q.dur) || 0)));
    /* 老版本发的是数字数组，新版本发紧凑串，两种都收 */
    if (!row.pk) {
      if (typeof q.pk === 'string') row.pk = q.pk.slice(0, 64);
      else if (Array.isArray(q.pk)) row.pk = P.packPeaks(q.pk, 32);
    }
    if (row.parts[idx] == null) {
      row.parts[idx] = d;
      row.got++;
      row.bytes += d.length;
      if (row.bytes > VOICE_MAX_B64) { this.dropChunk(key); return false; }
    }
    if (row.got < row.n) return true;

    clearTimeout(row.timer);
    this.chunks.delete(key);
    const b64 = row.parts.join('');
    if (!/^[A-Za-z0-9+/=]+$/.test(b64)) return false;
    if (this.has(fp, row.iid)) { this.ack(fp, row.iid, true); return true; }
    if (!this.voice) return false;
    const saved = this.voice.save({
      iid: row.iid,
      data: 'data:' + row.mime + ';base64,' + b64,
      dur: row.dur,
      peaks: P.unpackPeaks(row.pk, 32)
    });
    if (!saved || !saved.ok) return false;
    const msg = {
      id: row.iid, at: Date.now(), self: false, text: '', emoji: false,
      voice: { id: row.iid, dur: saved.dur, pk: row.pk || P.packPeaks(saved.peaks, 32) },
      img: null, recalled: false,
      unread: this.reading !== fp
    };
    this.push(fp, msg);
    this.save();
    this.ack(fp, row.iid, true);
    if (!msg.unread) this.queueReceipts(fp, [row.iid]);
    this.notify({ fp: fp, nick: this.nickOf(fp), kind: 'voice', text: '[语音]' });
    this.emitStatus();
    return true;
  }

  receiveAck(fp, m) {
    const ref = String((m.data && m.data.ref) || '');
    if (!ref) return false;
    const p = this.pending.get(ref);
    if (p && p.fp === fp) this.pending.delete(ref);
    const r = this.rows.get(fp);
    if (r) {
      for (let i = r.msgs.length - 1; i >= 0; i--) {
        const msg = r.msgs[i];
        if (msg.id !== ref) continue;
        let changed = false;
        if (msg.st !== 'sent') { msg.st = 'sent'; changed = true; }
        /* 送达只代表对方落库了，不代表看过；rd 留给 dmr。 */
        if (msg.rd === undefined) { msg.rd = false; changed = true; }
        if (changed) this.save();
        break;
      }
    }
    this.emitStatus();
    return true;
  }

  /* 对方说「我看到了这些」：只认自己的消息，rd=true。 */
  receiveReceipt(fp, m) {
    const refs = m.data && Array.isArray(m.data.refs) ? m.data.refs.slice(0, RC_BATCH) : [];
    const r = this.rows.get(fp);
    if (!r || !refs.length) return false;
    let changed = false;
    for (const ref of refs) {
      const id = String(ref || '');
      if (!ID_RE.test(id)) continue;
      for (let i = r.msgs.length - 1; i >= 0; i--) {
        const msg = r.msgs[i];
        if (msg.id !== id || !msg.self) continue;
        if (msg.rd !== true) { msg.rd = true; changed = true; }
        if (msg.st !== 'sent') { msg.st = 'sent'; changed = true; }
        break;
      }
    }
    if (changed) { this.save(); this.emitStatus(); }
    return true;
  }

  receiveImageChunk(fp, m) {
    const q = m.data || {};
    const iid = String(q.iid || '');
    const idx = Number(q.idx);
    const n = Number(q.n);
    const mime = String(q.m || '').toLowerCase();
    if (!IID_RE.test(iid)) return false;
    if (!Number.isInteger(idx) || !Number.isInteger(n)) return false;
    if (n < 1 || n > IMG_MAX_CHUNKS || idx < 0 || idx >= n) return false;
    if (!IMG_MIME.test(mime)) return false;
    const d = String(q.d || '');
    if (!d.length || d.length > IMG_CHUNK) return false;

    const key = 'i|' + fp + '|' + iid;
    let row = this.chunks.get(key);
    if (!row) {
      if (this.chunks.size >= 8) this.dropChunk(this.chunks.keys().next().value);
      row = {
        kind: 'img', iid: iid, fp: fp, n: n, mime: mime,
        parts: new Array(n), got: 0, bytes: 0,
        w: Math.max(0, Math.min(20000, Number(q.w) || 0)),
        h: Math.max(0, Math.min(20000, Number(q.h) || 0))
      };
      row.timer = setTimeout(() => this.dropChunk(key), CHUNK_TIMEOUT);
      if (row.timer.unref) row.timer.unref();
      this.chunks.set(key, row);
    }
    if (row.n !== n || row.mime !== mime) return false;
    if (!row.w && Number(q.w)) row.w = Math.max(0, Math.min(20000, Number(q.w)));
    if (!row.h && Number(q.h)) row.h = Math.max(0, Math.min(20000, Number(q.h)));
    if (row.parts[idx] == null) {
      row.parts[idx] = d;
      row.got++;
      row.bytes += d.length;
      if (row.bytes > IMG_MAX_B64) { this.dropChunk(key); return false; }
    }
    if (row.got < row.n) return true;

    clearTimeout(row.timer);
    this.chunks.delete(key);
    const b64 = row.parts.join('');
    if (!/^[A-Za-z0-9+/=]+$/.test(b64)) return false;
    if (this.has(fp, row.iid)) { this.ack(fp, row.iid, true); return true; }
    if (!this.images) return false;
    const saved = this.images.save({
      iid: row.iid,
      data: 'data:' + row.mime + ';base64,' + b64,
      w: row.w,
      h: row.h
    });
    if (!saved || !saved.ok) return false;
    const msg = {
      id: row.iid, at: Date.now(), self: false, text: '', emoji: false,
      voice: null,
      img: { id: row.iid, w: saved.w || row.w || 0, h: saved.h || row.h || 0 },
      recalled: false,
      unread: this.reading !== fp
    };
    this.push(fp, msg);
    this.save();
    this.ack(fp, row.iid, true);
    if (!msg.unread) this.queueReceipts(fp, [row.iid]);
    this.notify({ fp: fp, nick: this.nickOf(fp), kind: 'image', text: '[图片]' });
    this.emitStatus();
    return true;
  }

  /* 撤回自己的消息：只给 2 分钟窗口；对方不在线就直说，不假装撤回了。 */
  recall(fp, id) {
    const who = String(fp || '');
    const bad = this.friendOk(who);
    if (!who || bad) return { ok: false, reason: bad || 'bad-fp' };
    if (!this.online(who)) return { ok: false, reason: 'offline' };
    const r = this.rows.get(who);
    const msg = r && r.msgs.find((x) => x.id === String(id || '') && x.self && !x.recalled);
    if (!msg) return { ok: false, reason: 'gone' };
    if (Date.now() - msg.at > 120000) return { ok: false, reason: 'late' };
    if (this.friends) this.friends.send(who, 'dmx', { ref: msg.id });
    msg.recalled = true;
    msg.text = '';
    msg.voice = null;
    msg.img = null;
    msg.card = null;
    msg.quote = null;
    msg.emoji = false;
    msg.rd = undefined;
    this.pending.delete(msg.id);
    if (this.prefOf(who)) this.markDisk(who);
    else this.markDiskRow(who, msg.id, (x) => {
      x.recalled = true; x.text = ''; x.voice = null; x.img = null; x.card = null; x.quote = null; x.emoji = false; delete x.rd;
    });
    this.save();
    this.emitStatus();
    return { ok: true };
  }

  receiveRecall(fp, m) {
    const ref = String((m.data && m.data.ref) || '');
    if (!ID_RE.test(ref)) return false;
    const r = this.rows.get(fp);
    if (!r) return false;
    const hit = r.msgs.find((x) => x.id === ref && !x.self);
    if (!hit || hit.recalled) return false;
    hit.recalled = true;
    hit.text = '';
    hit.voice = null;
    hit.img = null;
    hit.card = null;
    hit.quote = null;
    hit.emoji = false;
    hit.unread = false;
    hit.rd = undefined;
    if (this.prefOf(fp)) this.markDisk(fp);
    else this.markDiskRow(fp, ref, (x) => {
      x.recalled = true; x.text = ''; x.voice = null; x.img = null; x.card = null; x.quote = null; x.emoji = false;
    });
    this.save();
    this.emitStatus();
    return true;
  }

  dropChunk(key) {
    const row = this.chunks.get(key);
    if (!row) return;
    clearTimeout(row.timer);
    this.chunks.delete(key);
  }

  nickOf(fp) {
    const r = this.friends && this.friends.rows ? this.friends.rows.get(fp) : null;
    return (r && r.nick) || '朋友';
  }

  /* ---------------- 队列 ---------------- */

  /* 对方刚冒了个头（心跳 / presence）：立刻把他那条队列推出去，不用等定时器 */
  kick(fp) {
    const r = this.rows.get(fp);
    if (!r) return;
    const now = Date.now();
    for (const msg of r.msgs) {
      if (!msg.self || msg.st === 'sent' || msg.st === 'failed') continue;
      const p = this.pending.get(msg.id);
      /* 刚发过、还没到重试点就别再补一枪：presence 每 15 秒来一次 */
      if (p && now < p.due) continue;
      this.attempt(fp, msg);
      break;   // 一条就够把队列推起来，剩下的交给 flush/ack 节奏
    }
  }

  flush() {
    const now = Date.now();
    for (const [fp, r] of this.rows) {
      for (const msg of r.msgs) {
        if (!msg.self || msg.st === 'sent' || msg.st === 'failed') continue;
        if (now - msg.at > EXPIRE_MS) { msg.st = 'failed'; this.save(); continue; }
        if (!this.online(fp)) continue;
        const p = this.pending.get(msg.id);
        if (p && now < p.due) continue;
        this.attempt(fp, msg);
      }
    }
  }

  stop() {
    if (this.timer) { clearInterval(this.timer); this.timer = 0; }
    for (const key of Array.from(this.chunks.keys())) this.dropChunk(key);
    for (const p of this.pending.values()) { if (p.timer) clearTimeout(p.timer); }
    this.pending.clear();
  }
}

module.exports = { Dm, cleanText, DM_CHUNK, MAX_MSGS };
