(async () => {
  const Q=window.__QC,api=window.petAPI;
  if(!Q?.mascot)return;
  if(document.body.dataset.wardrobe!=='window') {
    Q.wardrobePanel={open:()=>{Q.chatPanel?.close();api?.openWardrobe();},close:()=>{},isOpen:()=>false,el:()=>null};
    Q.wardrobe={close:()=>{}};return;
  }
  Q.ensureHost();const root=Q.S.shadow;
  const css=document.createElement('style');css.textContent=Q.mascot.CSS;root.append(css);
  const link=document.createElement('link');link.rel='stylesheet';link.href=new URL('./wardrobe.css',location.href).href;root.append(link);
  /* 等「衣橱自己的样式表」和「主题」都就位再建界面。
     以前是边建边等：先按没有样式表的裸结构画一帧，样式到了再跳一次，
     主题再覆盖一次 —— 所以点开衣橱会闪两下。 */
  const cssReady=new Promise((res)=>{link.addEventListener('load',()=>res(),{once:true});link.addEventListener('error',()=>res(),{once:true});setTimeout(res,900);});
  const themeReady=new Promise((res)=>{
    const t=window.QCTheme;
    if(t&&t.ready){t.ready.then(()=>res(),()=>res());return;}
    document.addEventListener('qc-theme-ready',()=>res(),{once:true});
    setTimeout(res,1200);
  });
  await Promise.all([cssReady,themeReady]);
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const KINDS=['hat','ears','neck','outfit','prop'];
  const tabs=[['sets','搭配推荐'],['hat','帽子'],['ears','耳饰'],['neck','颈饰'],['outfit','服装'],['prop','手持道具'],['saved','我的收藏']];
  const skins={blue:['星河蓝','#7995ff'],mint:['薄荷绿','#40c9a0'],peach:['蜜桃粉','#ff9d8b'],ink:['石墨灰','#7e8796']};
  const blank={hat:'none',ears:'none',neck:'none',outfit:'none',prop:'none'};
  const presets=[
    {name:'海风来信',skin:'blue',wear:{hat:'bucket',outfit:'sailor'}},
    {name:'草莓画家',skin:'peach',wear:{hat:'beret',neck:'star',outfit:'overalls'}},
    {name:'星夜魔法',skin:'blue',wear:{hat:'witch',outfit:'cape'}},
    {name:'周末出游',skin:'mint',wear:{hat:'cap',neck:'bandana',outfit:'jacket'}},
    {name:'猫咪值班',skin:'ink',wear:{ears:'cat',neck:'bell'}},
    {name:'庆祝时刻',skin:'peach',wear:{hat:'party',neck:'bow',outfit:'sailor'}},
    {name:'云朵烘焙师',skin:'peach',wear:{hat:'chef',outfit:'apron'}},
    {name:'七海冒险家',skin:'ink',wear:{hat:'pirate',neck:'medal',outfit:'jacket'}},
    {name:'西部来客',skin:'peach',wear:{hat:'cowboy',neck:'bandana',outfit:'overalls'}},
    {name:'月光舞会',skin:'ink',wear:{hat:'tophat',neck:'pearl',outfit:'tuxedo'}},
    {name:'青蛙雨天',skin:'mint',wear:{hat:'frog',outfit:'raincoat'}},
    {name:'春日野餐',skin:'peach',wear:{hat:'straw',neck:'camera',outfit:'overalls'}},
    {name:'晚安小熊',skin:'blue',wear:{hat:'sleepcap',neck:'moon',outfit:'knit'}},
    {name:'南瓜派对',skin:'peach',wear:{hat:'pumpkin',outfit:'cape'}},
    {name:'樱花祭',skin:'peach',wear:{hat:'sakura',neck:'ribbon',outfit:'kimono'}},
    {name:'森林精灵',skin:'mint',wear:{hat:'leaf',ears:'elf',neck:'badge',outfit:'cape'}},
    {name:'远航日记',skin:'blue',wear:{hat:'captain',neck:'camera',outfit:'sailor'}},
    {name:'冬日来信',skin:'peach',wear:{hat:'antler',neck:'headscarf',outfit:'knit'}},
    {name:'奶酪巡逻队',skin:'blue',wear:{ears:'mouse',neck:'ticket',outfit:'space'}},
    {name:'蜂蜜小熊',skin:'peach',wear:{ears:'bear',neck:'heart',outfit:'honey'}}
,
    {"name": "月球漫游员", "skin": "blue", "wear": {"hat": "astronaut", "outfit": "astronaut", "prop": "flag"}},
    {"name": "星愿魔法师", "skin": "blue", "wear": {"hat": "witch", "outfit": "wizard", "prop": "wand"}},
    {"name": "午后绅士", "skin": "ink", "wear": {"hat": "tophat", "neck": "bow", "outfit": "tuxedo", "prop": "cane"}},
    {"name": "海底来信", "skin": "mint", "wear": {"hat": "diver", "outfit": "diving"}},
    {"name": "紫丁香雨天", "skin": "peach", "wear": {"hat": "frog", "outfit": "raincoat", "prop": "umbrella"}},
    {"name": "王国守护者", "skin": "blue", "wear": {"hat": "crown", "outfit": "armor", "prop": "shield"}},
    {"name": "星光音乐节", "skin": "peach", "wear": {"hat": "phones", "outfit": "sports", "prop": "mic"}},
    {"name": "夜行小灯", "skin": "mint", "wear": {"hat": "leaf", "outfit": "explorer", "prop": "lantern"}},
    {"name": "彩虹工作室", "skin": "peach", "wear": {"hat": "beret", "outfit": "apron", "prop": "brush"}},
    {"name": "观星俱乐部", "skin": "blue", "wear": {"hat": "aviator", "outfit": "space", "prop": "telescope"}},
    {"name": "蔷薇舞会", "skin": "peach", "wear": {"hat": "crown", "outfit": "royal", "prop": "flower"}},
    {"name": "云端气球", "skin": "mint", "wear": {"hat": "straw", "outfit": "hoodie", "prop": "balloon"}},
    {"name": "糖果小龙", "skin": "mint", "wear": {"outfit": "dragon", "prop": "lollipop"}},
    {"name": "魔法图书馆", "skin": "blue", "wear": {"hat": "witch", "outfit": "wizard", "prop": "book"}},
    {"name": "森林侦探", "skin": "ink", "wear": {"hat": "tophat", "outfit": "detective", "prop": "telescope"}},
    {"name": "小小消防员", "skin": "peach", "wear": {"hat": "firehat", "outfit": "firefighter", "prop": "flag"}},
    {"name": "温柔治愈师", "skin": "mint", "wear": {"outfit": "doctor", "prop": "flower"}},
    {"name": "晚安星云", "skin": "blue", "wear": {"hat": "sleepcap", "outfit": "pajamas", "prop": "book"}},
    {"name": "剑与星光", "skin": "ink", "wear": {"hat": "crown", "outfit": "armor", "prop": "sword"}},
{"name": "火箭驾驶服", "skin": "blue", "wear": {"outfit": "pilot2", "prop": "none"}},
{"name": "地底矿工服", "skin": "blue", "wear": {"outfit": "miner2", "prop": "shovel2"}},
{"name": "月光观星袍", "skin": "blue", "wear": {"outfit": "moon2", "prop": "net2"}},
{"name": "风暴探险服", "skin": "blue", "wear": {"outfit": "storm2", "prop": "umbrella"}},
{"name": "花园工作服", "skin": "blue", "wear": {"outfit": "garden2", "prop": "flower"}},
{"name": "极地防寒服", "skin": "blue", "wear": {"outfit": "ice2", "prop": "lantern"}},
{"name": "马戏礼服", "skin": "blue", "wear": {"outfit": "circus2", "prop": "wind2"}}
  ].map(p=>({...p,wear:{...blank,...p.wear}}));
  let raw={};try{raw=JSON.parse(localStorage.getItem('qc.pet.store')||'{}');}catch(_){}
  Q.S.botWear=raw.botWear||blank;
  let current={wear:Q.mascot.getWear(),skin:skins[raw.botSkin]?raw.botSkin:'blue'};
  let category='sets',query='',undo=[],favorites=[];
  try{const v=JSON.parse(localStorage.getItem('qc.pet.outfits')||'[]');if(Array.isArray(v))favorites=v.filter(x=>x&&typeof x.name==='string'&&x.wear).slice(0,24).map(p=>({...p,wear:{...blank,...p.wear}}));}catch(_){}
  function bot(wear,skin,extra=''){
    return `<span class="qc-bot mannequin ${extra}" data-state="idle" data-skin="${esc(skin)}" ${KINDS.map(k=>`data-${k}="${esc(wear[k]||'none')}"`).join(' ')}>${Q.mascot.BOT_INNER}</span>`;
  }
  const card=document.createElement('section');card.className='studio';
  card.innerHTML=`<header><div class="brand"><span class="brand-mark">✦</span><div><h1>机器人衣橱</h1><p>给每天的陪伴，换一点新鲜感</p></div></div><button class="close" aria-label="关闭衣橱">×</button></header>
    <main><aside><div class="stage"><span class="stage-label">TODAY'S LOOK</span><div class="hero"></div><div class="pedestal"></div><span class="stage-caption">你的专属小伙伴</span></div><div class="performance-controls"><select aria-label="选择表演动作" class="action-picker"><option value="theme">穿搭专属动作</option></select><button data-action="perform">▶ 试试动作</button></div><p class="action-hint"></p><div class="outfit-summary"></div><div class="skin-row" aria-label="机身颜色"></div><div class="tools"><button data-action="random">✦ 灵感搭配</button><button data-action="undo">↶ 撤销</button><button data-action="reset">清空配饰</button></div><form class="save-look"><input maxlength="16" aria-label="收藏名称" placeholder="给这套穿搭取个名字"><button type="submit">收藏</button></form><p class="save-note">最多收藏 24 套，随时一键换回</p></aside>
    <section class="collection"><nav aria-label="配饰分类"></nav><div class="collection-heading"><h2></h2><span class="count"></span></div><input class="search" type="search" aria-label="搜索当前分类" placeholder="搜索当前分类，例如：帽、猫、星…"><div class="grid"></div></section></main>
    <footer><span class="status" role="status" aria-live="polite">选中即穿戴 · 自动保存</span><button class="done">穿好了</button></footer>`;
  root.append(card);
  /* 窗口拖动：shadow DOM 里的 -webkit-app-region: drag 不生效，
     和其他窗口一样交给主进程跟随式拖动（startFollow / stopFollow）。 */
  const hd=card.querySelector('header');
  hd.addEventListener('pointerdown',(e)=>{
    if(e.button!==0)return;
    if(e.target.closest('button'))return;
    api?.dragWardrobeStart?.();
    e.preventDefault();
  });
  window.addEventListener('pointerup',()=>api?.dragWardrobeEnd?.());
  window.addEventListener('pointercancel',()=>api?.dragWardrobeEnd?.());
  window.addEventListener('blur',()=>api?.dragWardrobeEnd?.());
  const picker=card.querySelector('.action-picker');
  const epicGroup=document.createElement('optgroup');
  epicGroup.label='史诗表演 · 6~9 秒';
  Object.entries(Q.motion.actions).forEach(([id,a])=>{
    const option=document.createElement('option');option.value=id;option.textContent=a.name;
    (a.tier==='epic'?epicGroup:picker).append(option);
  });
  if(epicGroup.children.length)picker.append(epicGroup);
  const $=s=>card.querySelector(s);
  function status(text){$('.status').textContent=text;}
  function render(){
    Q.motion.cancel($('.hero-bot'));
    $('.hero').innerHTML=bot(current.wear,current.skin,'hero-bot');
    $('.action-hint').textContent='专属动作 · '+Q.motion.actions[Q.motion.themed(current.wear)].name;
    $('.outfit-summary').textContent=KINDS.filter(k=>current.wear[k]!=='none').map(k=>Q.mascot.WEAR_CN[k][current.wear[k]]).join(' · ')||'轻装上阵，也很可爱';
    $('.skin-row').innerHTML=Object.entries(skins).map(([id,[label,color]])=>`<button title="${label}" aria-label="${label}" aria-pressed="${current.skin===id}" data-skin="${id}" style="--swatch:${color}">${current.skin===id?'✓':''}</button>`).join('');
    $('nav').innerHTML=tabs.map(([id,label])=>`<button data-tab="${id}" aria-pressed="${category===id}">${label}</button>`).join('');
    $('[data-action=undo]').disabled=!undo.length;
    let choices=[];
    if(category==='sets'){const all=presets.map((p,i)=>({...p,id:i}));choices=[...all.slice(20),...all.slice(0,20)];}
    else if(category==='saved')choices=favorites.map((p,i)=>({...p,id:i}));
    else choices=Q.mascot.WEAR_ITEMS[category].map(id=>({id,name:Q.mascot.WEAR_CN[category][id],wear:{...current.wear,[category]:id},skin:current.skin}));
    const total=choices.length;
    if(query)choices=choices.filter(p=>(p.name+' '+KINDS.map(k=>Q.mascot.WEAR_CN[k][p.wear[k]]||'').join(' ')).includes(query));
    $('h2').textContent=tabs.find(t=>t[0]===category)[1];$('.count').textContent=query?choices.length+' / '+total+' 款':total+' 款';
    $('.grid').innerHTML=choices.map(p=>{const selected=JSON.stringify(p.wear)===JSON.stringify(current.wear)&&p.skin===current.skin;return `<div class="item-wrap"><button class="item ${selected?'selected':''}" data-item="${esc(p.id)}" aria-pressed="${selected}" title="${esc(p.name)}"><span class="mini-stage">${bot(p.wear,p.skin)}</span><span class="item-name">${esc(p.name)}</span>${selected?'<span class="check">✓</span>':''}</button>${category==='saved'?`<button class="delete" data-delete="${p.id}" aria-label="删除收藏 ${esc(p.name)}">×</button>`:''}</div>`;}).join('') || (query?'<p class="empty">没有找到，换个关键词试试。</p>':'<p class="empty">还没有收藏。<br>搭配好后，在左侧给它起个名字吧。</p>');
  }
  function apply(next,label,remember=true){
    if(remember){undo.push(JSON.parse(JSON.stringify(current)));undo=undo.slice(-20);}
    current={wear:Q.mascot.setWear(next.wear),skin:skins[next.skin]?next.skin:'blue'};
    chrome.storage.sync.set({botSkin:current.skin});
    api?.wardrobeChanged(current);
    render();const hero=$('.hero');hero.classList.remove('changing');void hero.offsetWidth;hero.classList.add('changing');
    Q.motion.preview($('.hero-bot'),Q.motion.themed(current.wear));
    status(label+' · 已保存');
  }
  card.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.classList.contains('close')||b.classList.contains('done'))return api?.closeWardrobe();
    if(b.dataset.tab){category=b.dataset.tab;query='';$('.search').value='';render();card.querySelector(`[data-tab="${category}"]`)?.focus();return;}
    if(b.dataset.skin){apply({...current,skin:b.dataset.skin},skins[b.dataset.skin][0]);return;}
    if(b.dataset.delete!==undefined){favorites.splice(Number(b.dataset.delete),1);localStorage.setItem('qc.pet.outfits',JSON.stringify(favorites));render();status('已移除收藏，当前穿搭不变');return;}
    if(b.dataset.item!==undefined){
      const id=b.dataset.item;
      if(category==='sets'||category==='saved'){const p=(category==='sets'?presets:favorites)[Number(id)];apply(p,p.name);}
      else {apply({...current,wear:{...current.wear,[category]:id}},Q.mascot.WEAR_CN[category][id]);}
      const target=card.querySelector(`[data-item="${id}"]`);target?.focus({preventScroll:true});return;
    }
    if(b.dataset.action==='perform'){const id=picker.value==='theme'?Q.motion.themed(current.wear):picker.value;Q.motion.preview($('.hero-bot'),id,{stage:true});api?.perform?.(id);status(Q.motion.actions[id].name+' · 桌宠空闲时同步表演');return;}
    if(b.dataset.action==='undo'&&undo.length)apply(undo.pop(),'已撤销',false);
    if(b.dataset.action==='reset')apply({wear:blank,skin:current.skin},'轻装上阵');
    if(b.dataset.action==='random') {const options=presets.filter(p=>JSON.stringify(p.wear)!==JSON.stringify(current.wear)||p.skin!==current.skin);const p=options[Math.floor(Math.random()*options.length)];apply(p,p.name);}
  });
  $('.search').addEventListener('input',()=>{query=$('.search').value.trim();render();});
  $('.save-look').addEventListener('submit',e=>{e.preventDefault();const input=$('.save-look input');const name=input.value.trim()||'我的穿搭 '+(favorites.length+1);if(favorites.length>=24){status('收藏已满，先到「我的收藏」移除一套');return;}favorites.push({...JSON.parse(JSON.stringify(current)),name});localStorage.setItem('qc.pet.outfits',JSON.stringify(favorites));input.value='';category='saved';query='';$('.search').value='';render();status('已收藏「'+name+'」');});
  window.addEventListener('keydown',e=>{if(e.key==='Escape')api?.closeWardrobe();});
  render();
  window.__wardrobe={current:()=>current,apply,presets};
  /* 样式和内容都画完了，再让主进程把窗口显示出来 */
  api?.wardrobeReady?.();
})();
