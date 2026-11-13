const { test } = require('node:test');
const assert = require('node:assert/strict');
const S = require('../peer-schema');

test('默认值覆盖全部字段，而且是冻结的', () => {
  assert.equal(Object.keys(S.DEFAULT_PEER_CONFIG).length, S.KEYS.length);
  assert.ok(Object.isFrozen(S.DEFAULT_PEER_CONFIG));
  assert.equal(S.DEFAULT_PEER_CONFIG.peerMaxPeople, 4);
  assert.equal(S.DEFAULT_PEER_CONFIG.peerPrankLevel, 1);
  /* 0.26 起默认「自动更新 + 开机自启」：对电脑不熟的人不会自己去设置页勾，
     向导里也会把这两项摆在明面上让用户取消。 */
  assert.equal(S.DEFAULT_PEER_CONFIG.peerUpdateMode, 'auto');
  assert.equal(S.DEFAULT_PEER_CONFIG.peerAutoStart, true);
});

test('未知键只记录不报错，已知键照常通过', () => {
  const r = S.validatePatch({ peerNick: '阿满', somethingElse: 1 });
  assert.equal(r.ok, true);
  assert.deepEqual(r.unknown, ['somethingElse']);
  assert.equal(r.value.peerNick, '阿满');
});

test('类型不对整份拒绝', () => {
  const r = S.validatePatch({ peerNick: '阿满', peerMaxPeople: '4' });
  assert.equal(r.ok, false);
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].key, 'peerMaxPeople');
  assert.equal(r.errors[0].reason, 'type');
});

test('人数超出范围被拒绝，并带上范围', () => {
  const r = S.validatePatch({ peerMaxPeople: 9 });
  assert.equal(r.ok, false);
  assert.equal(r.errors[0].reason, 'range');
  assert.equal(r.errors[0].max, 8);
});

test('更新频率只接受枚举里的分钟数', () => {
  assert.equal(S.validatePatch({ peerUpdateEvery: 30 }).ok, false);
  assert.equal(S.validatePatch({ peerUpdateEvery: 60 }).ok, true);
  assert.equal(S.validatePatch({ peerUpdateEvery: 0 }).ok, true);
});

test('枚举值写错被拒绝，并告诉调用方允许哪些', () => {
  const r = S.validatePatch({ peerEntrance: 'teleport' });
  assert.equal(r.ok, false);
  assert.equal(r.errors[0].reason, 'value');
  assert.deepEqual(r.errors[0].allowed, ['random', 'portal', 'door', 'edge', 'comet', 'beam', 'bloom']);
});

test('字符串会去掉控制字符并压缩空白', () => {
  const r = S.validatePatch({ peerNick: '  阿\u0000满  ' });
  assert.equal(r.ok, true);
  assert.equal(r.value.peerNick, '阿满');
});

test('昵称按字素计长，emoji 不会被切成半个', () => {
  const r = S.validatePatch({ peerNick: '👨‍👩‍👧‍👦'.repeat(30) });
  assert.equal(r.ok, false);
  assert.equal(r.errors[0].reason, 'too-long');
  assert.equal(r.errors[0].max, 24);
});

test('邀请码和 TURN 口令不进公开快照', () => {
  const pub = S.publicSnapshot(Object.assign({}, S.DEFAULT_PEER_CONFIG, {
    peerLastRoom: 'QC2.x.y.z', peerTurn: 'turn:u:p@h', peerNick: '阿满'
  }));
  assert.equal('peerLastRoom' in pub, false);
  assert.equal('peerTurn' in pub, false);
  assert.equal(pub.peerNick, '阿满');
});

test('pickPeerFields 只挑联机字段', () => {
  const p = S.pickPeerFields({ apiKey: 'sk-x', petScale: 1, peerNick: 'a' });
  assert.deepEqual(Object.keys(p), ['peerNick']);
});

/* 0.22.2 新增：更新源是可由用户填写的 URL，后台 fetch 会直接请求它，
   所以必须挡住非 https、内嵌账密、空白字符和乱填的字符串。 */
test('更新源只接受安全的 https 地址', () => {
  const good = ['', 'https://example.com/releases.json?sharecode=ABC',
    'https://a.workbuddy.host/?sharecode=IDQWVPXGVE'];
  for (const v of good) {
    const r = S.validatePatch({ peerUpdateBase: v });
    assert.equal(r.ok, true, v);
    assert.equal(r.value.peerUpdateBase, v.trim());
  }
  const bad = ['http://example.com/r.json', 'https://u:p@example.com/r.json',
    'file:///C:/x.json', 'javascript:alert(1)', 'https://a.com/a b', 'not a url', 123];
  for (const v of bad) {
    const r = S.validatePatch({ peerUpdateBase: v });
    assert.equal(r.ok, false, String(v));
  }
});

test('更新源有默认值且会进配置合并', () => {
  assert.equal(S.DEFAULT_PEER_CONFIG.peerUpdateBase, '');
  assert.ok(S.KEYS.includes('peerUpdateBase'));
});

test('恶作剧冷却/小时上限接受数字（整份保存时不再报 type）', () => {
  const r = S.validatePatch({
    peerPrankCooldown: 120,
    peerPrankHourly: 5,
    peerPrankLevel: 2
  });
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.value.peerPrankCooldown, 120);
  assert.equal(r.value.peerPrankHourly, 5);
  assert.equal(S.validatePatch({ peerPrankCooldown: '120' }).ok, false);
  assert.equal(S.validatePatch({ peerPrankCooldown: 45 }).ok, false);
});

test('聊天外观字段：皮肤/背景白名单，模糊和暗化夹在范围内', () => {
  const ok = S.validatePatch({
    peerBubbleSkin: 'cat', peerChatBg: 'dusk', peerChatBgBlur: 12,
    peerChatBgDim: 50, peerChatBgFit: 'contain', peerChatFont: 'l'
  });
  assert.equal(ok.ok, true, JSON.stringify(ok.errors));
  assert.equal(ok.value.peerBubbleSkin, 'cat');
  assert.equal(ok.value.peerChatBgDim, 50);
  /* 自定义背景 id 走 string 通道，长度和格式由主进程再校验一次 */
  assert.equal(S.validatePatch({ peerChatBg: 'bg-1234abcd' }).ok, true);
  assert.equal(S.validatePatch({ peerBubbleSkin: 'dragon' }).ok, false);
  assert.equal(S.validatePatch({ peerChatFont: 'xl' }).ok, false);
  assert.equal(S.validatePatch({ peerChatBgBlur: 25 }).ok, false);
  assert.equal(S.validatePatch({ peerChatBgDim: -1 }).ok, false);
  assert.equal(S.validatePatch({ peerChatBgFit: 'stretch' }).ok, false);
});

test('自动进房意图：主动退出后即使总开关还开着也不再自动进', () => {
  const base = Object.assign({}, S.DEFAULT_PEER_CONFIG, { peerLastRoom: 'QC2.x.y.z' });
  assert.equal(S.shouldAutoJoin(base), true);
  assert.equal(S.shouldAutoJoin(Object.assign({}, base, { peerJoinIntent: false })), false);
  assert.equal(S.shouldAutoJoin(Object.assign({}, base, { peerAutoJoin: false })), false);
  assert.equal(S.shouldAutoJoin(Object.assign({}, base, { peerLastRoom: '' })), false);
  assert.equal(S.shouldAutoJoin(null), false);
});
