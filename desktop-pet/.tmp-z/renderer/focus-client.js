(() => {
  const Q=window.__QC,api=window.petAPI;
  let data={settings:{focus:25,short:5,long:15,rounds:4,goal:4,quietFocus:true},tasks:[],topics:[],reminders:[],cats:[],sessions:[],current:null,next:'focus',completed:0,selected:'',selCat:'',selTopic:''};
  let ready=false,initial=null,lastNotice=null,lastSnapshot='';
  const fmt=ms=>{const n=Math.max(0,Math.ceil(ms/1000));return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');};
  /* 这一轮（或当前选择）属于哪个大类、哪个小任务 */
  function ctxOf(p){
    const catId=(p&&p.catId)||data.selCat||'';
    const topicId=(p&&p.topicId)||data.selTopic||'';
    const cat=(data.cats||[]).find(c=>c.id===catId)||{id:'other',name:'其他',color:'#a78bfa'};
    const topic=(data.topics||[]).find(t=>t.id===topicId)||null;
    return {cat,topic,catId:cat.id,topicId:topic?topic.id:''};
  }
  function state(){
    const p=data.current;
    const ctx=ctxOf(p);
    if(!p)return Object.assign({running:false,done:!!data.notice,label:'专注',ratio:1,left:'',next:data.next},ctx);
    if(p.countUp){
      const ms=Math.max(0,p.paused?(p.elapsed||0):Date.now()-p.startedAt);
      return Object.assign({running:true,paused:p.paused,done:false,countUp:true,left:fmt(ms),ms,ratio:1,total:0,isBreak:false,label:'专注'},ctx);
    }
    const ms=Math.max(0,p.paused?p.remaining:p.end-Date.now());
    return Object.assign({running:true,paused:p.paused,done:false,left:fmt(ms),ms,ratio:ms/p.total,total:p.total,isBreak:p.kind!=='focus',label:p.kind==='focus'?'专注':p.kind==='long'?'长休息':'短休息'},ctx);
  }
  function paint(){
    const st=state(),el=Q.mascot?.getEl?.(),tag=el?.querySelector('.qc-pomo');
    if(tag){tag.dataset.on=st.running?'1':'0';tag.dataset.mode=st.isBreak?'break':'focus';const t=tag.querySelector('.qc-pomo-t'),bar=tag.querySelector('.qc-pomo-bar i');if(t)t.textContent=(st.paused?'Ⅱ ':'')+st.left;if(bar)bar.style.width=(st.ratio*100)+'%';}
    if(Q.S.shadow){const pw=Q.S.shadow.querySelector('.qc-pw');if(pw)pw.dataset.countup=st.countUp?'1':'0';}
    // 专注时静音用旁路标记，不改写 Q.S.chatLevel：
    // 那是用户选的「话痨程度」，以前每次刷新都被重置成 2，
    // 于是「0 = 一句话不说」永远保不住。
    Q.S.chatMuted=!!(st.running&&!st.isBreak&&!st.paused&&data.settings.quietFocus);
    if(el)el.dataset.focus=st.running&&!st.isBreak?'1':'0';
    if(Q.pomoWin)Q.pomoWin.tick();
  }
  function accept(next){
    const sig=JSON.stringify(next);if(sig===lastSnapshot)return;lastSnapshot=sig;
    data=next;ready=true;Q.S.pomoCustom=data.settings.focus;Q.S.pomo=data.current;
    paint();if(Q.pomoWin)Q.pomoWin.refresh();
    if(data.notice && data.notice.id!==lastNotice){
      if(initial && Q.mascot){Q.mascot.hop();Q.mascot.say(data.notice.kind==='focus'?'这一轮完成了！起来走走，喝口水。':'休息好了，准备好再继续。',7000,false);}
      lastNotice=data.notice.id;
    }
  }
  async function run(action,arg){
    await init();
    const next=await api.focusCommand(action,arg);
    accept(next);
    return next;
  }
  async function command(action,arg){
    try {return await run(action,arg);}
    catch(e){if(Q.mascot)Q.mascot.say('操作未保存，请重试',3000,false);
      const panel=Q.S.shadow?.querySelector('.qc-pw-body');
      if(panel){let message=panel.querySelector('[data-error]');if(!message){message=document.createElement('p');message.dataset.error='1';message.setAttribute('role','alert');panel.prepend(message);}message.textContent='操作未保存，请重试。';}
      return null;}
  }
  function init(){
    if(initial)return initial;
    initial=(async()=>{let old={};try{old=JSON.parse(localStorage.getItem('qc.pet.store')||'{}');}catch(_){}
      accept(await api.focusCommand('migrate',old));
    })();return initial;
  }
  function stats(range='today'){
    const d=new Date();d.setHours(0,0,0,0);const today=+d;
    if(range==='week')d.setDate(d.getDate()-(d.getDay()+6)%7);if(range==='month')d.setDate(1);
    const list=data.sessions.filter(s=>s.start>=+d),full=list.filter(s=>!s.partial),byCat={},byTopic={};
    list.forEach(s=>{
      byCat[s.catId]=(byCat[s.catId]||0)+s.minutes;
      // 明细按「这一轮做的小任务」拆：物理、数学各算各的；老记录退回 taskTitle
      const name=s.topicName||s.taskTitle||'未分类';
      const k=s.topicId||('legacy:'+name);
      const row=byTopic[k]||(byTopic[k]={topicId:s.topicId||'',name,catId:s.catId||'other',minutes:0,count:0});
      row.minutes+=s.minutes;
      if(!s.partial)row.count++;
    });
    const byDay=Array.from({length:7},(_,i)=>{const a=new Date(today);a.setDate(a.getDate()-6+i);const b=new Date(a);b.setDate(b.getDate()+1);return {date:a,minutes:data.sessions.filter(s=>s.start>=+a&&s.start<+b).reduce((n,s)=>n+s.minutes,0)};});
    return {total:list.reduce((n,s)=>n+s.minutes,0),count:full.length,partial:list.length-full.length,byCat,byTopic,byDay,list};
  }
  api.onFocusState(accept);
  /* 第三参数既可以是 {catId,topicId}，也可以是老的 taskId 字符串 */
  function pickOf(v){
    if(v && typeof v==='object') return {catId:v.catId||'',topicId:v.topicId||''};
    if(typeof v==='string' && v) return {taskId:v};
    return {};
  }
  Q.pomo={init,load:init,state,fmt,paint,repaint:paint,stats,isLoaded:()=>ready,isOn:()=>!!data.current,run,command,
    start:(min,isBreak,sel)=>command('start',Object.assign({min,kind:isBreak?(data.next==='long'?'long':'short'):'focus'},pickOf(sel))),
    startCountUp:sel=>command('start',Object.assign({countUp:true},pickOf(sel))),
    startNext:()=>command('start',{kind:data.next}),stop:()=>command('stop'),pause:()=>command('pause'),resume:()=>command('resume'),
    cats:()=>data.cats,catOf:id=>data.cats.find(c=>c.id===id)||{name:'其他',color:'#a78bfa'},tasks:()=>data.tasks,taskOf:id=>data.tasks.find(t=>t.id===id),curTask:()=>data.selected,
    /* 番茄钟自己的分类：大类 + 小任务 */
    topics:()=>data.topics||[],topicOf:id=>(data.topics||[]).find(t=>t.id===id)||null,
    selCat:()=>data.selCat||'',selTopic:()=>data.selTopic||'',
    pickCat:id=>command('pickCat',{id}),pickTopic:id=>command('pickTopic',{id}),
    addTopic:(name,catId)=>command('topicAdd',{name,catId}),renameTopic:(id,name)=>command('topicRename',{id,name}),delTopic:id=>command('topicDelete',{id}),
    addCat:name=>command('catAdd',{name}),renameCat:(id,name)=>command('catRename',{id,name}),delCat:id=>command('catDelete',{id}),
    setTask:id=>command('select',{id}),addTask:(title,catId,dueAt)=>command('add',{title,catId,dueAt}),delTask:id=>command('delete',{id}),completeTask:id=>command('complete',{id}),setTaskDue:(id,dueAt)=>command('taskDue',{id,dueAt}),
    reminders:()=>data.reminders||[],addReminder:(title,dueAt)=>command('reminderAdd',{title,dueAt}),updReminder:(id,title,dueAt)=>command('reminderUpdate',{id,title,dueAt}),delReminder:id=>command('reminderDelete',{id}),doneReminder:id=>command('reminderDone',{id}),dismissReminder:id=>command('reminderDismiss',{id}),
    settings:()=>data.settings,configure:settings=>command('settings',settings),progress:()=>({completed:data.completed,next:data.next}),sessions:()=>data.sessions,
    FOCUS_MIN:[15,25,45,60],BREAK_MIN:[5,10,15]};
  setInterval(paint,500);
})();
