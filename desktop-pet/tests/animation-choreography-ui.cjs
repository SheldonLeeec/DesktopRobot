/* Real Chromium poses: attachment alignment, event order, preview bounds and size. */
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('assert/strict');
const {FocusEngine}=require('../focus-engine');
const engine=new FocusEngine();
const output=fs.mkdtempSync(path.join(os.tmpdir(),'pet-choreography-'));
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'pet-choreography-profile-')));
ipcMain.handle('focus:command',(_,a,v)=>engine.command(a,v));
ipcMain.handle('settings:get',()=>({}));
ipcMain.handle('bridge:status',()=>({connected:false}));
const wait=ms=>new Promise(r=>setTimeout(r,ms)),checks=[];
let w;
console.log('Choreography artifacts:',output);
const evaluate=js=>w.webContents.executeJavaScript(js);
const freeze=`(node,ms)=>{for(const a of node.getAnimations({subtree:true})){a.pause();a.currentTime=ms;}}`;
app.whenReady().then(async()=>{try{
  w=new BrowserWindow({width:900,height:800,show:false,frame:false,webPreferences:{offscreen:true,backgroundThrottling:false,preload:path.resolve(__dirname,'../preload.js')}});
  await w.loadFile(path.resolve(__dirname,'../renderer/wardrobe.html'));
  await wait(200);
  await evaluate(`window.hero=__QC.S.shadow.querySelector('.hero-bot');window.freeze=${freeze};true`);
  const ids=await evaluate(`Object.keys(__QC.motion.actions).filter(id=>__QC.motion.actions[id].tier==='epic')`);
  assert.equal(await evaluate(`__QC.motion.themed({prop:'shovel2'})`),'mine');
  assert.equal(await evaluate(`__QC.motion.themed({outfit:'miner2'})`),'mine');
  checks.push('miner and shovel resolve to the registered mining scene');
  for(const width of [900,620]){
    w.setSize(width,800);await wait(100);
    for(const id of ids){
      await evaluate(`__QC.motion.preview(hero,${JSON.stringify(id)})`);
      await wait(240);
      for(const t of [.2,.42,.55,.7,.86,.96]){
        const r=await evaluate(`(()=>{freeze(hero,__QC.motion.actions[${JSON.stringify(id)}].ms*${t});const s=hero.closest('.stage').getBoundingClientRect();const layer=hero.querySelector('.qc-epic').getBoundingClientRect();const body=hero.querySelector('.qc-bot-body').getBoundingClientRect();return {s:{x:s.x,y:s.y,r:s.right,b:s.bottom},layer:{x:layer.x,y:layer.y,r:layer.right,b:layer.bottom},body:{x:body.x,y:body.y,r:body.right,b:body.bottom},visible:+getComputedStyle(hero.querySelector('.qc-bot-body')).opacity>.05,ratio:[...hero.querySelectorAll('.qc-epic svg')].every(n=>n.getAttribute('preserveAspectRatio')==='xMidYMid meet')};})()`);
        assert.ok(r.ratio,id+' stretches SVG');
        for(const part of (r.visible?['layer','body']:['layer']))assert.ok(r[part].x>=r.s.x-1&&r[part].r<=r.s.r+1&&r[part].y>=r.s.y-1&&r[part].b<=r.s.b+1,`${id} ${width} phase ${t} ${part} clipped: ${JSON.stringify(r)}`);
      }
    }
  }
  checks.push('all scenes at six phases fit wide and narrow wardrobe stages; SVGs preserve proportions');
  await evaluate(`__QC.motion.preview(hero,'rocket')`);
  for(const t of [.2,.33,.42,.49,.55,.66,.77,.87,.94]){
    const r=await evaluate(`(()=>{freeze(hero,9000*${t});const b=hero.querySelector('.qc-bot-body'),rig=hero.querySelector('.rig');const a=getComputedStyle(b),c=getComputedStyle(rig);return {body:a.transform,rig:c.transform,easing:a.animationTimingFunction,rigEasing:c.animationTimingFunction};})()`);
    assert.equal(r.body,r.rig,'pilot detaches at '+t);assert.equal(r.easing,r.rigEasing);
  }
  const flight=await evaluate(`(()=>{freeze(hero,6000);return {booster:+getComputedStyle(hero.querySelector('.booster')).opacity,chute:+getComputedStyle(hero.querySelector('.chute')).opacity};})()`);
  assert.equal(flight.booster,0);assert.equal(flight.chute,1);
  checks.push('rocket and pilot share all flight poses; booster releases before parachute descent');
  const digits=[];
  for(const t of [270,810,1350])digits.push(await evaluate(`(()=>{freeze(hero,${t});return [...hero.querySelectorAll('.count b')].filter(n=>+getComputedStyle(n).opacity>.1).map(n=>n.textContent);})()`));
  assert.deepEqual(digits,[['3'],['2'],['1']]);
  checks.push('countdown shows one numeral at a time, before launch');
  await evaluate(`__QC.motion.preview(hero,'fireworks')`);
  const fire=await evaluate(`(()=>{const trail=hero.querySelector('.trail'),ray=hero.querySelector('.peony i');return [parseFloat(getComputedStyle(trail).animationDelay),parseFloat(getComputedStyle(ray).animationDelay)];})()`);
  assert.ok(fire[1]>=fire[0]+.65,'firework bursts before launch');
  checks.push('firework burst begins at the end of its launch trail');
  await evaluate(`__QC.motion.cancel(hero)`);

  for(const [id,part,phases] of [['orbit','.jet',[.24,.6,.82]],['climb','.climber-tool',[.16,.34,.56]]]){
    await evaluate(`__QC.motion.preview(hero,'${id}')`);
    for(const phase of phases){const pair=await evaluate(`(()=>{freeze(hero,__QC.motion.actions['${id}'].ms*${phase});return [getComputedStyle(hero.querySelector('.qc-bot-body')).transform,getComputedStyle(hero.querySelector('${part}')).transform];})()`);assert.equal(pair[0],pair[1],id+' detached prop');}
  }
  await evaluate(`__QC.motion.preview(hero,'climb');freeze(hero,8000)`);
  const end=await evaluate(`new DOMMatrix(getComputedStyle(hero.querySelector('.qc-bot-body')).transform).m42`);
  assert.equal(end,0,'climber must return to ground before scene cleanup');
  await evaluate(`__QC.motion.preview(hero,'fishing')`);
  assert.equal(await evaluate(`hero.querySelector('.rod .line .fish')!==null`),true);
  await evaluate(`__QC.motion.preview(hero,'birthday');freeze(hero,3750)`);
  assert.equal(await evaluate(`+getComputedStyle(hero.querySelector('.f0')).opacity`),0);
  assert.ok(await evaluate(`parseFloat(getComputedStyle(hero.querySelector('.m0')).animationDelay)>=3.675`));
  for(const id of ids){await evaluate(`__QC.motion.preview(hero,'${id}');__QC.motion.cancel(hero)`);assert.equal(await evaluate(`hero.querySelectorAll('.qc-epic').length`),0);}
  checks.push('new attachments follow their owners, smoke follows extinguishing, climb settles at zero, every scene cleans up');

  // A contact sheet uses the production robot and scene CSS at fixed timeline poses.
  w.setSize(1080,1200);await wait(100);
  await evaluate(`(()=>{const Q=__QC,s=Q.S.shadow;const style=document.createElement('style');style.textContent='.proof{position:fixed;inset:0;background:#192335;padding:24px;display:grid;grid-template-columns:repeat(3,1fr);grid-template-rows:repeat(3,1fr);gap:16px}.proof-cell{position:relative;border-radius:18px;background:linear-gradient(145deg,#2b3850,#202b40);overflow:hidden}.proof-cell .hero-bot{position:absolute!important;left:calc(50% - 25px)!important;bottom:40px!important;transform:scale(1.15)!important;transform-origin:50% 100%;--stage-h:200px;--stage-l:85px;--stage-r:85px}.proof-cell label{position:absolute;left:18px;top:20px;font:600 16px system-ui;color:#e0e9f7}.proof-cell small{position:absolute;left:18px;bottom:15px;font:11px system-ui;color:#a7bbd6}';s.append(style);s.querySelector('.studio').style.display='none';const grid=document.createElement('section');grid.className='proof';s.append(grid);const poses=[['rainbow',.55,'雨停 · 彩虹展开'],['paperplane',.5,'抛出 · 滑翔回旋'],['birthday',.4,'许愿 · 吹熄蜡烛'],['cocoa',.65,'雨窗 · 暖灯 · 小猫'],['sakura',.55,'花落 · 接住春天'],['climb',.85,'登顶 · 日出'],['castle',.4,'举盾 · 守护'],['fishing',.78,'收线 · 鱼儿上钩'],['orbit',.6,'地球 · 失重翻转']];for(const [id,t,caption] of poses){const cell=document.createElement('div');cell.className='proof-cell';cell.innerHTML='<label>'+Q.motion.actions[id].name+'</label><small>'+caption+'</small>';const n=document.createElement('span');n.className='qc-bot mannequin hero-bot';n.dataset.state='idle';n.style.cssText='--stage-h:200px;--stage-l:85px;--stage-r:85px';n.innerHTML=Q.mascot.BOT_INNER;cell.append(n);grid.append(cell);Q.motion.preview(n,id);freeze(n,Q.motion.actions[id].ms*t);}})()`);
  w.webContents.invalidate();await wait(200);
  fs.writeFileSync(path.join(output,'seven-scenes.png'),(await w.capturePage()).toPNG());
  fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({ok:true,checks},null,2));
}catch(e){process.exitCode=1;console.error(e.stack);fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({ok:false,error:e.stack,checks},null,2));}finally{w?.destroy();app.exit(process.exitCode||0);}});
