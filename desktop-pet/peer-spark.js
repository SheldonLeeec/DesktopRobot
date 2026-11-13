/* ============================================================
 * 火花系统 · 主进程服务（M4）
 * ------------------------------------------------------------
 * 记账规则在 spark-calc.js，事件去重在 interaction-ledger.js；
 * 这里负责：谁和谁、什么时候写盘、什么时候给对端发同步。
 *
 * 同步只交换「活跃日集合」，不交换分数：
 * 连续段和火花值都由双方日期的交集推导，单方改时间刷不出来。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const SC = require('./spark-calc');
const { InteractionLedger, pairKey } = require('./interaction-ledger');

const SYNC_MS = 6 * 60 * 60 * 1000;
const REMIND_HOUR = 21;

class SparkService {
  /**
   * @param {object} opts
   *   file / ledgerFile / safe / identity / getFriends / getConfig
   *   clock() / notify(text) / log(line)
   */
  constructor(opts) {
    const o = opts || {};
    this.file = o.file;
    this.safe = o.safe;
    this.owner = String((o.identity && o.identity.fp) || '');
    this.getFriends = o.getFriends || (() => null);
    this.getConfig = o.getConfig || (() => ({}));
    this.clock = o.clock || (() => Date.now());
    this.notify = o.notify || (() => {});
    this.log = o.log || (() => {});
    this.pairs = {};
    this.lastSync = 0;
    this.ledger = new InteractionLedger({
      file: o.ledgerFile,
      safe: o.safe,
      owner: this.owner,
      max: 5000
    });
    this.load();
    this.replayLedger();
    this.timer = setInterval(() => this.tick(), 60 * 1000);
    if (this.timer.unref) this.timer.unref();
  }

  dispose() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  today() { return SC.todayUTC(this.clock()); }

  load() {
    this.pairs = {};
    if (!this.file || !this.safe || !this.safe.isEncryptionAvailable()) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (!raw || raw.owner !== this.owner || !raw.data) return;
      const obj = JSON.parse(this.safe.decryptString(Buffer.from(raw.data, 'base64')));
      const pairs = obj && obj.pairs && typeof obj.pairs === 'object' ? obj.pairs : {};
      for (const fp of Object.keys(pairs)) {
        if (!/^[\w-]{22}$/.test(fp)) continue;
        this.pairs[fp] = SC.normalizeRecord(pairs[fp]);
      }
    } catch (e) {}
  }

  save() {
    if (!this.file || !this.safe || !this.safe.isEncryptionAvailable()) return false;
    try {
      const data = this.safe.encryptString(JSON.stringify({ v: 2, pairs: this.pairs })).toString('base64');
      const tmp = this.file + '.tmp';
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(tmp, JSON.stringify({ owner: this.owner, data: data }));
      fs.renameSync(tmp, this.file);
      return true;
    } catch (e) {
      this.log('spark-save-fail:' + String((e && e.message) || e).slice(0, 80));
      return false;
    }
  }

  /* 崩溃恢复：账本里有、快照里还没有的日期，补回自己这本账。 */
  replayLedger() {
    for (const fp of Object.keys(this.pairs)) {
      const row = this._row(fp);
      const pk = pairKey(this.owner, fp);
      const days = this.ledger.days(pk);
      if (!days.length) continue;
      const set = new Set(row.own);
      for (const d of days) set.add(d);
      row.own = [...set].sort();
    }
  }

  _row(fp) {
    const id = String(fp || '');
    if (!this.pairs[id]) this.pairs[id] = SC.emptyRecord();
    return SC.normalizeRecord(this.pairs[id]);
  }

  _friends() {
    let st = null;
    try {
      const f = this.getFriends();
      st = f && f.status ? f.status() : null;
    } catch (e) { st = null; }
    const map = new Map();
    for (const row of (st && Array.isArray(st.friends) ? st.friends : [])) {
      if (row && row.state === 'accepted') map.set(row.fp, row);
    }
    return map;
  }

  _can(fp) { return this._friends().has(String(fp || '')); }

  _send(fp, type, data) {
    try {
      const f = this.getFriends();
      if (!f || typeof f.send !== 'function') return false;
      return f.send(fp, type, data) !== false;
    } catch (e) {
      return false;
    }
  }

  /* ---------------- 记账 ---------------- */

  record(q) {
    const e = q || {};
    const fp = String(e.peerFp || '');
    if (!this.owner || !this._can(fp)) return { ok: false, reason: 'not-friend' };
    const kind = SC.KINDS.indexOf(String(e.kind || '')) >= 0 ? String(e.kind) : '';
    if (!kind) return { ok: false, reason: 'bad-kind' };
    const at = Number(e.at) || this.clock();
    const day = SC.todayUTC(at);
    const pk = pairKey(this.owner, fp);
    const sourceId = String(e.sourceId || '') || (kind + ':' + fp + ':' + day);
    const r = this.ledger.append({ kind: kind, pairKey: pk, sourceId: sourceId, at: at, day: day });
    if (!r.ok) return r;
    const row = this._row(fp);
    if (!r.duplicate) {
      const today = this.today();
      const a = SC.applyEvent(row, { kind: kind, day: day }, today);
      if (a.ok && a.added) {
        this.save();
        /* 今天第一次和这个好友互动：把这一天告诉对方，双方账本对齐。 */
        this._send(fp, 'spark-day', { day: day });
        this.log('spark-day fp=' + fp + ' day=' + day);
      } else {
        this.save();
      }
      return { ok: true, added: !!a.added, day: day };
    }
    return { ok: true, duplicate: true, day: day };
  }

  recordAll(kind, fps, sourceId, meta) {
    const out = [];
    const seen = new Set();
    for (const fp of (Array.isArray(fps) ? fps : [])) {
      const id = String(fp || '');
      if (!id || id === this.owner || seen.has(id)) continue;
      seen.add(id);
      out.push(this.record({ kind: kind, peerFp: id, sourceId: sourceId, meta: meta }));
    }
    return out;
  }

  onInboundDm(fp, m) {
    if (!m || m.type !== 'dm') return { ok: false, reason: 'not-dm' };
    const mid = String((m.data && m.data.mid) || m.id || '');
    /* 用发送方写进消息里的时间算日：跨午夜时两端才会落在同一天。 */
    return this.record({ kind: 'msg', peerFp: fp, sourceId: 'dm:' + mid, at: (m.data && m.data.at) || Date.now() });
  }

  /* ---------------- 网络 ---------------- */

  onMessage(fp, m) {
    if (!m || !this._can(fp)) return { ok: false, reason: 'not-friend' };
    const data = m.data || {};
    if (m.type === 'spark-day') {
      const w = SC.sanitizeWire({ k: 'day', day: data.day });
      if (!w) return { ok: false, reason: 'bad-day' };
      const row = this._row(fp);
      const a = SC.addPeer(row, w.day, this.today());
      if (a.added) this.save();
      return { ok: true, added: !!a.added };
    }
    if (m.type === 'spark-sync') {
      const w = SC.sanitizeWire({ k: 'sync', days: data.days, best: data.best, last: data.last, value: data.value });
      if (!w) return { ok: false, reason: 'bad-sync' };
      const row = this._row(fp);
      const a = SC.mergeSync(row, w, this.today());
      row.lastSyncAt = this.clock();
      this.save();
      return { ok: true, added: a.added };
    }
    if (m.type === 'spark-freeze') {
      const w = SC.sanitizeWire({ k: 'freeze', until: data.until });
      if (!w) return { ok: false, reason: 'bad-freeze' };
      const row = this._row(fp);
      /* 对端最多只能冻结 7 天，不能用一个远期日期把火花永久冻住。 */
      const max = SC.addDays(this.today(), 7);
      row.frozenUntil = w.until > max ? max : w.until;
      this.save();
      return { ok: true };
    }
    if (m.type === 'spark-unfreeze') {
      const row = this._row(fp);
      row.frozenUntil = '';
      this.save();
      return { ok: true };
    }
    return { ok: false, reason: 'unknown' };
  }

  sync(fp, force) {
    const id = String(fp || '');
    if (!this._can(id)) return { ok: false, reason: 'not-friend' };
    const now = this.clock();
    const row = this._row(id);
    if (!force && row.lastSyncAt && now - row.lastSyncAt < SYNC_MS) return { ok: true, skipped: true };
    const payload = SC.syncPayload(row, this.today());
    const sent = this._send(id, 'spark-sync', payload);
    row.lastSyncAt = sent !== false ? now : 0;
    this.save();
    return { ok: sent !== false, payload: payload };
  }

  syncAll(force) {
    const today = this.today();
    let n = 0;
    for (const [fp, row] of this._friends()) {
      if (!row.online && !force) continue;
      const r = this.sync(fp, force);
      if (r.ok) n += 1;
    }
    this.log('spark-sync-all ' + n);
    return { ok: true, n: n };
  }

  /* ---------------- 冻结 / 提醒 ---------------- */

  freeze(fp, days) {
    const id = String(fp || '');
    if (!this._can(id)) return { ok: false, reason: 'not-friend' };
    const row = this._row(id);
    const r = SC.freeze(row, days, this.today());
    this.save();
    this._send(id, 'spark-freeze', { until: r.until });
    return { ok: true, until: r.until };
  }

  unfreeze(fp) {
    const id = String(fp || '');
    if (!this._can(id)) return { ok: false, reason: 'not-friend' };
    const row = this._row(id);
    SC.unfreeze(row);
    this.save();
    this._send(id, 'spark-unfreeze', {});
    return { ok: true };
  }

  remindOn() {
    const cfg = this.getConfig() || {};
    return cfg.peerSparkRemind !== false;
  }

  setRemind(on) {
    /* 配置由 main 写；服务只负责读。UI 改完下一轮 status 就能看到。 */
    return { on: on !== false };
  }

  tick() {
    const now = this.clock();
    const today = this.today();
    let dirty = false;

    for (const [fp, friend] of this._friends()) {
      const row = this._row(fp);
      const g = SC.grantCards(row, today);
      if (g.granted) dirty = true;
      const p = SC.autoProtect(row, today);
      if (p.used) {
        dirty = true;
        this.log('spark-protect fp=' + fp + ' day=' + p.day);
        this._send(fp, 'spark-day', { day: p.day });
      }
    }

    /* 每天 21:00 检查一次：连续 ≥3 天、今天还没续、没冻结、没提醒过 */
    if (this.remindOn() && new Date(now).getHours() === REMIND_HOUR) {
      for (const [fp, friend] of this._friends()) {
        const row = this._row(fp);
        const sum = SC.summary(row, today);
        if (sum.streak < 3 || sum.today || sum.frozen) continue;
        if (SC.todayUTC(row.remindAt || 0) === today && row.remindAt) continue;
        row.remindAt = now;
        dirty = true;
        try {
          this.notify('今天还没和 ' + (friend.display || friend.nick || '好友') +
            ' 续火花（连续 ' + sum.streak + ' 天）');
        } catch (e) {}
      }
    }

    if (dirty) this.save();
    if (now - this.lastSync > SYNC_MS) {
      this.lastSync = now;
      this.syncAll(false);
    }
  }

  /* ---------------- 查询 ---------------- */

  status() {
    const today = this.today();
    const friends = this._friends();
    const rows = [];
    let granted = 0;
    for (const [fp, f] of friends) {
      const row = this._row(fp);
      granted += SC.grantCards(row, today).granted;

      const s = SC.summary(row, today);
      rows.push(Object.assign({
        fp: fp,
        nick: f.nick || '好友',
        display: f.display || f.nick || '好友',
        online: !!f.online,
        av: f.av || null
      }, s));
    }
    if (granted) this.save();
    rows.sort((a, b) => (b.streak - a.streak) || (b.value - a.value));
    return {
      ok: true,
      today: today,
      pairs: rows,
      remind: this.remindOn(),
      zone: 'UTC',
      note: '每天北京时间 08:00 更新'
    };
  }

  detail(fp) {
    const id = String(fp || '');
    if (!this._can(id)) return { ok: false, reason: 'not-friend' };
    const today = this.today();
    const row = this._row(id);
    const s = SC.summary(row, today);
    const counts = (row.counts && row.counts[today]) || {};
    return {
      ok: true,
      fp: id,
      today: today,
      summary: s,
      calendar: SC.calendar(row, today, 30),
      counts: counts,
      countsToday: counts
    };
  }
}

module.exports = { SparkService, REMIND_HOUR, SYNC_MS };
