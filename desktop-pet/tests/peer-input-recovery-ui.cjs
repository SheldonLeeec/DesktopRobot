/* 3 个访客同时在场：逐个用真实鼠标事件拖动，验证每只都能被抓起来 */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'peer-multi-drag-')));
ipcMain.handle('peer:command', () => ({ ok: true }));
const mouse = [];
const heartbeats=[];
ipcMain.on('peer:hit-rects',(_e,_rects,input)=>heartbeats.push(input));
ipcMain.on('peer:mouse', (_e, on) => mouse.push(on));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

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
        { fp: 'p2', nick: 'B', nx: .4, ny: .5, entering: false },
        { fp: 'p3', nick: 'C', nx: .6, ny: .5, entering: false }
      ],
      events: [],
      cfg: { entrance: 'off', showName: true },
      viewport: { area: { x: 0, y: 0, width: 1000, height: 800 }, bounds: { x: 0, y: 0, width: 1000, height: 800 } }
    };

    const read = (nick) => w.webContents.executeJavaScript(`(() => {
      const all = [...window.__QC.S.shadow.querySelectorAll('.qc-peer')];
      const n = all.find(x => (x.querySelector('.qc-name') || {}).textContent === ${JSON.stringify(nick)});
      if (!n) return null;
      const m = new DOMMatrix(getComputedStyle(n).transform);
      return { x: m.m41, y: m.m42 };
    })()`);

    w.webContents.send('peer:data', data);
    await wait(900);

    const before = {};
    for (const nick of ['A', 'B', 'C']) {
      before[nick] = await read(nick);
      assert.ok(before[nick], '节点应存在: ' + nick);
      console.log(nick, 'start', JSON.stringify(before[nick]));
    }

    const drag = async (nick, dx, dy) => {
      const b = before[nick];
      const sx = Math.round(b.x), sy = Math.round(b.y - 35);
      w.webContents.sendInputEvent({ type: 'mouseMove', x: sx, y: sy });
      await wait(90);
      w.webContents.sendInputEvent({ type: 'mouseDown', x: sx, y: sy, button: 'left', clickCount: 1 });
      w.webContents.sendInputEvent({ type: 'mouseMove', x: sx + dx, y: sy + dy, movementX: dx, movementY: dy });
      await wait(80);
      w.webContents.sendInputEvent({ type: 'mouseUp', x: sx + dx, y: sy + dy, button: 'left', clickCount: 1 });
      await wait(140);
      return read(nick);
    };

    /* 第二、第三只才是用户说拖不动的；三只都试一遍 */
    const hit = [];
    const cases = [['B', 60, 40], ['C', -70, 30], ['A', 40, -30]];
    for (const [nick, dx, dy] of cases) {
      const after = await drag(nick, dx, dy);
      const b = before[nick];
      const ok = after && Math.abs(after.x - (b.x + dx)) < 4 && Math.abs(after.y - (b.y + dy)) < 4;
      hit.push({ nick, ok, after });
      console.log(nick, 'after', JSON.stringify(after), ok ? 'MOVED' : 'STUCK');
    }

    // A lost pointer-up / focus switch must not lock any visitor on the next drag.
    before.B = await read('B');
    const b=before.B;
    w.webContents.sendInputEvent({type:'mouseMove',x:Math.round(b.x),y:Math.round(b.y-35)});
    w.webContents.sendInputEvent({type:'mouseDown',x:Math.round(b.x),y:Math.round(b.y-35),button:'left',clickCount:1});
    await wait(900);
    assert.ok(heartbeats.some(h=>h&&h.dragging===true),'drag state is refreshed in heartbeat');
    await w.webContents.executeJavaScript(`window.dispatchEvent(new Event('blur'))`);
    w.webContents.sendInputEvent({type:'mouseUp',x:Math.round(b.x),y:Math.round(b.y-35),button:'left',clickCount:1});
    await wait(900);
    assert.equal(heartbeats.at(-1).dragging,false,'focus loss clears main-process drag state');
    const again=await drag('B',-30,-20);
    assert.ok(Math.abs(again.x-(b.x-30))<4,'visitor remains draggable after focus loss');

    const allOk = hit.every((h) => h.ok);
    console.log('mouse events seen:', JSON.stringify(mouse.slice(0, 8)));
    assert.ok(allOk, '每一只访客都必须能被单独拖动: ' + JSON.stringify(hit));
    /* 松手时光标还停在宠物上，保持接管是正确行为；移到远处才该恢复穿透 */
    w.webContents.sendInputEvent({ type: 'mouseMove', x: 30, y: 30 });
    await wait(350);
    assert.ok(mouse.includes(true), '拖动时必须接管鼠标');
    assert.equal(mouse.at(-1), false, '移开后恢复桌面穿透');
    console.log('PASS 3 个访客均可独立拖动');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    if (w) w.destroy();
    app.exit(process.exitCode || 0);
  }
});
