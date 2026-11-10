/* 联机社交能力：照片分片 / 撤回 / 木牌 / 活动
 * 只测纯逻辑层（协议 + 配置），UI 由 .cjs 真窗口脚本覆盖。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const P = require('../peer-proto');
const S = require('../peer-schema');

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

/* ---------------- 协议 ---------------- */

test('新类型 img / recall 在白名单里', () => {
  assert.ok(P.TYPES.has('img'));
  assert.ok(P.TYPES.has('recall'));
});

test('图片分片允许 12000 字符，超过 12288 拒收', () => {
  const ok = P.validateEnvelope(env({
    type: 'img',
    payload: { iid: 'img-abc123', idx: 0, n: 3, m: 'image/jpeg', d: 'A'.repeat(12000) }
  }));
  assert.equal(ok.ok, true);

  const bad = P.validateEnvelope(env({
    type: 'img',
    payload: { iid: 'img-abc123', idx: 0, n: 3, m: 'image/jpeg', d: 'A'.repeat(12500) }
  }));
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'string');
});

test('图片分片的外壳也必须留在 16KB 以内', () => {
  const r = P.validateEnvelope(env({
    type: 'img',
    payload: { iid: 'img-abc123', idx: 0, n: 3, m: 'image/jpeg', d: 'A'.repeat(12000) }
  }));
  assert.ok(r.size < 16370, 'trystero 在 16KB 附近会切成文件提案，超出就收不到');
});

test('聊天正文放宽到 1200 字，但别借图片的额度', () => {
  const ok = P.validateEnvelope(env({ type: 'chat', payload: { text: 'x'.repeat(1200) } }));
  assert.equal(ok.ok, true);
  const bad = P.validateEnvelope(env({ type: 'chat', payload: { text: 'x'.repeat(2700) } }));
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'string');
});

test('聊天正文保留换行，但收掉连续空行和控制字符', () => {
  assert.equal(P.sanitizeChatText('第一行\n第二行'), '第一行\n第二行');
  assert.equal(P.sanitizeChatText('a\r\nb'), 'a\nb');
  assert.equal(P.sanitizeChatText('a\n\n\n\nb'), 'a\n\nb');
  assert.equal(P.sanitizeChatText('  a  \n  b  '), 'a\nb');
  assert.equal(P.sanitizeChatText('a\u0007b'), 'ab');
  const long = P.sanitizeChatText('字'.repeat(1500), 1200);
  assert.equal(P.graphemes(long).length, 1200, '按字素截断，最多 1200 字');
});

test('撤回消息通过校验，超过 512 的 ref 拒收', () => {
  assert.equal(P.validateEnvelope(env({ type: 'recall', payload: { ref: 'm1' } })).ok, true);
  assert.equal(P.validateEnvelope(env({ type: 'recall', payload: { ref: 'x'.repeat(600) } })).ok, false);
});

/* ---------------- 成员表：木牌 + 活动 ---------------- */

test('state 里的留言和活动会进快照，且按类型清洗', () => {
  const t = new P.PeerTable({ max: 3 });
  t.add('p1', 0);
  t.apply('p1', env({
    payload: {
      nx: 0.4, ny: 0.8, st: 'idle', md: '', mv: 0, away: 0,
      note: '  去睡觉了  ', act: 'video', actn: '哔哩哔哩'
    }
  }), 100);

  const s = t.snapshot('p1');
  assert.equal(s.note, '去睡觉了');
  assert.equal(s.act, 'video');
  assert.equal(s.actn, '哔哩哔哩');
});

test('留言过长按字素截断到 24，活动标识截到 16', () => {
  const t = new P.PeerTable({ max: 3 });
  t.add('p1', 0);
  t.apply('p1', env({
    payload: { note: '一'.repeat(40), act: 'a'.repeat(30), actn: 'b'.repeat(40) }
  }), 100);
  const s = t.snapshot('p1');
  assert.equal(P.graphemes(s.note).length, 24);
  assert.equal(s.act.length, 16);
  assert.equal(P.graphemes(s.actn).length, 24);
});

test('hello 也带木牌和活动：后进房的人不用等心跳', () => {
  const t = new P.PeerTable({ max: 3 });
  t.add('p1', 0);
  t.apply('p1', env({
    type: 'hello',
    payload: {
      fp: 'F'.repeat(22), nick: '阿满', skin: 'mint',
      note: '去吃饭', act: 'chat', actn: '微信',
      caps: ['chat', 'img', 'recall', 'note', 'act', 'ding']
    }
  }), 100);
  const s = t.snapshot('p1');
  assert.equal(s.note, '去吃饭');
  assert.equal(s.act, 'chat');
  assert.equal(s.actn, '微信');
  assert.ok(s.caps.includes('img'));
  assert.ok(s.caps.includes('ding'));
});

test('clear 之后不会残留上一个人的木牌', () => {
  const t = new P.PeerTable({ max: 3 });
  t.add('p1', 0);
  t.apply('p1', env({ payload: { note: '去睡觉了' } }), 100);
  t.clear();
  assert.equal(t.size, 0);
  t.add('p2', 0);
  assert.equal(t.snapshot('p2').note, '');
});

/* ---------------- 配置 ---------------- */

test('新增配置字段都有默认值', () => {
  assert.equal(S.DEFAULT_PEER_CONFIG.peerNote, '');
  // 0.26 起默认开机自启：目标用户不会主动去设置里找这个开关
  assert.equal(S.DEFAULT_PEER_CONFIG.peerAutoStart, true);
  assert.equal(S.DEFAULT_PEER_CONFIG.peerAllowDing, true);
  assert.equal(S.DEFAULT_PEER_CONFIG.peerShareActivity, true);
});

test('留言最多 24 个字，多一个就整份拒绝', () => {
  assert.equal(S.validatePatch({ peerNote: '去睡觉了' }).ok, true);
  assert.equal(S.validatePatch({ peerNote: '一'.repeat(25) }).ok, false);
});

test('启动与隐私开关只接受布尔值', () => {
  assert.equal(S.validatePatch({ peerAutoStart: true }).ok, true);
  assert.equal(S.validatePatch({ peerAllowDing: false }).ok, true);
  assert.equal(S.validatePatch({ peerShareActivity: false }).ok, true);
  assert.equal(S.validatePatch({ peerAutoStart: 'yes' }).ok, false);
});

test('留言里的控制字符会被清掉，不会带进状态包', () => {
  const r = S.validatePatch({ peerNote: '去\u0000睡\u001f觉' });
  assert.equal(r.ok, true);
  assert.equal(r.value.peerNote, '去睡觉');
});

/* ---------------- 成员表：版本号 ---------------- */

test('hello 里的版本号进快照；老版本没带就留空，非法值丢弃', () => {
  const t = new P.PeerTable({ max: 3 });
  t.add('p1', 0);
  t.apply('p1', env({ type: 'hello', payload: { fp: 'A'.repeat(22), nick: '阿蓝', ver: '0.27.1' } }), 100);
  assert.equal(t.snapshot('p1').ver, '0.27.1');

  const t2 = new P.PeerTable({ max: 3 });
  t2.add('p2', 0);
  t2.apply('p2', env({ type: 'hello', payload: { nick: '旧版' } }), 100);
  assert.equal(t2.snapshot('p2').ver, '');

  t2.apply('p2', env({ type: 'hello', payload: { nick: '坏版本', ver: 'v0.27.1-rc1' } }), 101);
  assert.equal(t2.snapshot('p2').ver, '', '只认 x.y.z，别把乱七八糟的字符串塞进菜单');
});
