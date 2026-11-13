'use strict';

/* 双端/三端联调：不经过 Electron / WebRTC，只用假总线把服务接起来。
   验证的是事务语义（谁能改状态、重放会不会复活关系），
   真机 NAT / 中继另算。 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { BondService } = require('../peer-bond');
const B = require('../bond-calc');

const T0 = Date.parse('2026-11-14T04:00:00Z');
const A_FP = 'A'.repeat(22);
const B_FP = 'B'.repeat(22);
const C_FP = 'C'.repeat(22);
const D_FP = 'D'.repeat(22);
const E_FP = 'E'.repeat(22);

function rig(fp, friends, opts) {
  const o = opts || {};
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-bond-'));
  const box = {
    now: o.now || T0,
    friends: new Map(),
    notes: [],
    wear: o.wear || { outfit: 'sailor', hat: 'none' },
    cfg: Object.assign({}, o.cfg),
    file: path.join(dir, 'bonds.json')
  };
  for (const [id, nick] of (friends || [])) {
    box.friends.set(id, { fp: id, nick: nick || id.slice(0, 2), display: nick || id.slice(0, 2), state: 'accepted', online: true });
  }
  const safe = {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from('enc:' + s),
    decryptString: (b) => b.toString().slice(4)
  };
  const svc = new BondService({
    file: box.file,
    safe: safe,
    identity: { fp: fp },
    getFriends: () => ({ status: () => ({ friends: [...box.friends.values()] }) }),
    getConfig: () => box.cfg,
    saveConfig: (c) => { box.cfg = c; },
    clock: () => box.now,
    notify: (t) => box.notes.push(String(t)),
    getWear: () => box.wear,
    log: () => {}
  });
  svc.dispose();
  return { fp: fp, svc: svc, box: box, dir: dir };
}

function bus(nodes) {
  for (const n of nodes) {
    n.svc._send = (fp, type, data) => {
      const to = nodes.find((x) => x.fp === fp);
      if (!to) return false;
      to.svc.onMessage(n.fp, { type: type, data: data });
      return true;
    };
  }
}

let seq = 0;
function noteId() { seq += 1; return 'evt-' + seq; }

test('四步事务：offer → accept → commit → ack 后双方才 active', () => {
  const a = rig(A_FP, [[B_FP, '阿满']]);
  const b = rig(B_FP, [[A_FP, '小星']]);
  bus([a, b]);

  const r = a.svc.offer(B_FP, 'cp', { nickname: '满满', anniversary: '11-14' });
  assert.equal(r.ok, true);
  assert.equal(a.svc.status().outgoing.length, 1);
  assert.equal(a.svc.status().outgoing[0].state, 'offered');
  assert.equal(b.svc.status().incoming.length, 1, '对方应收到来信邀请');
  assert.equal(b.svc.status().bonds.length, 0, '还没同意，不能是 active');

  const id = b.svc.status().incoming[0].bondId;
  assert.equal(b.svc.accept(id).ok, true);
  assert.equal(b.svc.status().bonds[0].state, 'active', '收到 commit 后接受方立即 active');
  assert.equal(b.svc.status().bonds[0].since, T0, '绑定日期沿用发起时间');

  const av = a.svc.status().bonds;
  assert.equal(av.length, 1);
  assert.equal(av[0].state, 'active', '收到 ack 后发起方 active');
  assert.equal(av[0].nickname, '满满', '称呼只存在发起方本地');
  assert.equal(b.svc.status().bonds[0].nickname, '', '不覆盖对方怎么称呼我');
  assert.equal(av[0].bondId, id);
  assert.ok(a.box.notes.some((x) => x.indexOf('关系已建立') >= 0));
});

test('拒绝：发起方记录消失，只留一条提示', () => {
  const a = rig(A_FP, [[B_FP, '阿满']]);
  const b = rig(B_FP, [[A_FP, '小星']]);
  bus([a, b]);
  a.svc.offer(B_FP, 'best', {});
  const id = b.svc.status().incoming[0].bondId;
  assert.equal(b.svc.decline(id, '先不要').ok, true);
  assert.equal(a.svc.status().outgoing.length, 0, '被拒绝后不再显示等待');
  assert.equal(a.svc.status().bonds.length, 0);
  assert.ok(a.box.notes.some((x) => x.indexOf('没有接受') >= 0 && x.indexOf('先不要') >= 0));
});

test('并发 cp：先同意者生效，后一条提示名额已满', () => {
  const a = rig(A_FP, [[B_FP, '阿满']]);
  const b = rig(B_FP, [[A_FP, '小星'], [C_FP, '豆豆']]);
  const c = rig(C_FP, [[B_FP, '阿满']]);
  bus([a, b, c]);

  assert.equal(a.svc.offer(B_FP, 'cp', {}).ok, true);
  assert.equal(c.svc.offer(B_FP, 'cp', {}).ok, true);
  assert.equal(b.svc.status().incoming.length, 2);

  const fromA = b.svc.status().incoming.find((x) => x.fp === A_FP);
  const fromC = b.svc.status().incoming.find((x) => x.fp === C_FP);
  assert.equal(b.svc.accept(fromA.bondId).ok, true);
  const rejected = b.svc.accept(fromC.bondId);
  assert.equal(rejected.ok, false);
  assert.equal(rejected.reason, 'limit');
  assert.equal(b.svc.status().bonds.length, 1);
  assert.equal(b.svc.status().bonds[0].fp, A_FP);
  assert.equal(c.svc.status().outgoing.length, 0, 'C 的邀请被拒后不再挂着');
  assert.ok(c.box.notes.some((x) => x.indexOf('名额已满') >= 0));
});

test('类型额度：cp 只能一个，best 两个，超额直接拒', () => {
  const a = rig(A_FP, [[B_FP, 'B'], [C_FP, 'C'], [D_FP, 'D'], [E_FP, 'E']]);
  const b = rig(B_FP, [[A_FP, 'A']]);
  const c = rig(C_FP, [[A_FP, 'A']]);
  const d = rig(D_FP, [[A_FP, 'A']]);
  const e = rig(E_FP, [[A_FP, 'A']]);
  bus([a, b, c, d, e]);

  assert.equal(a.svc.offer(B_FP, 'cp', {}).ok, true);
  b.svc.accept(b.svc.status().incoming[0].bondId);
  assert.equal(a.svc.offer(C_FP, 'cp', {}).reason, 'limit');

  assert.equal(a.svc.offer(C_FP, 'best', {}).ok, true);
  c.svc.accept(c.svc.status().incoming[0].bondId);
  assert.equal(a.svc.offer(D_FP, 'best', {}).ok, true);
  d.svc.accept(d.svc.status().incoming[0].bondId);
  assert.equal(a.svc.offer(E_FP, 'best', {}).reason, 'limit');
  assert.equal(a.svc.status().limits.best.used, 2);
});

test('解除立即生效，7 天内同类型不能重绑，重绑是新 bondId', () => {
  const a = rig(A_FP, [[B_FP, '阿满']]);
  const b = rig(B_FP, [[A_FP, '小星']]);
  bus([a, b]);
  a.svc.offer(B_FP, 'cp', {});
  b.svc.accept(b.svc.status().incoming[0].bondId);
  const oldId = a.svc.status().bonds[0].bondId;

  assert.equal(a.svc.end(oldId, '不合适').ok, true);
  assert.equal(a.svc.status().bonds.length, 0, '解除后立刻隐藏');
  assert.equal(b.svc.status().bonds.length, 0, '对方也立即隐藏');
  assert.ok(b.box.notes.some((x) => x.indexOf('解除') >= 0));

  assert.equal(a.svc.offer(B_FP, 'cp', {}).reason, 'cooldown');
  a.box.now += 8 * B.DAY_MS;
  const again = a.svc.offer(B_FP, 'cp', {});
  assert.equal(again.ok, true);
  assert.notEqual(again.bond.bondId, oldId);
});

test('解除后重放旧 accept / commit：不复活关系', () => {
  const a = rig(A_FP, [[B_FP, '阿满']]);
  const b = rig(B_FP, [[A_FP, '小星']]);
  bus([a, b]);
  a.svc.offer(B_FP, 'cp', {});
  const offerId = b.svc.status().incoming[0].bondId;
  const digest = b.svc._find(offerId).digest;
  b.svc.accept(offerId);
  a.svc.end(offerId, '结束');

  const replayAccept = a.svc.onMessage(B_FP, { type: 'bond-accept', data: { bondId: offerId, digest: digest } });
  assert.equal(replayAccept.ok, false);
  assert.equal(a.svc.status().bonds.length, 0);

  const replayCommit = b.svc.onMessage(A_FP, { type: 'bond-commit', data: { bondId: offerId, digest: digest } });
  assert.equal(replayCommit.ok, false);
  assert.equal(b.svc.status().bonds.length, 0);
  assert.ok(b.svc._tomb(offerId), '解除会留墓碑');
});

test('亲密度：同事件只记一次，每日封顶 50，升级会提示', () => {
  const a = rig(A_FP, [[B_FP, '阿满']]);
  const b = rig(B_FP, [[A_FP, '小星']]);
  bus([a, b]);
  a.svc.offer(B_FP, 'cp', {});
  b.svc.accept(b.svc.status().incoming[0].bondId);
  const id = a.svc.status().bonds[0].bondId;

  assert.equal(a.svc.note('msg', [B_FP], noteId()).ok, true);
  assert.equal(a.svc._find(id).intimacy, 1);
  assert.equal(a.svc.note('msg', [B_FP], 'same-source').ok, true);
  assert.equal(a.svc.note('msg', [B_FP], 'same-source').touched, false, '重复 sourceId 不再记');
  assert.equal(a.svc._find(id).intimacy, 2);

  for (let i = 0; i < 12; i++) a.svc.note('study', [B_FP], 'study-' + i);
  assert.equal(a.svc._find(id).intimacy, 50, '5×12 被日上限 50 截住');
  a.svc.note('study', [B_FP], 'study-99');
  assert.equal(a.svc._find(id).intimacy, 50);

  a.box.now += B.DAY_MS;
  a.svc.note('study', [B_FP], 'next-day');
  assert.equal(a.svc._find(id).intimacy, 55, '第二天重新有 50 点额度');

  a.svc._find(id).intimacy = 199;
  a.svc.note('msg', [B_FP], 'level-up');
  assert.equal(a.svc._find(id).intimacy, 200);
  assert.equal(a.svc.status().bonds[0].level, 2);
  assert.ok(a.box.notes.some((x) => x.indexOf('亲密度升到 Lv2') >= 0));
});

test('称呼 6 字素、纪念日格式、提醒开关都会落盘', () => {
  const a = rig(A_FP, [[B_FP, '阿满']]);
  const b = rig(B_FP, [[A_FP, '小星']]);
  bus([a, b]);
  a.svc.offer(B_FP, 'cp', {});
  b.svc.accept(b.svc.status().incoming[0].bondId);
  const id = a.svc.status().bonds[0].bondId;

  assert.equal(a.svc.setNickname(id, '一二三四五六七').nickname, '一二三四五六');
  assert.equal(a.svc.setAnniversary(id, '02-29').anniversary, '02-29');
  assert.equal(a.svc.setAnniversary(id, '02-30').ok, false);
  assert.equal(a.svc.setRemind(false).on, false);
  assert.equal(a.box.cfg.peerBondRemind, false);
  assert.equal(a.svc.status().remind, false);

  const b2 = new BondService({
    file: a.box.file,
    safe: { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from('enc:' + s), decryptString: (x) => x.toString().slice(4) },
    identity: { fp: A_FP },
    getFriends: () => ({ status: () => ({ friends: [{ fp: B_FP, nick: '阿满', state: 'accepted' }] }) }),
    getConfig: () => ({}),
    clock: () => a.box.now,
    log: () => {}
  });
  b2.dispose();
  assert.equal(b2.status().bonds[0].nickname, '一二三四五六', '加密落盘后能恢复');
  assert.equal(b2.status().bonds[0].anniversaryMd, '02-29');
  const raw = fs.readFileSync(a.box.file, 'utf8');
  assert.ok(raw.indexOf('一二三四五六') < 0 && raw.indexOf(B_FP) < 0, 'bonds.json 不能是明文');
});

test('对方重装：bond-sync 能恢复 active；墓碑优先于旧 commit', () => {
  const a = rig(A_FP, [[B_FP, '阿满']]);
  const b = rig(B_FP, [[A_FP, '小星']]);
  bus([a, b]);
  a.svc.offer(B_FP, 'cp', {});
  b.svc.accept(b.svc.status().incoming[0].bondId);
  const id = a.svc.status().bonds[0].bondId;

  /* B 重装：新目录、新服务，同身份。 */
  const b2 = rig(B_FP, [[A_FP, '小星']], { now: a.box.now });
  bus([a, b2]);
  assert.equal(b2.svc.status().bonds.length, 0);
  a.svc._send(B_FP, 'bond-sync', {
    k: 'sync', bondId: id, type: 'cp', state: 'active', since: T0, generation: 1, anniversary: '11-14'
  });
  const got = b2.svc.status().bonds;
  assert.equal(got.length, 1);
  assert.equal(got[0].recovered, true);
  assert.equal(got[0].since, T0);
  assert.equal(got[0].days, 1);

  /* 解除后同步墓碑，不能让对方旧记录继续 active。 */
  a.svc.end(id, '结束');
  assert.equal(b2.svc.status().bonds.length, 0);
  assert.equal(b2.svc.status().bonds.filter((x) => x.state === 'active').length, 0);
});

test('手动同步：只对 active 关系发状态信标', () => {
  const a = rig(A_FP, [[B_FP, '阿满']]);
  const b = rig(B_FP, [[A_FP, '小星']]);
  bus([a, b]);
  a.svc.offer(B_FP, 'cp', {});
  b.svc.accept(b.svc.status().incoming[0].bondId);
  const id = a.svc.status().bonds[0].bondId;
  const sent = [];
  const old = a.svc._send;
  a.svc._send = (fp, type, data) => { sent.push({ fp: fp, type: type, data: data }); return old(fp, type, data); };
  assert.equal(a.svc.sync(id).ok, true);
  const beacon = sent.filter((x) => x.type === 'bond-sync').pop();
  assert.ok(beacon);
  assert.equal(beacon.data.state, 'active');
  assert.equal(beacon.data.generation, 1);
  a.svc.end(id, '结束');
  assert.equal(a.svc.sync(id).reason, 'not-active');
});

test('同款：两边都许可才比对，换装后会更新', () => {
  const a = rig(A_FP, [[B_FP, '阿满']], { wear: { outfit: 'sailor', hat: 'none' } });
  const b = rig(B_FP, [[A_FP, '小星']], { wear: { outfit: 'sailor', hat: 'none' } });
  bus([a, b]);
  a.svc.offer(B_FP, 'cp', {});
  b.svc.accept(b.svc.status().incoming[0].bondId);
  const id = a.svc.status().bonds[0].bondId;

  assert.equal(a.svc.status().bonds[0].sameOutfit, false, '默认不比对');
  b.svc.setShareWear(id, true);
  a.svc.setShareWear(id, true);
  a.svc.pushWear(id);
  b.svc.pushWear(id);
  assert.equal(a.svc.status().bonds[0].sameOutfit, true);
  assert.equal(b.svc.status().bonds[0].sameOutfit, true);

  b.box.wear = { outfit: 'sailor', hat: 'crown' };
  b.svc.pushWear(id);
  assert.equal(a.svc.status().bonds[0].sameOutfit, false, '帽子不同就不算同款');
});

test('邀请 7 天过期，过期后不再占名额', () => {
  const a = rig(A_FP, [[B_FP, '阿满'], [C_FP, '豆豆']]);
  const b = rig(B_FP, [[A_FP, '小星']]);
  bus([a, b]);
  a.svc.offer(B_FP, 'cp', {});
  assert.equal(a.svc.offer(C_FP, 'cp', {}).reason, 'limit', 'pending 也占名额');
  a.box.now += 8 * B.DAY_MS;
  a.svc.tick();
  assert.equal(a.svc.status().outgoing.length, 0);
  assert.ok(a.box.notes.some((x) => x.indexOf('已过期') >= 0));
  assert.equal(a.svc.offer(C_FP, 'cp', {}).ok, true);
});

test('删除好友：关系自动 ended，不静默消失', () => {
  const a = rig(A_FP, [[B_FP, '阿满']]);
  const b = rig(B_FP, [[A_FP, '小星']]);
  bus([a, b]);
  a.svc.offer(B_FP, 'bro', {});
  b.svc.accept(b.svc.status().incoming[0].bondId);
  const id = a.svc.status().bonds[0].bondId;
  assert.equal(a.svc.onFriendRemoved(B_FP).ended, 1);
  assert.equal(a.svc.status().bonds.length, 0);
  assert.ok(a.svc._find(id).endedAt > 0, '记录还在，只是 ended');
  assert.ok(a.svc._tomb(id));
});

test('关系包只发给对方，不广播给第三人', () => {
  const a = rig(A_FP, [[B_FP, '阿满'], [C_FP, '豆豆']]);
  const sent = [];
  a.svc._send = (fp, type) => { sent.push({ fp: fp, type: type }); return true; };
  assert.equal(a.svc.offer(B_FP, 'cp', {}).ok, true);
  assert.ok(sent.length > 0);
  assert.ok(sent.every((x) => x.fp === B_FP && /^bond-/.test(x.type)), '只能发给被邀请的人');
});

test('不是好友不能发起，也不能收对方的关系包', () => {
  const a = rig(A_FP, []);
  const b = rig(B_FP, []);
  bus([a, b]);
  assert.equal(a.svc.offer(B_FP, 'cp', {}).reason, 'not-friend');
  assert.equal(b.svc.onMessage(A_FP, { type: 'bond-offer', data: { bondId: 'c'.repeat(32) } }).reason, 'not-friend');
});

test('解密失败不覆盖原档，也不崩', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qc-bond-bad-'));
  const file = path.join(dir, 'bonds.json');
  fs.writeFileSync(file, JSON.stringify({ owner: A_FP, data: 'bm90LWpzb24=' }));
  const svc = new BondService({
    file: file,
    safe: { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s), decryptString: () => { throw new Error('bad key'); } },
    identity: { fp: A_FP },
    getFriends: () => ({ status: () => ({ friends: [] }) }),
    clock: () => T0,
    log: () => {}
  });
  svc.dispose();
  assert.equal(svc.status().bonds.length, 0);
  assert.ok(fs.existsSync(file), '原档不能被清掉');
});

test('好友一上线就补发 pending 的邀请，不等 6 小时', () => {
  const a = rig(A_FP, [[B_FP, '阿满']]);
  const b = rig(B_FP, [[A_FP, '小星']]);
  bus([a, b]);
  a.box.friends.get(B_FP).online = false;
  assert.equal(a.svc.offer(B_FP, 'cp', {}).ok, true);
  const sent = [];
  a.svc._send = (fp, type) => { sent.push(type); return true; };
  a.svc.tick();
  assert.equal(sent.length, 0, '离线时不反复发');
  a.box.friends.get(B_FP).online = true;
  a.svc.tick();
  assert.deepEqual(sent, ['bond-offer'], '上线立刻补发');
});

test('好友上线时 active 关系补一个状态信标', () => {
  const a = rig(A_FP, [[B_FP, '阿满']]);
  const b = rig(B_FP, [[A_FP, '小星']]);
  bus([a, b]);
  a.svc.offer(B_FP, 'cp', {});
  b.svc.accept(b.svc.status().incoming[0].bondId);
  assert.equal(a.svc.status().bonds.length, 1);
  a.box.friends.get(B_FP).online = false;
  a.svc.tick();
  const sent = [];
  a.svc._send = (fp, type) => { sent.push(type); return true; };
  a.box.friends.get(B_FP).online = true;
  a.svc.tick();
  assert.ok(sent.indexOf('bond-sync') >= 0, '上线补状态信标');
});
