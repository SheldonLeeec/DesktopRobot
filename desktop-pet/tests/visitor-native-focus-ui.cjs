const {app,BrowserWindow}=require('electron');
const {execFile}=require('node:child_process');
const path=require('node:path');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 let bg,pet;let failed=false;
 try{
 bg=new BrowserWindow({x:40,y:40,width:700,height:500,show:false});
 await bg.loadURL('data:text/html,<body style="background:%23eef">Input test background</body>');
 pet=new BrowserWindow({x:80,y:100,width:200,height:150,frame:false,transparent:true,alwaysOnTop:true,focusable:process.env.PET_TEST_NOFOCUS!=='1',skipTaskbar:true,show:false,webPreferences:{backgroundThrottling:false}});
 await pet.loadURL('data:text/html,<body style="margin:0;background:rgba(0,100,200,.8);height:100vh">Input test<script>window.events=[];for(const t of ["pointerdown","pointermove","pointerup"])addEventListener(t,e=>events.push(t))</script>');
 bg.show();bg.focus();pet.showInactive();await wait(400);
 if(pet.isFocused())throw Error('passive overlay stole focus');
 const b=pet.getBounds();const scale=require('electron').screen.getDisplayNearestPoint({x:b.x,y:b.y}).scaleFactor;
 const args=['-NoProfile','-File',path.resolve(__dirname,'win-drag.ps1'),'-X1',String(Math.round((b.x+70)*scale)),'-Y1',String(Math.round((b.y+60)*scale)),'-X2',String(Math.round((b.x+120)*scale)),'-Y2',String(Math.round((b.y+80)*scale))];
 // Run native input from a DPI-aware Electron host's child; no sendInputEvent.
 for(let i=0;i<3;i++){
 bg.focus();await wait(300);
 await new Promise((resolve,reject)=>execFile('powershell.exe',args,{windowsHide:true},e=>e?reject(e):resolve()));
 await wait(200);
 const ev=await pet.webContents.executeJavaScript('events.splice(0)');
 if(!ev.includes('pointerdown')||!ev.includes('pointerup'))throw Error('native input did not reach overlay: '+JSON.stringify(ev));
 console.log('PASS native click after foreground switch '+(i+1));
 }
 }catch(e){failed=true;console.error(e);}finally{pet?.destroy();bg?.destroy();app.exit(failed?1:0);}
});

