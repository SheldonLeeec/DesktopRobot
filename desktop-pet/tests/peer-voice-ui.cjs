const {app,BrowserWindow,ipcMain,session}=require('electron');
const path=require('node:path');const assert=require('node:assert/strict');
/* 没有真麦克风也能验收录音链路：Chromium 的假设备会生成一段提示音 */
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
const calls=[];const FP='A'.repeat(22);
ipcMain.handle('peer:command',(_e,a,q)=>{
 calls.push({a,q});
 if(a==='status')return {ok:true,status:{joined:true,peers:[],chat:[]}};
 if(a==='friends-status')return {ok:true,friends:[{fp:FP,nick:'小星星',state:'accepted',online:true}],requests:[],note:''};
 if(a==='dm-status')return {ok:true,unread:0,byFp:{}};
 if(a==='dm-history')return {ok:true,fp:FP,nick:'小星星',online:true,msgs:[]};
 if(a==='dm-voice')return {ok:true,id:'Y'.repeat(22)};
 if(a==='configFull')return {ok:true,cfg:{peerNick:'我'}};
 return {ok:true};
});
ipcMain.handle('update:status',()=>({ok:true,status:{}}));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 let w;
 try{
 session.defaultSession.setPermissionRequestHandler((_wc,p,cb)=>cb(p==='media'||p==='notifications'));
 w=new BrowserWindow({width:760,height:820,show:false,webPreferences:{offscreen:true,preload:path.resolve(__dirname,'../preload.js')}});
 await w.webContents.session.clearStorageData({storages:['localstorage']});
 await w.loadFile(path.resolve(__dirname,'../renderer/peer-panel.html'));await wait(1200);
 await w.webContents.executeJavaScript(`document.querySelector('#sideFriends [data-dm-fp="${FP}"]').click()`);
 await wait(500);

 /* 第一次按住麦克风：权限已允许时应直接开录，不再弹确认卡 */
 await w.webContents.executeJavaScript(`(()=>{const b=document.getElementById('dmVoice');
   b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,clientX:120,clientY:700}));})()`);
 await wait(600);
 assert.equal(await w.webContents.executeJavaScript(`document.getElementById('micMask').hidden`),true,'系统已允许时不应再弹授权卡');
 const shown=await w.webContents.executeJavaScript(`document.getElementById('recMask').hidden===false`);
 assert.equal(shown,true,'按住后应出现录音浮层');
 await wait(700);
 const t=await w.webContents.executeJavaScript(`document.getElementById('recTime').textContent`);
 assert.notEqual(t,'0:00','录音计时应该走起来');
 await wait(800);
 await w.webContents.executeJavaScript(`window.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}))`);
 await wait(1200);

 const sent=calls.filter(c=>c.a==='dm-voice');
 assert.equal(sent.length,1,'松手后应发出一条语音');
 const q=sent[0].q;
 assert.equal(q.fp,FP);
 assert.ok(/^data:audio\/(webm|ogg|mp4)/.test(q.data),'数据应该是音频 dataURL：'+String(q.data).slice(0,30));
 assert.ok(q.data.length>1000,'录音不应是空的');
 assert.ok(Number(q.dur)>=1,'时长至少 1 秒，实际 '+q.dur);
 assert.ok(Array.isArray(q.peaks)&&q.peaks.length>0,'要带波形');
 assert.equal(await w.webContents.executeJavaScript(`document.getElementById('recMask').hidden`),true,'发完要收起浮层');
 console.log('PASS voice UI: direct record without fake consent, hold-to-record, timer, peaks, dataURL, auto close');
 }catch(e){console.error(e);process.exitCode=1;}finally{if(w)w.destroy();app.exit(process.exitCode||0);}
});
