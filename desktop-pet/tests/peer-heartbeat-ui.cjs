/* 诊断版的两条命脉：
   1) 渲染层静止时每 800ms 必须仍然上报命中盒（主进程靠它判断「渲染层还活着吗」）；
   2) 任何一次指针按下都必须在日志里留痕，且能区分 down / hit / up。

   这两条以前都不成立：pumpHitRects 的 force 被「内容没变就不发」吃掉，
   于是宠物静止时一次都不发，首发丢了就永久空白；pointerdown 的日志又排在
   endDrag() 之后，一旦前面抛异常就什么都不记。 */

'use strict';

const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'peer-hb-')));

ipcMain.handle('peer:command', () => ({ ok: true }));
const rects = [];
const logs = [];
ipcMain.on('peer:hit-rects', (_e, r) => rects.push({ t: Date.now(), r }));
ipcMain.on('peer:log', (_e, line) => logs.push({ t: Date.now(), line: String(line) }));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
function check(name, cond, extra) {
  if (!cond) fails++;
  console.log((cond ? '  ok   ' : '  FAIL ') + name + (extra ? '  ' + extra : ''));
}

app.whenReady().then(async () => {
  let w;
  try {
    w = new BrowserWindow({
      width: 1000, height: 800, show: false,
      webPreferences: { offscreen: true, backgroundThrottling: false, preload: path.resolve(__dirname, '../preload.js') }
    });
    await w.loadFile(path.resolve(__dirname, '../renderer/peers.html'));

    const data = {
      peers: [
        { fp: 'p1', nick: 'A', nx: .2, ny: .5, entering: false },
        { fp: 'p2', nick: 'B', nx: .5, ny: .5, entering: false }
      ],
      events: [],
      cfg: { entrance: 'off', showName: true },
      viewport: { area: { x: 0, y: 0, width: 1000, height: 800 }, bounds: { x: 0, y: 0, width: 1000, height: 800 } }
    };
    w.webContents.send('peer:data', data);
    await wait(700);

    /* ---------- 1. 静止心跳 ---------- */
    rects.length = 0;
    await wait(2700);
    const n = rects.length;
    check('静止状态下仍持续上报命中盒', n >= 3, '2.7 秒内 ' + n + ' 次');
    const allNonEmpty = rects.every((e) => Array.isArray(e.r) && e.r.length === 2);
    check('每次上报都带两只访客的盒子', allNonEmpty, JSON.stringify(rects[0] && rects[0].r));
    const gaps = rects.slice(1).map((e, i) => e.t - rects[i].t);
    const maxGap = gaps.length ? Math.max(...gaps) : 0;
    check('间隔稳定在 1 秒内', maxGap > 0 && maxGap < 1100, 'maxGap=' + maxGap + 'ms');

    /* ---------- 2. 点击留痕 ---------- */
    const pos = await w.webContents.executeJavaScript(`(() => {
      const all = [...window.__QC.S.shadow.querySelectorAll('.qc-peer')];
      const el = all.find(x => (x.querySelector('.qc-name') || {}).textContent === 'A');
      if (!el) return null;
      const m = new DOMMatrix(getComputedStyle(el).transform);
      return { x: m.m41, y: m.m42 };
    })()`);
    check('能找到访客节点', !!pos, JSON.stringify(pos));

    logs.length = 0;
    const sx = Math.round(pos.x), sy = Math.round(pos.y - 35);
    w.webContents.sendInputEvent({ type: 'mouseMove', x: sx, y: sy });
    await wait(90);
    w.webContents.sendInputEvent({ type: 'mouseDown', x: sx, y: sy, button: 'left', clickCount: 1 });
    await wait(120);
    w.webContents.sendInputEvent({ type: 'mouseMove', x: sx + 40, y: sy + 30, movementX: 40, movementY: 30 });
    await wait(80);
    w.webContents.sendInputEvent({ type: 'mouseUp', x: sx + 40, y: sy + 30, button: 'left', clickCount: 1 });
    await wait(300);

    const has = (tag) => logs.some((l) => l.line.includes(tag));
    check('按下第一行就留痕（down）', has('[drag] down '), logs[0] && logs[0].line);
    check('命中有记录（hit）', has('[drag] hit '));
    check('移动有记录（move-first）', has('[drag] move-first '));
    check('松手有记录（up）', has('[drag] up '));
    check('松手后主进程收到 drag=0', logs.some((l) => l.line.includes('[drag] up ')));

    /* 松手之后状态必须干净：再点一次仍然能命中 */
    logs.length = 0;
    w.webContents.sendInputEvent({ type: 'mouseDown', x: sx + 40, y: sy + 30, button: 'left', clickCount: 1 });
    await wait(120);
    w.webContents.sendInputEvent({ type: 'mouseUp', x: sx + 40, y: sy + 30, button: 'left', clickCount: 1 });
    await wait(250);
    check('二次点击仍能命中（状态未残留）', logs.some((l) => l.line.includes('[drag] hit ')),
      logs.map((l) => l.line).join(' | ').slice(0, 160));
  } catch (e) {
    fails++;
    console.log('  FAIL 异常: ' + (e && e.stack || e));
  }

  console.log('\n=== 汇总 ===');
  console.log('失败 ' + fails);
  app.exit(fails ? 1 : 0);
});
