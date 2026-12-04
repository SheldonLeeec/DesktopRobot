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
      h: document.getElementById('swAuto').getAttribute('aria-checked'),
      dSex: document.getElementById('dSex').value,
      dWeight: document.getElementById('dWeight').value,
      dActivity: document.getElementById('dActivity').value,
      dTarget: document.getElementById('dTarget').textContent,
      dWater: document.getElementById('swDWater').classList.contains('on')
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
    assert.equal(st.dSex, 'male', '饮食档案默认男');
    assert.equal(st.dWeight, '70');
    assert.equal(st.dActivity, '1.375');
    assert.equal(st.dTarget, '1795', '每日目标要按档案算出来');
    assert.equal(st.dWater, true, '喝水提醒默认开');
    results.push('initial switches');

    // 1a. 外观：10 套配色 + 特色皮肤（数量随版本增长），点选后实时预览
    const ap0 = await read(`({
      palettes: document.querySelectorAll('[data-palette]').length,
      skins: document.querySelectorAll('[data-skin]').length,
      palette: document.documentElement.dataset.qcPalette,
      skin: document.documentElement.dataset.qcSkin
    })`);
    assert.equal(ap0.palettes, 10, '基础配色应有 10 套');
    assert.ok(ap0.skins >= 8, '特色皮肤至少 8 套（当前 ' + ap0.skins + '）');
    assert.equal(ap0.palette, 'cream');
    assert.equal(ap0.skin, 'cabin');
    await read(`document.querySelector('[data-palette="moon"]').click(); document.querySelector('[data-skin="cosmos"]').click()`);
    const ap1 = await read(`({
      palette: document.documentElement.dataset.qcPalette,
      skin: document.documentElement.dataset.qcSkin,
      title: document.getElementById('appearanceTitle').textContent
    })`);
    assert.equal(ap1.palette, 'moon');
    assert.equal(ap1.skin, 'cosmos');
    assert.ok(ap1.title.includes('星际漫游') && ap1.title.includes('月光蓝'));
    results.push(`10 palettes & ${ap0.skins} live skins`);

    // 1a-2. 字体：只列本机可用字体，能切字体栈、能调字重
    const ft0 = await read(`({
      cards: document.querySelectorAll('[data-font]').length,
      weights: document.querySelectorAll('[data-weight]').length,
      ready: Object.entries(window.QCTheme.fontReady).filter(([, v]) => v).map(([k]) => k)
    })`);
    assert.ok(ft0.cards >= 1, '字体列表至少要有一项');
    assert.equal(ft0.weights, 4, '字重应有 4 档（细/常规/中粗/加粗）');
    assert.ok(ft0.ready.includes('system'), '系统默认始终可用');
    if (ft0.ready.length > 1) {
      const pick = ft0.ready.find((id) => id !== 'system');
      await read(`document.querySelector('[data-font="${pick}"]').click(); document.querySelector('[data-weight="600"]').click()`);
      const ft1 = await read(`({
        font: getComputedStyle(document.documentElement).getPropertyValue('--qc-display-font'),
        weight: getComputedStyle(document.documentElement).getPropertyValue('--qc-font-weight').trim(),
        pressed: document.querySelector('[data-font="${pick}"]').getAttribute('aria-pressed')
      })`);
      assert.ok(ft1.font.length > 3, '选字体后 --qc-display-font 要真的有字体栈');
      assert.equal(ft1.weight, '600', '字重要写进 --qc-font-weight');
      assert.equal(ft1.pressed, 'true');
    }
    results.push('fonts & weights');

    // 1b. 启动与更新：入口在主设置，不在好友面板
    await read(`document.querySelector('[data-pane="startup"]').click()`);
    await pause(150);
    const su = await read(`({
      autoStart: document.getElementById('swAutoStart').classList.contains('on'),
      autoJoin: document.getElementById('swAutoJoin').classList.contains('on'),
      mode: document.getElementById('updMode').value,
      every: document.getElementById('updEvery').value,
      base: document.getElementById('updBase').value,
      status: document.getElementById('updStatus').textContent
    })`);
    assert.equal(su.autoStart, false, '开机自启默认关');
    assert.equal(su.autoJoin, true, '启动回房默认开');
    assert.equal(su.mode, 'notify');
    assert.equal(su.every, '60');
    assert.equal(su.base, '');
    assert.ok(su.status.includes('0.23.1'), '加载时要显示当前版本：' + su.status);

    await read(`
      document.getElementById('swAutoStart').click();
      document.getElementById('updMode').value = 'auto';
      document.getElementById('updEvery').value = '15';
      document.getElementById('updCheck').click();
    `);
    await pause(160);
    assert.equal(await read(`window.__updChecks`), 1, '「立即检查」要能点');
    results.push('startup & update live in main settings');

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

    /* 3b. 提醒：每一个都必须有开关，点了立刻写盘；总开关关掉子项变灰 */
    const remind = await read(`(() => {
      const ids = ['swDDiet','swDWater','swDFruit','swDVeg','swDProtein','swDLog','swDEmpty','swDDaily','swDMicro'];
      return ids.map((id) => {
        const el = document.getElementById(id);
        return { id, ok: !!el, on: !!(el && el.classList.contains('on')), label: el ? el.getAttribute('aria-label') : '' };
      });
    })()`);
    for (const r of remind) {
      assert.ok(r.ok, '缺少提醒开关：' + r.id);
      assert.equal(r.on, true, r.id + ' 默认应该开着');
      assert.ok(r.label, r.id + ' 要有 aria-label');
    }
    results.push('reminder switches present');

    await read(`document.getElementById('swDLog').click()`);
    await pause(60);
    let lastDiet = await read(`window.__dietSaved.filter((x) => x[0] === 'settings').pop()`);
    assert.equal(lastDiet[1].remindLog, false, '饭点记录提醒点一下就要写盘（不用点保存）');
    assert.equal(await read(`document.querySelector('#swDWater').closest('.swrow').classList.contains('mute')`), false,
      '总开关还开着时子项不该变灰');

    await read(`document.getElementById('swDDiet').click()`);
    await pause(60);
    lastDiet = await read(`window.__dietSaved.filter((x) => x[0] === 'settings').pop()`);
    assert.equal(lastDiet[1].remindDiet, false, '总开关点一下就要写盘');
    assert.equal(await read(`['swDWater','swDLog','swDMicro'].every((id) => document.getElementById(id).closest('.swrow').classList.contains('mute'))`),
      true, '总开关关掉后子项要变灰');

    await read(`document.getElementById('swDDiet').click()`);
    await read(`document.getElementById('swDLog').click()`);
    await pause(60);
    results.push('reminder instant save + mute');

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
      document.getElementById('dWeight').value = '68';
      document.getElementById('dDeficit').value = '300';
      document.getElementById('swDWater').click();
      document.getElementById('swDFast').click();
      document.getElementById('swAutoPage').click();
      /* 信箱：先开总开关，才能开「可被发现」 */
      document.getElementById('swMailbox').click();
      document.getElementById('swDiscover').click();
      document.getElementById('swMailKeep').click();
      document.getElementById('mailRelays').value = 'wss://relay.example';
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
    assert.equal(saved.appearancePalette, 'moon', '配色要一起保存');
    assert.equal(saved.appearanceSkin, 'cosmos', '特色皮肤要一起保存');
    assert.ok(typeof saved.appearanceFont === 'string' && saved.appearanceFont.length > 0, '字体要一起保存');
    assert.equal(saved.appearanceFontWeight, 600, '字重要一起保存');
    assert.equal(saved.eveningReview, true, '每晚待办回顾要跟着保存');
    assert.equal(saved.focusNotice, true, '专注结束通知要跟着保存');
    assert.equal(saved.shotMode, true, '截图开关要一起保存');
    assert.equal(saved.visionModel, 'gpt-4o-mini');
    assert.equal(saved.visionBaseUrl, 'https://api.openai.com/v1');
    assert.equal(saved.visionApiKey, 'sk-vis');
    assert.equal(saved.peerAutoStart, true, '开机自启要跟着保存');
    assert.equal(saved.peerAutoJoin, true, '启动回房要跟着保存');
    assert.equal(saved.peerUpdateMode, 'auto', '更新方式要跟着保存');
    assert.equal(saved.peerUpdateEvery, 15, '检查频率要跟着保存');
    assert.equal(saved.peerMailbox, true, '信箱开关要跟着保存');
    assert.equal(saved.peerDiscoverable, true, '可被发现要跟着保存');
    assert.equal(saved.peerKeepPendingText, true, '保留正文要跟着保存');
    assert.equal(saved.peerAcceptRequests, true, '陌生人提醒要跟着保存');
    assert.equal(saved.peerMailRelays, 'wss://relay.example', '自定义中继要跟着保存');
    results.push('save payload');

    /* 关信箱必须联动关掉「可被发现」：没有信箱就发不出绑定 */
    await read(`document.getElementById('swMailbox').click()`);
    const linked = await read(`({
      box: document.getElementById('swMailbox').classList.contains('on'),
      discover: document.getElementById('swDiscover').classList.contains('on')
    })`);
    assert.equal(linked.box, false);
    assert.equal(linked.discover, false, '关信箱要顺手关掉可被发现');
    results.push('mailbox link');

    const dietSaved = await read(`window.__dietSaved`);
    const prof = dietSaved.find((x) => x[0] === 'profile');
    /* 提醒开关点了会立刻写一次，所以取最后一次（= 点「保存」时那份完整状态） */
    const dset = dietSaved.filter((x) => x[0] === 'settings').pop();
    assert.ok(prof, '饮食档案要一起保存');
    assert.equal(prof[1].weightKg, 68);
    assert.equal(prof[1].deficit, 300);
    assert.ok(dset, '饮食提醒开关要一起保存');
    assert.equal(dset[1].remindWater, false, '关掉的喝水提醒要传下去');
    assert.equal(dset[1].fastPlan, '16:8', '16:8 轻断食要跟着保存');
    assert.equal(dset[1].remindLog, true, '最后又开回来了');
    assert.equal(dset[1].remindDiet, true, '总开关最后是开的');
    assert.equal(typeof dset[1].remindDaily, 'boolean', '营养日报要一起带上');
    assert.equal(typeof dset[1].remindEmptyCalorie, 'boolean', '空热量要一起带上');
    assert.equal(typeof dset[1].remindMicro, 'boolean', '微量营养要一起带上');
    results.push('diet profile payload');

    await pause(200);
    const afterSave = await read(`({ msg: document.getElementById('msg').textContent, closed: window.__closed })`);
    assert.equal(afterSave.closed, 0, '保存成功后要留在设置窗，不能自己关掉');
    assert.equal(afterSave.msg, '已保存');
    results.push('save stays open');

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

    // 6. 扩展离线：改普通设置不该提「浏览器」
    await reload();
    w.webContents.send('test:offline');
    await pause(100);
    await read(`document.getElementById('save').click()`);
    await pause(220);
    const plain = await read(`({ msg: document.getElementById('msg').textContent, closed: window.__closed })`);
    assert.equal(plain.msg, '已保存', '普通设置保存成功就只说已保存：' + plain.msg);
    assert.ok(!plain.msg.includes('浏览器'), '不该把浏览器扩展的事塞给普通设置');
    assert.equal(plain.closed, 0);

    // 改了答题相关字段，才说明扩展连上后会同步
    await read(`document.getElementById('swShot').click(); document.getElementById('save').click()`);
    await pause(220);
    const answerMsg = await read(`document.getElementById('msg').textContent`);
    assert.ok(answerMsg.includes('浏览器扩展'), '答题设置才提扩展：' + answerMsg);
    results.push('offline message only for answer fields');

    console.log('SETTINGS_UI_OK ' + JSON.stringify(results));
  } catch (e) {
    console.error('SETTINGS_UI_FAIL ' + (e && e.stack || e));
    process.exitCode = 1;
  } finally {
    if (w && !w.isDestroyed()) w.destroy();
    app.quit();
  }
});
