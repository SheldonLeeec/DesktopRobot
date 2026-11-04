/* 设置页 UI 回归：开关联动、保存内容、快捷键被占用的提示
 * 用法：electron tests/settings-ui.cjs
 */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const assert = require('assert/strict');

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];

app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  let w = null;
  try {
    w = new BrowserWindow({
      width: 480,
      height: 820,
      show: false,
      frame: false,
      transparent: true,
      webPreferences: {
        preload: path.join(__dirname, 'mock-settings-preload.cjs'),
        contextIsolation: false,
        sandbox: false,
        nodeIntegration: false
      }
    });

    const page = path.join(__dirname, '..', 'renderer', 'settings.html');
    const read = (code) => w.webContents.executeJavaScript(code);
    const reload = async () => {
      await w.loadFile(page);
      await pause(320);
    };

    await reload();

    // 1. 初始值
    const st = await read(`({
      auto: document.getElementById('swAuto').classList.contains('on'),
      page: document.getElementById('swAutoPage').classList.contains('on'),
      hide: document.getElementById('swHide').classList.contains('on'),
      limit: document.getElementById('pageLimit').value,
      key: document.getElementById('hotkey').value,
      scale: document.getElementById('petScale').value,
      shot: document.getElementById('swShot').classList.contains('on'),
      vm: document.getElementById('visionModel').value,
      h: document.getElementById('swAuto').getAttribute('aria-checked')
    })`);
    assert.equal(st.auto, true, '默认自动填入应开着');
    assert.equal(st.page, false, '默认自动翻页应关着');
    assert.equal(st.hide, true, '默认桌宠在时隐藏网页机器人');
    assert.equal(st.limit, '30');
    assert.equal(st.key, 'CommandOrControl+Alt+A');
    assert.equal(st.scale, '1', '默认桌宠大小是标准');
    assert.equal(st.shot, false, '截图答题默认关着');
    assert.equal(st.vm, '', '视觉模型默认为空');
    assert.equal(st.h, 'true');
    results.push('initial switches');

    // 2. 开自动翻页 → 自动填入必须跟着开
    await read(`document.getElementById('swAutoPage').click()`);
    let s2 = await read(`({auto:document.getElementById('swAuto').classList.contains('on'),page:document.getElementById('swAutoPage').classList.contains('on')})`);
    assert.equal(s2.page, true);
    assert.equal(s2.auto, true, '翻页开着时自动填入不能是关的');
    results.push('autoPage forces autoFill');

    // 3. 关自动填入 → 自动翻页必须跟着关
    await read(`document.getElementById('swAuto').click()`);
    let s3 = await read(`({auto:document.getElementById('swAuto').classList.contains('on'),page:document.getElementById('swAutoPage').classList.contains('on')})`);
    assert.equal(s3.auto, false);
    assert.equal(s3.page, false, '不填就不该继续翻页');
    results.push('autoFill off drops autoPage');

    // 4. 保存：翻页打开、50 页、快捷键 S
    await read(`
      document.getElementById('baseUrl').value = 'https://api.deepseek.com/v1';
      document.getElementById('model').value = 'deepseek-chat';
      document.getElementById('apiKey').value = 'sk-test';
      document.getElementById('temperature').value = '0.7';
      document.getElementById('pageLimit').value = '50';
      document.getElementById('hotkey').value = 'CommandOrControl+Alt+S';
      document.getElementById('petScale').value = '0.7';
      document.getElementById('swShot').click();
      document.getElementById('visionModel').value = 'gpt-4o-mini';
      document.getElementById('visionBaseUrl').value = 'https://api.openai.com/v1';
      document.getElementById('visionApiKey').value = 'sk-vis';
      document.getElementById('swAutoPage').click();
      document.getElementById('save').click();
    `);
    await pause(260);

    const saved = await read(`window.__saved`);
    assert.ok(saved, '应该调用 saveConfig');
    assert.equal(saved.autoFill, true);
    assert.equal(saved.autoPage, true);
    assert.equal(saved.pageLimit, 50);
    assert.equal(saved.hideWithBridge, true);
    assert.equal(saved.answerHotkey, 'CommandOrControl+Alt+S');
    assert.equal(saved.apiKey, 'sk-test');
    assert.equal(saved.petScale, 0.7, '桌宠大小要一起保存');
    assert.equal(saved.shotMode, true, '截图开关要一起保存');
    assert.equal(saved.visionModel, 'gpt-4o-mini');
    assert.equal(saved.visionBaseUrl, 'https://api.openai.com/v1');
    assert.equal(saved.visionApiKey, 'sk-vis');
    results.push('save payload');

    await pause(500);
    const closed = await read(`window.__closed`);
    assert.equal(closed, 1, '保存成功后要关设置窗');
    results.push('closes after save');

    // 5. 快捷键被占用：保留原键、说明原因、不关窗
    await reload();
    w.webContents.send('test:hotkey-fail');
    await pause(80);
    await read(`
      document.getElementById('hotkey').value = 'CommandOrControl+Alt+S';
      document.getElementById('save').click();
    `);
    await pause(300);

    const fail = await read(`({
      msg: document.getElementById('msg').textContent,
      key: document.getElementById('hotkey').value,
      closed: window.__closed
    })`);
    assert.ok(fail.msg.includes('被别的软件占用'), '要明确说是被占用了：' + fail.msg);
    assert.equal(fail.key, 'CommandOrControl+Alt+A', '键要退回原来那个');
    assert.equal(fail.closed, 0, '被占用时别把窗口关了');
    results.push('hotkey occupied stays open');

    console.log('SETTINGS_UI_OK ' + JSON.stringify(results));
  } catch (e) {
    console.error('SETTINGS_UI_FAIL ' + (e && e.stack || e));
    process.exitCode = 1;
  } finally {
    if (w && !w.isDestroyed()) w.destroy();
    app.quit();
  }
});
