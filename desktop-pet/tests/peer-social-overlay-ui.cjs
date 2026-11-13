/* 访客层新增能力验收：木牌、悬停活动、叮的铃铛、照片气泡、
 * 撤回收泡，以及「恶作剧演在自己身上」。
 * 运行：node_modules/.bin/electron tests/peer-social-overlay-ui.cjs
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'peer-social-overlay-')));

const calls = [];
ipcMain.handle('peer:command', (_e, a, q) => {
  calls.push({ a, q });
  return { ok: true };
});
ipcMain.on('peer:mouse', () => {});
ipcMain.on('peer:hit-rects', () => {});
ipcMain.on('peer:drag', () => {});
ipcMain.on('peer:log', () => {});
const ctxCalls = [];
ipcMain.on('peer:context', (_e, fp) => ctxCalls.push(String(fp)));

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const vp = { area: { x: 0, y: 0, width: 1000, height: 800 }, bounds: { x: 0, y: 0, width: 1000, height: 800 } };

function snap(events) {
  return {
    peers: [
      { fp: 'p1', nick: '阿满', nx: 0.3, ny: 0.7, st: 'idle', note: '去睡觉了', act: 'video', actn: '哔哩哔哩', entering: false, state: 'present' },
      { fp: 'p2', nick: '老陈', nx: 0.6, ny: 0.7, st: 'idle', note: '', act: '', entering: false, state: 'present' }
    ],
    events: events || [],
    chat: [],
    self: { skin: 'blue', wear: {}, st: 'idle', md: '', nx: 0.8, ny: 0.8 },
    cfg: { entrance: 'off', showName: true, greet: false, petScale: 1, allowPat: true },
    viewport: vp
  };
}

app.whenReady().then(async () => {
  let w;
  try {
    w = new BrowserWindow({
      width: 1000, height: 800, show: false,
      webPreferences: { offscreen: true, backgroundThrottling: false, preload: path.resolve(__dirname, '../preload.js') }
    });
    const errors = [];
    w.webContents.on('console-message', (_e, level, message) => {
      if (level >= 2 && !/Electron Security Warning|Content-Security-Policy/.test(String(message))) errors.push(message);
    });
    await w.loadFile(path.resolve(__dirname, '../renderer/peers.html'));
    await wait(700);
    w.webContents.send('peer:data', snap());
    await wait(900);

    const js = (code) => w.webContents.executeJavaScript(code);

    /* 木牌：有留言的那只有，没留言的没有 */
    const sign = await js(`(() => {
      const all = [...window.__QC.S.shadow.querySelectorAll('.qc-peer')];
      const a = all.find(n => n.dataset.fp === 'p1');
      const b = all.find(n => n.dataset.fp === 'p2');
      return {
        text: a && a.querySelector('.qc-sign-txt') ? a.querySelector('.qc-sign-txt').textContent : '',
        hasA: !!(a && a.dataset.sign === '1'),
        hasB: !!(b && b.dataset.sign === '1'),
        chip: a && a.querySelector('.qc-act-chip') ? a.querySelector('.qc-act-chip').textContent : ''
      };
    })()`);
    assert.equal(sign.text, '去睡觉了', '木牌要写对方的留言');
    assert.equal(sign.hasA, true);
    assert.equal(sign.hasB, false, '没留言的人不该有牌子');
    assert.ok(sign.chip.includes('正在哔哩哔哩'), '活动文案要只到软件名');

    /* 层叠：气泡长在 .qc-peer-scale 里面，而 scale() 会新建层叠上下文。
       这个盒子自己不写 z-index 就是 auto(0)，会被木牌的 z-index:2 整块盖住，
       表现就是「气泡显示在牌子下边」。这里锁死两者的相对层级。 */
    const z = await js(`(() => {
      const n = [...window.__QC.S.shadow.querySelectorAll('.qc-peer')].find(x => x.dataset.fp === 'p1');
      return {
        scale: Number(getComputedStyle(n.querySelector('.qc-peer-scale')).zIndex) || 0,
        sign: Number(getComputedStyle(n.querySelector('.qc-sign')).zIndex) || 0
      };
    })()`);
    assert.ok(z.scale > z.sign,
      '宠物和气泡必须压在木牌上面：scale=' + z.scale + ' 要大于 sign=' + z.sign);

    /* 悬停：鼠标放到头顶，活动气泡出现 */
    const rect = await js(`(() => {
      const n = [...window.__QC.S.shadow.querySelectorAll('.qc-peer')].find(x => x.dataset.fp === 'p1');
      const r = n.querySelector('.qc-bot').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    w.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(rect.x), y: Math.round(rect.y) });
    await wait(300);
    assert.equal(await js(`[...window.__QC.S.shadow.querySelectorAll('.qc-peer')].find(n=>n.dataset.fp==='p1').dataset.act`), '1');

    /* 右键某只桌宠：把 fp 上报给主进程弹菜单 */
    await js(`window.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, button: 2,
      clientX: ${Math.round(rect.x)}, clientY: ${Math.round(rect.y)}
    }))`);
    await wait(160);
    assert.equal(ctxCalls[ctxCalls.length - 1], 'p1', '右键要精确到是哪位朋友');

    /* 叮：铃铛 + 抖一下 */
    w.webContents.send('peer:data', snap([{ k: 'ding', fp: 'p1' }]));
    await wait(180);
    assert.equal(await js(`!!window.__QC.S.shadow.querySelector('.qc-bell')`), true, '叮的时候要有铃铛');
    assert.equal(await js(`[...window.__QC.S.shadow.querySelectorAll('.qc-peer')].find(n=>n.dataset.fp==='p1').dataset.ding`), '1');

    /* 表情：每个表情绑自己的动作，不再全部播同一个 magic */
    w.webContents.send('peer:data', snap([{ k: 'chat', fp: 'p1', mid: 'e1', nick: '阿满', text: '😂', emoji: true, ms: 3000 }]));
    await wait(160);
    assert.equal(await js(`[...window.__QC.S.shadow.querySelectorAll('.qc-peer')].find(n=>n.dataset.fp==='p1').querySelector('.qc-bot').dataset.performance`), 'dance', '😂 应该跳快乐扭扭舞');
    w.webContents.send('peer:data', snap([{ k: 'chat', fp: 'p1', mid: 'e2', nick: '阿满', text: '💤', emoji: true, ms: 3000 }]));
    await wait(160);
    assert.equal(await js(`[...window.__QC.S.shadow.querySelectorAll('.qc-peer')].find(n=>n.dataset.fp==='p1').querySelector('.qc-bot').dataset.performance`), 'float', '💤 应该飘起来');
    w.webContents.send('peer:data', snap([{ k: 'chat', fp: 'p1', mid: 'e3', nick: '阿满', text: '❤️', emoji: true, ms: 3000 }]));
    await wait(160);
    assert.equal(await js(`[...window.__QC.S.shadow.querySelectorAll('.qc-peer')].find(n=>n.dataset.fp==='p1').querySelector('.qc-bot').dataset.performance`), 'bloom', '❤️ 应该撒花');

    /* 照片气泡：缩略图 + 撤回后收掉 */
    w.webContents.send('peer:data', snap([{
      k: 'chat', fp: 'p1', mid: 'm1', nick: '阿满', text: '', ms: 6000,
      img: { id: 'img-abc123', thumb: PNG, w: 800, h: 600 }
    }]));
    await wait(250);
    assert.equal(await js(`!!window.__QC.S.shadow.querySelector('.qc-bot-bubble-img')`), true, '收到照片要有缩略图');

    w.webContents.send('peer:data', snap([{ k: 'recall', fp: 'p1', id: 'm1' }]));
    await wait(250);
    assert.equal(await js(`window.__QC.S.shadow.querySelector('.qc-bot-bubble').dataset.show`), undefined, '撤回后气泡要收掉');

    /* 自己的恶作剧：藏起本体、放替身、播完收干净 */
    const ghostAt = calls.length;
    w.webContents.send('peer:data', snap([{ k: 'prank-self', fp: '__self__', kind: 'giant' }]));
    await wait(500);
    const mid = await js(`(() => {
      const selfs = [...window.__QC.S.shadow.querySelectorAll('.qc-peer')].filter(n => n.dataset.self === '1' && n.dataset.fp === '__self_scene__');
      return selfs.length;
    })()`);
    assert.equal(mid, 1, '本地恶作剧应该演在自己的替身上');
    assert.ok(calls.slice(ghostAt).some((c) => c.a === 'ghost' && c.q && c.q.on === true), '播之前要先藏起本体');

    await wait(2400);
    const after = await js(`[...window.__QC.S.shadow.querySelectorAll('.qc-peer')].filter(n => n.dataset.fp === '__self_scene__').length`);
    assert.equal(after, 0, '播完替身要撤掉');
    assert.ok(calls.some((c) => c.a === 'ghost' && c.q && c.q.on === false), '播完要恢复本体');

    const dir = path.resolve(__dirname, '../../.tmp-ui');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'peer-social-overlay.png'), (await w.webContents.capturePage()).toPNG());

    if (errors.length) throw new Error('渲染层报错：' + errors.join(' | '));
    console.log('PASS social overlay: sign, hover activity, ding, emoji actions, photo bubble, recall, self prank');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (w) w.destroy();
    app.exit(process.exitCode || 0);
  }
});
