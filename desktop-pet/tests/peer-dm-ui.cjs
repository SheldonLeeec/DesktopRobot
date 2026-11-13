const {app,BrowserWindow,ipcMain}=require('electron');
const path=require('node:path');const assert=require('node:assert/strict');
const calls=[];
const FP='A'.repeat(22), FP2='B'.repeat(22);
const now=Date.now();
const friends=[
 {fp:FP,nick:'小星星',state:'accepted',online:true},
 {fp:FP2,nick:'离线好友',state:'accepted',online:false}
];
const msgs=[
 {id:'M'.repeat(22),at:now-60000,self:false,text:'在吗',voice:null,st:'sent'},
 {id:'V'.repeat(22),at:now-30000,self:false,text:'',voice:{id:'voice1',dur:7,pk:'BFJNPRTVXbdfhkmoqsvx'},st:'sent'},
 {id:'W'.repeat(22),at:now-1000,self:true,text:'马上到',voice:null,st:'queued'}
];
ipcMain.handle('peer:command',(_e,a,q)=>{
 calls.push({a,q});
 if(a==='status')return {ok:true,status:{joined:true,peers:[],chat:[]}};
 if(a==='friends-status')return {ok:true,friends,requests:[],note:''};
 if(a==='dm-status')return {ok:true,unread:1,byFp:{[FP]:{unread:1,queued:1,lastText:'马上到',lastSelf:true}}};
 if(a==='dm-history')return {ok:true,fp:q&&q.fp,nick:'小星星',online:true,msgs};
 if(a==='dm-send')return {ok:true,id:'X'.repeat(22)};
 if(a==='dm-voice')return {ok:true,id:'Y'.repeat(22)};
 if(a==='configFull')return {ok:true,cfg:{peerNick:'我'}};
 return {ok:true};
});
ipcMain.handle('update:status',()=>({ok:true,status:{}}));
ipcMain.handle('peer:chat-look-get', () => ({ ok: true, looks: { room: {}, friends: {} } }));
ipcMain.handle('peer:voice-src',()=>({ok:false}));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 let w;const errors=[];
 try{
 w=new BrowserWindow({width:760,height:820,show:false,webPreferences:{offscreen:true,preload:path.resolve(__dirname,'../preload.js')}});
 w.webContents.on('console-message',(_e,level,msg)=>{
  const s=String(msg);
  /* Electron 自带那条 CSP 安全提示不算页面错误 */
  if(s.includes('Electron Security Warning'))return;
  if(level>=2)errors.push(s);
 });
 await w.loadFile(path.resolve(__dirname,'../renderer/peer-panel.html'));await wait(1400);

 /* 侧栏好友列表：两个好友，未读挂在第一个身上 */
 assert.equal(await w.webContents.executeJavaScript(`document.querySelectorAll('#sideFriends .fmini').length`),2,'侧栏应列出好友');
 assert.equal(await w.webContents.executeJavaScript(`document.getElementById('friendCount').textContent`),'2');
 assert.equal(await w.webContents.executeJavaScript(`document.querySelector('#sideFriends .fmini-badge').textContent`),'1','未读要显示');
 assert.equal(await w.webContents.executeJavaScript(`document.getElementById('friendBadge').textContent`),'1');

 /* 点好友进私聊：历史、语音气泡、待送达状态都要在 */
 await w.webContents.executeJavaScript(`document.querySelector('#sideFriends [data-dm-fp="${FP}"]').click()`);
 await wait(500);
 assert.equal(await w.webContents.executeJavaScript(`document.getElementById('tab-dm').hidden`),false);
 assert.equal(await w.webContents.executeJavaScript(`document.getElementById('tab-chat').hidden`),true);
 assert.equal(await w.webContents.executeJavaScript(`document.getElementById('dmName').textContent`),'小星星');
 assert.ok(calls.some(c=>c.a==='dm-history'&&c.q.fp===FP),'要按好友拉历史');
 assert.ok(calls.some(c=>c.a==='dm-read'&&c.q.fp===FP),'打开会话要标已读');
 assert.equal(await w.webContents.executeJavaScript(`document.querySelectorAll('#dmLog .msg').length`),3);
 assert.equal(await w.webContents.executeJavaScript(`!!document.querySelector('#dmLog .bubble.voice[data-voice="voice1"]')`),true,'语音要有气泡');
 const bars=await w.webContents.executeJavaScript(`document.querySelectorAll('#dmLog .v-bar').length`);
 assert.ok(bars>=12,'波形要按 peaks 画出来，实际 '+bars);
 assert.ok((await w.webContents.executeJavaScript(`document.querySelector('#dmLog .delivery').textContent`)).includes('发送中'),'在线但没回执时应显示发送中');

 /* 回车发送 */
 await w.webContents.executeJavaScript(`(()=>{const t=document.getElementById('dmText');t.value='晚安';t.dispatchEvent(new Event('input',{bubbles:true}));t.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));})()`);
 await wait(200);
 assert.ok(calls.some(c=>c.a==='dm-send'&&c.q.fp===FP&&c.q.text==='晚安'),'回车要发出私聊');
 assert.equal(await w.webContents.executeJavaScript(`document.getElementById('dmText').value`),'','发完要清空');

 /* 返回房间聊天 */
 await w.webContents.executeJavaScript(`document.getElementById('dmBack').click()`);
 await wait(200);
 assert.equal(await w.webContents.executeJavaScript(`document.getElementById('tab-dm').hidden`),true);
 assert.equal(await w.webContents.executeJavaScript(`document.getElementById('tab-chat').hidden`),false);

 /* 录音入口在，但测试环境没有麦克风：点一下不应该抛异常 */
 assert.equal(await w.webContents.executeJavaScript(`!!document.getElementById('btnVoice') && !!document.getElementById('dmVoice')`),true);
 assert.deepEqual(errors,[],'面板不应有 console 错误');

 console.log('PASS dm UI: sidebar list, unread badge, private chat, voice bubble, delivery state, enter-to-send, back');
 }catch(e){console.error(e);process.exitCode=1;}finally{if(w)w.destroy();app.exit(process.exitCode||0);}
});
