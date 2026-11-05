const {app,BrowserWindow,ipcMain}=require('electron');
const {FocusEngine}=require('../focus-engine');
const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const output=fs.mkdtempSync(path.join(require('os').tmpdir(),'quizcopilot-ui-'));
app.setPath('userData',path.join(output,'profile'));
console.log('UI test artifacts:',output);
const e=new FocusEngine(),windows=[],results=[];const pause=ms=>new Promise(r=>setTimeout(r,ms));
ipcMain.handle('focus:command',(_,act,arg)=>{const result=e.command(act,arg);for(const w of windows)w.webContents.send('focus:state',result);return result;});
ipcMain.on('pomo:resize',(event,h)=>{const w=windows.find(w=>w.webContents===event.sender);if(w)w.setSize(440,Math.min(900,Math.max(220,h)));});
app.on('window-all-closed',()=>{});
async function exec(w,code){return w.webContents.executeJavaScript(code);}
/* capturePage 在 offscreen 下偶尔抛 UnknownVizError（合成器还没出新帧），重试两次 */
async function shot(w,name){
  for(let i=0;i<3;i++){
    try{fs.writeFileSync(path.join(output,name),(await w.capturePage()).toPNG());return true;}
    catch(err){await pause(220);}
  }
  results.push('shot failed: '+name);
  return false;
}
app.whenReady().then(async()=>{
 try {
 const root=path.resolve(__dirname,'..');
 for(const page of ['index','pomo']) {const w=new BrowserWindow({width:page==='index'?990:440,height:page==='index'?420:700,show:false,frame:false,transparent:true,webPreferences:{offscreen:true,preload:path.join(root,'preload.js'),backgroundThrottling:false}});windows.push(w);await w.loadFile(path.join(root,'renderer',page+'.html'));}
 const [pet,panel]=windows;await pause(300);
 await exec(panel,"window.__QC.pomo.start(25,false,'')");await pause(100);
 assert.equal(await exec(pet,'window.__QC.pomo.state().running'),true);results.push('start synchronized to pet');
 await pause(300);await shot(panel,'focus-running.png');
 await exec(panel,"window.__QC.pomo.pause()");await pause(100);
 assert.equal(await exec(pet,'window.__QC.pomo.state().paused'),true);results.push('pause synchronized to pet');
 assert.equal(await exec(panel,"!!window.__QC.S.shadow.querySelector('[data-act=resume]')"),true);results.push('resume control rendered');
 await exec(panel,"window.__QC.pomo.resume()");await exec(panel,"window.__QC.pomo.stop()");
 await exec(panel,"window.__QC.S.shadow.querySelector('[data-act=break]').click()");await pause(100);assert.equal(e.data.current.total,300000);results.push('break button starts five minutes, not 25');
 await exec(panel,'window.__QC.pomo.stop()');
 /* 正计时：先点模式卡片切到正计时，再点主按钮（原来只有一行小字链接，容易看不见） */
 assert.equal(await exec(panel,"!!window.__QC.S.shadow.querySelector('[data-pick-mode=flow]')"),true);results.push('flow mode card rendered');
 await exec(panel,"window.__QC.S.shadow.querySelector('[data-pick-mode=flow]').click()");await pause(80);
 assert.equal(await exec(panel,"window.__QC.S.shadow.querySelector('.qc-pw').dataset.mode"),'flow');results.push('flow mode selected');
 await exec(panel,"window.__QC.S.shadow.querySelector('[data-act=stopwatch]').click()");await pause(120);
 assert.equal(e.data.current.countUp,true);results.push('stopwatch starts');
 assert.equal(await exec(pet,'window.__QC.pomo.state().countUp'),true);results.push('stopwatch shows on pet');
 await pause(450);
 await shot(panel,'focus-stopwatch.png');
 await exec(panel,'window.__QC.pomo.stop()');
 await exec(panel,"window.__QC.pomo.addTopic('物理','study')");await exec(panel,"window.__QC.pomo.addTopic('数学','study')");
 await exec(panel,"window.__QC.pomoWin.setTab('tasks')");await pause(150);
 assert.equal(await exec(panel,"!!window.__QC.S.shadow.querySelector('[data-topic-row]')"),true);results.push('topics listed in category tab');
 const dots = await exec(panel,"JSON.stringify(Array.from(window.__QC.S.shadow.querySelectorAll('[data-topic-row] .qc-pw-dot')).map(e=>e.style.background))");
 assert.equal(new Set(JSON.parse(dots)).size, 2, '两个小任务的颜色要能区分：' + dots);
 results.push('topics have distinct colors');
 /* 切回番茄钟，截一张空闲态对照图（先回到专注页，模式卡片才在） */
 await exec(panel,"window.__QC.pomoWin.setTab('focus')");await pause(150);
 await exec(panel,"window.__QC.S.shadow.querySelector('[data-pick-mode=pomo]').click()");await pause(250);
 await shot(panel,'focus-pomo.png');
 assert.equal(await exec(panel,"getComputedStyle(window.__QC.S.shadow.querySelector('.qc-pw-ring .fg')).opacity"),'0.45');results.push('idle ring dimmed, not a full bright circle');

 /* 圆环点开 = 按小任务拆的明细（含一条没有 topicId 的老记录） */
 const tps = JSON.parse(await exec(panel,'JSON.stringify(window.__QC.pomo.topics())'));
 e.data.sessions.push(
   { id: 'sd1', topicId: tps[0].id, topicName: '物理', catId: 'study', start: Date.now() - 7200000, minutes: 45, partial: false, planned: 25 },
   { id: 'sd2', topicId: tps[1].id, topicName: '数学', catId: 'study', start: Date.now() - 3600000, minutes: 30, partial: false, planned: 25 },
   { id: 'sd3', taskTitle: '旧记录', catId: 'work', start: Date.now() - 1800000, minutes: 20, partial: false, planned: 25 }
 );
 for (const w of windows) w.webContents.send('focus:state', e.data);
 await pause(150);
 await exec(panel,"window.__QC.S.shadow.querySelector('.qc-pw-ring').click()");await pause(120);
 assert.equal(await exec(panel,"!!window.__QC.S.shadow.querySelector('.qc-pw-detail')"),true);results.push('ring opens per-task detail');
 await shot(panel,'focus-detail.png');
 await exec(panel,"window.__QC.S.shadow.querySelector('[data-close-detail]').click()");await pause(120);
 assert.equal(await exec(panel,"!!window.__QC.S.shadow.querySelector('.qc-pw-detail')"),false);results.push('detail closes');

 /* 聊天多会话：桌宠窗口里应该有会话存储 */
 await exec(pet,"window.__QC.chatPanel.open()");await pause(150);
 assert.ok(await exec(pet,"window.__QC.chatPanel.convs().length") >= 1);results.push('chat has at least one conversation');
 await exec(pet,"window.__QC.chatPanel.close()");

 /* 按应用说话：AI 类要有台词，且每句带表情 */
 assert.ok(await exec(pet,"window.__QC.lines.pools.appAi.length") >= 8);results.push('ai app pool exists');
 const fx = JSON.parse(await exec(pet,"JSON.stringify(window.__QC.lines.pickFx('appAi',''))"));
 assert.ok(fx.text && fx.mood, 'pickFx 应该同时给出文字和表情：' + JSON.stringify(fx));results.push('app line carries a mood');
 for(const tab of ['focus','tasks','stats']){await exec(panel,`window.__QC.pomoWin.setTab('${tab}')`);await pause(750);await shot(panel,'focus-'+tab+'.png');}
 await exec(panel,"window.__QC.pomoWin.setTab('focus');window.__QC.S.shadow.querySelector('details').open=true");await pause(750);await shot(panel,'focus-settings.png');
 await exec(panel,"const form=window.__QC.S.shadow.querySelector('[data-role=rhythm]');form.elements.short.value='7';form.requestSubmit();");await pause(200);assert.equal(e.data.settings.short,7);results.push('rhythm settings saved');
 /* 切标签后窗口高度必须立刻跟上（不然会「先显示一半，再补出下半边」） */
 await exec(panel,"window.__QC.pomoWin.setTab('focus')");await pause(220);
 const hFocus = windows[1].getBounds().height;
 await exec(panel,"window.__QC.pomoWin.setTab('stats')");await pause(220);
 const hStats = windows[1].getBounds().height;
 assert.ok(hFocus !== hStats, `切到统计页窗口高度要跟着变：${hFocus} vs ${hStats}`);
 results.push('tab switch resizes window eagerly');

 for(const w of windows)assert.deepEqual(await exec(w,'window.__petErrors||[]'),[]);results.push('no renderer errors');
 /* 测试会写 qc.pet.pomoMode，别把真实面板留在正计时 */
 await exec(panel,"try{localStorage.setItem('qc.pet.pomoMode','pomo')}catch(e){}");
 fs.writeFileSync(path.join(output,'focus-ui-results.json'),JSON.stringify({ok:true,results},null,2));
 }catch(error){fs.writeFileSync(path.join(output,'focus-ui-results.json'),JSON.stringify({ok:false,error:error.stack,results}));}
 finally{for(const w of windows)w.destroy();app.quit();}
});
