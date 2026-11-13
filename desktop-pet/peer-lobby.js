'use strict';
/* ============================================================
 * 大厅（固定公共房间）
 * ------------------------------------------------------------
 * 所有客户端用同一把房间钥匙：没有房主、没有准入审批，进来就是
 * 一个公开频道。钥匙写死在源码里是故意的 —— 大厅本来就是公开的，
 * 不能指望「谁知道密码」来控人。
 *
 * 约束：
 *   - 不写进 peerLastRoom：下次启动仍回到用户自己的群，不会被大厅顶掉。
 *   - 不落聊天记录（和大厅默认关持久化一致）。
 *   - 人数上限单独放到 8，不受「我的小房间 4 人」影响。
 * ============================================================ */
const { makeInvite, deriveRoomId, deriveEpoch } = require('./peer-identity');

const ROOM_KEY = 'JLPnwztLukrcYDBM6DoSHA';
const SECRET = 'e2Nl3JLUuB_APoVFx2SE3w';
/* 不存在的「房主」指纹：成员列表不会有人被标成房主。 */
const OWNER_FP = 'L'.repeat(22);
const INVITE = makeInvite({ roomKey: ROOM_KEY, secret: SECRET, coordinatorFp: OWNER_FP });

const LOBBY = Object.freeze({
  lobby: true,
  roomId: deriveRoomId(ROOM_KEY),
  roomEpoch: deriveEpoch(ROOM_KEY),
  secret: SECRET,
  invite: INVITE,
  name: '大厅',
  maxPeople: 8
});

/* 启动时该进哪：纯函数，方便单测。
   优先级：总开关/主动退房 > 大厅开关 > 上次房间。
   大厅不覆盖 peerLastRoom，所以关掉大厅开关后还能回到自己的群。 */
function chooseBoot(cfg) {
  const c = cfg || {};
  if (c.peerAutoJoin === false || c.peerJoinIntent === false) return null;
  const useLobby = c.peerLobbyAuto !== false || !c.peerLastRoom;
  if (useLobby) return { invite: INVITE, lobby: true };
  return c.peerLastRoom ? { invite: String(c.peerLastRoom), lobby: false } : null;
}

module.exports = { LOBBY, ROOM_KEY, SECRET, OWNER_FP, INVITE, chooseBoot };
