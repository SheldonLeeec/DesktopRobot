const { test } = require('node:test');
const assert = require('node:assert/strict');
const P = require('../peer-proto');

/* 造一条最小可用信封，各用例只覆盖自己关心的字段 */
function env(over) {
  return Object.assign({
    v: 2,
    type: 'state',
    roomEpoch: 'e1',
    sessionId: 's1',
    seq: 1,
    payload: { nx: 0.5, ny: 0.5 }
  }, over || {});
}

test('合法信封通过，并回报字节数', () => {
  const r = P.validateEnvelope(env());
  assert.equal(r.ok, true);
  assert.ok(r.size > 0 && r.size < 1024);
});

test('版本号不对直接拒绝', () => {
  assert.equal(P.validateEnvelope(env({ v: 1 })).reason, 'version');
  assert.equal(P.validateEnvelope(env({ v: '2' })).reason, 'version');
});

test('未知消息类型直接拒绝', () => {
  assert.equal(P.validateEnvelope(env({ type: 'shell' })).reason, 'type');
});

test('payload 里出现 __proto__ 直接拒绝', () => {
  const bad = JSON.parse('{"v":2,"type":"state","roomEpoch":"e","sessionId":"s","seq":1,"payload":{"__proto__":{"x":1}}}');
  const r = P.validateEnvelope(bad);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'proto');
});

test('嵌套超过四层拒绝', () => {
  let deep = { a: 1 };
  for (let i = 0; i < 6; i++) deep = { a: deep };
  assert.equal(P.validateEnvelope(env({ payload: deep })).reason, 'depth');
});

test('单条超过该类型上限拒绝', () => {
  /* 聊天正文放宽到 1200 字（scan 的字符串上限 2600），再长就拒收 */
  assert.equal(P.validateEnvelope(env({ type: 'chat', payload: { text: 'x'.repeat(2700) } })).reason, 'string');
  /* 两个字段各自没超，但合起来超过信封字节上限：仍然拒收 */
  const huge = { text: 'x'.repeat(2400), nick: 'y'.repeat(2400) };
  assert.equal(P.validateEnvelope(env({ type: 'chat', payload: huge })).reason, 'size');
});

test('NaN 和非整数 seq 拒绝', () => {
  assert.equal(P.validateEnvelope(env({ payload: { nx: NaN } })).reason, 'number');
  assert.equal(P.validateEnvelope(env({ seq: 1.5 })).reason, 'seq');
  assert.equal(P.validateEnvelope(env({ seq: -1 })).reason, 'seq');
});

test('seq 必须单调递增，反过来的一律丢', () => {
  const w = new P.SeqWindow();
  assert.equal(w.accept('s1', 'state', 1), true);
  assert.equal(w.accept('s1', 'state', 1), false);
  assert.equal(w.accept('s1', 'state', 0), false);
  assert.equal(w.accept('s1', 'state', 2), true);
  assert.equal(w.accept('s1', 'chat', 1), true, '另一条通道的 seq 是独立的');
});

test('换 session 后 seq 清零', () => {
  const w = new P.SeqWindow();
  assert.equal(w.accept('s1', 'state', 5), true);
  assert.equal(w.accept('s2', 'state', 1), true);
  w.reset('s1');
  assert.equal(w.accept('s1', 'state', 1), true);
});

test('同一个 eventId 只放行一次', () => {
  const d = new P.EventDeduper({ max: 16, ttlMs: 100000 });
  assert.equal(d.seen('e1', 1), false);
  assert.equal(d.seen('e1', 2), true);
  assert.equal(d.seen('e2', 3), false);
});

test('去重表超过上限先踢最老的', () => {
  const d = new P.EventDeduper({ max: 3, ttlMs: 100000 });
  d.seen('a', 1); d.seen('b', 2); d.seen('c', 3);
  assert.equal(d.seen('d', 4), false);
  assert.equal(d.seen('a', 5), false, 'a 已被挤出去，应重新放行');
});

test('过期事件可以重新放行', () => {
  const d = new P.EventDeduper({ max: 16, ttlMs: 1000 });
  assert.equal(d.seen('e1', 0), false);
  assert.equal(d.seen('e1', 500), true);
  assert.equal(d.seen('e1', 2000), false, '超过 TTL 后不应再算重复');
});

test('令牌桶按容量和补充速率放行', () => {
  const l = new P.RateLimiter({ capacity: 10, refillPerSec: 5 });
  assert.equal(l.take('a', 8, 0), true);
  assert.equal(l.take('a', 8, 0), false);
  assert.equal(l.take('a', 2, 1000), true);
});

test('第 5 个人进 4 人房被拒', () => {
  const t = new P.PeerTable({ max: 4 });
  for (let i = 0; i < 4; i++) assert.equal(t.add('p' + i, 0), true);
  assert.equal(t.add('p4', 0), false);
  assert.equal(t.size, 4);
});

test('hello 建外观，state 建位置，成员随后变 present', () => {
  const t = new P.PeerTable({ max: 4 });
  t.add('p1', 0);
  t.apply('p1', env({
    type: 'hello',
    payload: { fp: 'abc', nick: '阿满', skin: 'mint', wear: { hat: 'crown', junk: 'x' }, petScale: 0.9, area: [1920, 1080] }
  }), 10);
  let s = t.snapshot('p1');
  assert.equal(s.nick, '阿满');
  assert.equal(s.skin, 'mint');
  assert.deepEqual(s.wear, { hat: 'crown' }, '只有五个穿戴槽能进来');
  assert.equal(s.state, 'arriving');

  t.apply('p1', env({ type: 'state', payload: { nx: 0.2, ny: 0.8 } }), 20);
  s = t.snapshot('p1');
  assert.equal(s.state, 'present');
  assert.equal(s.nx, 0.2);
  assert.equal(s.ny, 0.8);
});

test('换装后补发 appearance，成员表跟上新外观', () => {
  const t = new P.PeerTable({ max: 4 });
  t.add('p1', 0);
  t.apply('p1', env({
    type: 'hello',
    payload: { fp: 'abc', nick: '阿满', skin: 'blue', wear: { hat: 'none' } }
  }), 10);
  /* 真实流程里先有一条 state，成员才会从 arriving 变 present */
  t.apply('p1', env({ type: 'state', payload: { nx: 0.5, ny: 0.9 } }), 15);
  assert.equal(t.snapshot('p1').skin, 'blue');
  assert.equal(t.snapshot('p1').state, 'present');

  t.apply('p1', env({
    type: 'appearance',
    payload: { skin: 'mint', wear: { hat: 'crown' }, petScale: 1.2 }
  }), 20);
  const s = t.snapshot('p1');
  assert.equal(s.skin, 'mint', '换肤要生效');
  assert.deepEqual(s.wear, { hat: 'crown' }, '换帽子要生效');
  assert.equal(s.petScale, 1.2);
  assert.equal(s.state, 'present', '换装不应把成员打回未就绪');
});

test('12 秒没消息标灰，20 秒移除', () => {
  const t = new P.PeerTable({ max: 4, suspectAfterMs: 12000, removeAfterMs: 20000 });
  t.add('p1', 0);
  t.apply('p1', env({ type: 'state' }), 0);

  assert.deepEqual(t.sweep(12001).lost, ['p1']);
  assert.equal(t.snapshot('p1').state, 'suspect');

  assert.deepEqual(t.sweep(20001).removed, ['p1']);
  assert.equal(t.size, 0);
});

test('标灰后收到 state 立刻复活', () => {
  const t = new P.PeerTable({ max: 4, suspectAfterMs: 12000, removeAfterMs: 20000 });
  t.add('p1', 0);
  t.apply('p1', env({ type: 'state' }), 0);
  t.sweep(13000);
  assert.equal(t.snapshot('p1').state, 'suspect');
  t.apply('p1', env({ type: 'state', payload: { nx: 0.4, ny: 0.4 } }), 14000);
  assert.equal(t.snapshot('p1').state, 'present');
});

test('hid（隐身）随 hello / state 同步，取消后要能回到 0', () => {
  const t = new P.PeerTable({ max: 4 });
  t.add('p1', 0);
  /* 握手时就已经收着桌宠的人：别人一进来就该看到他半透明 */
  t.apply('p1', env({ type: 'hello', payload: { fp: 'abc', nick: '阿满', hid: 1 } }), 10);
  assert.equal(t.snapshot('p1').hid, 1);

  /* 普通心跳没带 hid 就是「露脸了」——不能留着上一轮的 1 不放 */
  t.apply('p1', env({ type: 'state', payload: { nx: 0.5, ny: 0.9 } }), 20);
  assert.equal(t.snapshot('p1').hid, 0);

  t.apply('p1', env({ type: 'state', payload: { nx: 0.5, ny: 0.9, hid: 1 } }), 30);
  assert.equal(t.snapshot('p1').hid, 1, '收起桌宠要立刻广播出去');
  assert.equal(t.snapshot('p1').state, 'present', '隐身不影响在线状态');
});

test('坐标归一化后落在 0.02 到 0.98 之间', () => {
  const a = { x: 0, y: 0, width: 1920, height: 1080 };
  const n = P.normalizeAnchor({ x: -50, y: 2000 }, a);
  assert.equal(n.nx, 0.02);
  assert.equal(n.ny, 0.98);
});

test('归一化坐标能还原到负坐标副屏', () => {
  const a = { x: -1920, y: 0, width: 1920, height: 1080 };
  const p = P.denormalizePoint(0.5, 0.5, a);
  assert.equal(p.x, -960);
  assert.equal(p.y, 540);
});

test('0.9.0 小于 0.10.0，不能按字符串比', () => {
  assert.equal(P.compareVersion('0.9.0', '0.10.0'), -1);
  assert.equal(P.compareVersion('0.19.0', '0.19.0'), 0);
  assert.equal(P.compareVersion('1.0.0', '1.0.0-beta'), 1);
  assert.equal(P.compareVersion('v0.19.1', '0.19.0'), 1);
});

test('超长文本按字素截断，不切断 emoji', () => {
  const s = P.sanitizeText('🎉'.repeat(50), 10);
  assert.equal(P.graphemes(s).length, 10);
  assert.equal(s, '🎉'.repeat(10));
});

/* ---------------- 中继与 TURN ----------------
 * 这两样填错时最难受：不报错、只是连不上。
 * 所以解析层必须严格：认不出的直接丢，别把垃圾塞给 WebRTC。
 */

test('中继地址认 wss/ws，丢掉 https 和废话', () => {
  const r = P.parseRelayUrls([
    'wss://relay.damus.io',
    'https://example.com',      // 不是 WebSocket，丢
    '  ws://127.0.0.1:7777  ',
    'wss://relay.damus.io',     // 重复，丢
    'not a url'
  ].join('\n'));
  assert.deepEqual(r, ['wss://relay.damus.io', 'ws://127.0.0.1:7777']);
});

test('中继也能用逗号或空格分隔', () => {
  assert.equal(P.parseRelayUrls('wss://a.example, wss://b.example').length, 2);
});

test('中继最多 6 个，超出截断', () => {
  const many = Array.from({ length: 10 }, (_, i) => 'wss://r' + i + '.example').join('\n');
  assert.equal(P.parseRelayUrls(many).length, P.MAX_RELAYS);
});

test('TURN 解析出 urls/username/credential', () => {
  const r = P.parseTurnServers('turn:turn.example.com:3478|alice|s3cret');
  assert.deepEqual(r, [{ urls: 'turn:turn.example.com:3478', username: 'alice', credential: 's3cret' }]);
});

test('TURN 可以不带凭据，也认 turns:', () => {
  const r = P.parseTurnServers('turns:turn.example.com:5349');
  assert.deepEqual(r, [{ urls: 'turns:turn.example.com:5349' }]);
});

test('TURN 不认 http 和空行', () => {
  const r = P.parseTurnServers('\n http://x \n\n turn:t.example:3478|u|p \n');
  assert.equal(r.length, 1);
  assert.equal(r[0].urls, 'turn:t.example:3478');
});

/* C08：2 人房（含自己）只应允许 1 个远端。以前 PeerTable 把 max 最小钳到 2，
   设置「2 人」实际能进 2 个远端、共 3 人。 */
test('两人房只允许一个远端成员', () => {
  const t = new P.PeerTable({ max: 1 });
  assert.equal(t.max, 1);
  assert.equal(t.add('p1', 0), true);
  assert.equal(t.add('p2', 0), false, '第二个人必须被拒');
  assert.equal(t.size, 1);
  t.setMax(1);
  assert.equal(t.max, 1);
});

/* M1 自习室：新类型必须同时登记白名单、字节上限和令牌桶成本 */
test('study 类型已登记，且预算够装 8 人会话状态', () => {
  assert.ok(P.TYPES.has('study'));
  assert.equal(P.MAX_BYTES.study, 1024);
  assert.equal(P.COST.study, 2);
  const S = require('../study-session');
  const members = [];
  for (let i = 0; i < 8; i++) members.push(['F' + String(i).padStart(2, '0') + 'x'.repeat(19), '很长的昵称' + i]);
  const s = S.create({
    sid: 'sid-abcdef12', hostFp: members[0][0], selfFp: members[0][0],
    mode: [50, 10], rounds: 8, now: 1750000000000, members: members
  });
  const wire = S.toWire(s, 1750000000000 + 60000);
  const e = env({ type: 'study', payload: wire });
  const v = P.validateEnvelope(e);
  assert.equal(v.ok, true, 'study 状态应通过信封校验：' + v.reason);
  assert.ok(v.size <= 1024, '8 人状态实际 ' + v.size + ' 字节，不能超过 1024');
});

/* M2/M3 小游戏：game / draw 的预算必须够 8 人局和 30 点笔迹 */
test('game 类型装得下 8 人画猜状态', () => {
  assert.ok(P.TYPES.has('game'));
  assert.equal(P.COST.game, 4);
  const GS = require('../game-session');
  const D = require('../game-draw');
  const players = [];
  for (let i = 0; i < 8; i++) players.push({ fp: 'P' + String(i).padStart(2, '0') + 'x'.repeat(19), nick: '很长的昵称' + i });
  const d = D.create(players, 1750000000000);
  const s = GS.create({
    gid: 'g-abcdefgh', kind: 'draw', hostFp: players[0].fp,
    players: players, rounds: D.totalRounds(d), now: 1750000000000
  });
  s.state = D.publicState(d, 1750000000000);
  const v = P.validateEnvelope(env({ type: 'game', payload: GS.toWire(s, 1750000000000) }));
  assert.equal(v.ok, true, '8 人画猜 state 应通过：' + v.reason);
  assert.ok(v.size <= P.MAX_BYTES.game, '实际 ' + v.size + ' 字节，上限 ' + P.MAX_BYTES.game);
});

test('draw 类型装得下 30 点 + 元数据', () => {
  assert.ok(P.TYPES.has('draw'));
  assert.equal(P.COST.draw, 1);
  const pts = [];
  for (let i = 0; i < 30; i++) pts.push([1000 - i, i]);
  const payload = { gid: 'g-abcdefgh', op: 'add', sid: 'stroke-123456', c: 7, w: 8, pts: pts };
  const v = P.validateEnvelope(env({ type: 'draw', payload: payload }));
  assert.equal(v.ok, true, '笔迹分片应通过：' + v.reason);
  assert.ok(v.size <= 2048, '实际 ' + v.size + ' 字节');
});

/* 画猜快照分片：24 点一批，带 sid/idx/n/fp，必须仍在 draw 预算内 */
test('draw 快照分片：24 点 + 全部元数据仍不超 2048 字节', () => {
  const pts = [];
  for (let i = 0; i < 24; i++) pts.push([1000, 1000]);
  const payload = {
    gid: 'g-abcdefgh', op: 'snapshot', sid: 's'.repeat(24), fp: 'A'.repeat(22),
    c: 1000, w: 8, idx: 1980, n: 2000, pts: pts
  };
  const v = P.validateEnvelope(env({ type: 'draw', payload: payload }));
  assert.equal(v.ok, true, '快照分片应通过：' + v.reason);
  assert.ok(v.size <= 2048, '快照分片实际 ' + v.size + ' 字节');
});
