'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {PeerIdentity, fingerprintOf} = require('./peer-identity');
const {compareVersion, sanitizeText} = require('./peer-proto');
/* 第一个认识 dmi(照片) / dmr(已读) / dmx(撤回) 的版本。和 peer-dm.js 保持一致。 */
const CAP_MIN_VER = '0.27.4';
const rid = () => crypto.randomBytes(16).toString('base64url');
const canonical = m => JSON.stringify([m.from,m.to,m.at,m.id,m.type,m.data]);

/* 把 joinRoom 的失败原因翻成用户能看懂的一句话。
   对方回报「进不去」时用它，发起方才知道该重发还是查网络。 */
function inviteFailText(r) {
  const why = String((r && r.reason) || '');
  if (!why) return '连接不上';
  if (/full|人数/.test(why)) return '对方群已满';
  if (/invite|邀请码/.test(why)) return '邀请码失效';
  if (/offer|connect|peer|timeout/i.test(why)) return '连接不上（可能是不在同一网络）';
  return why.slice(0, 40);
}

/* 最后在线：一小时以内按分钟，超过一小时按小时，超过 24 小时按天。
   传的是「距今多少毫秒」；没有时间戳时调用方自己决定怎么显示。 */
function agoText(ms) {
  const min = Math.floor(Math.max(0, Number(ms) || 0) / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return min + ' 分钟前';
  const h = Math.floor(min / 60);
  if (h < 24) return h + ' 小时前';
  return Math.floor(h / 24) + ' 天前';
}

class Friends {
  constructor(o) {
    Object.assign(this,o); this.rows=new Map();this.recent=new Map();this.requests=new Map();this.outgoing=new Map();this.seen=new Map();this.note='';
    /* 本机版本号：presence 里带出去，好友才能判断我认不认识照片分片(dmi)、
       已读回执(dmr)、撤回(dmx)。旧版没有这个字段，读到的就是空串。 */
    this.version=String(o.version||'').slice(0,16);
    /* 当前活动房间号（没进房返回空串）。审批入房申请时用它核对
       「这张申请还是不是指向同一间房」，避免房主切房后把客人带进另一间。
       不传（单测）就不做这项核对，保持旧行为。 */
    this.currentRoom=typeof o.currentRoom==='function'?o.currentRoom:null;
    /* 本机昵称：跟着 presence 一起走。以前只靠进房间那一次 hello，
       改完名字好友列表一直停在旧名，直到删了重加。 */
    this.nick=sanitizeText(o.nick||'',24);
    /* 名片：签名 / 标签 / 头像版本。随 presence 发出去，好友不用同房也能看到。 */
    this.bio=sanitizeText(o.bio||'',40);
    this.tags=Array.isArray(o.tags)?o.tags.slice(0,5).map(t=>sanitizeText(t,8)).filter(Boolean):[];
    this.avatar=o.avatar&&typeof o.avatar==='object'?o.avatar:null;
    /* 别人推荐过来的名片：只存内存，重启就没了（推荐本来就是一次性的）。 */
    this.recos=new Map();
    /* 好友拉我进的群邀请：内存有效，最多 20 条、7 天过期。
       （0.29.1 起收到邀请直接进群，这张表只用于记录，不再弹卡片） */
    this.groupInvites=new Map();
    this.autoJoinAt=new Map();
    /* 对方确认收到邀请 / 对方进不去时回调主进程，去更新群列表里的
       「待加入」状态。不注入就只在 note 里体现，不影响单测。 */
    this.onInviteAck=typeof o.onInviteAck==='function'?o.onInviteAck:null;
    this.onInviteFail=typeof o.onInviteFail==='function'?o.onInviteFail:null;
    /* 「最后在线」落盘节流：心跳 15 秒一次，不能每次都加密写盘 */
    this.lastPersist=0;
    try {
      const raw=JSON.parse(fs.readFileSync(this.file,'utf8'));
      if(raw.owner===this.identity.fp && this.safe.isEncryptionAvailable()) {
        const rows=JSON.parse(this.safe.decryptString(Buffer.from(raw.data,'base64')));
        for(const r of rows.slice(0,40)) if(r && /^[\w-]{22}$/.test(r.fp) && /^[\w-]{43}$/.test(r.secret) && fingerprintOf(r.pub)===r.fp)
          this.rows.set(r.fp,{...r,lastSeen:0,lastAt:Number(r.lastAt)||0});
      }
    } catch (_) {}
  }
  save() {
    if(!this.identity.persistent || !this.safe.isEncryptionAvailable()) throw Error('身份暂时无法安全保存，请重启后再添加好友');
    const data=this.safe.encryptString(JSON.stringify([...this.rows.values()].map(({lastSeen,...r})=>r))).toString('base64');
    const tmp=this.file+'.tmp';fs.mkdirSync(path.dirname(this.file),{recursive:true});fs.writeFileSync(tmp,JSON.stringify({owner:this.identity.fp,data}));fs.renameSync(tmp,this.file);
  }
  /* 把「最后在线」写进磁盘，最多一分钟一次。
     不落盘的话重启后所有人都是「从没上线过」，而这个数字本该跨重启保留。 */
  touch(now) {
    const t=Number(now)||Date.now();
    if(t-(this.lastPersist||0)<60000)return;
    this.lastPersist=t;
    let dirty=false;
    for(const r of this.rows.values()){
      if(r.lastSeen && r.lastSeen!==r.lastAt){r.lastAt=r.lastSeen;dirty=true;}
    }
    if(dirty){try{this.save();}catch(_){}}
  }
  met(p) {
    if(!p || fingerprintOf(p.pub)!==p.fp)return;
    const nick=sanitizeText(p.nick||'朋友',24)||'朋友';
    this.recent.set(p.fp,{fp:p.fp,pub:p.pub,nick:nick});
    if(this.recent.size>80)this.recent.delete(this.recent.keys().next().value);
    /* 同房间遇到时顺手校准好友列表里的名字：对方改完昵称重进房间，
       这里比 15 秒一次的 presence 更早拿到新名字。 */
    const r=this.rows.get(p.fp);
    if(r && nick && r.nick!==nick){
      r.nick=nick;
      if(r.state==='accepted'){try{this.save();}catch(_){}}
    }
  }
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
  /* 名片加好友：名片里带了公钥，不必同房见过。
     仍然要走一次 offer，对方同意才算好友 —— 名片只是「引荐」，不是「直接成为好友」。
     公钥必须和指纹对得上，否则拒绝：防止有人拿别人的名片改个指纹来冒充。 */
  addByPub(fp, pub, nick) {
    const id=String(fp||'');
    const key=String(pub||'');
    if(!/^[\w-]{22}$/.test(id)||!/^[\w-]{43}$/.test(key))return {ok:false,reason:'这张名片不完整'};
    if(fingerprintOf(key)!==id)return {ok:false,reason:'名片校验没通过'};
    if(!this.recent.has(id)){
      this.recent.set(id,{fp:id,pub:key,nick:sanitizeText(nick||'朋友',24)});
    }
    return this.add(id);
  }

  /* mail 路径专用：不查 recent，直接把一段关系写进表。
     现有 add() 要求「同房见过」，通过短 ID 加的人永远不在 recent 里，
     所以不能复用它。调用方负责已经验过签名和 TTL。
     state='outgoing' 表示「我发了申请还没回音」；accepted 表示双方已确认。 */
  adoptRelation(o) {
    const q = o || {};
    const fp = String(q.fp || '');
    const pub = String(q.pub || '');
    const secret = String(q.secret || '');
    if (!/^[\w-]{22}$/.test(fp) || fingerprintOf(pub) !== fp) return { ok: false, reason: 'bad-identity' };
    if (!/^[-\w]{43}$/.test(secret)) return { ok: false, reason: 'bad-secret' };
    if (this.rows.has(fp)) return { ok: false, reason: 'exists' };
    if (this.rows.size >= 40) return { ok: false, reason: 'full' };
    const row = {
      fp,
      pub,
      secret,
      nick: sanitizeText(q.nick || '朋友', 24) || '朋友',
      state: q.state === 'outgoing' ? 'outgoing' : 'accepted',
      addedAt: Date.now(),
      lastSeen: 0,
      relationId: typeof q.relationId === 'string' ? q.relationId : '',
      /* 对方的信箱公钥：mail 私聊要知道往哪个箱子发。
         同房加的老好友没有这个字段，走 mail 前必须先换一次 binding。 */
      boxPub: typeof q.boxPub === 'string' && /^[0-9a-f]{64}$/.test(q.boxPub) ? q.boxPub : '',
      via: 'mail'
    };
    this.rows.set(fp, row);
    try { this.save(); } catch (e) {
      this.rows.delete(fp);
      /* 把 save 的真实原因带出去：临时身份不可持久化时，
         上层要能区分「存不下」和「参数不对」，不能都报 save。 */
      return { ok: false, reason: 'save', detail: e && e.message ? e.message : String(e) };
    }
    setTimeout(() => this.sync(), 0);
    return { ok: true, row };
  }
  /* 事务回滚用：只删本地，不广播 removed，也不 sync。
     和 remove() 的区别是「当作从没建立过」，不是「解除关系」。 */
  dropLocal(fp) {
    const had = this.rows.delete(String(fp || ''));
    if (!had) return false;
    try { this.save(); } catch (_) {}
    return true;
  }
  relationOf(fp) {
    const r = this.rows.get(String(fp || ''));
    return r ? String(r.relationId || '') : '';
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
    /* 任何一条通过验签的消息都算「他这会儿在线」，顺手把时间落盘 */
    this.touch(r.lastSeen);
    /* presence 顺带报版本和昵称：收到过 presence 却没带 ver = 0.27.3 或更早；
       从没收到过就保持「未知」，不能当成旧版。昵称为空则保持原样 ——
       老版本不会带这个字段，别把好友名字改成空串。 */
    if(m.type==='presence'){
      r.presenceSeen=true;
      if(typeof m.data.ver==='string'&&/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(m.data.ver))r.ver=m.data.ver;
      const nick=sanitizeText(m.data.nick||'',24);
      if(nick && nick!==r.nick){
        r.nick=nick;
        if(r.state==='accepted'){try{this.save();}catch(_){}}
      }
      /* 好友的签名 / 标签 / 头像：不在同一间房也能同步，资料卡才有东西可看。 */
      if(typeof m.data.bio==='string'){
        const bio=sanitizeText(m.data.bio,40);
        if(bio!==r.bio){r.bio=bio;if(r.state==='accepted'){try{this.save();}catch(_){} }}
      }
      if(Array.isArray(m.data.tags))r.tags=m.data.tags.slice(0,5).map(t=>sanitizeText(t,8)).filter(Boolean);
      if(m.data.av&&typeof m.data.av==='object')r.av=m.data.av;
    }
    /* 私聊走的就是这条通道：正文、语音分片、送达回执都在这里转给 Dm。
       放在好友关系校验之后：没通过好友验证的人发不进私聊。 */
    if(m.type==='dm'||m.type==='dmv'||m.type==='dma'||m.type==='dmr'||m.type==='dmi'||m.type==='dmx'){
      if(r.state!=='accepted')return false;
      if(typeof this.onDm==='function')this.onDm(fp,m);
      return true;
    }
    if(m.type==='presence'&&typeof this.onPulse==='function')this.onPulse(fp);
    if((m.type==='accepted'||(m.type==='presence'&&m.data.accepted))&&r.state==='outgoing'){r.state='accepted';this.save();this.note=r.nick+' 已同意好友申请';}
    if(m.type==='declined'||m.type==='removed'){this.rows.delete(fp);this.outgoing.delete(fp);for(const [id,q]of this.requests)if(q.fp===fp)this.requests.delete(id);this.save();this.sync();this.note=r.nick+(m.type==='removed'?' 已解除好友关系':' 拒绝了好友申请');return true;}
    /* 拉我进群：不征求同意，直接连进去。
       微信也是「把你拉进来」而不是「给你发个申请」；不想待自己退出即可。
       只在同一条邀请 15 秒内重复到达时跳过，防止好友连点把界面刷爆。
       不落「加入/忽略」卡片，也不发“邀请你加入”这种像申请的通知。 */
    if(m.type==='ginv'&&r.state==='accepted'){
      const invite=String(m.data&&m.data.invite||'');
      if(/^QC2\.[\w-]{22}\.[\w-]{22}\.[\w-]{22}$/.test(invite)){
        const name=sanitizeText(m.data&&m.data.name||'群聊',16)||'群聊';
        const now=Date.now();
        const cur=this.currentRoom?String(this.currentRoom()||''):'';
        const rid=String(m.data&&m.data.roomId||'');
        const last=this.autoJoinAt.get(invite)||0;
        if((!cur||cur!==rid)&&now-last>15000&&typeof this.join==='function'){
          this.autoJoinAt.set(invite,now);
          if(this.autoJoinAt.size>20)this.autoJoinAt.delete(this.autoJoinAt.keys().next().value);
          /* 先确认收到：发起方靠这条 ack 把「待加入」从猜测变成事实。
             以前什么都不回，对方只能干等。 */
          try{this.send(fp,'ginv-ack',{invite:invite,roomId:rid});}catch(e){}
          try{
            /* 带上群名：对方进群后列表里直接是「周末爬山」，
               而不是「群聊 a1b2」。 */
            const result=this.join(invite,{name:name});
            if(result&&result.ok){
              this.note='已被'+r.nick+'拉进「'+name+'」';
              this.notify(this.note);
            }else{
              /* 进不去必须回报：对方那边才知道该重发还是该查网络，
                 而不是一直挂着一个没有下文的「待加入」。 */
              const why=inviteFailText(result);
              try{this.send(fp,'ginv-fail',{invite:invite,roomId:rid,reason:why});}catch(e){}
              this.note='没能进入「'+name+'」：'+why;
              this.notify(this.note);
            }
          }catch(e){
            try{this.send(fp,'ginv-fail',{invite:invite,roomId:rid,reason:'连接出错'});}catch(_){}
          }
        }
      }
      return true;
    }
    /* 对方确认收到邀请：把时间记到群列表，抽屉里显示「已送达」。 */
    if(m.type==='ginv-ack'&&r.state==='accepted'){
      const rid=String(m.data&&m.data.roomId||'');
      if(this.onInviteAck){try{this.onInviteAck(fp,rid,m.data||{});}catch(e){}}
      return true;
    }
    /* 对方回报进不去：显示原因，并允许重发。 */
    if(m.type==='ginv-fail'&&r.state==='accepted'){
      const rid=String(m.data&&m.data.roomId||'');
      const why=sanitizeText(m.data&&m.data.reason||'',40)||'对方没能进群';
      if(this.onInviteFail){try{this.onInviteFail(fp,rid,why,m.data||{});}catch(e){}}
      this.note=r.nick+' 没能进群：'+why;
      this.notify(this.note);
      return true;
    }
    /* 推荐名片：只认推荐人的签名（这条消息本身），卡片里的 pub 由 recommend
       方从自己的好友表里拷来，接收方不拿它当身份凭据，只用来展示。 */
    if(m.type==='reco'&&r.state==='accepted'){
      const c=m.data&&m.data.card;
      if(c&&/^[\w-]{22}$/.test(String(c.fp||''))&&c.fp!==this.identity.fp){
        this.recos.set(String(c.fp),{by:fp,byNick:r.nick,at:Date.now(),card:{
          fp:String(c.fp),pub:String(c.pub||''),nick:sanitizeText(c.nick||'朋友',24),
          alias:sanitizeText(c.alias||'',12),bio:sanitizeText(c.bio||'',40),
          tags:Array.isArray(c.tags)?c.tags.slice(0,5).map(t=>sanitizeText(t,8)).filter(Boolean):[],
          av:c.av&&typeof c.av==='object'?c.av:null
        }});
        if(this.recos.size>20)this.recos.delete(this.recos.keys().next().value);
        this.note=r.nick+' 推荐了一位朋友给你';
        this.notify(this.note);
      }
      return true;
    }
    if(m.type==='join'&&r.state==='accepted'){
      if([...this.requests.values()].some(q=>q.fp===fp&&q.expires>Date.now()))return true;
      if(this.requests.size>=40)return false;
      /* 记下申请到达时房主在哪间房：审批时若已换房，这张申请就作废。
         房间号可能为空（刚启动还没连上），空值不做比对，别把正常申请挡掉。 */
      const room=this.currentRoom?String(this.currentRoom()||''):'';
      this.requests.set(m.id,{id:m.id,fp,nick:r.nick,room,expires:Date.now()+60000});this.notify(r.nick+' 申请加入你的房间');
    }
    if(m.type==='answer'&&r.state==='accepted'){
      const q=this.outgoing.get(fp);
      if(!q||q.id!==m.data.request||q.expires<Date.now())return false;
      this.outgoing.delete(fp);
      if(m.data.ok && typeof m.data.invite==='string'){
        const result=this.join(m.data.invite);this.note=result.ok?'对方已同意，正在连接房间…':'房间邀请无效，请重新申请';
      }else{
        /* 失败原因要能指导下一步，不能一律「未同意」 */
        const why={ 'room-full':'房间已满，请稍后再试',
          'room-changed':'对方换了房间，这次申请已作废，请重新申请',
          'no-room':'对方还没进房间，请稍后再试',
          'declined':'未同意本次入房申请' }[m.data.reason]||'未同意本次入房申请';
        this.note=r.nick+'：'+why;
      }
    }
    /* 通用钩子：火花这类「不改变好友关系、但需要收消息」的子系统走这里。
       放在所有类型处理之后，未知类型也能到；调用方自己按 type 过滤。 */
    if(typeof this.onMsg==='function'){try{this.onMsg(fp,m);}catch(e){}}
    return true;
  }
  pulse(fp) {
    const r=this.rows.get(fp);
    if(!r)return;
    const data={accepted:r.state==='accepted',ver:this.version,nick:this.nick,bio:this.bio,tags:this.tags};
    /* 没头像就不带这个字段：undefined 在签名串里会被省略，
       但显式写进去容易让两边算出的 canonical 不一致。 */
    if(this.avatar)data.av=this.avatar;
    this.send(fp,'presence',data);
  }
  /* 面板里改完昵称：立刻给所有好友发一次心跳，不等 15 秒的下一拍。
     房间里的成员由渲染层重发 hello 覆盖（见 peer-net 的 nick 分支）。 */
  setNick(nick) {
    const next=sanitizeText(nick||'',24);
    if(next===this.nick)return false;
    this.nick=next;
    for(const [fp,r] of this.rows) if(r.state==='accepted') this.pulse(fp);
    return true;
  }
  /* 签名 / 标签 / 头像变了：只给已确认的好友补一拍。 */
  setProfile(o) {
    const q=o||{};
    this.bio=sanitizeText(q.bio||'',40);
    this.tags=Array.isArray(q.tags)?q.tags.slice(0,5).map(t=>sanitizeText(t,8)).filter(Boolean):[];
    this.avatar=q.avatar&&typeof q.avatar==='object'?q.avatar:null;
    for(const [fp,r] of this.rows) if(r.state==='accepted') this.pulse(fp);
  }
  /* 备注 / 置顶是本地数据，不签名也不发给对方。 */
  setAlias(fp, alias) {
    const r=this.rows.get(String(fp||''));if(!r)return {ok:false,reason:'not-friend'};
    r.alias=sanitizeText(alias||'',12);
    this.save();
    return {ok:true,alias:r.alias};
  }
  setPin(fp, on) {
    const r=this.rows.get(String(fp||''));if(!r)return {ok:false,reason:'not-friend'};
    r.pinAt=on===false?0:Date.now();
    this.save();
    return {ok:true,pinAt:r.pinAt};
  }
  /* 拉好友进群：把邀请码直接发到好友通道。
     对方点「加入」才会连——P2P 没有「强制把人拉进来」这回事。 */
  inviteToGroup(fp, o) {
    const r=this.rows.get(String(fp||''));
    if(!r||r.state!=='accepted')return {ok:false,reason:'not-friend'};
    const q=o||{};
    const invite=String(q.invite||'');
    if(!/^QC2\.[\w-]{22}\.[\w-]{22}\.[\w-]{22}$/.test(invite))return {ok:false,reason:'bad-invite'};
    const name=sanitizeText(q.name||'群聊',16)||'群聊';
    this.send(fp,'ginv',{invite,name,roomId:String(q.roomId||'').slice(0,64)});
    return {ok:true};
  }
  dismissGroupInvite(id) {
    return {ok:this.groupInvites.delete(String(id||''))};
  }
  /* 推荐给朋友：把名片快照发过去。收到的人只能当「推荐人转述」看，
     真正建立关系仍要同房或走信箱，不能凭这张卡直接加。 */
  recommend(fp, toFp) {
    const r=this.rows.get(String(fp||''));
    const to=String(toFp||'');
    if(!r||!this.rows.has(to))return {ok:false,reason:'not-friend'};
    if(to===r.fp)return {ok:false,reason:'self'};
    this.send(to,'reco',{card:{
      fp:r.fp,pub:r.pub,nick:r.nick,alias:r.alias||'',
      bio:r.bio||'',tags:Array.isArray(r.tags)?r.tags:[],av:r.av||null
    }});
    return {ok:true};
  }
  /* 对方版本：没收到过带 ver 的 presence 就是空串（0.27.3 及以前）。
     私聊用它判断能不能发照片/显示已读，不要对着旧版死等回执。 */
  peerVer(fp) {const r=this.rows.get(fp);return (r&&r.ver)||'';}
  /* 明确的老客户端：报过 presence 却没带版本，或版本号低于 CAP_MIN_VER。
     从没收到过 presence（刚加好友 / 一直离线）时返回 false ——
     这时不能拦，否则会把「还没心跳」的新版好友当成旧版。 */
  peerOld(fp) {
    const r=this.rows.get(fp);if(!r)return false;
    if(r.ver)return compareVersion(r.ver,CAP_MIN_VER)<0;
    return r.presenceSeen===true;
  }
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
    if(!accept){
      this.send(q.fp,'answer',{request:id,ok:false,invite:'',reason:'declined'});
      return {ok:true};
    }
    /* 房主在「收到申请」和「点同意」之间换了房：这张申请已经不代表同一群人。
       不能拿新房间的邀请码去回复，那等于把客人带进他没申请过的房间。 */
    const nowRoom=this.currentRoom?String(this.currentRoom()||''):'';
    if(this.currentRoom&&q.room&&nowRoom&&q.room!==nowRoom){
      this.send(q.fp,'answer',{request:id,ok:false,invite:'',reason:'room-changed'});
      return {ok:false,reason:'房间已经换了，这次申请作废，请让好友重新申请'};
    }
    /* 审批不隐式建房：自己还没进房就明确拒绝，别替用户开一间空房等人。 */
    if(this.currentRoom&&!nowRoom){
      this.send(q.fp,'answer',{request:id,ok:false,invite:'',reason:'no-room'});
      return {ok:false,reason:'你还没进入房间；先进一个房间再同意加入申请'};
    }
    const result=this.room();
    this.send(q.fp,'answer',{request:id,ok:!!result.ok,invite:result.ok?result.invite:'',reason:result.reason||''});
    return result.ok?{ok:true}:result;
  }
  /* 退房 / 换房：把「等对方回复的入房申请」和「别人等我审批的申请」都清掉。
     只清 outgoing 的话，房主切房后旧 incoming 还能被批准，
     客人会被带进一间他没申请过的房间（这条已经出过一次问题）。 */
  cancelPending(){this.outgoing.clear();this.requests.clear();}
  remove(fp){if(this.rows.has(fp))this.send(fp,'removed');this.rows.delete(fp);this.outgoing.delete(fp);for(const [id,q]of this.requests)if(q.fp===fp)this.requests.delete(id);this.save();setTimeout(()=>this.sync(),300);return {ok:true};}
  status(){
    const now=Date.now();for(const [id,q]of this.requests)if(q.expires<now)this.requests.delete(id);
    for(const [fp,q]of this.outgoing)if(q.expires<now){this.outgoing.delete(fp);this.note='入房申请超时，未进入对方房间，可以重试';}
    return {friends:[...this.rows.values()].map(r=>{
      /* 在线看内存里的 lastSeen；重启后内存归零，用落盘的 lastAt 顶上来，
         面板就能在好友离线时显示「3 分钟前在线」而不是光秃秃一个「离线」。 */
      const seen=Math.max(Number(r.lastSeen)||0,Number(r.lastAt)||0);
      return {
        fp:r.fp,nick:r.nick,state:r.state,
        /* 备注是「你这边看到的名字」；alias 为空就用真昵称。
           显示名统一走 display，别让每个页面各写一遍。 */
        alias:r.alias||'',display:r.alias||r.nick,
        pinAt:Number(r.pinAt)||0,
        bio:r.bio||'',tags:Array.isArray(r.tags)?r.tags:[],
        av:r.av||null,
        online:now-r.lastSeen<45000,
        lastSeenAt:seen,
        lastSeenText:seen?agoText(now-seen):'',
        pending:this.outgoing.has(r.fp),ver:r.ver||'',
        /* 公钥只给本机面板用：转发名片时要带上，对方才能跨房加好友。
           公钥本来就是握手时公开交换的，不是秘密。 */
        pub:r.pub||''
      };
    }),requests:[...this.requests.values()],note:this.note,
      recos:[...this.recos.values()],
      groupInvites:[...this.groupInvites.values()].filter(q=>Date.now()-q.at<7*86400000)};
  }
}
module.exports={Friends,canonical,agoText};
