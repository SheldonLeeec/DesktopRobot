'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PeerGroups, MAX_GROUPS } = require('../peer-groups');

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'qc-groups-'));
}
const SAFE = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from('enc:' + s, 'utf8'),
  decryptString: (b) => b.toString('utf8').slice(4)
};
const INVITE = 'QC2.' + 'A'.repeat(40);

test('upsert 新建群并列出', () => {
  const dir = tmp();
  const g = new PeerGroups({ file: path.join(dir, 'g.json'), safe: SAFE });
  const r = g.upsert({ roomId: 'room-abc123', invite: INVITE, name: '我的群' });
  assert.equal(r.ok, true);
  assert.equal(r.row.name, '我的群');
  assert.equal(g.list().length, 1);
  assert.equal(g.get('room-abc123').invite, INVITE);
});

test('落盘后新实例能读回', () => {
  const file = path.join(tmp(), 'g.json');
  const a = new PeerGroups({ file, safe: SAFE });
  a.upsert({ roomId: 'room-abc123', invite: INVITE, name: '群一' });
  a.rename('room-abc123', '夜猫子');
  a.setMuted('room-abc123', true);
  const b = new PeerGroups({ file, safe: SAFE });
  const row = b.get('room-abc123');
  assert.equal(row.alias, '夜猫子');
  assert.equal(row.muted, true);
});

test('邀请码不以明文写进磁盘', () => {
  const file = path.join(tmp(), 'g.json');
  const g = new PeerGroups({ file, safe: SAFE });
  g.upsert({ roomId: 'room-abc123', invite: INVITE, name: '群一' });
  const raw = fs.readFileSync(file, 'utf8');
  assert.equal(raw.includes('QC2.'), false);
  assert.equal(JSON.parse(raw).enc, 1);
});

test('再次 upsert 不覆盖用户改过的群名', () => {
  const g = new PeerGroups({ file: path.join(tmp(), 'g.json'), safe: SAFE });
  g.upsert({ roomId: 'room-abc123', invite: INVITE });
  g.rename('room-abc123', '加班群');
  g.upsert({ roomId: 'room-abc123', invite: INVITE, name: '别的名字' });
  assert.equal(g.get('room-abc123').alias, '加班群');
});

test('群名和昵称按字素截断，去掉控制字符', () => {
  const g = new PeerGroups({ file: path.join(tmp(), 'g.json'), safe: SAFE });
  g.upsert({ roomId: 'room-abc123', invite: INVITE });
  g.rename('room-abc123', '一二三四五六七八九十一二三四五六七');
  assert.equal(Array.from(g.get('room-abc123').alias).length, 16);
  g.setNick('room-abc123', '阿\u0001寻');
  assert.equal(g.get('room-abc123').roomNick, '阿寻');
});

test('最多 20 个群，超出淘汰最久没去的', () => {
  const g = new PeerGroups({ file: path.join(tmp(), 'g.json'), safe: SAFE });
  for (let i = 0; i < MAX_GROUPS; i++) {
    g.upsert({ roomId: 'room-' + String(i).padStart(6, '0'), invite: INVITE });
  }
  assert.equal(g.list().length, MAX_GROUPS);
  const first = g.list().sort((a, b) => a.lastAt - b.lastAt)[0];
  g.upsert({ roomId: 'room-new999', invite: INVITE });
  assert.equal(g.list().length, MAX_GROUPS);
  assert.equal(g.get(first.roomId), null);
  assert.ok(g.get('room-new999'));
});

test('人数快照、未读与已读', () => {
  const g = new PeerGroups({ file: path.join(tmp(), 'g.json'), safe: SAFE });
  g.upsert({ roomId: 'room-abc123', invite: INVITE });
  g.touch('room-abc123', 5);
  assert.equal(g.get('room-abc123').lastCount, 5);
  g.setUnread('room-abc123', 3);
  assert.equal(g.get('room-abc123').unread, 3);
  g.markRead('room-abc123');
  assert.equal(g.get('room-abc123').unread, 0);
});

test('删除群', () => {
  const g = new PeerGroups({ file: path.join(tmp(), 'g.json'), safe: SAFE });
  g.upsert({ roomId: 'room-abc123', invite: INVITE });
  assert.equal(g.remove('room-abc123').ok, true);
  assert.equal(g.list().length, 0);
  assert.equal(g.remove('room-abc123').ok, false);
});

test('拒绝非法 roomId，坏文件不抛', () => {
  const dir = tmp();
  const file = path.join(dir, 'g.json');
  fs.writeFileSync(file, '{不是 json');
  const g = new PeerGroups({ file, safe: SAFE });
  assert.deepEqual(g.list(), []);
  assert.equal(g.upsert({ roomId: 'x', invite: INVITE }).ok, false);
  assert.equal(g.rename('nope', 'x').ok, false);
});

test('加密不可用时不写盘，但内存里仍可用', () => {
  const file = path.join(tmp(), 'g.json');
  const off = { isEncryptionAvailable: () => false, encryptString: () => Buffer.from(''), decryptString: () => '' };
  const g = new PeerGroups({ file, safe: off });
  g.upsert({ roomId: 'room-abc123', invite: INVITE });
  assert.equal(g.list().length, 1);
  assert.equal(fs.existsSync(file), false);
});

test('大厅固定在最前，不写盘、不可删改', () => {
  const { LOBBY } = require('../peer-lobby');
  const file = path.join(tmp(), 'g.json');
  const g = new PeerGroups({ file, safe: SAFE, lobby: LOBBY });
  g.upsert({ roomId: 'room-abc123', invite: INVITE });
  const list = g.list();
  assert.equal(list[0].lobby, true);
  assert.equal(list[0].name, '大厅');
  assert.equal(list[0].roomId, LOBBY.roomId);
  assert.equal(list[0].maxPeople, 16, '大厅行要带容量，面板才知道显示 3/16');
  /* 进大厅不能把它写进 rows，否则下次会冒出第二个「大厅」 */
  assert.equal(g.upsert({ roomId: LOBBY.roomId, invite: LOBBY.invite }).ok, true);
  const reload = new PeerGroups({ file, safe: SAFE, lobby: LOBBY });
  assert.equal(reload.list().filter((x) => x.lobby).length, 1);
  assert.equal(g.remove(LOBBY.roomId).ok, false);
  assert.equal(g.rename(LOBBY.roomId, '改名').ok, false);
  /* 免打扰例外：大厅是公共频道，恰恰最需要这个开关 */
  assert.equal(g.setMuted(LOBBY.roomId, true).ok, true);
  assert.equal(g.get(LOBBY.roomId).muted, true);
});

test('大厅免打扰跨重启保留', () => {
  const { LOBBY } = require('../peer-lobby');
  const file = path.join(tmp(), 'g.json');
  const g = new PeerGroups({ file, safe: SAFE, lobby: LOBBY });
  g.setMuted(LOBBY.roomId, true);
  const again = new PeerGroups({ file, safe: SAFE, lobby: LOBBY });
  assert.equal(again.get(LOBBY.roomId).muted, true);
});

test('大厅人数和未读只活在内存', () => {
  const { LOBBY } = require('../peer-lobby');
  const g = new PeerGroups({ file: path.join(tmp(), 'g.json'), safe: SAFE, lobby: LOBBY });
  g.touch(LOBBY.roomId, 6, 2);
  const row = g.list()[0];
  assert.equal(row.lastCount, 6);
  assert.equal(row.unread, 2);
  g.markRead(LOBBY.roomId);
  assert.equal(g.list()[0].unread, 0);
});

test('已邀请的好友：落盘保留，重复标记不叠加', () => {
  const file = path.join(tmp(), 'g.json');
  const g = new PeerGroups({ file, safe: SAFE });
  g.upsert({ roomId: 'room-abc123', invite: INVITE });
  const fp = 'F'.repeat(22);
  assert.equal(g.markInvited('room-abc123', [fp, fp]).ok, true);
  assert.equal(g.get('room-abc123').invited.length, 1);
  g.flushNow();
  /* 重启后还在：否则「待加入」一关面板就消失 */
  const again = new PeerGroups({ file, safe: SAFE });
  again.load();
  assert.equal(again.get('room-abc123').invited[0].fp, fp);
  /* 对方真进群后清掉 */
  again.clearInvited('room-abc123', [fp]);
  assert.equal(again.get('room-abc123').invited.length, 0);
});

test('大厅不落盘，也不占群名额', () => {
  const { LOBBY } = require('../peer-lobby');
  const file = path.join(tmp(), 'g.json');
  const g = new PeerGroups({ file, safe: SAFE, lobby: LOBBY });
  g.upsert({ roomId: 'room-abc123', invite: INVITE });
  g.flushNow();
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const body = JSON.parse(SAFE.decryptString(Buffer.from(raw.data, 'base64')));
  assert.equal(body.groups.some((r) => r.roomId === LOBBY.roomId), false, '大厅不该写进文件');
  assert.equal(body.groups.length, 1);
});

test('成员名册：离线后保留，重复记录只更新昵称', () => {
  const file = path.join(tmp(), 'g.json');
  const g = new PeerGroups({ file, safe: SAFE });
  g.upsert({ roomId: 'room-abc123', invite: INVITE });
  const fp = 'H'.repeat(22);
  g.seenMembers('room-abc123', [{ fp: fp, nick: '阿满' }]);
  g.flushNow();
  const again = new PeerGroups({ file, safe: SAFE });
  again.load();
  assert.equal(again.get('room-abc123').members.length, 1);
  assert.equal(again.get('room-abc123').members[0].nick, '阿满');
  again.seenMembers('room-abc123', [{ fp: fp, nick: '阿满2' }]);
  assert.equal(again.get('room-abc123').members.length, 1, '同一个人不能记两行');
  assert.equal(again.get('room-abc123').members[0].nick, '阿满2');
});

test('邀请有寿命：回执、失败、重发刷新，撤回立刻消失', () => {
  const file = path.join(tmp(), 'g.json');
  const g = new PeerGroups({ file, safe: SAFE });
  g.upsert({ roomId: 'room-abc123', invite: INVITE });
  const fp = 'K'.repeat(22);

  g.markInvited('room-abc123', [fp]);
  const first = g.get('room-abc123').invited[0];
  assert.equal(first.delivered, 0, '刚发出时还没确认');
  assert.equal(first.fail, '');

  g.ackInvited('room-abc123', fp);
  assert.ok(g.get('room-abc123').invited[0].delivered > 0, '对方回执后要记下时间');

  g.failInvited('room-abc123', fp, '连接不上');
  assert.equal(g.get('room-abc123').invited[0].fail, '连接不上');

  /* 重发：同一个人只更新不新增，并清掉上次的确认与失败 */
  g.markInvited('room-abc123', [fp]);
  const row = g.get('room-abc123').invited;
  assert.equal(row.length, 1, '重发不能长出第二行');
  assert.equal(row[0].fail, '', '重发要清掉上次的失败');
  assert.equal(row[0].delivered, 0, '重发后重新等确认');
  assert.ok(row[0].lastAt >= first.lastAt, '重发要刷新计时');

  g.cancelInvited('room-abc123', fp);
  assert.equal(g.get('room-abc123').invited.length, 0, '撤回后立刻消失');
});

test('过期的邀请在下次写入时被清掉，不会永远占位', () => {
  const file = path.join(tmp(), 'g.json');
  const g = new PeerGroups({ file, safe: SAFE });
  g.upsert({ roomId: 'room-abc123', invite: INVITE });
  const old = 'M'.repeat(22);
  const fresh = 'N'.repeat(22);
  /* 白盒：直接塞一条 20 分钟前的邀请（有效期 10 分钟） */
  g.rows.get('room-abc123').invited = [
    { fp: old, at: Date.now() - 20 * 60000, lastAt: Date.now() - 20 * 60000, delivered: 0, fail: '' }
  ];
  g.markInvited('room-abc123', [fresh]);
  const list = g.get('room-abc123').invited;
  assert.equal(list.some((x) => x.fp === old), false, '过期的那条要被清掉');
  assert.equal(list.some((x) => x.fp === fresh), true);
});
