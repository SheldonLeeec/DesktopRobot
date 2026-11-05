/* 史诗表演端到端：扩窗、机器人不动、节点预算、收窗兜底、衣橱不裁 */
const { app, BrowserWindow, ipcMain, screen } = require('electron');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert/strict');
const { FocusEngine } = require('../focus-engine');
const { createStage } = require('../stage');
const engine = new FocusEngine();
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'pet-epic-'));
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'pet-epic-profile-')));
app.on('window-all-closed', () => {});
ipcMain.handle('focus:command', (_, a, v) => engine.command(a, v));

const root = path.resolve(__dirname, '..'), checks = [], errors = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (w, js) => w.webContents.executeJavaScript(js);
let pet, studio, stage;
let forceFlat = false, responseDelay = 0;
const PET_BOX = { left: 450, top: 315, right: 525, bottom: 393 };
const ZOOM = 1.5;

function win(w, h, opts = {}) {
  const v = new BrowserWindow({
    width: w, height: h, show: false, frame: false, transparent: true, ...opts,
    webPreferences: { offscreen: true, backgroundThrottling: false, preload: path.join(root, 'preload.js') }
  });
  v.webContents.on('console-message', (_e, level, msg) => { if (level === 3) errors.push(msg); });
  return v;
}
async function shot(w, name) {
  w.webContents.invalidate(); await wait(420);
  fs.writeFileSync(path.join(output, name + '.png'), (await w.capturePage()).toPNG());
}
console.log('Epic artifacts:', output);

app.whenReady().then(async () => {
  try {
    pet = win(990, 520);
    pet.setPosition(300, 240);                       // 留出头顶空间
    await pet.loadFile(path.join(root, 'renderer/index.html'));
    await pet.webContents.setZoomFactor(ZOOM);
    stage = createStage({
      getWin: () => pet,
      screen,
      petBox: PET_BOX,
      zoom: ZOOM,
      onReset: (r) => { try { pet.webContents.send('pet:stage-reset', r); } catch (e) {} }
    });
    ipcMain.handle('pet:stage', async (e, req = {}) => {
      if (forceFlat) return { ok: true, mode: 'flat', granted: 0 };
      const result = stage.acquire({ id: req.id, want: req.want, mode: req.mode, ttl: req.ttl });
      const delay = responseDelay;
      if (delay) await wait(delay);
      return result;
    });
    ipcMain.on('pet:stage-end', () => stage.restore('renderer'));
    await wait(320);

    const base = pet.getBounds();
    const botScreen = async () => run(pet, `(()=>{const r=__QC.mascot.getEl().getBoundingClientRect();return r.top;})()`);

    const ids = await run(pet, 'Object.keys(__QC.motion.actions)');
    assert.equal(ids.length, 38);
    const epics = await run(pet, `Object.entries(__QC.motion.actions).filter(([k,a])=>a.tier==='epic').map(([k,a])=>[k,a.ms])`);
    assert.equal(epics.length, 16);
    for (const [id, ms] of epics) assert.ok(ms >= 6000 && ms <= 9000, id + ' duration ' + ms);
    checks.push('38 actions, 16 epics between 6 and 9 seconds');

    const top0 = await botScreen();
    assert.equal(await run(pet, `__QC.motion.perform('rocket',{quiet:true})`), true);
    await wait(500);
    const grown = pet.getBounds();
    assert.ok(grown.height > base.height + 100, 'window should grow: ' + grown.height);
    assert.equal(grown.y, base.y - (grown.height - base.height));
    assert.equal(grown.y + grown.height, base.y + base.height, 'bottom edge must not move');
    const top1 = await botScreen();
    assert.ok(Math.abs((grown.y + top1 * ZOOM) - (base.y + top0 * ZOOM)) <= 0.6, 'robot must not move on screen');
    const state = await run(pet, `(()=>{const n=__QC.mascot.getEl();return {stage:n.dataset.stage,viewH:innerHeight,layer:n.querySelectorAll('.qc-epic').length};})()`);
    assert.equal(state.stage, 'full');
    assert.ok(state.layer >= 2, 'two epic layers');
    checks.push('rocket requests a taller stage, the window grows upward and the robot stays put');

    const cssH = await run(pet, `(()=>{const n=__QC.mascot.getEl();const d=document.createElement('div');d.style.cssText='position:absolute;height:var(--stage-h);left:-9999px';n.append(d);const h=d.getBoundingClientRect().height;d.remove();return h;})()`);
    assert.ok(cssH > 360, 'stage-h should follow the taller window: ' + cssH);

    for (const [id] of epics) {
      await run(pet, `__QC.motion.perform(${JSON.stringify(id)},{quiet:true})`);
      await wait(80);
      const budget = await run(pet, `(()=>{const n=__QC.mascot.getEl();const roots=n.querySelectorAll('.qc-epic');return {nodes:n.querySelectorAll('.qc-epic *').length,layers:roots.length,big:[...roots].every(r=>r.children.length<=12)};})()`);
      assert.ok(budget.nodes <= 130, id + ' nodes ' + budget.nodes);
      assert.ok(budget.layers >= 1 && budget.layers <= 2, id + ' layers ' + budget.layers);
      assert.ok(budget.big, id + ' too many direct children');
      await run(pet, `__QC.motion.cancel(__QC.mascot.getEl())`);
      await wait(60);
    }
    checks.push('every epic stays inside the node and layer budget');

    await wait(260);
    assert.equal(pet.getBounds().height, base.height, 'window must shrink after cancel');
    assert.equal(await run(pet, `__QC.mascot.getEl().querySelectorAll('.qc-epic').length`), 0);
    checks.push('cancel removes the scene and puts the window back');

    responseDelay = 220;
    await run(pet, `__QC.motion.perform('rocket',{quiet:true})`);
    await wait(60);
    assert.equal(await run(pet, `__QC.mascot.getEl().dataset.preparing`), '1');
    await run(pet, `__QC.motion.cancel(__QC.mascot.getEl())`);
    responseDelay = 0;
    await run(pet, `__QC.motion.perform('storm',{quiet:true})`);
    await wait(300);
    assert.equal(await run(pet, `__QC.mascot.getEl().dataset.performance`), 'storm');
    assert.ok(pet.getBounds().height > base.height, 'stale reply must not close the new stage');
    await run(pet, `__QC.motion.cancel(__QC.mascot.getEl())`);
    await wait(60);
    checks.push('pending scenes pause; a cancelled request cannot close the next scene');

    forceFlat = true;
    await run(pet, `__QC.motion.perform('rocket',{quiet:true})`);
    await wait(100);
    assert.equal(await run(pet, `__QC.mascot.getEl().dataset.performance`), 'space');
    assert.equal(await run(pet, `__QC.mascot.getEl().querySelectorAll('.qc-epic').length`), 0);
    assert.equal(pet.getBounds().height, base.height);
    await run(pet, `__QC.motion.cancel(__QC.mascot.getEl())`);
    forceFlat = false;
    checks.push('no headroom uses a compact action instead of flying offscreen');

    // 自动收尾：把时长改短，等它自己结束
    await run(pet, `__QC.motion.actions.aurora.ms=1200;__QC.motion.perform('aurora',{quiet:true})`);
    await wait(700);
    assert.ok(pet.getBounds().height > base.height, 'should be expanded while playing');
    await wait(1100);
    assert.equal(pet.getBounds().height, base.height);
    assert.equal(await run(pet, `!!__QC.mascot.getEl().dataset.performance`), false);
    checks.push('an epic that ends on its own also restores the window');

    // 中途被打断
    await run(pet, `__QC.motion.perform('rocket',{quiet:true})`);
    await wait(420);
    assert.ok(pet.getBounds().height > base.height);
    await run(pet, `__QC.mascot.getEl().dataset.dragging='1'`);
    await wait(120);
    assert.equal(await run(pet, `!!__QC.mascot.getEl().dataset.performance`), false);
    assert.equal(pet.getBounds().height, base.height);
    await run(pet, `delete __QC.mascot.getEl().dataset.dragging`);
    checks.push('interrupting an epic (drag) closes the stage too');

    // 主进程兜底：渲染层不发结束信号
    await run(pet, `window.petAPI.stageRequest({id:'ghost',mode:'max',ttl:500})`);
    await wait(250);
    assert.ok(pet.getBounds().height > base.height, 'ghost stage should be open');
    await wait(600);
    assert.equal(pet.getBounds().height, base.height, 'ttl must restore the window');
    checks.push('a forgotten stage request is restored by the ttl guard');

    // 减少动态效果：不建 DOM、不扩窗
    pet.webContents.debugger.attach('1.3');
    await pet.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    assert.equal(await run(pet, `__QC.motion.perform('fireworks',{quiet:true})`), true);
    await wait(200);
    assert.equal(pet.getBounds().height, base.height);
    assert.equal(await run(pet, `__QC.mascot.getEl().querySelectorAll('.qc-epic').length`), 0);
    pet.webContents.debugger.detach();
    checks.push('reduced motion still answers true, with no scene and no window resize');

    // 衣橱预览：史诗动作要切换舞台，且所有场景元素都在舞台内
    studio = win(900, 800);
    await studio.loadFile(path.join(root, 'renderer/wardrobe.html'));
    await wait(260);
    for (const [id] of epics) {
      const res = await run(studio, `(()=>{
        const Q=__QC,st=Q.S.shadow.querySelector('.stage'),hero=Q.S.shadow.querySelector('.hero-bot');
        Q.motion.preview(hero,${JSON.stringify(id)});
        return new Promise(r=>setTimeout(()=>{
          const s=st.getBoundingClientRect();
          // 整块背景有意出血（被 overflow 裁掉才是对的）；还没出场（opacity 0）的也不算
          const all=[...hero.querySelectorAll('.qc-epic *')].filter(n=>n.getClientRects().length);
          const vis=(n)=>{let o=1,e=n;while(e&&e!==hero){o*=+getComputedStyle(e).opacity;e=e.parentElement;}return o;};
          let out=0,bad=[];for(const n of all){const b=n.getBoundingClientRect();
            if(vis(n)<0.05)continue;
            if(b.right<s.left||b.left>s.right||b.bottom<s.top||b.top>s.bottom){out++;bad.push(n.getAttribute('class')||n.tagName);}}
          r({epic:st.dataset.epic,out,total:all.length,bad:bad.slice(0,4),h:st.getBoundingClientRect().height});
        },260));
      })()`);
      assert.equal(res.epic, '1', id + ' should switch the wardrobe stage');
      assert.ok(res.h >= 290, id + ' stage height ' + res.h);
      assert.equal(res.out, 0, id + ' visible elements outside the stage: ' + JSON.stringify(res.bad));
      await run(studio, `__QC.motion.cancel(__QC.S.shadow.querySelector('.hero-bot'))`);
    }
    checks.push('the wardrobe stage grows for epics and keeps the scene inside');
    await run(studio, `__QC.motion.preview(__QC.S.shadow.querySelector('.hero-bot'),'rocket')`);
    await wait(600); await shot(studio, 'epic-wardrobe');
    await run(studio, `__QC.motion.cancel(__QC.S.shadow.querySelector('.hero-bot'))`);

    await run(pet, `__QC.motion.perform('rocket')`);
    await wait(2600); await shot(pet, 'epic-stage-expanded');
    await run(pet, `__QC.motion.cancel(__QC.mascot.getEl())`);

    assert.deepEqual(errors, []);
    checks.push('no renderer errors');
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ ok: true, checks }, null, 2));
  } catch (e) {
    process.exitCode = 1;
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ ok: false, error: e.stack, checks }, null, 2));
    console.error(e.stack);
  } finally {
    pet?.destroy(); studio?.destroy(); app.exit(process.exitCode || 0);
  }
});
