const test=require('node:test'),assert=require('node:assert/strict');
const {planStage,createStage,FLAT_CSS,CAP_DIP}=require('../stage');

const ZOOM=1.5;
const HD={x:0,y:0,width:1920,height:1080};
// 默认停靠右下角：窗口底边比工作区低 123 DIP，机器人头顶在屏幕 y=998
const DOCK={x:0,y:683,width:990,height:520};
const PET={left:450,top:315,right:525,bottom:393};

function fakeWin(bounds){
  const calls=[];
  let b={...bounds};
  return {
    calls,
    isDestroyed:()=>false,
    webContents:{invalidate(){}},
    getBounds:()=>({...b}),
    setBounds(next){calls.push({...next});b={...next};}
  };
}
const fakeScreen=area=>({getDisplayNearestPoint:()=>({workArea:area})});

test('planStage grows to the top of the work area and aligns to 2 CSS px',()=>{
  const p=planStage({bounds:DOCK,pet:PET,area:HD,zoom:ZOOM,mode:'max'});
  assert.equal(p.headroom,998);
  assert.equal(p.max,998);
  assert.equal(p.granted,996);          // floor(998/3)*3
  assert.equal(p.css,664);              // 996 / 1.5
  assert.equal(p.mode,'full');
});

test('a pet parked at the top has no headroom and falls back to flat',()=>{
  const p=planStage({bounds:{...DOCK,y:-305},pet:PET,area:HD,zoom:ZOOM,mode:'max'});
  assert.equal(p.headroom,10);
  assert.equal(p.granted,9);
  assert.equal(p.mode,'flat');          // 6 CSS < 120
  assert.ok(p.css<FLAT_CSS);
});

test('fit uses the requested height and never exceeds headroom',()=>{
  const p=planStage({bounds:DOCK,pet:PET,area:HD,zoom:ZOOM,want:220,mode:'fit'});
  assert.equal(p.granted,330);
  assert.equal(p.css,220);
  const small=planStage({bounds:{...DOCK,y:0},pet:PET,area:HD,zoom:ZOOM,want:220,mode:'fit'});
  assert.equal(small.granted,315);
  assert.equal(small.css,210);
});

test('weird requests do not throw',()=>{
  const nan=planStage({bounds:DOCK,pet:PET,area:HD,zoom:ZOOM,want:NaN,mode:'fit'});
  assert.equal(nan.granted,0);
  assert.equal(nan.mode,'flat');
  assert.equal(planStage({bounds:DOCK,pet:PET,area:HD,zoom:ZOOM,want:-5,mode:'fit'}).granted,0);
  const inf=planStage({bounds:DOCK,pet:PET,area:HD,zoom:ZOOM,want:Infinity,mode:'fit'});
  assert.equal(inf.granted,996);
});

test('cap and secondary displays are respected',()=>{
  const tall=planStage({bounds:{x:0,y:3000,width:990,height:520},pet:PET,area:{...HD,height:4000},zoom:ZOOM,mode:'max'});
  assert.equal(tall.granted,CAP_DIP);
  const second=planStage({bounds:{x:1920,y:683,width:990,height:520},pet:PET,area:{x:1920,y:0,width:1920,height:1080},zoom:ZOOM,mode:'max'});
  assert.equal(second.granted,996);
});

test('every grant is a whole number of DIP and lands on a CSS pixel at 1.5x',()=>{
  for(const z of [1,1.25,1.5,2]){
    for(const want of [37,120,221,999]){
      const p=planStage({bounds:DOCK,pet:PET,area:HD,zoom:z,want,mode:'fit'});
      assert.equal(p.granted%Math.max(1,Math.round(z*2)),0,'aligned at '+z);
      assert.equal(Number.isInteger(p.granted),true);
      if(z===1.5)assert.equal(Number.isInteger(p.css),true,'css integer at 1.5x');
    }
  }
});

test('acquire keeps the bottom edge fixed and restore puts the window back',async()=>{
  const w=fakeWin(DOCK);
  const s=createStage({getWin:()=>w,screen:fakeScreen(HD),petBox:PET,zoom:ZOOM});
  const r=s.acquire({id:'rocket',mode:'max',ttl:5000});
  assert.equal(r.ok,true);
  assert.equal(r.mode,'full');
  const grown=w.getBounds();
  assert.equal(grown.y,DOCK.y-r.granted);
  assert.equal(grown.height,DOCK.height+r.granted);
  assert.equal(grown.y+grown.height,DOCK.y+DOCK.height);   // 底边不动
  s.restore('end');
  assert.deepEqual(w.getBounds(),DOCK);
});

test('a second epic reuses the same stage instead of resizing again',()=>{
  const w=fakeWin(DOCK);
  const s=createStage({getWin:()=>w,screen:fakeScreen(HD),petBox:PET,zoom:ZOOM});
  s.acquire({id:'rocket',mode:'max'});
  const before=w.calls.length;
  const again=s.acquire({id:'aurora',mode:'max'});
  assert.equal(again.reused,true);
  assert.equal(w.calls.length,before);
  s.restore('done');
});

test('ttl puts the window back even if the renderer never reports back',async()=>{
  const w=fakeWin(DOCK);
  let reset=null;
  const s=createStage({getWin:()=>w,screen:fakeScreen(HD),petBox:PET,zoom:ZOOM,onReset:r=>{reset=r;}});
  s.acquire({id:'rain',want:220,mode:'fit',ttl:120});
  assert.ok(w.getBounds().height>DOCK.height);
  await new Promise(r=>setTimeout(r,260));
  assert.deepEqual(w.getBounds(),DOCK);
  assert.deepEqual(reset,{id:'rain',why:'timeout'});
});
