'use strict';
/* 私聊新增能力：已读回执、照片分片、撤回、持久化开关。
   纯 Node，不启动 Electron；friends / voice / images 都是假的。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { Dm } = require('../peer-dm');

const FP = 'A'.repeat(22);
const SELF = 'S'.repeat(22);

function friends() {
  const rows = new Map([[FP, { fp: FP, nick: '阿蓝', state: 'accepted', lastSeen: Date.now() }]]);
  const f = {
    rows,
    sent: [],
    online: true,
    isOnline() { return f.online; },
    send(fp, type, data) { f.sent.push({ fp, type, data }); return true; }
  };
  return f;
}

function images() {
  return {
    saved: [],
    save(q) { this.saved.push(q); return { ok: true, id: q.iid, w: 120, h: 80 }; },
    pathOf() { return { ok: true, mime: 'image/jpeg', b64: 'A'.repeat(12000) }; }
  };
}

function mk(opts) {
  const o = opts || {};
  const f = o.friends || friends();
  const v = o.voice || {
    save(q) { return { ok: true, id: q.iid, dur: 2, peaks: [0.2, 0.8] }; },
    src() { return { ok: true, data: 'data:audio/webm;base64,' + 'A'.repeat(9000) }; }
  };
  const im = o.images || images();
  const dm = new Dm({ file: o.file || '', friends: f, voice: v, images: im, autoFlush: false });
  dm.setOwner(SELF);
  return { dm, f, v, im };
}

test('语音分片失败时立即 failed，不再排队 24 小时', () => {
  const { dm, f } = mk({ voice: { save: q => ({ ok: true, id: q.iid, dur: 2, peaks: [] }), src: () => ({ ok: false }) } });
  const r = dm.sendVoice(FP, { data: 'data:audio/webm;base64,AAAA', dur: 2, peaks: [0.5] });
  assert.equal(r.ok, true);
  const msg = dm.history(FP)[0];
  assert.equal(msg.st, 'failed');
  assert.equal(dm.pending.size, 0);
  assert.ok(!f.sent.some((x) => x.type === 'dmv'));
});

test('4600 字符的 dmv 签名后仍低于好友通道 8192 的闸门', () => {
  const { dm, f } = mk();
  dm.sendVoice(FP, { data: 'data:audio/webm;base64,AAAA', dur: 2, peaks: [0.5] });
  const chunk = f.sent.find((x) => x.type === 'dmv');
  assert.ok(chunk);
  const envelope = {
    from: FP, to: SELF, at: Date.now(), id: 'C'.repeat(22),
    type: 'dmv', data: chunk.data, sig: 'S'.repeat(86)
  };
  assert.ok(JSON.stringify(envelope).length < 8192, '实际 ' + JSON.stringify(envelope).length);
});

test('dma 只算送达，dmr 才把消息变成已读', () => {
  const { dm } = mk();
  const r = dm.sendText(FP, '在吗');
  dm.receive(FP, { type: 'dma', data: { ref: r.id } });
  let m = dm.history(FP)[0];
  assert.equal(m.st, 'sent');
  assert.equal(m.rd, false);

  dm.receive(FP, { type: 'dmr', data: { refs: [r.id] } });
  m = dm.history(FP)[0];
  assert.equal(m.rd, true);
});

test('markRead 只回执刚读的 incoming，setReading(false) 不发回执', () => {
  const { dm, f } = mk();
  dm.setReading('', false);
  dm.receive(FP, { type: 'dm', data: { mid: 'M'.repeat(22), text: '看这个', at: Date.now() } });
  assert.equal(dm.unreadOf(FP), 1);
  const before = f.sent.filter((x) => x.type === 'dmr').length;

  dm.setReading(FP, true);
  dm.flushReceipts();
  const receipts = f.sent.filter((x) => x.type === 'dmr');
  assert.equal(receipts.length, before + 1);
  assert.deepEqual(receipts[receipts.length - 1].data.refs, ['M'.repeat(22)]);

  dm.setReading('', false);
  dm.flushReceipts();
  assert.equal(f.sent.filter((x) => x.type === 'dmr').length, receipts.length);
});

test('撤回 2 分钟内有效，超时/离线给明确原因', () => {
  const { dm, f } = mk();
  const r = dm.sendText(FP, '说错话了');
  dm.receive(FP, { type: 'dma', data: { ref: r.id } });
  assert.equal(dm.recall(FP, r.id).ok, true);
  assert.equal(dm.history(FP)[0].recalled, true);
  assert.equal(dm.history(FP)[0].text, '');
  assert.ok(f.sent.some((x) => x.type === 'dmx' && x.data.ref === r.id));

  const r2 = dm.sendText(FP, '再错一次');
  dm.receive(FP, { type: 'dma', data: { ref: r2.id } });
  dm.rows.get(FP).msgs.find((m) => m.id === r2.id).at = Date.now() - 180000;
  assert.equal(dm.recall(FP, r2.id).reason, 'late');

  const r3 = dm.sendText(FP, '离线撤回');
  f.online = false;
  assert.equal(dm.recall(FP, r3.id).reason, 'offline');
});

test('收到 dmx 后清空内容并保留「已撤回」行', () => {
  const { dm } = mk();
  dm.receive(FP, { type: 'dm', data: { mid: 'M'.repeat(22), text: '这条要撤回', at: Date.now() } });
  dm.receive(FP, { type: 'dmx', data: { ref: 'M'.repeat(22) } });
  const m = dm.history(FP)[0];
  assert.equal(m.recalled, true);
  assert.equal(m.text, '');
  assert.equal(dm.unreadOf(FP), 0);
});

test('照片分片拼回一条 img，回执把发送方标成已送达', () => {
  const senderIm = images();
  const recvIm = images();
  const sf = friends();
  const rf = friends();
  const a = mk({ friends: sf, images: senderIm });
  const b = mk({ friends: rf, images: recvIm });

  const r = a.dm.sendImage(FP, { data: 'data:image/jpeg;base64,' + 'A'.repeat(9000), w: 120, h: 80 });
  assert.equal(r.ok, true);
  const chunks = sf.sent.filter((x) => x.type === 'dmi');
  assert.ok(chunks.length >= 2);
  const env = { from: FP, to: SELF, at: Date.now(), id: 'C'.repeat(22), type: 'dmi', data: chunks[0].data, sig: 'S'.repeat(86) };
  assert.ok(JSON.stringify(env).length < 8192, '图片分片签名后 ' + JSON.stringify(env).length);
  assert.ok(chunks.every((c) => c.data.d.length <= 6800));
  for (const c of chunks) b.dm.receive(SELF, { type: 'dmi', data: c.data });

  const got = b.dm.history(SELF);
  assert.equal(got.length, 1);
  assert.equal(got[0].img.w, 120);
  assert.equal(got[0].img.h, 80);
  assert.ok(recvIm.saved.length >= 1);
  assert.ok(rf.sent.some((x) => x.type === 'dma' && x.data.ref === r.id));
});

test('关掉持久化只停写：旧记录留下，新消息不落盘', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-dm-pref-'));
  const file = path.join(dir, 'dm.json');
  try {
    const a = mk({ file }).dm;
    a.receive(FP, { type: 'dm', data: { mid: 'A'.repeat(22), text: '旧消息', at: Date.now() } });
    a.setPref(FP, false);
    a.receive(FP, { type: 'dm', data: { mid: 'B'.repeat(22), text: '新消息', at: Date.now() } });
    assert.equal(a.history(FP).length, 2);

    const b = new Dm({ file, friends: friends(), voice: { save: () => ({ ok: true }), src: () => ({ ok: false }) }, images: images(), autoFlush: false });
    const msgs = b.history(FP);
    assert.equal(msgs.length, 1);
    assert.equal(msgs[0].text, '旧消息');
    assert.equal(b.prefOf(FP), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('load 保留图片和撤回行，不会因为没 text 被丢掉', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-dm-load-'));
  const file = path.join(dir, 'dm.json');
  try {
    const a = mk({ file }).dm;
    a.sendImage(FP, { data: 'data:image/jpeg;base64,' + 'A'.repeat(2000), w: 10, h: 10 });
    a.receive(FP, { type: 'dm', data: { mid: 'M'.repeat(22), text: '撤回我', at: Date.now() } });
    a.receive(FP, { type: 'dmx', data: { ref: 'M'.repeat(22) } });

    const b = new Dm({ file, friends: friends(), voice: { save: () => ({ ok: true }), src: () => ({ ok: false }) }, images: images(), autoFlush: false });
    const msgs = b.history(FP);
    assert.equal(msgs.length, 2);
    assert.ok(msgs.some((m) => m.img));
    assert.ok(msgs.some((m) => m.recalled));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('对方明确是 0.27.3 时，照片当场拒绝而不是永远「发送中」', () => {
  const f = friends();
  f.peerOld = () => true;          // 报过 presence 却没带版本
  f.peerVer = () => '';
  const { dm } = mk({ friends: f });
  const r = dm.sendImage(FP, { data: 'data:image/jpeg;base64,' + 'A'.repeat(2000), w: 10, h: 10 });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'peer-old');
  assert.equal(dm.history(FP).length, 0, '不该留下一条发不出去的消息');
  assert.ok(!f.sent.some((x) => x.type === 'dmi'));
});

test('对方版本未知（心跳还没到）时仍然放行照片', () => {
  const f = friends();             // 没有 peerOld / peerVer，等同从没收到 presence
  const { dm } = mk({ friends: f });
  const r = dm.sendImage(FP, { data: 'data:image/jpeg;base64,' + 'A'.repeat(2000), w: 10, h: 10 });
  assert.equal(r.ok, true);
  assert.ok(f.sent.some((x) => x.type === 'dmi'));
});

test('照片在线却一直没回执：5 轮之后标失败，不再无限转圈', () => {
  const f = friends();
  f.isOnline = () => true;
  const { dm } = mk({ friends: f });
  dm.sendImage(FP, { data: 'data:image/jpeg;base64,' + 'A'.repeat(2000), w: 10, h: 10 });
  assert.equal(dm.history(FP)[0].st, 'queued');
  for (let i = 0; i < 6; i++) {
    for (const p of dm.pending.values()) p.due = 0;
    dm.flush();
  }
  assert.equal(dm.history(FP)[0].st, 'failed');
  assert.equal(dm.pending.size, 0, '失败之后不该继续排队重试');
});

test('status 把「对方旧版」带给面板，未读才不会被误写成已读', () => {
  const f = friends();
  f.peerOld = () => true;
  f.peerVer = () => '';
  const { dm } = mk({ friends: f });
  dm.sendText(FP, '在吗');
  assert.equal(dm.status().byFp[FP].peerOld, true);
});

test('回执丢过一次也能补：切回会话时重发最近消息的已读', () => {
  const { dm, f } = mk();
  dm.receive(FP, { type: 'dm', data: { mid: 'M'.repeat(22), text: '看到没', at: Date.now() } });

  /* 模拟当时通道没建好：send 返回 false，回执不许被丢掉 */
  f.send = () => false;
  dm.setReading(FP, true);
  dm.flushReceipts();
  assert.ok(dm.receipts.size > 0, '发不出去的回执要留在队里');

  /* 通道恢复后切走再切回：即使消息已经不是 unread，也要补发回执 */
  const sent = [];
  f.send = (fp, type, data) => { sent.push({ fp, type, data }); return true; };
  dm.setReading('', false);
  dm.setReading(FP, true);
  dm.flushReceipts();
  const hit = sent.filter((x) => x.type === 'dmr' && x.data.refs.includes('M'.repeat(22)));
  assert.ok(hit.length > 0, '补发应该带上那条消息的 id');
});
