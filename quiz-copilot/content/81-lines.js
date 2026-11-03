/* ============================================================
 * 答题助手 QuizCopilot — 小机器人话术库
 * 文件：content/81-lines.js
 * 说明：所有台词集中在这里，改台词只改这一个文件。
 *       每一类是一个数组，随机取一句，且最近说过的三句不会重复。
 *
 *       想加词：往对应数组里加字符串就行，注意单句别超过 18 个字，
 *       气泡最多显示三行，太长会被截断。
 *       想给某句话配表情：写成 ['一句话', 'wink']，
 *       表情见 POOL_MOOD 上方的说明，不写就用这一类的默认表情。
 * ============================================================ */
(() => {
  const Q = (window.__QC = window.__QC || {});

  const POOLS = {
    /* ---------- 摸头 ---------- */
    pet: [
      '嘿嘿…',
      '唔…舒服',
      '再摸一下嘛',
      '别停呀',
      '头发要乱了',
      '诶嘿',
      '你的手好轻',
      '咕噜咕噜…',
      '我头不硬的',
      '好痒…',
      '这样也行吗',
      '再摸就跟你走'
    ],

    /* 松手 */
    petEnd: [
      '诶？走了',
      '还想再摸会儿…',
      '好吧，去忙吧',
      '记得回来',
      '嗯…满足',
      '头发乱了吗'
    ],

    /* 双击 */
    double: [
      '嘿嘿',
      '蹦！',
      '看我跳得高不高',
      '再来一下',
      '飞起来啦',
      '这么喜欢戳我'
    ],

    /* 双击下半身：挠痒 */
    tickle: [
      '痒！别挠那儿',
      '哈哈别挠了',
      '那里不行啦',
      '腰…腰要断',
      '你挠我干嘛',
      '再挠就笑出声'
    ],

    /* 三击起 */
    triple: [
      '戳我干嘛…',
      '会疼的',
      '再戳就生气了',
      '我不是按钮啦',
      '别戳别戳',
      '脑袋要凹了',
      '有意见就说'
    ],

    /* 解题中被戳 */
    poke: [
      '在算了别催',
      '等一下下嘛',
      '马上就好',
      '脑袋要过热了',
      '再戳就慢给你看',
      '快好了快好了'
    ],

    /* 被甩晕 */
    dizzy: ['晕…', '天在转', '转圈圈…', '世界好晃', '我看见三个你'],

    /* 晕完闭眼 */
    daze: ['……', '呕…', '让我缓缓', '别动，还在转'],

    /* 面前快速甩鼠标被带晕 */
    shake: ['别晃啦…', '要吐了…', '停、停一下', '我不晕才怪'],

    /* 睡着被叫醒 */
    wake: ['！', '醒了醒了', '谁叫我', '我没睡'],

    /* 打哈欠 / 快睡 */
    sleepy: ['困…', '眯一会儿', '别吵…', '眼皮好重'],

    /* 拖完放手 */
    drop: ['放这儿啦', '这儿行吗', '视野不错', '新位置，记下了', '这儿离你近点'],

    /* 鼠标停在身上 */
    hover: ['点我一键解题', '要我帮忙吗', '点我试试', '叫我干嘛'],

    /* 长出蜘蛛网 */
    web: ['都长蜘蛛网了', '好久没人理我', '我是不是被忘了', '结网了哦', '这网织得还行吧'],

    /* 网被清掉 */
    webClear: ['呼，清爽了', '终于有人了', '谢谢，抖掉了', '憋死我了'],

    /* 番茄钟 */
    pomoStart: ['开始专注', '计时开始，别摸鱼', '这一段交给我'],
    pomoBreak: ['休息一下', '起来动动', '喝水时间'],
    pomoDone: ['时间到，起来走走', '这一段结束了', '完成，夸我'],
    pomoBreakDone: ['休息结束，继续吧', '回来啦，接着来', '歇够了没'],
    pomoStop: ['那就先到这儿', '计时停下了', '好，不催你'],

    /* ---------- 闲聊（82-chat.js 会挑） ---------- */
    greetMorning: [
      '早上好，今天几门？',
      '早，先来一题热热身？',
      '早呀，昨晚睡够了吗',
      '早上脑子最清楚，冲'
    ],
    greetNoon: [
      '中午了，别边吃边做题',
      '吃了没？',
      '下午还有课吗？',
      '中午歇会儿，眼睛也要吃饭'
    ],
    greetAfternoon: [
      '下午容易困，开个番茄？',
      '这个点适合啃硬骨头',
      '困了就趴五分钟',
      '下午茶时间到了吧'
    ],
    greetEvening: [
      '晚上好，今天进度怎么样？',
      '晚上效率高，别熬太晚',
      '天黑了，记得开灯',
      '晚上好，还剩几页？'
    ],
    greetLate: [
      '这个点了还在写？',
      '夜深了，做完这页就睡吧',
      '熬夜会变笨的哦',
      '我陪你，但你要早点睡'
    ],

    tip: [
      '右键我，有番茄钟和设置',
      '选中一段话，我会滚过去解释',
      '连做模式最后一页不替你交卷',
      '做题点我一下就行，不用开面板',
      '番茄钟可以绑任务，统计看时间花在哪',
      '嫌我烦的话，设置里能调话痨程度',
      '把我拖到顺手的位置，下次还在那儿',
      '题目在 iframe 里读不到，得单独开',
      '双击我是蹦一下，连点三下我会生气',
      '在我身上左右来回滑，可以摸头',
      'Alt+Q 面板，Alt+Shift+Q 解题',
      '面板和番茄窗都能拖标题栏',
      '答案填错了？面板里能单题重填'
    ],

    ask: [
      '今天这科难吗？',
      '要不要先定个 25 分钟？',
      '做了这么久，喝口水吧',
      '你更喜欢我安静点，还是多说两句？',
      '这页题多吗？',
      '今天还有几门？',
      '刚才那道题你本来会吗',
      '眼睛累不累，看看远处吧',
      '要不要听个冷笑话？',
      '你觉得我可爱吗'
    ],

    idle: [
      '我在这儿，需要就叫我',
      '这页字有点多…',
      '歇会儿眼睛吧',
      '有不会的可以选中问我',
      '我眯一会儿，有事戳我',
      '你写字真好看',
      '我在看你做题',
      '这题我一眼就会',
      '慢慢来，不着急'
    ],

    /* ============================================================
     * 按「你在用什么软件」说话（只在桌宠里生效，需要前台窗口权限）
     * 键名规则：app + 首字母大写，和 app-watch.js 里的 TABLE 对应。
     *
     * 写法有两种：
     *   '一句话'                  —— 用这个池的默认表情（POOL_MOOD）
     *   ['一句话', 'happy']       —— 这句单独指定表情
     * 表情可用：happy / wink / think / surprised / confused / sad /
     *          sleepy / peek / stretch / yaw
     *
     * 口吻：伙伴，不是监工。不评价、不催促、不喊「正事」。
     * ============================================================ */

    /* 音乐 */
    appMusic: [
      ['今天有什么喜欢听的歌嘛？', 'happy'],
      ['这首歌我也在跟着哼', 'happy'],
      ['前奏一响，我耳朵都竖起来了', 'surprised'],
      ['能借我一副耳朵听听吗', 'wink'],
      ['这个旋律有点上头', 'surprised'],
      ['歌单名字取得真有品味', 'happy'],
      ['我猜下一首是慢歌', 'think'],
      ['听着听着就想晃两下', 'stretch'],
      ['这个封面好好看', 'surprised'],
      ['你听歌的时候心情会变好吗', 'think'],
      ['我在旁边当个安静的听众', 'happy'],
      ['这歌让我想起点什么，说不上来', 'peek']
    ],

    /* 视频 */
    appVideo: [
      ['看什么呢，带我一起', 'happy'],
      ['这集讲什么的呀', 'think'],
      ['弹幕是不是比正片还热闹', 'wink'],
      ['这个 up 主说话好有意思', 'happy'],
      ['我坐你旁边一起看', 'happy'],
      ['这段我看了两遍都没懂', 'confused'],
      ['画质好好，像电影', 'surprised'],
      ['要不要边看边吃点东西', 'wink'],
      ['看累了就靠一下，我不吵', 'happy']
    ],

    /* 浏览器 */
    appBrowser: [
      ['又开了好多标签，像个书架', 'happy'],
      ['这页看起来好长', 'surprised'],
      ['要我帮你读一段吗', 'think'],
      ['找到想要的了吗', 'think'],
      ['这个网页配色挺舒服', 'happy'],
      ['慢慢翻，我等你', 'happy'],
      ['标签页多得像便利贴', 'wink']
    ],

    /* 编辑器 */
    appEditor: [
      ['写代码呢，我安静看着', 'think'],
      ['这个报错让我也瞅瞅？', 'confused'],
      ['一口气改这么多，厉害', 'surprised'],
      ['这个变量名好可爱', 'happy'],
      ['跑通了记得跟我说一声', 'happy'],
      ['我帮你数括号，你专心写', 'wink'],
      ['写累了我给你讲个冷笑话', 'wink']
    ],

    /* 终端 */
    appTerminal: [
      ['又在敲命令，好酷', 'surprised'],
      ['黑底白字看着就专业', 'think'],
      ['这行命令我记住了', 'happy'],
      ['我在这儿等你的结果', 'think'],
      ['手心有点出汗', 'strain']
    ],

    /* 聊天软件 */
    appChat: [
      ['在跟谁聊呀，笑得这么开心', 'happy'],
      ['回消息的样子好认真', 'think'],
      ['聊得开心就好', 'happy'],
      ['有我能帮上的就叫我', 'happy'],
      ['群里是不是又在发表情包', 'wink']
    ],

    /* 办公 */
    appOffice: [
      ['写东西呢？我陪你', 'happy'],
      ['这页排版看着真舒服', 'happy'],
      ['数字我帮不了，但可以陪你数', 'wink'],
      ['这段读起来挺顺的', 'happy'],
      ['要不要放首歌当背景', 'think']
    ],

    /* 会议 */
    appMeeting: [
      ['开会呢，我先安静', 'think'],
      ['我小声说话，你听你的', 'happy'],
      ['这会好像有点长，辛苦啦', 'sad'],
      ['讲到哪一页了', 'think'],
      ['开完会要不要歇会儿', 'happy']
    ],

    /* 游戏 */
    appGame: [
      ['玩得开心吗', 'happy'],
      ['这局赢了吗', 'surprised'],
      ['我也想试试，看着好好玩', 'wink'],
      ['输了也别气，我陪你再来', 'happy'],
      ['你操作好快，我眼睛跟不上', 'surprised']
    ],

    /* 阅读 */
    appPdf: [
      ['看论文呢', 'think'],
      ['这一段要我念给你听吗', 'happy'],
      ['这页字好多', 'surprised'],
      ['没看懂我们就再读一遍', 'think']
    ],

    /* 设计 / 剪辑 */
    appDesign: [
      ['在做图吗，颜色好好看', 'happy'],
      ['这个配色我喜欢', 'happy'],
      ['导出前再瞄一眼？', 'think'],
      ['图层好多，像搭积木', 'surprised']
    ],

    /* 文件资源管理器 */
    appExplorer: [
      ['找文件呢', 'think'],
      ['桌面挺热闹的', 'wink'],
      ['要我帮你记着放哪儿了吗', 'happy']
    ],

    /* AI 工具（WorkBuddy / ChatGPT 这类） */
    appAi: [
      ['准备给我加什么新功能嘛？', 'happy'],
      ['我想吃好吃的机器人蛋糕！', 'wink'],
      ['又在跟别的 AI 聊天，我有点吃醋', 'sad'],
      ['这个问题好难，我也想听', 'think'],
      ['我觉得你比它聪明', 'wink'],
      ['要不要也问问我呀', 'happy'],
      ['我也在偷偷学东西呢', 'peek'],
      ['今天要写点什么厉害的', 'surprised'],
      ['我帮不上就安静待着，不添乱', 'happy'],
      ['夸我一句，我就更有劲了', 'wink'],
      ['写到一半卡住的话，跟我说说', 'think'],
      ['我在这儿给你递水', 'happy']
    ],

    /* 笔记 / 知识库 */
    appNote: [
      ['在记什么呢', 'think'],
      ['这个笔记名字好认真', 'happy'],
      ['我帮你记住就行，你安心想', 'wink'],
      ['写得密密麻麻的', 'surprised'],
      ['以后翻回来看会很值', 'happy'],
      ['有想法就写下来，真好', 'happy']
    ],

    /* 工具类：远程控制 / 下载 / 网盘 */
    appTool: [
      ['远程呢，我在这头等你', 'think'],
      ['在传什么好东西呀', 'think'],
      ['下载进度我帮你盯着', 'happy'],
      ['网盘里是不是存了好多宝贝', 'wink'],
      ['传完了跟我说一声', 'happy']
    ],

    /* 认不出来的软件 */
    appOther: [
      ['换了个软件，我跟着看看', 'think'],
      ['在忙什么呢', 'think'],
      ['这个我没见过，好玩吗', 'surprised'],
      ['需要我就叫我', 'happy']
    ]

  };

  const RECENT = 3;      // 最近几句不重复
  const memory = {};     // pool 名 -> 最近说过的句子

  /* 每个池的默认表情；句子写成 ['话', 'wink'] 时以句子里的为准 */
  const POOL_MOOD = {
    appMusic: 'happy',
    appVideo: 'happy',
    appBrowser: 'think',
    appEditor: 'think',
    appTerminal: 'think',
    appChat: 'happy',
    appOffice: 'happy',
    appMeeting: 'think',
    appGame: 'happy',
    appPdf: 'think',
    appDesign: 'happy',
    appExplorer: 'think',
    appAi: 'happy',
    appNote: 'think',
    appTool: 'think',
    appOther: 'think',
    tip: 'wink',
    ask: 'peek',
    idle: 'happy',
    greetMorning: 'happy',
    greetNoon: 'happy',
    greetAfternoon: 'happy',
    greetEvening: 'happy',
    greetLate: 'sleepy'
  };

  const textOf = (item) => (Array.isArray(item) ? item[0] : item);
  const moodOf = (item) => (Array.isArray(item) ? item[1] : '');

  /* 抽一条：返回原始条目（可能是字符串，也可能是 ['话', '表情']） */
  function pickItem(name) {
    const pool = POOLS[name];
    if (!pool || !pool.length) return null;
    const used = memory[name] || [];
    const fresh = pool.filter((it) => used.indexOf(textOf(it)) === -1);
    const list = fresh.length ? fresh : pool;
    const item = list[Math.floor(Math.random() * list.length)];
    memory[name] = used.concat(textOf(item)).slice(-Math.min(RECENT, Math.max(1, pool.length - 1)));
    return item;
  }

  function pick(name, fallback) {
    const item = pickItem(name);
    return item == null ? (fallback || '') : textOf(item);
  }

  /* 带表情的版本：{ text, mood }，没配表情时用池默认 */
  function pickFx(name, fallback) {
    const item = pickItem(name);
    if (item == null) return { text: fallback || '', mood: '' };
    return { text: textOf(item), mood: moodOf(item) || POOL_MOOD[name] || '' };
  }

  /* 一次性把整池拿走（给测试用，或者你想在预览页里全部列出来） */
  function all(name) {
    return (POOLS[name] || []).map(textOf);
  }

  function stats() {
    const out = {};
    Object.keys(POOLS).forEach((k) => { out[k] = POOLS[k].length; });
    return out;
  }

  Q.lines = { pools: POOLS, pick, pickFx, all, stats, moodOf, POOL_MOOD };
})();
