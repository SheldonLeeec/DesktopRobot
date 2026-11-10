const {app,BrowserWindow,ipcMain}=require('electron');
const path=require('node:path');const assert=require('node:assert/strict');
const calls=[];const FP='A'.repeat(22);
ipcMain.handle('peer:command',(_e,a,q)=>{
 calls.push({a,q});
 if(a==='status')return {ok:true,status:{joined:true,peers:[],chat:[]}};
 if(a==='friends-status')return {ok:true,friends:[{fp:FP,nick:'小星星',state:'accepted',online:true}],requests:[],note:''};
 if(a==='dm-status')return {ok:true,unread:0,byFp:{}};
 if(a==='dm-history')return {ok:true,fp:FP,nick:'小星星',online:true,msgs:[]};
 if(a==='configFull')return {ok:true,cfg:{peerNick:'我'}};
 return {ok:true};
});
ipcMain.handle('update:status',()=>({ok:true,status:{}}));
let micSettingsCalls=0;
ipcMain.handle('mic:settings',()=>{micSettingsCalls++;return {ok:true};});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 let w;
 try{
  w=new BrowserWindow({width:700,height:760,show:false,webPreferences:{offscreen:true,preload:path.resolve(__dirname,'../preload.js')}});
  await w.webContents.session.clearStorageData({storages:['localstorage']});
  await w.loadFile(path.resolve(__dirname,'../renderer/peer-panel.html'));
  await wait(1200);
  await w.webContents.executeJavaScript(`document.querySelector('#sideFriends [data-dm-fp="${FP}"]').click()`);
  await wait(400);
  /* 模拟系统层面拒绝：NotAllowedError */
  await w.webContents.executeJavaScript(`(()=>{navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('denied'),{name:'NotAllowedError'}));return true;})()`);

  /* 按住麦克风 → 直接申请 → 被拒 → 才弹说明卡（不再有「允许」这一步） */
  await w.webContents.executeJavaScript(`document.getElementById('dmVoice').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,clientX:100,clientY:700}))`);
  await wait(500);
  assert.equal(await w.webContents.executeJavaScript(`document.getElementById('micMask').hidden`),false);
  assert.equal(await w.webContents.executeJavaScript(`document.getElementById('micTitle').textContent`),'暂时用不了麦克风');
  assert.equal(await w.webContents.executeJavaScript(`document.getElementById('micSettings').hidden`),false,'被系统拒绝时应给出打开设置');
  assert.equal(await w.webContents.executeJavaScript(`document.getElementById('micAllow')===null`),true,'不应该再有假「允许」按钮');
  assert.ok((await w.webContents.executeJavaScript(`document.getElementById('micText').textContent`)).includes('隐私'));

  await w.webContents.executeJavaScript(`document.getElementById('micSettings').click()`);
  await wait(200);
  assert.equal(micSettingsCalls,1,'打开设置应调用主进程');

  await w.webContents.executeJavaScript(`document.getElementById('micRetry').click()`);
  await wait(400);
  assert.equal(await w.webContents.executeJavaScript(`document.getElementById('micSettings').hidden`),false,'重试失败仍应停在授权说明');

  await w.webContents.executeJavaScript(`document.getElementById('micDeny').click()`);
  await wait(100);
  assert.equal(await w.webContents.executeJavaScript(`document.getElementById('micMask').hidden`),true);

  /* 再按一次：仍然失败，继续停在说明卡上 */
  await w.webContents.executeJavaScript(`document.getElementById('dmVoice').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,clientX:100,clientY:700}))`);
  await wait(200);
  assert.equal(await w.webContents.executeJavaScript(`document.getElementById('micSettings').hidden`),false);
  console.log('PASS mic UI: direct attempt, blocked fallback, settings deep link, retry, deny');
 }catch(e){console.error(e);process.exitCode=1;}finally{if(w)w.destroy();app.exit(process.exitCode||0);}
});
