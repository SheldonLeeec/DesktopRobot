/* ============================================================
 * 开机自启（Windows）
 * ------------------------------------------------------------
 * app.setLoginItemSettings 在开发目录形态下经常「写进去了但读不回来」：
 * 它按 executablePath + args 比对，参数稍有出入就返回 false；
 * 有些安全软件还会直接拦掉它写的那条 Run 值。表现就是设置页显示
 * 「系统没有接受开机自启」，而用户其实什么都没做错。
 *
 * 这里改成自己写 HKCU 的 Run 键（不需要管理员权限），并且：
 *   1. 写完立刻读回来，成功才算成功；
 *   2. Run 键被组策略挡住时，退到「启动」文件夹放一个 .lnk；
 *   3. 两样都失败才如实返回 false。
 *
 * 统一走 PowerShell：app-watch / 恶作剧已经依赖它，不再额外引入 reg.exe
 * （有些安全软件会把 reg.exe 直接拉黑）。
 *
 * 命令行统一走 wscript.exe + launch.vbs —— 和用户双击的入口完全一致，
 * 不会因为 ELECTRON_RUN_AS_NODE 之类的环境变量变成「启动了但没界面」。
 * ============================================================ */
const fs = require('fs');
const path = require('path');
const { execFileSync, execFile } = require('child_process');

const RUN_KEY = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const VALUE_NAME = 'QuizCopilotPet';

/* 启动项里要执行的命令。
 *
 * 以前是「wscript.exe + launch.vbs」，但 Windows 11 25H2 起 VBScript 默认
 * 作为可选功能关闭，脚本宿主直接不执行、也不报错 —— 表现为「启动项明明写了，
 * 开机就是不起来」。
 *
 * 现在统一直接启动 exe。要不要带 app 目录，看 exe 和程序目录是不是同一级：
 *   - 开发态：electron.exe + 程序目录；
 *   - 绿色版（0.26 起）：exe 在包根、程序在 desktop-pet/，同样要带目录；
 *   - asar 打包：程序就在 exe 旁边的 resources 里，不带参数。
 * 只认 exe 文件名（electron.exe）的老写法在改名成 QuizCopilot.exe 之后会漏参数，
 * 开机会起一个没有界面的空壳。 */
function launchCommand(appDir) {
  const exe = process.execPath;
  const sameDir = !!appDir && path.resolve(appDir) === path.resolve(path.dirname(exe));
  if (sameDir || !appDir) return '"' + exe + '"';
  return '"' + exe + '" "' + appDir + '"';
}

function startupDir() {
  const appData = process.env.APPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Roaming');
  return path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
}

function lnkPath() {
  return path.join(startupDir(), VALUE_NAME + '.lnk');
}

function psQuote(v) {
  return "'" + String(v).replace(/'/g, "''") + "'";
}

function ps(script) {
  return execFileSync('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000 }
  ).toString().trim();
}

/* 设置页打开时不能同步等 PowerShell（会卡住整个主进程），
   所以再提供一个异步查询。 */
function psAsync(script) {
  return new Promise((resolve, reject) => {
    execFile('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, timeout: 15000 },
      (err, stdout) => { if (err) reject(err); else resolve(String(stdout || '').trim()); }
    );
  });
}

function readScript() {
  return '$v = (Get-ItemProperty -Path ' + psQuote(RUN_KEY) + ' -Name ' + psQuote(VALUE_NAME) +
    ' -ErrorAction SilentlyContinue).' + VALUE_NAME + '; if ($v) { "1" } else { "0" }';
}

function readValue() {
  return ps(readScript()) === '1';
}

/* 当前是否真的会开机启动：Run 键或启动文件夹，二者之一即可 */
function read(appDir) {
  if (process.platform !== 'win32') return false;
  let has = false;
  try { has = readValue(); } catch (e) { has = false; }
  if (has) return true;
  try { return fs.existsSync(lnkPath()); } catch (e) { return false; }
}

async function readAsync(appDir) {
  if (process.platform !== 'win32') return false;
  try {
    if ((await psAsync(readScript())) === '1') return true;
  } catch (e) {}
  try { return fs.existsSync(lnkPath()); } catch (e) { return false; }
}

function writeRunKey(appDir) {
  const cmd = launchCommand(appDir);
  const out = ps(
    'if (-not (Test-Path ' + psQuote(RUN_KEY) + ')) { New-Item -Path ' + psQuote(RUN_KEY) + ' -Force | Out-Null }; ' +
    'New-ItemProperty -Path ' + psQuote(RUN_KEY) + ' -Name ' + psQuote(VALUE_NAME) +
    ' -Value ' + psQuote(cmd) + ' -PropertyType String -Force | Out-Null; ' +
    'if ((Get-ItemProperty -Path ' + psQuote(RUN_KEY) + ' -Name ' + psQuote(VALUE_NAME) +
    ' -ErrorAction SilentlyContinue).' + VALUE_NAME + ') { "1" } else { "0" }'
  );
  return out === '1';
}

/* 启动文件夹兜底：直接指向 exe，不再绕脚本宿主（25H2 上脚本宿主默认不可用）。 */
function writeShortcut(appDir) {
  const dir = startupDir();
  fs.mkdirSync(dir, { recursive: true });
  const isElectronBin = /[\\/]electron(\.exe)?$/i.test(process.execPath);
  const script = [
    '$ws = New-Object -ComObject WScript.Shell',
    '$s = $ws.CreateShortcut(' + psQuote(lnkPath()) + ')',
    '$s.TargetPath = ' + psQuote(process.execPath),
    '$s.Arguments = ' + psQuote(isElectronBin ? '"' + appDir + '"' : ''),
    '$s.WorkingDirectory = ' + psQuote(appDir),
    '$s.WindowStyle = 7',
    '$s.Description = "QuizCopilot 桌宠"',
    '$s.Save()'
  ].join('; ');
  ps(script);
  return fs.existsSync(lnkPath());
}

function remove(appDir) {
  if (process.platform !== 'win32') return true;
  try {
    ps('Remove-ItemProperty -Path ' + psQuote(RUN_KEY) + ' -Name ' + psQuote(VALUE_NAME) + ' -ErrorAction SilentlyContinue');
  } catch (e) {}
  try { if (fs.existsSync(lnkPath())) fs.unlinkSync(lnkPath()); } catch (e) {}
  return !read(appDir);
}

/* 返回「系统当前是否真的会在登录时启动它」 */
function apply(on, appDir) {
  if (process.platform !== 'win32') return false;
  if (!on) return remove(appDir) ? false : read(appDir);
  try {
    if (writeRunKey(appDir)) return true;
  } catch (e) { /* 组策略 / 安全软件拦了 Run 键，走快捷方式 */ }
  try {
    if (writeShortcut(appDir)) return true;
  } catch (e) {}
  return read(appDir);
}

module.exports = { apply, read, readAsync, remove, launchCommand, lnkPath, RUN_KEY, VALUE_NAME };
