const DEFAULTS = { focus:25, short:5, long:15, rounds:4, goal:4, quietFocus:true };
const CATS = [{id:'study',name:'学习',color:'#4f8cff'},{id:'work',name:'工作',color:'#34d399'},{id:'read',name:'阅读',color:'#fbbf24'},{id:'other',name:'其他',color:'#a78bfa'}];
/* 自建大类时的备选颜色：避开默认四个，尽量拉开色相 */
const CAT_COLORS = ['#f472b6','#22d3ee','#f97316','#84cc16','#e879f9','#38bdf8','#fb7185','#facc15','#2dd4bf','#c084fc'];
class FocusEngine {
  constructor(saved={}, now=()=>Date.now()) {
    this.now=now;
    this.data={version:1,migrated:false,settings:{...DEFAULTS},cats:CATS,tasks:[],topics:[],sessions:[],reminders:[],lastReviewDate:'',current:null,selected:'',selCat:'study',selTopic:'',completed:0,next:'focus',notice:null,...saved};
    this.data.settings={...DEFAULTS,...saved.settings};
    // 老存档没有 topics/selCat：补上，别让面板读到 undefined
    if(!Array.isArray(this.data.topics)) this.data.topics=[];
    if(!this.data.selCat) this.data.selCat=(this.data.cats[0]||CATS[0]).id;
    if(typeof this.data.selTopic!=='string') this.data.selTopic='';
  }
  remaining(p=this.data.current) {return p ? Math.max(0,p.paused ? p.remaining : p.end-this.now()) : 0;}
  /* 正计时是一路累加，没有终点；倒数用 total - 剩余 */
  elapsedOf(p=this.data.current) {
    if(!p) return 0;
    if(!p.countUp) return Math.max(0,p.total-this.remaining(p));
    return Math.max(0,p.paused ? (p.elapsed||0) : this.now()-p.startedAt);
  }
  migrate(old={}) {
    if(this.data.migrated) return;
    for(const [key,legacy] of [['tasks','qcTasks'],['sessions','qcSessions'],['cats','qcCats']]) if(Array.isArray(old[legacy]) && old[legacy].length) this.data[key]=old[legacy];
    const p=old.qcPomo;
    if(p && Number.isFinite(p.end) && p.total>0) this.data.current={...p,id:'p'+p.startedAt,kind:p.isBreak?'short':'focus',paused:false};
    if(Number(old.pomoCustom)>0) this.data.settings.focus=Math.min(180,Number(old.pomoCustom));
    this.data.migrated=true;
    this.tick();
  }
  /* ---------------- 提醒 ---------------- */

  addReminder({title,dueAt,taskId=''}={}) {
    const t=String(title||'').trim().slice(0,40);
    const at=Math.floor(Number(dueAt)/60000)*60000;
    if(!t) throw Error('请填写提醒内容');
    if(!Number.isFinite(at)) throw Error('请选择提醒时间');
    if(at<=this.now()) throw Error('提醒时间已经过去了');
    const r={id:'r'+this.now()+Math.random().toString(36).slice(2,6),title:t,dueAt:at,createdAt:this.now(),firedAt:null,missedAt:null,doneAt:null,dismissedAt:null,taskId:String(taskId||'')};
    this.data.reminders.push(r);
    this.data.reminders.sort((a,b)=>a.dueAt-b.dueAt);
    this.pruneReminders();
    return r;
  }

  /* 改一条提醒。
     只动标题：保留原来的提醒状态，改了错别字不会把它重新叫一遍。
     动了时间：清掉 fired / missed / dismissed / done，让它在新的时间重新响。
     时间只允许改到将来；如果原时间已经过去、而用户没动时间，就保持原样。 */
  updateReminder({id,title,dueAt}={}) {
    const r=this.data.reminders.find(x=>x.id===id);
    if(!r) throw Error('这条提醒已经不在了');
    const t=String(title!=null?title:r.title).trim().slice(0,40);
    if(!t) throw Error('请填写提醒内容');
    let at=r.dueAt;
    if(dueAt!=null) {
      const next=Math.floor(Number(dueAt)/60000)*60000;
      if(!Number.isFinite(next)) throw Error('请选择提醒时间');
      if(next!==r.dueAt) {
        if(next<=this.now()) throw Error('提醒时间已经过去了');
        at=next;
      }
    }
    r.title=t;
    if(at!==r.dueAt) {
      r.dueAt=at;
      r.firedAt=null; r.missedAt=null; r.dismissedAt=null; r.doneAt=null;
      this.data.reminders.sort((a,b)=>a.dueAt-b.dueAt);
    }
    return r;
  }

  pruneReminders() {
    const rs=this.data.reminders;
    if(rs.length<=200) return;
    const cut=this.now()-30*24*3600*1000;
    this.data.reminders=rs.filter(r=>!(r.doneAt&&r.doneAt<cut)&&!(r.dismissedAt&&r.dismissedAt<cut));
    if(this.data.reminders.length>200) this.data.reminders=this.data.reminders.slice(-200);
  }

  /* 到期未触发的提醒：就地打上 firedAt，保证只返回一次。
     超出 graceMs 的算「错过」，只进列表不演戏。 */
  dueReminders(now=this.now(),graceMs=6*3600*1000) {
    const out=[];
    for(const r of this.data.reminders) {
      if(r.firedAt!=null||r.doneAt!=null||r.dueAt>now) continue;
      const late=now-r.dueAt;
      r.firedAt=now;
      const missed=late>graceMs;
      if(missed) r.missedAt=now;
      out.push({...r,late,missed});
    }
    return out;
  }

  /* 晚上到点汇总今天没做完的：一天只返回一次，没有未完成就不打扰 */
  dueDailyReview(now=this.now(),at='22:30') {
    const d=new Date(now);
    const [h,m]=String(at).split(':').map(Number);
    if(d.getHours()*60+d.getMinutes()<(h||0)*60+(m||0)) return null;
    const key=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    if(this.data.lastReviewDate===key) return null;
    const open=this.data.tasks.filter(t=>!t.completed);
    this.data.lastReviewDate=key;
    if(!open.length) return null;
    return {key,count:open.length,titles:open.slice(0,5).map(t=>t.title),total:open.length};
  }

  record(p,partial) {
    if(p.kind!=='focus') return;
    const elapsed=this.elapsedOf(p);
    if(elapsed<60000 || this.data.sessions.some(s=>s.id===p.id)) return;
    const topic=this.data.topics.find(t=>t.id===p.topicId);
    const task=this.data.tasks.find(t=>t.id===p.taskId);
    /* 分类现在由「这一轮选的大类/小任务」决定，不再从待办任务身上取。
       topicName 存一份快照：小任务以后改了名或删了，历史明细还认得出「物理」。 */
    this.data.sessions.push({
      id:p.id,
      catId:p.catId||topic?.catId||'other',
      topicId:p.topicId||'',
      topicName:topic?.name||task?.title||'',
      // 老接口（传 taskId 的调用）还认这两个字段，新记录留空
      taskId:p.taskId||'',
      taskTitle:task?.title||'',
      start:p.startedAt,
      minutes:Math.floor(elapsed/60000),
      partial,
      planned:p.countUp?0:p.total/60000
    });
    this.data.sessions=this.data.sessions.slice(-2000);
    if(partial) return;
    if(topic) topic.count=(topic.count||0)+1;
    if(task) task.done=(task.done||0)+1;
  }
  tick() {
    const p=this.data.current;
    if(!p || p.countUp || p.paused || this.remaining(p)>0) return false;
    this.record(p,false);
    if(p.kind==='focus') this.data.completed++;
    this.data.next=p.kind==='focus' ? (this.data.completed%this.data.settings.rounds===0?'long':'short') : 'focus';
    this.data.notice={id:p.id,kind:p.kind,at:this.now()};
    this.data.current=null;
    return true;
  }
  command(action,arg={}) {
    this.tick();
    const d=this.data,p=d.current;
    switch(action) {
      case 'migrate': this.migrate(arg); break;
      case 'start': {
        if(p) break; // Prevent accidental replacement of an active or paused round.
        const kind = arg.countUp ? 'focus' : (['focus','short','long'].includes(arg.kind)?arg.kind:d.next);
        /* 这一轮属于哪个大类 / 小任务：优先小任务（自带大类），
           其次显式传的大类；老调用只传 taskId 的话，仍然从待办身上取一次。 */
        let catId='', topicId='', legacyTask='';
        if(kind==='focus'){
          const tp=this.data.topics.find(t=>t.id===arg.topicId);
          if(tp){topicId=tp.id;catId=tp.catId;}
          else if(arg.catId && d.cats.some(c=>c.id===arg.catId)) catId=arg.catId;
          else if(arg.taskId!==undefined){
            const t=d.tasks.find(x=>x.id===arg.taskId);
            if(t){catId=t.catId;d.selected=arg.taskId;legacyTask=arg.taskId;}
          }
          if(!catId) catId=d.cats.some(c=>c.id===d.selCat)?d.selCat:(d.cats[0]||CATS[0]).id;
          d.selCat=catId;
          d.selTopic=topicId;
        }
        if(arg.countUp){
          d.current={id:'p'+this.now()+'-'+Math.random().toString(36).slice(2,8),kind:'focus',catId,topicId,taskId:legacyTask,total:0,remaining:0,end:0,startedAt:this.now(),paused:false,countUp:true,elapsed:0};
          d.notice=null;break;
        }
        const min=Math.round(Number(arg.min)||d.settings[kind]);
        const total=Math.min(180,Math.max(1,min))*60000;
        d.current={id:'p'+this.now()+'-'+Math.random().toString(36).slice(2,8),kind,catId:kind==='focus'?catId:'',topicId:kind==='focus'?topicId:'',taskId:kind==='focus'?legacyTask:'',total,remaining:total,end:this.now()+total,startedAt:this.now(),paused:false};
        d.notice=null;break;
      }
      case 'pause': if(p && !p.paused) {if(p.countUp) p.elapsed=this.elapsedOf(p); else p.remaining=this.remaining(p);p.paused=true;} break;
      case 'resume': if(p?.paused) {if(p.countUp) p.startedAt=this.now()-(p.elapsed||0); else p.end=this.now()+p.remaining;p.paused=false;} break;
      case 'stop': if(p) this.record(p,true);d.current=null;d.notice=null;d.next='focus';break;
      case 'select': d.selected=String(arg.id||'');break;
      /* ---------- 番茄钟自己的分类：大类 + 小任务 ---------- */
      case 'pickCat': {
        const id=String(arg.id||'');
        if(d.cats.some(c=>c.id===id)) d.selCat=id;
        break;
      }
      case 'pickTopic': {
        const id=String(arg.id||'');
        if(!id){d.selTopic='';break;}
        const tp=d.topics.find(t=>t.id===id);
        if(tp){d.selTopic=tp.id;d.selCat=tp.catId;}
        break;
      }
      case 'topicAdd': {
        const name=String(arg.name||'').trim().slice(0,24);
        if(!name) throw Error('给小任务起个名字');
        const catId=d.cats.some(c=>c.id===arg.catId)?arg.catId:d.selCat;
        const tp={id:'tp'+this.now()+Math.random().toString(36).slice(2,6),catId,name,createdAt:this.now(),count:0};
        d.topics.push(tp);
        d.selCat=catId;d.selTopic=tp.id;
        break;
      }
      case 'topicRename': {
        const tp=d.topics.find(t=>t.id===arg.id);
        const name=String(arg.name||'').trim().slice(0,24);
        if(tp&&name) tp.name=name;
        break;
      }
      case 'topicDelete': {
        d.topics=d.topics.filter(t=>t.id!==arg.id);
        if(d.selTopic===arg.id) d.selTopic='';
        break;
      }
      case 'catAdd': {
        const name=String(arg.name||'').trim().slice(0,12);
        if(!name) throw Error('给大类起个名字');
        const id='c'+this.now().toString(36)+Math.random().toString(36).slice(2,4);
        const idx=(d.cats.length-CATS.length+CAT_COLORS.length)%CAT_COLORS.length;
        d.cats.push({id,name,color:CAT_COLORS[idx]});
        d.selCat=id;d.selTopic='';
        break;
      }
      case 'catRename': {
        const c=d.cats.find(x=>x.id===arg.id);
        const name=String(arg.name||'').trim().slice(0,12);
        if(c&&name) c.name=name;
        break;
      }
      case 'catDelete': {
        if(d.cats.length<=1) throw Error('至少留一个大类');
        const id=String(arg.id||'');
        const fallback=d.cats.find(c=>c.id!==id)||CATS[0];
        /* 大类删了，小任务不跟着消失：挂到剩下的大类下，历史记录照旧 */
        d.topics.forEach(t=>{if(t.catId===id)t.catId=fallback.id;});
        d.cats=d.cats.filter(c=>c.id!==id);
        if(d.selCat===id) d.selCat=fallback.id;
        break;
      }
      case 'add': {
        const title=String(arg.title||'').trim().slice(0,40);if(!title) break;
        const due=Math.floor(Number(arg.dueAt)/60000)*60000;
        d.tasks.unshift({id:'t'+this.now()+Math.random().toString(36).slice(2,6),title,catId:d.cats.some(c=>c.id===arg.catId)?arg.catId:'other',done:0,completed:false,createdAt:this.now(),dueAt:Number.isFinite(due)&&due>0?due:null});break;
      }
      case 'delete': d.tasks=d.tasks.filter(t=>t.id!==arg.id);if(d.selected===arg.id)d.selected='';break;
      case 'complete': {const t=d.tasks.find(t=>t.id===arg.id);if(t){t.completed=!t.completed;t.completedAt=t.completed?this.now():null;if(t.completed&&d.selected===t.id)d.selected='';}break;}
      case 'taskDue': {
        const t=d.tasks.find(x=>x.id===arg.id);
        if(t){const at=Math.floor(Number(arg.dueAt)/60000)*60000;t.dueAt=Number.isFinite(at)&&at>0?at:null;}
        break;
      }
      case 'reminderAdd': this.addReminder(arg);break;
      case 'reminderUpdate': this.updateReminder(arg);break;
      case 'reminderDelete': d.reminders=d.reminders.filter(r=>r.id!==arg.id);break;
      case 'reminderDone': {const r=d.reminders.find(x=>x.id===arg.id);if(r)r.doneAt=this.now();break;}
      case 'reminderDismiss': {const r=d.reminders.find(x=>x.id===arg.id);if(r)r.dismissedAt=this.now();break;}
      case 'reminderSnooze': {
        const r=d.reminders.find(x=>x.id===arg.id);
        if(r){const min=Math.max(1,Math.min(1440,Math.round(Number(arg.min)||10)));r.dueAt=Math.floor((this.now()+min*60000)/60000)*60000;r.firedAt=null;r.missedAt=null;r.dismissedAt=null;}
        break;
      }
      case 'settings':
        for(const key of ['focus','short','long','rounds','goal']) if(arg[key]!==undefined) {
          const n=Number(arg[key]); if(!Number.isFinite(n))throw Error('请填写有效数字');
          d.settings[key]=Math.max(1,Math.min(key==='rounds'?12:key==='goal'?30:180,Math.round(n)));
        }
        if(typeof arg.quietFocus==='boolean')d.settings.quietFocus=arg.quietFocus;
        break;
      default: if(action!=='get')throw Error('未知操作');
    }
    return this.snapshot();
  }
  snapshot(){return JSON.parse(JSON.stringify(this.data));}
}
module.exports={FocusEngine,DEFAULTS};
