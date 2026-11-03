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
app.whenReady().then(async()=>{
 try {
 const root=path.resolve(__dirname,'..');
 for(const page of ['index','pomo']) {const w=new BrowserWindow({width:page==='index'?990:440,height:page==='index'?420:700,show:false,frame:false,transparent:true,webPreferences:{offscreen:true,preload:path.join(root,'preload.js'),backgroundThrottling:false}});windows.push(w);await w.loadFile(path.join(root,'renderer',page+'.html'));}
 const [pet,panel]=windows;await pause(300);
 await exec(panel,"window.__QC.pomo.start(25,false,'')");await pause(100);
 assert.equal(await exec(pet,'window.__QC.pomo.state().running'),true);results.push('start synchronized to pet');
 await exec(panel,"window.__QC.pomo.pause()");await pause(100);
 assert.equal(await exec(pet,'window.__QC.pomo.state().paused'),true);results.push('pause synchronized to pet');
 assert.equal(await exec(panel,"!!window.__QC.S.shadow.querySelector('[data-act=resume]')"),true);results.push('resume control rendered');
 await exec(panel,"window.__QC.pomo.resume()");await exec(panel,"window.__QC.pomo.stop()");
 await exec(panel,"window.__QC.S.shadow.querySelector('[data-act=break]').click()");await pause(100);assert.equal(e.data.current.total,300000);results.push('break button starts five minutes, not 25');
 await exec(panel,'window.__QC.pomo.stop()');
 await exec(panel,"window.__QC.S.shadow.querySelector('[data-act=stopwatch]').click()");await pause(120);
 assert.equal(e.data.current.countUp,true);results.push('stopwatch starts');
 assert.equal(await exec(pet,'window.__QC.pomo.state().countUp'),true);results.push('stopwatch shows on pet');
 await pause(450);
 fs.writeFileSync(path.join(output,'focus-stopwatch.png'),(await panel.capturePage()).toPNG());
 await exec(panel,'window.__QC.pomo.stop()');
 await exec(panel,"window.__QC.pomo.addTask('整理今日笔记','study')");await exec(panel,"window.__QC.pomoWin.setTab('tasks')");await pause(100);
 await exec(panel,"window.__QC.S.shadow.querySelector('[data-complete]').click()");await pause(100);assert.equal(e.data.tasks[0].completed,true);results.push('complete task');
 for(const tab of ['focus','tasks','stats']){await exec(panel,`window.__QC.pomoWin.setTab('${tab}')`);await pause(750);fs.writeFileSync(path.join(output,'focus-'+tab+'.png'),(await panel.capturePage()).toPNG());}
 await exec(panel,"window.__QC.pomoWin.setTab('focus');window.__QC.S.shadow.querySelector('details').open=true");await pause(750);fs.writeFileSync(path.join(output,'focus-settings.png'),(await panel.capturePage()).toPNG());
 await exec(panel,"const form=window.__QC.S.shadow.querySelector('[data-role=rhythm]');form.elements.short.value='7';form.requestSubmit();");await pause(200);assert.equal(e.data.settings.short,7);results.push('rhythm settings saved');
 for(const w of windows)assert.deepEqual(await exec(w,'window.__petErrors||[]'),[]);results.push('no renderer errors');
 fs.writeFileSync(path.join(output,'focus-ui-results.json'),JSON.stringify({ok:true,results},null,2));
 }catch(error){fs.writeFileSync(path.join(output,'focus-ui-results.json'),JSON.stringify({ok:false,error:error.stack,results}));}
 finally{for(const w of windows)w.destroy();app.quit();}
});
