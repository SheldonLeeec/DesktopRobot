const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const { PrankRunner } = require('../peer-prank');

function mk(cfg) {
  const conf = Object.assign({ peerPrankLevel: 1, peerPrankFrom: 'room' }, cfg || {});
  return new PrankRunner({ getConfig: () => conf, dir: os.tmpdir() });
}

test('默认只允许视觉级，请求 L3 明确拒绝，不假装已执行', () => {
  const r = mk();
  const c = r.canRun(3, 'fp-a', 1000);
  assert.equal(c.ok, false);
  assert.equal(c.level, 0);
  assert.equal(c.why, 'degraded');
});

test('授权等级 0 时一律拒绝', () => {
  const r = mk({ peerPrankLevel: 0 });
  const c = r.canRun(1, 'fp-a', 1000);
  assert.equal(c.ok, false);
  assert.equal(c.why, 'off');
});

test('peerPrankFrom=none 时连视觉级也拒绝', () => {
  const r = mk({ peerPrankFrom: 'none' });
  const c = r.canRun(1, 'fp-a', 1000);
  assert.equal(c.ok, false);
  assert.equal(c.why, 'deny');
});

test('同一个人 120 秒内只能一次（显式配置冷却）', () => {
  const r = mk({ peerPrankCooldown: 120 });
  assert.equal(r.canRun(1, 'fp-a', 1000).ok, true);
  r._mark('fp-a', 1000);
  assert.equal(r.canRun(1, 'fp-a', 60000).why, 'cooldown');
  assert.equal(r.canRun(1, 'fp-a', 122000).ok, true);
});

test('一小时最多 5 次（显式配置上限）', () => {
  const r = mk({ peerPrankHourly: 5 });
  for (let i = 0; i < 5; i++) {
    const t = i * 130000;
    assert.equal(r.canRun(1, 'fp-a', t).ok, true);
    r._mark('fp-a', t);
  }
  const c = r.canRun(1, 'fp-a', 5 * 130000);
  assert.equal(c.ok, false);
  assert.equal(c.why, 'hour');
});

test('紧急停止后 30 分钟内全拒', () => {
  const r = mk();
  r.panic();
  assert.equal(r.canRun(1, 'fp-a', Date.now()).why, 'panic');
});

test('视觉级不启动任何系统进程，只返回 level 1', async () => {
  const r = mk();
  const out = await r.run({ kind: 'giant', level: 1, fromFp: 'fp-a', fromNick: '阿满' });
  assert.equal(out.ok, true);
  assert.equal(out.level, 1);
});

test('被拒绝的请求也进日志，方便回查', async () => {
  const r = mk({ peerPrankLevel: 0 });
  await r.run({ kind: 'shake', level: 2, fromFp: 'fp-a', fromNick: '阿满' });
  const st = r.status();
  assert.equal(st.logs.length, 1);
  assert.equal(st.logs[0].result, 'off');
  assert.equal(st.logs[0].kind, 'shake');
});

test('日志最多保留 20 条，状态里只给最近 8 条', async () => {
  const r = mk();
  for (let i = 0; i < 25; i++) {
    await r.run({ kind: 'peek', level: 1, fromFp: 'fp-' + i, fromNick: 'n' + i });
  }
  const st = r.status();
  assert.equal(st.logs.length, 8);
  assert.equal(st.logs[0].fromFp, 'fp-24', '最新的排在最前');
});


test('窗口没有实际移动时不得返回成功', async () => {
  const r = mk({ peerPrankLevel: 2 });
  r._ensureFiles = () => {};
  r._ps = async () => ({ code: 0, out: 'QC_SHAKE moved=0 restored=True' });
  const out = await r.run({ kind: 'shake', level: 2, fromFp: 'a' });
  assert.equal(out.ok, false);
  assert.equal(out.why, 'not-moved');
});

test('默认不限频率：连着发 8 次都不会被冷却或上限挡住', () => {
  const r = mk();
  for (let i = 0; i < 8; i++) {
    const t = 1000 + i * 50;
    assert.equal(r.canRun(1, 'fp-a', t).ok, true, '第 ' + (i + 1) + ' 次');
    r._mark('fp-a', t);
  }
});

test('普通切房只收效果，不进 30 分钟拒绝期', () => {
  const r = mk();
  r.cancel('switch');
  assert.equal(r.status().panicUntil, 0, 'cancel 不能顺带写 panicUntil');
  assert.equal(r.canRun(1, 'fp-a', Date.now()).ok, true);
});

test('cancel 会杀掉正在跑的系统效果并清空子进程表', () => {
  const r = mk();
  let killed = 0;
  r.children.add({ kill() { killed++; } });
  r.cancel('leave');
  assert.equal(killed, 1);
  assert.equal(r.children.size, 0);
  assert.equal(r.lastCancel.reason, 'leave');
});
