/* ============================================================
 * 联机自习室 · 主进程服务（M1）
 * ------------------------------------------------------------
 * 只管三件事：谁在会话里、现在该播什么、什么时候该把状态广播出去。
 * 规则全在 study-session.js（纯函数）；这里不碰 DOM，也不 require Electron，
 * 方便 node --test 直接构造。
 *
 * authority：房间里的发起人（host）是唯一能改状态的人。
 * 其他人的 join/leave 只是请求，host 收到后更新成员表再广播。
 * ============================================================ */
'use strict';

const crypto = require('crypto');
const S = require('./study-session');

const BROADCAST_MS = 10 * 1000;
const KEEP_DONE_MS = 5 * 60 * 1000;

function newSid() {
  return crypto.randomBytes(8).toString('base64url');
}

class StudyService {
  /**
   * @param {object} opts
   *   clock()            当前时间（毫秒）
   *   getSelf()          { fp, nick }
   *   getRoom()          { joined, roomId, peers:[{fp,nick}] }
   *   send(payload)      把 study 载荷广播给同房的人
   *   onRound(info)      一轮专注走完（给火花系统留的接口，现在只记日志）
   *   log(line)          诊断日志
   */
  constructor(opts) {
    const o = opts || {};
    this.clock = o.clock || (() => Date.now());
    this.getSelf = o.getSelf || (() => ({ fp: '', nick: '' }));
    this.getRoom = o.getRoom || (() => ({ joined: false, roomId: '', peers: [] }));
    this.send = o.send || (() => false);
    this.onRound = o.onRound || (() => {});
    this.log = o.log || (() => {});

    this.session = null;
    this.roomId = '';
    this.lastBroadcast = 0;
    this.clearedAt = 0;
    this.hostGoneAt = 0;
    this.timer = setInterval(() => this.tick(), 1000);
    if (this.timer.unref) this.timer.unref();
  }

  dispose() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.session = null;
  }

  self() {
    const me = this.getSelf() || {};
    return { fp: String(me.fp || ''), nick: String(me.nick || '') };
  }

  isHost() {
    return !!(this.session && this.session.hostFp === this.self().fp);
  }

  room() {
    const r = this.getRoom() || {};
    return {
      joined: !!r.joined,
      roomId: String(r.roomId || ''),
      peers: Array.isArray(r.peers) ? r.peers : []
    };
  }

  /* host 广播前先把「已经不在房间里的人」摘掉。
     不这么做的话，对方直接关掉进程、来不及发 leave，会永远留在成员表里。 */
  _prune(room) {
    if (!this.session) return false;
    const live = new Set((room.peers || []).map((p) => p.fp));
    const me = this.self().fp;
    let changed = false;
    this.session.members = this.session.members.filter((m) => {
      if (m.fp === this.session.hostFp || m.fp === me) return true;
      if (live.has(m.fp)) return true;
      changed = true;
      return false;
    });
    return changed;
  }

  _broadcast(force) {
    if (!this.session || !this.isHost()) return false;
    const now = this.clock();
    if (!force && now - this.lastBroadcast < BROADCAST_MS) return false;
    this.lastBroadcast = now;
    try {
      return this.send(S.toWire(this.session, now)) !== false;
    } catch (e) {
      this.log('study-broadcast-fail:' + String((e && e.message) || e).slice(0, 80));
      return false;
    }
  }

  _finishIfDone(now) {
    if (this.session && this.session.phase === S.DONE && !this.clearedAt) {
      this.clearedAt = now + KEEP_DONE_MS;
    }
  }

  create(arg) {
    const q = arg || {};
    const room = this.room();
    const me = this.self();
    if (!me.fp) return { ok: false, reason: 'no-identity' };
    if (!room.joined) return { ok: false, reason: 'not-in-room' };
    if (!room.peers.length) return { ok: false, reason: 'no-friend' };
    if (this.session) return { ok: false, reason: 'busy' };
    const mode = S.normMode(q.mode);
    const rounds = Math.round(Number(q.rounds) || 4);
    const s = S.create({
      sid: newSid(),
      hostFp: me.fp,
      hostNick: me.nick,
      selfFp: me.fp,
      mode: [mode.focus, mode.break],
      rounds: rounds,
      autoAdvance: q.autoAdvance !== false,
      now: this.clock()
    });
    if (!s) return { ok: false, reason: 'bad-session' };
    this.session = s;
    this.roomId = room.roomId;
    this.clearedAt = 0;
    this.log('study-create sid=' + s.sid + ' mode=' + mode.focus + '/' + mode.break + ' rounds=' + s.rounds);
    this._broadcast(true);
    return { ok: true, view: this.status().view };
  }

  join() {
    if (!this.session) return { ok: false, reason: 'no-session' };
    const me = this.self();
    if (!me.fp) return { ok: false, reason: 'no-identity' };
    if (this.isHost()) return { ok: true, view: this.status().view };
    if (!S.memberOf(this.session, me.fp)) {
      S.addMember(this.session, me.fp, me.nick, this.clock());
    }
    const sent = this.send({ s: 'join', sid: this.session.sid, nick: me.nick });
    this.log('study-join sid=' + this.session.sid + ' sent=' + (sent !== false));
    return { ok: true, view: this.status().view };
  }

  leave() {
    if (!this.session) return { ok: true };
    const me = this.self();
    if (this.isHost()) return this.end('host-leave');
    const sid = this.session.sid;
    try { this.send({ s: 'leave', sid: sid, nick: me.nick }); } catch (e) {}
    this.session = null;
    this.clearedAt = 0;
    this.log('study-leave sid=' + sid);
    return { ok: true };
  }

  pause() {
    if (!this.isHost()) return { ok: false, reason: 'not-host' };
    if (!S.pause(this.session, this.clock())) return { ok: false, reason: 'not-running' };
    this._broadcast(true);
    return { ok: true, view: this.status().view };
  }

  resume() {
    if (!this.isHost()) return { ok: false, reason: 'not-host' };
    if (!S.resume(this.session, this.clock())) return { ok: false, reason: 'not-paused' };
    this._broadcast(true);
    return { ok: true, view: this.status().view };
  }

  skip() {
    if (!this.isHost()) return { ok: false, reason: 'not-host' };
    const r = S.skip(this.session, this.clock());
    if (!r.changed) return { ok: false, reason: 'not-running' };
    this._broadcast(true);
    this._finishIfDone(this.clock());
    return { ok: true, view: this.status().view };
  }

  end(reason) {
    if (!this.session) return { ok: true };
    if (!this.isHost()) return { ok: false, reason: 'not-host' };
    const sid = this.session.sid;
    try { this.send({ s: 'end', sid: sid, why: String(reason || '').slice(0, 24) }); } catch (e) {}
    this.session = null;
    this.clearedAt = 0;
    this.log('study-end sid=' + sid + ' why=' + (reason || ''));
    return { ok: true };
  }

  /* 收到房间里的 study 消息。fromFp 必须是已验证的成员指纹。 */
  onRemote(raw, fromFp) {
    const wire = S.sanitizeWire(raw);
    if (!wire) return { ok: false, reason: 'bad-payload' };
    const me = this.self().fp;
    const host = this.isHost();
    const now = this.clock();

    if (wire.s === 'state') {
      if (fromFp !== wire.host) return { ok: false, reason: 'not-authority' };
      if (this.session && this.session.sid !== wire.sid) return { ok: false, reason: 'other-session' };
      /* 同一个 sid 换个 host 来发 = 想抢权威。直接拒，不交给 applyState 静默忽略。 */
      if (this.session && wire.host !== this.session.hostFp) return { ok: false, reason: 'not-authority' };
      const before = this.session;
      this.session = S.applyState(this.session, wire, now, me, 0);
      if (!this.session) return { ok: false, reason: 'bad-state' };
      if (!before) {
        this.roomId = this.room().roomId;
        this.log('study-adopt sid=' + this.session.sid + ' host=' + wire.host);
      }
      this.clearedAt = 0;
      return { ok: true };
    }

    if (wire.s === 'end') {
      if (!this.session || this.session.sid !== wire.sid) return { ok: false, reason: 'stale' };
      if (fromFp !== this.session.hostFp) return { ok: false, reason: 'not-authority' };
      this.session = null;
      this.clearedAt = 0;
      return { ok: true };
    }

    if (!host || !this.session) return { ok: false, reason: 'not-authority' };
    if (wire.sid !== this.session.sid) return { ok: false, reason: 'stale' };
    if (wire.s === 'join') {
      this._prune(this.room());
      if (S.addMember(this.session, fromFp, wire.nick, now)) {
        this.log('study-join-in fp=' + fromFp);
        this._broadcast(true);
      }
      return { ok: true };
    }
    if (wire.s === 'leave') {
      if (S.removeMember(this.session, fromFp)) {
        this.log('study-leave-in fp=' + fromFp);
        this._broadcast(true);
      }
      return { ok: true };
    }
    if (wire.s === 'sync') {
      this._broadcast(true);
      return { ok: true };
    }
    return { ok: false, reason: 'unknown' };
  }

  tick() {
    const now = this.clock();
    if (!this.session) return;
    const room = this.room();

    /* 换房：旧房的会话不能带到新房。 */
    if (this.roomId && room.roomId && room.roomId !== this.roomId) {
      this.log('study-room-change:' + this.roomId + '->' + room.roomId);
      this.session = null;
      this.clearedAt = 0;
      return;
    }

    /* 非 host：host 不在房间里了。当前轮可以本地走完，但下一轮不再开始。 */
    if (!this.isHost()) {
      const hasHost = room.peers.some((p) => p.fp === this.session.hostFp);
      this.session.hostOnline = !!hasHost;
      if (!hasHost && this.session.phase !== S.DONE) {
        /* 只是标记，不在这里结束：用户还在看倒计时。
           120 秒后仍没回来，本地收尾，避免永远挂着一个「待确认」。 */
        this.hostGoneAt = this.hostGoneAt || now;
        if (now - this.hostGoneAt > 120 * 1000) {
          S.finish(this.session, now);
        }
      } else {
        this.hostGoneAt = 0;
      }
    }

    if (this.session.phase === S.DONE) {
      this._finishIfDone(now);
      if (this.clearedAt && now >= this.clearedAt) {
        this.session = null;
        this.clearedAt = 0;
      }
      return;
    }

    const r = S.tick(this.session, now);
    if (!r.changed) {
      this._broadcast(false);
      return;
    }

    if (r.completedRound) {
      const me = this.self();
      const m = S.memberOf(this.session, me.fp);
      if (m) m.roundsDone = (m.roundsDone || 0) + 1;
      /* 只有真正走完的一轮才记账；skip 返回 0，不算。 */
      try {
        this.onRound({
          sid: this.session.sid,
          round: r.completedRound,
          roundMin: this.session.mode.focus,
          hostFp: this.session.hostFp,
          members: this.session.members.map((m) => m.fp)
        });
      } catch (e) {}
      this.log('study-round-done round=' + r.completedRound + ' min=' + this.session.mode.focus);
    }
    if (r.ended) this.log('study-done sid=' + this.session.sid);
    this._broadcast(true);
    this._finishIfDone(now);
  }

  status() {
    const now = this.clock();
    const room = this.room();
    const v = S.view(this.session, now);
    const me = this.self();
    const canStart = !!(roomReady(room) && me.fp && !this.session);
    let reason = '';
    if (!room.joined) reason = 'not-in-room';
    else if (!room.peers.length) reason = 'no-friend';
    else if (!me.fp) reason = 'no-identity';
    else if (this.session) reason = 'busy';
    return {
      ok: true,
      view: v,
      room: { joined: room.joined, roomId: room.roomId, count: room.peers.length },
      canStart: canStart,
      reason: canStart ? '' : reason
    };
  }
}

/* 单独抽出来只是为了让 canStart 的表达式读得懂：
   进房 + 至少一个真人 + 没有正在进行的会话。 */
function roomReady(room) {
  return !!(room && room.joined && room.peers && room.peers.length);
}

module.exports = { StudyService };
