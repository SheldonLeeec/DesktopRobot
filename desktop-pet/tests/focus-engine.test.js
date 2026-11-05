const {test}=require('node:test');
const assert=require('node:assert/strict');
const {FocusEngine}=require('../focus-engine');
function setup(saved){let now=1800000000000;const e=new FocusEngine(saved,()=>now);return {e,advance:ms=>now+=ms};}
test('pause time excluded, resume completes exactly once',()=>{const {e,advance}=setup();e.command('start',{min:2,kind:'focus'});advance(60000);e.command('pause');advance(3600000);assert.equal(e.remaining(),60000);assert.equal(e.tick(),false);e.command('resume');advance(60000);assert.equal(e.tick(),true);assert.equal(e.tick(),false);assert.equal(e.data.sessions.length,1);assert.equal(e.data.sessions[0].minutes,2);assert.equal(e.data.next,'short');});
test('paused round survives restart and partial log excludes idle time',()=>{const {e,advance}=setup();e.command('start',{min:25});advance(120000);e.command('pause');const restored=new FocusEngine(e.snapshot(),()=>1900000000000);restored.command('stop');assert.equal(restored.data.sessions[0].minutes,2);assert.equal(restored.data.sessions[0].partial,true);assert.equal(restored.data.completed,0);});
test('four focus rounds lead to a 15 minute long break',()=>{const {e,advance}=setup();for(let i=0;i<4;i++){e.command('start',{kind:'focus',min:1});advance(60000);e.tick();}assert.equal(e.data.next,'long');e.command('start',{});assert.equal(e.data.current.total,900000);advance(900000);e.tick();assert.equal(e.data.completed,4);assert.equal(e.data.sessions.length,4);assert.equal(e.data.next,'focus');});
test('active round cannot be accidentally replaced',()=>{const {e}=setup();e.command('start',{kind:'focus',min:25});const id=e.data.current.id;e.command('start',{kind:'short'});assert.equal(e.data.current.id,id);});
test('migration preserves legacy data, only once, no duplicate completed record',()=>{const {e}=setup();e.command('migrate',{qcTasks:[{id:'t',title:'旧任务',done:0}],qcSessions:[],qcPomo:{end:1799999999000,startedAt:1799999939000,total:60000,taskId:'t'}});assert.equal(e.data.sessions.length,1);assert.equal(e.data.tasks[0].done,1);e.command('migrate',{qcTasks:[]});assert.equal(e.data.sessions.length,1);assert.equal(e.data.tasks.length,1);});
test('completed tasks can be reopened without erasing counts',()=>{const {e}=setup();e.command('add',{title:'读书',catId:'read'});const id=e.data.tasks[0].id;e.command('select',{id});e.command('complete',{id});assert.equal(e.data.selected,'');assert.equal(e.data.tasks[0].completed,true);e.command('complete',{id});assert.equal(e.data.tasks[0].completed,false);});
test('settings clamp values, short break independent of focus',()=>{const {e}=setup();e.command('settings',{focus:50,short:8,rounds:100,goal:0});assert.equal(e.data.settings.rounds,12);assert.equal(e.data.settings.goal,1);e.command('start',{kind:'short'});assert.equal(e.remaining(),480000);});
test('expired round after restart settles once without auto starting',()=>{const {e,advance}=setup();e.command('start',{kind:'focus',min:1});const saved=e.snapshot();advance(3600000);const r=new FocusEngine(saved,e.now);r.tick();r.tick();assert.equal(r.data.sessions.length,1);assert.equal(r.data.current,null);assert.equal(r.data.next,'short');});

test('番茄钟按「大类 + 小任务」记账，不再看待办', () => {
  const { e, advance } = setup();
  e.command('topicAdd', { name: '物理', catId: 'study' });
  const tp = e.data.topics[0];
  assert.equal(tp.catId, 'study');
  // 待办里放一条不同分类的任务做干扰：这次专注不该被它带走
  e.command('add', { title: '写周报', catId: 'work' });
  e.command('start', { min: 1, kind: 'focus', topicId: tp.id });
  advance(61 * 1000);
  e.tick();
  const s = e.data.sessions[0];
  assert.equal(s.catId, 'study');
  assert.equal(s.topicId, tp.id);
  assert.equal(s.topicName, '物理');
  assert.equal(tp.count, 1);
});

test('小任务允许重名；删大类时小任务并到别的大类', () => {
  const { e } = setup();
  e.command('topicAdd', { name: '复习', catId: 'study' });
  e.command('topicAdd', { name: '复习', catId: 'work' });
  assert.equal(e.data.topics.length, 2, '两个大类下可以各有一个「复习」');

  e.command('catAdd', { name: '娱乐' });
  const ent = e.data.cats.find((c) => c.name === '娱乐');
  assert.ok(ent, '应该能自建大类');
  assert.ok(ent.color, '新大类要有自己的颜色');

  e.command('topicAdd', { name: '游戏', catId: ent.id });
  e.command('catDelete', { id: ent.id });
  assert.equal(e.data.cats.some((c) => c.id === ent.id), false);
  const moved = e.data.topics.find((t) => t.name === '游戏');
  assert.ok(moved && moved.catId !== ent.id, '小任务不能跟着大类一起消失');
});

test('删掉当前选中的小任务后，选择自动回到「不限小任务」', () => {
  const { e } = setup();
  e.command('topicAdd', { name: '数学', catId: 'study' });
  const tp = e.data.topics[0];
  assert.equal(e.data.selTopic, tp.id);
  e.command('topicDelete', { id: tp.id });
  assert.equal(e.data.selTopic, '');
  assert.equal(e.data.selCat, 'study');
});
