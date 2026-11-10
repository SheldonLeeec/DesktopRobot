'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {PeerIdentity, fingerprintOf} = require('./peer-identity');
const rid = () => crypto.randomBytes(16).toString('base64url');
const canonical = m => JSON.stringify([m.from,m.to,m.at,m.id,m.type,m.data]);
class Friends {
  constructor(o) {
    Object.assign(this,o); this.rows=new Map();this.recent=new Map();this.requests=new Map();this.outgoing=new Map();this.seen=new Map();this.note='';
    try {
      const raw=JSON.parse(fs.readFileSync(this.file,'utf8'));
      if(raw.owner===this.identity.fp && this.safe.isEncryptionAvailable()) {
        const rows=JSON.parse(this.safe.decryptString(Buffer.from(raw.data,'base64')));
        for(const r of rows.slice(0,40)) if(r && /^[\w-]{22}$/.test(r.fp) && /^[\w-]{43}$/.test(r.secret) && fingerprintOf(r.pub)===r.fp)
          this.rows.set(r.fp,{...r,lastSeen:0});
      }
    } catch (_) {}
  }
  save() {
    if(!this.identity.persistent || !this.safe.isEncryptionAvailable()) throw Error('身份暂时无法安全保存，请重启后再添加好友');
    const data=this.safe.encryptString(JSON.stringify([...this.rows.values()].map(({lastSeen,...r})=>r))).toString('base64');
    const tmp=this.file+'.tmp';fs.mkdirSync(path.dirname(this.file),{recursive:true});fs.writeFileSync(tmp,JSON.stringify({owner:this.identity.fp,data}));fs.renameSync(tmp,this.file);
  }
  met(p) {if(p && fingerprintOf(p.pub)===p.fp) {this.recent.set(p.fp,{fp:p.fp,pub:p.pub,nick:String(p.nick||'朋友').slice(0,24)});if(this.recent.size>80)this.recent.delete(this.recent.keys().next().value);}}
  channels() {return [...this.rows.values()].map(r=>({fp:r.fp,secret:r.secret,room:crypto.createHash('sha256').update('qc-friend|'+r.secret).digest('hex')}));}
  sync() {this.transport({action:'friends-sync',channels:this.channels()});}
  send(fp,type,data={}) {
    const m={from:this.identity.fp,to:fp,at:Date.now(),id:rid(),type,data};m.sig=this.identity.sign(canonical(m));
    return this.transport({action:'friends-send',fp,message:m});
  }
  /* 好友通道的在线判断：45 秒内收到过对方任何一条签名消息就算在线。
     15 秒一次 presence，45 秒是「丢两拍」的容差。 */
  isOnline(fp) {
    const r=this.rows.get(fp);
    return !!(r && Date.now()-r.lastSeen<45000);
  }
  add(fp) {
    if(this.rows.has(fp)) return {ok:false,reason:'已经添加或正在等待同意'};
    if(this.rows.size>=40) return {ok:false,reason:'好友列表已满（40 人）'};
    const p=this.recent.get(fp);if(!p)return {ok:false,reason:'请先与对方进入同一个房间'};
    const r={...p,secret:crypto.randomBytes(32).toString('base64url'),state:'outgoing',addedAt:Date.now(),lastSeen:0};
    this.rows.set(fp,r);try{this.save();}catch(e){this.rows.delete(fp);throw e;}
    this.sync();this.transport({action:'friend-offer',to:fp,secret:r.secret});
    this.note='好友申请已提交，等待对方同意';return {ok:true};
  }
  offer(fp,secret) {
    const p=this.recent.get(fp);if(!p||!/^[-\w]{43}$/.test(secret)||this.rows.size>=40)return;
    const old=this.rows.get(fp);
    if(old){
      if(old.state==='accepted' && old.secret===secret)return;
      // Simultaneous offers converge on the lower fingerprint's secret.
      if(old.state==='outgoing' && this.identity.fp<fp)return;
    }
    this.rows.set(fp,{...p,secret,state:'incoming',addedAt:Date.now(),lastSeen:0});
    try{this.save();}catch(e){if(old)this.rows.set(fp,old);else this.rows.delete(fp);throw e;}
    this.sync();this.notify(p.nick+' 想加你为好友');
  }
  decideFriend(fp,accept) {
    const r=this.rows.get(fp);if(!r||r.state!=='incoming')return {ok:false,reason:'申请已失效'};
    if(accept){r.state='accepted';this.save();this.send(fp,'accepted');}
    else {this.send(fp,'declined');this.rows.delete(fp);this.save();setTimeout(()=>this.sync(),300);}
    return {ok:true};
  }
  receive(fp,m) {
    const r=this.rows.get(fp);
    if(!r||!m||JSON.stringify(m).length>8192||m.from!==fp||m.to!==this.identity.fp||!Number.isFinite(m.at)||Math.abs(Date.now()-m.at)>60000||!/^[-\w]{22}$/.test(m.id)||typeof m.type!=='string'||!m.data||typeof m.data!=='object')return false;
    if(!PeerIdentity.verify(r.pub,canonical(m),m.sig))return false;
    if(this.seen.has(m.id))return false;
    this.seen.set(m.id,Date.now());if(this.seen.size>2048)this.seen.delete(this.seen.keys().next().value);
    r.lastSeen=Date.now();
    /* 私聊走的就是这条通道：正文、语音分片、送达回执都在这里转给 Dm。
       放在好友关系校验之后：没通过好友验证的人发不进私聊。 */
    if(m.type==='dm'||m.type==='dmv'||m.type==='dma'){
      if(r.state!=='accepted')return false;
      if(typeof this.onDm==='function')this.onDm(fp,m);
      return true;
    }
    if(m.type==='presence'&&typeof this.onPulse==='function')this.onPulse(fp);
    if((m.type==='accepted'||(m.type==='presence'&&m.data.accepted))&&r.state==='outgoing'){r.state='accepted';this.save();this.note=r.nick+' 已同意好友申请';}
    if(m.type==='declined'||m.type==='removed'){this.rows.delete(fp);this.outgoing.delete(fp);for(const [id,q]of this.requests)if(q.fp===fp)this.requests.delete(id);this.save();this.sync();this.note=r.nick+(m.type==='removed'?' 已解除好友关系':' 拒绝了好友申请');return true;}
    if(m.type==='join'&&r.state==='accepted'){
      if([...this.requests.values()].some(q=>q.fp===fp&&q.expires>Date.now()))return true;
      if(this.requests.size>=40)return false;
      this.requests.set(m.id,{id:m.id,fp,nick:r.nick,expires:Date.now()+60000});this.notify(r.nick+' 申请加入你的房间');
    }
    if(m.type==='answer'&&r.state==='accepted'){
      const q=this.outgoing.get(fp);
      if(!q||q.id!==m.data.request||q.expires<Date.now())return false;
      this.outgoing.delete(fp);
      if(m.data.ok && typeof m.data.invite==='string'){
        const result=this.join(m.data.invite);this.note=result.ok?'对方已同意，正在连接房间…':'房间邀请无效，请重新申请';
      }else this.note=r.nick+'：'+(m.data.reason==='room-full'?'房间已满，请稍后再试':'未同意本次入房申请');
    }
    return true;
  }
  pulse(fp) {const r=this.rows.get(fp);if(r)this.send(fp,'presence',{accepted:r.state==='accepted'});}
  requestJoin(fp) {
    const r=this.rows.get(fp);if(!r||r.state!=='accepted')return {ok:false,reason:'请先成为好友'};
    if(Date.now()-r.lastSeen>45000)return {ok:false,reason:'好友暂时不在线，请等对方打开桌宠'};
    this.status();
    if(this.outgoing.size && !this.outgoing.has(fp))return {ok:false,reason:'已有入房申请等待处理，请等它结束后再申请其他好友'};
    const old=this.outgoing.get(fp);if(old&&old.expires>Date.now())return {ok:false,reason:'申请已发送，请等待对方处理'};
    const id=rid();const m={from:this.identity.fp,to:fp,at:Date.now(),id,type:'join',data:{}};m.sig=this.identity.sign(canonical(m));
    this.outgoing.set(fp,{id,expires:Date.now()+60000});this.transport({action:'friends-send',fp,message:m});
    this.note='已申请加入 '+r.nick+' 的房间，等待同意（60 秒）';return {ok:true};
  }
  decideJoin(id,accept) {
    const q=this.requests.get(id);this.requests.delete(id);
    if(!q||q.expires<Date.now())return {ok:false,reason:'申请已过期，请让好友重新申请'};
    let result={ok:false};if(accept)result=this.room();
    this.send(q.fp,'answer',{request:id,ok:!!result.ok,invite:result.ok?result.invite:'',reason:result.reason||''});
    return accept&&!result.ok?result:{ok:true};
  }
  cancelPending(){this.outgoing.clear();}
  remove(fp){if(this.rows.has(fp))this.send(fp,'removed');this.rows.delete(fp);this.outgoing.delete(fp);for(const [id,q]of this.requests)if(q.fp===fp)this.requests.delete(id);this.save();setTimeout(()=>this.sync(),300);return {ok:true};}
  status(){
    const now=Date.now();for(const [id,q]of this.requests)if(q.expires<now)this.requests.delete(id);
    for(const [fp,q]of this.outgoing)if(q.expires<now){this.outgoing.delete(fp);this.note='入房申请超时，未进入对方房间，可以重试';}
    return {friends:[...this.rows.values()].map(r=>({fp:r.fp,nick:r.nick,state:r.state,online:now-r.lastSeen<45000,pending:this.outgoing.has(r.fp)})),requests:[...this.requests.values()],note:this.note};
  }
}
module.exports={Friends,canonical};
