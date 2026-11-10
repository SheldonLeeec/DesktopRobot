/* 表情 → 动作：保证「发了表情一定有反应」。
   peer-extra.js 是浏览器脚本，用 vm 跑一遍拿它的导出，
   不为了测试去改加载顺序。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadPeerExtra() {
  const code = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'peer-extra.js'), 'utf8');
  const sandbox = { window: { __QC: {} } };
  vm.runInNewContext(code, sandbox, { filename: 'peer-extra.js' });
  return sandbox.window.__QC.peerExtra;
}

const E = loadPeerExtra();

/* motion.js 里可用的快速动作。史诗动作（rocket / storm …）要拉舞台，
   不适合每发一个表情就播一次，这里也一并排除。 */
const QUICK_ACTIONS = new Set([
  'magic', 'space', 'bow', 'rain', 'guard', 'read', 'float', 'light',
  'paint', 'sing', 'scout', 'bloom', 'flag', 'sweet', 'dive', 'scan',
  'spring', 'balance', 'nod', 'hello', 'dance', 'stretch'
]);

test('表情分组至少有 4 组、48 个，且没有重复', () => {
  assert.ok(Array.isArray(E.emojiGroups));
  assert.ok(E.emojiGroups.length >= 4);
  const all = E.emojiGroups.flatMap((g) => g.list);
  assert.ok(all.length >= 48, '现在只有 ' + all.length + ' 个表情');
  assert.equal(new Set(all).size, all.length, '表情不能重复');
  for (const g of E.emojiGroups) {
    assert.ok(g.label && g.label.length <= 4, '分组标题要短');
    assert.ok(g.list.length % 6 === 0, '每组按 6 列排，长度要是 6 的倍数：' + g.label);
  }
});

test('每个表情都绑定了真实存在的快速动作', () => {
  for (const g of E.emojiGroups) {
    for (const e of g.list) {
      const act = E.emojiAction(e);
      assert.ok(act, e + ' 没有绑定动作');
      assert.ok(QUICK_ACTIONS.has(act), e + ' 绑到了不存在的动作：' + act);
    }
  }
});

test('带不带变体选择符都能对上', () => {
  assert.equal(E.emojiAction('❤️'), 'bloom');
  assert.equal(E.emojiAction('❤'), 'bloom');
  assert.equal(E.emojiAction('✌️'), 'hello');
  assert.equal(E.emojiAction('✌'), 'hello');
  assert.equal(E.emojiAction('😀'), 'hello');
});

test('不是表情的文本不会误触发动作', () => {
  assert.equal(E.emojiAction('你好'), '');
  assert.equal(E.emojiAction(''), '');
  assert.equal(E.emojiAction(null), '');
});
