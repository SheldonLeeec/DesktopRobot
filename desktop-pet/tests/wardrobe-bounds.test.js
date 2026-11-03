const test=require('node:test'),assert=require('node:assert/strict');
const {wearInsets,petBox}=require('../wardrobe-bounds');
test('astronaut hem and held props remain inside work area',()=>{
  assert.deepEqual(wearInsets({hat:'astronaut',outfit:'astronaut',prop:'flag'}),{top:0,left:0,right:13,bottom:13});
  assert.equal(wearInsets({prop:'cane'}).bottom,5);
  assert.equal(wearInsets({hat:'astronaut'}).bottom,4);
  assert.equal(wearInsets({hat:'party',prop:'wand'}).top,4);
});
test('removing clothing restores base boundaries without invisible walls',()=>{
  wearInsets({outfit:'astronaut',prop:'flag'});
  assert.deepEqual(wearInsets({hat:'none',outfit:'none',prop:'none'}),{top:0,left:0,right:0,bottom:0});
  assert.deepEqual(wearInsets(null),{top:0,left:0,right:0,bottom:0});
  assert.equal(wearInsets({outfit:'sailor'}).bottom,7);
});

test('pet box shrinks around the bottom center and scales accessories',()=>{
  assert.deepEqual(petBox(1,{}),{left:450,top:315,right:525,bottom:393});
  assert.deepEqual(petBox(0.7,{}),{left:461,top:338,right:514,bottom:393});
  assert.deepEqual(petBox(0.7,{prop:'wand'}),{left:461,top:338,right:527,bottom:398});
  // 夹在 0.7 - 1 之间，别让设置文件里的异常值把窗口算飞
  assert.deepEqual(petBox(0.4,{}),petBox(0.7,{}));
  assert.deepEqual(petBox(1.8,{}),petBox(1,{}));
  assert.deepEqual(petBox(NaN,{}),petBox(1,{}));
});
