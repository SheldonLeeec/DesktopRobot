const {test}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {Friends,canonical}=require('../peer-friends');
const {fingerprintOf}=require('../peer-identity');
function identity(){const k=crypto.generateKeyPairSync('ed25519');const pub=k.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('base64url');return {pub,fp:fingerprintOf(pub),persistent:true,sign:s=>crypto.sign(null,Buffer.from(s),k.privateKey).toString('base64url')};}
function setup(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'friends-test-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const joins=[],roomCalls=[],sent=[];const ids=[identity(),identity()];const services=[];
 const safe={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
 for(let i=0;i<2;i++) services.push(new Friends({identity:ids[i],safe,file:path.join(dir,i+'.json'),version:'0.27.4',notify:()=>{},
   room:()=>{roomCalls.push(i);return {ok:true,invite:'test-invite'};},join:invite=>{joins.push({i,invite});return {ok:true};},
   transport:cmd=>{sent.push({i,cmd});if(cmd.action==='friend-offer')services[1-i].offer(ids[i].fp,cmd.secret);
     if(cmd.action==='friends-send')services[1-i].receive(ids[i].fp,cmd.message);}}));
 services[0].met({...ids[1],nick:'B'});services[1].met({...ids[0],nick:'A'});
 return {a:services[0],b:services[1],ids,joins,roomCalls,sent,safe,dir};
}
function friends(h){h.a.add(h.ids[1].fp);h.b.decideFriend(h.ids[0].fp,true);h.a.pulse(h.ids[1].fp);h.b.pulse(h.ids[0].fp);}
test('friendship requires consent and persists; room invite is released only after approval',t=>{
 const h=setup(t);h.a.add(h.ids[1].fp);
 assert.equal(h.a.status().friends[0].state,'outgoing');assert.equal(h.b.status().friends[0].state,'incoming');
 assert.equal(h.a.requestJoin(h.ids[1].fp).ok,false);
 h.b.decideFriend(h.ids[0].fp,true);h.b.pulse(h.ids[0].fp);
 assert.equal(h.a.requestJoin(h.ids[1].fp).ok,true);assert.equal(h.joins.length,0);assert.equal(h.roomCalls.length,0);
 h.b.decideJoin(h.b.status().requests[0].id,true);
 assert.equal(h.joins.length,1);assert.equal(h.roomCalls.length,1);
 assert.equal(h.a.status().friends[0].pending,false);
 const reload=new Friends({identity:h.ids[0],safe:h.safe,file:path.join(h.dir,'0.json')});
 assert.equal(reload.status().friends[0].state,'accepted');assert.equal(reload.status().friends[0].online,false);
});
test('declining and expired requests never join or create room',t=>{
 const h=setup(t);friends(h);h.a.requestJoin(h.ids[1].fp);h.b.decideJoin(h.b.status().requests[0].id,false);
 assert.equal(h.joins.length,0);assert.match(h.a.note,/未同意/);
 h.a.requestJoin(h.ids[1].fp);const q=h.b.status().requests[0];h.b.requests.get(q.id).expires=0;
 assert.equal(h.b.decideJoin(q.id,true).ok,false);assert.equal(h.roomCalls.length,0);
 h.a.outgoing.get(h.ids[1].fp).expires=0;assert.match(h.a.status().note,/超时/);
});
test('forged/replayed/unsolicited approvals are rejected',t=>{
 const h=setup(t);friends(h);
 const m={from:h.ids[1].fp,to:h.ids[0].fp,at:Date.now(),id:crypto.randomBytes(16).toString('base64url'),type:'answer',data:{ok:true,request:'fake',invite:'leak'}};
 m.sig=h.ids[0].sign(canonical(m));assert.equal(h.a.receive(h.ids[1].fp,m),false);
 m.sig=h.ids[1].sign(canonical(m));assert.equal(h.a.receive(h.ids[1].fp,m),false);assert.equal(h.joins.length,0);
 h.a.requestJoin(h.ids[1].fp);h.b.decideJoin(h.b.status().requests[0].id,true);
 const reply=h.sent.filter(x=>x.cmd.message?.type==='answer').at(-1).cmd.message;
 assert.equal(h.a.receive(h.ids[1].fp,reply),false);assert.equal(h.joins.length,1);
});
test('manual leave invalidates delayed approval; offline friends cannot be requested',t=>{
 const h=setup(t);friends(h);h.a.requestJoin(h.ids[1].fp);h.a.cancelPending();h.b.decideJoin(h.b.status().requests[0].id,true);
 assert.equal(h.joins.length,0);h.a.rows.get(h.ids[1].fp).lastSeen=0;assert.equal(h.a.requestJoin(h.ids[1].fp).ok,false);
});
test('unavailable safe storage rolls back adding friend',t=>{
 const h=setup(t);h.a.safe={isEncryptionAvailable:()=>false};assert.throws(()=>h.a.add(h.ids[1].fp));assert.equal(h.a.rows.size,0);
});
test('room-full approval returns reason instead of inviting',t=>{
 const h=setup(t);friends(h);h.b.room=()=>({ok:false,reason:'room-full'});h.a.requestJoin(h.ids[1].fp);
 assert.equal(h.b.decideJoin(h.b.status().requests[0].id,true).ok,false);assert.equal(h.joins.length,0);assert.match(h.a.note,/房间已满/);
});

test('removing a friend revokes both sides and allows adding again',t=>{
 const h=setup(t);friends(h);h.a.remove(h.ids[1].fp);
 assert.equal(h.b.rows.size,0);assert.equal(h.a.rows.size,0);
 assert.equal(h.a.add(h.ids[1].fp).ok,true);assert.equal(h.b.status().friends[0].state,'incoming');
});
test('lost accept message is recovered by signed presence, without auto-accepting incoming offers',t=>{
 const h=setup(t);h.a.add(h.ids[1].fp);
 h.b.send(h.ids[0].fp,'presence',{accepted:false});assert.equal(h.a.status().friends[0].state,'outgoing');
 const send=h.b.transport;h.b.transport=()=>{};h.b.decideFriend(h.ids[0].fp,true);h.b.transport=send;
 h.b.pulse(h.ids[0].fp);assert.equal(h.a.status().friends[0].state,'accepted');
});

test('private chat rides the signed friend channel, big chunks capped at 8KB',t=>{
 const h=setup(t);friends(h);
 const got=[];h.b.onDm=(fp,m)=>got.push({fp,type:m.type,data:m.data});
 h.a.send(h.ids[1].fp,'dm',{mid:'M'.repeat(22),text:'在吗',at:Date.now()});
 assert.equal(got.length,1);assert.equal(got[0].type,'dm');assert.equal(got[0].data.text,'在吗');

 /* 4600 字符的语音片要过得去：这是私聊语音能用的前提 */
 const chunk={iid:'a'.repeat(22),idx:0,n:2,m:'audio/webm',dur:9,pk:[0.2,0.9],d:'A'.repeat(4600)};
 h.a.send(h.ids[1].fp,'dmv',chunk);
 assert.equal(got.at(-1).type,'dmv');assert.equal(got.at(-1).data.d.length,4600);

 /* 再大就该被 8KB 的闸门挡掉，不能因为私聊就放松到 12KB */
 const huge={iid:'b'.repeat(22),idx:0,n:1,m:'audio/webm',dur:9,d:'A'.repeat(9000)};
 h.a.send(h.ids[1].fp,'dmv',huge);
 assert.equal(got.length,2,'超长分片不应进 onDm');
});

test('两个 Dm 通过真实签名的好友通道互发，回执把待送达改成已送达',t=>{
 const {Dm}=require('../peer-dm');
 const h=setup(t);friends(h);
 const files=new Map();
 const voice={
   save:q=>{files.set(q.iid,q.data);return {ok:true,id:q.iid,dur:q.dur||1,peaks:q.peaks||[]};},
   src:id=>({ok:true,data:files.get(id)})
 };
 const dmA=new Dm({file:path.join(h.dir,'dma.json'),friends:h.a,voice,autoFlush:false});
 const dmB=new Dm({file:path.join(h.dir,'dmb.json'),friends:h.b,voice,autoFlush:false});
 dmA.setOwner(h.ids[0].fp);dmB.setOwner(h.ids[1].fp);
 h.a.onDm=(fp,m)=>dmA.receive(fp,m);
 h.b.onDm=(fp,m)=>dmB.receive(fp,m);

 const r=dmA.sendText(h.ids[1].fp,'今晚看星星吗');
 assert.equal(r.ok,true);
 assert.equal(dmB.history(h.ids[0].fp).length,1);
 assert.equal(dmB.history(h.ids[0].fp)[0].text,'今晚看星星吗');
 assert.equal(dmA.history(h.ids[1].fp)[0].st,'sent','回执走同一条通道回来，应该已送达');

 const b64=Buffer.alloc(9000,4).toString('base64');
 const v=dmA.sendVoice(h.ids[1].fp,{data:'data:audio/webm;base64,'+b64,dur:5,peaks:[0.4,0.9]});
 assert.equal(v.ok,true);
 const got=dmB.history(h.ids[0].fp).find(m=>m.voice);
 assert.ok(got,'对方应该收到语音');
 assert.equal(got.voice.dur,5);
 assert.ok(got.voice.pk.length>0);
 assert.equal(dmA.history(h.ids[1].fp).find(m=>m.voice).st,'sent');
});
test('presence 版本：0.27.4 带 ver；报过 presence 却没带版本的判为旧版',t=>{
 const h=setup(t);friends(h);const A=h.a,fpB=h.ids[1].fp,fpA=h.ids[0].fp;
 /* setup 的两个实例都带 0.27.4：pulse 往返之后应该已经互相认识 */
 assert.equal(A.peerVer(fpB),'0.27.4');assert.equal(A.peerOld(fpB),false);

 /* 回到「从没收到过 presence」：未知，不能当成旧版，否则刚加好友就发不了照片 */
 const row=A.rows.get(fpB);delete row.ver;delete row.presenceSeen;
 assert.equal(A.peerVer(fpB),'');assert.equal(A.peerOld(fpB),false);

 /* 0.27.3 的心跳只有 accepted，没有 ver */
 const old={from:fpB,to:fpA,at:Date.now(),id:crypto.randomBytes(16).toString('base64url'),type:'presence',data:{accepted:true}};
 old.sig=h.ids[1].sign(canonical(old));
 assert.equal(A.receive(fpB,old),true);
 assert.equal(A.peerVer(fpB),'');assert.equal(A.peerOld(fpB),true,'报过 presence 却没版本 = 0.27.3 及以前');

 /* 升级到 0.27.4 之后带 ver，能力判断跟着恢复 */
 const now={from:fpB,to:fpA,at:Date.now(),id:crypto.randomBytes(16).toString('base64url'),type:'presence',data:{accepted:true,ver:'0.27.4'}};
 now.sig=h.ids[1].sign(canonical(now));
 assert.equal(A.receive(fpB,now),true);
 assert.equal(A.peerVer(fpB),'0.27.4');assert.equal(A.peerOld(fpB),false);
 assert.equal(A.status().friends.find(f=>f.fp===fpB).ver,'0.27.4');

 /* 脏版本号不许写进状态：宁可未知，也不要把 0.27.4 误判成旧版 */
 const bad={from:fpB,to:fpA,at:Date.now(),id:crypto.randomBytes(16).toString('base64url'),type:'presence',data:{accepted:true,ver:'最新版'}};
 bad.sig=h.ids[1].sign(canonical(bad));
 A.receive(fpB,bad);assert.equal(A.peerVer(fpB),'0.27.4');
});

test('已读回执走通：对方打开会话后，发送方从「未读」变成「已读」',t=>{
 const {Dm}=require('../peer-dm');
 const h=setup(t);friends(h);
 const voice={save:q=>({ok:true,id:q.iid,dur:1,peaks:[]}),src:()=>({ok:false})};
 const dmA=new Dm({file:path.join(h.dir,'a2.json'),friends:h.a,voice,autoFlush:false});
 const dmB=new Dm({file:path.join(h.dir,'b2.json'),friends:h.b,voice,autoFlush:false});
 dmA.setOwner(h.ids[0].fp);dmB.setOwner(h.ids[1].fp);
 h.a.onDm=(fp,m)=>dmA.receive(fp,m);
 h.b.onDm=(fp,m)=>dmB.receive(fp,m);

 dmA.sendText(h.ids[1].fp,'看到回我一下');
 assert.equal(dmA.history(h.ids[1].fp)[0].rd,false,'送达不等于已读');
 assert.equal(dmB.history(h.ids[0].fp)[0].unread,true,'对方没在看，应先记未读');

 dmB.setReading(h.ids[0].fp,true);
 dmB.flushReceipts();
 assert.equal(dmA.history(h.ids[1].fp)[0].rd,true,'打开会话后应回执已读');
});

test('改昵称后好友列表跟着变：presence 带昵称，收到就更新',t=>{
 const h=setup(t);friends(h);
 const fpB=h.ids[1].fp;
 assert.equal(h.a.status().friends.find(f=>f.fp===fpB).nick,'B');

 h.b.setNick('改名后的 B');
 /* setup 的 transport 是双向直连：setNick 里那次 pulse 会立刻送到 A */
 assert.equal(h.a.status().friends.find(f=>f.fp===fpB).nick,'改名后的 B');

 /* 旧版本不会带 nick：空字段不能把名字擦成空串 */
 const old={from:fpB,to:h.ids[0].fp,at:Date.now(),id:crypto.randomBytes(16).toString('base64url'),type:'presence',data:{accepted:true}};
 old.sig=h.ids[1].sign(canonical(old));
 h.a.receive(fpB,old);
 assert.equal(h.a.status().friends.find(f=>f.fp===fpB).nick,'改名后的 B');
});

test('同房间遇到新名字时也校准好友列表，不等好友心跳',t=>{
 const h=setup(t);friends(h);
 const fpB=h.ids[1].fp;
 h.a.met({fp:fpB,pub:h.ids[1].pub,nick:'房间里显示的 B'});
 assert.equal(h.a.status().friends.find(f=>f.fp===fpB).nick,'房间里显示的 B');
});

test('最后在线文案：分钟内 / 小时 / 天，边界不跳档', () => {
  const { agoText } = require('../peer-friends');
  assert.equal(agoText(0), '刚刚');
  assert.equal(agoText(59000), '刚刚', '不到一分钟算刚刚');
  assert.equal(agoText(60000), '1 分钟前');
  assert.equal(agoText(59 * 60000), '59 分钟前');
  assert.equal(agoText(60 * 60000), '1 小时前');
  assert.equal(agoText(23 * 3600000), '23 小时前');
  assert.equal(agoText(24 * 3600000), '1 天前');
  assert.equal(agoText(3 * 24 * 3600000), '3 天前');
  assert.equal(agoText(-5), '刚刚', '时钟回拨不该出现负数');
});

test('最后在线时间会落盘：重启后仍能算出「几分钟前在线」', t => {
  const h = setup(t); friends(h);
  const fpB = h.ids[1].fp;
  h.b.pulse(h.ids[0].fp);                 // B 的心跳送到 A，lastSeen 更新
  h.a.lastPersist = 0;                    // 绕过一分钟的落盘节流
  h.a.touch(Date.now());

  const reload = new Friends({ identity: h.ids[0], safe: h.safe,
    file: path.join(h.dir, '0.json'), version: '0.27.4' });
  const row = reload.status().friends.find(f => f.fp === fpB);
  assert.ok(row, '好友关系要跟着落盘');
  assert.ok(row.lastSeenAt > 0, '重启后 lastAt 不能丢');
  assert.equal(row.lastSeenText, '刚刚');
  assert.equal(row.online, false, '重启后先当离线，等心跳再翻在线');
});

test('退房同时清掉「等我审批」的入房申请，旧申请不能再进房', t => {
  const h = setup(t); friends(h);
  h.a.requestJoin(h.ids[1].fp);
  assert.equal(h.b.status().requests.length, 1);
  h.b.cancelPending();
  assert.equal(h.b.status().requests.length, 0, 'incoming 也要清');
  assert.equal(h.joins.length, 0);
});

test('房主换房后旧申请作废：不能把客人带进另一间房', t => {
  const h = setup(t); friends(h);
  let room = 'ROOM-A';
  h.b.currentRoom = () => room;
  h.a.requestJoin(h.ids[1].fp);
  const q = h.b.status().requests[0];
  assert.equal(q.room, 'ROOM-A', '申请要记下当时的房间');

  room = 'ROOM-B';
  const r = h.b.decideJoin(q.id, true);
  assert.equal(r.ok, false);
  assert.equal(h.roomCalls.length, 0, '不能拿新房间去回复旧申请');
  assert.equal(h.joins.length, 0);
  assert.match(h.a.note, /换了房间/);
});

test('自己还没进房时同意申请不会替用户建房', t => {
  const h = setup(t); friends(h);
  h.b.currentRoom = () => '';
  h.a.requestJoin(h.ids[1].fp);
  const r = h.b.decideJoin(h.b.status().requests[0].id, true);
  assert.equal(r.ok, false);
  assert.equal(h.roomCalls.length, 0, '审批不隐式建房');
  assert.match(h.a.note, /还没进房间/);
});
