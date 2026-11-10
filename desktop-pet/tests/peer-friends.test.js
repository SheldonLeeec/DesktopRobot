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
 for(let i=0;i<2;i++) services.push(new Friends({identity:ids[i],safe,file:path.join(dir,i+'.json'),notify:()=>{},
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
