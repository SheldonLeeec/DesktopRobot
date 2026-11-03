const { app, BrowserWindow, ipcMain } = require('electron');
const { FocusEngine } = require('../focus-engine');
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');

const output = fs.mkdtempSync(path.join(require('os').tmpdir(), 'quizcopilot-todo-'));
app.setPath('userData', path.join(output, 'profile'));
console.log('TODO UI test artifacts:', output);

let now = Date.now();
const e = new FocusEngine({}, () => now);
const windows = [];
const results = [];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

function push() {
  const snap = e.snapshot();
  for (const w of windows) if (!w.isDestroyed()) w.webContents.send('focus:state', snap);
  return snap;
}

ipcMain.handle('focus:command', (_e, act, arg) => {
  const result = e.command(act, arg);
  push();
  return result;
});
ipcMain.on('todo:close', () => results.push('close requested'));
ipcMain.on('note:close', (_e, id) => { noteClosed = id; });
ipcMain.on('note:done', (_e, id) => { noteDone = id; });
let noteClosed = null;
let noteDone = null;

app.on('window-all-closed', () => {});
const exec = (w, code) => w.webContents.executeJavaScript(code);

app.whenReady().then(async () => {
  try {
    const root = path.resolve(__dirname, '..');
    const pages = [
      ['todo', 420, 566],
      ['note', 260, 172]
    ];
    for (const [name, width, height] of pages) {
      const w = new BrowserWindow({
        width,
        height,
        show: false,
        frame: false,
        transparent: true,
        webPreferences: {
          offscreen: true,
          preload: path.join(root, 'preload.js'),
          backgroundThrottling: false
        }
      });
      windows.push(w);
      await w.loadFile(path.join(root, 'renderer', name + '.html'));
    }
    const [todo, note] = windows;
    await pause(300);

    /* 1. 表单建待办 */
    await exec(todo, `
      (function(){
        var p=function(n){return String(n).padStart(2,'0')};
        var d=new Date(Date.now()+2*3600000);
        var v=d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'T'+p(d.getHours())+':'+p(d.getMinutes());
        document.querySelector('[data-task-title]').value='交报告';
        document.querySelector('[data-task-due]').value=v;
        document.querySelector('[data-task-form]').requestSubmit();
      })()
    `);
    await pause(200);
    assert.equal(e.data.tasks.length, 1);
    assert.ok(e.data.tasks[0].dueAt, '待办应该带上截止时间');
    assert.equal(await exec(todo, "document.querySelectorAll('[data-task]').length"), 1);
    results.push('add task from form');

    /* 2. 表单建提醒 */
    await exec(todo, `
      (function(){
        var p=function(n){return String(n).padStart(2,'0')};
        var d=new Date(Date.now()+60*60000);
        var v=d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'T'+p(d.getHours())+':'+p(d.getMinutes());
        document.querySelector('[data-remind-title]').value='喝水';
        document.querySelector('[data-remind-at]').value=v;
        document.querySelector('[data-remind-form]').requestSubmit();
      })()
    `);
    await pause(250);
    assert.equal(e.data.reminders.length, 1);
    assert.equal(e.data.reminders[0].title, '喝水');
    assert.equal(await exec(todo, "document.querySelectorAll('[data-reminder]').length"), 1);
    results.push('add reminder from form');

    /* 3. 到点只触发一次 */
    const r = e.data.reminders[0];
    now = r.dueAt + 1000;
    const due = e.dueReminders();
    assert.equal(due.length, 1);
    assert.equal(e.dueReminders().length, 0);
    results.push('fires exactly once');

    /* 4. 便签显示与关掉 */
    note.webContents.send('note:data', { id: r.id, title: r.title, dueAt: r.dueAt, late: 120000, missed: false });
    await pause(200);
    assert.equal(await exec(note, "document.querySelector('[data-title]').textContent"), '喝水');
    assert.ok((await exec(note, "document.querySelector('[data-when]').textContent")).includes('已晚'));
    await exec(note, "document.querySelector('[data-close]').click()");
    await pause(200);
    assert.equal(noteClosed, r.id);
    e.command('reminderDismiss', { id: r.id });
    assert.ok(e.data.reminders[0].dismissedAt > 0);
    results.push('note shows and closes once');

    /* 5. 点完成 → 提醒从列表消失 */
    e.command('reminderAdd', { title: '吃药', dueAt: now + 3600000 });
    push();
    await pause(150);
    const id2 = e.data.reminders.find((x) => x.title === '吃药').id;
    await exec(todo, `document.querySelector('[data-done-reminder="${id2}"]').click()`);
    await pause(200);
    assert.ok(e.data.reminders.find((x) => x.id === id2).doneAt > 0);
    assert.equal(await exec(todo, `!!document.querySelector('[data-reminder="${id2}"]')`), false);
    results.push('done reminder disappears');

    /* 6. 逾期待办标红（渲染层按真实时间判断，所以直接造一条过去的） */
    e.command('add', { title: '过期任务', dueAt: Date.now() - 60000 });
    const pid = e.data.tasks.find((t) => t.title === '过期任务').id;
    push();
    await pause(150);
    assert.equal(await exec(todo, `document.querySelector('[data-task="${pid}"]').className.includes('od')`), true);
    results.push('overdue task highlighted');

    /* 7. 截图（人工看一眼） */
    await pause(300);
    fs.writeFileSync(path.join(output, 'todo.png'), (await todo.capturePage()).toPNG());
    fs.writeFileSync(path.join(output, 'note.png'), (await note.capturePage()).toPNG());

    for (const w of windows) {
      assert.deepEqual(await exec(w, 'window.__petErrors||[]'), []);
    }
    results.push('no renderer errors');

    fs.writeFileSync(path.join(output, 'todo-ui-results.json'), JSON.stringify({ ok: true, results }, null, 2));
    console.log('PASS: ' + results.length + ' / ' + results.join(' | '));
  } catch (error) {
    fs.writeFileSync(path.join(output, 'todo-ui-results.json'), JSON.stringify({ ok: false, error: error.stack, results }, null, 2));
    console.error('FAIL:', error.message);
    process.exitCode = 1;
  } finally {
    for (const w of windows) if (!w.isDestroyed()) w.destroy();
    app.quit();
  }
});
