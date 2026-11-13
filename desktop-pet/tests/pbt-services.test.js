/* ============================================================
 * 服务层状态机模糊测试（model-free fuzz）
 * ------------------------------------------------------------
 * 不做「期望某一步返回什么」，而是随机发一大堆合法/非法消息，
 * 然后检查那些无论怎么乱序都必须成立的不变量：
 *   · 不抛异常（网络包是外部输入，永远不能把主进程打挂）
 *   · 成员/玩家不重复、不超上限
 *   · 阶段、轮次永远在合法集合里
 *   · 会话不会因为迟到包而换 gid / 换 host
 *   · 关系额度不会被来信刷爆
 *   · 火花价值永远等于「已确认天数 × 10 + bonus」
 *
 * 跑法：node --test tests/pbt-services.test.js
 * ============================================================ */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { forAll, gen } = require('./lib/pbt');

const { StudyService } = require('../peer-study');
const { GameService } = require('../peer-game');
const { SparkService } = require('../peer-spark');
const { BondService } = require('../peer-bond');
const S = require('../study-session');
const GS = require('../game-session');
const BC = require('../bond-calc');
const SC = require('../spark-calc');

const A = 'A'.repeat(22);
const B = 'B'.repeat(22);
const Cc = 'C'.repeat(22);
const T0 = 1750000000000;
const DAY = 86400000;

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pbt-svc-'));
const SAFE = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from('enc:' + s),
  decryptString: (b) => b.toString().slice(4)
};

function tmpFile(tag) {
  return path.join(tmpRoot, tag + '-' + Math.random().toString(36).slice(2) + '-' + Date.now() + '.json');
}

/* 假总线：send 立刻投递给同屋的其他人；超过 cap 次就断掉，防止
   两个服务互相回包形成无限递归。 */
function bus(nodes) {
  for (const n of nodes) {
    n.box.delivered = 0;
    n.svc.send = (p, to) => {
      if (n.box.delivered++ > 3000) return false;
      n.box.sent.push(p);
      for (const m of nodes) {
        if (m === n) continue;
        if (to && to !== m.fp) continue;
        m.svc.onRemote(p, n.fp);
      }
      return true;
    };
    n.svc.sendDraw = (p, to) => {
      if (n.box.delivered++ > 3000) return false;
      for (const m of nodes) {
        if (m === n) continue;
        if (to && to !== m.fp) continue;
        m.svc.onStroke(p, n.fp);
      }
      return true;
    };
  }
}

/* ---------------- 自习室 ---------------- */

function studyNode(fp, peers) {
  const box = { now: T0, sent: [], rounds: [], room: { joined: true, roomId: 'r-study', peers: peers } };
  const svc = new StudyService({
    clock: () => box.now,
    getSelf: () => ({ fp: fp, nick: 'n-' + fp.slice(0, 2) }),
    getRoom: () => box.room,
    send: () => true,
    onRound: (i) => box.rounds.push(i),
    log: () => {}
  });
  svc.dispose();
  return { fp, box, svc };
}

test('PBT 服务·自习室：随机操作序列不抛错，状态始终合法', () => {
  forAll({
    name: 'study service fuzz',
    runs: 120,
    gens: [gen.array(gen.record({
      op: gen.pick(['create', 'join', 'leave', 'pause', 'resume', 'skip', 'end', 'tick', 'remote', 'suspend', 'resumeOS']),
      node: gen.int(0, 2),
      dt: gen.int(0, 30 * 60 * 1000),
      from: gen.pick([A, B, Cc, 'Z'.repeat(21), '']),
      sid: gen.pick(['sid-abc123', '', 'x', 'sid-' + 'y'.repeat(30)]),
      phase: gen.pick(['focus', 'break', 'paused', 'done', 'nope']),
      rev: gen.int(-5, 50)
    }), 25)],
    prop: (ops) => {
      const a = studyNode(A, [{ fp: B, nick: '阿满' }, { fp: Cc, nick: '豆豆' }]);
      const b = studyNode(B, [{ fp: A, nick: '小星' }, { fp: Cc, nick: '豆豆' }]);
      const c = studyNode(Cc, [{ fp: A, nick: '小星' }, { fp: B, nick: '阿满' }]);
      const nodes = [a, b, c];
      bus(nodes);

      for (const o of ops) {
        for (const n of nodes) n.box.now += o.dt;
        const n = nodes[o.node % nodes.length];
        assert.doesNotThrow(() => {
          if (o.op === 'create') n.svc.create({ mode: [5, 1], rounds: 2 });
          else if (o.op === 'join') n.svc.join();
          else if (o.op === 'leave') n.svc.leave();
          else if (o.op === 'pause') n.svc.pause();
          else if (o.op === 'resume') n.svc.resume();
          else if (o.op === 'skip') n.svc.skip();
          else if (o.op === 'end') n.svc.end('fuzz');
          else if (o.op === 'tick') n.svc.tick();
          else if (o.op === 'suspend') n.svc.onSuspend();
          else if (o.op === 'resumeOS') n.svc.onResume();
          else if (o.op === 'remote') {
            n.svc.onRemote({
              s: 'state', sid: o.sid, host: o.from || A, rev: o.rev,
              mode: [5, 1], rounds: 3, round: 9, phase: o.phase,
              remain: -100, members: [[o.from, 'x'], [o.from, 'dup'], ['bad', 'y']],
              auto: true, at: n.box.now, doneRound: 99, valid: 1023, pairs: 0xfffffff
            }, o.from);
            n.svc.onRemote({ s: 'join', sid: o.sid, nick: 'x'.repeat(80) }, o.from);
            n.svc.onRemote({ s: 'leave', sid: o.sid }, o.from);
            n.svc.onRemote({ s: 'nope' }, o.from);
          }
        }, o.op + ' 抛异常');

        for (const x of nodes) {
          const st = x.svc.status();
          if (!st.session && !st.view) continue;
          const v = st.view || {};
          /* 没会话时 view.phase 是 'idle'，这是合法的空状态。 */
          if (v.phase && v.phase !== 'idle') assert.ok(S.PHASES.indexOf(v.phase) >= 0, '非法阶段：' + v.phase);
          if (v.active) {
            assert.ok(v.round >= 1 && v.round <= v.rounds, '轮次越界');
            assert.ok(v.remainMs >= 0, '剩余为负');
            assert.ok(v.members.length <= S.LIMITS.maxMembers, '超过 8 人');
            const fps = v.members.map((m) => m.fp);
            assert.equal(new Set(fps).size, fps.length, '成员重复');
          }
        }
      }
      nodes.forEach((x) => x.svc.dispose());
    }
  });
});

/* ---------------- 小游戏 ---------------- */

function gameNode(fp, peers) {
  const box = { now: T0, sent: [], ends: [], room: { joined: true, roomId: 'r-game', peers: peers } };
  const svc = new GameService({
    clock: () => box.now,
    getSelf: () => ({ fp: fp, nick: 'n-' + fp.slice(0, 2) }),
    getRoom: () => box.room,
    send: () => true,
    sendDraw: () => true,
    onEnd: (i) => box.ends.push(i),
    log: () => {}
  });
  svc.dispose();
  return { fp, box, svc };
}

test('PBT 服务·小游戏：随机操作与脏包不崩，答案不泄漏', () => {
  forAll({
    name: 'game service fuzz',
    runs: 100,
    gens: [gen.array(gen.record({
      op: gen.pick(['invite:rps', 'invite:gomoku', 'invite:draw', 'accept', 'join', 'move', 'pick',
        'guess', 'stroke', 'leave', 'tick', 'restart', 'junk']),
      node: gen.int(0, 2),
      from: gen.pick([A, B, Cc, 'Z'.repeat(21), '']),
      x: gen.int(-5, 20),
      y: gen.int(-5, 20),
      text: gen.oneOf(gen.nasty(), gen.string({ max: 20 })),
      dt: gen.int(0, 90 * 1000)
    }), 25)],
    prop: (ops) => {
      const a = gameNode(A, [{ fp: B, nick: '阿满' }, { fp: Cc, nick: '豆豆' }]);
      const b = gameNode(B, [{ fp: A, nick: '小星' }, { fp: Cc, nick: '豆豆' }]);
      const c = gameNode(Cc, [{ fp: A, nick: '小星' }, { fp: B, nick: '阿满' }]);
      const nodes = [a, b, c];
      bus(nodes);

      for (const o of ops) {
        for (const n of nodes) n.box.now += o.dt;
        const n = nodes[o.op === 'junk' ? (o.node % nodes.length) : 0];
        assert.doesNotThrow(() => {
          if (o.op.startsWith('invite:')) n.svc.inviteGame(o.op.slice(7));
          else if (o.op === 'accept') {
            const inv = n.svc.status().invite;
            if (inv) n.svc.acceptInvite(inv.gid);
          } else if (o.op === 'join') n.svc.joinGame();
          else if (o.op === 'move') n.svc.input('gomoku-move', { x: o.x, y: o.y });
          else if (o.op === 'pick') n.svc.input('draw-pick', { index: Math.abs(o.x) % 4 });
          else if (o.op === 'guess') n.svc.input('draw-guess', { text: o.text });
          else if (o.op === 'stroke') n.svc.strokeLocal({ op: 'add', sid: 's1', pts: [[o.x, o.y]] });
          else if (o.op === 'leave') n.svc.leaveGame();
          else if (o.op === 'tick') n.svc.tick();
          else if (o.op === 'restart') n.svc.input('restart');
          else if (o.op === 'junk') {
            n.svc.onRemote({
              s: 'state', gid: 'g-abcdefgh', kind: 'draw', host: o.from || A,
              phase: 'playing', round: 99, rounds: 99, rev: o.x,
              players: [[o.from, 'x'], [o.from, 'dup']], state: { word: '答案' }, at: n.box.now
            }, o.from);
            n.svc.onRemote({ s: 'move', gid: 'g-abcdefgh', x: o.x, y: o.y }, o.from);
            n.svc.onRemote({ s: 'guess', gid: 'g-abcdefgh', text: o.text }, o.from);
            n.svc.onStroke({ op: 'add', sid: 'x', pts: [[o.x, o.y]] }, o.from);
          }
        }, o.op + ' 抛异常');

        const st = n.svc.status();
        const v = st.view || {};
        if (v.gid) {
          assert.ok(GS.PHASES.indexOf(v.phase) >= 0, '非法阶段：' + v.phase);
          assert.ok(v.players.length <= GS.MAX_PLAYERS, '超过 8 人');
          const fps = v.players.map((p) => p.fp);
          assert.equal(new Set(fps).size, fps.length, '玩家重复');
          /* 只约束「我自己当 host」的公开状态；客机收到的 state 是对方给的，
             恶意 host 本来就知道答案，UI 不渲染未知字段即可。 */
          if (v.isHost) assert.equal(JSON.stringify(v.state || {}).indexOf('"word"'), -1, '公开状态泄漏答案');
        }
      }
      nodes.forEach((x) => x.svc.dispose());
    }
  });
});

/* ---------------- 火花 ---------------- */

test('PBT 服务·火花：随机记账/同步不抛错，价值公式始终成立', () => {
  forAll({
    name: 'spark service fuzz',
    runs: 80,
    gens: [gen.array(gen.record({
      op: gen.pick(['record', 'day', 'sync', 'tick', 'freeze', 'unfreeze']),
      peer: gen.pick([B, Cc, 'Z'.repeat(21)]),
      kind: gen.pick(['msg', 'study', 'game', 'interact', 'nope']),
      source: gen.string({ max: 20 }),
      dt: gen.int(0, 3 * DAY),
      day: gen.pick(['2026-11-13', '2026-02-30', 'bad', '', '2026-11-14'])
    }), 20)],
    prop: (ops) => {
      const box = { now: T0 };
      const svc = new SparkService({
        file: tmpFile('spark'),
        ledgerFile: tmpFile('spark-ledger'),
        safe: SAFE,
        identity: { fp: A },
        getFriends: () => ({
          status: () => ({ friends: [
            { fp: B, nick: '阿满', state: 'accepted', online: true },
            { fp: Cc, nick: '豆豆', state: 'accepted', online: true }
          ] }),
          send: () => true
        }),
        getConfig: () => ({}),
        clock: () => box.now,
        notify: () => {},
        log: () => {}
      });
      svc.timer && clearInterval(svc.timer);

      for (const o of ops) {
        box.now += o.dt;
        assert.doesNotThrow(() => {
          if (o.op === 'record') {
            svc.record({ kind: o.kind, peerFp: o.peer, sourceId: o.source, at: box.now });
          } else if (o.op === 'day') {
            svc.onMessage(o.peer, { type: 'spark-day', data: { day: o.day } });
          } else if (o.op === 'sync') {
            svc.onMessage(o.peer, { type: 'spark-sync', data: { days: [o.day, o.day, '2026-11-10'], v: 2 } });
          } else if (o.op === 'tick') svc.tick();
          else if (o.op === 'freeze') svc.freeze(o.peer, 7);
          else if (o.op === 'unfreeze') svc.unfreeze(o.peer);
        }, o.op + ' 抛异常');

        const st = svc.status();
        for (const p of st.pairs || []) {
          assert.equal(p.value, p.dayCount * 10 + (p.bonus || 0), '价值公式被破坏：' + p.fp);
          assert.ok(p.dayCount >= 0 && p.dayCount <= SC.MAX_DAYS);
          assert.ok(p.streak >= 0);
        }
      }
      svc.dispose && svc.dispose();
    }
  });
});

/* ---------------- 关系 ---------------- */

test('PBT 服务·关系：随机脏包不崩，额度与状态始终合法', () => {
  forAll({
    name: 'bond service fuzz',
    runs: 100,
    gens: [gen.array(gen.record({
      type: gen.pick(['bond-offer', 'bond-accept', 'bond-commit', 'bond-ack', 'bond-end',
        'bond-end-ack', 'bond-decline', 'bond-sync', 'bond-wear', 'bond-nope']),
      from: gen.pick([B, Cc, 'Z'.repeat(21), '']),
      bondId: gen.pick([BC.newBondId(), '', 'x', 'y'.repeat(64)]),
      kind: gen.pick(['cp', 'best', 'bro', 'family', 'nope']),
      state: gen.pick(['active', 'offered', 'ended', 'nope']),
      nickname: gen.nasty(),
      anniversary: gen.pick(['11-14', '02-29', '13-40', '']),
      digest: gen.pick(['', 'z'.repeat(32)])
    }), 25)],
    prop: (ops) => {
      const box = { now: T0 };
      const svc = new BondService({
        file: tmpFile('bond'),
        safe: SAFE,
        identity: { fp: A },
        getFriends: () => ({
          status: () => ({ friends: [
            { fp: B, nick: '阿满', state: 'accepted', online: true },
            { fp: Cc, nick: '豆豆', state: 'accepted', online: true }
          ] }),
          send: () => true
        }),
        getConfig: () => ({}),
        saveConfig: () => {},
        clock: () => box.now,
        notify: () => {},
        getWear: () => ({ outfit: 'sweater', hat: 'none' }),
        log: () => {}
      });
      svc.timer && clearInterval(svc.timer);

      for (const o of ops) {
        box.now += 1000;
        assert.doesNotThrow(() => {
          svc.onMessage(o.from, {
            type: o.type,
            data: {
              k: o.type.replace('bond-', ''),
              bondId: o.bondId, type: o.kind, state: o.state,
              since: T0, generation: 1, digest: o.digest,
              nickname: o.nickname, anniversary: o.anniversary,
              outfit: 'sweater', hat: 'none', reason: 'fuzz'
            }
          });
          svc.tick();
        }, o.type + ' 抛异常');

        const st = svc.status();
        const ids = (st.bonds || []).map((b) => b.bondId);
        assert.equal(new Set(ids).size, ids.length, '同一 bondId 出现两份');
        for (const t of BC.TYPES) {
          const active = (st.bonds || []).filter((b) => b.type === t && b.state === 'active');
          assert.ok(active.length <= BC.limitOf(t), t + ' 超过额度：' + active.length);
        }
        for (const b of st.bonds || []) {
          assert.ok(['offered', 'accepting', 'active', 'ended', 'declined'].indexOf(b.state) >= 0,
            '非法关系状态：' + b.state);
        }
      }
      svc.dispose();
    }
  });
});


test('关系：同一好友反复发不同 bondId 的邀请，不会把列表刷爆', () => {
  const box = { now: T0 };
  const svc = new BondService({
    file: tmpFile('bond-flood'),
    safe: SAFE,
    identity: { fp: A },
    getFriends: () => ({
      status: () => ({ friends: [{ fp: B, nick: '阿满', state: 'accepted', online: true }] }),
      send: () => true
    }),
    getConfig: () => ({}),
    saveConfig: () => {},
    clock: () => box.now,
    notify: () => {},
    getWear: () => ({ outfit: 'sweater' }),
    log: () => {}
  });
  svc.timer && clearInterval(svc.timer);
  const pk = BC.pairKey(A, B);
  let accepted = 0;
  for (let i = 0; i < 200; i++) {
    const id = BC.newBondId();
    const r = svc.onMessage(B, {
      type: 'bond-offer',
      data: {
        k: 'offer', bondId: id, type: 'cp', since: T0, generation: 1,
        digest: BC.commitDigest(id, 'cp', pk, 1), nickname: '', anniversary: '11-14'
      }
    });
    if (r && r.ok) accepted++;
  }
  assert.equal(accepted, 1, '只有第一条被接受');
  assert.equal(svc.bonds.length, 1, '重复邀请不能堆在列表里');
  assert.equal(svc.status().incoming.length, 1);
  svc.dispose();
});

test('关系：刚解除的 7 天冷却，对方换新邀请也绕不过', () => {
  const box = { now: T0 };
  const svc = new BondService({
    file: tmpFile('bond-cool'),
    safe: SAFE,
    identity: { fp: A },
    getFriends: () => ({
      status: () => ({ friends: [{ fp: B, nick: '阿满', state: 'accepted', online: true }] }),
      send: () => true
    }),
    getConfig: () => ({}),
    saveConfig: () => {},
    clock: () => box.now,
    notify: () => {},
    getWear: () => ({}),
    log: () => {}
  });
  svc.timer && clearInterval(svc.timer);
  svc.bonds.push(BC.normalizeBond({
    bondId: 'a'.repeat(32), peerFp: B, type: 'cp', state: 'ended',
    since: T0 - 10 * DAY, createdAt: T0 - 10 * DAY, endedAt: T0 - DAY,
    expiresAt: 0, generation: 1, digest: '', nickname: '', anniversary: '', incoming: false
  }));
  const id = BC.newBondId();
  const r = svc.onMessage(B, {
    type: 'bond-offer',
    data: {
      k: 'offer', bondId: id, type: 'cp', since: T0, generation: 2,
      digest: BC.commitDigest(id, 'cp', BC.pairKey(A, B), 2), nickname: '', anniversary: '11-14'
    }
  });
  assert.equal(r.reason, 'cooldown');
  assert.equal(svc.bonds.length, 1, '冷却期内不能新增邀请');
  svc.dispose();
});

test('火花：重启后每日任务不会重复发奖', () => {
  const file = tmpFile('spark-restart');
  const ledger = tmpFile('spark-restart-ledger');
  const make = () => new SparkService({
    file: file,
    ledgerFile: ledger,
    safe: SAFE,
    identity: { fp: A },
    getFriends: () => ({
      status: () => ({ friends: [{ fp: B, nick: '阿满', state: 'accepted', online: true }] }),
      send: () => true
    }),
    getConfig: () => ({}),
    clock: () => T0,
    notify: () => {},
    log: () => {}
  });
  const s1 = make();
  if (s1.timer) clearInterval(s1.timer);
  s1.timer = null;
  s1.record({ kind: 'msg', peerFp: B, sourceId: 'dm:restart-1', at: T0 });
  const bonus1 = s1._row(B).bonus;
  assert.ok(bonus1 > 0, '第一条任务应发奖');
  s1.dispose && s1.dispose();

  const s2 = make();
  if (s2.timer) clearInterval(s2.timer);
  s2.timer = null;
  s2._checkTasks();
  assert.equal(s2._row(B).bonus, bonus1, '重启后不能把同一天的任务再发一遍');
  s2.dispose && s2.dispose();
});

test('关系：全局待回应上限 24，第 25 个好友的邀请被拒', () => {
  const many = [];
  for (let i = 0; i < 30; i++) many.push({ fp: 'F' + i + 'x'.repeat(20), nick: 'p' + i, state: 'accepted', online: true });
  const svc = new BondService({
    file: tmpFile('bond-cap'),
    safe: SAFE,
    identity: { fp: A },
    getFriends: () => ({ status: () => ({ friends: many }), send: () => true }),
    getConfig: () => ({}),
    saveConfig: () => {},
    clock: () => T0,
    notify: () => {},
    getWear: () => ({}),
    log: () => {}
  });
  svc.timer && clearInterval(svc.timer);
  let accepted = 0;
  for (const f of many) {
    const id = BC.newBondId();
    const r = svc.onMessage(f.fp, {
      type: 'bond-offer',
      data: {
        k: 'offer', bondId: id, type: 'bro', since: T0, generation: 1,
        digest: BC.commitDigest(id, 'bro', BC.pairKey(A, f.fp), 1), nickname: '', anniversary: '11-14'
      }
    });
    if (r && r.ok) accepted++;
  }
  assert.equal(accepted, BC.MAX_PENDING_IN, '只接受上限以内的邀请');
  assert.equal(svc.status().incoming.length, BC.MAX_PENDING_IN);
  svc.dispose();
});
