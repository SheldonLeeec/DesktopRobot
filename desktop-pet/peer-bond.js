/* ============================================================
 * 亲密关系 · 主进程服务（M5）
 * ------------------------------------------------------------
 * 关系是「火花这本账」的容器：
 *   - 绑定是四步事务：offer → accept → commit → ack；
 *   - 每次邀请随机 bondId，旧 accept 不能复活已解除的关系；
 *   - 亲密度只从本 generation 的本地已验证互动累加，不接收远端覆盖；
 *   - 解除单方立即生效，写墓碑，30 天后清详情。
 *
 * 这里不认识 Electron，也不认识面板；落盘走 safeStorage 注入。
 * ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const BC = require('./bond-calc');

const SYNC_MS = 30 * 60 * 1000;
const RESEND_MS = 6 * 60 * 60 * 1000;
const WEAR_MS = 10 * 60 * 1000;
const TICK_MS = 60 * 1000;

class BondService {
  /**
   * @param {object} opts
   *   file / safe / identity / getFriends / getConfig
   *   clock() / notify(text) / getWear() / log(line)
   */
  constructor(opts) {
    const o = opts || {};
    this.file = o.file;
    this.safe = o.safe;
    this.owner = String((o.identity && o.identity.fp) || '');
    this.getFriends = o.getFriends || (() => null);
    this.getConfig = o.getConfig || (() => ({}));
    this.saveConfig = o.saveConfig || (() => {});
    this.clock = o.clock || (() => Date.now());
    this.notify = o.notify || (() => {});
    this.getWear = o.getWear || (() => null);
    this.log = o.log || (() => {});
    this.bonds = [];
    this.tombstones = [];
    this.lastSyncAt = 0;
    this.lastWearCheck = 0;
    this.wasOnline = new Set();
    this._dropTimers = new Map();
    this.load();
    this.timer = setInterval(() => this.tick(), TICK_MS);
    if (this.timer.unref) this.timer.unref();
  }

  dispose() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const t of this._dropTimers.values()) clearTimeout(t);
    this._dropTimers.clear();
  }

  today() {
    return new Date(this.clock()).toISOString().slice(0, 10);
  }

  /* ---------------- 落盘 ---------------- */

  load() {
    this.bonds = [];
    this.tombstones = [];
    if (!this.file || !this.safe || !this.safe.isEncryptionAvailable()) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (!raw || raw.owner !== this.owner || !raw.data) return;
      const obj = JSON.parse(this.safe.decryptString(Buffer.from(raw.data, 'base64')));
      const list = Array.isArray(obj && obj.bonds) ? obj.bonds : [];
      for (const b of list) {
        const n = BC.normalizeBond(b);
        if (n && n.peerFp) this.bonds.push(n);
      }
      const tombs = Array.isArray(obj && obj.tombstones) ? obj.tombstones : [];
      for (const t of tombs) {
        const n = BC.normalizeTombstone(t);
        if (n) this.tombstones.push(n);
      }
    } catch (e) {
      this.log('bond-load-fail:' + String((e && e.message) || e).slice(0, 80));
    }
  }

  save() {
    if (!this.file || !this.safe || !this.safe.isEncryptionAvailable()) return false;
    try {
      const data = this.safe.encryptString(JSON.stringify({
        v: 1,
        bonds: this.bonds,
        tombstones: this.tombstones.slice(-400)
      })).toString('base64');
      const tmp = this.file + '.tmp';
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(tmp, JSON.stringify({ owner: this.owner, data: data }));
      fs.renameSync(tmp, this.file);
      return true;
    } catch (e) {
      this.log('bond-save-fail:' + String((e && e.message) || e).slice(0, 80));
      return false;
    }
  }

  /* ---------------- 基础 ---------------- */

  _friends() {
    const map = new Map();
    try {
      const f = this.getFriends();
      const st = f && f.status ? f.status() : null;
      for (const row of (st && Array.isArray(st.friends) ? st.friends : [])) {
        if (row && row.state === 'accepted') map.set(row.fp, row);
      }
    } catch (e) {}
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

  _find(bondId) {
    return this.bonds.find((b) => b.bondId === bondId) || null;
  }

  _tomb(bondId) {
    return this.tombstones.find((t) => t.bondId === bondId) || null;
  }

  _addTomb(bond) {
    const t = {
      bondId: bond.bondId,
      pairKey: BC.pairKey(this.owner, bond.peerFp),
      type: bond.type,
      generation: bond.generation,
      endedAt: bond.endedAt || this.clock()
    };
    if (!this._tomb(t.bondId)) this.tombstones.push(t);
    if (this.tombstones.length > 400) this.tombstones = this.tombstones.slice(-400);
  }

  _generation(peerFp, type) {
    let max = 0;
    for (const t of this.tombstones) {
      if (t.pairKey === BC.pairKey(this.owner, peerFp) && t.type === type) max = Math.max(max, t.generation);
    }
    for (const b of this.bonds) {
      if (b.peerFp === peerFp && b.type === type) max = Math.max(max, b.generation);
    }
    return max + 1;
  }

  _nick(fp) {
    const f = this._friends().get(fp);
    return (f && (f.display || f.nick)) || '好友';
  }

  _activeWith(fp) {
    return this.bonds.find((b) => b.peerFp === fp && b.state === 'active') || null;
  }

  /* 拒绝不落盘：直接从列表移除，并通知发起方以外的人（这里只是本地提示）。 */
  _dropSoon(bondId, ms) {
    const old = this._dropTimers.get(bondId);
    if (old) clearTimeout(old);
    const t = setTimeout(() => {
      this._dropTimers.delete(bondId);
      const i = this.bonds.findIndex((b) => b.bondId === bondId);
      if (i >= 0 && this.bonds[i].state === 'declined') {
        this.bonds.splice(i, 1);
        this.save();
      }
    }, ms || 30 * 1000);
    if (t.unref) t.unref();
    this._dropTimers.set(bondId, t);
  }

  /* ---------------- 发起 / 同意 / 解除 ---------------- */

  offer(fp, type, opts) {
    const id = String(fp || '');
    if (!this._can(id)) return { ok: false, reason: 'not-friend' };
    const t = BC.sanitizeType(type);
    if (!t) return { ok: false, reason: 'bad-type' };
    const now = this.clock();
    const chk = BC.canOffer(this.bonds, id, t, now);
    if (!chk.ok) return chk;

    const o = opts || {};
    const nickname = BC.sanitizeNickname(o.nickname);
    const anniversary = BC.sanitizeMonthDay(o.anniversary) || BC.monthDayOf(now);
    const bondId = BC.newBondId();
    const generation = this._generation(id, t);
    const pk = BC.pairKey(this.owner, id);
    const digest = BC.commitDigest(bondId, t, pk, generation);
    const rec = BC.normalizeBond({
      bondId: bondId, peerFp: id, type: t, state: 'offered',
      since: now, createdAt: now, expiresAt: now + BC.INVITE_TTL,
      generation: generation, digest: digest,
      nickname: nickname, anniversary: anniversary,
      incoming: false, shareWear: false
    });
    this.bonds.push(rec);
    this.save();

    const payload = {
      k: 'offer', bondId: bondId, type: t, since: now,
      generation: generation, digest: digest,
      nickname: nickname, anniversary: anniversary
    };
    const sent = this._send(id, 'bond-offer', payload);
    rec.lastSentAt = sent ? now : 0;
    this.save();
    this.log('bond-offer fp=' + id + ' type=' + t + ' sent=' + sent);
    return { ok: true, bond: this._public(rec, now) };
  }

  accept(bondId) {
    const b = this._find(String(bondId || ''));
    if (!b) return { ok: false, reason: 'not-found' };
    if (!b.incoming) return { ok: false, reason: 'not-incoming' };
    if (b.state === 'active') return { ok: true, duplicate: true };
    if (b.state === 'accepting') return { ok: true, duplicate: true };
    if (b.state !== 'offered') return { ok: false, reason: 'bad-state' };
    const now = this.clock();
    if (b.expiresAt && now > b.expiresAt) {
      b.state = 'expired';
      this.save();
      return { ok: false, reason: 'expired' };
    }
    const others = this.bonds.filter((x) => x.bondId !== b.bondId);
    const chk = BC.canAccept(others, b.type);
    if (!chk.ok) {
      b.state = 'declined';
      this.save();
      this._send(b.peerFp, 'bond-decline', { k: 'decline', bondId: b.bondId, reason: '名额已满' });
      this._dropSoon(b.bondId, 1000);
      return { ok: false, reason: chk.reason };
    }
    b.state = 'accepting';
    b.acceptAt = now;
    this.save();
    const sent = this._send(b.peerFp, 'bond-accept', { k: 'accept', bondId: b.bondId, digest: b.digest });
    b.lastSentAt = sent ? now : 0;
    this.save();
    return { ok: true, bond: this._public(b, now) };
  }

  decline(bondId, reason) {
    const b = this._find(String(bondId || ''));
    if (!b) return { ok: false, reason: 'not-found' };
    this._send(b.peerFp, 'bond-decline', {
      k: 'decline', bondId: b.bondId, reason: String(reason || '').slice(0, 40)
    });
    b.state = 'declined';
    this.save();
    this._dropSoon(b.bondId, 1000);
    return { ok: true };
  }

  end(bondId, reason) {
    const b = this._find(String(bondId || ''));
    if (!b) return { ok: false, reason: 'not-found' };
    if (b.state === 'ended') return { ok: true, duplicate: true };
    const now = this.clock();
    b.state = 'ended';
    b.endedAt = now;
    this._addTomb(b);
    const sent = this._send(b.peerFp, 'bond-end', {
      k: 'end', bondId: b.bondId, reason: String(reason || '').slice(0, 40)
    });
    b.endDelivered = sent;
    b.lastSentAt = sent ? now : 0;
    this.save();
    this.log('bond-end fp=' + b.peerFp + ' delivered=' + sent);
    return { ok: true, delivered: sent, name: this._nick(b.peerFp) };
  }

  /* 好友被删除：关系自动变 ended，但不静默消失（本地留一条记录 + 墓碑）。 */
  onFriendRemoved(fp) {
    const id = String(fp || '');
    let n = 0;
    for (const b of this.bonds) {
      if (b.peerFp !== id || b.state === 'ended') continue;
      b.state = 'ended';
      b.endedAt = this.clock();
      b.endDelivered = false;
      this._addTomb(b);
      n += 1;
    }
    if (n) this.save();
    return { ok: true, ended: n };
  }

  /* ---------------- 收包 ---------------- */

  onMessage(fp, m) {
    const from = String(fp || '');
    if (!m || !this._can(from)) return { ok: false, reason: 'not-friend' };
    const type = String(m.type || '');
    if (!/^bond-/.test(type)) return { ok: false, reason: 'not-bond' };
    const data = m.data || {};
    const kind = type === 'bond-offer' ? 'offer'
      : type === 'bond-accept' ? 'accept'
        : type === 'bond-commit' ? 'commit'
          : type === 'bond-ack' ? 'ack'
            : type === 'bond-end-ack' ? 'endAck'
              : type === 'bond-decline' ? 'decline'
                : type === 'bond-end' ? 'end'
                  : type === 'bond-sync' ? 'sync'
                    : type === 'bond-wear' ? 'wear' : '';
    if (!kind) return { ok: false, reason: 'unknown' };
    const w = BC.sanitizeWire(Object.assign({}, data, { k: kind }), this.clock());
    if (!w) return { ok: false, reason: 'bad-payload' };

    if (kind === 'offer') return this._onOffer(from, w);
    if (kind === 'accept') return this._onAccept(from, w);
    if (kind === 'commit') return this._onCommit(from, w);
    if (kind === 'ack') return this._onAck(from, w);
    if (kind === 'decline') return this._onDecline(from, w);
    if (kind === 'end') return this._onEnd(from, w);
    if (kind === 'endAck') return this._onEndAck(from, w);
    if (kind === 'sync') return this._onSync(from, w);
    if (kind === 'wear') return this._onWear(from, w);
    return { ok: false, reason: 'unknown' };
  }

  _onOffer(from, w) {
    const now = this.clock();
    const exist = this._find(w.bondId);
    if (exist) return { ok: true, duplicate: true };
    if (this._tomb(w.bondId)) return { ok: false, reason: 'stale' };
    if (w.digest !== BC.commitDigest(w.bondId, w.type, BC.pairKey(this.owner, from), w.generation)) {
      return { ok: false, reason: 'bad-digest' };
    }
    if (this._activeWith(from)) {
      this._send(from, 'bond-decline', { k: 'decline', bondId: w.bondId, reason: '已有关系' });
      return { ok: false, reason: 'already-bound' };
    }
    /* 刚解除的 7 天冷却对「对方发来的邀请」同样生效。 */
    if (BC.rebindBlocked(this.bonds, from, w.type, now)) {
      this._send(from, 'bond-decline', { k: 'decline', bondId: w.bondId, reason: '刚解除，7 天后再试' });
      return { ok: false, reason: 'cooldown' };
    }
    /* 同一个好友、同一种关系只保留一条待回应邀请。
       否则对方换个 bondId 重发就能把 bonds 列表和磁盘文件刷爆。 */
    const pendingIn = this.bonds.filter((x) => x.incoming &&
      (x.state === 'offered' || x.state === 'accepting'));
    const same = pendingIn.find((x) => x.peerFp === from && x.type === w.type);
    if (same) {
      this._send(from, 'bond-decline', { k: 'decline', bondId: w.bondId, reason: '已有一条待回应邀请' });
      return { ok: false, reason: 'duplicate', existing: same.bondId };
    }
    /* 全局待回应上限：多个好友同时申请 cp 是正常的，但不需要无限条。
       超出的直接拒，避免 UI 和磁盘被大量「挂着不处理」的邀请拖垮。 */
    if (pendingIn.length >= BC.MAX_PENDING_IN) {
      this._send(from, 'bond-decline', { k: 'decline', bondId: w.bondId, reason: '邀请太多，稍后再试' });
      return { ok: false, reason: 'busy' };
    }
    /* 只挡「已经生效」和「我自己正在发起的」；多封来信可以同时挂着，
       先同意的那条生效，其余在同意时再拒。 */
    if (BC.countType(this.bonds, w.type, false) >= BC.limitOf(w.type)) {
      this._send(from, 'bond-decline', { k: 'decline', bondId: w.bondId, reason: '名额已满' });
      return { ok: false, reason: 'limit' };
    }
    const rec = BC.normalizeBond({
      bondId: w.bondId, peerFp: from, type: w.type, state: 'offered',
      since: w.since, createdAt: now, expiresAt: now + BC.INVITE_TTL,
      generation: w.generation, digest: w.digest,
      nickname: '', anniversary: w.anniversary,
      incoming: true, shareWear: false
    });
    this.bonds.push(rec);
    this.save();
    try { this.notify(this._nick(from) + ' 想和你成为「' + BC.typeLabel(w.type) + '」，在亲密关系里查看'); } catch (e) {}
    return { ok: true, bond: this._public(rec, now) };
  }

  _onAccept(from, w) {
    const b = this._find(w.bondId);
    if (!b || b.peerFp !== from || b.incoming) return { ok: false, reason: 'not-found' };
    if (b.state === 'active') return { ok: true, duplicate: true };
    if (b.state !== 'offered' && b.state !== 'accepting') return { ok: false, reason: 'bad-state' };
    const now = this.clock();
    if (b.expiresAt && now > b.expiresAt) {
      b.state = 'expired';
      this.save();
      this._send(from, 'bond-decline', { k: 'decline', bondId: b.bondId, reason: '邀请已过期' });
      return { ok: false, reason: 'expired' };
    }
    if (w.digest && w.digest !== b.digest) return { ok: false, reason: 'bad-digest' };
    if (this._tomb(b.bondId)) return { ok: false, reason: 'stale' };
    const others = this.bonds.filter((x) => x.bondId !== b.bondId);
    if (BC.countType(others, b.type, false) >= BC.limitOf(b.type)) {
      b.state = 'declined';
      this.save();
      this._send(from, 'bond-decline', { k: 'decline', bondId: b.bondId, reason: '名额已满' });
      this._dropSoon(b.bondId, 1000);
      return { ok: false, reason: 'limit' };
    }
    b.state = 'accepting';
    this.save();
    const sent = this._send(from, 'bond-commit', { k: 'commit', bondId: b.bondId, digest: b.digest });
    b.lastSentAt = sent ? now : 0;
    this.save();
    return { ok: true };
  }

  _onCommit(from, w) {
    const b = this._find(w.bondId);
    if (!b || b.peerFp !== from || !b.incoming) return { ok: false, reason: 'not-found' };
    if (b.state === 'active') {
      this._send(from, 'bond-ack', { k: 'ack', bondId: b.bondId, digest: b.digest });
      return { ok: true, duplicate: true };
    }
    if (b.state !== 'accepting') return { ok: false, reason: 'bad-state' };
    if (w.digest !== b.digest) return { ok: false, reason: 'bad-digest' };
    if (this._tomb(b.bondId)) return { ok: false, reason: 'stale' };
    const now = this.clock();
    b.state = 'active';
    b.activeAt = now;
    b.lastSentAt = 0;
    this.save();
    this._send(from, 'bond-ack', { k: 'ack', bondId: b.bondId, digest: b.digest });
    try { this.notify('和 ' + this._nick(from) + ' 的「' + BC.typeLabel(b.type) + '」关系已建立'); } catch (e) {}
    return { ok: true, bond: this._public(b, now) };
  }

  _onAck(from, w) {
    const b = this._find(w.bondId);
    if (!b || b.peerFp !== from) return { ok: false, reason: 'not-found' };
    if (b.state === 'active') return { ok: true, duplicate: true };
    if (b.state !== 'accepting') return { ok: false, reason: 'bad-state' };
    if (w.digest && w.digest !== b.digest) return { ok: false, reason: 'bad-digest' };
    b.state = 'active';
    b.activeAt = this.clock();
    b.lastSentAt = 0;
    this.save();
    try { this.notify('和 ' + this._nick(from) + ' 的「' + BC.typeLabel(b.type) + '」关系已建立'); } catch (e) {}
    return { ok: true, bond: this._public(b, this.clock()) };
  }

  _onDecline(from, w) {
    const b = this._find(w.bondId);
    if (!b || b.peerFp !== from) return { ok: false, reason: 'not-found' };
    if (b.state === 'active') return { ok: false, reason: 'already-active' };
    const why = w.reason ? '（' + w.reason + '）' : '';
    b.state = 'declined';
    this.save();
    this._dropSoon(b.bondId, 30000);
    try { this.notify('和 ' + this._nick(from) + ' 的关系邀请没有接受' + why); } catch (e) {}
    return { ok: true };
  }

  _onEnd(from, w) {
    const b = this._find(w.bondId);
    const now = this.clock();
    if (b && b.peerFp === from) {
      const wasActive = b.state === 'active';
      b.state = 'ended';
      b.endedAt = now;
      b.endDelivered = true;
      this._addTomb(b);
      this.save();
      if (wasActive) {
        try { this.notify(this._nick(from) + ' 解除了你们的亲密关系'); } catch (e) {}
      }
    } else {
      if (!this._tomb(w.bondId)) {
        this.tombstones.push({
          bondId: w.bondId,
          pairKey: BC.pairKey(this.owner, from),
          type: '',
          generation: 1,
          endedAt: now
        });
        this.save();
      }
    }
    this._send(from, 'bond-end-ack', { k: 'endAck', bondId: w.bondId });
    return { ok: true };
  }

  _onEndAck(from, w) {
    const b = this._find(w.bondId);
    if (!b || b.peerFp !== from) return { ok: false, reason: 'not-found' };
    b.endDelivered = true;
    this.save();
    return { ok: true };
  }

  _onSync(from, w) {
    const now = this.clock();
    const b = this._find(w.bondId);
    /* 别人不能替另一段关系写墓碑：bondId 存在但主人不是发件人时直接拒，
       否则可以用一条 sync 把别人的 bondId 塞进本机墓碑表。 */
    if (b && b.peerFp !== from) return { ok: false, reason: 'not-found' };
    if (w.state === 'ended') {
      if (b && b.peerFp === from && b.state !== 'ended') {
        b.state = 'ended';
        b.endedAt = now;
        b.endDelivered = true;
        this._addTomb(b);
        this.save();
        try { this.notify(this._nick(from) + ' 解除了你们的亲密关系'); } catch (e) {}
      } else if (!this._tomb(w.bondId)) {
        this.tombstones.push({
          bondId: w.bondId, pairKey: BC.pairKey(this.owner, from),
          type: w.type, generation: w.generation, endedAt: now
        });
        this.save();
      }
      return { ok: true };
    }

    /* active：墓碑优先，旧 commit 不能复活。 */
    if (this._tomb(w.bondId)) return { ok: false, reason: 'stale' };
    if (b && b.peerFp === from) {
      if (b.state === 'ended') return { ok: false, reason: 'stale' };
      if (b.state !== 'active') {
        b.state = 'active';
        b.activeAt = now;
        if (w.since) b.since = Math.min(b.since || w.since, w.since);
        if (w.anniversary) b.anniversary = w.anniversary;
        this.save();
        try { this.notify('和 ' + this._nick(from) + ' 的「' + BC.typeLabel(b.type) + '」关系已恢复'); } catch (e) {}
      }
      return { ok: true, duplicate: true };
    }
    if (BC.countType(this.bonds, w.type, true) >= BC.limitOf(w.type)) return { ok: false, reason: 'limit' };
    const rec = BC.normalizeBond({
      bondId: w.bondId, peerFp: from, type: w.type, state: 'active',
      since: w.since || now, activeAt: now, createdAt: now,
      generation: w.generation, digest: '',
      nickname: '', anniversary: w.anniversary || BC.monthDayOf(w.since || now),
      incoming: true, recovered: true, shareWear: false
    });
    this.bonds.push(rec);
    this.save();
    try { this.notify('已恢复和 ' + this._nick(from) + ' 的「' + BC.typeLabel(w.type) + '」关系'); } catch (e) {}
    return { ok: true, recovered: true };
  }

  _onWear(from, w) {
    const b = this._find(w.bondId);
    if (!b || b.peerFp !== from || b.state !== 'active') return { ok: false, reason: 'not-found' };
    if (!b.shareWear) return { ok: false, reason: 'not-sharing' };
    b.peerWear = w.off ? null : BC.wearOf(w);
    this.save();
    return { ok: true };
  }

  /* ---------------- 亲密度 ---------------- */

  note(kind, fps, sourceId) {
    const k = String(kind || '');
    const weight = BC.WEIGHTS[k] || 0;
    if (!weight) return { ok: false, reason: 'bad-kind' };
    const now = this.clock();
    const day = this.today();
    const src = String(sourceId || '') || (k + ':' + day);
    let touched = false;
    const ups = [];
    for (const fp of (Array.isArray(fps) ? fps : [])) {
      const id = String(fp || '');
      if (!id || id === this.owner) continue;
      const b = this._activeWith(id);
      if (!b) continue;
      const eid = BC.sha256('qc-bond-ev|' + b.bondId + '|' + k + '|' + src).slice(0, 24);
      if (b.seen.indexOf(eid) >= 0) continue;
      b.seen.push(eid);
      if (b.seen.length > 800) b.seen = b.seen.slice(-800);
      touched = true;
      const used = Math.max(0, Math.floor(Number(b.daily[day]) || 0));
      const room = BC.DAILY_CAP - used;
      if (room <= 0) continue;
      const add = Math.min(weight, room);
      const before = BC.levelOf(b.intimacy);
      b.intimacy += add;
      b.daily[day] = used + add;
      const after = BC.levelOf(b.intimacy);
      if (after > before) {
        ups.push({ fp: id, level: after, title: BC.titleOf(b.type, after) });
      }
    }
    if (touched) {
      for (const b of this.bonds) {
        if (b.state !== 'active') continue;
        for (const d of Object.keys(b.daily)) {
          const at = Date.parse(d);
          if (!Number.isFinite(at) || now - at > 90 * BC.DAY_MS) delete b.daily[d];
        }
      }
      this.save();
      for (const u of ups) {
        try { this.notify('和 ' + this._nick(u.fp) + ' 的亲密度升到 Lv' + u.level + ' · ' + u.title); } catch (e) {}
      }
    }
    return { ok: true, touched: touched };
  }

  /* 手动补一次状态信标：对方重装后不用等 30 分钟。 */
  sync(bondId) {
    const b = this._find(String(bondId || ''));
    if (!b || b.state !== 'active') return { ok: false, reason: 'not-active' };
    const sent = this._send(b.peerFp, 'bond-sync', {
      k: 'sync', bondId: b.bondId, type: b.type, state: 'active',
      since: b.since, generation: b.generation, anniversary: b.anniversary
    });
    return { ok: sent !== false };
  }

  /* ---------------- 设置 ---------------- */

  setNickname(bondId, nickname) {
    const b = this._find(String(bondId || ''));
    if (!b || b.state !== 'active') return { ok: false, reason: 'not-found' };
    b.nickname = BC.sanitizeNickname(nickname);
    this.save();
    return { ok: true, nickname: b.nickname };
  }

  setAnniversary(bondId, md) {
    const b = this._find(String(bondId || ''));
    if (!b || b.state !== 'active') return { ok: false, reason: 'not-found' };
    const day = BC.sanitizeMonthDay(md);
    if (!day) return { ok: false, reason: 'bad-day' };
    b.anniversary = day;
    this.save();
    return { ok: true, anniversary: day };
  }

  setShareWear(bondId, on) {
    const b = this._find(String(bondId || ''));
    if (!b || b.state !== 'active') return { ok: false, reason: 'not-found' };
    b.shareWear = on === true;
    if (!b.shareWear) b.peerWear = null;
    this.save();
    this.pushWear(b.bondId);
    return { ok: true, shareWear: b.shareWear };
  }

  /* 双方都打开「比对同款」后，各自再推一次，否则先打开的一方拿不到对方穿搭。 */
  pushWear(bondId) {
    const b = this._find(String(bondId || ''));
    if (!b || b.state !== 'active') return { ok: false, reason: 'not-found' };
    const sent = this._send(b.peerFp, 'bond-wear', b.shareWear
      ? Object.assign({ k: 'wear', bondId: b.bondId }, BC.wearOf(this.getWear()))
      : { k: 'wear', bondId: b.bondId, off: true });
    b.lastWearAt = this.clock();
    this.save();
    return { ok: sent !== false };
  }

  remindOn() {
    const cfg = this.getConfig() || {};
    return cfg.peerBondRemind !== false;
  }

  setRemind(on) {
    const cfg = this.getConfig() || {};
    cfg.peerBondRemind = on === true;
    try { this.saveConfig(cfg); } catch (e) {}
    return { ok: true, on: cfg.peerBondRemind };
  }

  /* ---------------- 定时 ---------------- */

  /* 对方刚上线：立刻把 pending 的 offer/accept/commit/end 补发一次，
     再补一个状态信标；不用等 6 小时的常规重试。 */
  _resend(b, now, friends, force) {
    const f = friends.get(b.peerFp);
    if (!f || (!f.online && !force)) return false;
    if (b.state === 'offered' && !b.incoming) {
      if (!force && now - (b.lastSentAt || 0) < RESEND_MS) return false;
      const sent = this._send(b.peerFp, 'bond-offer', {
        k: 'offer', bondId: b.bondId, type: b.type, since: b.since,
        generation: b.generation, digest: b.digest,
        nickname: b.nickname, anniversary: b.anniversary
      });
      b.lastSentAt = sent ? now : 0;
      return true;
    }
    if (b.state === 'accepting') {
      if (!force && now - (b.lastSentAt || 0) < RESEND_MS) return false;
      const sent = this._send(b.peerFp, b.incoming ? 'bond-accept' : 'bond-commit',
        { k: b.incoming ? 'accept' : 'commit', bondId: b.bondId, digest: b.digest });
      b.lastSentAt = sent ? now : 0;
      return true;
    }
    if (b.state === 'ended' && !b.endDelivered) {
      if (!force && now - (b.lastSentAt || 0) < RESEND_MS) return false;
      const sent = this._send(b.peerFp, 'bond-end', { k: 'end', bondId: b.bondId, reason: '解除关系' });
      b.endDelivered = sent;
      b.lastSentAt = sent ? now : 0;
      return true;
    }
    if (b.state === 'active') {
      let changed = false;
      if (force) {
        this._send(b.peerFp, 'bond-sync', {
          k: 'sync', bondId: b.bondId, type: b.type, state: 'active',
          since: b.since, generation: b.generation, anniversary: b.anniversary
        });
        changed = true;
      }
      if (b.shareWear && (force || now - (b.lastWearAt || 0) > WEAR_MS)) {
        this._send(b.peerFp, 'bond-wear',
          Object.assign({ k: 'wear', bondId: b.bondId }, BC.wearOf(this.getWear())));
        b.lastWearAt = now;
        changed = true;
      }
      return changed;
    }
    return false;
  }

  tick() {
    const now = this.clock();
    const friends = this._friends();
    const online = new Set();
    for (const [fp, f] of friends) if (f && f.online) online.add(fp);
    let dirty = false;

    for (const b of this.bonds) {
      /* 1) 邀请过期 */
      if ((b.state === 'offered' || b.state === 'accepting') && b.expiresAt && now > b.expiresAt) {
        b.state = 'expired';
        dirty = true;
        if (!b.incoming) {
          try { this.notify('和 ' + this._nick(b.peerFp) + ' 的关系邀请已过期'); } catch (e) {}
        }
      }

      /* 2) 补发：刚上线立即补，否则按 6 小时节流。 */
      const just = online.has(b.peerFp) && !this.wasOnline.has(b.peerFp);
      if (this._resend(b, now, friends, just)) dirty = true;

      /* 3) 纪念日提醒：提前 3 天和当天各一次，上午 9 点后。 */
      if (b.state === 'active' && this.remindOn()) {
        const ann = BC.nextAnniversary(b.anniversary, now);
        const day = this.today();
        if (ann && (ann.daysLeft === 0 || ann.daysLeft === 3) && b.lastRemindDay !== day) {
          let hour = 9;
          try { hour = new Date(now).getHours(); } catch (e) {}
          if (hour >= 9) {
            b.lastRemindDay = day;
            dirty = true;
            try {
              this.notify(ann.daysLeft === 0
                ? ('今天是和 ' + this._nick(b.peerFp) + ' 的纪念日')
                : ('还有 3 天是和你 ' + this._nick(b.peerFp) + ' 的纪念日'));
            } catch (e) {}
          }
        }
      }

    }

    this.wasOnline = online;

    /* 5) 状态信标：30 分钟一次，用于对方重装后的恢复。 */
    if (now - this.lastSyncAt > SYNC_MS) {
      this.lastSyncAt = now;
      for (const b of this.bonds) {
        if (b.state !== 'active') continue;
        if (!friends.get(b.peerFp)) continue;
        this._send(b.peerFp, 'bond-sync', {
          k: 'sync', bondId: b.bondId, type: b.type, state: 'active',
          since: b.since, generation: b.generation, anniversary: b.anniversary
        });
      }
    }

    /* 6) 清理：解除 30 天后删详情，墓碑保留；过期邀请 3 天后删。 */
    const keep = [];
    for (const b of this.bonds) {
      if (b.state === 'ended' && b.endedAt && now - b.endedAt > BC.END_KEEP) { dirty = true; continue; }
      if ((b.state === 'expired' || b.state === 'declined') && now - (b.endedAt || b.createdAt || now) > 3 * BC.DAY_MS) {
        dirty = true;
        continue;
      }
      keep.push(b);
    }
    if (keep.length !== this.bonds.length) this.bonds = keep;

    if (dirty) this.save();
  }

  /* ---------------- 查询 ---------------- */

  _public(b, now) {
    const f = this._friends().get(b.peerFp) || {};
    const s = BC.summary(b, now) || {};
    const mine = BC.wearOf(this.getWear());
    return {
      bondId: b.bondId,
      fp: b.peerFp,
      nick: f.nick || '好友',
      display: f.display || f.nick || '好友',
      av: f.av || null,
      online: !!f.online,
      type: b.type,
      typeLabel: BC.typeLabel(b.type),
      frame: (BC.TYPE_INFO[b.type] || {}).frame || '合照框',
      typeNote: (BC.TYPE_INFO[b.type] || {}).note || '',
      state: b.state,
      incoming: b.incoming,
      recovered: b.recovered,
      since: b.since,
      days: s.days || 1,
      intimacy: b.intimacy,
      level: s.level || 1,
      title: s.title || '初识',
      levelFloor: s.levelFloor || 0,
      levelNext: s.levelNext || 0,
      anniversary: s.anniversary,
      anniversaryMd: b.anniversary,
      nickname: b.nickname,
      shareWear: b.shareWear,
      sameOutfit: b.shareWear && BC.sameOutfit(mine, b.peerWear, true),
      endDelivered: b.endDelivered,
      expiresAt: b.expiresAt
    };
  }

  status() {
    const now = this.clock();
    const active = [];
    const incoming = [];
    const outgoing = [];
    for (const b of this.bonds) {
      if (b.state === 'active') active.push(this._public(b, now));
      else if ((b.state === 'offered' || b.state === 'accepting') && b.incoming) incoming.push(this._public(b, now));
      else if (b.state === 'offered' || b.state === 'accepting') outgoing.push(this._public(b, now));
    }
    active.sort((a, b) => b.days - a.days);
    const limits = {};
    for (const t of BC.TYPES) {
      /* used 必须和 canOffer 同一口径：只算已生效 + 我主动发起的。
         收到的邀请还没占名额（先同意者生效），把它算进来会让 UI
         把一个本可以发起的类型显示成「已满」。 */
      limits[t] = {
        used: BC.countType(this.bonds, t, false),
        incoming: BC.countType(this.bonds, t, true) - BC.countType(this.bonds, t, false),
        limit: BC.limitOf(t),
        label: BC.typeLabel(t)
      };
    }
    return {
      ok: true,
      today: this.today(),
      bonds: active,
      incoming: incoming,
      outgoing: outgoing,
      limits: limits,
      remind: this.remindOn(),
      maxNick: BC.MAX_NICK,
      note: '关系只有你们两个人看得到'
    };
  }

  detail(bondId) {
    const b = this._find(String(bondId || ''));
    if (!b) return { ok: false, reason: 'not-found' };
    return {
      ok: true,
      bond: this._public(b, this.clock()),
      levels: BC.LEVELS,
      titles: BC.TITLES[b.type] || []
    };
  }
}

module.exports = { BondService, SYNC_MS, RESEND_MS, WEAR_MS };
