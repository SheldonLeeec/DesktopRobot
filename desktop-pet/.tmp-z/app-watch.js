/* ============================================================
 * 前台应用监听（主进程）
 * ------------------------------------------------------------
 * Electron 没有「当前前台窗口」的 API，这里常驻一个 PowerShell 进程，
 * 每 2.5 秒读一次 GetForegroundWindow 的进程名，映射成一个 app key。
 *
 * 只做三件事：认进程名、认产品名、防抖动。说什么话在 81-lines.js / 82-chat.js。
 * 想支持新软件：在 TABLE / ALIASES 里加一行；想加台词：加 appXxx 数组。
 *
 * 编码：Windows 中文系统上 PowerShell 重定向到管道的默认编码是 GBK，
 * 而 Node 端 setEncoding('utf8') —— 以前只要进程名带中文（B站客户端、
 * 雅思哥这类）就必然乱码。现在 PowerShell 只输出 Base64，
 * 纯 ASCII 过管道，Node 再按 UTF-8 解开，与系统码页无关。
 * ============================================================ */
const { spawn } = require('child_process');
const { EventEmitter } = require('events');

/* 进程名（小写）→ [key, 显示名] */
const TABLE = {
  /* AI 工具 */
  workbuddy: ['ai', 'WorkBuddy'],
  chatgpt: ['ai', 'ChatGPT'],
  claude: ['ai', 'Claude'],
  copilot: ['ai', 'Copilot'],
  kimi: ['ai', 'Kimi'],
  doubao: ['ai', '豆包'],
  qianwen: ['ai', '通义千问'],
  tongyi: ['ai', '通义千问'],
  yiyan: ['ai', '文心一言'],

  /* 笔记 / 知识库 */
  notion: ['note', 'Notion'],
  obsidian: ['note', 'Obsidian'],
  typora: ['note', 'Typora'],
  evernote: ['note', '印象笔记'],
  youdaonote: ['note', '有道云笔记'],
  wiznote: ['note', '为知笔记'],

  /* 音乐 */
  cloudmusic: ['music', '网易云音乐'],
  neteasecloudmusic: ['music', '网易云音乐'],
  qqmusic: ['music', 'QQ音乐'],
  kugou: ['music', '酷狗音乐'],
  kuwo: ['music', '酷我音乐'],
  spotify: ['music', 'Spotify'],
  foobar2000: ['music', 'foobar2000'],

  /* 视频（B站客户端的进程名有 bilibili / 哔哩哔哩 两种写法） */
  potplayermini64: ['video', 'PotPlayer'],
  potplayermini: ['video', 'PotPlayer'],
  potplayer: ['video', 'PotPlayer'],
  vlc: ['video', 'VLC'],
  mpv: ['video', 'mpv'],
  kmplayer: ['video', 'KMPlayer'],
  'mpc-hc64': ['video', 'MPC-HC'],
  bilibili: ['video', '哔哩哔哩'],
  '哔哩哔哩': ['video', '哔哩哔哩'],
  iqiyi: ['video', '爱奇艺'],
  youku: ['video', '优酷'],
  qqlive: ['video', '腾讯视频'],

  /* 浏览器 */
  chrome: ['browser', 'Chrome'],
  msedge: ['browser', 'Edge'],
  firefox: ['browser', 'Firefox'],
  brave: ['browser', 'Brave'],
  vivaldi: ['browser', 'Vivaldi'],
  opera: ['browser', 'Opera'],
  sogouexplorer: ['browser', '搜狗浏览器'],
  '360chrome': ['browser', '360 极速浏览器'],
  '360se': ['browser', '360 浏览器'],
  qqbrowser: ['browser', 'QQ 浏览器'],

  /* 编辑器 */
  code: ['editor', 'VS Code'],
  cursor: ['editor', 'Cursor'],
  devenv: ['editor', 'Visual Studio'],
  pycharm64: ['editor', 'PyCharm'],
  idea64: ['editor', 'IntelliJ IDEA'],
  webstorm64: ['editor', 'WebStorm'],
  sublime_text: ['editor', 'Sublime Text'],
  notepadpp: ['editor', 'Notepad++'],
  notepad: ['editor', '记事本'],

  /* 终端 */
  windowsterminal: ['terminal', 'Windows Terminal'],
  cmd: ['terminal', '命令提示符'],
  powershell: ['terminal', 'PowerShell'],
  pwsh: ['terminal', 'PowerShell'],
  conemu64: ['terminal', 'ConEmu'],
  alacritty: ['terminal', 'Alacritty'],
  wezterm: ['terminal', 'WezTerm'],
  mintty: ['terminal', 'Git Bash'],

  /* 聊天 */
  wechat: ['chat', '微信'],
  weixin: ['chat', '微信'],
  qq: ['chat', 'QQ'],
  telegram: ['chat', 'Telegram'],
  discord: ['chat', 'Discord'],
  dingtalk: ['chat', '钉钉'],
  wxwork: ['chat', '企业微信'],
  feishu: ['chat', '飞书'],
  lark: ['chat', '飞书'],
  slack: ['chat', 'Slack'],
  line: ['chat', 'LINE'],

  /* 办公 */
  winword: ['office', 'Word'],
  excel: ['office', 'Excel'],
  powerpnt: ['office', 'PowerPoint'],
  wps: ['office', 'WPS'],
  et: ['office', 'WPS 表格'],
  wpp: ['office', 'WPS 演示'],
  onenote: ['office', 'OneNote'],

  /* 会议 */
  zoom: ['meeting', 'Zoom'],
  teams: ['meeting', 'Teams'],
  wemeetapp: ['meeting', '腾讯会议'],

  /* 游戏 */
  steam: ['game', 'Steam'],
  wegame: ['game', 'WeGame'],
  yuanshen: ['game', '原神'],
  genshinimpact: ['game', '原神'],
  'wutheringwaves': ['game', '鸣潮'],
  epicgameslauncher: ['game', 'Epic'],
  goggalaxy: ['game', 'GOG'],

  /* 学习 / 考试 */
  'ieltsbro': ['study', '雅思哥'],
  'ielts': ['study', '雅思哥'],
  '雅思哥': ['study', '雅思哥'],

  /* 远程控制 / 下载 / 网盘 */
  todesk: ['tool', 'ToDesk'],
  sunloginclient: ['tool', '向日葵'],
  anydesk: ['tool', 'AnyDesk'],
  thunder: ['tool', '迅雷'],
  idman: ['tool', 'IDM'],
  baidunetdisk: ['tool', '百度网盘'],
  onedrive: ['tool', 'OneDrive'],

  /* 阅读 */
  acrobat: ['pdf', 'Acrobat'],
  acrord32: ['pdf', 'Acrobat Reader'],
  sumatrapdf: ['pdf', 'SumatraPDF'],
  foxitreader: ['pdf', '福昕阅读器'],

  /* 设计 */
  photoshop: ['design', 'Photoshop'],
  illustrator: ['design', 'Illustrator'],
  figma: ['design', 'Figma'],
  jianyingpro: ['design', '剪映'],

  /* 资源管理器 */
  explorer: ['explorer', '文件管理器']
};

/* 进程名不一定靠谱，但产品名 / 文件描述通常是人话。
   这些词出现在任意字段里就按对应软件认，优先级低于 TABLE 精确命中。 */
const ALIASES = [
  [/bilibili|哔哩哔哩|b站/, 'video', '哔哩哔哩'],
  [/wuthering|鸣潮/, 'game', '鸣潮'],
  [/genshin|原神/, 'game', '原神'],
  [/ielts|雅思/, 'study', '雅思哥'],
  [/youdao|有道/, 'note', '有道云笔记'],
  [/netease|网易云/, 'music', '网易云音乐'],
  [/wemeet|腾讯会议/, 'meeting', '腾讯会议'],
  [/wechat|微信/, 'chat', '微信'],
  [/dingtalk|钉钉/, 'chat', '钉钉'],
  [/feishu|lark|飞书/, 'chat', '飞书']
];

/* 自己、以及不该触发的（系统壳、输入法、开始菜单） */
const IGNORE = new Set([
  'electron', 'quizcopilot-pet', 'node', 'conhost',
  'searchapp', 'shellexperiencehost', 'startmenuexperiencehost',
  'textinputhost', 'applicationframehost', 'lockapp'
]);

const POLL_MS = 2500;
const SETTLE_MS = 1200;   // 切过去要停这么久才算「换了软件」，避免 Alt+Tab 刷屏

/* 每轮只输出一行 Base64：进程名 \t 产品名 \t 文件描述
   Base64 是纯 ASCII，不受系统代码页影响。 */
const PS_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -Namespace QcFg -Name W -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);'
while ($true) {
  $h = [QcFg.W]::GetForegroundWindow()
  $procId = 0
  [void][QcFg.W]::GetWindowThreadProcessId($h, [ref]$procId)
  $name = ''
  $prod = ''
  $desc = ''
  if ($procId -gt 0) {
    $p = Get-Process -Id $procId
    if ($p) {
      $name = $p.ProcessName
      try {
        $vi = $p.MainModule.FileVersionInfo
        if ($vi) { $prod = $vi.ProductName; $desc = $vi.FileDescription }
      } catch {}
    }
  }
  $line = $name + [char]9 + $prod + [char]9 + $desc
  [Console]::Out.WriteLine([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($line)))
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds ${POLL_MS}
}
`;

/* 进程名 / 产品名里常见的乱码特征。命中就当作「认不出来」，
   宁可退到「在用电脑」，也不把一串问号方块摆到朋友脸上。 */
const MOJIBAKE = /[\uFFFD]|锟斤拷|烫烫烫|屯屯屯|Ã.|Â.|â€|ï¿½/;
function readableName(v) {
  let s = String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  if (MOJIBAKE.test(s)) return '';
  // 只有 .exe 之类的纯文件名不算「人话」
  s = s.replace(/\.(exe|dll|app|bin)$/i, '').trim();
  if (!s || s.length > 32) return '';
  // 至少要有汉字、字母或数字；全是符号就丢掉
  if (!/[\u4e00-\u9fa5A-Za-z0-9]/.test(s)) return '';
  return s.slice(0, 24);
}

class AppWatch extends EventEmitter {
  constructor() {
    super();
    this.child = null;
    this.raw = '';          // 未读完的 stdout
    this.current = '';      // 已确认的进程名
    this.pending = '';      // 正在观察的新进程名
    this.last = null;       // 最近一条已确认的 { key, name, proc }，供联机补一次当前值
    this.foreground = '';   // 前台进程名（含被忽略的自己），给 z 序判断用
    this.timer = null;
    this.alive = false;
  }

  start() {
    if (this.child) return;
    try {
      this.child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-Command', PS_SCRIPT],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
      );
    } catch (e) {
      this.emit('error', e);
      return;
    }

    this.child.on('error', (e) => { this.alive = false; this.emit('error', e); });
    this.child.on('exit', () => {
      this.alive = false;
      this.child = null;
      this.emit('stop');
    });

    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk) => this._onData(chunk));
    this.alive = true;
  }

  _onData(chunk) {
    this.raw += chunk;
    const lines = this.raw.split(/\r?\n/);
    this.raw = lines.pop() || '';
    // 一次来多行时只看最后一行，中间的是历史采样
    const last = lines.filter((l) => l.trim() !== '').pop();
    if (last == null) return;

    let text = last.trim();
    let proc = '';
    let product = '';
    let desc = '';
    try {
      const decoded = Buffer.from(text, 'base64').toString('utf8');
      const parts = decoded.split('\t');
      if (parts.length >= 2) {
        proc = parts[0] || '';
        product = parts[1] || '';
        desc = parts[2] || '';
      } else {
        proc = decoded;
      }
    } catch (e) {
      /* 解不出来就按原样当进程名（兼容旧脚本 / 调试输出） */
      proc = text;
    }
    if (!proc && !product) return;
    if (process.env.APPWATCH_DEBUG) {
      console.log('FG_RAW=' + proc + ' | product=' + product + ' | desc=' + desc);
    }
    this._sample({ proc: proc, product: product, desc: desc });
  }

  _sample(info) {
    const key = String((info && info.proc) || '').toLowerCase();
    const sig = key + '\u0001' + String(info.product || '') + '\u0001' + String(info.desc || '');
    if (sig === this.pending) return;
    this.pending = sig;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.pending !== sig) return;
      const classified = AppWatch.classify(info);
      if (!classified) {
        /* 前台是我们自己（桌宠面板 / 设置窗）：记下这一点，
           主进程据此判断「现在不该抢 z 序」，否则会把桌宠顶到面板上面。 */
        this.current = key;
        this.foreground = key;
        this.emit('self');
        return;
      }
      if (classified.proc === this.current && this.last && classified.name === this.last.name) return;
      this.current = classified.proc;
      this.foreground = key;
      this.last = classified;
      this.emit('change', classified);
    }, SETTLE_MS);
  }

  /* 进程名 / 产品名 → { key, name, proc }
     - 命中 TABLE：用表里的显示名（永远是人话）
     - 命中 ALIASES：用别名里的显示名
     - 产品名可读：用它当显示名（雅思哥这类小众软件靠这个）
     - 都不行：key='other'，name 留空，界面显示「在用电脑」，绝不把乱码传出去 */
  static classify(input) {
    let proc = '';
    let product = '';
    let desc = '';
    if (typeof input === 'string') {
      proc = input;
    } else if (input && typeof input === 'object') {
      proc = String(input.proc || input.name || '');
      product = String(input.product || '');
      desc = String(input.desc || '');
    }
    const p = proc.toLowerCase().trim();
    if (!p && !product) return null;
    if (IGNORE.has(p)) return null;

    const hit = TABLE[p];
    if (hit) return { key: hit[0], name: hit[1], proc: p };

    const hay = (p + ' ' + product + ' ' + desc).toLowerCase();
    for (const [re, key, name] of ALIASES) {
      if (re.test(hay)) return { key: key, name: name, proc: p || name.toLowerCase() };
    }

    const shown = readableName(product) || readableName(desc);
    return { key: 'other', name: shown, proc: p || shown.toLowerCase() || 'other' };
  }

  /* 前台是不是我们自己的窗口。主进程用它决定「要不要把桌宠提到最上层」：
     用户正在看设置页时绝不能反复 moveTop，否则设置页会被压在桌宠下面。 */
  isSelfForeground() {
    return this.foreground === 'electron' || this.foreground === 'quizcopilot-pet';
  }

  stop() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.child) {
      try { this.child.kill(); } catch (e) {}
      this.child = null;
    }
    this.alive = false;
  }
}

module.exports = { AppWatch, TABLE, ALIASES, readableName };
