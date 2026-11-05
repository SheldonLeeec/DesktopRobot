const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('fs'),path=require('path'),os=require('os'),assert=require('assert/strict');
const {FocusEngine}=require('../focus-engine');
const engine=new FocusEngine(),output=fs.mkdtempSync(path.join(os.tmpdir(),'pet-motion-'));
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'pet-motion-profile-')));
app.on('window-all-closed',()=>{});
ipcMain.handle('focus:command',(_,a,v)=>engine.command(a,v));
const root=path.resolve(__dirname,'..'),checks=[],errors=[];
let pet,studio;const wait=ms=>new Promise(r=>setTimeout(r,ms));
const run=(w,js)=>w.webContents.executeJavaScript(js);
function win(w,h){const v=new BrowserWindow({width:w,height:h,show:false,frame:false,transparent:true,webPreferences:{offscreen:true,backgroundThrottling:false,preload:path.join(root,'preload.js')}});v.webContents.on('console-message',(_e,level,msg)=>{if(level===3)errors.push(msg);});return v;}
async function shot(w,name){w.webContents.invalidate();await wait(500);fs.writeFileSync(path.join(output,name+'.png'),(await w.capturePage()).toPNG());}
console.log('Motion artifacts:',output);
app.whenReady().then(async()=>{try{
  pet=win(990,520);await pet.loadFile(path.join(root,'renderer/index.html'));
  await pet.webContents.setZoomFactor(1.5);   // 和 main.js 一致，否则测不到视口裁切
  studio=win(900,800);await studio.loadFile(path.join(root,'renderer/wardrobe.html'));await wait(200);
  const ids=await run(pet,'Object.keys(__QC.motion.actions)');assert.equal(ids.length,38);
  let quick=0,epic=0;
  for(const id of ids){
    const tier=await run(pet,`__QC.motion.actions[${JSON.stringify(id)}].tier||'quick'`);
    assert.equal(await run(pet,`__QC.motion.perform(${JSON.stringify(id)},{quiet:true})`),true);
    await wait(60);
    const a=await run(pet,`(()=>{const n=__QC.mascot.getEl();return {id:n.dataset.performance,tier:n.dataset.tier,fx:n.querySelectorAll('.qc-fx i').length,fxRoots:n.querySelectorAll('.qc-fx').length,fxNodes:n.querySelectorAll('.qc-fx *').length,epic:n.querySelectorAll('.qc-epic').length,nodes:n.querySelectorAll('.qc-epic *').length,animation:getComputedStyle(n.querySelector('.qc-bot-body')).animationName};})()`);
    assert.equal(a.id,id);assert.equal(a.tier,tier);
    if(tier==='epic'){
      epic++;assert.ok(a.epic>0,'no epic layers for '+id);assert.match(a.animation,/^ep-/);
      assert.ok(a.nodes<=130,'node budget '+a.nodes+' for '+id);
    }else{
      quick++;assert.equal(a.fxRoots,1,id+' fx roots');assert.ok(a.fx>=2&&a.fx<=6,id+' fx items '+a.fx);assert.ok(a.fxNodes<=10,id+' fx nodes '+a.fxNodes);assert.match(a.animation,/qc-q-/);
    }
    await run(pet,`__QC.motion.cancel(__QC.mascot.getEl())`);await wait(30);
  }
  assert.equal(quick+epic,38);assert.equal(quick,22);assert.equal(epic,16);
  checks.push('38 actions: 22 quick with one character-scale fx layer, 16 epic with layered scenes');
  await run(pet,`__QC.motion.perform('magic',{quiet:true})`);await wait(100);
  await run(pet,`__QC.motion.perform('magic',{quiet:true})`);
  assert.equal(await run(pet,`__QC.mascot.getEl().querySelectorAll('.qc-fx').length`),1);
  await wait(3200);assert.equal(await run(pet,`!!__QC.mascot.getEl().dataset.performance`),false);
  checks.push('repeated actions restart and clean up on completion');
  for(const [key,value] of [['dragging','1'],['focus','1'],['travel','plane'],['pull','left'],['state','thinking']]){
    const result=await run(pet,`(async()=>{const n=__QC.mascot.getEl();__QC.motion.perform('magic',{quiet:true});n.dataset[${JSON.stringify(key)}]=${JSON.stringify(value)};await Promise.resolve();return [!!n.dataset.performance,__QC.motion.perform('magic',{quiet:true})];})()`);
    assert.deepEqual(result,[false,false],key);
    await run(pet,`delete __QC.mascot.getEl().dataset[${JSON.stringify(key)}];__QC.mascot.getEl().dataset.state='idle'`);
  }
  checks.push('dragging, focus, travel, pulling and work interrupt and block performances');
  await run(pet,`__QC.mascot.setMood('sleepy',0);__QC.motion.perform('hello')`);
  assert.equal(await run(pet,`__QC.mascot.getEl().dataset.performance`),'hello');checks.push('manual performance wakes sleeping pet');
  await run(pet,`__QC.motion.perform('space',{quiet:true});__QC.mascot.setMood('dizzy',0)`);await wait(50);
  assert.equal(await run(pet,`!!__QC.mascot.getEl().dataset.performance`),false);checks.push('interaction expressions take priority');
  await run(pet,`__QC.mascot.clearMood();__QC.mascot.setMood('happy',100);__QC.mascot.setState('thinking');__QC.mascot.setState('idle');__QC.mascot.setMood('wink',800)`);await wait(180);
  assert.equal(await run(pet,`__QC.mascot.getEl().dataset.mood`),'wink');checks.push('old mood timeout does not erase new expression');
  await run(pet,`__QC.applyPetSize(0.7)`);
  const scaled=await run(pet,`(()=>{const n=__QC.mascot.getEl(),r=n.getBoundingClientRect();return {w:r.width,h:r.height,tf:getComputedStyle(n).transform};})()`);
  assert.ok(Math.abs(scaled.w-35)<1.5,'scaled width '+scaled.w);
  assert.ok(Math.abs(scaled.h-36.4)<1.5,'scaled height '+scaled.h);
  assert.match(scaled.tf,/matrix\(0\.7/);
  await run(pet,`__QC.applyPetSize(1)`);
  checks.push('pet size scales around the bottom center');
  pet.webContents.debugger.attach('1.3');await pet.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await run(pet,`__QC.motion.cancel(__QC.mascot.getEl());__QC.mascot.clearMood();__QC.motion.perform('magic')`);
  assert.equal(await run(pet,`__QC.mascot.getEl().querySelectorAll('.qc-fx').length`),0);checks.push('reduced motion keeps feedback without building fx nodes');
  const geometry=await run(pet,`(()=>{const Q=__QC,n=Q.mascot.getEl(),root=n.getBoundingClientRect(),out=[];for(const k of ['hat','outfit','prop'])for(const id of Q.mascot.WEAR_ITEMS[k])if(id!=='none'){Q.mascot.setWear({[k]:id},{save:false});const r=n.querySelector('.qc-bot-'+k+' i[data-i='+id+']').getBoundingClientRect();out.push({wear:{[k]:id},left:root.left-r.left,right:r.right-root.right,top:root.top-r.top,bottom:r.bottom-root.bottom});}return out;})()`);
  const {wearInsets}=require('../wardrobe-bounds');
  for(const g of geometry){const limits=wearInsets(g.wear);for(const edge of ['left','right','top','bottom'])assert.ok(g[edge]<=limits[edge]+.1,JSON.stringify(g)+' exceeds '+edge);}
  checks.push('all hat, outfit and prop bounds fit native screen constraints');
  pet.webContents.debugger.detach();
  // Contact sheet of new curated looks with actual shared artwork.
  await run(studio,`(()=>{const Q=__QC,s=Q.S.shadow,grid=s.querySelector('.grid');s.querySelector('aside').remove();s.querySelector('nav').remove();s.querySelector('.search').remove();s.querySelector('footer').remove();s.querySelector('main').style.display='block';s.querySelector('header h1').textContent='奇遇衣橱 · 新装扮';s.querySelector('header p').textContent='宇航 · 魔法 · 旅行 · 舞台';s.querySelector('h2').textContent='19 套新搭配 · 28 件新单品';s.querySelector('.count').textContent='';grid.style.cssText='grid-template-columns:repeat(5,1fr);overflow:visible';grid.innerHTML=__wardrobe.presets.slice(20).map(p=>'<div class="item"><span class="mini-stage"><span class="qc-bot mannequin" data-state="idle" data-skin="'+p.skin+'" '+Object.entries(p.wear).map(([k,v])=>'data-'+k+'="'+v+'"').join(' ')+'>'+Q.mascot.BOT_INNER+'</span></span><span class="item-name">'+p.name+'</span></div>').join('');})()`);
  await wait(250);await shot(studio,'new-outfits');
  // Every existing expression, then every new action at its middle pose.
  const moods=await run(studio,`[...new Set([...__QC.mascot.CSS.matchAll(/data-mood="([a-z]+)"/g)].map(m=>m[1]))]`);
  await run(studio,`(()=>{const Q=__QC,s=Q.S.shadow;s.querySelector('h2').textContent='现有表情 · 共 ${moods.length} 种';s.querySelector('.grid').innerHTML=${JSON.stringify(moods)}.map(m=>'<div class="item"><span class="mini-stage"><span class="qc-bot mannequin hero-bot" style="transform:scale(1.25)" data-performance="audit" data-state="idle" data-mood="'+m+'">'+Q.mascot.BOT_INNER+'</span></span><span class="item-name">'+m+'</span></div>').join('');})()`);await wait(500);await shot(studio,'expressions');
  await run(studio,`(()=>{const Q=__QC,s=Q.S.shadow;s.querySelector('h2').textContent='38 种主题表演';s.querySelector('.grid').innerHTML=Object.entries(Q.motion.actions).map(([id,a])=>'<div class="item"><span class="mini-stage"><span class="qc-bot mannequin hero-bot" style="transform:scale(1.25)" data-state="idle" data-action-id="'+id+'" data-prop="'+({magic:'wand',bow:'cane',rain:'umbrella',guard:'shield',read:'book',float:'balloon',light:'lantern',paint:'brush',sing:'mic',scout:'telescope',bloom:'flower',flag:'flag',sweet:'lollipop'}[id]||'none')+'" data-outfit="'+(id==='space'?'astronaut':id==='dive'?'diving':'none')+'" data-hat="'+(id==='space'?'astronaut':id==='dive'?'diver':'none')+'">'+Q.mascot.BOT_INNER+'</span></span><span class="item-name">'+a.name+'</span></div>').join('');s.querySelectorAll('[data-action-id]').forEach(n=>Q.motion.preview(n,n.dataset.actionId));})()`);
  await wait(700);await shot(studio,'performances');
  assert.deepEqual(errors,[]);checks.push('no renderer errors');
  fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({ok:true,checks,moods},null,2));
}catch(e){process.exitCode=1;fs.writeFileSync(path.join(output,'results.json'),JSON.stringify({ok:false,error:e.stack,checks},null,2));}finally{pet?.destroy();studio?.destroy();app.exit(process.exitCode||0);}});
