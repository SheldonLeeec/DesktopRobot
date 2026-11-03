const { test } = require('node:test');
const assert = require('node:assert/strict');
const { FocusEngine } = require('../focus-engine');

const BASE = 1800000000000;   // 整分钟，方便算
function setup(saved) {
  let now = BASE;
  const e = new FocusEngine(saved, () => now);
  return { e, advance: (ms) => (now += ms) };
}

test('提醒到点只触发一次', () => {
  const { e, advance } = setup();
  e.command('reminderAdd', { title: '交报告', dueAt: BASE + 60000 });
  advance(59000);
  assert.equal(e.dueReminders().length, 0);
  advance(2000);
  const first = e.dueReminders();
  assert.equal(first.length, 1);
  assert.equal(first[0].late, 1000);
  assert.equal(first[0].title, '交报告');
  assert.equal(e.dueReminders().length, 0, '第二次不能再返回');
  assert.equal(e.data.reminders[0].firedAt, BASE + 61000);
});

test('错过太久标 missed，不当作刚到时', () => {
  const { e, advance } = setup();
  e.command('reminderAdd', { title: '吃药', dueAt: BASE + 60000 });
  advance(7 * 3600 * 1000);
  const due = e.dueReminders();
  assert.equal(due.length, 1);
  assert.equal(due[0].missed, true);
  assert.ok(e.data.reminders[0].missedAt > 0);
});

test('点过完成的提醒不再触发', () => {
  const { e, advance } = setup();
  e.command('reminderAdd', { title: '开会', dueAt: BASE + 60000 });
  const id = e.data.reminders[0].id;
  e.command('reminderDone', { id });
  advance(120000);
  assert.equal(e.dueReminders().length, 0);
  assert.ok(e.data.reminders[0].doneAt > 0);
});

test('过去的时间和空标题都拒绝', () => {
  const { e } = setup();
  assert.throws(() => e.command('reminderAdd', { title: 'x', dueAt: 1 }), /已经过去/);
  assert.throws(() => e.command('reminderAdd', { title: '  ', dueAt: BASE + 60000 }), /内容/);
});

test('旧数据没有 reminders 字段也能用', () => {
  const saved = { tasks: [{ id: 't1', title: '旧任务', catId: 'study', done: 0, completed: false }], sessions: [] };
  const e = new FocusEngine(saved);
  assert.deepEqual(e.data.reminders, []);
  assert.equal(e.data.tasks.length, 1);
});

test('删除提醒', () => {
  const { e } = setup();
  e.command('reminderAdd', { title: 'a', dueAt: BASE + 60000 });
  const id = e.data.reminders[0].id;
  e.command('reminderDelete', { id });
  assert.equal(e.data.reminders.length, 0);
});

test('待办可以设截止时间，也可以清空', () => {
  const { e } = setup();
  e.command('add', { title: '交作业', catId: 'study' });
  const id = e.data.tasks[0].id;
  assert.equal(e.data.tasks[0].dueAt, null);
  e.command('taskDue', { id, dueAt: BASE + 3600000 });
  assert.equal(e.data.tasks[0].dueAt, BASE + 3600000);
  e.command('taskDue', { id, dueAt: 0 });
  assert.equal(e.data.tasks[0].dueAt, null);
});

test('稍后提醒把时间往后推，之后还能再触发', () => {
  const { e, advance } = setup();
  e.command('reminderAdd', { title: '关火', dueAt: BASE + 60000 });
  advance(61000);
  const due = e.dueReminders();
  assert.equal(due.length, 1);
  e.command('reminderSnooze', { id: due[0].id, min: 10 });
  assert.equal(e.dueReminders().length, 0);
  advance(9 * 60000);
  assert.equal(e.dueReminders().length, 0);
  advance(61000);
  assert.equal(e.dueReminders().length, 1);
});

test('快照可以完整序列化，提醒不丢', () => {
  const { e } = setup();
  e.command('reminderAdd', { title: '喝水', dueAt: BASE + 300000 });
  const back = new FocusEngine(JSON.parse(JSON.stringify(e.snapshot())), () => BASE);
  assert.equal(back.data.reminders.length, 1);
  assert.equal(back.data.reminders[0].title, '喝水');
});
