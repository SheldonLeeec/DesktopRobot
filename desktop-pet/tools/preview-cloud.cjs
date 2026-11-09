/* Isolated visual review: mock data, no writes to the user's settings. */
const {app,BrowserWindow}=require('electron');
const path=require('path');
const fs=require('fs');
const out=path.join(__dirname,'../../docs/cloud-preview');
app.whenReady().then(async()=>{
  fs.mkdirSync(out,{recursive:true});
  const win=new BrowserWindow({width:480,height:850,frame:false,transparent:true,show:true,
    webPreferences:{preload:path.join(__dirname,'../tests/mock-settings-preload.cjs'),contextIsolation:false}});
  for(const [file,w,h,pane] of [['settings',480,850,'basic'],['settings',480,850,'life'],['settings',480,850,'appearance'],['todo',420,600],['peer-panel',560,700],['pomo',400,620],['diet',420,640],['wardrobe',800,660]]){
    win.setContentSize(w,h);
    await win.loadFile(path.join(__dirname,'../renderer',file+'.html'));
    await new Promise(r=>setTimeout(r,900));
    await win.webContents.executeJavaScript(`window.QCTheme.apply({skin:'cloud',palette:'moon',font:'system'});${pane ? `document.querySelector('[data-skin="cloud"]').click();document.querySelector('[data-pane="${pane}"]').click();` : ''}`);
    win.show(); win.restore();
    await new Promise(r=>setTimeout(r,1200));
    const check=await win.webContents.executeJavaScript(`(()=>{const roots=[document,...[...document.querySelectorAll('*')].map(n=>n.shadowRoot).filter(Boolean)];const s=roots.map(r=>r.querySelector('.qc-cloud-shell')).find(Boolean);if(!s)throw Error('Missing cloud shell');const r=s.getBoundingClientRect();return {width:innerWidth,height:innerHeight,frame:[r.x,r.y,r.right,r.bottom],clouds:s.querySelectorAll('.qc-cloud-art').length,horizontalOverflow:document.documentElement.scrollWidth>innerWidth}})()`);
    if(check.horizontalOverflow||check.clouds!==1||check.frame[0]<0||check.frame[2]>check.width)throw Error(JSON.stringify(check));
    fs.writeFileSync(path.join(out,file+(pane?'-'+pane:'')+'.png'),(await win.capturePage()).toPNG());
    console.log(file,pane||'',JSON.stringify(check));
    await win.webContents.executeJavaScript(`window.QCTheme.apply({skin:'cabin',palette:'cream'});if(document.querySelector('.qc-cloud-shell'))throw Error('Cloud did not reset')`);
  }
  win.close();app.quit();
}).catch(e=>{console.error(e);app.exit(1)});
