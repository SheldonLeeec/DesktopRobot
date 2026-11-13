'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { GameService } = require('../peer-game');
const Rps = require('../game-rps');

const A = 'A'.repeat(22);
const B = 'B'.repeat(22);
const T0 = 1750000000000;

function rig(self, other) {
  const box = {
    now: T0,
    sent: [], draws: [], ends: [],
    room: { joined: true, roomId: 'room-game', peers: [{ fp: other, nick: '阿满' }] }
  };
  const svc = new GameService({
    clock: () => box.now,
    getSelf: () => ({ fp: self, nick: self === A ? '小星' : '阿满' }),
    getRoom: () => box.room,
    send: (p, to) => { box.sent.push({ p: p, to: to }); return true; },
    sendDraw: (p, to) => { box.draws.push({ p: p, to: to }); return true; },
    onEnd: (info) => box.ends.push(info),
    log: () => {}
  });
  svc.dispose();
  return { box, svc };
}

/* 用假总线把两端接起来；send 里直接喂给对方，模拟零延迟同房。 */
function link(a, b) {
  a.svc.send = (p, to) => { if (!to || to === B) b.svc.onRemote(p, A); a.box.sent.push(p); return true; };
  b.svc.send = (p, to) => { if (!to || to === A) a.svc.onRemote(p, B); b.box.sent.push(p); return true; };
  a.svc.sendDraw = (p, to) => { if (!to || to === B) b.svc.onStroke(p, A); return true; };
  b.svc.sendDraw = (p, to) => { if (!to || to === A) a.svc.onStroke(p, B); return true; };
}

function start(kind) {
  const a = rig(A, B);
  const b = rig(B, A);
  link(a, b);
  assert.equal(a.svc.inviteGame(kind).ok, true);
  const invite = b.svc.status(0).invite;
  assert.ok(invite, '客机要收到邀请');
  assert.equal(b.svc.acceptInvite(invite.gid).ok, true);
  assert.ok(a.svc.session, '房主要开局');
  assert.ok(b.svc.session, '客机要接管 state');
  return { a, b };
}

test('邀请 → 接受 → 五子棋开局，双方玩家表一致', () => {
  const { a, b } = start('gomoku');
  assert.equal(a.svc.session.kind, 'gomoku');
  assert.equal(a.svc.status().view.players.length, 2);
  assert.equal(b.svc.status().view.players.length, 2);
  assert.equal(b.svc.status().view.isHost, false);
  assert.equal(typeof b.svc.status().view.state.board, 'string');
});

test('五子棋：房主落子同步给客机；客机非法落子不改变棋盘', () => {
  const { a, b } = start('gomoku');
  assert.equal(a.svc.input('gomoku-move', { x: 7, y: 7 }).ok, true);
  let st = b.svc.status().view.state;
  assert.equal(st.turn, 2);
  assert.equal(st.seq, 1);

  // 轮到白（B），B 落在同一格 → host 拒绝
  b.svc.input('gomoku-move', { x: 7, y: 7 });
  st = a.svc.status().view.state;
  assert.equal(st.seq, 1, '占用格不能落子');
  assert.equal(st.turn, 2);
});

test('五子棋：连成五子后双方都进入结束态', () => {
  const { a, b } = start('gomoku');
  for (let i = 0; i < 4; i++) {
    a.svc.input('gomoku-move', { x: i, y: 0 });
    b.svc.input('gomoku-move', { x: i, y: 1 });
  }
  a.svc.input('gomoku-move', { x: 4, y: 0 });
  assert.equal(a.svc.session.phase, 'done');
  assert.equal(a.svc.status().view.state.winner, 1);
  assert.equal(b.svc.session.phase, 'done');
  assert.equal(b.svc.status().view.state.winner, 1);
});

test('猜拳：双方出拳 → host 判胜 → 客机收到结果', () => {
  const { a, b } = start('rps');
  assert.equal(a.svc.input('rps-choice', { choice: 3 }).ok, true);
  assert.equal(b.svc.input('rps-choice', { choice: 2 }).ok, true);
  const st = b.svc.status().view.state;
  assert.equal(st.phase, 'result');
  assert.equal(st.result.winner, A);
  assert.equal(st.result.a, 3);
  assert.equal(st.result.b, 2);
});

test('猜拳：承诺阶段不泄露手势', () => {
  const { a } = start('rps');
  a.svc.input('rps-choice', { choice: 3 });
  const st = a.svc.status().view.state;
  assert.equal(st.phase, 'commit');
  assert.deepEqual(st.choices, undefined);
  assert.equal(st.reveals && Object.keys(st.reveals).length, 0);
});

test('画猜：房主先画，私有候选只在本机；客机猜中后结算', () => {
  const { a, b } = start('draw');
  const va = a.svc.status().view;
  assert.equal(va.state.phase, 'pick');
  assert.equal(va.private.choices.length, 3);
  assert.equal(b.svc.status().view.private, null, '猜的人不能拿到候选词');

  a.svc.input('draw-pick', { index: 0 });
  const word = a.svc.status().view.private.word;
  assert.ok(word, '画的人要看到自己的词');
  assert.equal(b.svc.status().view.state.phase, 'draw');
  assert.equal(b.svc.status().view.private, null);
  assert.equal(b.svc.status().view.state.answer, '');

  const r = b.svc.input('draw-guess', { text: word });
  assert.equal(r.ok, true);
  const end = b.svc.status().view.state;
  assert.equal(end.phase, 'result');
  assert.equal(end.answer, word);
  assert.ok(end.scores[B] > 100, '猜对要按剩余时间给分');
});

test('画猜：笔迹只认当前画的人，清屏由画的人广播', () => {
  const { a, b } = start('draw');
  a.svc.input('draw-pick', { index: 0 });
  const r = a.svc.strokeLocal({ op: 'add', sid: 's1', c: 1, w: 2, pts: [[10, 10], [20, 20]] });
  assert.equal(r.ok, true);
  let bs = b.svc.status(0);
  assert.equal(bs.strokes.length >= 1, true, '客机要收到笔迹');
  assert.equal(bs.strokes.filter((e) => e.op === 'add').length, 1);

  assert.equal(b.svc.strokeLocal({ op: 'add', sid: 'x', pts: [[1, 1]] }).reason, 'not-drawer');
  const bad = b.svc.onStroke({ gid: a.svc.session.gid, op: 'add', sid: 'hack', pts: [[1, 1]] }, B);
  assert.equal(bad.ok, false, '非画者发笔迹要被拒');

  a.svc.strokeLocal({ op: 'clear' });
  bs = b.svc.status(bs.strokeSeq);
  assert.ok(bs.strokes.some((e) => e.op === 'clear'));
});

test('非 host 伪造 state 会被拒', () => {
  const { a, b } = start('gomoku');
  const fake = {
    s: 'state', gid: b.svc.session.gid, kind: 'gomoku', host: B,
    phase: 'playing', round: 1, rounds: 1, rev: 99,
    players: [[B, '阿满'], [A, '小星']],
    state: { board: 'x', turn: 1, seq: 0, last: [-1, -1], winner: 0, reason: '', deadline: 0, colors: {} },
    at: T0
  };
  /* B 自己是发送方：自发包在权威检查之前就被挡掉 */
  assert.equal(b.svc.onRemote(fake, B).reason, 'self');
  assert.equal(a.svc.onRemote(fake, B).ok, false);
});

test('离开游戏：房主结束，客机也收起', () => {
  const { a, b } = start('gomoku');
  assert.equal(a.svc.input('leave').ok, true);
  assert.equal(a.svc.session, null);
  assert.equal(b.svc.session, null);
  assert.equal(b.svc.status().view.active, false);
});

test('画猜：房间里的第三个人可以中途加入', () => {
  const C = 'C'.repeat(22);
  const a = rig(A, B);
  const b = rig(B, A);
  const c = rig(C, A);
  a.box.room.peers = [{ fp: B, nick: '阿满' }, { fp: C, nick: '豆豆' }];
  b.box.room.peers = [{ fp: A, nick: '小星' }, { fp: C, nick: '豆豆' }];
  c.box.room.peers = [{ fp: A, nick: '小星' }, { fp: B, nick: '阿满' }];
  const nodes = [{ s: a.svc, fp: A }, { s: b.svc, fp: B }, { s: c.svc, fp: C }];
  for (const n of nodes) {
    n.s.send = (p, to) => {
      for (const m of nodes) if (m !== n && (!to || to === m.fp)) m.s.onRemote(p, n.fp);
      return true;
    };
    n.s.sendDraw = (p, to) => {
      for (const m of nodes) if (m !== n && (!to || to === m.fp)) m.s.onStroke(p, n.fp);
      return true;
    };
  }
  assert.equal(a.svc.inviteGame('draw').ok, true);
  assert.equal(b.svc.acceptInvite(b.svc.status(0).invite.gid).ok, true);
  assert.ok(c.svc.session, '第三个人应当能看到这局');
  assert.equal(c.svc.status().view.isPlayer, false, '默认只是观战');

  assert.equal(c.svc.joinGame().ok, true);
  assert.equal(c.svc.status().view.isPlayer, true, '加入后进入玩家表');
  assert.equal(a.svc.status().view.players.length, 3);
  assert.equal(a.svc.status().view.state.total, 6, '3 人 × 每人 2 次');
  assert.equal(a.svc.status().view.rounds, 6);
});

/* ---------------- M3 深化：快照、离场、观战、猜错 ---------------- */

function bus3(nodes) {
  for (const n of nodes) {
    n.svc.send = (p, to) => {
      for (const m of nodes) {
        if (m === n) continue;
        if (to && to !== m.svc.self().fp) continue;
        m.svc.onRemote(p, n.svc.self().fp);
      }
      n.box.sent.push(p);
      return true;
    };
    n.svc.sendDraw = (p, to) => {
      for (const m of nodes) {
        if (m === n) continue;
        if (to && to !== m.svc.self().fp) continue;
        m.svc.onStroke(p, n.svc.self().fp);
      }
      return true;
    };
  }
}

function drawStart() {
  const { a, b } = start('draw');
  assert.equal(a.svc.input('draw-pick', { index: 0 }).ok, true);
  return { a, b };
}

test('画猜中途加入：房主补发笔迹快照，新玩家能拼回画布', () => {
  const { a, b } = drawStart();
  a.svc.strokeLocal({ op: 'add', sid: 's1', c: 1, w: 2, pts: [[100, 100], [200, 200]] });
  a.svc.strokeLocal({ op: 'add', sid: 's2', c: 2, w: 3, pts: [[300, 300]] });

  const C = 'C'.repeat(22);
  const c = rig(C, A);
  c.box.room.peers = [{ fp: A, nick: '小星' }, { fp: B, nick: '阿满' }];
  a.box.room.peers = [{ fp: B, nick: '阿满' }, { fp: C, nick: '豆豆' }];
  b.box.room.peers = [{ fp: A, nick: '小星' }, { fp: C, nick: '豆豆' }];
  bus3([a, b, c]);

  a.svc._broadcast(true);
  assert.ok(c.svc.session, '第三人应看到这局');
  assert.equal(c.svc.joinGame().ok, true);
  assert.equal(a.svc.session.players.length, 3);

  for (let i = 0; i < 10; i++) a.svc._pumpSnapshot(a.box.now);
  const st = c.svc.status(0);
  assert.ok(st.snapshot && st.snapshot.length === 2, '快照应有两条笔画');
  assert.deepEqual(st.snapshot[0].pts, [[100, 100], [200, 200]]);
  assert.equal(c.svc.strokeSeq, 1, '快照结束会推进一次序号，触发全量重绘');
});

test('猜的人离开：整局继续；只剩一个人时才结束', () => {
  const { a, b } = drawStart();
  const C = 'C'.repeat(22);
  const c = rig(C, A);
  c.box.room.peers = [{ fp: A, nick: '小星' }, { fp: B, nick: '阿满' }];
  a.box.room.peers = [{ fp: B, nick: '阿满' }, { fp: C, nick: '豆豆' }];
  b.box.room.peers = [{ fp: A, nick: '小星' }, { fp: C, nick: '豆豆' }];
  bus3([a, b, c]);
  a.svc._broadcast(true);
  c.svc.joinGame();
  assert.equal(a.svc.session.players.length, 3);

  b.svc.leaveGame();
  assert.equal(a.svc.session.players.length, 2);
  assert.equal(a.svc.session.phase, 'playing', '不能因为一个人走就结束整局');
  assert.equal(a.svc.game.phase, 'draw', '画的人还在，本轮继续');
  assert.equal(a.box.ends.length, 0);

  c.svc.leaveGame();
  assert.equal(a.svc.session.phase, 'done');
  assert.equal(a.box.ends.length, 1);
});

test('猜错的内容广播给所有人，正确答案不泄漏', () => {
  const { a, b } = drawStart();
  const word = a.svc.game.word;
  b.svc.input('draw-guess', { text: word + 'x' });
  const g1 = a.svc.status().view.guesses;
  const g2 = b.svc.status().view.guesses;
  assert.equal(g1.length, 1);
  assert.equal(g1[0].text, word + 'x');
  assert.equal(g2.length, 1);
  assert.equal(g2[0].fp, B);
  assert.ok(!JSON.stringify(a.svc.status().view.state).includes('"word"'), '公开状态里不能有答案');
});

test('观战人数：房间里不参与的人只读', () => {
  const { a, b } = start('draw');
  const C = 'C'.repeat(22);
  const c = rig(C, A);
  c.box.room.peers = [{ fp: A, nick: '小星' }, { fp: B, nick: '阿满' }];
  a.box.room.peers = [{ fp: B, nick: '阿满' }, { fp: C, nick: '豆豆' }];
  b.box.room.peers = [{ fp: A, nick: '小星' }, { fp: C, nick: '豆豆' }];
  bus3([a, b, c]);
  a.svc._broadcast(true);
  assert.equal(a.svc.status().view.spectators, 1, 'C 在房间里但还没入座');
  c.svc.joinGame();
  assert.equal(a.svc.status().view.spectators, 0, '入座后不再是观战');
});

test('玩家掉线 90 秒：画猜只作废当前轮，不结束整局', () => {
  const { a, b } = drawStart();
  const C = 'C'.repeat(22);
  const c = rig(C, A);
  c.box.room.peers = [{ fp: A, nick: '小星' }, { fp: B, nick: '阿满' }];
  a.box.room.peers = [{ fp: B, nick: '阿满' }, { fp: C, nick: '豆豆' }];
  b.box.room.peers = [{ fp: A, nick: '小星' }, { fp: C, nick: '豆豆' }];
  bus3([a, b, c]);
  a.svc._broadcast(true);
  c.svc.joinGame();
  assert.equal(a.svc.session.players.length, 3);

  /* 30 秒还在保留席位 */
  a.box.room.peers = [{ fp: C, nick: '豆豆' }];
  a.box.now = T0 + 30 * 1000;
  a.svc.tick();
  assert.equal(a.svc.session.players.length, 3, '90 秒内保留席位');

  /* 超过 90 秒，B 被移出，局还在 */
  a.box.now = T0 + 125 * 1000;
  a.svc.tick();
  assert.equal(a.svc.session.players.length, 2);
  assert.equal(a.svc.session.phase, 'playing');
  assert.equal(a.box.ends.length, 0);
});
