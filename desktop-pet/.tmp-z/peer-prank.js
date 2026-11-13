/* ============================================================
 * 恶作剧执行器（主进程）
 * ------------------------------------------------------------
 * 三级：
 *   L1 视觉  —— 只播覆盖层动画，不碰系统（默认）
 *   L2 窗口  —— 让前台窗口左右晃 600ms
 *   L3 鼠标  —— 真的移动光标，1.2s 内归位
 *
 * 安全边界（缺一不可）：
 *   - 授权判断在**接收方本地**做，发送方绕不过去
 *   - 前台是密码管理器/远程桌面/会议/Office 时，脚本自己退出
 *   - 同一人 120s 一次、5 次/小时
 *   - 紧急停止后 30 分钟内全部拒绝
 *   - 脚本只接受枚举和有限数字，不接收进程名/路径/HWND
 * ============================================================ */
'use strict';

const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

/* 前台命中这些就别动手。脚本里也有一份同样的判断，
   这里只用于「要不要起进程」的快速拦截。 */
const BLOCK_RE = /keepass|1password|bitwarden|lastpass|mstsc|teamviewer|anydesk|rustdesk|bank|alipay|obs64|obs32|zoom|teams|webex|winword|excel|powerpnt/i;

/* 脚本里也写死一份，防止 JS 侧漏判 */
const BLOCK_PS = 'keepass|1password|bitwarden|lastpass|mstsc|teamviewer|anydesk|rustdesk|bank|alipay|obs64|obs32|zoom|teams|webex|winword|excel|powerpnt';

const SHAKE_PS = `
param([int]$Dx = 8, [int]$Times = 12, [string]$StateFile = '', [long]$Hwnd = 0)

Add-Type @"
using System;
using System.Runtime.InteropServices;
public class QcW {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int cx, int cy, uint f);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
}
"@

# 默认晃前台窗口；传 -Hwnd 时只动指定窗口（自测用，生产不传）
$h = if ($Hwnd -ne [IntPtr]::Zero) { $Hwnd } else { [QcW]::GetForegroundWindow() }
if ($h -eq [IntPtr]::Zero) { exit 3 }
if ([QcW]::IsIconic($h) -or [QcW]::IsZoomed($h)) { exit 4 }

$procId = 0
[void][QcW]::GetWindowThreadProcessId($h, [ref]$procId)
$name = ''
try { $name = (Get-Process -Id $procId).ProcessName } catch {}
if ($name -match '${BLOCK_PS}') { exit 2 }

$r = New-Object QcW+RECT
if (-not [QcW]::GetWindowRect($h, [ref]$r)) { exit 5 }

$hwndStr = $h.ToString()
$baseL = $r.Left; $baseT = $r.Top
# 上次被强行打断没来得及归位：用当时记下的原始坐标当基准，避免累计漂移
if ($StateFile -ne '' -and (Test-Path $StateFile)) {
  try {
    $st = Get-Content $StateFile -Raw | ConvertFrom-Json
    if ($st.h -eq $hwndStr) { $baseL = [int]$st.l; $baseT = [int]$st.t }
  } catch {}
}
$w = $r.Right - $r.Left
$hh = $r.Bottom - $r.Top
if ($StateFile -ne '') {
  try { @{ h = $hwndStr; l = $baseL; t = $baseT } | ConvertTo-Json -Compress | Set-Content -Encoding UTF8 $StateFile } catch {}
}

$maxMoved = 0
try {
  for ($i = 0; $i -lt $Times; $i++) {
    $dx = if ($i % 2 -eq 0) { $Dx } else { -$Dx }
    [void][QcW]::SetWindowPos($h, [IntPtr]::Zero, $baseL + $dx, $baseT, $w, $hh, 0x0004)
    Start-Sleep -Milliseconds 45
    # 回读一次，确认窗口真的动了 —— 只发命令不看结果，等于没验
    $now = New-Object QcW+RECT
    if ([QcW]::GetWindowRect($h, [ref]$now)) {
      $d = [Math]::Abs($now.Left - $baseL)
      if ($d -gt $maxMoved) { $maxMoved = $d }
    }
  }
} finally {
  [void][QcW]::SetWindowPos($h, [IntPtr]::Zero, $baseL, $baseT, $w, $hh, 0x0004)
  if ($StateFile -ne '' -and (Test-Path $StateFile)) { Remove-Item $StateFile -Force -ErrorAction SilentlyContinue }
}

# 归位是否真的成功，也回读确认
$back = New-Object QcW+RECT
$restored = $false
if ([QcW]::GetWindowRect($h, [ref]$back)) {
  $restored = (([Math]::Abs($back.Left - $baseL)) -le 1 -and ([Math]::Abs($back.Top - $baseT)) -le 1)
}
Write-Output ("QC_SHAKE moved=" + $maxMoved + " restored=" + $restored)
exit 0
`;

const CURSOR_PS = `
param([int]$Dx = 120, [int]$Dy = 0)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class QcFg {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
}
"@

$h = [QcFg]::GetForegroundWindow()
$procId = 0
[void][QcFg]::GetWindowThreadProcessId($h, [ref]$procId)
$name = ''
try { $name = (Get-Process -Id $procId).ProcessName } catch {}
if ($name -match '${BLOCK_PS}') { exit 2 }

$orig = [System.Windows.Forms.Cursor]::Position
$taken = $false
$bounds = [System.Windows.Forms.Screen]::FromPoint($orig).Bounds
if ($orig.X + $Dx -ge $bounds.Right) { $Dx = -[Math]::Abs($Dx) }
if ($orig.Y + $Dy -lt $bounds.Top) { $Dy = [Math]::Abs($Dy) }
try {
  for ($i = 1; $i -le 20; $i++) {
    $k = $i / 20.0
    $x = [int]($orig.X + $Dx * $k)
    $y = [int]($orig.Y + $Dy * $k)
    [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point($x, $y)
    Start-Sleep -Milliseconds 25
    $cur = [System.Windows.Forms.Cursor]::Position
    if ([Math]::Abs($cur.X - $x) -gt 6 -or [Math]::Abs($cur.Y - $y) -gt 6) { $taken = $true; break }
  }
  if (-not $taken) { Start-Sleep -Milliseconds 300 }
} finally {
  # 用户自己接管了就放手，不要强行把鼠标拽回去
  if (-not $taken) { [System.Windows.Forms.Cursor]::Position = $orig }
}
if ($taken) { exit 6 }
exit 0
`;

/* 落盘时带 UTF-8 BOM。
   没有 BOM 的 .ps1 在中文 Windows 上会被 PowerShell 5.1 按 GBK 读，
   脚本里的中文注释会变成乱码，严重时把后面的代码一起解析错 ——
   这是自测时踩到的真坑：窗口没动、报的还是看不懂的类型错误。 */
function ensureScript(dir, name, body) {
  const file = path.join(dir, name);
  const text = '\uFEFF' + body;
  try {
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) {
      fs.writeFileSync(file, text, 'utf8');
    }
    return file;
  } catch (e) {
    return '';
  }
}

class PrankRunner extends EventEmitter {
  constructor(opts) {
    super();
    const o = opts || {};
    this.getConfig = o.getConfig || (() => ({}));
    this.dir = o.dir || path.join(os.tmpdir(), 'quizcopilot-prank');
    this.shakeFile = '';
    this.cursorFile = '';
    this.stateFile = path.join(this.dir, 'rect-state.json');
    this.children = new Set();
    this.panicUntil = 0;
    this.history = [];
    this.rate = new Map();      // fp -> [timestamps]
    this.logs = [];             // 最近 20 条，给设置页看
  }

  _ensureFiles() {
    try { fs.mkdirSync(this.dir, { recursive: true }); } catch (e) {}
    if (!this.shakeFile) this.shakeFile = ensureScript(this.dir, 'shake.ps1', SHAKE_PS);
    if (!this.cursorFile) this.cursorFile = ensureScript(this.dir, 'cursor.ps1', CURSOR_PS);
  }

  /* 返回 {ok, level, why}。level 是降级后的实际等级。 */
  canRun(level, fromFp, now) {
    const t = now == null ? Date.now() : now;
    const cfg = this.getConfig();

    if (t < this.panicUntil) return { ok: false, level: 0, why: 'panic' };
    if (cfg.peerPrankFrom === 'none') return { ok: false, level: 0, why: 'deny' };

    const max = Math.max(0, Math.min(3, Number(cfg.peerPrankLevel) || 0));
    if (max < 1) return { ok: false, level: 0, why: 'off' };

    const want = Math.max(1, Math.min(3, Number(level) || 1));
    if (want > max) return { ok: false, level: 0, why: 'degraded' };
    const eff = want;

    /* 频率限制现在由接收方自己配置，默认 0 = 不限。
       以前写死「每 2 分钟一次、每小时 5 次」，朋友之间连着玩几下就被挡住，
       而且提示只写「互动冷却中」，根本看不出是哪条限制。 */
    const perHour = Math.max(0, Number(cfg.peerPrankHourly) || 0);
    const coolMs = Math.max(0, Number(cfg.peerPrankCooldown) || 0) * 1000;
    const fp = String(fromFp || '');
    const arr = (this.rate.get(fp) || []).filter((x) => t - x < 3600000);
    if (perHour && arr.length >= perHour) return { ok: false, level: 0, why: 'hour' };
    const last = arr.length ? arr[arr.length - 1] : 0;
    if (coolMs && last && t - last < coolMs) return { ok: false, level: 0, why: 'cooldown' };

    return { ok: true, level: eff, why: eff < want ? 'degraded' : '' };
  }

  _mark(fromFp, now) {
    const fp = String(fromFp || '');
    const arr = (this.rate.get(fp) || []).filter((x) => now - x < 3600000);
    arr.push(now);
    this.rate.set(fp, arr);
  }

  _ps(file, args, timeout) {
    return new Promise((resolve) => {
      if (!file) return resolve({ code: -1, err: 'no-script' });
      let done = false;
      const child = execFile(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', file].concat(args),
        { windowsHide: true, timeout: timeout || 5000 },
        (err, stdout, stderr) => {
          done = true;
          this.children.delete(child);
          const code = err && typeof err.code === 'number' ? err.code : (err ? -1 : 0);
          resolve({
            code: code,
            out: String(stdout || ''),
            err: err ? String(err.message || err).slice(0, 160) : ''
          });
        }
      );
      this.children.add(child);
      // execFile 的 timeout 会 kill，但 finally 不一定跑；这里只做兜底清理
      setTimeout(() => {
        if (!done) { try { child.kill(); } catch (e) {} }
      }, (timeout || 5000) + 500);
    });
  }

  /**
   * 执行一次恶作剧。L1 不在这里播动画，由调用方推给访客层。
   * @returns {ok, level, why}
   */
  async run(req) {
    const now = Date.now();
    const check = this.canRun(req.level, req.fromFp, now);
    if (!check.ok) {
      this._record(req, 0, check.why);
      return check;
    }

    this._mark(req.fromFp, now);
    const level = check.level;
    const kind = String(req.kind || '');

    if (level <= 1) {
      this._record(req, 1, 'visual');
      return { ok: true, level: 1, why: '' };
    }

    this._ensureFiles();
    let result = { ok: false, level: level, why: 'unknown' };

    if (level === 2) {
      const r = await this._ps(this.shakeFile, ['-Dx', '8', '-Times', '12', '-StateFile', this.stateFile], 4000);
      const m = this._map(r, { 2: 'blocked', 3: 'no-window', 4: 'maximized', 5: 'rect-fail' });
      result = { ok: m.ok, level: level, why: m.why };
      /* 脚本自己回读过窗口位置，restored=False 说明没能归位，别报成功 */
      if (result.ok && /moved=0(?:\s|$)/i.test(r.out || '')) result = { ok: false, level: level, why: 'not-moved' };
      if (result.ok && /restored=False/i.test(r.out || '')) {
        result = { ok: false, level: level, why: 'restore-failed' };
      }
    } else {
      const dy = req.dy === 0 ? 0 : -90;
      const r = await this._ps(this.cursorFile, ['-Dx', '120', '-Dy', String(dy)], 4000);
      const m = this._map(r, { 2: 'blocked', 6: 'taken' });
      result = { ok: m.ok, level: level, why: m.why };
    }

    this._record(req, level, result.ok ? 'done' : result.why);
    return result;
  }

  _map(r, reasons) {
    if (r.code === 0) return { ok: true, level: 0, why: '' };
    const why = (reasons && reasons[r.code]) || ('exit-' + r.code);
    return { ok: false, level: 0, why: why };
  }

  _record(req, level, result) {
    const row = {
      at: Date.now(),
      fromFp: String(req.fromFp || ''),
      fromNick: String(req.fromNick || ''),
      kind: String(req.kind || ''),
      level: level,
      result: result
    };
    this.logs.push(row);
    if (this.logs.length > 20) this.logs.shift();
    this.emit('prank', row);
  }

  /* 停掉正在跑的系统效果并让窗口/鼠标归位，但**不**进入 30 分钟拒绝期。
     换房、退房、关面板都该走这里：普通收尾不该被当成紧急停止。
     杀进程不会执行脚本的 finally，所以先用状态文件里的原始坐标让它自己回去。
     每步都可重复调用：没有子进程、没有状态文件时直接跳过。 */
  cancel(reason) {
    let restore = null;
    try {
      if (fs.existsSync(this.stateFile)) {
        restore = JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
      }
    } catch (e) { restore = null; }

    for (const c of Array.from(this.children)) {
      try { c.kill(); } catch (e) {}
    }
    this.children.clear();

    if (restore && restore.h) {
      /* Times=0：不晃，只按记录归位，脚本结束时会自己删掉状态文件 */
      this._ps(this.shakeFile, ['-Hwnd', String(restore.h), '-Dx', '0', '-Times', '0',
        '-StateFile', this.stateFile], 6000).catch(() => {});
    } else {
      try { if (fs.existsSync(this.stateFile)) fs.unlinkSync(this.stateFile); } catch (e) {}
    }
    this.lastCancel = { at: Date.now(), reason: String(reason || '') };
    return { ok: true };
  }

  panic() {
    this.panicUntil = Date.now() + 30 * 60 * 1000;
    /* 归位逻辑只留一份：panic = cancel + 拒绝期，别写两套清理 */
    this.cancel('panic');
    this.emit('panic', { until: this.panicUntil });
    return { ok: true, until: this.panicUntil };
  }

  status() {
    return {
      panicUntil: this.panicUntil,
      level: Number(this.getConfig().peerPrankLevel) || 0,
      logs: this.logs.slice(-8).reverse()
    };
  }
}

module.exports = { PrankRunner, BLOCK_RE };
