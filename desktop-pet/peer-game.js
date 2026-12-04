/* ============================================================
 * 房间小游戏 · 主进程服务（M2/M3）
 * ------------------------------------------------------------
 * 发起人是权威：邀请、开局、落子、判词、轮次都由发起人的主进程决定。
 * 其他人只发「请求」，收到 state 后照着重绘；不接受非 host 的 state。
 *
 * 三种游戏的规则分别在 game-rps / game-gomoku / game-draw；
 * 这里只做：会话生命周期、广播、超时推进、画猜笔迹缓冲。
 * ============================================================ */
'use strict';

const crypto = require('crypto');
const GS = require('./game-session');
const Rps = require('./game-rps');
const Gomoku = require('./game-gomoku');
const Draw = require('./game-draw');
const Codec = require('./draw-codec');

const INVITE_MS = 30 * 1000;
const HEARTBEAT_MS = 5 * 1000;
const KEEP_DONE_MS = 30 * 1000;
const HOST_GONE_MS = 120 * 1000;

function newGid() {
  return 'g-' + crypto.randomBytes(8).toString('base64url');
}

function encBoard(arr) {
  return Buffer.from(Uint8Array.from(arr)).toString('base64');
}

function decBoard(s) {
  try {
    const b = Buffer.from(String(s || ''), 'base64');
    if (b.length !== Gomoku.CELLS) return null;
    return Array.from(b);
  } catch (e) {
    return null;
  }
}

class GameService {
  /**
   * @param {object} opts
   *   clock() / getSelf() / getRoom() / send(payload,to) / sendDraw(payload,to)
   *   onEnd(info) / log(line)
   */
  constructor(opts) {
    const o = opts || {};
    this.clock = o.clock || (() => Date.now());
    this.getSelf = o.getSelf || (() => ({ fp: '', nick: '' }));
    this.getRoom = o.getRoom || (() => ({ joined: false, roomId: '', peers: [] }));
    this.send = o.send || (() => false);
    this.sendDraw = o.sendDraw || (() => false);
    this.onEnd = o.onEnd || (() => {});
    this.log = o.log || (() => {});

    this.invite = null;
    this.session = null;
    this.game = null;           // host 的内部状态（含答案 / choices）
    this.privateWord = null;    // 非 host 收到的私有词
    this.privateKey = '';
    this.roomId = '';
    this.lastBroadcast = 0;
    this.clearAt = 0;
    this.hostGoneAt = 0;
    this.strokes = [];
    this.events = [];
    this.strokeSeq = 0;
    this.hostPick = null;       // 猜拳：host 自己的 {choice,nonce}
    this.guestPick = null;      // 猜拳：非 host 自己的 {choice,nonce}
    this.guestRevealed = false;
    this.snapQueue = [];
    this.snapTo = '';
    this.snapVersion = 0;
    this.guessNotes = [];
    this.lastGuessTurn = 0;
    this.goneAt = {};
    this.lastSyncProbe = 0;
    this.goneAt = {};
    this.timer = setInterval(() => this.tick(), 1000);
    if (this.timer.unref) this.timer.unref();
    this.snapTimer = setInterval(() => this._pumpSnapshot(this.clock()), 120);
    if (this.snapTimer.unref) this.snapTimer.unref();
  }

  dispose() {
    if (this.timer) clearInterval(this.timer);
    if (this.snapTimer) clearInterval(this.snapTimer);
    this.timer = null;
    this.snapTimer = null;
    this.session = null;
    this.game = null;
  }

  self() {
    const me = this.getSelf() || {};
    return { fp: String(me.fp || ''), nick: String(me.nick || '') };
  }

  room() {
    const r = this.getRoom() || {};
    return {
      joined: !!r.joined,
      roomId: String(r.roomId || ''),
      peers: Array.isArray(r.peers) ? r.peers : []
    };
  }

  isHost() {
    return !!(this.session && this.session.hostFp === this.self().fp);
  }

  hostName() {
    if (!this.session) return '';
    const p = this.session.players.find((x) => x.fp === this.session.hostFp);
    return p ? p.nick : '朋友';
  }

  /* ---------------- 对外状态 ---------------- */

  /* 状态查询是纯读：任何内部异常都不该让面板变成「什么都没有」。
     包一层，把原因留在日志里，面板则能拿到可解释的 reason。 */
  status(afterSeq) {
    try { return this._status(afterSeq); }
    catch (e) {
      this.log('game-status-fail:' + String((e && e.message) || e).slice(0, 100));
      return { ok: false, reason: 'status-fail' };
    }
  }

  _status(afterSeq) {
    const now = this.clock();
    const room = this.room();
    const v = GS.view(this.session);
    if (this.session) {
      v.state = this.session.state;
      v.kind = this.session.kind;
      v.private = this.isHost()
        ? (this.session.kind === 'draw' && this.game ? Draw.privateFor(this.game, this.self().fp) : null)
        : this._guestPrivate();
      v.selfColor = (v.state && v.state.colors && v.state.colors[this.self().fp]) || 0;
      v.hostOnline = this.isHost() || room.peers.some((p) => p.fp === this.session.hostFp);
      const players = this.session.players || [];
      v.spectators = room.peers.filter((p) => !players.some((x) => x.fp === p.fp)).length;
      v.guesses = this.guessNotes.slice(-6);
    }
    const after = Math.max(0, Number(afterSeq) || 0);
    const events = this.events.filter((e) => e.seq > after).slice(-400);
    /* 有同房的人就说明已经在房里：joined 这一位来自渲染层的快照，
       偶尔会比 peers 晚到一帧。只认 joined 会把「人在房里」判成没进房。 */
    const inRoom = !!(room.joined || room.peers.length);
    const pending = !!(this.invite && this.invite.expiresAt > now);
    return {
      ok: true,
      view: v,
      room: { joined: inRoom, roomId: room.roomId, count: room.peers.length },
      /* 已经开局就不再展示旧邀请：否则第三人会对着一个「接受」按钮反复点。 */
      invite: (!this.session && pending) ? Object.assign({}, this.invite, {
        mine: this.invite.fromFp === this.self().fp
      }) : null,
      canInvite: !!(inRoom && room.peers.length && !this.session && !pending),
      needsSnapshot: after === 0 && this.strokes.length > 0,
      snapshot: after === 0 ? Codec.normalize(this.strokes) : null,
      snapVersion: this.snapVersion || 0,
      strokes: events,
      strokeSeq: this.strokeSeq
    };
  }

  _guestPrivate() {
    const p = this.privateWord;
    if (!p || !this.session || p.gid !== this.session.gid) return null;
    const st = this.session.state || {};
    if (Number(p.turn) !== Number(st.turn)) return null;
    if (p.words && p.words.length) return { choices: p.words.slice() };
    if (p.w) return { word: p.w };
    return null;
  }

  /* ---------------- 邀请 ---------------- */

  inviteGame(kind) {
    const me = this.self();
    const room = this.room();
    if (!me.fp) return { ok: false, reason: 'no-identity' };
    if (!room.joined && !room.peers.length) return { ok: false, reason: 'not-in-room' };
    if (!room.peers.length) return { ok: false, reason: 'no-friend' };
    if (this.session) return { ok: false, reason: 'busy' };
    if (GS.KINDS.indexOf(kind) < 0) return { ok: false, reason: 'bad-kind' };
    if (this.invite && this.invite.expiresAt > this.clock()) return { ok: false, reason: 'busy' };
    const gid = newGid();
    const now = this.clock();
    this.invite = { gid: gid, kind: kind, fromFp: me.fp, fromNick: me.nick, at: now, expiresAt: now + INVITE_MS };
    const sent = this.send({ s: 'invite', gid: gid, kind: kind, at: now });
    this.log('game-invite kind=' + kind + ' gid=' + gid + ' sent=' + (sent !== false));
    return { ok: true, invite: this.invite };
  }

  acceptInvite(gid) {
    if (this.session) return { ok: false, reason: 'busy' };
    const inv = this.invite;
    if (!inv || inv.gid !== String(gid || '') || inv.expiresAt <= this.clock()) {
      return { ok: false, reason: 'no-invite' };
    }
    if (inv.fromFp === this.self().fp) return { ok: false, reason: 'own-invite' };
    const ok = this.send({ s: 'accept', gid: inv.gid });
    return ok === false ? { ok: false, reason: 'send-failed' } : { ok: true };
  }

  declineInvite(gid) {
    if (this.invite && this.invite.gid === String(gid || '')) {
      this.send({ s: 'decline', gid: this.invite.gid });
      this.invite = null;
      return { ok: true };
    }
    return { ok: false, reason: 'no-invite' };
  }

  /* 画猜支持房间里的其他人中途入座；猜拳和五子棋只按两人局。 */
  joinGame() {
    if (!this.session) return { ok: false, reason: 'no-game' };
    if (this.session.kind !== 'draw') return { ok: false, reason: 'not-draw' };
    const me = this.self();
    if (!me.fp) return { ok: false, reason: 'no-identity' };
    if (GS.isPlayer(this.session, me.fp)) return { ok: true };
    const ok = this.send({ s: 'join', gid: this.session.gid });
    return ok === false ? { ok: false, reason: 'send-failed' } : { ok: true };
  }

  _start(kind, guestFp, guestNick) {
    const me = this.self();
    const now = this.clock();
    const players = [{ fp: me.fp, nick: me.nick }, { fp: guestFp, nick: guestNick }];
    let game = null;
    if (kind === 'rps') game = Rps.create(players, now);
    else if (kind === 'gomoku') game = Gomoku.create(players, now);
    else if (kind === 'draw') game = Draw.create(players, now, { rng: Math.random });
    if (!game) return false;
    this.session = GS.create({
      gid: this.invite ? this.invite.gid : newGid(),
      kind: kind,
      hostFp: me.fp,
      hostNick: me.nick,
      selfFp: me.fp,
      players: players,
      now: now,
      rounds: kind === 'draw' ? Draw.totalRounds(game) : 1
    });
    if (!this.session) return false;
    this.game = game;
    this.roomId = this.room().roomId;
    this.clearAt = 0;
    this.hostGoneAt = 0;
    this.hostPick = null;
    this.guestPick = null;
    this.privateWord = null;
    this._clearStrokes(false);
    this.invite = null;
    this._syncRound();
    this.session.state = this._publicState();
    this._broadcast(true);
    if (kind === 'draw') this._sendWord();
    this.log('game-start kind=' + kind + ' guest=' + guestFp);
    return true;
  }

  /* ---------------- 输入 ---------------- */

  input(action, arg) {
    const a = String(action || '');
    const q = arg || {};
    if (!this.session) return { ok: false, reason: 'no-game' };
    if (this.session.phase === 'done') return { ok: false, reason: 'finished' };
    if (a === 'leave' || a === 'end') return this.leaveGame();
    if (this.isHost()) return this._hostInput(a, q);
    return this._guestInput(a, q);
  }

  _hostInput(a, q) {
    const me = this.self();
    const now = this.clock();
    const kind = this.session.kind;

    if (a === 'rps-choice' && kind === 'rps') {
      if (this.game.phase !== 'commit' || this.game.commits[me.fp]) return { ok: false, reason: 'not-commit' };
      const choice = Rps.choiceOf(q.choice);
      if (!choice) return { ok: false, reason: 'bad-choice' };
      const nonce = Rps.newNonce();
      Rps.commit(this.game, me.fp, Rps.hashChoice(choice, nonce));
      this.hostPick = { choice: choice, nonce: nonce };
      this._afterRpsCommits(now);
      return { ok: true };
    }

    if (a === 'gomoku-move' && kind === 'gomoku') {
      const r = Gomoku.place(this.game, me.fp, q.x, q.y, now);
      if (!r.ok) return r;
      if (this.game.winner) this._markDone(now, 'gomoku');
      this._broadcast(true);
      return { ok: true, winner: this.game.winner };
    }

    if (a === 'draw-pick' && kind === 'draw') {
      if (!Draw.pickWord(this.game, me.fp, q.index, now)) return { ok: false, reason: 'bad-pick' };
      this._broadcast(true);
      this._sendWord();
      return { ok: true };
    }

    if (a === 'draw-guess' && kind === 'draw') {
      const r = Draw.guess(this.game, me.fp, q.text, now);
      if (!r.ok) {
        if (r.correct === false) this._noteGuess(me.fp, q.text);
        return r;
      }
      if (r.correct === false) this._noteGuess(me.fp, q.text);
      if (r.done) Draw.finishRound(this.game, now);
      this._broadcast(true);
      return { ok: true, correct: r.correct, score: r.score };
    }

    if (a === 'resign' && kind === 'gomoku') {
      if (!Gomoku.resign(this.game, me.fp)) return { ok: false, reason: 'cannot-resign' };
      this._markDone(now, 'gomoku');
      this._broadcast(true);
      return { ok: true };
    }

    if (a === 'restart' && kind === 'gomoku') {
      if (this.session.phase !== 'done') return { ok: false, reason: 'not-finished' };
      Gomoku.restart(this.game, now);
      this.session.phase = 'playing';
      this.session.endedAt = 0;
      this.clearAt = 0;
      this._broadcast(true);
      return { ok: true };
    }

    return { ok: false, reason: 'unknown-action' };
  }

  _guestInput(a, q) {
    const kind = this.session.kind;
    const gid = this.session.gid;
    if (a === 'rps-choice' && kind === 'rps') {
      if (this.session.state.phase !== 'commit') return { ok: false, reason: 'not-commit' };
      const choice = Rps.choiceOf(q.choice);
      if (!choice) return { ok: false, reason: 'bad-choice' };
      if (this.guestPick) return { ok: false, reason: 'already-picked' };
      const nonce = Rps.newNonce();
      this.guestPick = { choice: choice, nonce: nonce };
      this.guestRevealed = false;
      const ok = this.send({ s: 'commit', gid: gid, h: Rps.hashChoice(choice, nonce) });
      return ok === false ? { ok: false, reason: 'send-failed' } : { ok: true };
    }
    if (a === 'gomoku-move' && kind === 'gomoku') {
      const x = Math.max(0, Math.min(14, Math.round(Number(q.x) || 0)));
      const y = Math.max(0, Math.min(14, Math.round(Number(q.y) || 0)));
      const ok = this.send({ s: 'move', gid: gid, x: x, y: y });
      return ok === false ? { ok: false, reason: 'send-failed' } : { ok: true };
    }
    if (a === 'draw-pick' && kind === 'draw') {
      const ok = this.send({ s: 'pick', gid: gid, i: Number(q.index) || 0 });
      return ok === false ? { ok: false, reason: 'send-failed' } : { ok: true };
    }
    if (a === 'draw-guess' && kind === 'draw') {
      const text = String(q.text || '').trim().slice(0, 40);
      if (!text) return { ok: false, reason: 'empty' };
      const ok = this.send({ s: 'guess', gid: gid, text: text });
      return ok === false ? { ok: false, reason: 'send-failed' } : { ok: true };
    }
    if (a === 'resign') {
      this.send({ s: 'resign', gid: gid });
      return { ok: true };
    }
    if (a === 'restart') {
      this.send({ s: 'restart', gid: gid });
      return { ok: true };
    }
    return { ok: false, reason: 'unknown-action' };
  }

  leaveGame() {
    if (!this.session) return { ok: true };
    const gid = this.session.gid;
    if (this.isHost()) this.send({ s: 'end', gid: gid });
    else this.send({ s: 'leave', gid: gid });
    this.session = null;
    this.game = null;
    this.privateWord = null;
    this.strokes = [];
    this.events = [];
    this.clearAt = 0;
    return { ok: true };
  }

  /* ---------------- 收到远端 ---------------- */

  onRemote(raw, fromFp) {
    const wire = GS.sanitizeWire(raw);
    if (!wire) return { ok: false, reason: 'bad-payload' };
    const me = this.self();
    /* 自己签名发出的包不会回到自己；收到就说明调用方把来源传错了，
       或者有人在伪造。放进来会让本机凭空「接受一份自己当 host 的状态」。 */
    if (!me.fp || fromFp === me.fp) return { ok: false, reason: 'self' };
    const now = this.clock();
    const room = this.room();

    if (wire.s === 'invite') {
      if (this.session) return { ok: false, reason: 'busy' };
      if (wire.at && wire.at > now + 5 * 60 * 1000) return { ok: false, reason: 'future' };
      const peer = room.peers.find((p) => p.fp === fromFp);
      if (!peer) return { ok: false, reason: 'not-in-room' };
      if (!this.invite || this.invite.expiresAt <= now) {
        this.invite = {
          gid: wire.gid, kind: wire.kind, fromFp: fromFp,
          fromNick: peer.nick || '朋友', at: now, expiresAt: now + INVITE_MS
        };
      }
      return { ok: true };
    }

    if (wire.s === 'accept') {
      if (!this.invite || this.invite.gid !== wire.gid) return { ok: false, reason: 'stale' };
      if (this.invite.fromFp !== me.fp) return { ok: false, reason: 'not-inviter' };
      if (this.session) return { ok: false, reason: 'busy' };
      if (this.invite.expiresAt <= now) { this.invite = null; return { ok: false, reason: 'expired' }; }
      const peer = room.peers.find((p) => p.fp === fromFp);
      if (!peer) return { ok: false, reason: 'not-in-room' };
      return this._start(this.invite.kind, fromFp, peer.nick) ? { ok: true } : { ok: false, reason: 'start-failed' };
    }

    if (wire.s === 'decline') {
      if (this.invite && this.invite.gid === wire.gid) this.invite = null;
      return { ok: true };
    }

    if (wire.s === 'word') {
      if (!this.session || this.session.gid !== wire.gid) return { ok: false, reason: 'stale' };
      this.privateWord = { gid: wire.gid, turn: wire.turn, w: wire.w, words: wire.words };
      return { ok: true };
    }

    if (wire.s === 'end') {
      if (!this.session || this.session.gid !== wire.gid) return { ok: false, reason: 'stale' };
      if (fromFp !== this.session.hostFp) return { ok: false, reason: 'not-authority' };
      this.session = null;
      this.game = null;
      this.strokes = [];
      this.events = [];
      this.clearAt = 0;
      return { ok: true };
    }

    if (wire.s === 'state') {
      if (fromFp !== wire.host) return { ok: false, reason: 'not-authority' };
      if (this.session && this.session.gid !== wire.gid) return { ok: false, reason: 'other-game' };
      /* 同一个 gid 换个 host 来发 = 想抢权威，不能交给 applyState 静默忽略。 */
      if (this.session && wire.host !== this.session.hostFp) return { ok: false, reason: 'not-authority' };
      if (this.isHost()) return { ok: false, reason: 'host-ignores-state' };
      const before = this.session;
      /* applyState 会把旧 rev 的帧原样挡回来；这里也要跟着跳过，
         否则 state 对象仍会被旧帧覆盖（棋盘回退一步）。 */
      const fresh = !before || (wire.rev || 0) >= (before.rev || 0);
      this.session = GS.applyState(this.session, wire, me.fp);
      if (!this.session) return { ok: false, reason: 'bad-state' };
      if (!fresh) return { ok: true, stale: true };
      if (!before) {
        this.roomId = room.roomId;
        this.strokes = [];
        this.events = [];
        this.strokeSeq = 0;
        /* 中途加入：state 先到，host 随后用 draw 通道补最近 120 笔快照。 */
      }
      this.session.state = wire.state;
      this.invite = null;
      if (wire.phase === 'done') {
        if (!this.clearAt) this.clearAt = now + KEEP_DONE_MS;
      } else {
        this.clearAt = 0;   // 重开一局后不能沿用上一局的清理计时
      }
      if (this.session.kind === 'gomoku' && wire.state && wire.state.winner) {
        /* host 已经判完，客机只显示结果；不要自己再 _markDone 改 host 的状态。 */
        this.session.phase = 'done';
      }
      /* 猜拳：看到 host 进入 reveal，就自动把本地存的手势揭晓。 */
      if (this.session.kind === 'rps' && wire.state && wire.state.phase === 'reveal' &&
          this.guestPick && !this.guestRevealed) {
        this.guestRevealed = true;
        this.send({ s: 'reveal', gid: wire.gid, r: this.guestPick.choice, n: this.guestPick.nonce });
      }
      return { ok: true };
    }

    if (wire.s === 'guess-note') {
      if (!this.session || this.session.kind !== 'draw') return { ok: false, reason: 'no-game' };
      if (fromFp !== this.session.hostFp) return { ok: false, reason: 'not-authority' };
      this.guessNotes.push({ fp: String(wire.fp || ''), text: String(wire.text || ''), at: now });
      if (this.guessNotes.length > 20) this.guessNotes = this.guessNotes.slice(-20);
      return { ok: true };
    }

    /* 重连探针：没有会话的人也能发 sync，host 有局就回全量。 */
    if (wire.s === 'sync') {
      if (!this.isHost() || !this.session) return { ok: false, reason: 'no-game' };
      /* kind 必须在下面任何分支之前取：以前这行写在 sync 之后，
         host 收到重连探针会抛 TDZ ReferenceError，整条重连路径从来没跑通。 */
      const syncKind = this.session.kind;
      this._broadcast(true);
      this._sendWord();
      if (syncKind === 'draw') this._startSnapshot(fromFp);
      return { ok: true };
    }

    /* 以下只由 host 处理；其余人收到就当噪音丢掉。 */
    if (!this.isHost() || !this.session) return { ok: false, reason: 'not-authority' };
    if (wire.gid !== this.session.gid) return { ok: false, reason: 'stale' };
    const kind = this.session.kind;

    if (wire.s === 'join') {
      if (kind !== 'draw') return { ok: false, reason: 'not-draw' };
      if (this.session.phase === 'done') return { ok: false, reason: 'finished' };
      const peer = room.peers.find((p) => p.fp === fromFp);
      if (!peer) return { ok: false, reason: 'not-in-room' };
      if (GS.isPlayer(this.session, fromFp)) return { ok: true };
      if (!GS.addPlayer(this.session, fromFp, peer.nick)) return { ok: false, reason: 'full' };
      this.game.order.push(fromFp);
      this.game.scores[fromFp] = 0;
      this.session.rounds = Draw.totalRounds(this.game);
      this.log('game-join fp=' + fromFp);
      this._broadcast(true);
      this._startSnapshot(fromFp);
      return { ok: true };
    }

    if (wire.s === 'move' && kind === 'gomoku') {
      const r = Gomoku.place(this.game, fromFp, wire.x, wire.y, now);
      if (!r.ok) return r;
      if (this.game.winner) this._markDone(now, 'gomoku');
      this._broadcast(true);
      return { ok: true };
    }

    if (wire.s === 'commit' && kind === 'rps') {
      if (fromFp === me.fp) return { ok: false, reason: 'self' };
      if (!Rps.commit(this.game, fromFp, wire.h)) return { ok: false, reason: 'bad-commit' };
      this._afterRpsCommits(now);
      return { ok: true };
    }

    if (wire.s === 'reveal' && kind === 'rps') {
      if (fromFp === me.fp) return { ok: false, reason: 'self' };
      if (!Rps.reveal(this.game, fromFp, wire.r, wire.n, now)) {
        if (this.game.result) this._broadcast(true);
        return { ok: false, reason: 'bad-reveal' };
      }
      if (Rps.bothRevealed(this.game)) Rps.resolve(this.game, now);
      this._broadcast(true);
      return { ok: true };
    }

    if (wire.s === 'pick' && kind === 'draw') {
      if (!Draw.pickWord(this.game, fromFp, wire.i, now)) return { ok: false, reason: 'bad-pick' };
      this._broadcast(true);
      this._sendWord();
      return { ok: true };
    }

    if (wire.s === 'guess' && kind === 'draw') {
      const r = Draw.guess(this.game, fromFp, wire.text, now);
      if (!r.ok) {
        if (r.correct === false) this._noteGuess(fromFp, wire.text);
        return r;
      }
      if (r.correct === false) this._noteGuess(fromFp, wire.text);
      if (r.done) Draw.finishRound(this.game, now);
      this._broadcast(true);
      return { ok: true };
    }

    if (wire.s === 'resign' && kind === 'gomoku') {
      if (!Gomoku.resign(this.game, fromFp)) return { ok: false, reason: 'cannot-resign' };
      this._markDone(now, 'gomoku');
      this._broadcast(true);
      return { ok: true };
    }

    if (wire.s === 'restart') {
      /* 重开只由 host 决定；成员只能请求。 */
      return { ok: false, reason: 'not-host' };
    }

    if (wire.s === 'leave') {
      GS.removePlayer(this.session, fromFp);
      if (kind === 'draw') {
        const r = Draw.removePlayer(this.game, fromFp, now);
        this.session.rounds = Draw.totalRounds(this.game);
        if (r.done || this.game.phase === 'done') {
          this._markDone(now, 'leave');
        } else {
          this.log('game-leave draw fp=' + fromFp + ' aborted=' + !!r.aborted);
          this._broadcast(true);
          this._sendWord();
        }
        return { ok: true };
      }
      if (kind === 'gomoku') {
        try { Gomoku.resign(this.game, fromFp); } catch (e) {}
        this._markDone(now, 'leave');
        this._broadcast(true);
        return { ok: true };
      }
      this._markDone(now, 'leave');
      this._broadcast(true);
      return { ok: true };
    }

    return { ok: false, reason: 'unknown' };
  }

  /* ---------------- 笔迹 ---------------- */

  _cleanStroke(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const op = ['add', 'undo', 'clear'].indexOf(String(raw.op || '')) >= 0 ? String(raw.op) : '';
    if (!op) return null;
    if (op === 'add') {
      const pts = (Array.isArray(raw.pts) ? raw.pts : []).slice(0, Codec.MAX_POINTS_PER_MSG)
        .map((p) => (Array.isArray(p) ? Codec.point(p[0], p[1]) : Codec.point(p && p.x, p && p.y)));
      if (!pts.length) return null;
      return {
        op: 'add',
        sid: String(raw.sid || '').slice(0, 24),
        c: Codec.q(raw.c),
        w: Math.max(1, Math.min(8, Math.round(Number(raw.w) || 2))),
        pts: pts
      };
    }
    if (op === 'undo') return { op: 'undo', sid: String(raw.sid || '').slice(0, 24) };
    return { op: 'clear' };
  }

  _applyStroke(op, fp) {
    const before = this.strokeSeq;
    if (op.op === 'add' && !op.sid) {
      op.sid = 's' + (before + 1).toString(36);
    }
    if (!Codec.applyOp(this.strokes, Object.assign({}, op, { fp: fp }))) return 0;
    this.strokeSeq += 1;
    const ev = Object.assign({}, op, { seq: this.strokeSeq, fp: fp });
    this.events.push(ev);
    if (this.events.length > 3000) this.events.splice(0, this.events.length - 3000);
    return this.strokeSeq;
  }

  /* 画的人本地落一笔，并广播出去。 */
  strokeLocal(raw) {
    if (!this.session || this.session.kind !== 'draw') return { ok: false, reason: 'no-game' };
    if (this.session.state.phase !== 'draw') return { ok: false, reason: 'not-drawing' };
    if (this.session.state.drawerFp !== this.self().fp) return { ok: false, reason: 'not-drawer' };
    const op = this._cleanStroke(raw);
    if (!op) return { ok: false, reason: 'bad-stroke' };
    this._applyStroke(op, this.self().fp);
    this.sendDraw(Object.assign({ gid: this.session.gid }, op));
    return { ok: true, seq: this.strokeSeq };
  }

  /* 收到别人的笔迹：只有当前画的人和 host 的清屏能改画布。 */
  onStroke(raw, fromFp) {
    if (!this.session || this.session.kind !== 'draw') return { ok: false, reason: 'no-game' };
    if (raw && raw.op === 'snapshot') {
      if (fromFp !== this.session.hostFp) return { ok: false, reason: 'not-authority' };
      const gid = String(raw.gid || '');
      if (gid && gid !== this.session.gid) return { ok: false, reason: 'stale' };
      this.strokes = Codec.appendChunk(this.strokes, raw);
      return { ok: true };
    }
    if (raw && raw.op === 'snapshot-end') {
      if (fromFp !== this.session.hostFp) return { ok: false, reason: 'not-authority' };
      this.strokes = Codec.normalize(this.strokes);
      this.strokeSeq += 1;
      this.snapVersion = (this.snapVersion || 0) + 1;
      return { ok: true };
    }
    const op = this._cleanStroke(raw);
    if (!op) return { ok: false, reason: 'bad-stroke' };
    const st = this.session.state || {};
    const gid = String(raw && raw.gid || '');
    if (gid && gid !== this.session.gid) return { ok: false, reason: 'stale' };
    if (op.op === 'clear') {
      if (fromFp !== st.drawerFp && fromFp !== this.session.hostFp) return { ok: false, reason: 'not-drawer' };
    } else {
      if (st.phase !== 'draw' || fromFp !== st.drawerFp) return { ok: false, reason: 'not-drawer' };
    }
    this._applyStroke(op, fromFp);
    return { ok: true, seq: this.strokeSeq };
  }

  /* 猜错的词广播给所有人，但只由 host 发；不泄漏正确答案。 */
  _noteGuess(fp, text) {
    const t = String(text == null ? '' : text).trim().slice(0, 40);
    if (!t || !this.session || !this.isHost()) return;
    this.guessNotes.push({ fp: String(fp || ''), text: t, at: this.clock() });
    if (this.guessNotes.length > 20) this.guessNotes = this.guessNotes.slice(-20);
    this.send({ s: 'guess-note', gid: this.session.gid, fp: String(fp || ''), text: t });
  }

  /* 中途加入：把最近的笔画拆成小片，点对点发给新玩家。
     不传图片，传笔迹：体积小，也能继续撤销。 */
  _startSnapshot(fp) {
    if (!this.isHost() || !this.session || this.session.kind !== 'draw') return false;
    const to = String(fp || '');
    if (!to) return false;
    const strokes = Codec.normalize(this.strokes).slice(-120);
    if (!strokes.length) return false;
    this.snapQueue = Codec.chunks(strokes, 24);
    this.snapTo = to;
    this.log('game-snapshot->' + to + ' chunks=' + this.snapQueue.length);
    return true;
  }

  _pumpSnapshot(now) {
    if (!this.isHost() || !this.session || !this.snapTo || !this.snapQueue.length) return;
    let n = 0;
    while (this.snapQueue.length && n < 4) {
      const c = this.snapQueue.shift();
      const ok = this.sendDraw({
        gid: this.session.gid, op: 'snapshot',
        sid: c.sid, fp: c.fp, c: c.c, w: c.w, pts: c.pts, idx: c.idx, n: c.n
      }, this.snapTo);
      if (ok === false) {
        this.snapQueue = [];
        this.snapTo = '';
        return;
      }
      n += 1;
    }
    if (!this.snapQueue.length) {
      this.sendDraw({ gid: this.session.gid, op: 'snapshot-end' }, this.snapTo);
      this.log('game-snapshot-done->' + this.snapTo);
      this.snapTo = '';
    }
  }

  _clearStrokes(broadcast) {
    this.strokes = [];
    this.strokeSeq += 1;
    this.events.push({ seq: this.strokeSeq, op: 'clear', fp: this.self().fp });
    if (this.events.length > 3000) this.events.splice(0, this.events.length - 3000);
    if (broadcast && this.isHost() && this.session) {
      this.sendDraw({ gid: this.session.gid, op: 'clear' });
    }
  }

  /* ---------------- host 推进 ---------------- */

  _publicState() {
    const now = this.clock();
    if (this.session.kind === 'rps') return Rps.publicState(this.game);
    if (this.session.kind === 'draw') return Draw.publicState(this.game, now);
    if (this.session.kind === 'gomoku') {
      const p = Gomoku.publicState(this.game);
      p.board = encBoard(p.board);
      return p;
    }
    return {};
  }

  _syncRound() {
    if (!this.session) return;
    if (this.session.kind === 'rps') this.session.round = this.game.round;
    else if (this.session.kind === 'draw') {
      this.session.round = this.game.turn + 1;
      if (this.game.turn !== this.lastGuessTurn) {
        this.lastGuessTurn = this.game.turn;
        this.guessNotes = [];
      }
    }
  }

  _broadcast(force) {
    if (!this.session || !this.isHost()) return false;
    const now = this.clock();
    if (!force && now - this.lastBroadcast < HEARTBEAT_MS) return false;
    this.lastBroadcast = now;
    this.session.rev = (this.session.rev || 0) + 1;
    this._syncRound();
    this.session.state = this._publicState();
    try {
      this.send(GS.toWire(this.session, now));
      return true;
    } catch (e) {
      this.log('game-broadcast-fail:' + String((e && e.message) || e).slice(0, 80));
      return false;
    }
  }

  /* 玩家掉线超过 90 秒：棋类判负，画猜作废当前轮，猜拳收尾。 */
  _dropPlayer(fp, now) {
    if (!this.session || !this.isHost()) return false;
    const kind = this.session.kind;
    GS.removePlayer(this.session, fp);
    this.log('game-drop fp=' + fp + ' kind=' + kind);
    if (kind === 'gomoku') {
      try { Gomoku.resign(this.game, fp); } catch (e) {}
      this._markDone(now, 'leave');
      this._broadcast(true);
      return true;
    }
    if (kind === 'draw') {
      const r = Draw.removePlayer(this.game, fp, now);
      this.session.rounds = Draw.totalRounds(this.game);
      if (r.done || this.game.phase === 'done') this._markDone(now, 'leave');
      else this._sendWord();
      this._broadcast(true);
      return true;
    }
    this._markDone(now, 'leave');
    this._broadcast(true);
    return true;
  }

  _markDone(now, reason) {
    if (!this.session) return;
    this.session.phase = 'done';
    this.session.endedAt = now;
    this.session.reason = String(reason || '').slice(0, 24);
    this.clearAt = now + KEEP_DONE_MS;
    try {
      this.onEnd({
        gid: this.session.gid, kind: this.session.kind, reason: this.session.reason,
        players: this.session.players.map((p) => p.fp)
      });
    } catch (e) {}
  }

  _afterRpsCommits(now) {
    if (!Rps.bothCommitted(this.game)) {
      this._broadcast(true);
      return;
    }
    Rps.openReveal(this.game, now);
    if (this.isHost() && this.hostPick) {
      Rps.reveal(this.game, this.self().fp, this.hostPick.choice, this.hostPick.nonce, now);
    }
    if (Rps.bothRevealed(this.game)) Rps.resolve(this.game, now);
    this._broadcast(true);
    if (this.game.phase === 'done') this._markDone(now, 'rps');
  }

  _sendWord() {
    if (!this.session || this.session.kind !== 'draw' || !this.isHost() || !this.game) return;
    const drawer = this.game.drawerFp;
    if (!drawer || drawer === this.self().fp) return;
    const p = Draw.privateFor(this.game, drawer);
    if (!p) return;
    const key = this.session.gid + '|' + this.game.turn + '|' + this.game.phase + '|' +
      (p.word || (p.choices || []).join(','));
    if (key === this.privateKey) return;
    const sent = this.send({
      s: 'word', gid: this.session.gid, turn: this.game.turn,
      w: p.word || '', words: p.choices || []
    }, drawer);
    if (sent !== false) this.privateKey = key;
  }

  tick() {
    const now = this.clock();
    if (this.invite && this.invite.expiresAt <= now) this.invite = null;
    if (!this.session) {
      const r = this.room();
      if (r.joined && r.peers.length && now - this.lastSyncProbe > 15000) {
        this.lastSyncProbe = now;
        this.send({ s: 'sync', gid: 'probe-sync' });
      }
      return;
    }

    const room = this.room();
    if (this.roomId && room.roomId && room.roomId !== this.roomId) {
      this.log('game-room-change');
      this.session = null;
      this.game = null;
      this.strokes = [];
      this.events = [];
      return;
    }

    if (!this.isHost()) {
      const online = room.peers.some((p) => p.fp === this.session.hostFp);
      if (!online) {
        this.hostGoneAt = this.hostGoneAt || now;
        if (now - this.hostGoneAt > HOST_GONE_MS) {
          this.session = null;
          this.game = null;
          this.strokes = [];
          this.events = [];
        }
      } else {
        this.hostGoneAt = 0;
      }
      if (this.session && this.session.phase === 'done' && this.clearAt && now >= this.clearAt) {
        this.session = null;
        this.game = null;
        this.strokes = [];
        this.events = [];
      }
      return;
    }

    const kind = this.session.kind;
    const present = new Set(room.peers.map((p) => p.fp));
    present.add(this.self().fp);
    for (const pl of this.session.players.slice()) {
      if (pl.fp === this.session.hostFp) continue;
      if (present.has(pl.fp)) { delete this.goneAt[pl.fp]; continue; }
      this.goneAt[pl.fp] = this.goneAt[pl.fp] || now;
      if (now - this.goneAt[pl.fp] > 90 * 1000) {
        this.goneAt[pl.fp] = 0;
        this._dropPlayer(pl.fp, now);
        return;
      }
    }
    let changed = false;

    if (kind === 'rps') {
      if (this.game.phase === 'commit') {
        if (this.game.commits[this.self().fp] && Rps.bothCommitted(this.game)) {
          Rps.openReveal(this.game, now);
          if (this.hostPick) Rps.reveal(this.game, this.self().fp, this.hostPick.choice, this.hostPick.nonce, now);
          if (Rps.bothRevealed(this.game)) Rps.resolve(this.game, now);
          changed = true;
        } else if (Rps.timeout(this.game, now)) changed = true;
      } else if (this.game.phase === 'reveal') {
        if (Rps.bothRevealed(this.game)) { Rps.resolve(this.game, now); changed = true; }
        else if (Rps.timeout(this.game, now)) changed = true;
      } else if (this.game.phase === 'result' && now >= this.game.nextAt) {
        Rps.nextRound(this.game, now);
        this.hostPick = null;
        this.guestPick = null;
        changed = true;
      }
      if (this.game.phase === 'done' && this.session.phase !== 'done') this._markDone(now, 'rps');
    }

    if (kind === 'gomoku') {
      if (!this.game.winner && Gomoku.timeout(this.game, now)) {
        this._markDone(now, 'timeout');
        changed = true;
      }
    }

    if (kind === 'draw') {
      if (this.game.phase === 'pick' && now >= this.game.deadline) {
        Draw.autoPick(this.game, now);
        changed = true;
        this._clearStrokes(true);
        this._sendWord();
      } else if (this.game.phase === 'draw') {
        if (Draw.allGuessed(this.game) || now >= this.game.deadline) {
          Draw.finishRound(this.game, now);
          changed = true;
        }
      } else if (this.game.phase === 'result' && now >= this.game.nextAt) {
        const prevTurn = this.game.turn;
        Draw.nextRound(this.game, now);
        if (this.game.phase === 'done') this._markDone(now, 'draw');
        if (this.game.turn !== prevTurn) {
          this._clearStrokes(true);
          this._sendWord();
        }
        changed = true;
      }
    }

    if (kind === 'draw') this._sendWord();
    if (changed) this._broadcast(true);
    else this._broadcast(false);

    if (this.session && this.session.phase === 'done' && this.clearAt && now >= this.clearAt) {
      this.session = null;
      this.game = null;
      this.strokes = [];
      this.events = [];
    }
  }
}

module.exports = { GameService, encBoard, decBoard };
