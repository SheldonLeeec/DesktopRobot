/* ============================================================
 * 打一个「能直接发给朋友」的整包
 * ------------------------------------------------------------
 * 朋友不需要 Node、不需要 npm，解压后双击最上面的 QuizCopilot.exe 就能跑。
 *
 * 解压后的样子（刻意让 exe 在第一层）：
 *   QuizCopilot.exe          ← 唯一的入口，带图标
 *   *.dll / locales/ / ...   ← Electron 运行时（必须和 exe 同级）
 *   desktop-pet/             ← 程序代码
 *   quiz-copilot/            ← 扩展资源
 *   使用说明.txt
 *
 * 三个必须满足的条件：
 *   1. desktop-pet 与 quiz-copilot 必须是兄弟目录 —— 渲染层用的是
 *      ../../quiz-copilot/content/80-mascot.js 这种相对路径
 *   2. Electron 运行时（dll/pak/locales）必须和 exe 同级，所以整份搬到包根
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
/* 解压出来的文件夹名字用 ASCII：中文目录名在不同压缩软件里会乱码，
   用户第一眼看到「QuizCopilot×À³è」只会以为文件坏了。 */
const STAGE = path.join(DIST, 'pack', 'QuizCopilot-Pet-' + pkg.version);
const OUT = path.join(DIST, NAME + '.zip');
const EXE = 'QuizCopilot.exe';

/* 不带的东西：测试、打包脚本、私钥、临时截图、开发期依赖、打包工具自己 */
const SKIP_TOP = new Set(['tests', 'tools', 'dist', '.git']);
const SKIP_MODULES = new Set(['@esbuild', '@types', '@trystero-p2p', 'trystero', '.bin', 'esbuild', 'rcedit', '@electron']);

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

/* 1.1 先把 Electron 运行时搬到包根，并改名成产品名。
       electron.exe 改名后仍能正常工作：它按 exe 自己所在的目录找 dll 和 resources。 */
console.log('搬 Electron 运行时…');
copyDir(path.join(PET, 'node_modules', 'electron', 'dist'), STAGE);
const rawExe = path.join(STAGE, 'electron.exe');
if (!fs.existsSync(rawExe)) throw new Error('没找到 electron.exe，先 npm install');
fs.renameSync(rawExe, path.join(STAGE, EXE));

/* 1.2 写图标和版本信息：不写的话任务管理器里会显示成「Electron」 */
const ico = path.join(PET, 'build', 'icon.ico');
if (fs.existsSync(ico)) {
  const rcedit = path.join(PET, 'node_modules', 'rcedit', 'bin', 'rcedit-x64.exe');
  if (!fs.existsSync(rcedit)) throw new Error('没装 rcedit，先 npm install');
  const four = pkg.version.split('.').length < 4 ? pkg.version + '.0' : pkg.version;
  console.log('写图标与版本信息…');
  execFileSync(rcedit, [
    path.join(STAGE, EXE),
    '--set-icon', ico,
    '--set-version-string', 'FileDescription', 'QuizCopilot 桌宠',
    '--set-version-string', 'ProductName', 'QuizCopilot 桌宠',
    '--set-version-string', 'CompanyName', 'QuizCopilot',
    '--set-file-version', four,
    '--set-product-version', four
  ], { stdio: 'inherit' });
} else {
  console.warn('没有 build/icon.ico，跳过图标（先跑 node tools/make-icon.js）');
}

console.log('复制 desktop-pet…');
copyDir(PET, path.join(STAGE, 'desktop-pet'), (from, ent) => {
  const rel = path.relative(PET, from).split(path.sep);
  if (rel.length === 1 && SKIP_TOP.has(ent.name)) return true;
  // 运行时已经搬到包根了，这里不能再带一份（省 200MB）
  if (rel[0] === 'node_modules' && rel.length === 2 && ent.name === 'electron') return true;
  if (rel[0] === 'node_modules' && rel.length === 2 && SKIP_MODULES.has(ent.name)) return true;
  if (/\.local\.(json|html|css|js)$/i.test(ent.name)) return true;   // 本地预览/私钥，不进包
  if (rel.length === 1 && /^_.*\.(png|jpg)$/i.test(ent.name)) return true;
  return false;
});

/* 1.3 旧的启动脚本不要了：留着只会让人点错 */
for (const junk of ['launch.vbs', 'start.cmd']) {
  rm(path.join(STAGE, 'desktop-pet', junk));
}

console.log('复制 quiz-copilot…');
copyDir(path.join(ROOT, 'quiz-copilot'), path.join(STAGE, 'quiz-copilot'));

/* ---------------- 2. 使用说明 ---------------- */

fs.writeFileSync(path.join(STAGE, '使用说明.txt'), `QuizCopilot 桌宠 ${pkg.version}
============================================================

怎么启动（只有这一步）
--------------------
双击最上面的  QuizCopilot.exe

- 不要点 desktop-pet 文件夹，那里是程序本体，点进去也没有入口
- 第一次打开会等 3～5 秒，之后桌宠出现在屏幕右下角
- 会弹出一个小向导，五步教你怎么用，随时可以点「跳过」

如果 Windows 提示「已保护你的电脑」
----------------------------------
点「更多信息」→「仍要运行」。
这是没有购买代码签名证书的软件都会遇到的提示，不是病毒。

如果杀毒软件报毒
----------------
把整个文件夹加入白名单即可。程序不联网也能用（答题和看图才需要网络）。

第一次打开会看到什么
--------------------
一个五步向导：
  1. 桌宠住在右下角
  2. 右键它 = 全部功能
  3. 两个快捷键
  4. 数据都存在你自己电脑上
  5. 开机自启 / 自动更新（默认已勾上，可以取消）

跳过了也没关系：右键桌宠 →「再看一次新手引导」。

右键桌宠能做什么
----------------
待办与提醒      记事情、定时提醒
番茄钟          25 分钟专注
衣橱            换皮肤、换窗口材质
今天吃了什么    拍张照或说一句，自动算热量
好友与联机      和朋友的两只桌宠连在一起
设置            配色、字体、启动与更新

常用快捷键
----------
Ctrl+Alt+M   好友与联机
Ctrl+Alt+P   番茄钟
Ctrl+Alt+T   待办与提醒
Ctrl+Alt+D   记一顿
Ctrl+Alt+H   叫回桌宠
Ctrl+Alt+O   让客人回避（共享屏幕前按一下）
Ctrl+Alt+Q   显示 / 隐藏桌宠

两个已经替你打开的开关
----------------------
- 开机自动启动：登录 Windows 后它自己起来
- 自动检查更新：有新版本会自己换，下次启动生效
想关掉：右键桌宠 → 设置 →「启动与更新」。

数据存在哪
----------
%APPDATA%\\quizcopilot-pet
删掉这个文件夹等于恢复出厂（聊天、提醒、穿搭、饮食记录都在里面）。

卸载
----
1. 右键桌宠 → 设置 → 关掉「开机自动启动」
2. 删掉整个文件夹
3. 需要彻底清空的话，再删 %APPDATA%\\quizcopilot-pet

注意
----
- 整个文件夹可以放在任何位置，但别放进 C:\\Program Files（没有写权限，更新会失败）
- 移动位置后，开机自启会自动跟着更新，不用重新设置
- 想发给朋友：把整个文件夹压缩成 zip 发过去，对方解压后双击同一个 exe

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
console.log('入口：' + EXE + '（在压缩包第一层）');
