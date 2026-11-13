const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
test('全部15款背景和10款气泡通过真实主进程清洗且具有资源', () => {
 const main=fs.readFileSync(path.join(root,'main.js'),'utf8');
 const renderer=fs.readFileSync(path.join(root,'renderer/peer-panel.js'),'utf8');
 const part=main.slice(main.indexOf('const CHAT_BG_IDS ='),main.indexOf('function loadChatLooks()'));
 const clean=vm.runInNewContext(part+';cleanChatLook');
 const backgrounds=JSON.parse(renderer.match(/const PRESET_BG = (.*);/)[1]);
 const skins=JSON.parse(renderer.match(/const SKINS = (.*);/)[1]);
 assert.equal(Object.keys(backgrounds).length,15);assert.equal(skins.length,10);
 for(const bg of Object.keys(backgrounds)) {
  assert.equal(clean({bg}).bg,bg);
  assert.ok(fs.existsSync(path.join(root,'renderer/wallpapers',bg+'.svg')));
 }
 for(const skin of skins) assert.equal(clean({skin}).skin,skin);
 assert.equal(clean({skin:'unknown'}).skin,undefined);
});
