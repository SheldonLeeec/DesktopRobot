'use strict';
/* ============================================================
 * 房间聊天本地存储
 * ------------------------------------------------------------
 * 房间聊天记录原本只在 peer-net 的内存里，换房就清空。这里把
 * 「开了持久化」的房间按 roomId 加密存到 userData：
 *   - 默认关；大厅是公开频道，不该默认留痕
 *   - 关闭只停写，旧记录保留；要删用 clear()
 *   - 最多 20 间、每间 200 条；sys 行不落盘
 *
 * 纯 Node，不碰 Electron；safe 是注入的 safeStorage。
 * ============================================================ */
const fs = require('fs');
const path = require('path');
const P = require('./peer-proto');

const MAX_MSGS = 200;
const MAX_ROOMS = 20;
const MAX_TEXT = 1200;
const ID_RE = /^[-\w]{6,48}$/;
const ROOM_RE = /^[-\w]{6,64}$/;

function cleanText(s) {
  const t = String(s == null ? '' : s)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return Array.from(t).slice(0, MAX_TEXT).join('');
}

function cleanImg(v) {
  if (!v || !ID_RE.test(String(v.id || ''))) return null;
  return {
    id: String(v.id),
    w: Math.max(0, Math.min(20000, Math.round(Number(v.w) || 0))),
    h: Math.max(0, Math.min(20000, Math.round(Number(v.h) || 0)))
  };
}

function cleanVoice(v) {
  if (!v || !ID_RE.test(String(v.id || ''))) return null;
  return {
    id: String(v.id),
    dur: Math.max(1, Math.min(120, Math.round(Number(v.dur) || 0))),
    pk: typeof v.pk === 'string' ? v.pk.slice(0, 64) : ''
  };
}

function cleanRow(m) {
  if (!m || m.sys === true) return null;
  if (!ID_RE.test(String(m.id || ''))) return null;
  const row = {
    id: String(m.id),
    at: Number(m.at) || Date.now(),
    fp: String(m.fp || '').slice(0, 64),
    nick: cleanText(m.nick || '').slice(0, 24),
    text: cleanText(m.text || ''),
    emoji: m.emoji === true,
    self: m.self === true,
    img: cleanImg(m.img),
    voice: cleanVoice(m.voice),
    /* 名片和引用也要活过重启：不然「回复的是哪条」一重启就没了 */
    card: P.sanitizeCard(m.card),
    quote: P.sanitizeQuote(m.quote),
    recalled: m.recalled === true
  };
  if (!row.text && !row.img && !row.voice && !row.recalled) return null;
  return row;
}

class RoomChat {
  constructor(o) {
    const opts = o || {};
    this.file = opts.file || '';
    this.safe = (opts.safe && typeof opts.safe.isEncryptionAvailable === 'function') ? opts.safe : null;
    this.canEncrypt = !!(this.safe && this.safe.isEncryptionAvailable());
    this.onError = typeof opts.onError === 'function' ? opts.onError : () => {};
    this.rooms = new Map();   // roomId -> { msgs: [], at }
    this.prefs = {};          // roomId -> true/false
    this.timer = 0;
    this.load();
  }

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
      const prefs = body.prefs && typeof body.prefs === 'object' ? body.prefs : {};
      for (const id of Object.keys(prefs)) {
        if (ROOM_RE.test(id)) this.prefs[id] = prefs[id] === true;
      }
      const rooms = body.rooms && typeof body.rooms === 'object' ? body.rooms : {};
      for (const id of Object.keys(rooms)) {
        if (!ROOM_RE.test(id)) continue;
        const list = rooms[id] && Array.isArray(rooms[id].msgs) ? rooms[id].msgs : [];
        const msgs = [];
        for (const m of list) {
          const row = cleanRow(m);
          if (row) msgs.push(row);
        }
        if (!msgs.length) continue;
        this.rooms.set(id, { msgs: msgs.slice(-MAX_MSGS), at: Number(rooms[id].at) || 0 });
      }
    } catch (e) {}
  }

  prefOf(roomId) {
    return this.prefs[String(roomId || '')] === true;
  }

  setPref(roomId, on) {
    const id = String(roomId || '');
    if (!ROOM_RE.test(id)) return false;
    this.prefs[id] = !!on;
    this.save(true);
    return this.prefOf(id);
  }

  history(roomId) {
    const r = this.rooms.get(String(roomId || ''));
    return r ? r.msgs.map((m) => Object.assign({}, m)) : [];
  }

  put(roomId, msg) {
    const id = String(roomId || '');
    if (!ROOM_RE.test(id)) return { ok: false, reason: 'bad-room' };
    if (!this.prefOf(id)) return { ok: false, reason: 'off' };
    const row = cleanRow(msg);
    if (!row) return { ok: false, reason: 'bad-msg' };
    let r = this.rooms.get(id);
    if (!r) r = { msgs: [], at: 0 };
    const i = r.msgs.findIndex((m) => m.id === row.id);
    if (i >= 0) r.msgs[i] = row;
    else r.msgs.push(row);
    if (r.msgs.length > MAX_MSGS) r.msgs.splice(0, r.msgs.length - MAX_MSGS);
    r.at = Date.now();
    this.rooms.set(id, r);
    this.trimRooms();
    this.save();
    return { ok: true };
  }

  /* 撤回/删除即使关着持久化也要生效，否则重启后消息复活。 */
  recall(roomId, msgId) {
    const id = String(roomId || '');
    const r = this.rooms.get(id);
    if (!r) return { ok: false };
    const hit = r.msgs.find((m) => m.id === String(msgId || ''));
    if (!hit) return { ok: false };
    hit.recalled = true;
    hit.text = '';
    hit.img = null;
    hit.voice = null;
    hit.card = null;
    hit.quote = null;
    hit.emoji = false;
    this.save(true);
    return { ok: true };
  }

  hide(roomId, msgId) {
    const id = String(roomId || '');
    const r = this.rooms.get(id);
    if (!r) return { ok: false };
    const i = r.msgs.findIndex((m) => m.id === String(msgId || ''));
    if (i < 0) return { ok: false };
    r.msgs.splice(i, 1);
    this.save(true);
    return { ok: true };
  }

  clear(roomId) {
    const id = String(roomId || '');
    const had = this.rooms.delete(id);
    this.save(true);
    return { ok: true, n: had ? 1 : 0 };
  }

  trimRooms() {
    if (this.rooms.size <= MAX_ROOMS) return;
    const rows = Array.from(this.rooms.entries()).sort((a, b) => (a[1].at || 0) - (b[1].at || 0));
    for (const [id] of rows.slice(0, this.rooms.size - MAX_ROOMS)) this.rooms.delete(id);
  }

  save(force) {
    if (!this.file) return;
    if (!force) {
      if (this.timer) return;
      this.timer = setTimeout(() => { this.timer = 0; this.flush(); }, 800);
      if (this.timer.unref) this.timer.unref();
      return;
    }
    if (this.timer) { clearTimeout(this.timer); this.timer = 0; }
    this.flush();
  }

  flush() {
    if (!this.file) return;
    try {
      const rooms = {};
      for (const [id, r] of this.rooms) rooms[id] = { msgs: r.msgs.slice(-MAX_MSGS), at: r.at || 0 };
      const body = JSON.stringify({ v: 1, prefs: this.prefs, rooms: rooms });
      let payload = body;
      if (this.canEncrypt) {
        payload = JSON.stringify({
          v: 1, enc: 1,
          data: this.safe.encryptString(body).toString('base64')
        });
      }
      const tmp = this.file + '.tmp';
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(tmp, payload);
      fs.renameSync(tmp, this.file);
    } catch (e) {
      try { this.onError('room-chat-save'); } catch (err) {}
    }
  }
}

module.exports = { RoomChat, MAX_MSGS, MAX_ROOMS };
