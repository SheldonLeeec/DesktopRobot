/* 首次运行向导的 UI 回归：五步能走完、开关默认开、跳过按钮在。
   只加载 welcome.html，不启动主进程，所以跑得很快。 */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert/strict');

const output = fs.mkdtempSync(path.join(os.tmpdir(), 'quizcopilot-welcome-'));
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
let win = null;

app.on('window-all-closed', () => {});

async function shot(name) {
  for (let i = 0; i < 3; i++) {
    try {
      fs.writeFileSync(path.join(output, name), (await win.capturePage()).toPNG());
      return;
    } catch (e) {
      await pause(200);
    }
  }
}

(async () => {
  await app.whenReady();
  try {
    win = new BrowserWindow({
      width: 600,
      height: 470,
      show: true,
      frame: false,
      transparent: true,
      webPreferences: { contextIsolation: true, nodeIntegration: false }
    });
    await win.loadFile(path.join(__dirname, '..', 'renderer', 'welcome.html'));
    await pause(450);

    const exec = (code) => win.webContents.executeJavaScript(code);

    assert.match(await exec("document.getElementById('title').textContent"), /右下角/);
    assert.ok((await exec("document.getElementById('desc').textContent")).length > 20, '描述不能是空的');
    assert.equal(await exec("document.querySelectorAll('#dots i').length"), 5);
    assert.ok(await exec("!!document.getElementById('skip')"));
    results.push('step 1 renders with 5 dots and a skip button');
    await shot('welcome-1.png');

    await exec("document.getElementById('next').click()");
    await pause(140);
    assert.match(await exec("document.getElementById('title').textContent"), /右键/);
    assert.equal(await exec("document.querySelectorAll('.list span').length"), 6);
    results.push('step 2 lists the menu entries');
    await shot('welcome-2.png');

    await exec("document.getElementById('next').click(); document.getElementById('next').click()");
    await pause(180);
    assert.match(await exec("document.getElementById('title').textContent"), /只存在这台电脑/);
    results.push('steps 3-4 walk forward');
    await shot('welcome-4.png');

    await exec("document.getElementById('next').click()");
    await pause(180);
    assert.match(await exec("document.getElementById('title').textContent"), /勾好/);
    assert.equal(await exec("document.getElementById('next').textContent"), '开始使用');
    assert.equal(await exec("document.querySelectorAll('.sw.on').length"), 2);
    results.push('step 5 defaults both switches on');
    await shot('welcome-5.png');

    await exec("document.querySelectorAll('.sw')[0].click()");
    await pause(120);
    assert.equal(await exec("document.querySelectorAll('.sw.on').length"), 1);
    results.push('switch can be turned off');

    await exec("document.getElementById('prev').click()");
    await pause(120);
    assert.equal(await exec("document.getElementById('next').textContent"), '下一步');
    results.push('prev goes back');

    console.log('RESULTS ' + JSON.stringify({ ok: true, results, output }));
  } catch (err) {
    console.log('RESULTS ' + JSON.stringify({ ok: false, results, output, error: String(err && err.message || err) }));
    process.exitCode = 1;
  } finally {
    setTimeout(() => app.quit(), 120);
  }
})();
