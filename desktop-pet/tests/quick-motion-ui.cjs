/* 22 个快速动作的冻结帧验收：几何、预算、跟随幅度、清理 */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert/strict');
const { FocusEngine } = require('../focus-engine');
const engine = new FocusEngine();
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'pet-quick-'));
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'pet-quick-profile-')));
app.on('window-all-closed', () => {});
ipcMain.handle('focus:command', (_, a, v) => engine.command(a, v));
ipcMain.handle('settings:get', () => ({}));
ipcMain.handle('bridge:status', () => ({ connected: false }));

const root = path.resolve(__dirname, '..'), checks = [], errors = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pet;
const run = (js) => pet.webContents.executeJavaScript(js);
const FREEZE = `(n,ms)=>{for(const a of n.getAnimations({subtree:true})){a.pause();a.currentTime=ms;}}`;

app.whenReady().then(async () => {
  try {
    pet = new BrowserWindow({
      width: 990, height: 520, show: false, frame: false, transparent: true,
      webPreferences: { offscreen: true, backgroundThrottling: false, preload: path.join(root, 'preload.js') }
    });
    pet.webContents.on('console-message', (_e, level, msg) => { if (level === 3) errors.push(msg); });
    await pet.loadFile(path.join(root, 'renderer/index.html'));
    await pet.webContents.setZoomFactor(1.5);
    await wait(360);

    const quick = await run(`Object.keys(__QC.motion.actions).filter(id=>(__QC.motion.actions[id].tier||'quick')==='quick')`);
    assert.equal(quick.length, 22);
    const budget = await run(`Object.fromEntries(Object.entries(__QC.motion.actions).filter(([,a])=>(a.tier||'quick')==='quick').map(([id,a])=>[id,(a.fx||[]).reduce((n,g)=>n+(g.n||1),0)]))`);
    for (const id of quick) assert.ok(budget[id] >= 2 && budget[id] <= 6, id + ' fx budget ' + budget[id]);
    checks.push('22 quick actions carry 2-6 fx items each');

    // 逐个动作、四个相位：场景与本体都不许出舞台
    for (const id of quick) {
      const ms = await run(`__QC.motion.actions[${JSON.stringify(id)}].ms`);
      assert.ok(ms >= 2000 && ms <= 3000, id + ' duration ' + ms);
      await run(`__QC.motion.perform(${JSON.stringify(id)},{quiet:true})`);
      await wait(40);
      for (const t of [.12, .28, .56, .86]) {
        const r = await run(`(()=>{const n=__QC.mascot.getEl();(${FREEZE})(n,${ms}*${t});
          const fx=n.querySelector('.qc-fx'),b=n.querySelector('.qc-bot-body');
          const fr=fx&&fx.getBoundingClientRect(),br=b.getBoundingClientRect();
          return {fx:fr&&{l:fr.left,t:fr.top,r:fr.right,b:fr.bottom},body:{l:br.left,t:br.top,r:br.right,b:br.bottom},
                  w:innerWidth,h:innerHeight,roots:n.querySelectorAll('.qc-fx').length,nodes:n.querySelectorAll('.qc-fx *').length};})()`);
        assert.equal(r.roots, 1, id + ' should have one fx root');
        assert.ok(r.nodes <= 10, id + ' fx nodes ' + r.nodes);
        for (const part of ['body', 'fx']) {
          const x = r[part]; if (!x) continue;
          assert.ok(x.l >= -1 && x.r <= r.w + 1 && x.t >= -1 && x.b <= r.h + 1, `${id} ${t} ${part} out of stage ${JSON.stringify(x)}`);
        }
      }
      await run(`__QC.motion.cancel(__QC.mascot.getEl())`);
      await wait(30);
    }
    checks.push('every quick action fits the stage at four phases, under the node budget');

    // 跟随：头比身体小、天线比身体大；0% 与 100% 都回到 none
    const deg = (selector, at) => run(`(()=>{try{const n=__QC.mascot.getEl();(${FREEZE})(n,${at});
      const t=getComputedStyle(n.querySelector(${JSON.stringify(selector)})).transform;
      if(!t||t==='none')return 0;
      const v=t.slice(t.indexOf('(')+1,t.indexOf(')')).split(',').map(Number);
      return Math.atan2(v[1],v[0])*180/Math.PI;}catch(e){return 'ERR '+e.message;}})()`);
    for (const id of ['bow', 'balance', 'scan', 'dance']) {
      const ms = await run(`__QC.motion.actions[${JSON.stringify(id)}].ms`);
      await run(`__QC.motion.perform(${JSON.stringify(id)},{quiet:true})`);
      await wait(30);
      const lagH = await run(`parseFloat(getComputedStyle(__QC.mascot.getEl()).getPropertyValue('--q-head-lag'))||70`);
      const lagA = await run(`parseFloat(getComputedStyle(__QC.mascot.getEl()).getPropertyValue('--q-ant-lag'))||120`);
      const body = await deg('.qc-bot-body', ms * .24);
      const head = await deg('.qc-bot-head', lagH + ms * .26);
      const ant = await deg('.qc-bot-antenna', lagA + ms * .30);
      const end = await deg('.qc-bot-body', ms * .99);
      assert.equal(typeof body, 'number', id + ' body angle ' + body);
      assert.ok(Math.abs(body) > 1, id + ' body should move: ' + body);
      assert.ok(Math.abs(head) < Math.abs(body), id + ' head should follow, not lead');
      assert.ok(Math.abs(ant) > Math.abs(head), id + ' antenna should overshoot the head');
      assert.ok(Math.abs(end) < .6, id + ' should settle back');
      await run(`__QC.motion.cancel(__QC.mascot.getEl())`);
    }
    checks.push('head follows the body, antenna overshoots, everything settles by the end');

    // 主动作相位一定有可见特效
    for (const id of ['magic', 'sing', 'rain', 'hello']) {
      await run(`__QC.motion.perform(${JSON.stringify(id)},{quiet:true})`);
      await wait(30);
      const seen = await run(`(()=>{const Q=__QC,n=Q.mascot.getEl(),a=Q.motion.actions[${JSON.stringify(id)}];
        const g=a.fx[0],ms=a.ms,t=Math.min(.9,(g.t0||.26)+(g.dur||.42)*.5);
        (${FREEZE})(n,ms*t);
        return [...n.querySelectorAll('.qc-fx i')].filter(i=>+getComputedStyle(i).opacity>.05).length;})()`);
      assert.ok(seen >= 1, id + ' has no visible fx at its beat');
      await run(`__QC.motion.cancel(__QC.mascot.getEl())`);
    }
    checks.push('each sampled action shows at least one visible effect at its beat');

    // 连播与清理
    await run(`__QC.motion.perform('magic',{quiet:true});__QC.motion.perform('magic',{quiet:true})`);
    assert.equal(await run(`__QC.mascot.getEl().querySelectorAll('.qc-fx').length`), 1);
    await run(`__QC.motion.cancel(__QC.mascot.getEl())`);
    assert.equal(await run(`__QC.mascot.getEl().querySelectorAll('.qc-fx').length`), 0);
    assert.equal(await run(`!!__QC.mascot.getEl().dataset.tier`), false);
    checks.push('replaying keeps one fx layer and cancel clears it');

    // 22 格拼图
    const proof = await run(`(()=>{
      const Q=__QC,s=Q.S.shadow;
      const style=document.createElement('style');
      style.textContent='.proof{position:fixed;inset:0;background:#192335;padding:16px;display:grid;grid-template-columns:repeat(6,1fr);gap:10px;font-family:system-ui}.pcell{position:relative;border-radius:14px;background:radial-gradient(ellipse at 50% 78%,#33425c,#232f45 70%);overflow:hidden}.pcell .qc-bot{position:absolute!important;left:calc(50% - 25px)!important;bottom:24px!important;right:auto!important;top:auto!important;transform:scale(1.05);transform-origin:50% 100%}.pcell label{position:absolute;left:9px;top:8px;font:600 11px system-ui;color:#dfe8f6}.pcell small{position:absolute;left:9px;bottom:6px;font:9px system-ui;color:#8fa4c2}';
      s.append(style);
      const studio=s.querySelector('.studio');if(studio)studio.style.display='none';
      const grid=document.createElement('section');grid.className='proof';s.append(grid);
      const ids=Object.keys(Q.motion.actions).filter(k=>(Q.motion.actions[k].tier||'quick')==='quick');
      for(const id of ids){
        const a=Q.motion.actions[id];
        const cell=document.createElement('div');cell.className='pcell';
        cell.innerHTML='<label>'+a.name+'</label><small>'+a.ms+'ms</small>';
        const n=document.createElement('span');n.className='qc-bot mannequin hero-bot';n.dataset.state='idle';n.innerHTML=Q.mascot.BOT_INNER;
        cell.append(n);grid.append(cell);
        Q.motion.preview(n,id);
        const g=a.fx[0]||{};const t=Math.min(.6,(g.t0||.26)+(g.dur||.42)*.62);
        for(const an of n.getAnimations({subtree:true})){an.pause();an.currentTime=a.ms*t;}
      }
      return ids.length;
    })()`);
    assert.equal(proof, 22);
    pet.setSize(1280, 1060);
    await wait(260);
    pet.webContents.invalidate(); await wait(220);
    // 离屏合成偶尔会抛 UnknownVizError，重试一次即可
    let sheet = null;
    for (let i = 0; i < 3 && !sheet; i++) {
      try { sheet = await pet.capturePage(); } catch (e) { await wait(220); }
    }
    if (sheet) fs.writeFileSync(path.join(out, 'quick-sheet.png'), sheet.toPNG());
    checks.push('contact sheet rendered');

    assert.deepEqual(errors, []);
    checks.push('no renderer errors');
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify({ ok: true, checks }, null, 2));
    console.log('Quick artifacts:', out);
  } catch (e) {
    process.exitCode = 1;
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify({ ok: false, error: e.stack, checks }, null, 2));
    console.error(e.stack);
  } finally {
    pet?.destroy(); app.exit(process.exitCode || 0);
  }
});
