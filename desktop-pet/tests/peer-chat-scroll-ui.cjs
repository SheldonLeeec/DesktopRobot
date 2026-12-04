const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const assert = require('node:assert/strict');
const chat = Array.from({length:100}, (_,i) => ({at:Date.now()-100000+i,text:'历史消息 '+i,nick:'朋友'}));
ipcMain.handle('peer:command', (_e, action) => action === 'status'
  ? {ok:true,status:{joined:true,room:'测试房间',peers:[],chat}}
  : {ok:true,cfg:{peerNick:'测试'}});
ipcMain.handle('update:status', () => ({ok:true,status:{}}));
app.whenReady().then(async () => {
  let w;
  try {
    w = new BrowserWindow({width:700,height:780,show:false,webPreferences:{offscreen:true,preload:path.resolve(__dirname,'../preload.js')}});
    await w.loadFile(path.resolve(__dirname,'../renderer/peer-panel.html'));
    await new Promise(r=>setTimeout(r,1100));
    const result = await w.webContents.executeJavaScript(`(async () => {
      const log=document.getElementById('log');
      const overflow=log.scrollHeight>log.clientHeight;
      log.scrollTop=0;
      await new Promise(r=>setTimeout(r,100));
      return {overflow,first:log.firstElementChild.getBoundingClientRect().top,top:log.getBoundingClientRect().top,button:!document.getElementById('chatLatest').hidden};
    })()`);
    assert.equal(result.overflow,true);
    assert.ok(result.first>=result.top);
    assert.equal(result.button,true);
    chat.push({at:Date.now(),text:'新消息',nick:'朋友'});
    await new Promise(r=>setTimeout(r,1200));
    assert.equal(await w.webContents.executeJavaScript(`document.getElementById('log').scrollTop`),0);
    await w.webContents.executeJavaScript(`document.getElementById('chatLatest').click()`);
    /* 回到底部是平滑滚动：点完立刻读 scrollTop 还是 0，等动画走完再断言 */
    await new Promise(r=>setTimeout(r,600));
    assert.ok(await w.webContents.executeJavaScript(`document.getElementById('log').scrollTop>0`));
    console.log('PASS chat: 100 messages scroll to first, retain position on arrival, jump to latest');
  } catch(e) {console.error(e);process.exitCode=1;}
  finally {if(w)w.destroy();app.exit(process.exitCode||0);}
});
