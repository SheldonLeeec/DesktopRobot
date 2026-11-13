/* A private, signed contact channel per friend stays connected outside gameplay rooms. */
(function(){
 const api=window.petAPI, channels=new Map(), warnAt=new Map();
 /* 好友通道上限必须和主进程 peer-friends.js:67 的 8192 对齐。
    这里曾经是 4096（房间聊天时代的旧值），结果 4600 字符的语音分片
    在进主进程之前就被静默吞掉，发送方永远等不到回执。 */
 const FRIEND_MAX = 8192;
 function sync(rows, cfg){
  const P=window.__QC.proto, D=window.__QC.discovery;
  const relays=(D?D.resolveRelayUrls(cfg.relayUrls):{urls:P.parseRelayUrls(cfg.relayUrls)}).urls;
  const turns=P.parseTurnServers(cfg.turn);
  const configKey=JSON.stringify([relays,turns]);
  const wanted=new Set(rows.map(r=>r.fp));
  for(const [fp,c]of channels)if(!wanted.has(fp)){c.room.leave();channels.delete(fp);}
  for(const r of rows){
   if(channels.get(r.fp)?.secret===r.secret && channels.get(r.fp)?.roomId===r.room && channels.get(r.fp)?.configKey===configKey)continue;
   if(channels.has(r.fp)){channels.get(r.fp).room.leave();channels.delete(r.fp);}
   try{
    const room=window.Trystero.joinRoom({appId:'quizcopilot-friends-v1',password:r.secret,
      relayConfig:relays.length?{urls:relays}:undefined,turnConfig:turns.length?turns:undefined},r.room);
    const act=room.makeAction('friend');
    const channel={room,act,secret:r.secret,roomId:r.room,configKey};
    channels.set(r.fp,channel);
    const live=()=>channels.get(r.fp)===channel;
    act.onMessage=msg=>{
     if(!live()||!msg)return;
     if(JSON.stringify(msg).length>FRIEND_MAX){
      const now=Date.now();
      if(now-(warnAt.get(r.fp)||0)>10000){
       warnAt.set(r.fp,now);
       api.peerCommand('friends-error',{text:'好友通道收到超长消息，已拦截（对方可能是旧版本）'}).catch(()=>{});
      }
      return;
     }
     api.peerCommand('friends-receive',{fp:r.fp,message:msg}).catch(()=>{});
    };
    room.onPeerJoin=()=>{if(live())api.peerCommand('friends-pulse',{fp:r.fp}).catch(()=>{});};
   }catch(_){api.peerCommand('friends-error',{text:'好友联系通道暂时连接失败，将自动重试'}).catch(()=>{});}
  }
 }
 window.__friendTransport=cmd=>{
  if(cmd.action==='friends-sync'){sync(cmd.channels||[],cmd);return true;}
  if(cmd.action==='friends-send'){
   const c=channels.get(cmd.fp);
   /* 通道还没建好（刚加好友、boot 还没跑完、中继刚断）：如实返回 false。
      以前一律 return true，消息在渲染层就被吞了，主进程还以为已经在路上。 */
   if(!c)return false;
   try{
    Promise.resolve(c.act.send(cmd.message)).catch(()=>api.peerCommand('friends-error',{text:'好友消息未能发出，请检查网络后重试'}));
   }catch(_){return false;}
   return true;
  }
  return false;
 };
 let booting=false,bootTries=0,bootTimer=0;
 function schedule(delay){if(bootTimer)clearTimeout(bootTimer);bootTimer=setTimeout(boot,delay);}
 async function boot(){
  if(booting)return;                       // 上一拍还没回来，绝不重复 sync
  booting=true;
  let ok=false;
  try{const r=await api.peerCommand('friends-boot');ok=!!(r&&r.ok);}catch(_){}
  finally{booting=false;}
  if(ok){
   bootTries=0;
   for(const fp of channels.keys()){try{Promise.resolve(api.peerCommand('friends-pulse',{fp})).catch(()=>{});}catch(_){}}
   schedule(15000);
   return;
  }
  /* 身份还没就绪（冷启动最常见的失败）：0.5/1/1.5… 秒重试，
     连认输 12 次之后才回到 15 秒，不再一上来就空等 15 秒。 */
  bootTries=Math.min(bootTries+1,20);
  schedule(bootTries>12?15000:Math.min(500*bootTries,3000));
 }
 setTimeout(boot,400);
 if(typeof window.addEventListener==='function'){
  window.addEventListener('online',()=>{bootTries=0;schedule(800);});
 }
})();
