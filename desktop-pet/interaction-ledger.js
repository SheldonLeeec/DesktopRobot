/* ============================================================
 * 互动账本（M4）
 * ------------------------------------------------------------
 * 只做「把发生过的事按稳定 ID 记一次」：
 *   eventId 由业务源 ID + 类型 + pairKey 推导，重试不会重复记；
 *   pairKey 是两个指纹排序后的摘要，双方算出来一样；
 *   calendarDay 固定 UTC，避免两端时区不同把一天算成两天。
 *
 * 文件加密落盘；写临时文件再原子替换。不 require Electron。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const KINDS = ['msg', 'interact', 'study', 'game', 'visit'];
const MAX_EVENTS = 5000;
const MAX_AGE_DAYS = 400;

function sha256(s) {
  return crypto.createHash('sha256').update(String(s)).digest('hex');
}

function pairKey(a, b) {
  const ids = [String(a || ''), String(b || '')].filter(Boolean).sort();
  if (ids.length !== 2) return '';
  return sha256('qc-pair|' + ids.join('|')).slice(0, 32);
}

function eventId(sourceId, kind, pk) {
  return sha256('qc-event|' + String(kind) + '|' + String(pk) + '|' + String(sourceId)).slice(0, 32);
}

function dayOf(ms) {
  return new Date(Number(ms) || Date.now()).toISOString().slice(0, 10);
}

class InteractionLedger {
  constructor(opts) {
    const o = opts || {};
    this.file = o.file;
    this.safe = o.safe;
    this.owner = String(o.owner || '');
    this.max = Math.max(100, Math.min(20000, Number(o.max) || MAX_EVENTS));
    this.events = [];
    this.seen = new Set();
    this.load();
  }

  load() {
    this.events = [];
    this.seen = new Set();
    if (!this.file || !this.safe || !this.safe.isEncryptionAvailable()) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (!raw || raw.owner !== this.owner || !raw.data) return;
      const list = JSON.parse(this.safe.decryptString(Buffer.from(raw.data, 'base64')));
      if (!Array.isArray(list)) return;
      for (const e of list) {
        if (!e || typeof e !== 'object') continue;
        if (!e.eventId || this.seen.has(e.eventId)) continue;
        this.seen.add(e.eventId);
        this.events.push(e);
      }
      this.prune();
    } catch (e) {}
  }

  prune(now) {
    /* 事件时间可能由对端写进消息（私聊的 at）。如果直接拿它当「现在」，
       一条 10 年后的时间戳会把 cutoff 推到 9 年多后，历史账本整本删光。
       参考时间最多取到「真实现在 + 1 天」，未来时间只影响它自己那条记录。 */
    const raw = Number(now) || Date.now();
    const t = Math.min(raw, Date.now() + 86400000);
    const cutoff = new Date(t - MAX_AGE_DAYS * 86400000).toISOString().slice(0, 10);
    this.events = this.events.filter((e) => e && String(e.calendarDay || '') >= cutoff);
    if (this.events.length > this.max) this.events = this.events.slice(-this.max);
    this.seen = new Set(this.events.map((e) => e.eventId));
  }

  save() {
    if (!this.file || !this.safe || !this.safe.isEncryptionAvailable()) return false;
    try {
      const data = this.safe.encryptString(JSON.stringify(this.events)).toString('base64');
      const tmp = this.file + '.tmp';
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(tmp, JSON.stringify({ owner: this.owner, data: data }));
      fs.renameSync(tmp, this.file);
      return true;
    } catch (e) {
      return false;
    }
  }

  /**
   * 记一条事件。sourceId 是业务源自己的稳定 ID：
   * 私聊用 messageId，自习用 sessionId+roundId，游戏用 gid+end。
   * 同一 ID 重复投递只记一次。
   */
  append(ev) {
    const q = ev || {};
    const kind = KINDS.indexOf(String(q.kind || '')) >= 0 ? String(q.kind) : '';
    const pk = String(q.pairKey || '');
    if (!kind || !/^[0-9a-f]{32}$/.test(pk)) return { ok: false, reason: 'bad-event' };
    const sourceId = String(q.sourceId || '').slice(0, 120);
    if (!sourceId) return { ok: false, reason: 'bad-source' };
    const id = eventId(sourceId, kind, pk);
    if (this.seen.has(id)) return { ok: true, duplicate: true, eventId: id };
    const at = Number(q.at) || Date.now();
    const day = q.day && /^\d{4}-\d{2}-\d{2}$/.test(String(q.day)) ? String(q.day) : dayOf(at);
    const row = {
      v: 2,
      eventId: id,
      sourceId: sourceId,
      kind: kind,
      pairKey: pk,
      peerFp: /^[\w-]{22}$/.test(String(q.peerFp || '')) ? String(q.peerFp) : '',
      occurredAt: at,
      calendarDay: day,
      calendarZone: 'UTC',
      rulesVersion: 1,
      evidenceDigest: sha256([kind, pk, day, sourceId].join('|')).slice(0, 32),
      confirmation: q.confirmation === 'confirmed' ? 'confirmed' : 'pending'
    };
    this.events.push(row);
    this.seen.add(id);
    this.prune(at);
    this.save();
    return { ok: true, event: row };
  }

  list(pk) {
    const key = String(pk || '');
    return this.events.filter((e) => !key || e.pairKey === key);
  }

  days(pk) {
    return [...new Set(this.list(pk).map((e) => e.calendarDay).filter(Boolean))].sort();
  }

  /* 收到对方的 spark-day / spark-sync：把这一天该对的事件标为已确认。
     日级确认，不是逐事件摘要；它至少证明「双方都记了这一天」。 */
  confirmDay(pk, day, quiet) {
    const key = String(pk || '');
    const d = String(day || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return 0;
    let n = 0;
    for (const e of this.events) {
      if (e.pairKey !== key || e.calendarDay !== d || e.confirmation === 'confirmed') continue;
      e.confirmation = 'confirmed';
      n += 1;
    }
    if (n && !quiet) this.save();
    return n;
  }

  confirmedDays(pk) {
    return [...new Set(this.list(pk)
      .filter((e) => e.confirmation === 'confirmed')
      .map((e) => e.calendarDay).filter(Boolean))].sort();
  }

  clear(pk) {
    if (!pk) this.events = [];
    else this.events = this.events.filter((e) => e.pairKey !== pk);
    this.seen = new Set(this.events.map((e) => e.eventId));
    this.save();
    return true;
  }
}

module.exports = { InteractionLedger, KINDS, pairKey, eventId, dayOf, sha256 };
