/* ============================================================
 * 打一个「能直接发给朋友」的整包
 * ------------------------------------------------------------
 * 朋友不需要 Node、不需要 npm，解压双击 desktop-pet\launch.vbs 就能跑。
 *
 * 三个必须满足的条件：
 *   1. desktop-pet 与 quiz-copilot 必须是兄弟目录 —— 渲染层用的是
 *      ../../quiz-copilot/content/80-mascot.js 这种相对路径
 *   2. node_modules 必须带上 —— electron.exe 就在里面，那是运行时
 *   3. tools/ 绝不能带 —— 里面有发布签名私钥
 *
 * 用法：node tools/pack-dist.js
 * 产物：dist/<name>.zip
 * ============================================================ */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const PET = path.join(__dirname, '..');            // desktop-pet
const ROOT = path.join(PET, '..');                 // 仓库根
const pkg = require(path.join(PET, 'package.json'));
const NAME = 'quizcopilot-pet-' + pkg.version + '-win-x64';
const DIST = path.join(ROOT, 'dist');
const STAGE = path.join(DIST, 'pack', NAME);
const OUT = path.join(DIST, NAME + '.zip');

/* 不带的东西：测试、打包脚本、私钥、临时截图、开发期依赖 */
const SKIP_TOP = new Set(['tests', 'tools', 'dist', '.git']);
const SKIP_MODULES = new Set(['@esbuild', '@types', '@trystero-p2p', 'trystero', '.bin', 'esbuild']);

function rm(p) {
  try { fs.rmSync(p, { recursive: true, force: true }); } catch (e) {}
}

function copyDir(src, dst, filter) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, ent.name);
    const to = path.join(dst, ent.name);
    if (filter && filter(from, ent)) continue;
    if (ent.isDirectory()) copyDir(from, to, filter);
    else if (ent.isFile()) fs.copyFileSync(from, to);
  }
}

/* ---------------- 1. 摆好目录 ---------------- */

rm(STAGE);
fs.mkdirSync(STAGE, { recursive: true });

console.log('复制 desktop-pet…');
copyDir(PET, path.join(STAGE, 'desktop-pet'), (from, ent) => {
  const rel = path.relative(PET, from).split(path.sep);
  if (rel.length === 1 && SKIP_TOP.has(ent.name)) return true;
  if (rel[0] === 'node_modules' && rel.length === 2 && SKIP_MODULES.has(ent.name)) return true;
  if (ent.name.endsWith('.local.json')) return true;
  if (rel.length === 1 && /^_.*\.(png|jpg)$/i.test(ent.name)) return true;
  return false;
});

console.log('复制 quiz-copilot…');
copyDir(path.join(ROOT, 'quiz-copilot'), path.join(STAGE, 'quiz-copilot'));

/* ---------------- 2. 使用说明 ---------------- */

fs.writeFileSync(path.join(STAGE, '开始使用.txt'), `QuizCopilot 桌宠 ${pkg.version}
============================================================

怎么启动
--------
双击  desktop-pet\\launch.vbs   （不要双击 electron.exe）

第一次启动要等 3～5 秒，桌宠会出现在屏幕右下角。
右下角任务栏的托盘里会有一个小图标，右键它能看到所有功能。

如果 Windows 提示「已保护你的电脑」
----------------------------------
点「更多信息」→「仍要运行」。这是没买代码签名证书的软件都会遇到的提示。

和朋友连在一起
--------------
1. 右键桌宠 →「好友与联机…」（或按 Ctrl+Alt+M）
2. 一方点「创建房间」，把邀请码发给另一方
3. 另一方在同一页粘贴邀请码 →「加入房间」
4. 之后每次开机都会自动进同一个房间，两只桌宠会互相看见
   （不想自动进房：设置 →「启动与更新」→ 关掉「启动时回到上次的房间」）

房间里还能做什么
----------------
- 发照片：输入框左边 🖼，或 Ctrl+V 粘贴截图；对方看到缩略图，点开看全貌
- 撤回：2 分钟内，鼠标移到自己的消息上点「↩ 撤回」
- 叮一下：成员行右侧 🔔，对方电脑会响一声
- 留言木牌：左栏「我的留言」写一句，你的桌宠脚边会立块牌子
- 看朋友在干嘛：成员第二行会显示「看视频 · 哔哩哔哩」这类状态（可在设置里关）
- 多人房：先在左栏点某个人，互动就只对他

常用快捷键
----------
Ctrl+Alt+M   好友与联机（聊天 / 互动 / 设置）
Ctrl+Alt+P   番茄钟
Ctrl+Alt+T   待办与提醒
Ctrl+Alt+O   让客人回避（共享屏幕前按一下）
Ctrl+Alt+Q   显示 / 隐藏桌宠

数据存在哪
----------
%APPDATA%\\quizcopilot-pet
删掉这个文件夹等于恢复出厂；聊天、提醒、穿搭和照片都在里面。

关于更新
--------
程序每小时会看一眼新版本（可在「设置 → 启动与更新」里改频率）。
更新只下载程序文件（几百 KB），不动这里的 node_modules。

开机自启
--------
默认不开。需要的话：设置 →「启动与更新」→ 打开「开机自动启动桌宠」，
以后登录 Windows 它自己起来，不用再点 launch.vbs。

注意
----
- 整个文件夹可以放在任何位置，但别放进 C:\\Program Files
  （那里没有写权限，自动更新会装不上）
- node_modules 不要删，那是运行这个程序需要的 Electron 本体
- 想卸载：直接删掉整个文件夹，再把 %APPDATA%\\quizcopilot-pet 删掉

系统要求
--------
Windows 10 / 11，64 位。
`, 'utf8');

/* ---------------- 3. 压缩 ---------------- */

rm(OUT);
console.log('压缩中（约 380MB，需要一两分钟）…');
const ps = [
  'Add-Type -AssemblyName System.IO.Compression.FileSystem',
  '$ErrorActionPreference = "Stop"',
  '[System.IO.Compression.ZipFile]::CreateFromDirectory(' +
    JSON.stringify(STAGE) + ', ' + JSON.stringify(OUT) + ', ' +
    '[System.IO.Compression.CompressionLevel]::Optimal, $true)'
].join('; ');

execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
  stdio: 'inherit',
  timeout: 15 * 60 * 1000
});

const mb = (fs.statSync(OUT).size / 1024 / 1024).toFixed(1);
console.log('完成：' + OUT);
console.log('大小：' + mb + ' MB');
console.log('解压后大小：约 380 MB');
