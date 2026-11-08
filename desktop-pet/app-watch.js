/* ============================================================
 * 前台应用监听（主进程）
 * ------------------------------------------------------------
 * Electron 没有「当前前台窗口」的 API，这里常驻一个 PowerShell 进程，
 * 每 2.5 秒读一次 GetForegroundWindow 的进程名，映射成一个 app key。
 *
 * 只做两件事：认进程名、防抖动。说什么话在 81-lines.js / 82-chat.js。
 * 想支持新软件：在 TABLE 里加一行；想加台词：加 appXxx 数组。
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

  /* 视频 */
  potplayermini64: ['video', 'PotPlayer'],
  potplayermini: ['video', 'PotPlayer'],
  potplayer: ['video', 'PotPlayer'],
  vlc: ['video', 'VLC'],
  mpv: ['video', 'mpv'],
  kmplayer: ['video', 'KMPlayer'],
  'mpc-hc64': ['video', 'MPC-HC'],
  bilibili: ['video', '哔哩哔哩'],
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
  epicgameslauncher: ['game', 'Epic'],
  goggalaxy: ['game', 'GOG'],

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
  explorer: ['explorer', '文件资源管理器']
};

/* 自己、以及不该触发的（系统壳、输入法、开始菜单） */
const IGNORE = new Set([
  'electron', 'quizcopilot-pet', 'node', 'conhost',
  'searchapp', 'shellexperiencehost', 'startmenuexperiencehost',
  'textinputhost', 'applicationframehost', 'lockapp'
]);

const POLL_MS = 2500;
const SETTLE_MS = 1200;   // 切过去要停这么久才算「换了软件」，避免 Alt+Tab 刷屏

const PS_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -Namespace QcFg -Name W -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);'
while ($true) {
  $h = [QcFg.W]::GetForegroundWindow()
  $procId = 0
  [void][QcFg.W]::GetWindowThreadProcessId($h, [ref]$procId)
  $name = ''
  if ($procId -gt 0) {
    $p = Get-Process -Id $procId
    if ($p) { $name = $p.ProcessName }
  }
  [Console]::Out.WriteLine($name)
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds ${POLL_MS}
}
`;

class AppWatch extends EventEmitter {
  constructor() {
    super();
    this.child = null;
    this.raw = '';          // 未读完的 stdout
    this.current = '';      // 已确认的进程名
    this.pending = '';      // 正在观察的新进程名
    this.last = null;       // 最近一条已确认的 { key, name, proc }，供联机补一次当前值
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
    if (last != null) {
      if (process.env.APPWATCH_DEBUG) console.log('FG_RAW=' + last.trim());
      this._sample(last.trim());
    }
  }

  _sample(proc) {
    const key = String(proc || '').toLowerCase();
    if (key === this.pending) return;
    this.pending = key;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.pending !== key) return;
      if (key === this.current) return;
      this.current = key;
      const info = AppWatch.classify(key);
      if (info) { this.last = info; this.emit('change', info); }
    }, SETTLE_MS);
  }

  /* 进程名 → { key, name, proc }；忽略列表和未知进程分别处理 */
  static classify(proc) {
    const p = String(proc || '').toLowerCase();
    if (!p) return null;
    if (IGNORE.has(p)) return null;
    const hit = TABLE[p];
    if (hit) return { key: hit[0], name: hit[1], proc: p };
    return { key: 'other', name: p, proc: p };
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

module.exports = { AppWatch, TABLE };
