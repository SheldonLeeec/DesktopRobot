/* 互动账本 + 联机协议 · 边界与异常输入
   ------------------------------------------------------------
   去重、裁剪、日确认、信封限额、限流、去重窗口、成员表。
   跑法：node --test tests/ledger-proto.edge.test.js
*/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { InteractionLedger, pairKey, eventId } = require('../interaction-ledger');
const P = require('../peer-proto');

const A = 'A'.repeat(22);
const B = 'B'.repeat(22);
const T0 = 1750000000000;
const DAY = 24 * 60 * 60 * 1000;

const SAFE = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from('enc:' + s),
  decryptString: (b) => b.toString().slice(4)
};

function ledger() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-ledger-'));
  return new InteractionLedger({ file: path.join(dir, 'l.json'), safe: SAFE, owner: A, max: 100 });
}

/* ---------------- 账本 ---------------- */

test('事件 ID 稳定：同一业务源只记一次', () => {
  const l = ledger();
  const pk = pairKey(A, B);
  const e = { kind: 'msg', pairKey: pk, sourceId: 'dm:1', at: T0, day: '2026-06-15' };
  assert.equal(l.append(e).ok, true);
  const dup = l.append(e);
  assert.equal(dup.duplicate, true);
  assert.equal(l.list(pk).length, 1);
  assert.equal(eventId('dm:1', 'msg', pk), eventId('dm:1', 'msg', pk));
  assert.notEqual(eventId('dm:1', 'msg', pk), eventId('dm:2', 'msg', pk));
});

test('非法事件拒绝：类型、pairKey、sourceId', () => {
  const l = ledger();
  const pk = pairKey(A, B);
  assert.equal(l.append({ kind: '乱写', pairKey: pk, sourceId: 'x' }).reason, 'bad-event');
  assert.equal(l.append({ kind: 'msg', pairKey: 'short', sourceId: 'x' }).reason, 'bad-event');
  assert.equal(l.append({ kind: 'msg', pairKey: pk, sourceId: '' }).reason, 'bad-source');
  assert.equal(l.list().length, 0);
});

test('未来时间戳不能把历史账本剪掉', () => {
  const l = ledger();
  const pk = pairKey(A, B);
  l.append({ kind: 'msg', pairKey: pk, sourceId: 'old', at: Date.now() - 10 * DAY });
  assert.equal(l.list(pk).length, 1);
  /* 对端私聊里的 at 可以随便写；一条 10 年后的时间不能触发「400 天前都删」 */
  l.append({ kind: 'msg', pairKey: pk, sourceId: 'future', at: Date.now() + 3650 * DAY });
  assert.equal(l.list(pk).some((e) => e.sourceId === 'old'), true, '历史事件必须还在');
});

test('容量上限：超过 max 只保留最近的', () => {
  const l = ledger();
  const pk = pairKey(A, B);
  for (let i = 0; i < 130; i++) l.append({ kind: 'msg', pairKey: pk, sourceId: 's' + i, at: T0 + i * 1000 });
  assert.equal(l.events.length, l.max);
  assert.equal(l.list(pk).length, l.max);
  assert.equal(l.seen.size, l.max);
});

test('日确认：幂等、只影响该对好友、非法日期返回 0', () => {
  const l = ledger();
  const pk = pairKey(A, B);
  const other = pairKey(A, 'C'.repeat(22));
  l.append({ kind: 'msg', pairKey: pk, sourceId: 'a', at: T0, day: '2026-06-15' });
  l.append({ kind: 'game', pairKey: other, sourceId: 'b', at: T0, day: '2026-06-15' });
  assert.equal(l.confirmDay(pk, '2026-06-15'), 1);
  assert.equal(l.confirmDay(pk, '2026-06-15'), 0, '第二次没有新事件');
  assert.deepEqual(l.confirmedDays(pk), ['2026-06-15']);
  assert.deepEqual(l.confirmedDays(other), [], '别的好友不受影响');
  assert.equal(l.confirmDay(pk, '2026-02-30'), 0);
});

test('按好友清理：只删这一对', () => {
  const l = ledger();
  const pk = pairKey(A, B);
  const other = pairKey(A, 'C'.repeat(22));
  l.append({ kind: 'msg', pairKey: pk, sourceId: 'a', at: T0 });
  l.append({ kind: 'msg', pairKey: other, sourceId: 'b', at: T0 });
  l.clear(pk);
  assert.equal(l.list(pk).length, 0);
  assert.equal(l.list(other).length, 1);
  l.clear();
  assert.equal(l.events.length, 0);
});

test('落盘是密文，换一个 owner 读不出来', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-ledger-'));
  const file = path.join(dir, 'l.json');
  const l = new InteractionLedger({ file: file, safe: SAFE, owner: A, max: 100 });
  l.append({ kind: 'msg', pairKey: pairKey(A, B), sourceId: 'dm:secret', at: T0, peerFp: B });
  const raw = fs.readFileSync(file, 'utf8');
  assert.ok(raw.indexOf(B) < 0, '明文指纹不能落盘');
  const other = new InteractionLedger({ file: file, safe: SAFE, owner: 'Z'.repeat(22), max: 100 });
  assert.equal(other.events.length, 0, 'owner 不匹配就当空账本');
});

/* ---------------- 信封 ---------------- */

function env(over) {
  return Object.assign({
    v: 2, type: 'chat', roomEpoch: 'epoch-1', sessionId: 'sess-1', seq: 1,
    payload: { text: 'hi' }
  }, over || {});
}

test('信封：版本、类型、房间、会话、seq 全部校验', () => {
  assert.equal(P.validateEnvelope(env()).ok, true);
  assert.equal(P.validateEnvelope(null).reason, 'not-object');
  assert.equal(P.validateEnvelope(env({ v: 1 })).reason, 'version');
  assert.equal(P.validateEnvelope(env({ type: 'unknown' })).reason, 'type');
  assert.equal(P.validateEnvelope(env({ roomEpoch: '' })).reason, 'epoch');
  assert.equal(P.validateEnvelope(env({ roomEpoch: 'x'.repeat(65) })).reason, 'epoch');
  assert.equal(P.validateEnvelope(env({ sessionId: '' })).reason, 'session');
  assert.equal(P.validateEnvelope(env({ seq: -1 })).reason, 'seq');
  assert.equal(P.validateEnvelope(env({ seq: 1.5 })).reason, 'seq');
  assert.equal(P.validateEnvelope(env({ seq: 0x100000000 })).reason, 'seq');
  assert.equal(P.validateEnvelope(env({ payload: [] })).reason, 'payload');
  assert.equal(P.validateEnvelope(env({ eventId: 'x'.repeat(65) })).reason, 'event');
  assert.equal(P.validateEnvelope(env({ to: 'x'.repeat(65) })).reason, 'to');
});

test('信封：深度、键数、数组长度、字符串长度都有限制', () => {
  let deep = { a: 1 };
  for (let i = 0; i < 6; i++) deep = { a: deep };
  assert.equal(P.validateEnvelope(env({ payload: deep })).reason, 'depth');

  const wide = {};
  for (let i = 0; i < 33; i++) wide['k' + i] = 1;
  assert.equal(P.validateEnvelope(env({ payload: wide })).reason, 'keys');

  assert.equal(P.validateEnvelope(env({ payload: { a: new Array(65).fill(0) } })).reason, 'array');
  assert.equal(P.validateEnvelope(env({ payload: { text: 'x'.repeat(2601) } })).reason, 'string', 'chat 的字符串上限是 2600');
  assert.equal(P.validateEnvelope(env({ payload: { n: Infinity } })).reason, 'number');
});

test('信封：拒绝原型污染键，且不误伤正常字段', () => {
  const proto = JSON.parse('{"__proto__":{"x":1}}');
  assert.equal(P.validateEnvelope(env({ payload: proto })).reason, 'proto');
  const payload = JSON.parse('{"constructor":1}');
  assert.equal(P.validateEnvelope(env({ payload: payload })).reason, 'proto');
  assert.equal(P.validateEnvelope(env({ payload: { text: 'constructor 只是文字' } })).ok, true);
});

test('信封：study / game / draw 的字节预算', () => {
  const members = [];
  for (let i = 0; i < 8; i++) members.push(['M' + i + 'x'.repeat(20), '名'.repeat(24)]);
  const study = {
    s: 'state', sid: 'sid-abcdef', host: A, rev: 99, mode: [120, 30], rounds: 8,
    round: 8, phase: 'break', paused: '', remain: 7200000, doneRound: 8,
    valid: 255, pairs: 'fffffff', members: members, auto: true, at: 1750000000000
  };
  const v1 = P.validateEnvelope(env({ type: 'study', payload: study }));
  assert.equal(v1.ok, true, v1.reason);
  assert.ok(v1.size <= P.MAX_BYTES.study, 'study 实际 ' + v1.size);

  const pts = [];
  for (let i = 0; i < 30; i++) pts.push([1000 - i, i]);
  const v2 = P.validateEnvelope(env({
    type: 'draw',
    payload: { gid: 'g-abcdefgh', op: 'add', sid: 'stroke-123456', c: 7, w: 8, pts: pts }
  }));
  assert.equal(v2.ok, true, v2.reason);
  assert.ok(v2.size <= P.MAX_BYTES.draw, 'draw 实际 ' + v2.size);

  const board = 'A'.repeat(300);
  const v3 = P.validateEnvelope(env({
    type: 'game',
    payload: {
      s: 'state', gid: 'g-abcdefgh', kind: 'gomoku', host: A, phase: 'playing',
      round: 1, rounds: 1, rev: 9, players: members, at: 1, state: { board: board }
    }
  }));
  assert.equal(v3.ok, true, v3.reason);
  assert.ok(v3.size <= P.MAX_BYTES.game, 'game 实际 ' + v3.size);
});

/* ---------------- 限流与去重 ---------------- */

test('令牌桶：耗尽后拒绝，按时间恢复，可重置', () => {
  const rl = new P.RateLimiter({ capacity: 10, refillPerSec: 1 });
  for (let i = 0; i < 10; i++) assert.equal(rl.take('a', 1, 0), true);
  assert.equal(rl.take('a', 1, 0), false);
  assert.equal(rl.take('b', 1, 0), true, '不同 key 互不影响');
  assert.equal(rl.take('a', 1, 5000), true);
  assert.equal(rl.take('a', 100, 999999), false, '单次成本高于容量永远失败');
  rl.reset('a');
  assert.equal(rl.take('a', 10, 999999), true);
});

test('事件去重：TTL 内重复，过期后重新接受', () => {
  const d = new P.EventDeduper({ max: 3, ttlMs: 1000 });
  assert.equal(d.seen('e1', 0), false);
  assert.equal(d.seen('e1', 500), true);
  assert.equal(d.seen('e1', 2000), false, '超过 TTL 视为新事件');
  assert.equal(d.seen('', 0), false, '空 id 不去重');
  for (let i = 0; i < 5; i++) d.seen('x' + i, 3000 + i);
  assert.ok(d.map.size <= 3);
});

test('seq 窗口：每个会话每个类型独立，重置后从头开始', () => {
  const w = new P.SeqWindow();
  assert.equal(w.accept('s1', 'chat', 1), true);
  assert.equal(w.accept('s1', 'chat', 1), false);
  assert.equal(w.accept('s1', 'chat', 0), false);
  assert.equal(w.accept('s1', 'state', 0), true, '不同类型互不影响');
  assert.equal(w.accept('s2', 'chat', 0), true, '不同会话互不影响');
  w.reset('s1');
  assert.equal(w.accept('s1', 'chat', 0), true);
});

test('成员表：满员拒绝、超时先灰后移除', () => {
  const t = new P.PeerTable({ max: 2, suspectAfterMs: 1000, removeAfterMs: 2000 });
  assert.equal(t.add('p1', 0), true);
  assert.equal(t.add('p2', 0), true);
  assert.equal(t.add('p3', 0), false);
  assert.equal(t.add('p1', 999999), true, '重复加入不算新增');
  const sweep1 = t.sweep(1500);
  assert.deepEqual(sweep1.lost, ['p1', 'p2']);
  assert.equal(t.snapshot('p1').state, 'suspect');
  const sweep2 = t.sweep(2500);
  assert.deepEqual(sweep2.removed.sort(), ['p1', 'p2']);
  assert.equal(t.size, 0);
});

/* ---------------- 地址解析 ---------------- */

test('中继与 TURN 地址：只收合法协议，数量封顶', () => {
  assert.deepEqual(P.parseRelayUrls('wss://a.example, ws://b.example https://c.example'), ['wss://a.example', 'ws://b.example']);
  const many = Array.from({ length: 10 }, (_, i) => 'wss://r' + i + '.example').join('\n');
  assert.equal(P.parseRelayUrls(many).length, P.MAX_RELAYS);
  assert.deepEqual(P.parseRelayUrls(''), []);

  const turns = P.parseTurnServers([
    'turn:turn.example:3478|user|pass',
    'turns:secure.example:5349',
    'http://nope.example',
    'turn:third.example:3478'
  ].join('\n'));
  assert.equal(turns.length, 3);
  assert.equal(turns[0].username, 'user');
  assert.equal(turns[0].credential, 'pass');
  assert.equal(turns[1].username, undefined);
  assert.equal(P.parseTurnServers(Array.from({ length: 9 }, (_, i) => 'turn:t' + i + ':3478').join('\n')).length, P.MAX_TURNS);
});


test('语音波形：空数组、越界值、未知字符都安全', () => {
  assert.equal(P.packPeaks([], 32), '');
  assert.equal(P.packPeaks(null, 32), '');
  const packed = P.packPeaks([0, 0.5, 1, 2, -1], 5);
  assert.equal(packed.length, 5);
  const back = P.unpackPeaks(packed, 5);
  assert.equal(back.length, 5);
  assert.ok(back.every((x) => x >= 0 && x <= 1));
  assert.deepEqual(P.unpackPeaks('!!!', 8), [], '未知字符跳过');
  assert.equal(P.unpackPeaks('ABCDEF', 2).length, 2, 'cap 生效');
});

test('坐标归一化：无效区域回到底部中间，边界钳住', () => {
  assert.deepEqual(P.normalizeAnchor({ x: 10, y: 10 }, null), { nx: 0.5, ny: 0.98 });
  assert.deepEqual(P.normalizeAnchor({ x: 0, y: 0 }, { x: 0, y: 0, width: 100, height: 100 }, { x: 0, y: 0 }), { nx: 0, ny: 0 });
  assert.deepEqual(P.normalizeAnchor({ x: 999, y: 999 }, { x: 0, y: 0, width: 100, height: 100 }, { x: 0, y: 0 }), { nx: 1, ny: 1 });
  assert.deepEqual(P.denormalizePoint(0.5, 0.5, { x: 100, y: 100, width: 200, height: 100 }), { x: 200, y: 150 });
  assert.deepEqual(P.denormalizePoint(-5, 5, null), { x: 0, y: 1 }, '越界钳到 0..1');
});

test('版本比较：预发布低于正式版，非法版本回 0', () => {
  assert.equal(P.compareVersion('0.29.3', '0.29.4'), -1);
  assert.equal(P.compareVersion('v0.29.3', '0.29.3'), 0);
  assert.equal(P.compareVersion('1.0.0-beta', '1.0.0'), -1);
  assert.equal(P.compareVersion('1.0.0', '1.0.0-rc'), 1);
  assert.equal(P.compareVersion('坏', '1.0.0'), 0);
  assert.deepEqual(P.parseVersion('v2.3.4-rc.1'), { major: 2, minor: 3, patch: 4, pre: 'rc.1' });
});
