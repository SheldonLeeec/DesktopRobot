const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {createRequire}=require('node:module');
const {applyIgnore}=require('../overlay-hit');
const filename=require.resolve('../peer-hub');
const localRequire=createRequire(filename);
const context={module:{exports:{}},require:n=>n==='electron'?{app:{getPath:()=>require('node:os').tmpdir()}}:localRequire(n),__dirname:path.dirname(filename),process,setTimeout,clearTimeout,setInterval,clearInterval};
vm.runInNewContext(fs.readFileSync(filename,'utf8'),context);
const {PeerHub}=context.module.exports;
function setup(){
 const calls=[];let nativeIgnore=true;
 const w={_qcIgnore:true,isDestroyed:()=>false,isVisible:()=>true,isAlwaysOnTop:()=>true,
   moveTop:()=>calls.push('raise'),setAlwaysOnTop:()=>calls.push('style'),
   setIgnoreMouseEvents:x=>{nativeIgnore=x;calls.push('ignore:'+x);}};
 const h=new PeerHub({});h.overlay=w;h._ensure=()=>w;
 h.on('input-reset',()=>{w._qcIgnore=null;});
 return {h,w,calls,read:()=>nativeIgnore,externalChange:()=>{nativeIgnore=true;}};
}
test('raise only changes z-order; it never touches the input state',()=>{
 const {h,w,calls}=setup();
 assert.equal(applyIgnore(w,false),true);
 calls.length=0;
 h._show({});
 /* 抬升是最高频路径（快照每 3 秒一次）。以前它顺带把穿透状态重写一遍，
    全屏分层窗口跟着重建，指针事件在重建瞬间丢失 —— 拖动就「卡一下」。
    层级和输入必须彻底分开。 */
 assert.deepEqual(calls,['style'],'raise 只写层级，不写穿透');
});
test('snapshot and focus raises cannot alter a window during pointer capture',()=>{
 const {h,w,calls}=setup();applyIgnore(w,false);calls.length=0;h.inputDragging=true;
 for(let i=0;i<5;i++){h._raisedAt=0;h._show({});assert.equal(h.raise(),false);}
 assert.deepEqual(calls,[]);
 h.inputDragging=false;assert.equal(h.raise(),true);applyIgnore(w,false);
 assert.deepEqual(calls,['style'],'松手后只抬层级；穿透状态本就正确，不该重写');
});
test('failed native input writes remain retryable; successful state is not rewritten during drag',()=>{
 let count=0;const w={isDestroyed:()=>false,setIgnoreMouseEvents:()=>{if(++count===1)throw Error('native failure');}};
 assert.throws(()=>applyIgnore(w,false));assert.equal(w._qcIgnore,undefined);
 assert.equal(applyIgnore(w,false),true);assert.equal(applyIgnore(w,false),false);assert.equal(count,2);
});
