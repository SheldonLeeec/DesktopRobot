/* ============================================================
 * 文本信箱的编排层：把 mailbox / transport / inbox / dm 装在一起
 * ------------------------------------------------------------
 * main.js 只需要构造它、调 start()、把 peer:mail 转发进来。
 * 这样主进程改动只有几行，不会把 6000 行的启动流程搅乱。
 *
 * 启动顺序（失败要能逐步回退）：
 *   mailbox → transport → 订阅 → inbox/dm → flush
 * 任何一步失败都返回 {ok:false, reason}，不抛到主流程。
 * ============================================================ */
'use strict';

const { Mailbox } = require('./peer-mailbox');
const { MailTransport } = require('./peer-mail-transport');
const { MailInbox } = require('./peer-mail-inbox');
const { MailDm } = require('./peer-mail-dm');
const M = require('./peer-mail-crypto');
const S = require('./peer-shortid');
const B = require('./peer-mail-binding');
const C = require('./peer-mail-canon');
const R = require('./peer-mail-rotate');
const { fingerprintOf } = require('./peer-identity');

const STATE = Object.freeze({
  OFF: 'off',
  STARTING: 'starting',
  READY: 'ready',
  DEGRADED: 'degraded',
  STOPPED: 'stopped'
});

function fail(reason, detail) {
  const e = new Error(reason);
  e.code = 'QC_MAIL_SERVICE';
  e.reason = reason;
  if (detail !== undefined) e.detail = detail;
  return e;
}

class MailService {
  constructor(cfg) {
    const o = cfg || {};
    this.dir = o.dir;
    this.safe = o.safe;
    this.identity = o.identity;
    this.friends = o.friends;
    this.dm = o.dm;
    this.crypto = o.crypto || M;
    this.WebSocketImpl = o.WebSocketImpl;
    this.relays = Array.isArray(o.relays) ? o.relays.slice() : [];
    this.discoverable = o.discoverable === true;
    this.acceptRequests = o.acceptRequests !== false;
    this.keepPendingText = o.keepPendingText === true;
    this.now = typeof o.now === 'function' ? o.now : () => Date.now();
    this.log = o.log || (() => {});

    this.state = STATE.OFF;
    /* 允许注入已经打开的 mailbox：测试和主进程都少开一次文件，
       也避免同一目录被锁两次。 */
    this.mailbox = o.mailbox || null;
    this.transport = null;
    this.inbox = null;
    this.mailDm = null;
    this.reason = '';
    this.handlers = { mail: [], status: [] };
  }

  on(type, cb) {
    if (this.handlers[type]) this.handlers[type].push(cb);
    return this;
  }

  emit(type, payload) {
    for (const cb of this.handlers[type] || []) {
      try { cb(payload); } catch (_) {}
    }
  }

  async start() {
    if (this.state === STATE.READY) return { ok: true };
    this.state = STATE.STARTING;

    if (!this.mailbox) {
      const opened = Mailbox.open({
        dir: this.dir,
        safe: this.safe,
        ownerFp: this.identity.fp,
        crypto: this.crypto
      });
      if (!opened.ok) {
        this.state = STATE.OFF;
        this.reason = opened.reason;
        return { ok: false, reason: opened.reason };
      }
      this.mailbox = opened.mailbox;
    }

    this.inbox = new MailInbox({
      friends: this.friends,
      mailbox: this.mailbox,
      identity: this.identity,
      now: this.now
    });
    this.mailDm = new MailDm({
      dm: this.dm,
      friends: this.friends,
      mailbox: this.mailbox,
      identity: this.identity,
      inbox: this.inbox
    });

    if (!this.relays.length) {
      // 没有中继：本地可用，但不收发。明确降级，不假装 ready。
      this.state = STATE.DEGRADED;
      this.reason = 'no-relay';
      return { ok: true, state: this.state, reason: this.reason };
    }

    try {
      this.transport = new MailTransport({
        box: { priv: Buffer.from(this.mailbox.state.boxPriv, 'base64'), pub: this.mailbox.state.boxPub },
        relays: this.relays,
        signEvent: (ev) => M.signEvent(ev, Buffer.from(this.mailbox.state.boxPriv, 'base64')),
        WebSocketImpl: this.WebSocketImpl
      });
      this.inbox.transport = this.transport;
      await this.transport.start();
    } catch (e) {
      this.state = STATE.DEGRADED;
      this.reason = 'transport';
      return { ok: true, state: this.state, reason: this.reason };
    }

    /* 长期订阅收件箱：kind 1059 的 p 标签是我（换钥后还包括旧箱）。
       注意这里**不能**用 query，它收到 EOSE 就关，之后就收不到推送了。 */
    this._subscribeInbox();

    this.state = STATE.READY;
    this.reason = '';
    /* 上次换钥停在「rot 已发、绑定没发 / 没切钥匙」：启动后自动续跑。
       这比让用户再点一次可靠，也避免两次换钥生成同代分叉。 */
    if (this.mailbox.state.pendingRotation) {
      this.rotate().catch(() => {});
    } else if (this.discoverable) {
      /* 打开「允许通过信箱号找到我」时发布签名绑定。
         失败不影响收信：先能用，再谈可被发现。 */
      this.publishBinding().catch(() => {});
    }
    this.emit('status', this.status());
    return { ok: true, state: this.state };
  }

  async stop() {
    if (this.closeSub) {
      try { this.closeSub(); } catch (_) {}
      this.closeSub = null;
    this.bindingAt = 0;
    this.rotating = false;
    }
    if (this.transport) {
      try { await this.transport.stop(); } catch (_) {}
      this.transport = null;
    }
    if (this.mailbox) {
      try { this.mailbox.close(); } catch (_) {}
      this.mailbox = null;
    }
    this.state = STATE.STOPPED;
  }

  get boxPub() {
    return this.mailbox ? this.mailbox.identity.boxPub : '';
  }

  get shortId() {
    try {
      return S.fromEdPub(this.identity.pub).shortId;
    } catch (_) {
      return '';
    }
  }

  /* 自己的绑定：只用于随 offer 发给对方，不发布。
     revision 用当前值即可，不递增（递增只发生在发布/撤销时）。 */
  ownBinding() {
    if (!this.mailbox) return null;
    const st = this.mailbox.state;
    try {
      return B.sign(B.build({
        identity: this.identity,
        box: { pub: st.boxPub },
        boxGeneration: st.boxGeneration,
        revision: Math.max(1, Number(st.revision) || 1),
        relayHints: this.relays
          .filter((u) => String(u).slice(0, 6).toLowerCase() === 'wss://')
          .slice(0, 3),
        capabilities: ['mail-v1'],
        now: this.now()
      }), this.identity);
    } catch (_) {
      return null;
    }
  }

  /* 发布（或撤销）目录绑定。kind 30078 是 replaceable：
     同一个 d 只会留最新一条，所以每次发布必须 revision+1。 */
  async publishBinding(opts) {
    if (!this.transport || !this.mailbox) return { ok: false, reason: 'off' };
    const revoked = !!(opts && opts.revoked);
    if (!revoked && !this.discoverable) return { ok: false, reason: 'hidden' };
    const st = this.mailbox.state;
    let revision = 1;
    try {
      revision = this.mailbox.nextRevision();
    } catch (_) {
      revision = Math.max(1, Number(st.revision) || 1);
    }
    let signed;
    try {
      signed = B.sign(B.build({
        identity: this.identity,
        box: { pub: st.boxPub },
        boxGeneration: st.boxGeneration,
        revision: revision,
        /* 绑定里的 relayHints 必须是 wss：本机假中继是 ws://，
           直接塞进去会让 canonicalBinding 抛 binding-hint-url，
           整个发布失败且只看到一句 build。 */
        relayHints: this.relays
          .filter((u) => String(u).slice(0, 6).toLowerCase() === 'wss://')
          .slice(0, 3),
        capabilities: ['mail-v1'],
        revoked: revoked,
        now: this.now()
      }), this.identity);
    } catch (e) {
      return { ok: false, reason: 'build' };
    }
    return this._publishSignedBinding(signed, Buffer.from(st.boxPriv, 'base64'));
  }

  /* 发布一条已签名的绑定。换钥时新绑定要用**新箱**私钥签外层，
     所以这里显式接收私钥，而不是从当前 state 取。 */
  async _publishSignedBinding(signed, boxPriv) {
    if (!this.transport) return { ok: false, reason: 'off' };
    const event = {
      kind: 30078,
      created_at: Math.floor(this.now() / 1000),
      tags: [['d', signed.shortId], ['t', 'qc-bind-v1']],
      content: C.stableStringify(signed)
    };
    let ev;
    try {
      ev = M.signEvent(event, boxPriv);
    } catch (e) {
      return { ok: false, reason: 'sign' };
    }
    const r = await this.transport.publish(ev);
    if (r.ok) this.bindingAt = this.now();
    return { ok: r.ok, acked: r.acked, eventId: ev.id };
  }

  /* 当前箱 + 还能解密的旧箱。轮换后旧箱保留 9 天，
     不保留会让过渡期内的邮件永久解不开。 */
  _boxKeys() {
    const out = [];
    if (!this.mailbox) return out;
    const st = this.mailbox.state;
    out.push({ pub: st.boxPub, priv: Buffer.from(st.boxPriv, 'base64') });
    for (const b of st.oldBoxes || []) {
      if (!b || Number(b.until) < this.now()) continue;
      try { out.push({ pub: b.pub, priv: Buffer.from(b.priv, 'base64') }); } catch (_) {}
    }
    return out;
  }

  _subscribeInbox() {
    if (this.closeSub) {
      try { this.closeSub(); } catch (_) {}
      this.closeSub = null;
    }
    if (!this.transport) return;
    const since = Math.floor(this.now() / 1000) - 30 * 24 * 3600;
    const keys = this._boxKeys();
    const closers = keys.map((k) => this.transport.subscribe(
      { kinds: [1059], '#p': [k.pub], since },
      (ev) => { try { this.handleEvent(ev); } catch (_) {} }
    ));
    this.closeSub = () => { for (const c of closers) { try { c(); } catch (_) {} } };
  }

  /* 换一把信箱钥匙。顺序固定：写恢复日志 → 发 rot → 发新绑定
     → 切本地钥匙 → 重订阅 → 通知好友。任何一步失败都不删旧钥匙。 */
  async rotate() {
    if (!this.transport || !this.mailbox) return { ok: false, reason: 'off' };
    if (this.rotating) return { ok: false, reason: 'busy' };
    this.rotating = true;
    try {
      const st = this.mailbox.state;
      const oldBox = { priv: Buffer.from(st.boxPriv, 'base64'), pub: st.boxPub };
      let plan = null;
      let rotEventId = '';
      let signedBinding = null;

      /* 旧版本可能只写了 rot 没写 newBoxPriv；这种半截状态不能直接用，
         否则 Buffer.from(undefined) 会让整个换钥抛异常。 */
      const pending = st.pendingRotation && st.pendingRotation.rot && st.pendingRotation.newBoxPriv
        ? st.pendingRotation : null;
      if (pending) {
        /* 上次卡在「rot 已发、绑定没发」：复用同一份计划，
           不要生成第三把钥匙，否则链上会出现两条同代分叉。 */
        const p = pending;
        plan = {
          rot: p.rot,
          rotDigest: p.rotDigest,
          newBox: { priv: Buffer.from(p.newBoxPriv, 'base64'), pub: p.newBoxPub },
          newGeneration: p.newGeneration,
          oldReceiveUntil: p.rot.oldReceiveUntil,
          bindingRevision: p.rot.bindingRevision
        };
        rotEventId = p.rotEventId;
        signedBinding = p.binding;
      } else {
        const revision = Math.max(1, Number(st.revision) || 1) + 1;
        const prev = st.lastRot
          ? { rotEventId: st.lastRot.eventId, rotDigest: st.lastRot.digest }
          : null;
        try {
          plan = R.planRotation({
            identity: this.identity,
            oldBox,
            oldGeneration: st.boxGeneration,
            bindingRevision: revision,
            prev: prev,
            recovery: false,
            relayHints: this.relays
              .filter((u) => String(u).slice(0, 6).toLowerCase() === 'wss://')
              .slice(0, 3),
            now: this.now()
          });
        } catch (e) {
          return { ok: false, reason: 'plan' };
        }
        const rotEvent = M.signEvent({
          kind: 1040,
          created_at: Math.floor(this.now() / 1000),
          tags: [
            ['d', plan.rot.shortId],
            ['g', String(plan.newGeneration)],
            ['t', 'qc-rot-v1']
          ],
          content: Buffer.from(JSON.stringify(plan.rot), 'utf8').toString('base64url')
        }, oldBox.priv);
        const rp = await this.transport.publish(rotEvent);
        if (!rp.ok) return { ok: false, reason: 'rot-publish' };
        rotEventId = rotEvent.id;
        try {
          signedBinding = plan.makeBinding(rotEventId);
        } catch (e) {
          return { ok: false, reason: 'binding-build' };
        }
        /* rot 已经出去了：把状态存下来，失败后可以原地重试 */
        this.mailbox.update((x) => {
          x.pendingRotation = {
            rot: plan.rot,
            rotDigest: plan.rotDigest,
            rotEventId: rotEventId,
            binding: signedBinding,
            newGeneration: plan.newGeneration,
            /* 新私钥必须一起存：下次重试要用它签外层事件。
               信箱文件整体加密，和其他私钥同等保护。 */
            newBoxPriv: Buffer.from(plan.newBox.priv).toString('base64'),
            newBoxPub: plan.newBox.pub
          };
        });
      }

      const bp = await this._publishSignedBinding(signedBinding, plan.newBox.priv);
      if (!bp.ok) return { ok: false, reason: 'binding-publish' };

      /* 切钥匙：旧箱保留到 oldReceiveUntil（9 天） */
      this.mailbox.update((x) => {
        x.oldBoxes = Array.isArray(x.oldBoxes) ? x.oldBoxes : [];
        x.oldBoxes.push({
          priv: oldBox.priv.toString('base64'),
          pub: oldBox.pub,
          generation: st.boxGeneration,
          until: plan.oldReceiveUntil || (this.now() + 9 * 24 * 3600 * 1000)
        });
        /* Uint8Array.toString('base64') 不认参数，会产出逗号数字串；必须先转 Buffer */
        x.boxPriv = Buffer.from(plan.newBox.priv).toString('base64');
        x.boxPub = plan.newBox.pub;
        x.boxGeneration = plan.newGeneration;
        x.revision = Math.max(Number(x.revision) || 1, plan.rot.bindingRevision);
        x.lastRot = { generation: plan.newGeneration, eventId: rotEventId, digest: plan.rotDigest };
        delete x.pendingRotation;
      });
      this._subscribeInbox();

      /* 通知好友。失败不影响换钥本身，进 outbox 重试。 */
      const rows = [];
      try {
        for (const [, row] of this.friends.rows || []) rows.push(row);
      } catch (_) {}
      try { this.inbox.queueKeyUpdates(rows, plan.rot); } catch (_) {}
      try { await this.inbox.flush(); } catch (_) {}

      return {
        ok: true,
        generation: plan.newGeneration,
        oldUntil: plan.oldReceiveUntil,
        notified: rows.length
      };
    } finally {
      this.rotating = false;
    }
  }

  /* 按信箱号查目录。返回候选（按 edPub 去重，取最高 revision），
     不自动替用户选：碰撞时要让人看见两个身份。 */
  async lookup(shortId) {
    if (!this.transport) return { ok: false, reason: 'off' };
    const v = S.validate(shortId);
    if (!v.ok) return { ok: false, reason: v.reason };
    const r = await this.transport.query({
      kinds: [30078], '#d': [v.shortId], limit: 20
    });
    const byEd = new Map();
    /* 同一身份、同一代数出现两个不同信箱 = 冲突。
       不能按 revision 或时间自动选：这正是「旧钥匙被偷后伪造轮换」的形态。 */
    const genBoxes = new Map();
    let rejected = 0;
    for (const ev of r.events || []) {
      if (!M.verifyEventSig(ev)) { rejected++; continue; }
      if (Number(ev.kind) !== 30078) { rejected++; continue; }
      if (ev.pubkey && ev.pubkey.length !== 64) { rejected++; continue; }
      let b;
      try { b = JSON.parse(ev.content); } catch (_) { rejected++; continue; }
      if (!b || typeof b !== 'object') { rejected++; continue; }
      if (b.boxPub !== ev.pubkey) { rejected++; continue; }   // 外层作者必须是信箱钥匙
      const vr = B.verify(b, { now: this.now(), expectedShortId: v.shortId });
      /* revoked 也要参与「取最高 revision」：否则撤销后，
         中继上的旧绑定会被当成唯一有效的一条继续被查到。
         真中继的 replaceable 语义会覆盖旧事件，但不能只靠它。 */
      if (!vr.ok && vr.reason !== 'revoked') { rejected++; continue; }
      const gen = Number(b.boxGeneration);
      if (!genBoxes.has(b.edPub)) genBoxes.set(b.edPub, new Map());
      const perGen = genBoxes.get(b.edPub);
      if (!perGen.has(gen)) perGen.set(gen, new Set());
      perGen.get(gen).add(b.boxPub);

      const cur = byEd.get(b.edPub);
      const better = !cur ||
        Number(b.revision) > Number(cur.revision) ||
        (Number(b.revision) === Number(cur.revision) &&
          Number(b.boxGeneration) > Number(cur.boxGeneration));
      if (better) byEd.set(b.edPub, b);
    }
    /* 胜出的那条如果是撤销声明，就不返回这个身份 */
    const live = Array.from(byEd.values()).filter((b) => b.revoked !== true &&
      Number(b.expiresAt) + 10 * 60 * 1000 >= this.now());
    const candidates = live.map((b) => {
      const perGen = genBoxes.get(b.edPub) || new Map();
      const conflict = Array.from(perGen.values()).some((set) => set.size > 1);
      return {
        fp: fingerprintOf(b.edPub),
        pub: b.edPub,
        boxPub: b.boxPub,
        generation: b.boxGeneration,
        revision: b.revision,
        relayHints: b.relayHints || [],
        binding: b,
        conflict: conflict
      };
    });
    return { ok: true, candidates, incomplete: !!r.incomplete, rejected };
  }

  /* 设置里的开关变了：可发现性要立刻生效（发布或撤销），
     接收提醒只改内存。 */
  async applyFlags(flags) {
    const f = flags || {};
    if ('acceptRequests' in f) this.acceptRequests = f.acceptRequests !== false;
    if ('discoverable' in f) {
      const next = f.discoverable === true;
      const changed = next !== this.discoverable;
      this.discoverable = next;
      if (changed && this.transport) {
        return this.publishBinding({ revoked: !next });
      }
    }
    return { ok: true };
  }

  status() {
    const s = this.mailbox ? this.mailbox.state : null;
    return {
      state: this.state,
      reason: this.reason,
      shortId: this.shortId,
      /* 面板直接显示 4-4-4-1，不要让它自己再拼一遍：
         分组规则只有 peer-shortid 一份实现。 */
      display: this.shortId ? S.display(this.shortId) : '',
      boxPub: this.boxPub,
      boxGeneration: s ? s.boxGeneration : 0,
      oldBoxes: s && Array.isArray(s.oldBoxes)
        ? s.oldBoxes.filter((b) => Number(b.until) >= this.now()).length : 0,
      relays: this.transport ? this.transport.status() : [],
      counts: this.inbox ? this.inbox.stats() : { inbox: 0, outbox: 0, blocked: 0, cards: 0 },
      discoverable: this.discoverable,
      acceptRequests: this.acceptRequests
    };
  }

  /* 处理一封已经解封的 gift wrap：解析 → 分派。
     任何异常都只影响这一封，不往上抛。 */
  handleEvent(event) {
    if (!this.mailbox) return { ok: false, reason: 'off' };
    /* 换钥过渡期：同一封信可能是发给旧箱的，逐个私钥试。
       全部失败才判解密失败——不能只试当前箱，否则轮换后旧邮件全丢。 */
    const keys = this._boxKeys();
    const pubs = new Set(keys.map((k) => k.pub));
    const tag = (event.tags || []).find((t) => t[0] === 'p');
    if (tag && !pubs.has(tag[1])) return { ok: false, reason: 'not-for-me' };
    let u = { ok: false, reason: 'decrypt' };
    let used = null;
    for (const k of keys) {
      const r = M.unwrapDM(event, k.priv);
      if (r.ok) { u = r; used = k; break; }
      u = r;
    }
    if (!u.ok) return { ok: false, reason: u.reason };

    let env;
    try {
      env = JSON.parse(u.content);
    } catch (_) {
      return { ok: false, reason: 'json' };
    }
    if (!env || typeof env !== 'object') return { ok: false, reason: 'shape' };

    if (env.type === 'dm') {
      const r = this.mailDm.ingest(env);
      if (r.ok) {
        this.mailDm.queueReceipt(env.from, [env.data.msgId], 'durable');
        this.emit('mail', { kind: 'dm', from: env.from });
      }
      return r;
    }
    if (env.type === 'received' || env.type === 'read') {
      return this.mailDm.applyReceipt(env);
    }
    const r = this.inbox.ingest(env, { senderBox: u.senderBox });
    if (r.ok && env.type === 'offer' && this.acceptRequests) {
      this.emit('mail', { kind: 'request', from: env.from, nick: env.data && env.data.nick });
    }
    return r;
  }

  /* IPC 白名单。渲染层只能调这些，拿不到私钥也发不了任意事件。 */
  async command(action, arg) {
    const a = String(action || '');
    if (a === 'status') return { ok: true, status: this.status() };
    if (a === 'inbox') return { ok: true, list: this.inbox ? this.inbox.list() : [] };

    if (a === 'decide') {
      const q = arg || {};
      if (!this.inbox) return { ok: false, reason: 'off' };
      const r = this.inbox.decide(String(q.id || ''), q.accept === true);
      if (r.ok) await this.inbox.flush();
      return r;
    }

    if (a === 'send-request') {
      if (!this.inbox) return { ok: false, reason: 'off' };
      const q = arg || {};
      const r = this.inbox.request({
        fp: q.fp,
        pub: q.pub,
        boxPub: q.boxPub,
        myBinding: this.ownBinding(),
        comment: q.comment
      });
      if (r.ok) await this.inbox.flush();
      return r;
    }

    if (a === 'lookup') {
      return this.lookup(String((arg || {}).shortId || ''));
    }

    if (a === 'publish') {
      return this.publishBinding();
    }

    if (a === 'rotate') {
      return this.rotate();
    }

    if (a === 'card') {
      return {
        ok: true,
        shortId: this.shortId,
        display: S.display(this.shortId)
      };
    }

    /* 名片链接：不走目录，适合不想被搜到的人。
       内容是一份已签名的 binding，导入方自己验签。 */
    if (a === 'card-link') {
      const b = this.ownBinding();
      if (!b) return { ok: false, reason: 'off' };
      try {
        return { ok: true, link: B.makeCard(b) };
      } catch (e) {
        return { ok: false, reason: (e && e.reason) || 'card' };
      }
    }

    if (a === 'import-card') {
      const r = B.parseCard(String((arg || {}).text || ''), { now: this.now() });
      if (!r.ok) return { ok: false, reason: r.reason };
      const b = r.binding;
      return {
        ok: true,
        candidate: {
          fp: fingerprintOf(b.edPub),
          pub: b.edPub,
          boxPub: b.boxPub,
          binding: b
        }
      };
    }

    if (a === 'retry') {
      if (!this.inbox) return { ok: false, reason: 'off' };
      const r = await this.inbox.flush();
      if (this.mailDm && this.mailbox && this.mailbox.state.outbox.some((x) => x.type === 'dm')) {
        await this.inbox.flush();
      }
      return r;
    }

    if (a === 'block') {
      if (!this.inbox) return { ok: false, reason: 'off' };
      return this.inbox.block(String((arg || {}).fp || ''));
    }

    return { ok: false, reason: 'bad-action' };
  }
}

module.exports = { MailService, STATE };
