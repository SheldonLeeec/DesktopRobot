/* ============================================================
 * 收件箱与好友状态机（mail 路径）
 * ------------------------------------------------------------
 * inbox 独立于 Friends.rows：待审批的陌生人绝不能进 rows，
 * 否则 Friends.channels() 会给每个陌生人建一条好友通道，
 * 把在线状态和 secret 直接漏出去。
 *
 * 状态：none → incoming/outgoing → accepted → removed
 *        incoming 另有 expired / declined 结果。
 * 幂等键：env.id（事件级）+ requestId（申请级）+ relationId（关系级）。
 * ============================================================ */
'use strict';

const crypto = require('node:crypto');
const { fingerprintOf } = require('./peer-identity');
const C = require('./peer-mail-canon');
const R = require('./peer-mail-rotate');
const M = require('./peer-mail-crypto');

const TTL = 7 * 86400000;
const MAX_INBOX = 50;
const MAX_CARDS = 50;
const MAX_SEEN = 2000;

function fail(reason, detail) {
  const e = new Error(reason);
  e.code = 'QC_INBOX';
  e.reason = reason;
  if (detail !== undefined) e.detail = detail;
  return e;
}

function newId() {
  return crypto.randomBytes(16).toString('base64url');
}

function commitOf(secret) {
  return C.digest('QC-SECRET-1', String(secret));
}

function isHex64(v) {
  return typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
}

class MailInbox {
  constructor(cfg) {
    const o = cfg || {};
    this.friends = o.friends;
    this.mailbox = o.mailbox;
    this.identity = o.identity;
    this.transport = o.transport || null;
    if (!this.friends || !this.mailbox || !this.identity) throw fail('no-deps');
    this.now = typeof o.now === 'function' ? o.now : () => Date.now();
  }

  get me() {
    return { fp: this.identity.fp, pub: this.identity.pub };
  }

  _state() {
    const s = this.mailbox.state;
    if (!Array.isArray(s.inbox)) s.inbox = [];
    if (!Array.isArray(s.outbox)) s.outbox = [];
    if (!Array.isArray(s.seenMail)) s.seenMail = [];
    if (!Array.isArray(s.blocked)) s.blocked = [];
    if (!Array.isArray(s.cards)) s.cards = [];
    return s;
  }

  _seen(id) {
    const s = this._state();
    return s.seenMail.indexOf(id) >= 0;
  }

  _markSeen(id) {
    const s = this._state();
    s.seenMail.push(id);
    if (s.seenMail.length > MAX_SEEN) s.seenMail = s.seenMail.slice(-MAX_SEEN);
  }

  _blocked(fp) {
    return this._state().blocked.indexOf(fp) >= 0;
  }

  block(fp) {
    const s = this._state();
    if (!this._blocked(fp)) s.blocked.push(fp);
    s.inbox = s.inbox.filter((x) => x.from !== fp);
    this.mailbox.save();
    return { ok: true };
  }

  unblock(fp) {
    const s = this._state();
    s.blocked = s.blocked.filter((x) => x !== fp);
    this.mailbox.save();
    return { ok: true };
  }

  /* 构造一条已签名信封。toBox 必须是对方的信箱公钥；
     binding 里带的就是它，没有就拒绝——宁可发不出去，也不猜。 */
  compose(type, data, opts) {
    const o = opts || {};
    if (typeof o.to !== 'string' || !/^[\w-]{22}$/.test(o.to)) throw fail('bad-to');
    if (!isHex64(o.toBox)) throw fail('bad-to-box');
    const box = this.mailbox.identity;
    const now = this.now();
    const env = {
      v: 1,
      type: type,
      from: this.me.fp,
      fromPub: this.me.pub,
      to: o.to,
      senderBox: box.boxPub,
      recipientBox: o.toBox,
      boxGeneration: box.boxGeneration,
      relationshipId: typeof o.relationId === 'string' ? o.relationId : '',
      id: newId(),
      at: now,
      exp: now + TTL,
      data: data
    };
    env.sig = this.identity.sign(C.canonicalMail(env));
    return env;
  }

  /* 入站：调用方已经把 gift wrap 解开、拿到明文 JSON，
     这里负责业务验签、TTL、去重、分派。 */
  ingest(env, meta) {
    const m = meta || {};
    const now = this.now();
    if (!env || typeof env !== 'object') return { ok: false, reason: 'not-object' };
    if (env.to !== this.me.fp) return { ok: false, reason: 'not-for-me' };
    if (!Number.isSafeInteger(env.exp) || env.exp <= now) return { ok: false, reason: 'expired' };
    if (typeof env.id !== 'string' || !env.id) return { ok: false, reason: 'no-id' };
    if (this._seen(env.id)) return { ok: true, dup: true };

    // 业务签名：先验再处理，任何字段被改都会挂
    let canonical;
    try {
      canonical = C.canonicalMail(env);
    } catch (e) {
      return { ok: false, reason: 'shape', detail: e && e.reason };
    }
    if (typeof env.fromPub !== 'string' || fingerprintOf(env.fromPub) !== env.from) {
      return { ok: false, reason: 'from-mismatch' };
    }
    if (!M.verifyBusinessSignature(env, canonical, env.sig)) {
      return { ok: false, reason: 'sig' };
    }
    if (this._blocked(env.from)) return { ok: false, reason: 'blocked' };

    let result;
    switch (env.type) {
      case 'offer': result = this._applyOffer(env, m); break;
      case 'accept': result = this._applyAccept(env); break;
      case 'decline': result = this._applyDecline(env); break;
      case 'remove': result = this._applyRemove(env); break;
      case 'recommend': result = this._applyRecommend(env); break;
      case 'key-update': result = this._applyKeyUpdate(env); break;
      default: return { ok: true, ignored: env.type };
    }

    if (result && result.ok) {
      this._markSeen(env.id);
      try { this.mailbox.save(); } catch (_) { /* 上层按 outbox 重试 */ }
    }
    return result;
  }

  _applyOffer(env, meta) {
    const s = this._state();
    if (this.friends.rows.has(env.from)) {
      // 已经是好友：不重复建关系，但仍要回一条信息让对面收敛
      return { ok: true, dup: true, reason: 'already-friend' };
    }
    const same = s.inbox.filter((x) => x.from === env.from && x.state === 'new');
    if (same.length) {
      // 同一个人重复申请：保留 requestId 字典序最小的那条，其余标 superseded
      const keep = same.concat([{
        requestId: String(env.data.requestId || ''),
        id: env.id
      }]).sort((a, b) => (a.requestId < b.requestId ? -1 : 1))[0];
      if (keep.id !== env.id) return { ok: true, dup: true, reason: 'not-canonical' };
      for (const x of same) x.state = 'superseded';
    }

    const binding = env.data.binding;
    const senderBox = binding && isHex64(binding.boxPub) ? binding.boxPub : (meta.senderBox || env.senderBox);
    if (!isHex64(senderBox)) return { ok: false, reason: 'no-box' };

    const item = {
      id: env.id,
      type: 'offer',
      from: env.from,
      fromPub: env.fromPub,
      fromBox: senderBox,
      nick: String(env.data.nick || '朋友').slice(0, 24),
      comment: env.data.comment == null ? '' : String(env.data.comment).slice(0, 200),
      requestId: String(env.data.requestId || ''),
      proposedRelationId: String(env.data.proposedRelationId || ''),
      /* 对方的 secret 要留着：同意时用它建好友通道。
         信箱文件整体加密，放这里不额外暴露。 */
      secret: String(env.data.secret || ''),
      binding: binding || null,
      at: env.at,
      exp: env.exp,
      state: 'new',
      receivedAt: this.now()
    };
    if (!item.requestId || !item.proposedRelationId) return { ok: false, reason: 'no-request' };
    if (!/^[-\w]{43}$/.test(item.secret)) return { ok: false, reason: 'bad-secret' };

    s.inbox.push(item);
    if (s.inbox.length > MAX_INBOX) s.inbox = s.inbox.slice(s.inbox.length - MAX_INBOX);
    return { ok: true, item };
  }

  _applyAccept(env) {
    const s = this._state();
    const commit = String(env.data.secretCommitment || '');
    const reqId = String(env.data.requestId || '');
    const row = s.outbox.find((x) => x.type === 'offer' && x.envelope &&
      String(x.envelope.data.requestId || '') === reqId);
    if (!row) {
      // accept 先于 offer 到达：暂存，等 offer 的 outbox 出现再配对
      s.pendingAccept = Array.isArray(s.pendingAccept) ? s.pendingAccept : [];
      if (!s.pendingAccept.some((x) => x.id === env.id)) {
        s.pendingAccept.push({ id: env.id, env: env, receivedAt: this.now() });
        if (s.pendingAccept.length > 20) s.pendingAccept = s.pendingAccept.slice(-20);
      }
      return { ok: true, pending: true };
    }
    if (row.state === 'accepted') return { ok: true, dup: true };
    const want = commitOf(row.envelope.data.secret);
    if (commit !== want) return { ok: false, reason: 'commitment' };

    const relationId = String(env.data.relationId || row.envelope.data.proposedRelationId || '');
    const add = this.friends.adoptRelation({
      fp: env.from,
      pub: env.fromPub,
      nick: row.envelope.data.nick,
      secret: row.envelope.data.secret,
      relationId: relationId,
      boxPub: env.senderBox,
      state: 'accepted'
    });
    if (!add.ok && add.reason !== 'exists') return { ok: false, reason: add.reason };

    row.state = 'accepted';
    row.relationId = relationId;
    return { ok: true, relationId };
  }

  /* 好友换信箱钥匙：验三签、验身份、验代数 +1，然后更新好友行。
     不验证「链」的完整历史（本地没有对方全部 rot），但拒绝跳代和倒退。 */
  _applyKeyUpdate(env) {
    const rot = env.data && env.data.rotation;
    if (!rot || typeof rot !== 'object') return { ok: false, reason: 'shape' };
    if (rot.edFp !== env.from) return { ok: false, reason: 'identity' };
    const vr = R.verifyRot(rot);
    if (!vr.ok) return { ok: false, reason: vr.reason };
    const row = this.friends.rows.get(env.from);
    if (!row) return { ok: false, reason: 'not-friend' };
    const cur = Number(row.boxGeneration) || 1;
    if (Number(rot.oldGeneration) !== cur) return { ok: true, stale: true };
    if (Number(rot.newGeneration) !== cur + 1) return { ok: false, reason: 'generation' };
    row.boxPub = rot.newBox;
    row.boxGeneration = rot.newGeneration;
    try { if (typeof this.friends.save === 'function') this.friends.save(); } catch (_) {}
    return { ok: true, updated: true };
  }

  /* 把自己的一代轮换通知发给所有好友：每人一条，进 outbox 由 flush 投递。 */
  queueKeyUpdates(rows, rot) {
    const s = this._state();
    let n = 0;
    for (const row of rows || []) {
      if (!row || !isHex64(row.boxPub) || !row.relationId) continue;
      let env;
      try {
        env = this.compose('key-update', { rotation: rot }, {
          to: row.fp, toBox: row.boxPub, relationId: row.relationId
        });
      } catch (_) { continue; }
      s.outbox.push({
        id: env.id,
        to: row.fp,
        toBox: row.boxPub,
        type: 'key-update',
        envelope: env,
        state: 'queued',
        tries: 0,
        nextAt: 0,
        at: this.now()
      });
      n++;
    }
    if (n) this.mailbox.save();
    return n;
  }

  _applyDecline(env) {
    const s = this._state();
    const reqId = String(env.data.requestId || '');
    const row = s.outbox.find((x) => x.type === 'offer' && x.envelope &&
      String(x.envelope.data.requestId || '') === reqId);
    if (!row) return { ok: true, dup: true };
    row.state = 'declined';
    return { ok: true };
  }

  _applyRemove(env) {
    const relationId = String(env.data.relationId || '');
    const mine = this.friends.relationOf(env.from);
    // 旧 remove 不能作用于新关系：relationId 必须完全一致
    if (!relationId || mine !== relationId) return { ok: true, stale: true };
    this.friends.remove(env.from);
    return { ok: true, removed: true };
  }

  _applyRecommend(env) {
    const s = this._state();
    const card = env.data.card;
    if (!card || typeof card !== 'object') return { ok: false, reason: 'no-card' };
    s.cards.push({ from: env.from, card: card, at: env.at });
    if (s.cards.length > MAX_CARDS) s.cards = s.cards.slice(-MAX_CARDS);
    return { ok: true };
  }

  /* 待处理列表：按 from 分组，只露规范 offer（requestId 最小）。
     过期的就地标 expired，不删——用户要能看到「他申请过，过期了」。 */
  list() {
    const s = this._state();
    const now = this.now();
    const out = [];
    const byFrom = new Map();
    for (const x of s.inbox) {
      if (x.state !== 'new') continue;
      if (x.exp <= now) { x.state = 'expired'; continue; }
      const cur = byFrom.get(x.from);
      if (!cur || x.requestId < cur.requestId) byFrom.set(x.from, x);
    }
    for (const x of byFrom.values()) {
      out.push({
        id: x.id,
        from: x.from,
        fromPub: x.fromPub,
        nick: x.nick,
        comment: x.comment,
        requestId: x.requestId,
        relationId: x.proposedRelationId,
        at: x.at,
        exp: x.exp,
        shortId: (x.binding && x.binding.shortId) || '',
        capabilities: (x.binding && x.binding.capabilities) || []
      });
    }
    return out;
  }

  /* 同意 / 拒绝。同意时先写关系再写 outbox，任一步失败都回滚。 */
  decide(itemId, accept) {
    const s = this._state();
    const item = s.inbox.find((x) => x.id === itemId && x.state === 'new');
    if (!item) return { ok: false, reason: 'gone' };
    if (item.exp <= this.now()) {
      item.state = 'expired';
      this.mailbox.save();
      return { ok: false, reason: 'expired' };
    }

    const opId = newId();
    try { this.mailbox.beginOp({ id: opId, kind: accept ? 'accept' : 'decline' }); } catch (_) {}

    const relationId = item.proposedRelationId || newId();
    let added = false;

    if (accept) {
      const add = this.friends.adoptRelation({
        fp: item.from,
        pub: item.fromPub,
        nick: item.nick,
        secret: item.proposedRelationId ? this._secretFor(item) : '',
        relationId: relationId,
        boxPub: item.fromBox,
        state: 'accepted'
      });
      if (add.ok) added = true;
      else if (add.reason !== 'exists') {
        try { this.mailbox.endOp(opId); } catch (_) {}
        return { ok: false, reason: add.reason };
      }
    }

    try {
      const env = accept
        ? this.compose('accept', {
          requestId: item.requestId,
          selectedOfferId: item.id,
          relationId: relationId,
          secretCommitment: commitOf(this._secretFor(item))
        }, { to: item.from, toBox: item.fromBox, relationId: relationId })
        : this.compose('decline', {
          requestId: item.requestId,
          relationId: relationId,
          reasonCode: 'declined'
        }, { to: item.from, toBox: item.fromBox, relationId: relationId });

      s.outbox.push({
        id: env.id,
        to: item.from,
        toBox: item.fromBox,
        type: env.type,
        envelope: env,
        state: 'queued',
        tries: 0,
        nextAt: 0,
        at: this.now()
      });
      item.state = accept ? 'accepted' : 'declined';
      this.mailbox.save();
    } catch (e) {
      if (added) this.friends.dropLocal(item.from);
      try { this.mailbox.endOp(opId); } catch (_) {}
      return { ok: false, reason: 'write' };
    }

    try { this.mailbox.endOp(opId); } catch (_) {}
    return { ok: true, relationId: relationId };
  }

  /* offer 里的 secret 存在 inbox 项上；老数据没有就返回空串，
     由 adoptRelation 的格式校验拦住，不会建出半截关系。 */
  _secretFor(item) {
    return String(item.secret || '');
  }

  /* 发起申请：本地先写 outgoing 记录和 outbox，返回给 UI 立即显示「已发出」。 */
  request(profile) {
    const p = profile || {};
    if (!p.fp || !p.pub || !p.boxPub) return { ok: false, reason: 'bad-profile' };
    if (this.friends.rows.has(p.fp)) return { ok: false, reason: 'exists' };
    if (this._blocked(p.fp)) return { ok: false, reason: 'blocked' };

    const secret = crypto.randomBytes(32).toString('base64url');
    const requestId = newId();
    const relationId = newId();
    const env = this.compose('offer', {
      requestId: requestId,
      proposedRelationId: relationId,
      secret: secret,
      /* offer 里的 nick 是**发起者自己**的名字，不是对方的。
         以前这里拿了 p.nick（对方的 profile），结果对面收到后看到的是自己的名字。 */
      nick: String(p.myNick || this.friends.nick || '我').slice(0, 24),
      /* 这里必须是**发起者自己**的绑定：对方回 accept 时要靠它找到
         往哪个信箱发。以前放的是收件人的绑定（面板传进来的候选），
         结果同意信寄回了自己，发起方永远等不到。 */
      binding: p.myBinding || null,
      comment: p.comment == null ? null : String(p.comment).slice(0, 200)
    }, { to: p.fp, toBox: p.boxPub, relationId: relationId });

    const s = this._state();
    s.outbox.push({
      id: env.id,
      to: p.fp,
      toBox: p.boxPub,
      type: 'offer',
      envelope: env,
      state: 'queued',
      tries: 0,
      nextAt: 0,
      at: this.now()
    });
    this.mailbox.save();
    return { ok: true, requestId: requestId, relationId: relationId, envelope: env };
  }

  /* 把 outbox 发出去。成功后标 sent；失败按次数退避。
     不在发送成功时删记录——要等对方 accept/decline 才结束业务投递。 */
  async flush() {
    if (!this.transport) return { ok: false, reason: 'no-transport' };
    const s = this._state();
    const boxPriv = Buffer.from(String(this.mailbox.state.boxPriv || ''), 'base64');
    const now = this.now();
    let sent = 0;
    for (const row of s.outbox) {
      if (row.state !== 'queued') continue;
      if (row.nextAt > now) continue;
      let event;
      try {
        const w = M.wrapDM({
          content: JSON.stringify(row.envelope),
          senderPriv: boxPriv,
          recipientBox: row.toBox
        });
        event = w.event;
      } catch (_) {
        row.tries++;
        row.nextAt = now + Math.min(30000, 1000 * Math.pow(2, row.tries));
        continue;
      }
      let r;
      try {
        r = await this.transport.publish(event);
      } catch (_) {
        r = { ok: false };
      }
      if (r && r.ok) {
        row.state = 'sent';
        row.sentAt = this.now();
        sent++;
      } else {
        row.tries++;
        const wait = Math.min(30000, 1000 * Math.pow(2, row.tries));
        row.nextAt = this.now() + wait;
      }
    }
    try { this.mailbox.save(); } catch (_) {}
    const left = s.outbox.filter((x) => x.state === 'queued').length;
    return { ok: true, sent: sent, left: left };
  }

  stats() {
    const s = this._state();
    return {
      inbox: s.inbox.filter((x) => x.state === 'new').length,
      outbox: s.outbox.filter((x) => x.state === 'queued').length,
      blocked: s.blocked.length,
      cards: s.cards.length
    };
  }
}

module.exports = { MailInbox, commitOf, TTL, MAX_INBOX, MAX_CARDS };
