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
const CHUNK_TIMEOUT = 60000;
const RETRY_MS = 12000;
const EXPIRE_MS = 24 * 3600 * 1000;
const VOICE_MIME = /^audio\/(webm|ogg|mp4|x-m4a|mpeg)$/;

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

class Dm {
  constructor(o) {
    const opts = o || {};
    this.file = opts.file || '';
    this.friends = opts.friends || null;
    this.voice = opts.voice || null;
    /* 和好友列表用同一把系统钥匙：聊天记录比好友名单更私密，
       能加密就不要明文躺在 userData 里。测试里不传，退回明文。 */
    this.safe = (opts.safe && typeof opts.safe.isEncryptionAvailable === 'function') ? opts.safe : null;
    /* 可用性只问一次：每次落盘都问一遍既慢又会刷弃用警告 */
    this.canEncrypt = !!(this.safe && this.safe.isEncryptionAvailable());
    this.notify = typeof opts.notify === 'function' ? opts.notify : () => {};
    this.autoFlush = opts.autoFlush !== false;
    this.rows = new Map();      // fp -> { msgs: [] }
    this.owner = '';
    this.reading = '';          // 面板当前正在看哪个好友的会话
    this.pending = new Map();   // 消息 id -> { fp, due, tries }
    this.chunks = new Map();    // fp|iid -> 收语音的聚合行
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
      this.owner = String(body.owner || raw.owner || '');
      const rows = body.rows && typeof body.rows === 'object' ? body.rows : {};
      for (const fp of Object.keys(rows)) {
        if (!ID_RE.test(fp)) continue;
        const list = rows[fp] && Array.isArray(rows[fp].msgs) ? rows[fp].msgs : [];
        const msgs = [];
        for (const m of list) {
          if (!m || !ID_RE.test(String(m.id || ''))) continue;
          const row = {
            id: String(m.id),
            at: Number(m.at) || Date.now(),
            self: m.self === true,
            text: cleanText(m.text || ''),
            voice: cleanVoice(m.voice),
            st: m.st === 'sent' || m.st === 'failed' ? m.st : 'queued',
            unread: m.unread === true
          };
          if (!row.text && !row.voice) continue;
          msgs.push(row);
        }
        if (msgs.length) this.rows.set(fp, { msgs: msgs.slice(-MAX_MSGS) });
        if (this.rows.size >= 40) break;
      }
    } catch (e) {}
  }

  save() {
    if (!this.file) return;
    try {
      const rows = {};
      for (const [fp, row] of this.rows) rows[fp] = { msgs: row.msgs.slice(-MAX_MSGS) };
      const body = JSON.stringify({ v: 1, owner: this.owner, rows: rows });
      let out = body;
      if (this.canEncrypt) {
        out = JSON.stringify({
          v: 1, enc: 1, owner: this.owner,
          data: this.safe.encryptString(body).toString('base64')
        });
      }
      const tmp = this.file + '.tmp';
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(tmp, out);
      fs.renameSync(tmp, this.file);
    } catch (e) {}
  }

  setOwner(fp) {
    if (!fp || fp === this.owner) return;
    /* 身份换了（换了机器 / 清过配置）：旧会话不再属于这个人，清掉。 */
    if (this.owner) { this.rows.clear(); this.pending.clear(); this.chunks.clear(); }
    this.owner = fp;
    this.save();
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
    this.save();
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

  markRead(fp) {
    const r = this.rows.get(String(fp || ''));
    if (!r) return 0;
    let changed = 0;
    for (const m of r.msgs) if (m.unread) { m.unread = false; changed++; }
    if (changed) this.save();
    return changed;
  }

  setReading(fp, on) {
    const next = on ? String(fp || '') : '';
    this.reading = next;
    if (next) this.markRead(next);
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
        lastAt: last.at,
        lastKind: last.voice ? 'voice' : 'text',
        lastText: last.voice ? '[语音]' : String(last.text || '').slice(0, 40),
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

  sendText(fp, text) {
    const who = String(fp || '');
    const bad = this.friendOk(who);
    if (!who || bad) return { ok: false, reason: bad || 'bad-fp' };
    const body = cleanText(text);
    if (!body) return { ok: false, reason: 'empty' };
    const msg = { id: rid(), at: Date.now(), self: true, text: body, voice: null, st: 'queued' };
    this.push(who, msg);
    this.save();
    /* 第一次不看在不在线，直接试一把：好友通道可能已经连着，
       只是 presence 还没走到（最多能省 15 秒的等待）。
       投不出去也没关系，回执没来就留在队列里。 */
    this.attempt(who, msg, true);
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
      id: iid, at: Date.now(), self: true, text: '',
      voice: { id: iid, dur: saved.dur, pk: P.packPeaks(saved.peaks, 32) },
      st: 'queued'
    };
    this.push(who, msg);
    this.save();
    this.attempt(who, msg, true);
    return { ok: true, id: iid };
  }

  /* 真正投递。投不出去不报错：留在队列里等对方上线。 */
  attempt(fp, msg, force) {
    if (!msg || !msg.self || msg.st === 'sent') return false;
    if (!force && !this.online(fp)) {
      msg.st = 'queued';
      return false;
    }
    if (msg.text) {
      this.friends.send(fp, 'dm', { mid: msg.id, text: msg.text, at: msg.at });
    } else if (msg.voice) {
      this.sendVoiceChunks(fp, msg);
    } else {
      return false;
    }
    /* 通道是同步的时候（测试里的假传输、同机直连），回执可能在 send() 里
       就已经回来了；这时候再挂重试只会留下一条永远不用的记录。 */
    if (msg.st === 'sent') { this.pending.delete(msg.id); return true; }
    const prev = this.pending.get(msg.id);
    this.pending.set(msg.id, { fp: fp, due: Date.now() + RETRY_MS, tries: (prev ? prev.tries : 0) + 1 });
    return true;
  }

  sendVoiceChunks(fp, msg) {
    if (!this.voice) return;
    const got = this.voice.src(msg.voice.id);
    if (!got || !got.ok) return;
    const m = /^data:(audio\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(got.data);
    if (!m || !VOICE_MIME.test(m[1])) return;
    const b64 = m[2];
    if (b64.length > VOICE_MAX_B64) return;
    const n = Math.ceil(b64.length / DM_CHUNK);
    if (!n || n > VOICE_MAX_CHUNKS) return;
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
    return false;
  }

  receiveText(fp, m) {
    const q = m.data || {};
    const mid = String(q.mid || '');
    if (!ID_RE.test(mid)) return false;
    const text = cleanText(q.text);
    if (!text) return false;
    if (this.has(fp, mid)) { this.ack(fp, mid, true); return true; }
    const msg = {
      id: mid,
      at: Math.max(0, Math.min(Date.now() + 60000, Number(q.at) || Date.now())),
      self: false, text: text, voice: null,
      unread: this.reading !== fp
    };
    this.push(fp, msg);
    this.save();
    this.ack(fp, mid, true);
    this.notify({ fp: fp, nick: this.nickOf(fp), kind: 'text', text: text });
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

    const key = fp + '|' + iid;
    let row = this.chunks.get(key);
    if (!row) {
      /* 同时收的语音最多 4 条：多人一起发时不至于把内存吃光 */
      if (this.chunks.size >= 4) this.dropChunk(this.chunks.keys().next().value);
      row = { iid: iid, fp: fp, n: n, mime: mime, parts: new Array(n), got: 0, bytes: 0, dur: 0, pk: '' };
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
      id: row.iid, at: Date.now(), self: false, text: '',
      voice: { id: row.iid, dur: saved.dur, pk: row.pk || P.packPeaks(saved.peaks, 32) },
      unread: this.reading !== fp
    };
    this.push(fp, msg);
    this.save();
    this.ack(fp, row.iid, true);
    this.notify({ fp: fp, nick: this.nickOf(fp), kind: 'voice', text: '[语音]' });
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
        if (msg.st !== 'sent') { msg.st = 'sent'; this.save(); }
        break;
      }
    }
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
