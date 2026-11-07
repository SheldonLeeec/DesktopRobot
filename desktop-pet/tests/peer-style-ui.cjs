const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('fs'),path=require('path'),assert=require('assert/strict'),os=require('os');
const root=path.resolve(__dirname,'..');app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'peer-style-')));
ipcMain.handle('peer:command',(_,a)=>a==='configFull'?{ok:true,cfg:{}}:{ok:true,status:{joined:true,peers:[{fp:'friend',nick:'星星'}],chat:[]}});
ipcMain.handle('update:status',()=>({ok:true,status:{version:'test',writable:true}}));
app.whenReady().then(async()=>{let w;try{
 w=new BrowserWindow({width:960,height:800,show:false,webPreferences:{offscreen:true,backgroundThrottling:false,preload:path.join(root,'preload.js')}});
 await w.loadFile(path.join(root,'renderer/peer-panel.html'));await new Promise(r=>setTimeout(r,400));
 await w.webContents.executeJavaScript(`document.querySelector('[data-tab="play"]').click()`);
 await new Promise(r=>setTimeout(r,200));fs.writeFileSync(path.join(root,'../.tmp-ui/peer-panel-new.png'),(await w.capturePage()).toPNG());
 for(const f of ['scene-registry.js','peer-scenes.js','scene-director.js'])await w.webContents.executeJavaScript(fs.readFileSync(path.join(root,'renderer',f),'utf8'));
 const result=await w.webContents.executeJavaScript(`(async()=>{const Q=__QC,layer=document.createElement('div');document.body.append(layer);const actor=document.createElement('span');layer.append(actor);const names=['entrance_comet','entrance_beam','entrance_bloom','duo_gift','duo_constellation'];for(const name of names){if(!Q.peerScenes.has(name)||!Q.sceneRegistry[name])throw Error(name);const p=Q.director.play('test',name,{actor,layer,scale:1,x:200,y:300});if(layer.querySelectorAll('.qc-prop').length!==1)throw Error('missing prop');Q.director.cancel('test');await p;if(layer.querySelector('.qc-prop'))throw Error('leaked prop');}Q.director.setReduced(true);await Q.director.play('test',names[0],{actor,layer,scale:1,x:200,y:300});if(layer.querySelector('.qc-prop'))throw Error('reduced prop');return names.length;})()`);
 assert.equal(result,5);console.log('PASS: panel render, five scenes registered/play/cancel, reduced motion');
}catch(e){console.error(e);process.exitCode=1;}finally{w?.destroy();app.exit(process.exitCode||0);}});
