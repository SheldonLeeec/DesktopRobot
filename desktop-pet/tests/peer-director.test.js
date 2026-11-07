const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
test('director cancels active effects when reduced motion is enabled and gives each scene its own token',async()=>{
 const Q={sceneRegistry:{hello:{ms:500,priority:1}},peerScenes:{build:()=>({keyframes:[{},{}]})}};
 const ctx={window:{__QC:Q,matchMedia:()=>({matches:false,addEventListener(){}})},setTimeout,clearTimeout};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../renderer/scene-director.js'),'utf8'),ctx);
 const actor={animate:()=>({cancel(){}})};
 const a=Q.director.play('a','hello',{actor});const first=Q.director.current('a').token;
 const b=Q.director.play('b','hello',{actor});assert.equal(Q.director.current('a').token,first);assert.notEqual(Q.director.current('b').token,first);
 Q.director.setReduced(true);
 assert.equal((await a).status,'cancelled');assert.equal((await b).reason,'reduced-motion');assert.equal(Q.director.isBusy('a'),false);
});
