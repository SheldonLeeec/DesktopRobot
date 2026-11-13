/* ============================================================
 * 纯逻辑属性测试（property-based）
 * ------------------------------------------------------------
 * 方法来自业界常用的四类性质：
 *   1. roundtrip  : decode(encode(x)) == x
 *   2. invariant  : 输出永远满足的不变量（范围/上限/单调）
 *   3. idempotence: f(f(x)) == f(x)
 *   4. oracle     : 与一份「慢但显然正确」的实现对照
 *
 * 输入是随机生成 + 固定种子的，失败会打印 seed 和收缩后的反例。
 * 跑法：node --test tests/pbt-core.test.js
 * 扩大探索：PBT_SEED=123 node --test tests/pbt-core.test.js
 * ============================================================ */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { forAll, gen } = require('./lib/pbt');

const S = require('../study-session');
const C = require('../draw-codec');
const SC = require('../spark-calc');
const BC = require('../bond-calc');
const GS = require('../game-session');
const RPS = require('../game-rps');
const GOMOKU = require('../game-gomoku');
const DRAW = require('../game-draw');
const P = require('../peer-proto');
const { InteractionLedger, pairKey } = require('../interaction-ledger');

const A = 'A'.repeat(22);
const B = 'B'.repeat(22);
const Cc = 'C'.repeat(22);
const T0 = 1750000000000;

/* ---------------- 生成器 ---------------- */

const fps = gen.pick([A, B, Cc, 'D'.repeat(22), 'x'.repeat(21)]);
const badFps = gen.oneOf(gen.nasty(), gen.string({ max: 30 }), () => '');
const validDay = () => {
  const base = Date.UTC(2020, 0, 1);
  return (r) => new Date(base + Math.floor(r() * 3000) * 86400000).toISOString().slice(0, 10);
};

function strokeGen() {
  return (r) => {
    const n = Math.floor(r() * 40);
    const pts = [];
    for (let i = 0; i < n; i++) pts.push([Math.floor(r() * 1400) - 200, Math.floor(r() * 1400) - 200]);
    return {
      sid: 's' + Math.floor(r() * 5) + '-' + Math.floor(r() * 1e6),
      fp: [A, B, Cc][Math.floor(r() * 3)],
      c: Math.floor(r() * 12),
      w: Math.floor(r() * 10),
      pts: pts
    };
  };
}

function membersGen(max) {
  return gen.array(gen.record({
    fp: fps,
    nick: gen.oneOf(gen.nasty(), gen.string({ max: 30 }))
  }), max == null ? 8 : max);
}

/* ============================================================
 * 1. 笔迹编解码
 * ============================================================ */

test('PBT 笔迹：q/point 永远是 0..1000 的整数', () => {
  forAll({
    name: 'q() 输出范围',
    gens: [gen.oneOf(gen.int(-1e9, 1e9), () => NaN, () => Infinity, () => -Infinity, () => -0)],
    prop: (v) => {
      const n = C.q(v);
      assert.equal(Number.isInteger(n), true, '不是整数：' + n);
      assert.ok(n >= 0 && n <= 1000, '越界：' + n);
    }
  });
});

test('PBT 笔迹：normalize 幂等且不超上限', () => {
  forAll({
    name: 'normalize 幂等',
    runs: 200,
    gens: [gen.array(strokeGen(), 30)],
    prop: (list) => {
      const one = C.normalize(list);
      const two = C.normalize(one);
      assert.deepEqual(two, one, '二次 normalize 改变了数据');
      assert.ok(one.length <= C.MAX_STROKES);
      for (const s of one) {
        assert.ok(s.pts.length <= C.MAX_POINTS_PER_STROKE);
        assert.ok(s.w >= 1 && s.w <= 8);
        assert.ok(s.c >= 0 && s.c <= 1000);
        for (const p of s.pts) assert.ok(p[0] >= 0 && p[0] <= 1000 && p[1] >= 0 && p[1] <= 1000);
      }
    }
  });
});

test('PBT 笔迹：分片后按序拼装 == normalize 的结果', () => {
  forAll({
    name: 'chunks → appendChunk roundtrip',
    runs: 150,
    gens: [gen.array(strokeGen(), 6), gen.int(1, 30)],
    prop: (list, cap) => {
      const want = C.normalize(list).filter((s) => s.pts.length);
      const parts = C.chunks(list, cap);
      let got = [];
      for (const part of parts) got = C.appendChunk(got, part);
      assert.equal(got.length, want.length, '笔画条数不一致');
      for (let i = 0; i < want.length; i++) {
        assert.deepEqual(got[i].pts, want[i].pts, '第 ' + i + ' 条笔画的点不一致');
        assert.equal(got[i].sid, want[i].sid);
      }
    }
  });
});

/* ============================================================
 * 2. 自习室
 * ============================================================ */

function sessionGen() {
  return (r) => {
    const sid = 'sid-' + Math.floor(r() * 1e9).toString(36);
    const members = [];
    const n = Math.floor(r() * 8);
    for (let i = 0; i < n; i++) {
      members.push(['M' + i + 'x'.repeat(20), 'p' + i]);
    }
    return S.create({
      sid: sid,
      hostFp: A,
      selfFp: r() < 0.5 ? A : B,
      mode: [1 + Math.floor(r() * 200), 1 + Math.floor(r() * 40)],
      rounds: 1 + Math.floor(r() * 12),
      now: T0,
      members: members
    });
  };
}

test('PBT 自习室：view 永远给出合法的阶段/轮次/剩余时间', () => {
  forAll({
    name: 'study view invariants',
    runs: 250,
    gens: [sessionGen(), gen.int(0, 4 * 3600 * 1000)],
    prop: (s, delta) => {
      assert.ok(s, 'create 返回 null');
      const v = S.view(s, T0 + delta);
      assert.ok(S.PHASES.indexOf(v.phase) >= 0, '非法阶段：' + v.phase);
      assert.ok(v.round >= 1 && v.round <= v.rounds, '轮次越界');
      assert.ok(v.remainMs >= 0, '剩余时间为负');
      assert.ok(v.remainMs <= Math.max(s.mode.focus, s.mode.break) * S.MIN, '剩余时间超过一整轮');
      assert.ok(v.members.length <= S.LIMITS.maxMembers);
      assert.equal(typeof v.myValid, 'boolean');
    }
  });
});

test('PBT 自习室：暂停/恢复不改变剩余时间', () => {
  forAll({
    name: 'pause/resume 保持剩余',
    runs: 200,
    gens: [sessionGen(), gen.int(0, 25 * 60 * 1000)],
    prop: (s, elapsed) => {
      const now = T0 + elapsed;
      S.tick(s, now);
      if (s.phase !== S.FOCUS) return;
      const before = S.remaining(s, now);
      assert.equal(S.pause(s, now), true);
      const paused = S.remaining(s, now);
      assert.equal(paused, before, '暂停改变了剩余时间');
      S.resume(s, now + 5 * 60 * 1000);
      assert.equal(S.remaining(s, now + 5 * 60 * 1000), paused, '恢复改变了剩余时间');
    }
  });
});

test('PBT 自习室：focus 阶段时间只减不增', () => {
  forAll({
    name: 'tick 单调',
    runs: 150,
    gens: [sessionGen(), gen.array(gen.int(0, 60 * 1000), 8)],
    prop: (s, steps) => {
      let now = T0;
      let prev = S.remaining(s, now);
      for (const step of steps) {
        now += step;
        S.tick(s, now);
        if (s.phase !== S.FOCUS) break;
        const cur = S.remaining(s, now);
        assert.ok(cur <= prev + 1, '剩余时间变多了：' + prev + ' → ' + cur);
        prev = cur;
      }
    }
  });
});

test('PBT 自习室：成员增删后完成位图不会指向不存在的人', () => {
  forAll({
    name: 'validMask 位宽',
    runs: 200,
    gens: [sessionGen(), gen.array(gen.record({ fp: fps, op: gen.bool() }), 10)],
    prop: (s, ops) => {
      for (const o of ops) {
        if (o.op) S.addMember(s, o.fp, 'x', T0);
        else S.removeMember(s, o.fp);
        assert.ok(s.validMask < Math.pow(2, Math.max(1, s.members.length)),
          '位图 ' + s.validMask + ' 超过成员数 ' + s.members.length);
      }
      const w = S.sanitizeWire(S.toWire(s, T0 + 1000));
      assert.ok(w, '自己的 state 过不了自己的清洗');
      assert.ok(w.valid < Math.pow(2, w.members.length));
    }
  });
});

test('PBT 自习室：create 只接受合法 sid（否则广播会被对端整包丢弃）', () => {
  const bad = ['', 'x', 'a b', '<script>', 'x'.repeat(40), '中文id', null, 123];
  for (const sid of bad) {
    const s = S.create({ sid: sid, hostFp: A, mode: [25, 5], rounds: 1, now: T0 });
    assert.equal(s, null, '非法 sid 不该建出会话：' + JSON.stringify(sid));
  }
});

/* ============================================================
 * 3. 火花
 * ============================================================ */

test('PBT 火花：value = 已确认天数 × 10 + bonus，且等级随价值单调', () => {
  forAll({
    name: 'spark value',
    runs: 200,
    gens: [gen.array(validDay(), 30), gen.array(validDay(), 30), gen.int(0, 5000), validDay()],
    prop: (own, peer, bonus, today) => {
      const r = SC.emptyRecord();
      r.own = own;
      r.peer = peer;
      r.bonus = bonus;
      const sum = SC.summary(r, today);
      const confirmed = SC.confirmedDays(r, today).length;
      assert.equal(sum.dayCount, confirmed);
      assert.equal(sum.value, confirmed * 10 + bonus, '价值公式不成立');
      assert.equal(sum.level, SC.levelOf(sum.value).level);
      assert.ok(sum.streak >= 0 && sum.best >= sum.streak);
      assert.ok(sum.badge === '' || SC.BADGES.some((b) => b.key === sum.badge));
    }
  });
});

test('PBT 火花：日历永远是 N 天、按日递增、最后一天是今天', () => {
  forAll({
    name: 'spark calendar',
    runs: 150,
    gens: [gen.array(validDay(), 20), validDay(), gen.int(1, 60)],
    prop: (days, today, n) => {
      /* 收缩器可能把 today 缩成空串；这不是被测函数的输入域。 */
      if (!SC.validDay(today)) return;
      const r = SC.emptyRecord();
      r.own = days;
      r.peer = days;
      const cal = SC.calendar(r, today, n);
      assert.equal(cal.length, n);
      assert.equal(cal[cal.length - 1].day, today);
      for (let i = 1; i < cal.length; i++) {
        assert.equal(SC.diffDays(cal[i].day, cal[i - 1].day), 1, '日历断了');
      }
      for (const c of cal) {
        if (c.state === 'active' || c.state === 'protected') {
          assert.ok(SC.diffDays(c.day, today) <= 0, '未来日期被标成活跃');
        }
      }
    }
  });
});

test('PBT 火花：同步只会增加天数，不会删除', () => {
  forAll({
    name: 'mergeSync 单调',
    runs: 200,
    gens: [gen.array(validDay(), 20), gen.array(validDay(), 20), validDay()],
    prop: (base, incoming, today) => {
      const r = SC.emptyRecord();
      r.own = base;
      r.peer = base;
      const before = new Set(SC.confirmedDays(r, today));
      SC.mergeSync(r, { days: incoming }, today);
      const after = new Set(SC.confirmedDays(r, today));
      for (const d of before) assert.ok(after.has(d), '同步删掉了已有日期 ' + d);
    }
  });
});

test('PBT 火花：未来日期与非日期一律拒绝', () => {
  forAll({
    name: 'addPeer 拒绝未来',
    runs: 200,
    gens: [validDay(), gen.int(2, 4000)],
    prop: (today, ahead) => {
      const r = SC.emptyRecord();
      const future = SC.addDays(today, ahead);
      assert.equal(SC.addPeer(r, future, today).ok, false, '接受了未来日期 ' + future);
      assert.equal(SC.addPeer(r, '2026-02-30', today).ok, false, '接受了不存在的日期');
      assert.equal(SC.addPeer(r, today, today).ok, true, '今天应当接受');
    }
  });
});

test('PBT 火花：冻结日只补连续段，不增加火花值', () => {
  forAll({
    name: 'freeze invariant',
    runs: 150,
    gens: [validDay(), gen.int(1, 7), gen.int(1, 7)],
    prop: (start, freezeDays, later) => {
      const r = SC.emptyRecord();
      r.own = [start];
      r.peer = [start];
      SC.freeze(r, freezeDays, start);
      /* 只探到冻结结束那天：再往后本来就会自然断签，不属于冻结的职责 */
      const probe = SC.addDays(start, Math.max(1, Math.min(7, Math.round(freezeDays) || 1)));
      SC.settleFreeze(r, probe);
      const sum = SC.summary(r, probe);
      assert.equal(sum.value, 10, '冻结日不应增加价值');
      const n = Math.max(1, Math.min(7, Math.round(freezeDays) || 1));
      assert.equal(sum.streak, n, '冻结日没有接上连续段');
      for (const d of r.frozenDays) {
        assert.ok(d >= r.frozenFrom && d <= r.frozenUntil, '冻结日越界：' + d);
      }
    }
  });
});

/* ============================================================
 * 4. 关系
 * ============================================================ */

function bondWireGen() {
  const kinds = ['offer', 'accept', 'commit', 'ack', 'decline', 'end', 'end-ack', 'sync', 'wear', 'unknown'];
  return (r) => {
    const o = {
      k: kinds[Math.floor(r() * kinds.length)],
      bondId: [BC.newBondId(), '', 'x', '<script>', 'a'.repeat(64)][Math.floor(r() * 5)],
      type: ['cp', 'best', 'bro', 'family', 'nope', ''][Math.floor(r() * 6)],
      state: ['active', 'offered', 'accepting', 'ended', 'nope'][Math.floor(r() * 5)],
      since: [T0, 0, -1, NaN, Infinity, '2026-01-01'][Math.floor(r() * 6)],
      generation: [1, 0, -3, 1e9, NaN][Math.floor(r() * 5)],
      digest: [BC.commitDigest('b'.repeat(32), 'cp', BC.pairKey(A, B), 1), '', 'zz', null][Math.floor(r() * 4)],
      nickname: gen.nasty()(r),
      anniversary: ['11-14', '02-29', '13-40', '2-3', '', null][Math.floor(r() * 6)],
      outfit: gen.oneOf(gen.nasty(), () => 'none')(r),
      hat: gen.oneOf(gen.nasty(), () => 'none')(r),
      off: r() < 0.3,
      reason: gen.nasty()(r),
      days: gen.array(validDay(), 5)(r)
    };
    return o;
  };
}

test('PBT 关系：任意脏载荷都不会让清洗函数抛错，且二次清洗不变', () => {
  forAll({
    name: 'bond sanitizeWire 幂等',
    runs: 400,
    gens: [gen.oneOf(bondWireGen(), gen.json(3))],
    prop: (raw) => {
      let one;
      assert.doesNotThrow(() => { one = BC.sanitizeWire(raw, T0); });
      if (!one) return;
      if (one.type !== undefined) assert.ok(BC.TYPES.indexOf(one.type) >= 0, '清洗后类型非法：' + one.type);
      assert.ok(/^[\w-]{22,64}$/.test(one.bondId), '清洗后 bondId 非法：' + one.bondId);
      assert.equal(BC.graphemeCount(one.nickname || '') <= BC.MAX_NICK, true, '昵称超过 6 个字素');
      if (one.anniversary) assert.ok(/^\d{2}-\d{2}$/.test(one.anniversary), '纪念日格式不对：' + one.anniversary);
      const two = BC.sanitizeWire(one, T0);
      assert.deepEqual(two, one, '二次清洗改变了结果');
    }
  });
});

test('PBT 关系：摘要确定，且任一字段变化都会变', () => {
  forAll({
    name: 'commitDigest',
    runs: 200,
    gens: [gen.string({ max: 32 }), gen.pick(BC.TYPES), gen.string({ max: 30 }), gen.int(1, 9)],
    prop: (id, type, pk, gen2) => {
      const a = BC.commitDigest(id, type, pk, gen2);
      assert.equal(a, BC.commitDigest(id, type, pk, gen2), '同一输入摘要不一致');
      assert.ok(/^[0-9a-f]{32}$/.test(a), '摘要格式不对：' + a);
      const b = BC.commitDigest(id, type, pk, gen2 + 1);
      assert.notEqual(a, b, 'generation 变了摘要没变');
    }
  });
});

test('PBT 关系：纪念日倒计时永远在 0..366 天内', () => {
  forAll({
    name: 'nextAnniversary',
    runs: 300,
    gens: [gen.pick(['01-01', '02-28', '02-29', '03-01', '06-15', '12-31', '13-01', '00-00', 'aa-bb']), validDay()],
    prop: (md, today) => {
      const t = Date.parse(today + 'T12:00:00Z');
      const r = BC.nextAnniversary(md, t);
      if (!BC.sanitizeMonthDay(md)) {
        assert.equal(r, null, '非法月日应返回 null');
        return;
      }
      assert.ok(r, '合法日期返回 null');
      assert.ok(r.daysLeft >= 0 && r.daysLeft <= 366, '倒计时越界：' + r.daysLeft);
      assert.ok(/^\d{2}-\d{2}$/.test(r.md), '返回的月日不合法：' + r.md);
      assert.equal(r.isToday, r.daysLeft === 0);
    }
  });
});

test('PBT 关系：昵称清洗后永远不超过 6 个字素', () => {
  forAll({
    name: 'sanitizeNickname',
    runs: 300,
    gens: [gen.weirdString(40)],
    prop: (s) => {
      const out = BC.sanitizeNickname(s);
      assert.ok(BC.graphemeCount(out) <= BC.MAX_NICK, '超长：' + JSON.stringify(out));
      assert.equal(typeof out, 'string');
    }
  });
});

/* ============================================================
 * 5. 游戏规则
 * ============================================================ */

test('PBT 猜拳：判定与独立实现的石头剪刀布一致', () => {
  const beats = (a, b) => (a === 3 && b === 2) || (a === 2 && b === 1) || (a === 1 && b === 3);
  forAll({
    name: 'rps resolve oracle',
    runs: 100,
    gens: [gen.int(1, 3), gen.int(1, 3)],
    prop: (ca, cb) => {
      const s = RPS.create([A, B], T0);
      assert.equal(RPS.commit(s, A, RPS.hashChoice(ca, 'n1')), true);
      assert.equal(RPS.commit(s, B, RPS.hashChoice(cb, 'n2')), true);
      assert.equal(RPS.openReveal(s, T0), true);
      assert.equal(RPS.reveal(s, A, ca, 'n1', T0), true);
      assert.equal(RPS.reveal(s, B, cb, 'n2', T0), true);
      assert.equal(RPS.resolve(s, T0), true);
      const want = ca === cb ? 'draw' : (beats(ca, cb) ? A : B);
      assert.equal(s.result.winner, want, ca + ' vs ' + cb);
      assert.equal(s.wins[want] || 0, want === 'draw' ? 0 : 1);
    }
  });
});

test('PBT 猜拳：收齐承诺前不能揭晓，揭晓前不能结算', () => {
  forAll({
    name: 'rps 状态机',
    runs: 200,
    gens: [gen.int(1, 3), gen.bool()],
    prop: (c, order) => {
      const s = RPS.create([A, B], T0);
      const first = order ? A : B;
      const second = order ? B : A;
      RPS.commit(s, first, RPS.hashChoice(c, 'n1'));
      assert.equal(s.phase, 'commit');
      assert.equal(RPS.reveal(s, first, c, 'n1', T0), false, '只有一方承诺就能揭晓');
      assert.equal(RPS.resolve(s, T0), false, '没揭晓就结算');
      RPS.commit(s, second, RPS.hashChoice(c, 'n2'));
      assert.equal(RPS.openReveal(s, T0), true);
      assert.equal(RPS.resolve(s, T0), false, '只揭一半就结算');
    }
  });
});

test('PBT 五子棋：随机落子不覆盖、轮流、胜者一定有五连', () => {
  function five(board, x, y, color) {
    const N = 15;
    const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
    for (const [dx, dy] of dirs) {
      let n = 1;
      for (const sign of [1, -1]) {
        let cx = x + dx * sign;
        let cy = y + dy * sign;
        while (cx >= 0 && cx < N && cy >= 0 && cy < N && board[cy * N + cx] === color) {
          n++; cx += dx * sign; cy += dy * sign;
        }
      }
      if (n >= 5) return true;
    }
    return false;
  }

  forAll({
    name: 'gomoku invariants',
    runs: 80,
    gens: [gen.array(gen.record({ x: gen.int(0, 14), y: gen.int(0, 14) }), 80)],
    prop: (moves) => {
      const s = GOMOKU.create([A, B], T0);
      let placed = 0;
      for (const m of moves) {
        const fp = s.turn === 1 ? A : B;
        const color = GOMOKU.colorOf(s, fp);
        const before = s.board.slice();
        const r = GOMOKU.place(s, fp, m.x, m.y, T0);
        if (r.ok) {
          placed++;
          /* 落子后 turn 已经翻转，颜色必须用落子前查到的值。 */
          assert.equal(s.board[m.y * 15 + m.x], color, '落子颜色不对');
          assert.equal(s.board.filter((v, i) => v !== before[i]).length, 1, '一步改了多个格子');
          if (r.winner && r.winner !== 3) {
            assert.equal(five(s.board, m.x, m.y, r.winner), true, '宣布胜利但没有五连');
          }
        } else {
          assert.deepEqual(s.board, before, '被拒绝的落子改了棋盘');
        }
        if (s.winner) break;
      }
      assert.ok(s.board.filter(Boolean).length === placed, '棋子数与成功落子数不一致');
    }
  });
});

test('PBT 画猜：公开状态永远不含答案，猜错不计分', () => {
  forAll({
    name: 'draw no leak',
    runs: 120,
    gens: [gen.array(gen.pick(['猫', '狗', '兔子', '', '__proto__', '<b>x</b>', 'x'.repeat(60)]), 8)],
    prop: (guesses) => {
      const s = DRAW.create([{ fp: A, nick: '小星' }, { fp: B, nick: '阿满' }], T0);
      assert.ok(s);
      DRAW.pickWord(s, A, 0, T0);
      const word = s.word;
      const pub = DRAW.publicState(s, T0);
      const text = JSON.stringify(pub);
      assert.ok(text.indexOf(JSON.stringify(word).slice(1, -1)) < 0, '公开状态泄漏了答案');
      for (const g of guesses) {
        const scoreBefore = s.scores[B];
        DRAW.guess(s, B, g, T0);
        if (g !== word) assert.equal(s.scores[B], scoreBefore, '猜错还加分：' + g);
      }
    }
  });
});

/* ============================================================
 * 6. 协议 / 账本
 * ============================================================ */

function envGen() {
  return (r) => {
    const types = ['chat', 'img', 'voice', 'duo', 'effect', 'prank', 'friend', 'ack', 'ping', 'pong', 'bye', 'hello', 'ava', 'study', 'game', 'draw', 'nope', ''];
    return {
      v: [2, 1, 999][Math.floor(r() * 3)],
      type: types[Math.floor(r() * types.length)],
      roomEpoch: ['e1', '', 'x'.repeat(40)][Math.floor(r() * 3)],
      sessionId: ['s1', '', 'y'.repeat(40)][Math.floor(r() * 3)],
      seq: [0, 1, -1, 1e9, 1.5][Math.floor(r() * 5)],
      payload: gen.oneOf(gen.json(4), gen.nasty(), gen.string({ max: 60 }))(r)
    };
  };
}

test('PBT 协议：任意 JSON 都不会让 validateEnvelope 抛错', () => {
  forAll({
    name: 'validateEnvelope 不抛',
    runs: 500,
    gens: [gen.oneOf(envGen(), gen.json(4))],
    prop: (raw) => {
      let v;
      assert.doesNotThrow(() => { v = P.validateEnvelope(raw); });
      if (v.ok) {
        assert.ok(v.size > 0, '通过校验但大小为 0');
        assert.ok(P.TYPES.has(raw.type), '未知类型通过了校验');
      } else {
        assert.equal(typeof v.reason, 'string');
      }
    }
  });
});

test('PBT 协议：原型污染载荷不会污染全局对象', () => {
  forAll({
    name: 'prototype pollution',
    runs: 300,
    gens: [gen.json(4)],
    prop: (raw) => {
      delete Object.prototype.polluted;
      delete Object.prototype.admin;
      P.validateEnvelope({ v: 2, type: 'chat', roomEpoch: 'e', sessionId: 's', seq: 1, payload: raw });
      JSON.stringify(raw);
      assert.equal({}.polluted, undefined, 'Object.prototype 被污染');
      assert.equal({}.admin, undefined, 'Object.prototype 被污染');
    }
  });
});

test('PBT 账本：同一 eventId 只记一次，条数不超上限', () => {
  const dir = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'pbt-ledger-'));
  const SAFE = {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from('enc:' + s),
    decryptString: (b) => b.toString().slice(4)
  };
  forAll({
    name: 'ledger dedupe',
    runs: 100,
    gens: [gen.array(gen.int(0, 5), 40), gen.int(0, 1e9)],
    prop: (ids, at) => {
      const file = require('node:path').join(dir, 'l-' + Math.random().toString(36).slice(2) + '.json');
      const l = new InteractionLedger({ file: file, safe: SAFE, owner: A, max: 20 });
      for (const id of ids) {
        l.append({ kind: 'msg', pairKey: pairKey(A, B), sourceId: 's' + id, at: at });
      }
      const unique = new Set(ids).size;
      assert.equal(l.events.length, Math.min(unique, 20), '去重或上限失效');
      assert.equal(new Set(l.events.map((e) => e.eventId)).size, l.events.length, '出现重复 eventId');
    }
  });
});

/* ---------------- 补充：时钟回拨与位图重排 ---------------- */

test('PBT 自习室：时钟回拨不会让倒计时倒退', () => {
  const s = S.create({ sid: 'sid-clock-1', hostFp: A, selfFp: A, mode: [5, 1], rounds: 1, now: T0, members: [[B, 'x']] });
  S.tick(s, T0 + 4 * 60 * 1000);
  const before = S.remaining(s, T0 + 4 * 60 * 1000);
  assert.equal(before, 60 * 1000);
  S.tick(s, T0);
  assert.equal(S.remaining(s, T0), before, '时钟回拨后剩余时间不能变多');
  S.tick(s, T0 + 10 * 60 * 1000);
  assert.notEqual(s.phase, S.FOCUS, '时间追上后该结束就结束');
});

test('PBT 自习室：删掉中间成员后，完成位跟着人走而不是跟着下标', () => {
  forAll({
    name: 'mask realign',
    runs: 60,
    gens: [gen.int(2, 7), gen.int(0, 6)],
    prop: (n, drop) => {
      const members = [];
      for (let i = 0; i < n; i++) members.push(['M' + i + 'x'.repeat(20), 'p' + i]);
      const s = S.create({ sid: 'sid-mask-1', hostFp: members[0][0], selfFp: members[0][0], mode: [5, 1], rounds: 2, now: T0, members: members });
      s.validMask = (1 << s.members.length) - 1;
      const before = S.validFps(s).slice().sort();
      const victim = s.members[Math.min(drop, s.members.length - 1)].fp;
      S.removeMember(s, victim);
      const after = S.validFps(s).slice().sort();
      assert.deepEqual(after, before.filter((fp) => fp !== victim), '删人后有效名单错位');
      assert.ok(s.validMask < Math.pow(2, s.members.length), '位图没有收缩');
    }
  });
});

test('PBT 画猜：任意顺序有人离开，轮次下标与当前画者始终对齐', () => {
  forAll({
    name: 'draw removePlayer',
    runs: 80,
    gens: [gen.int(2, 6), gen.array(gen.int(0, 5), 6)],
    prop: (n, drops) => {
      const players = [];
      for (let i = 0; i < n; i++) players.push({ fp: 'M' + i + 'x'.repeat(20), nick: 'p' + i });
      const s = DRAW.create(players, T0);
      assert.ok(s);
      DRAW.pickWord(s, players[0].fp, 0, T0);
      for (const k of drops) {
        if (s.phase === 'done' || s.order.length <= 2) break;
        const fp = s.order[Math.min(k, s.order.length - 1)];
        const r = DRAW.removePlayer(s, fp, T0 + 1000);
        assert.equal(r.done, s.phase === 'done');
      }
      if (s.phase !== 'done') {
        assert.ok(s.order.length >= 2, '没结束却只剩 ' + s.order.length + ' 人');
        assert.equal(new Set(s.order).size, s.order.length, '玩家重复');
        assert.ok(s.order.indexOf(s.drawerFp) >= 0, '当前画者不在玩家表里');
        assert.equal(s.turn, s.order.indexOf(s.drawerFp), '轮次下标没对齐');
        assert.equal(DRAW.totalRounds(s), s.order.length * s.perPerson);
        for (const fp of Object.keys(s.scores)) assert.ok(s.order.indexOf(fp) >= 0, '离开的人还在计分表');
      }
    }
  });
});

/* ---------------- 补充：序列化往返 ---------------- */

test('PBT 自习室：toWire → sanitizeWire 往返保留关键字段', () => {
  forAll({
    name: 'study wire roundtrip',
    runs: 120,
    gens: [sessionGen(), gen.int(0, 9)],
    prop: (s, rev) => {
      s.rev = rev;
      const w = S.toWire(s, T0 + 1000);
      const b = S.sanitizeWire(w);
      assert.ok(b, '自己的 state 过不了自己的清洗');
      assert.equal(b.sid, s.sid);
      assert.equal(b.host, s.hostFp);
      assert.equal(b.rev, rev);
      /* sanitizeWire 把数组归一成 {focus, break}，两种表示都要能读。 */
      assert.deepEqual({ focus: b.mode.focus, break: b.mode.break }, { focus: s.mode.focus, break: s.mode.break });
      assert.equal(b.rounds, s.rounds);
      assert.equal(b.round, s.round);
      assert.equal(b.phase, s.phase);
      assert.equal(b.members.length, s.members.length);
      for (let i = 0; i < b.members.length; i++) {
        assert.equal(b.members[i].fp, s.members[i].fp, '成员顺序被改变');
        assert.equal(b.members[i].nick, s.members[i].nick);
      }
    }
  });
});

test('PBT 小游戏：toWire → sanitizeWire 往返保留玩家顺序与状态', () => {
  forAll({
    name: 'game wire roundtrip',
    runs: 120,
    gens: [gen.int(1, 8), gen.int(0, 50)],
    prop: (n, rev) => {
      if (n < 1) return;
      const players = [];
      for (let i = 0; i < n; i++) players.push({ fp: 'P' + i + 'x'.repeat(20), nick: 'p' + i });
      const s = GS.create({
        gid: 'g-' + 'abcdefgh', kind: 'gomoku', hostFp: players[0].fp,
        selfFp: players[0].fp, players: players, rounds: 3, now: T0
      });
      s.rev = rev;
      s.state = { turn: 1, seq: 2, winner: 0 };
      const b = GS.sanitizeWire(GS.toWire(s, T0));
      assert.ok(b);
      assert.equal(b.gid, s.gid);
      assert.equal(b.host, s.hostFp);
      assert.equal(b.rev, rev);
      assert.equal(b.players.length, n);
      for (let i = 0; i < n; i++) assert.equal(b.players[i].fp, players[i].fp, '玩家顺序被改变');
      assert.deepEqual(b.state, s.state);
    }
  });
});

test('PBT 火花：syncPayload → mergeSync 等价于「同步自己的日期」', () => {
  forAll({
    name: 'spark sync roundtrip',
    runs: 100,
    gens: [gen.array(validDay(), 20), validDay()],
    prop: (days, today) => {
      if (!SC.validDay(today)) return;
      const src = SC.emptyRecord();
      src.own = days;
      src.peer = days;
      const payload = SC.syncPayload(src, today);
      const dst = SC.emptyRecord();
      const want = SC.uniqSorted(days, today);
      dst.own = want;
      SC.mergeSync(dst, payload, today);
      assert.deepEqual(SC.confirmedDays(dst, today), want, '同步后日期集合不一致');
    }
  });
});

test('PBT 笔迹：连续 add / undo / clear 后仍满足所有上限', () => {
  forAll({
    name: 'codec op fuzz',
    runs: 100,
    gens: [gen.array(gen.record({
      op: gen.pick(['add', 'add', 'add', 'undo', 'clear']),
      sid: gen.pick(['a', 'b', 'c', 'd']),
      n: gen.int(0, 40)
    }), 60)],
    prop: (ops) => {
      let list = [];
      for (const o of ops) {
        const pts = [];
        /* 不用 Math.random：属性测试必须可复现，点的坐标由输入确定。 */
        for (let i = 0; i < o.n; i++) pts.push([(o.n * 37 + i * 53) % 1200, (o.n * 91 + i * 17) % 1200]);
        C.applyOp(list, { op: o.op, sid: o.sid, c: 3, w: 2, pts: pts });
        assert.ok(list.length <= C.MAX_STROKES, '笔画超过上限');
        for (const s of list) {
          assert.ok(s.pts.length <= C.MAX_POINTS_PER_STROKE, '点数超过上限');
          assert.equal(s.pts.some((p) => !p || p.length !== 2), false, '出现坏点');
          for (const p of s.pts) assert.ok(p[0] >= 0 && p[0] <= 1000 && p[1] >= 0 && p[1] <= 1000, '坐标越界');
        }
      }
    }
  });
});
