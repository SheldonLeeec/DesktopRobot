'use strict';
/* ============================================================
 * 群列表（多群聊的本地索引）
 * ------------------------------------------------------------
 * 当前客户端同一时间只连一个房间（Trystero 单连接）。这里存的是
 * 「我去过哪些群」：邀请码、本地群名、上次看到的人数、免打扰、
 * 我在这个群的昵称、上次离开时的未读。
 *
 * 关键约束：
 *   - 邀请码里带房间密码，整份文件必须走 safeStorage 加密；
 *     加密不可用时不落盘（宁可这次会话丢列表，也不能明文写钥匙）。
 *   - 群名是本地备注，不广播、不签名；对方看不到你给它起的名字。
 *   - 最多 20 个，和 RoomChat 的上限保持一致。
 * ============================================================ */
const fs = require('fs');
const path = require('path');

const MAX_GROUPS = 20;
const ROOM_RE = /^[-\w]{6,64}$/;
const MAX_INVITE = 512;
const MAX_NAME = 16;
const MAX_NICK = 24;

function cleanText(s, max) {
  return Array.from(String(s == null ? '' : s)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()).slice(0, max).join('');
}

function cleanRow(r) {
  if (!r || typeof r !== 'object') return null;
  const roomId = String(r.roomId || '');
  if (!ROOM_RE.test(roomId)) return null;
  const invite = String(r.invite || '').slice(0, MAX_INVITE);
  return {
    roomId: roomId,
    invite: invite,
    name: cleanText(r.name, MAX_NAME) || ('群聊 ' + roomId.slice(0, 4)),
    alias: cleanText(r.alias, MAX_NAME),
    addedAt: Math.max(0, Number(r.addedAt) || 0),
    lastAt: Math.max(0, Number(r.lastAt) || 0),
    lastCount: Math.max(0, Math.min(99, Math.round(Number(r.lastCount) || 0))),
    lastCountAt: Math.max(0, Number(r.lastCountAt) || 0),
    muted: r.muted === true,
    roomNick: cleanText(r.roomNick, MAX_NICK),
    unread: Math.max(0, Math.min(999, Math.round(Number(r.unread) || 0))),
    /* 发过邀请、还没连上的好友。只用于「聊天信息」里显示「待加入」，
       不是成员表：对方没连上就是没连上，不能假装已经进群。 */
    invited: Array.isArray(r.invited)
      ? r.invited
        .filter((x) => x && /^[\w-]{22}$/.test(String(x.fp || '')))
        .slice(0, 20)
        .map((x) => ({ fp: String(x.fp), at: Math.max(0, Number(x.at) || 0) }))
      : [],
    /* 本机见过的成员名册：对方离线后靠它把人留在「聊天信息」里。
       不是权威名单 —— P2P 没有服务器，只能记住自己亲眼见过的人。 */
    members: Array.isArray(r.members)
      ? r.members
        .filter((m) => m && /^[\w-]{22}$/.test(String(m.fp || '')))
        .slice(0, 100)
        .map((m) => ({
          fp: String(m.fp),
          nick: cleanText(m.nick, 24),
          at: Math.max(0, Number(m.at) || 0)
        }))
      : []
  };
}

class PeerGroups {
  constructor(o) {
    const opts = o || {};
    this.file = opts.file || '';
    this.safe = (opts.safe && typeof opts.safe.isEncryptionAvailable === 'function') ? opts.safe : null;
    this.canEncrypt = !!(this.safe && this.safe.isEncryptionAvailable());
    this.onError = typeof opts.onError === 'function' ? opts.onError : () => {};
    this.rows = new Map();
    /* 固定大厅：不落盘、不可改名/删除；人数与未读只活在这次会话里。 */
    this.lobby = opts.lobby || null;
    this.lobbyCount = 0;
    this.lobbyAt = 0;
    this.lobbyUnread = 0;
    /* 大厅的免打扰要跨重启：它不是真实行，状态单独存在文件的 lobby 字段里。 */
    this.lobbyMuted = false;
    this.timer = 0;
    this.load();
  }

  isLobby(roomId) {
    return !!(this.lobby && String(roomId || '') === String(this.lobby.roomId));
  }

  lobbyRow() {
    if (!this.lobby) return null;
    return {
      roomId: String(this.lobby.roomId),
      invite: String(this.lobby.invite || ''),
      name: '大厅',
      alias: '大厅',
      lobby: true,
      addedAt: 0,
      lastAt: this.lobbyAt || 0,
      lastCount: this.lobbyCount || 0,
      lastCountAt: this.lobbyAt || 0,
      maxPeople: Math.max(0, Number(this.lobby.maxPeople) || 0),
      muted: this.lobbyMuted === true,
      roomNick: '',
      unread: this.lobbyUnread || 0,
      invited: [],
      members: []
    };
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
      this.lobbyMuted = !!(body && body.lobby && body.lobby.muted === true);
      const list = body && Array.isArray(body.groups) ? body.groups : [];
      for (const item of list.slice(0, MAX_GROUPS)) {
        const row = cleanRow(item);
        if (row) this.rows.set(row.roomId, row);
      }
    } catch (e) {}
  }

  save(force) {
    if (!this.file) return;
    if (!this.canEncrypt) return;
    if (!force) {
      if (this.timer) return;
      this.timer = setTimeout(() => { this.timer = 0; this.flush(); }, 500);
      if (this.timer.unref) this.timer.unref();
      return;
    }
    if (this.timer) { clearTimeout(this.timer); this.timer = 0; }
    this.flush();
  }

  flush() {
    if (!this.file || !this.canEncrypt) return;
    try {
      /* 只落真实群：大厅是虚拟行，写进去下次启动会变成一条看不见的脏数据，
         还会占掉 20 个名额里的一个。 */
      const body = JSON.stringify({
        v: 1,
        groups: this.list().filter((r) => !r.lobby),
        lobby: { muted: this.lobbyMuted === true }
      });
      const payload = JSON.stringify({
        v: 1, enc: 1,
        data: this.safe.encryptString(body).toString('base64')
      });
      const tmp = this.file + '.tmp';
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(tmp, payload);
      fs.renameSync(tmp, this.file);
    } catch (e) {
      try { this.onError('groups-save'); } catch (err) {}
    }
  }

  list() {
    const out = Array.from(this.rows.values())
      .filter((r) => !this.isLobby(r.roomId))
      .sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0))
      .map((r) => Object.assign({}, r));
    /* 大厅固定排最前：它是「公共入口」，不该被最近使用顺序挤到下面。 */
    const lobby = this.lobbyRow();
    if (lobby) out.unshift(lobby);
    return out;
  }

  get(roomId) {
    if (this.isLobby(roomId)) return this.lobbyRow();
    const r = this.rows.get(String(roomId || ''));
    return r ? Object.assign({}, r) : null;
  }

  /* 建房/进房都走这里。已存在时不覆盖用户改过的群名和别名。 */
  upsert(o) {
    const q = o || {};
    const roomId = String(q.roomId || '');
    if (!ROOM_RE.test(roomId)) return { ok: false, reason: 'bad-room' };
    /* 大厅是固定项，不写进 users 的群列表 */
    if (this.isLobby(roomId)) return { ok: true, row: this.lobbyRow() };
    const now = Date.now();
    let row = this.rows.get(roomId);
    if (!row) {
      if (this.rows.size >= MAX_GROUPS) {
        /* 淘汰最久没去的；当前这间刚进来，一定有 lastAt。 */
        const oldest = Array.from(this.rows.values()).sort((a, b) => (a.lastAt || 0) - (b.lastAt || 0))[0];
        if (oldest) this.rows.delete(oldest.roomId);
      }
      row = {
        roomId: roomId,
        invite: String(q.invite || '').slice(0, MAX_INVITE),
        name: cleanText(q.name, MAX_NAME) || ('群聊 ' + roomId.slice(0, 4)),
        alias: '',
        addedAt: now,
        lastAt: now,
        lastCount: 0,
        lastCountAt: 0,
        muted: false,
        roomNick: '',
        unread: 0,
        invited: [],
        members: []
      };
      this.rows.set(roomId, row);
    } else {
      if (q.invite) row.invite = String(q.invite).slice(0, MAX_INVITE);
      if (q.name && !row.alias && row.name.startsWith('群聊 ')) row.name = cleanText(q.name, MAX_NAME);
      row.lastAt = now;
    }
    this.save(true);
    return { ok: true, row: Object.assign({}, row) };
  }

  /* 记下「这次真的看到他在房里」的人。离线后就靠这份名册继续显示，
     而不是一离线就从成员列表里消失。 */
  seenMembers(roomId, list) {
    const r = this.rows.get(String(roomId || ''));
    if (!r) return { ok: false, reason: 'not-found' };
    const now = Date.now();
    const map = new Map((r.members || []).map((m) => [m.fp, m]));
    for (const it of (Array.isArray(list) ? list : [])) {
      const fp = String((it && it.fp) || '');
      if (!/^[\w-]{22}$/.test(fp)) continue;
      const old = map.get(fp) || {};
      const nick = cleanText(it && it.nick, 24) || old.nick || '';
      map.set(fp, { fp: fp, nick: nick, at: now });
    }
    r.members = Array.from(map.values())
      .sort((a, b) => (b.at || 0) - (a.at || 0))
      .slice(0, 100);
    this.save();
    return { ok: true, count: r.members.length };
  }

  /* 发过邀请就记下来：抽屉里先显示「待加入」，等对方真的连上再变成成员。
     7 天后自动过期，避免半年前的邀请一直挂着。 */
  markInvited(roomId, fps) {
    const r = this.rows.get(String(roomId || ''));
    if (!r) return { ok: false, reason: 'not-found' };
    const now = Date.now();
    const list = (r.invited || []).filter((x) => now - (x.at || 0) < 7 * 86400000);
    for (const fp of (Array.isArray(fps) ? fps : [fps])) {
      const id = String(fp || '');
      if (!/^[\w-]{22}$/.test(id)) continue;
      if (list.some((x) => x.fp === id)) continue;
      list.push({ fp: id, at: now });
    }
    r.invited = list.slice(-20);
    this.save();
    return { ok: true, invited: r.invited.length };
  }

  /* 对方真的进群了：把「待加入」标记去掉。 */
  clearInvited(roomId, fps) {
    const r = this.rows.get(String(roomId || ''));
    if (!r) return { ok: false, reason: 'not-found' };
    const gone = new Set((Array.isArray(fps) ? fps : [fps]).map((x) => String(x || '')));
    const before = (r.invited || []).length;
    r.invited = (r.invited || []).filter((x) => !gone.has(x.fp));
    if (r.invited.length !== before) this.save();
    return { ok: true };
  }

  rename(roomId, alias) {
    if (this.isLobby(roomId)) return { ok: false, reason: 'lobby-fixed' };
    const r = this.rows.get(String(roomId || ''));
    if (!r) return { ok: false, reason: 'not-found' };
    r.alias = cleanText(alias, MAX_NAME);
    this.save(true);
    return { ok: true, alias: r.alias };
  }

  setNick(roomId, nick) {
    if (this.isLobby(roomId)) return { ok: false, reason: 'lobby-fixed' };
    const r = this.rows.get(String(roomId || ''));
    if (!r) return { ok: false, reason: 'not-found' };
    r.roomNick = cleanText(nick, MAX_NICK);
    this.save(true);
    return { ok: true, roomNick: r.roomNick };
  }

  setMuted(roomId, on) {
    /* 大厅可以免打扰：它是公共频道，最需要这个开关。状态单独存，不写进群列表行。 */
    if (this.isLobby(roomId)) {
      this.lobbyMuted = on === true;
      this.save(true);
      return { ok: true, muted: this.lobbyMuted };
    }
    const r = this.rows.get(String(roomId || ''));
    if (!r) return { ok: false, reason: 'not-found' };
    r.muted = !!on;
    this.save(true);
    return { ok: true, muted: r.muted };
  }

  /* 只在人数变化或超过 30 秒时才写盘：成员进出可能连续触发。
     未读一起带过来：免打扰的群靠它显示灰点，不能等下次切回来才知道。 */
  touch(roomId, count, unread) {
    if (this.isLobby(roomId)) {
      this.lobbyAt = Date.now();
      this.lobbyCount = Math.max(0, Math.min(99, Math.round(Number(count) || 0)));
      if (unread != null) this.lobbyUnread = Math.max(0, Math.min(999, Math.round(Number(unread) || 0)));
      return { ok: true };
    }
    const r = this.rows.get(String(roomId || ''));
    if (!r) return { ok: false, reason: 'not-found' };
    const now = Date.now();
    const n = Math.max(0, Math.min(99, Math.round(Number(count) || 0)));
    r.lastAt = now;
    if (unread != null) {
      const u = Math.max(0, Math.min(999, Math.round(Number(unread) || 0)));
      if (u !== r.unread) { r.unread = u; this.save(); }
    }
    if (n !== r.lastCount || now - (r.lastCountAt || 0) > 30000) {
      r.lastCount = n;
      r.lastCountAt = now;
      this.save();
    }
    return { ok: true };
  }

  setUnread(roomId, n) {
    if (this.isLobby(roomId)) {
      this.lobbyUnread = Math.max(0, Math.min(999, Math.round(Number(n) || 0)));
      return { ok: true };
    }
    const r = this.rows.get(String(roomId || ''));
    if (!r) return { ok: false, reason: 'not-found' };
    const v = Math.max(0, Math.min(999, Math.round(Number(n) || 0)));
    if (v === r.unread) return { ok: true };
    r.unread = v;
    this.save();
    return { ok: true };
  }

  markRead(roomId) {
    if (this.isLobby(roomId)) { this.lobbyUnread = 0; return { ok: true }; }
    const r = this.rows.get(String(roomId || ''));
    if (!r) return { ok: false, reason: 'not-found' };
    if (r.unread === 0) return { ok: true };
    r.unread = 0;
    this.save(true);
    return { ok: true };
  }

  remove(roomId) {
    if (this.isLobby(roomId)) return { ok: false, reason: 'lobby-fixed' };
    const had = this.rows.delete(String(roomId || ''));
    if (had) this.save(true);
    return { ok: had };
  }

  flushNow() { this.save(true); }
}

module.exports = { PeerGroups, cleanText, MAX_GROUPS, MAX_INVITE };
