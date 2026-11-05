const {app,BrowserWindow,ipcMain}=require('electron'),fs=require('fs'),path=require('path'),assert=require('assert/strict');
const {FocusEngine}=require('../focus-engine');const e=new FocusEngine();
app.setPath('userData',fs.mkdtempSync(path.join(require('os').tmpdir(),'wardrobe-test-')));app.on('window-all-closed',()=>{});
const output=fs.mkdtempSync(path.join(require('os').tmpdir(),'wardrobe-artifacts-'));
console.log('Wardrobe test artifacts:',output);
const root=path.resolve(__dirname,'..');let pet,studio;const checks=[];const wait=ms=>new Promise(r=>setTimeout(r,ms));
ipcMain.on('wardrobe:perform',(_,id)=>pet.webContents.send('pet:cmd',{type:'perform',id}));
ipcMain.handle('focus:command',(_,a,v)=>e.command(a,v));ipcMain.on('wardrobe:changed',(_,v)=>pet.webContents.send('wardrobe:changed',v));
async function run(w,js){return w.webContents.executeJavaScript(js);}
async function shot(name){await wait(400);fs.writeFileSync(path.join(output,name+'.png'),(await studio.capturePage()).toPNG());}
app.whenReady().then(async()=>{try{
const errors=[];
function win(w,h){const wdw=new BrowserWindow({width:w,height:h,frame:false,show:false,transparent:true,webPreferences:{offscreen:true,preload:path.join(root,'preload.js'),backgroundThrottling:false}});wdw.webContents.on('console-message',(_e,level,message)=>{if(level===3)errors.push(message);});return wdw;}
pet=win(990,520);await pet.loadFile(path.join(root,'renderer/index.html'));
studio=win(760,620);await studio.loadFile(path.join(root,'renderer/wardrobe.html'));await shot('wardrobe-studio');
await run(studio,"window.__QC.S.shadow.querySelector('[data-item=\"1\"]').click()");await wait(200);
assert.equal(await run(pet,'window.__QC.mascot.getWear().hat'),'beret');assert.equal(await run(pet,'window.__QC.mascot.getWear().outfit'),'overalls');checks.push('live pet follows preset including outfit');
await run(studio,"window.__QC.S.shadow.querySelector('[data-action=undo]').click()");await wait(100);assert.equal(await run(pet,'window.__QC.mascot.getWear().hat'),'none');checks.push('undo restores prior outfit');
await run(studio,"window.__QC.S.shadow.querySelector('[data-item=\"3\"]').click();window.__QC.S.shadow.querySelector('.save-look input').value='周末';window.__QC.S.shadow.querySelector('.save-look').requestSubmit()");await wait(100);
assert.equal(await run(studio,"JSON.parse(localStorage.getItem('qc.pet.outfits')).length"),1);checks.push('favorites saved');
await studio.reload();await wait(300);assert.equal(await run(studio,'window.__wardrobe.current().wear.outfit'),'jacket');checks.push('wardrobe reload restores clothing');
await pet.reload();await wait(300);assert.equal(await run(pet,'window.__QC.mascot.getWear().outfit'),'jacket');checks.push('pet restart restores clothing');
await run(studio,"window.__QC.S.shadow.querySelector('[data-tab=neck]').click()");await shot('wardrobe-neck');
await run(studio,"window.__QC.S.shadow.querySelector('[data-tab=hat]').click()");await shot('wardrobe-hats');
await run(studio,"const search=window.__QC.S.shadow.querySelector('.search');search.value='厨师';search.dispatchEvent(new Event('input'));");
assert.equal(await run(studio,"window.__QC.S.shadow.querySelectorAll('[data-item]').length"),1);checks.push('search finds chef hat');
await run(studio,"window.__QC.S.shadow.querySelector('.search').value='';window.__QC.S.shadow.querySelector('.search').dispatchEvent(new Event('input'));");
assert.equal(await run(studio,"Object.values(window.__QC.mascot.WEAR_ITEMS).reduce((n,a)=>n+a.length-1,0)"),99);checks.push('99 wearable pieces registered');
assert.equal(await run(studio,'window.__wardrobe.presets.length'),46);checks.push('46 curated outfits');

studio.setSize(520,500);await shot('wardrobe-small');studio.setSize(760,620);

await run(studio,`window.__QC.S.shadow.querySelector('[data-tab=prop]').click();window.__QC.S.shadow.querySelector('[data-item=wand]').click()`);await wait(200);
assert.equal(await run(pet,'window.__QC.mascot.getWear().prop'),'wand');checks.push('prop syncs to pet');
await studio.reload();await wait(300);assert.equal(await run(studio,'window.__wardrobe.current().wear.prop'),'wand');checks.push('prop persists after reload');
await run(studio,`window.__QC.S.shadow.querySelector('[data-action=perform]').click()`);await wait(200);
assert.equal(await run(pet,'window.__QC.mascot.getEl().dataset.performance'),'magic');checks.push('preview button performs on real pet');
await run(studio,`window.__QC.S.shadow.querySelector('[data-tab=sets]').click();window.__QC.S.shadow.querySelector('[data-item="20"]').click()`);await shot('astronaut-studio');
// Render every wearable together for visual inspection, using actual catalog markup and CSS.
await run(studio,`(()=>{const Q=window.__QC,s=Q.S.shadow;const grid=s.querySelector('.grid');const all=[];for(const k of ['hat','ears','neck','outfit','prop'])for(const id of Q.mascot.WEAR_ITEMS[k])if(id!=='none')all.push({k,id});s.querySelector('.studio').style.cssText='inset:0;border-radius:0';s.querySelector('header').remove();s.querySelector('aside').remove();s.querySelector('footer').remove();s.querySelector('nav').remove();s.querySelector('main').style.display='block';s.querySelector('.collection').style.height='100%';grid.style.cssText='grid-template-columns:repeat(6,1fr);overflow:visible';grid.innerHTML=all.map(({k,id})=>'<div class="item" data-kind="'+k+'"><span class="mini-stage"><span class="qc-bot mannequin" data-state="idle" data-hat="'+(k==='hat'?id:'none')+'" data-ears="'+(k==='ears'?id:'none')+'" data-neck="'+(k==='neck'?id:'none')+'" data-prop="'+(k==='prop'?id:'none')+'" data-outfit="'+(k==='outfit'?id:'none')+'">'+Q.mascot.BOT_INNER+'</span></span><span class="item-name">'+Q.mascot.WEAR_CN[k][id]+'</span></div>').join('');s.querySelector('h2').textContent='所有配饰 · 实际佩戴效果';})()`);
studio.setSize(900,800);
for(const kind of ['hat','ears','neck','outfit','prop']) {
await run(studio,`(()=>{const s=window.__QC.S.shadow;s.querySelectorAll('[data-kind]').forEach(n=>n.style.display=n.dataset.kind==='${kind}'?'flex':'none');s.querySelector('h2').textContent='${kind} · 实际佩戴效果';s.querySelector('.count').textContent=window.__QC.mascot.WEAR_ITEMS['${kind}'].length-1+' 款';})()`);
await shot('expanded-'+kind);
}
await run(studio,`window.__QC.S.shadow.querySelectorAll('[data-kind]').forEach(n=>n.style.display='flex')`);

const clearNecks=await run(studio,`Array.from(window.__QC.S.shadow.querySelectorAll('[data-neck]:not([data-neck=none])')).filter(n=>n.classList.contains('mannequin')).every(n=>{const id=n.dataset.neck;return n.querySelector('.qc-bot-neck i[data-i='+id+']').getBoundingClientRect().top>=n.querySelector('.qc-bot-eyes').getBoundingClientRect().bottom;})`);assert.equal(clearNecks,true);checks.push('all neck anchors below eyes');
for(const w of [pet,studio])assert.deepEqual(await run(w,'window.__petErrors||[]'),[]);assert.deepEqual(errors,[]);checks.push('no renderer errors');
fs.writeFileSync(path.join(output,'expanded-results.json'),JSON.stringify({ok:true,checks},null,2));
}catch(err){process.exitCode=1;fs.writeFileSync(path.join(output,'expanded-results.json'),JSON.stringify({ok:false,error:err.stack,checks}));}finally{pet?.destroy();studio?.destroy();app.exit(process.exitCode||0);}});
