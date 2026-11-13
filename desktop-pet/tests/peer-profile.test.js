'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Friends } = require('../peer-friends');
const { PeerTable, sanitizeAvatar, sanitizeTags, sanitizeCard, sanitizeQuote, AVATAR_PRESETS, MAX_BYTES, TYPES, VERSION, validateEnvelope } = require('../peer-proto');
const { fingerprintOf } = require('../peer-identity');

function identity() {
  const k = crypto.generateKeyPairSync('ed25519');
  const pub = k.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64url');
  return { pub, fp: fingerprintOf(pub), persistent: true, sign: (s) => crypto.sign(null, Buffer.from(s), k.privateKey).toString('base64url') };
}
const safe = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString() };
function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-profile-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ids = [identity(), identity()];
  const sent = [];
  const services = [];
  for (let i = 0; i < 2; i++) {
    services.push(new Friends({
      identity: ids[i], safe, file: path.join(dir, i + '.json'), version: '0.28.0',
      notify: () => {},
      transport: (cmd) => {
        sent.push({ i, cmd });
        /* 桩要按 to 投递：给 C 加好友时不能把 offer 又塞给 B。 */
        const to = cmd.action === 'friend-offer' ? String(cmd.to || '')
          : cmd.action === 'friends-send' ? String(cmd.fp || '') : '';
        if (!to || to !== ids[1 - i].fp) return;
        if (cmd.action === 'friend-offer') services[1 - i].offer(ids[i].fp, cmd.secret);
        if (cmd.action === 'friends-send') services[1 - i].receive(ids[i].fp, cmd.message);
      }
    }));
  }
  services[0].met({ ...ids[1], nick: 'B' });
  services[1].met({ ...ids[0], nick: 'A' });
  services[0].add(ids[1].fp);
  services[1].decideFriend(ids[0].fp, true);
  services[0].pulse(ids[1].fp);
  services[1].pulse(ids[0].fp);
  return { a: services[0], b: services[1], ids, sent, dir };
}

test('标签：去井号、去重、最多 5 个、每个 8 字', () => {
  assert.deepEqual(sanitizeTags(['#跑步', '跑步', '代码', '早睡失败', '天文', '夜猫子', '多出来的']),
    ['跑步', '代码', '早睡失败', '天文', '夜猫子']);
  assert.equal(sanitizeTags('not-array').length, 0);
  assert.equal(sanitizeTags(['一二三四五六七八九十'])[0], '一二三四五六七八');
});

test('头像消息 ava：能过校验，超长 / 非图片被拒', () => {
  const ok = {
    v: VERSION, type: 'ava', roomEpoch: 'e', sessionId: 's', seq: 1,
    payload: { v: 'abc12345', d: 'data:image/jpeg;base64,' + 'A'.repeat(200) }
  };
  assert.equal(validateEnvelope(ok).ok, true);
  const tooBig = {
    v: VERSION, type: 'ava', roomEpoch: 'e', sessionId: 's', seq: 2,
    payload: { v: 'abc12345', d: 'A'.repeat(8000) }
  };
  assert.equal(validateEnvelope(tooBig).ok, false);
});

test('头像：只认 12 个预设和带版本的 photo', () => {
  assert.deepEqual(sanitizeAvatar({ k: 'preset', i: 'cat' }), { k: 'preset', i: 'cat', v: '' });
  assert.equal(sanitizeAvatar({ k: 'preset', i: 'dragon' }), null);
  assert.deepEqual(sanitizeAvatar({ k: 'photo', v: 'abcdef123456' }), { k: 'photo', i: '', v: 'abcdef123456' });
  assert.deepEqual(sanitizeAvatar({ k: 'photo', v: '../x' }), { k: 'photo', i: '', v: '' });
  assert.equal(AVATAR_PRESETS.length, 12);
  assert.ok(TYPES.has('ava'));
  assert.equal(MAX_BYTES.ava, 8200);
});

test('成员表接收 hello 里的签名/标签/头像', () => {
  const t = new PeerTable({ max: 4 });
  t.add('p1', 1);
  t.apply('p1', {
    type: 'hello', sessionId: 's',
    payload: { fp: 'f', nick: '阿寻', bio: '写代码，偶尔跑步', tags: ['#跑步', '代码'], av: { k: 'preset', i: 'fox' } }
  }, 2);
  const s = t.snapshot('p1');
  assert.equal(s.bio, '写代码，偶尔跑步');
  assert.deepEqual(s.tags, ['跑步', '代码']);
  assert.deepEqual(s.av, { k: 'preset', i: 'fox', v: '' });
});

test('备注与置顶只改本地，status 给出 display 和 pinAt', t => {
  const h = setup(t);
  const fp = h.ids[1].fp;
  assert.equal(h.a.setAlias(fp, '小满').ok, true);
  assert.equal(h.a.setPin(fp, true).ok, true);
  const row = h.a.status().friends.find((f) => f.fp === fp);
  assert.equal(row.alias, '小满');
  assert.equal(row.display, '小满');
  assert.equal(row.nick, 'B');
  assert.ok(row.pinAt > 0);
  h.a.setAlias(fp, '');
  assert.equal(h.a.status().friends.find((f) => f.fp === fp).display, 'B');
});

test('推荐名片：发出去的信里带卡片，收方存进 recos 但不当成好友', t => {
  const h = setup(t);
  const bFp = h.ids[1].fp;
  /* 再加一个好友 C，让 A 有推荐对象 */
  const c = identity();
  h.a.met({ ...c, nick: 'C' });
  h.a.add(c.fp);
  const r = h.a.recommend(bFp, c.fp);
  assert.equal(r.ok, true);
  const reco = h.sent.find((x) => x.cmd.action === 'friends-send' && x.cmd.message.type === 'reco');
  assert.ok(reco);
  const list = h.a.status().recos;
  assert.equal(list.length, 0, '推荐人自己不该把它当成收到的推荐');
  /* 直接让 B 收一张 A 发的推荐，验证字段落表 */
  const msg = {
    from: h.ids[0].fp, to: bFp, at: Date.now(), id: crypto.randomBytes(16).toString('base64url'),
    type: 'reco', data: { card: { fp: c.fp, pub: c.pub, nick: 'C', bio: '天文', tags: ['观星'] } }
  };
  msg.sig = h.ids[0].sign(JSON.stringify([msg.from, msg.to, msg.at, msg.id, msg.type, msg.data]));
  assert.equal(h.b.receive(h.ids[0].fp, msg), true);
  const got = h.b.status().recos;
  assert.equal(got.length, 1);
  assert.equal(got[0].card.nick, 'C');
  assert.deepEqual(got[0].card.tags, ['观星']);
  assert.equal(h.b.status().friends.some((f) => f.fp === c.fp), false);
});

test('签名/标签随 presence 同步给好友', t => {
  const h = setup(t);
  h.a.setProfile({ bio: '夜猫子', tags: ['代码', '咖啡'], avatar: { k: 'preset', i: 'owl' } });
  const row = h.b.status().friends.find((f) => f.fp === h.ids[0].fp);
  assert.equal(row.bio, '夜猫子');
  assert.deepEqual(row.tags, ['代码', '咖啡']);
  assert.equal(row.av.i, 'owl');
});

test('拉好友进群：直接连进去，不留任何待同意卡片', t => {
  const { LOBBY } = require('../peer-lobby');
  const h = setup(t);
  const joined = [];
  h.b.join = (invite, opts) => { joined.push({ invite, opts }); return { ok: true }; };
  h.b.currentRoom = () => '';
  const r = h.a.inviteToGroup(h.ids[1].fp, {
    invite: LOBBY.invite, roomId: LOBBY.roomId, name: '周末爬山'
  });
  assert.equal(r.ok, true);
  assert.deepEqual(joined.map((x) => x.invite), [LOBBY.invite], '收到邀请应立即连接');
  assert.equal(joined[0].opts.name, '周末爬山', '群名要一起带过去');
  assert.equal(h.b.status().groupInvites.length, 0, '不应该出现「加入/忽略」');
  assert.match(h.b.note, /拉进/);
});

test('非法邀请码、非好友都不能发群邀请', t => {
  const h = setup(t);
  assert.equal(h.a.inviteToGroup(h.ids[1].fp, { invite: 'QC2.bad' }).ok, false);
  assert.equal(h.a.inviteToGroup('X'.repeat(22), { invite: 'QC2.a.b.c' }).reason, 'not-friend');
});

test('连续拉进不同的群：每次都直接进，没有开关可关', t => {
  const { LOBBY } = require('../peer-lobby');
  const { makeInvite, newRoomKey, newSecret } = require('../peer-identity');
  const h = setup(t);
  const joined = [];
  h.b.join = (invite) => { joined.push(invite); return { ok: true }; };
  h.b.currentRoom = () => 'another-room';

  h.a.inviteToGroup(h.ids[1].fp, { invite: LOBBY.invite, roomId: LOBBY.roomId, name: '直接进' });
  assert.deepEqual(joined, [LOBBY.invite], '应直接进群');
  assert.equal(h.b.status().groupInvites.length, 0);

  const other = makeInvite({
    roomKey: newRoomKey(), secret: newSecret(), coordinatorFp: h.ids[0].fp
  });
  h.a.inviteToGroup(h.ids[1].fp, { invite: other, roomId: 'another-room-2', name: '第二个群' });
  assert.equal(joined.length, 2, '换一个群也应直接进');
  assert.equal(h.b.status().groupInvites.length, 0);
});

test('自动进群时把群名一起带过去', t => {
  const { LOBBY } = require('../peer-lobby');
  const h = setup(t);
  const seen = [];
  h.b.join = (invite, opts) => { seen.push({ invite, opts }); return { ok: true }; };
  h.b.currentRoom = () => 'other-room';
  h.a.inviteToGroup(h.ids[1].fp, { invite: LOBBY.invite, roomId: LOBBY.roomId, name: '周末爬山' });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].opts && seen[0].opts.name, '周末爬山');
});

test('收到邀请先回执；进不去再回报失败原因', t => {
  const { LOBBY } = require('../peer-lobby');
  const h = setup(t);
  const acks = [];
  const fails = [];
  h.a.onInviteAck = (fp, roomId) => acks.push({ fp, roomId });
  h.a.onInviteFail = (fp, roomId, why) => fails.push({ fp, roomId, why });
  /* b 侧：能收到邀请，但连不上 */
  h.b.join = () => ({ ok: false, reason: 'connect-timeout' });
  h.b.currentRoom = () => '';

  h.a.inviteToGroup(h.ids[1].fp, {
    invite: LOBBY.invite, roomId: LOBBY.roomId, name: '去不了'
  });

  assert.equal(acks.length, 1, '收到邀请要立刻回执');
  assert.equal(acks[0].roomId, LOBBY.roomId);
  assert.equal(fails.length, 1, '进不去要回报失败');
  assert.match(fails[0].why, /连接不上/, '失败原因要能看懂');
  assert.match(h.b.note, /没能进入/, 'b 侧也要知道没进去');
});

test('进群成功只回执，不回报失败', t => {
  const { LOBBY } = require('../peer-lobby');
  const h = setup(t);
  let acks = 0;
  let fails = 0;
  h.a.onInviteAck = () => { acks++; };
  h.a.onInviteFail = () => { fails++; };
  h.b.join = () => ({ ok: true });
  h.b.currentRoom = () => '';

  h.a.inviteToGroup(h.ids[1].fp, {
    invite: LOBBY.invite, roomId: LOBBY.roomId, name: '能进'
  });
  assert.equal(acks, 1);
  assert.equal(fails, 0);
});

test('对方已在这间房：不重复连，也不误报失败', t => {
  const { LOBBY } = require('../peer-lobby');
  const h = setup(t);
  let fails = 0;
  h.a.onInviteFail = () => { fails++; };
  let joined = 0;
  h.b.join = () => { joined++; return { ok: true }; };
  h.b.currentRoom = () => LOBBY.roomId;

  h.a.inviteToGroup(h.ids[1].fp, {
    invite: LOBBY.invite, roomId: LOBBY.roomId, name: '已经在'
  });
  assert.equal(joined, 0, '已经在同一间房就不重复连接');
  assert.equal(fails, 0);
});


test('名片：只认合法指纹，公钥对不上就不要', () => {
  const fp = 'A'.repeat(22);
  const pub = 'B'.repeat(43);
  const ok = sanitizeCard({ fp, nick: '阿满', bio: '天文', tags: ['观星', '#跑步'], av: { k: 'preset', i: 'cat' }, pub });
  assert.equal(ok.fp, fp);
  assert.equal(ok.nick, '阿满');
  assert.equal(ok.bio, '天文');
  assert.deepEqual(ok.tags, ['观星', '跑步']);
  assert.equal(ok.pub, pub);
  assert.equal(ok.av.k, 'preset');

  assert.equal(sanitizeCard(null), null);
  assert.equal(sanitizeCard({ fp: 'bad' }), null, '指纹不合法整张卡丢掉');
  /* 公钥长度不对只丢公钥，名片还能看 —— 只是加不了好友 */
  assert.equal(sanitizeCard({ fp, pub: 'x' }).pub, '');
  assert.equal(sanitizeCard({ fp, nick: '' }).nick, '朋友');
});

test('引用：只留摘要和 id，空引用直接丢', () => {
  const q = sanitizeQuote({ id: 'm-123', nick: '阿满', text: '今晚一起看电影？', kind: 'text' });
  assert.deepEqual(q, { id: 'm-123', nick: '阿满', text: '今晚一起看电影？', kind: 'text' });

  assert.equal(sanitizeQuote(null), null);
  assert.equal(sanitizeQuote({ id: 'm1', nick: '阿满', text: '' }), null, '没有摘要的引用没有意义');
  assert.equal(sanitizeQuote({ id: 'm1', nick: '阿满', text: 'x', kind: 'hack' }).kind, 'text',
    '未知类型退回 text');
  /* 摘要上限 80 字：引用不该比原消息还长 */
  assert.equal(Array.from(sanitizeQuote({ id: 'm1', text: '字'.repeat(200) }).text).length, 80);
  assert.equal(sanitizeQuote({ text: '只有摘要' }).id, '', '没有 id 也能显示，只是跳不回原消息');
});

test('凭名片加好友：公钥必须与指纹一致', t => {
  const h = setup(t);
  const c = identity();
  const r = h.a.addByPub(c.fp, c.pub, '名片里的人');
  assert.equal(r.ok, true, '合法名片应能发起申请');
  /* 指纹和公钥对不上：挡住，别让人拿别人的名片改个指纹冒充 */
  assert.equal(h.a.addByPub('Z'.repeat(22), c.pub, '假').ok, false);
  assert.equal(h.a.addByPub(c.fp, 'B'.repeat(43), '假').ok, false);
  assert.equal(h.a.addByPub('bad', c.pub).ok, false);
});
