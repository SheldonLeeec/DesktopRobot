const test=require('node:test'),assert=require('node:assert/strict');
const {wearInsets}=require('../wardrobe-bounds');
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
