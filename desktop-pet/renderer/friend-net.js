/* A private, signed contact channel per friend stays connected outside gameplay rooms. */
(function(){
 const api=window.petAPI, channels=new Map();
 function sync(rows, cfg){
  const wanted=new Set(rows.map(r=>r.fp));
  for(const [fp,c]of channels)if(!wanted.has(fp)){c.room.leave();channels.delete(fp);}
  for(const r of rows){
   if(channels.get(r.fp)?.secret===r.secret)continue;
   if(channels.has(r.fp)){channels.get(r.fp).room.leave();channels.delete(r.fp);}
   try{
    const P=window.__QC.proto;
    const relays=P.parseRelayUrls(cfg.relayUrls),turns=P.parseTurnServers(cfg.turn);
    const room=window.Trystero.joinRoom({appId:'quizcopilot-friends-v1',password:r.secret,
      relayConfig:relays.length?{urls:relays}:undefined,turnConfig:turns.length?turns:undefined},r.room);
    const act=room.makeAction('friend');
    channels.set(r.fp,{room,act,secret:r.secret});
    act.onMessage=msg=>{if(msg&&JSON.stringify(msg).length<=4096)api.peerCommand('friends-receive',{fp:r.fp,message:msg}).catch(()=>{});};
    room.onPeerJoin=()=>api.peerCommand('friends-pulse',{fp:r.fp}).catch(()=>{});
   }catch(_){api.peerCommand('friends-error',{text:'好友联系通道暂时连接失败，将自动重试'}).catch(()=>{});}
  }
 }
 window.__friendTransport=cmd=>{
  if(cmd.action==='friends-sync'){sync(cmd.channels||[],cmd);return true;}
  if(cmd.action==='friends-send'){
   const c=channels.get(cmd.fp);
   if(c)Promise.resolve(c.act.send(cmd.message)).catch(()=>api.peerCommand('friends-error',{text:'好友消息未能发出，请检查网络后重试'}));
   return true;
  }
  return false;
 };
 async function boot(){try{await api.peerCommand('friends-boot');for(const fp of channels.keys())await api.peerCommand('friends-pulse',{fp});}catch(_){} }
 setTimeout(boot,1000);setInterval(boot,15000);
})();
