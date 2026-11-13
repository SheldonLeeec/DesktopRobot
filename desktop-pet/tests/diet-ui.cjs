/* 饮食窗口 UI 回归：起一个窗口，走一遍「记一顿 → 改份量 → 补油 → 详情」。 */
const { app, BrowserWindow, ipcMain } = require('electron');
const { DietEngine } = require('../diet-engine');
const { parseMeal } = require('../diet-parse');
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');

const output = fs.mkdtempSync(path.join(require('os').tmpdir(), 'quizcopilot-diet-ui-'));
app.setPath('userData', path.join(output, 'profile'));
console.log('UI test artifacts:', output);

const engine = new DietEngine();
let win = null;
const results = [];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const exec = (code) => win.webContents.executeJavaScript(code);

app.on('window-all-closed', () => {});

ipcMain.handle('diet:command', (e, action, arg) => {
  const result = engine.command(action, arg);
  if (win && !win.isDestroyed()) win.webContents.send('diet:state', engine.get());
  return result;
});

ipcMain.handle('diet:analyze', async (e, payload) => {
  const text = String((payload && payload.text) || '').trim();
  const p = parseMeal(text);
  if (!p.items.length) return { ok: false, error: 'no-food' };
  const meal = engine.addMeal({ slot: p.slot, items: p.items, hint: text });
  if (win) win.webContents.send('diet:state', engine.get());
  return { ok: true, reply: `记下了：约 ${meal.totals.kcal} kcal` };
});

ipcMain.on('diet:close', () => {});
ipcMain.on('diet:dragStart', () => {});
ipcMain.on('diet:dragEnd', () => {});

async function shot(name) {
  for (let i = 0; i < 3; i++) {
    try {
      fs.writeFileSync(path.join(output, name), (await win.capturePage()).toPNG());
      return;
    } catch (err) {
      await pause(200);
    }
  }
  results.push('shot failed: ' + name);
}

app.whenReady().then(async () => {
  try {
    win = new BrowserWindow({
      width: 420,
      height: 620,
      show: false,
      frame: false,
      transparent: true,
      webPreferences: {
        offscreen: true,
        preload: path.join(__dirname, '..', 'preload.js'),
        backgroundThrottling: false
      }
    });
    await win.loadFile(path.join(__dirname, '..', 'renderer', 'diet.html'));
    await pause(400);

    // 默认档案：男 175cm 70kg 500 缺口 → 目标 1795
    assert.equal(await exec("document.querySelector('[data-target]').textContent"), '1795');
    assert.equal(engine.targets().kcal, 1795);
    results.push('target rendered from profile');

    assert.match(await exec("document.querySelector('[data-status]').textContent"), /还没记/);
    results.push('empty state hint');

    // 记一顿：本地解析，不经模型
    await exec("document.querySelector('[data-text]').value='午饭一碗米饭，番茄炒蛋，一个鸡腿';document.querySelector('[data-form]').dispatchEvent(new Event('submit',{cancelable:true}))");
    await pause(450);
    assert.equal(engine.data.meals.length, 1);
    assert.equal(engine.data.meals[0].items.length, 3);
    assert.equal(await exec("document.querySelectorAll('[data-meal]').length"), 1);
    results.push('local parse adds a meal');
    await shot('diet-main.png');

    // 喝水
    await exec("document.querySelector('[data-water-add]').click()");
    await pause(260);
    assert.equal(engine.summary().nutrition.water, 200);
    assert.equal(await exec("document.querySelector('[data-water]').textContent"), '200');
    results.push('water button works');

    // 喝水自定义：预设 300 → 500，手填 250 → 750，清零 → 0
    await exec("document.querySelector('[data-water-open]').click()");
    await pause(160);
    assert.equal(await exec("document.querySelector('[data-water-sheet]').hidden"), false);
    await exec("document.querySelector('[data-wml=\"300\"]').click()");
    await pause(320);
    assert.equal(engine.summary().nutrition.water, 500);
    assert.equal(await exec("document.querySelector('[data-water-sheet]').hidden"), true);

    await exec("document.querySelector('[data-water-open]').click()");
    await pause(160);
    await exec("var i=document.querySelector('[data-wcustom]');i.value='250';document.querySelector('[data-wadd]').click()");
    await pause(320);
    assert.equal(engine.summary().nutrition.water, 750);

    await exec("document.querySelector('[data-water-open]').click()");
    await pause(160);
    await exec("document.querySelector('[data-wreset]').click()");
    await pause(320);
    assert.equal(engine.summary().nutrition.water, 0);
    results.push('water presets / custom / reset');

    // 图片入口在，但没选图时预览条是收起的
    assert.equal(await exec("!!document.querySelector('[data-pick]')"), true);
    assert.equal(await exec("document.querySelector('[data-imgbar]').hidden"), true);

    // 拖入一张图（走 text/html 里的 data URL 兜底），预览条要出现
    const px = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    await exec(`(function(){const d=new DataTransfer();d.setData('text/html','<img src="${px}">');document.dispatchEvent(new DragEvent('drop',{dataTransfer:d,bubbles:true,cancelable:true}));})()`);
    await pause(220);
    assert.equal(await exec("document.querySelector('[data-imgbar]').hidden"), false);
    assert.match(await exec("document.querySelector('[data-preview]').src"), /^data:image\//);
    await exec("document.querySelector('[data-img-clear]').click()");
    await pause(120);
    assert.equal(await exec("document.querySelector('[data-imgbar]').hidden"), true);
    results.push('photo entry present, drop shows preview');

    // 先放三次体重，详情里要能画出折线
    engine.addWeight({ kg: 77.4, date: '2026-11-01' });
    engine.addWeight({ kg: 77.0, date: '2026-11-03' });
    engine.addWeight({ kg: 76.9, date: '2026-11-05' });

    // 改份量：米饭 200 → 100
    await exec("document.querySelector('[data-edit-meal]').click()");
    await pause(200);
    assert.equal(await exec("document.querySelectorAll('.eitem').length"), 3);
    await exec("var i=document.querySelectorAll('[data-grams]')[0];i.value='100';i.dispatchEvent(new Event('change',{bubbles:true}))");
    await pause(380);
    assert.equal(engine.data.meals[0].items[0].grams, 100);
    assert.equal(engine.data.meals[0].items[0].kcal, 116);
    results.push('edit grams recalculates');
    await shot('diet-edit.png');

    // 补一勺油
    const before = engine.data.meals[0].totals.kcal;
    await exec("document.querySelector('[data-add-oil]').click()");
    await pause(320);
    assert.equal(engine.data.meals[0].totals.kcal, before + 90);
    results.push('one spoon of oil adds 90 kcal');

    // 标签 + 构成：编辑面板要把「这个数怎么来的」摊开
    engine.addMeal({
      slot: 'lunch',
      source: 'photo+text',
      items: [{
        name: '乳清蛋白粉',
        grams: 50,
        basis: 'label',
        label: { servingG: 30, kcal: 120, protein: 24, fat: 1.5, carb: 3 },
        structure: [{ part: '乳清蛋白粉', count: '2勺', grams: 50 }],
        ingredients: '乳清蛋白粉、可可粉'
      }]
    });
    win.webContents.send('diet:state', engine.get());
    await pause(240);
    await exec("var b=document.querySelectorAll('[data-edit-meal]');b[b.length-1].click()");
    await pause(240);
    const esub = await exec("document.querySelector('.esub').textContent");
    assert.match(esub, /200 kcal/);
    assert.match(esub, /2勺/);
    assert.match(esub, /配料：乳清蛋白粉/);
    assert.match(await exec("document.querySelector('.src').textContent"), /标签/);
    const lastK = await exec("(function(){var a=document.querySelectorAll('[data-meal] .k');return a[a.length-1].textContent})()");
    assert.equal(lastK.trim(), '200');          // 标签是准数，不加「约」
    results.push('label, structure and ingredients shown in edit sheet');
    await shot('diet-label.png');

    // 模型估的那条要带「约」，让人一眼看出不是查库来的
    engine.addMeal({
      slot: 'dinner',
      source: 'photo',
      items: [{ name: '牛肉厚蛋全麦三明治', grams: 295, per100: { kcal: 179, protein: 12.9, fat: 7.1, carb: 16.6, fiber: 2 } }]
    });
    win.webContents.send('diet:state', engine.get());
    await pause(220);
    const estK = await exec("(function(){var a=document.querySelectorAll('[data-meal] .k');return a[a.length-1].textContent})()");
    assert.match(estK, /≈/);
    results.push('estimated meal is marked with ≈');

    // 详情
    await exec("document.querySelector('[data-edit-close]').click();document.querySelector('[data-detail]').click()");
    await pause(260);
    const rows = await exec("document.querySelectorAll('.nrow').length");
    assert.ok(rows >= 13, 'rows=' + rows);
    assert.equal(await exec("document.querySelectorAll('.wk-b').length"), 7);
    assert.match(await exec("document.querySelector('[data-week-nums]').textContent"), /平均|还没记录/);
    assert.equal(await exec("!!document.querySelector('[data-wt-chart] svg')"), true);
    assert.ok((await exec("document.querySelectorAll('.wt-row').length")) >= 3);
    assert.match(await exec("document.querySelector('[data-wt-sub]').textContent"), /11-01.*76.9|→/);
    results.push('detail shows nutrients, 7-day bars and weight chart');
    await shot('diet-detail.png');

    // 空热量：把一天塞成奶茶 + 方便面（先关掉详情，截主界面）
    await exec("document.querySelector('[data-sheet-close]').click()");
    await pause(150);
    engine.data.meals = [];
    engine.addMeal({ slot: 'snack', items: [{ name: '奶茶', grams: 500 }, { name: '面包', grams: 140 }, { name: '方便面', grams: 200 }] });
    win.webContents.send('diet:state', engine.get());
    await pause(300);
    assert.equal(engine.summary().nutrition.emptyCalorie, true);
    assert.match(await exec("document.querySelector('[data-status]').textContent"), /热量够了/);
    assert.ok((await exec("document.querySelector('[data-status]').className")).includes('bad'));
    results.push('empty calorie day is flagged in UI');
    await shot('diet-empty.png');

    /* 吃超当天限额：头部不能还写「还能吃 100」，要翻成「已超出」。
       数字本身显示的是超出多少（绝对值），颜色转红。 */
    engine.data.meals = [];
    engine.addMeal({ slot: 'dinner', items: [
      { name: '炸鸡', grams: 600 }, { name: '奶茶', grams: 500 },
      { name: '面包', grams: 140 }, { name: '方便面', grams: 200 }
    ] });
    win.webContents.send('diet:state', engine.get());
    await pause(300);
    const overSum = engine.summary();
    assert.ok(overSum.energy.delta < 0, '这组食物要真的吃超，delta=' + overSum.energy.delta);
    assert.equal(await exec("document.querySelector('[data-left-lab]').textContent"), '已超出');
    const overNum = await exec("document.querySelector('[data-left]').textContent");
    assert.match(overNum, new RegExp('^' + Math.abs(overSum.energy.delta) + 'kcal$'),
      '头部数字要是超出的量，实际：' + overNum);
    assert.ok((await exec("document.querySelector('[data-left]').className")).includes('over'),
      '超限的数字要转红');
    results.push('over-target flips label to 已超出');
    await shot('diet-over.png');

    console.log('RESULTS', JSON.stringify({ ok: true, results }, null, 2));
  } catch (err) {
    console.log('RESULTS', JSON.stringify({ ok: false, results, error: String((err && err.stack) || err) }, null, 2));
  } finally {
    if (win && !win.isDestroyed()) win.destroy();
    app.quit();
  }
});
