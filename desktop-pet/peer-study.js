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

  /* 掉线先保留 120 秒席位：直接关进程来不及发 leave，
     但立刻摘掉会让对方重连后从 0 开始。超时才清。 */
  _presence(room, now) {
    if (!this.session) return false;
    const live = new Set((room.peers || []).map((p) => p.fp));
    const me = this.self().fp;
    live.add(me);
    let changed = S.markPresence(this.session, live, now);
    if (S.expireSeats(this.session, now)) changed = true;
    return changed;
  }

  _broadcast(force) {
    if (!this.session || !this.isHost()) return false;
    const now = this.clock();
    if (!force && now - this.lastBroadcast < BROADCAST_MS) return false;
    this.lastBroadcast = now;
    this.session.rev = (this.session.rev || 0) + 1;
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
    if (!room.joined && !room.peers.length) return { ok: false, reason: 'not-in-room' };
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
    this.hostGoneAt = 0;
    this.lastDoneHandled = 0;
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
    } else {
      const m = S.memberOf(this.session, me.fp);
      m.online = true;
      m.leftAt = 0;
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

  /* 系统睡眠：host 立刻暂停并广播，避免把睡眠时间算成专注；
     普通成员只记下时间点，醒来后发 sync 对齐。 */
  onSuspend() {
    const now = this.clock();
    if (!this.session) return { ok: false };
    this.session.lastTickAt = now;
    if (this.isHost()) {
      if (this.session.phase === S.FOCUS || this.session.phase === S.BREAK) {
        S.pause(this.session, now);
      }
      this._broadcast(true);
    }
    return { ok: true };
  }

  onResume() {
    const now = this.clock();
    if (!this.session) return { ok: false };
    this.session.lastTickAt = now;
    if (this.isHost()) this._broadcast(true);
    else {
      try { this.send({ s: 'sync', sid: this.session.sid }); } catch (e) {}
    }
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
    if (!me || fromFp === me) return { ok: false, reason: 'self' };
    const host = this.isHost();
    const now = this.clock();

    if (wire.s === 'state') {
      if (fromFp !== wire.host) return { ok: false, reason: 'not-authority' };
      /* 两个人几乎同时点「开始」：本地这局如果只有我自己，就让位给
         host 指纹较小的一方，避免房间里出现两份互不相认的会话。
         已经有人加入的会话不让位 —— 那些人已经在看这个倒计时了。 */
      if (this.session && this.session.sid !== wire.sid) {
        const alone = (this.session.members || []).length <= 1;
        if (!alone || this.session.hostFp <= wire.host) return { ok: false, reason: 'other-session' };
        this.log('study-yield sid=' + this.session.sid + ' to=' + wire.sid);
        this.session = null;
        this.clearedAt = 0;
      }
      /* 同一个 sid 换个 host 来发 = 想抢权威。直接拒，不交给 applyState 静默忽略。 */
      if (this.session && wire.host !== this.session.hostFp) return { ok: false, reason: 'not-authority' };
      /* 旧 revision 不能把新状态覆盖回去。 */
      if (this.session && (wire.rev || 0) < (this.session.rev || 0)) return { ok: false, reason: 'stale-rev' };
      const before = this.session;
      const prevDone = before ? (before.doneRound || 0) : 0;
      this.session = S.applyState(this.session, wire, now, me, 0);
      if (!this.session) return { ok: false, reason: 'bad-state' };
      if (!before) {
        this.roomId = this.room().roomId;
        this.log('study-adopt sid=' + this.session.sid + ' host=' + wire.host);
      }
      /* 非 host：看到新的一轮完成，按 host 的参与位图核对「我」的配对，
         只记自己这一侧的账。重复 state 不会重复记。 */
      const done = this.session.doneRound || 0;
      if (done > prevDone && done > (this.lastDoneHandled || 0)) {
        this.lastDoneHandled = done;
        const peers = S.validPeersFor(this.session, me);
        if (peers.length) {
          try {
            this.onRound({
              sid: this.session.sid, round: done,
              roundMin: this.session.mode.focus,
              breakMin: this.session.mode.break,
              last: this.session.phase === S.DONE,
              validCount: S.popcount(this.session.validMask),
              hostFp: this.session.hostFp, members: peers
            });
          } catch (e) {}
        }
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
      this._presence(this.room(), now);
      if (S.memberOf(this.session, fromFp)) return { ok: true, duplicate: true };
      if (this.session.members.length >= S.LIMITS.maxMembers) {
        /* 满员要明确回绝：否则对方会一直显示「已加入」但永远没有倒计时。 */
        this.log('study-join-full fp=' + fromFp);
        return { ok: false, reason: 'full' };
      }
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
          S.finish(this.session, now, 'host-leave');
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

    if (this.isHost()) {
      this._presence(room, now);
      const live = new Set(room.peers.map((p) => p.fp));
      live.add(this.self().fp);
      S.track(this.session, now, live);
    }
    const r = S.tick(this.session, now);
    if (!r.changed) {
      this._broadcast(false);
      return;
    }

    if (r.completedRound) {
      const me = this.self();
      /* 只记「和我有有效配对」的人：加入太晚、离线太久都不算。 */
      const peers = S.validPeersFor(this.session, me.fp);
      if (peers.length) {
        try {
          this.onRound({
            sid: this.session.sid,
            round: r.completedRound,
            roundMin: this.session.mode.focus,
            breakMin: this.session.mode.break,
            last: !!r.ended,
            validCount: r.valid.length,
            hostFp: this.session.hostFp,
            members: peers
          });
        } catch (e) {}
      }
      this.log('study-round-done round=' + r.completedRound + ' valid=' + r.valid.length);
    }
    if (r.ended) this.log('study-done sid=' + this.session.sid);
    this._broadcast(true);
    this._finishIfDone(now);
  }

  /* 同小游戏：状态查询不抛异常，失败也要给面板一个能说的 reason。 */
  status() {
    try { return this._status(); }
    catch (e) {
      this.log('study-status-fail:' + String((e && e.message) || e).slice(0, 100));
      return { ok: false, reason: 'status-fail' };
    }
  }

  _status() {
    const now = this.clock();
    const room = this.room();
    const v = S.view(this.session, now);
    const me = this.self();
    const canStart = !!(roomReady(room) && me.fp && !this.session);
    let reason = '';
    if (!room.joined && !room.peers.length) reason = 'not-in-room';
    else if (!room.peers.length) reason = 'no-friend';
    else if (!me.fp) reason = 'no-identity';
    else if (this.session) reason = 'busy';
    return {
      ok: true,
      view: v,
      /* 有同房的人就等于在房里：joined 来自渲染层快照，偶尔晚一帧。 */
      room: { joined: !!(room.joined || room.peers.length), roomId: room.roomId, count: room.peers.length },
      canStart: canStart,
      reason: canStart ? '' : reason
    };
  }
}

/* 单独抽出来只是为了让 canStart 的表达式读得懂：
   进房 + 至少一个真人 + 没有正在进行的会话。 */
function roomReady(room) {
  return !!(room && (room.joined || (room.peers && room.peers.length)) && room.peers && room.peers.length);
}

module.exports = { StudyService };
