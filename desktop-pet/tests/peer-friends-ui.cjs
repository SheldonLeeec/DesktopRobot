const {app,BrowserWindow,ipcMain}=require('electron');
const path=require('node:path');const fs=require('node:fs');const assert=require('node:assert/strict');
const calls=[];
let state={friends:[{fp:'alice',nick:'小星星',state:'accepted',online:true},{fp:'offline',nick:'离线好友',state:'accepted',online:false,lastSeenAt:Date.now()-12*60000,lastSeenText:'12 分钟前'},{fp:'new',nick:'新朋友',state:'incoming',online:true}],requests:[{id:'req1',fp:'alice',nick:'小星星',expires:Date.now()+60000}],note:''};
ipcMain.handle('peer:command',(_e,a,q)=>{
 calls.push({a,q});
 if(a==='status')return {ok:true,status:{joined:true,peers:[{fp:'roommate',nick:'房间里的朋友'}],chat:[]}};
 if(a==='friends-status')return {ok:true,...state};
 if(a==='configFull')return {ok:true,cfg:{peerNick:'我'}};
 if(a==='friends-answer')state.requests=[];
 return {ok:true};
});
ipcMain.handle('update:status',()=>({ok:true,status:{}}));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 let w;try{
 w=new BrowserWindow({width:700,height:780,show:false,webPreferences:{offscreen:true,preload:path.resolve(__dirname,'../preload.js')}});
 await w.loadFile(path.resolve(__dirname,'../renderer/peer-panel.html'));await wait(1200);
 assert.equal(await w.webContents.executeJavaScript(`document.getElementById('tab-friends').hidden`),true,'收到申请不应抢走当前页');
 assert.notEqual(await w.webContents.executeJavaScript(`document.getElementById('friendBadge').textContent`),'','徽标要提示待处理申请');
 assert.equal(await w.webContents.executeJavaScript(`document.querySelector('[data-friend-action="join"][data-id="offline"]').disabled`),true);
 /* 离线好友要带上「最后在线」：3 分钟内按分钟、超过按小时、超过 24 小时按天 */
 const offSub = await w.webContents.executeJavaScript(`(()=>{
   const n=[...document.querySelectorAll('#sideFriends .fmini')].find(x=>x.dataset.dmFp==='offline');
   return n?n.querySelector('small').textContent:'';
 })()`);
 assert.ok(offSub.includes('12 分钟前在线'), '离线好友要显示最后在线时间，实际：' + offSub);
 await w.webContents.executeJavaScript(`document.querySelector('[data-friend-action="allow"]').click()`);await wait(100);
 assert.ok(calls.some(c=>c.a==='friends-answer'&&c.q.accept===true&&c.q.id==='req1'));
 await w.webContents.executeJavaScript(`document.querySelector('[data-friend-fp="alice"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:650,clientY:700}));`);
 assert.equal(await w.webContents.executeJavaScript(`document.getElementById('friendMenu').hidden`),false);
 await w.webContents.executeJavaScript(`document.querySelector('#friendMenu [data-friend-action="join"]').click()`);await wait(100);
 assert.ok(calls.some(c=>c.a==='friends-join'&&c.q.fp==='alice'));
 await w.webContents.executeJavaScript(`document.querySelector('[data-friend-action="add"]').click()`);await wait(100);
 assert.ok(calls.some(c=>c.a==='friends-add'&&c.q.fp==='roommate'));
 await w.webContents.executeJavaScript(`document.querySelector('[data-friend-action="accept"]').click()`);await wait(100);
 assert.ok(calls.some(c=>c.a==='friends-decide'&&c.q.accept===true));
 const dir=path.resolve(__dirname,'../../.tmp-ui');fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'friends-panel.png'),(await w.webContents.capturePage()).toPNG());
 console.log('PASS friends UI: approval, friend consent, offline guard, context menu join, add roommate');
 }catch(e){console.error(e);process.exitCode=1;}finally{if(w)w.destroy();app.exit(process.exitCode||0);}
});
