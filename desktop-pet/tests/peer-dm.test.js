'use strict';
/* 私聊：离线队列 / 回执 / 未读 / 语音分片 / 落盘往返。
   不启动 Electron，也不碰真实 trystero：好友与语音都是假的。 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { Dm } = require('../peer-dm');
const P = require('../peer-proto');

const FP = 'A'.repeat(22);
const FP2 = 'B'.repeat(22);

function makeVoice() {
  const files = new Map();
  return {
    files,
    save(q) {
      if (!/^data:audio\/[a-z0-9.+-]+;base64,/.test(String(q.data || ''))) return { ok: false, reason: 'bad-data' };
      files.set(q.iid, q.data);
      return { ok: true, id: q.iid, dur: q.dur || 1, peaks: q.peaks || [] };
    },
    src(id) {
      if (!files.has(id)) return { ok: false, reason: 'missing' };
      return { ok: true, data: files.get(id) };
    }
  };
}

function makeFriends(opts) {
  const o = opts || {};
  const rows = new Map([[FP, { fp: FP, nick: '阿蓝', state: 'accepted', lastSeen: Date.now() }]]);
  const f = {
    rows,
    sent: [],
    online: o.online !== false,
    isOnline() { return f.online; },
    send(fp, type, data) { f.sent.push({ fp, type, data }); return true; }
  };
  return f;
}

function makeDm(opts) {
  const o = opts || {};
  const voice = o.voice || makeVoice();
  const friends = o.friends || makeFriends(o);
  const dm = new Dm({
    file: o.file || '',
    friends,
    voice,
    autoFlush: false,
    notify: o.notify || (() => {})
  });
  dm.setOwner(o.owner || 'SELF'.padEnd(22, '0'));
  return { dm, friends, voice };
}

test('离线时先排队，不假装已发送', () => {
  const friends = makeFriends({ online: false });
  const { dm } = makeDm({ friends, online: false });
  const r = dm.sendText(FP, '在吗');
  assert.equal(r.ok, true);
  assert.equal(friends.sent.length, 1, '第一次可以试投一把，成不成看回执');
  assert.equal(dm.history(FP)[0].st, 'queued', '没回执就还是待送达');

  const st = dm.status();
  assert.equal(st.byFp[FP].queued, 1);
  assert.equal(st.unread, 0);
  assert.equal(dm.history(FP)[0].st, 'queued');
});

test('对方上线后 flush 补发，回执到达才变成已送达', () => {
  const friends = makeFriends({ online: false });
  const { dm } = makeDm({ friends, online: false });
  dm.sendText(FP, '晚安');
  assert.equal(dm.history(FP)[0].st, 'queued');

  friends.sent.length = 0;
  friends.online = true;
  /* 模拟 12 秒的重试窗口已经过去，presence 到了 → kick 立刻补一次 */
  for (const p of dm.pending.values()) p.due = 0;
  dm.kick(FP);
  const msg = friends.sent.find((x) => x.type === 'dm');
  assert.ok(msg, '上线后应该补发一条 dm');
  assert.equal(msg.data.text, '晚安');
  assert.equal(dm.history(FP)[0].st, 'queued', '没收到回执前仍是待送达');

  dm.receive(FP, { type: 'dma', data: { ref: dm.history(FP)[0].id } });
  assert.equal(dm.history(FP)[0].st, 'sent');
});

test('收到私聊：落库、回执、未读只加一次', () => {
  const notes = [];
  const { dm, friends } = makeDm({ notify: (n) => notes.push(n) });
  const mid = 'C'.repeat(22);
  const msg = { type: 'dm', data: { mid, text: '吃了吗', at: Date.now() } };

  assert.equal(dm.receive(FP, msg), true);
  assert.equal(dm.receive(FP, msg), true, '重复投递不应重复落库');
  assert.equal(dm.history(FP).length, 1);
  assert.equal(dm.unreadOf(FP), 1);
  assert.ok(friends.sent.some((x) => x.type === 'dma' && x.data.ref === mid), '收到后应该回执');
  assert.equal(notes.length, 1);
  assert.equal(notes[0].text, '吃了吗');

  dm.markRead(FP);
  assert.equal(dm.unreadOf(FP), 0);
});

test('正在看的会话不累计未读', () => {
  const { dm } = makeDm();
  dm.setReading(FP, true);
  dm.receive(FP, { type: 'dm', data: { mid: 'D'.repeat(22), text: '在的', at: Date.now() } });
  assert.equal(dm.unreadOf(FP), 0);
});

test('语音分片按 iid 拼回一条，时长和波形保留', () => {
  const voice = makeVoice();
  const a = makeDm({ voice, owner: FP2.padEnd(22, '0') });
  const b = makeDm({ voice, owner: 'SELF'.padEnd(22, '0') });
  a.friends.rows.set(FP2, { fp: FP2, nick: '小蓝', state: 'accepted', lastSeen: Date.now() });

  /* 接收端的 friends 表里要有发送方，否则 nickOf 只是显示用，不影响落库 */
  b.friends.rows.set(FP2, { fp: FP2, nick: '小蓝', state: 'accepted', lastSeen: Date.now() });

  const b64 = Buffer.alloc(12000, 7).toString('base64');
  const data = 'data:audio/webm;base64,' + b64;
  const r = a.dm.sendVoice(FP2, { data, dur: 6, peaks: [0.2, 0.6, 1] });
  assert.equal(r.ok, true);

  const chunks = a.friends.sent.filter((x) => x.type === 'dmv');
  assert.ok(chunks.length >= 3, '12000 个 base64 字符应该切成多片');
  assert.equal(typeof chunks[0].data.pk, 'string', '波形压成紧凑串');
  assert.equal(chunks[0].data.pk.length, 32);
  assert.equal(chunks[1].data.pk, undefined);

  for (const c of chunks) assert.equal(b.dm.receive(FP2, { type: 'dmv', data: c.data }), true);

  const msgs = b.dm.history(FP2);
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].voice.dur, 6);
  const pk = P.unpackPeaks(msgs[0].voice.pk, 32);
  assert.equal(pk.length, 32);
  assert.ok(pk[pk.length - 1] > 0.8, '最后一段波形应接近原始峰值 1');
  assert.ok(voice.files.has(msgs[0].voice.id));
});

test('记录能落盘再读回来（含未读）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-dm-'));
  const file = path.join(dir, 'dm.json');
  try {
    const { dm } = makeDm({ file });
    dm.receive(FP, { type: 'dm', data: { mid: 'E'.repeat(22), text: '记得带伞', at: Date.now() } });
    assert.equal(dm.unreadOf(FP), 1);

    const again = new Dm({ file, friends: makeFriends(), voice: makeVoice(), autoFlush: false });
    const msgs = again.history(FP);
    assert.equal(msgs.length, 1);
    assert.equal(msgs[0].text, '记得带伞');
    assert.equal(again.unreadOf(FP), 1, '未读也要跟着重启活下来');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('引用：发送带摘要，收到保留，落盘后还在', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-dm-quote-'));
  const file = path.join(dir, 'dm.json');
  try {
    const quote = { id: 'Q'.repeat(22), nick: '阿蓝', text: '今晚看片吗', kind: 'text' };
    const a = makeDm({ file });
    const r = a.dm.sendText(FP, '八点行', { quote });
    assert.equal(r.ok, true);
    const sent = a.friends.sent.find((x) => x.type === 'dm');
    assert.deepEqual(sent.data.quote, quote, '发送参数里要带引用');

    const b = makeDm();
    assert.equal(b.dm.receive(FP2, { type: 'dm', data: sent.data }), true);
    assert.deepEqual(b.dm.history(FP2)[0].quote, quote, '收到的一方也要保留引用');

    a.dm.save();
    const again = new Dm({ file, friends: makeFriends(), voice: makeVoice(), autoFlush: false });
    assert.deepEqual(again.history(FP)[0].quote, quote, '重启后引用不能丢');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('协议登记了 voice，且超长分片会被拒', () => {
  const base = { v: P.VERSION, roomEpoch: 'e', sessionId: 's', seq: 1 };
  const ok = P.validateEnvelope(Object.assign({}, base, {
    type: 'voice',
    payload: { iid: 'abc123', idx: 0, n: 1, m: 'audio/webm', dur: 3, d: 'A'.repeat(1000) }
  }));
  assert.equal(ok.ok, true);

  const bad = P.validateEnvelope(Object.assign({}, base, {
    type: 'voice',
    payload: { iid: 'abc123', idx: 0, n: 1, m: 'audio/webm', d: 'A'.repeat(12000) }
  }));
  assert.equal(bad.ok, false);
});

test('聊天记录加密落盘：没有系统钥匙读不出来', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-dm-enc-'));
  const file = path.join(dir, 'dm.json');
  const safe = {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from('X' + s),
    decryptString: (b) => b.toString().slice(1)
  };
  try {
    const a = new Dm({ file, safe, friends: makeFriends(), voice: makeVoice(), autoFlush: false });
    a.setOwner('SELF'.padEnd(22, '0'));
    a.receive(FP, { type: 'dm', data: { mid: 'F'.repeat(22), text: '记得带伞', at: Date.now() } });

    const raw = fs.readFileSync(file, 'utf8');
    assert.match(raw, /"enc":1/);
    assert.equal(raw.includes('记得带伞'), false, '明文不应该出现在磁盘上');

    const b = new Dm({ file, safe, friends: makeFriends(), voice: makeVoice(), autoFlush: false });
    assert.equal(b.history(FP)[0].text, '记得带伞');

    const c = new Dm({ file, friends: makeFriends(), voice: makeVoice(), autoFlush: false });
    assert.equal(c.history(FP).length, 0, '没有钥匙就该读不到，而不是崩掉');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
