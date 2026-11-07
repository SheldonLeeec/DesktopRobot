const {test} = require('node:test');
const assert = require('node:assert/strict');
const L = require('../renderer/peer-layout');
const vp={area:{x:-1920,y:20,width:1920,height:1000},bounds:{x:-1920,y:0,width:1920,height:1080}};
test('local placement round trips on negative-origin monitor',()=>{
  const p={x:350,y:420}; assert.deepEqual(L.decode(L.encode(p,vp),vp,1.5),p);
});
test('drag keeps head and name inside usable screen',()=>{
  assert.deepEqual(L.clampPoint({x:-900,y:-900},vp,1.5),{x:90,y:170});
  assert.deepEqual(L.clampPoint({x:5000,y:5000},vp,1.5),{x:1830,y:986});
});
test('saved arrangement adapts to resolution change',()=>{
 const p=L.encode({x:960,y:520},vp);
 const small={area:{x:0,y:0,width:800,height:600},bounds:{x:0,y:0,width:800,height:600}};
 assert.deepEqual(L.decode(p,small,1),{x:400,y:300});
});
