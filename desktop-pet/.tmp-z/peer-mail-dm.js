/* ============================================================
 * 私聊的 mail 桥：P2P 优先，未确认再走信箱
 * ------------------------------------------------------------
 * Dm 仍是消息、未读、已读、历史的唯一真源。这一层只做三件事：
 *   1. 发：先让 Dm 走 P2P，拿不到应用级确认就补一封 mail；
 *   2. 收：mail 的 dm 映射成 Dm 认识的 {type:'dm'}，交给它入库；
 *   3. 回执：mail 的 received 映射成 {type:'dma'}，复用 Dm 的状态机。
 *
 * 关键约束：两条路必须用**同一个 msgId**。Dm.sendText 生成 id，
 * 我们只是拿它的 id 去写 mail，绝不另生成一个。
 * ============================================================ */
'use strict';

const crypto = require('node:crypto');

const MAX_SEQ = Number.MAX_SAFE_INTEGER - 1;

function fail(reason, detail) {
  const e = new Error(reason);
  e.code = 'QC_MAIL_DM';
  e.reason = reason;
  if (detail !== undefined) e.detail = detail;
  return e;
}

class MailDm {
  constructor(cfg) {
    const o = cfg || {};
    this.dm = o.dm;
    this.friends = o.friends;
    this.mailbox = o.mailbox;
    this.identity = o.identity;
    this.inbox = o.inbox;
    this.transport = o.transport || null;
    if (!this.dm || !this.friends || !this.mailbox || !this.identity || !this.inbox) {
      throw fail('no-deps');
    }
  }

  _state() {
    const s = this.mailbox.state;
    if (!s.dmEpoch) s.dmEpoch = crypto.randomBytes(8).toString('base64url');
    if (!s.seq || typeof s.seq !== 'object') s.seq = {};
    return s;
  }

  /* 发一条文本。返回 via='p2p' 表示好友通道当场确认了；
     via='mail' 表示已进 outbox，等 flush。 */
  send(fp, text, opt) {
    const who = String(fp || '');
    const r = this.dm.sendText(who, text, opt);
    if (!r || !r.ok) return r || { ok: false, reason: 'send' };

    const row = this.dm.row(who);
    const msg = row && Array.isArray(row.msgs) ? row.msgs.find((m) => m.id === r.id) : null;
    if (!msg || msg.st === 'sent') return { ok: true, id: r.id, via: 'p2p' };

    const q = this._queue(who, r.id, msg.text || text, opt);
    if (!q.ok) {
      // 没有信箱地址：保留 P2P 的 queued 状态，不要假装发出去了
      return { ok: true, id: r.id, via: 'p2p', mail: q.reason };
    }
    return { ok: true, id: r.id, via: 'mail' };
  }

  _queue(fp, msgId, text, opt) {
    const row = this.friends.rows.get(fp);
    if (!row) return { ok: false, reason: 'not-friend' };
    if (!row.boxPub) return { ok: false, reason: 'no-mailbox' };
    if (!row.relationId) return { ok: false, reason: 'no-relation' };
    if (String(text || '').trim() === '') return { ok: false, reason: 'empty' };

    const s = this._state();
    const seq = Math.min(MAX_SEQ, (Number(s.seq[fp]) || 0) + 1);
    s.seq[fp] = seq;

    const env = this.inbox.compose('dm', {
      msgId: msgId,
      senderEpoch: s.dmEpoch,
      seq: seq,
      text: String(text),
      emoji: opt && opt.emoji ? true : null
    }, { to: fp, toBox: row.boxPub, relationId: row.relationId });

    s.outbox.push({
      id: env.id,
      to: fp,
      toBox: row.boxPub,
      type: 'dm',
      envelope: env,
      state: 'queued',
      tries: 0,
      nextAt: 0,
      at: Date.now()
    });
    this.mailbox.save();
    return { ok: true, seq: seq, envelope: env };
  }

  /* mail 收到的 dm：映射成 Dm 的入参。
     Dm 自己去重（has(fp, mid)），所以重复投递不会变成两条。 */
  ingest(env) {
    if (!env || env.type !== 'dm') return { ok: false, reason: 'type' };
    const fp = String(env.from || '');
    if (!this.friends.rows.has(fp)) return { ok: false, reason: 'not-friend' };
    const data = env.data || {};
    const mid = String(data.msgId || '');
    if (!mid) return { ok: false, reason: 'no-id' };
    const text = String(data.text || '');
    if (!text.trim()) return { ok: false, reason: 'empty' };

    let accepted = false;
    try {
      accepted = this.dm.receive(fp, {
        type: 'dm',
        data: {
          mid: mid,
          text: text,
          at: env.at,
          emoji: data.emoji === true
        }
      }) === true;
    } catch (_) {
      accepted = false;
    }
    if (!accepted) {
      // Dm 拒收（比如好友关系已断）：不要回 received，让对方继续重试
      return { ok: false, reason: 'dm-rejected' };
    }
    return { ok: true, id: mid };
  }

  /* 回执：mail 的 received 里每个 ref 映射成 Dm 的 dma。 */
  applyReceipt(env) {
    if (!env || env.type !== 'received') return { ok: false, reason: 'type' };
    const fp = String(env.from || '');
    if (!this.friends.rows.has(fp)) return { ok: false, reason: 'not-friend' };
    const refs = Array.isArray(env.data && env.data.refs) ? env.data.refs : [];
    let n = 0;
    for (const ref of refs) {
      if (!Array.isArray(ref) || ref.length < 2) continue;
      const id = String(ref[1] || '');
      if (!id) continue;
      try {
        if (this.dm.receive(fp, { type: 'dma', data: { mid: id } })) n++;
      } catch (_) {}
    }
    return { ok: true, applied: n };
  }

  /* 收到 dm 后回一条 received。批量最多 20 条（与 §20.6.1 一致）。 */
  queueReceipt(fp, ids, result) {
    const row = this.friends.rows.get(fp);
    if (!row || !row.boxPub || !row.relationId) return { ok: false, reason: 'no-mailbox' };
    const list = (ids || []).slice(0, 20).map((id) => [
      'dm', String(id), row.relationId, result || 'durable'
    ]);
    if (!list.length) return { ok: false, reason: 'empty' };
    const env = this.inbox.compose('received', { refs: list }, {
      to: fp, toBox: row.boxPub, relationId: row.relationId
    });
    const s = this._state();
    s.outbox.push({
      id: env.id, to: fp, toBox: row.boxPub, type: 'received',
      envelope: env, state: 'queued', tries: 0, nextAt: 0, at: Date.now()
    });
    this.mailbox.save();
    return { ok: true, count: list.length };
  }
}

module.exports = { MailDm, MAX_SEQ };
