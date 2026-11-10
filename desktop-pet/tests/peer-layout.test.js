const {test} = require('node:test');
const assert = require('node:assert/strict');
const L = require('../renderer/peer-layout');
const vp={area:{x:-1920,y:20,width:1920,height:1000},bounds:{x:-1920,y:0,width:1920,height:1080}};
test('local placement round trips on negative-origin monitor',()=>{
  const p={x:350,y:420}; assert.deepEqual(L.decode(L.encode(p,vp),vp,1.5),p);
});
test('drag keeps head and name inside usable screen',()=>{
  assert.deepEqual(L.clampPoint({x:-900,y:-900},vp,1.5),{x:39.5,y:100});
  assert.deepEqual(L.clampPoint({x:5000,y:5000},vp,1.5),{x:1880.5,y:986});
});
/* 以前左右各写死 60*scale、上方 100*scale，1.5 倍时边上会空出 90/150px，
   用户看到的就是「四周有一圈拖不进去的边框」。现在只按贴图尺寸留边。 */
test('edge margin follows the real sprite size, not a fixed 60/100',()=>{
  const left=L.clampPoint({x:-9999,y:500},vp,1.5).x;
  const top=L.clampPoint({x:500,y:-9999},vp,1.5).y;
  assert.ok(left <= 45, '左边最多留半个身位: '+left);
  assert.ok(top - 20 <= 90, '顶部最多留一个身位: '+(top-20));
  const small=L.clampPoint({x:-9999,y:500},vp,1.5,{w:40,h:40});
  assert.equal(small.x, 22, '传入更小的贴图时留边同步变小');
});
test('saved arrangement adapts to resolution change',()=>{
 const p=L.encode({x:960,y:520},vp);
 const small={area:{x:0,y:0,width:800,height:600},bounds:{x:0,y:0,width:800,height:600}};
 assert.deepEqual(L.decode(p,small,1),{x:400,y:300});
});
