'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { LOBBY, ROOM_KEY, SECRET } = require('../peer-lobby');
const { parseInvite, deriveRoomId, deriveEpoch } = require('../peer-identity');

test('大厅邀请码是合法的 QC2 邀请码，且指向固定房间', () => {
  const p = parseInvite(LOBBY.invite);
  assert.equal(p.ok, true);
  assert.equal(p.roomKey, ROOM_KEY);
  assert.equal(p.secret, SECRET);
  assert.equal(p.roomId, LOBBY.roomId);
  assert.equal(p.roomId, deriveRoomId(ROOM_KEY));
  assert.equal(LOBBY.roomEpoch, deriveEpoch(ROOM_KEY));
});

test('大厅钥匙写死，不允许悄悄换（换了所有人会分裂成两个大厅）', () => {
  assert.equal(LOBBY.invite,
    'QC2.JLPnwztLukrcYDBM6DoSHA.e2Nl3JLUuB_APoVFx2SE3w.LLLLLLLLLLLLLLLLLLLLLL');
  assert.equal(LOBBY.roomId, 'JdeqiWZOs5D4fGn8OS_Yn7');
});

test('大厅不设房主、人数上限 16', () => {
  assert.equal(LOBBY.lobby, true);
  assert.equal(LOBBY.maxPeople, 16);
  assert.equal(LOBBY.invite.split('.')[3], 'L'.repeat(22));
});

test('启动选择：默认大厅；上次退过群也照样进大厅', () => {
  const { chooseBoot } = require('../peer-lobby');
  assert.deepEqual(chooseBoot({}), { invite: LOBBY.invite, lobby: true });
  assert.deepEqual(chooseBoot({ peerLobbyAuto: false }), null,
    '关掉大厅且没有上次群：不自动进任何房间');
  assert.deepEqual(chooseBoot({ peerLobbyAuto: false, peerLastRoom: 'QC2.x' }),
    { invite: 'QC2.x', lobby: false });
  assert.deepEqual(chooseBoot({ peerLobbyAuto: true, peerLastRoom: 'QC2.x' }),
    { invite: LOBBY.invite, lobby: true });
  /* 上次退出的是「群」，不代表这次不进大厅 —— 大厅是开机就在的地方 */
  assert.deepEqual(chooseBoot({ peerJoinIntent: false }),
    { invite: LOBBY.invite, lobby: true });
  assert.equal(chooseBoot({ peerLobbyAuto: false, peerJoinIntent: false }), null);
  assert.equal(chooseBoot({ peerAutoJoin: false }), null);
});
