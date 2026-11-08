/* 饮食窗口 16:8 验收：首餐后显示窗口与剩余时间，关窗后变成「只喝水」。
 * 运行：node_modules/.bin/electron tests/diet-fast-ui.cjs
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const { DietEngine } = require('../diet-engine');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'diet-fast-')));

let clock = new Date('2026-11-08T12:10:00').getTime();
const engine = new DietEngine({ settings: { fastPlan: '16:8' } }, () => clock);
engine.addMeal({
  at: clock, slot: 'lunch',
  items: [{ name: '米饭', grams: 150 }, { name: '番茄炒蛋', grams: 200 }]
});

ipcMain.handle('diet:command', (_e, action, arg) => {
  if (action === 'get') return engine.get();
  return engine.command(action, arg || {});
});
ipcMain.handle('diet:analyze', () => ({ ok: false, error: 'test' }));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  let w;
  try {
    w = new BrowserWindow({
      width: 430, height: 620, show: false,
      webPreferences: { offscreen: true, preload: path.resolve(__dirname, '../preload.js') }
    });
    const errors = [];
    w.webContents.on('console-message', (_e, level, message) => {
      if (level >= 2 && !/Electron Security Warning|Content-Security-Policy/.test(String(message))) {
        errors.push(message);
      }
    });
    await w.loadFile(path.resolve(__dirname, '../renderer/diet.html'));
    await wait(700);

    const js = (code) => w.webContents.executeJavaScript(code);
    const open = await js(`(() => {
      const el = document.querySelector('[data-fast]');
      return { hidden: el.hidden, state: el.dataset.state, text: document.querySelector('[data-fast-text]').textContent };
    })()`);
    assert.equal(open.hidden, false, '开了 16:8 就要显示窗口条');
    assert.equal(open.state, 'open');
    assert.match(open.text, /16:8/);
    assert.match(open.text, /还能吃到 20:10/);
    assert.match(open.text, /还剩/);

    const dir = path.resolve(__dirname, '../../.tmp-ui');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'diet-fast.png'), (await w.webContents.capturePage()).toPNG());

    /* 时间推到窗口结束之后，重新渲染 */
    clock = new Date('2026-11-08T20:15:00').getTime();
    await js(`(async () => { window.__dietTestPush && window.__dietTestPush(); })()`);
    /* diet.js 没有暴露 push，直接重载页面拿新状态 */
    await w.reload();
    await wait(700);
    const closed = await js(`(() => {
      const el = document.querySelector('[data-fast]');
      return { state: el.dataset.state, text: document.querySelector('[data-fast-text]').textContent };
    })()`);
    assert.equal(closed.state, 'closed');
    assert.match(closed.text, /已结束/);
    assert.match(closed.text, /只喝水/);

    if (errors.length) throw new Error('渲染层报错：' + errors.join(' | '));
    console.log('PASS diet 16:8: open window, countdown, closed state');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (w) w.destroy();
    app.exit(process.exitCode || 0);
  }
});
