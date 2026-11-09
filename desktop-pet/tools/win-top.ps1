param([int]$X, [int]$Y, [long]$Hwnd = 0)

# 单行 JSON：
#   顶层字段 = 屏幕坐标 (X,Y) 上系统认为最顶层的是哪个窗口（保持旧格式，分析脚本靠它）；
#   额外 win 字段 = 传入 -Hwnd 时，那个窗口自己的扩展样式
#   （是否 TOPMOST / 是否穿透），用来判断「覆盖层是不是悄悄掉了置顶」。
# 注意：PowerShell 默认不是 DPI 感知的，所以这里接收的是逻辑坐标（DIP），
# 与 Electron 的 getBounds()/命中盒同一坐标系，不要传物理像素。

Add-Type -Namespace Q -Name U -MemberDefinition @'
[DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
[DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hWnd, uint flags);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
[DllImport("user32.dll", CharSet=CharSet.Auto)] public static extern int GetClassName(IntPtr hWnd, System.Text.StringBuilder s, int n);
[DllImport("user32.dll", CharSet=CharSet.Auto)] public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder s, int n);
[DllImport("user32.dll")] public static extern long GetWindowLongPtr(IntPtr hWnd, int nIndex);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr hWnd);
[DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint cmd);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
[StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
[StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
'@

$pt = New-Object Q.U+POINT
$pt.X = $X
$pt.Y = $Y

$hit = [Q.U]::WindowFromPoint($pt)
if ($hit -eq [IntPtr]::Zero) {
  $o = [ordered]@{ x = $X; y = $Y; hwnd = 0; proc = 'none'; class = ''; title = '' }
} else {
  $root = [Q.U]::GetAncestor($hit, 2)
  $procId = 0
  [void][Q.U]::GetWindowThreadProcessId($root, [ref]$procId)
  $cls = New-Object System.Text.StringBuilder 256
  [void][Q.U]::GetClassName($root, $cls, 256)
  $txt = New-Object System.Text.StringBuilder 256
  [void][Q.U]::GetWindowText($root, $txt, 256)
  $pname = '?'
  try { $pname = (Get-Process -Id $procId -ErrorAction Stop).ProcessName } catch {}
  $o = [ordered]@{
    x     = $X
    y     = $Y
    hwnd  = [long]$root
    class = $cls.ToString()
    pid   = $procId
    proc  = $pname
    # 控制台输出编码不一定是 UTF-8，非 ASCII 会变乱码甚至破坏 JSON；
    # 标题只用于人工辨认，压成可打印 ASCII 就够。
    title = ($txt.ToString() -replace '[^\x20-\x5B\x5D-\x7E]', '?')
  }
}

# 前台窗口是谁：如果点击失效时前台是别的程序，这条能立刻看出来
$fgH = [Q.U]::GetForegroundWindow()
$fgPid = 0
[void][Q.U]::GetWindowThreadProcessId($fgH, [ref]$fgPid)
$fgProc = '?'
try { $fgProc = (Get-Process -Id $fgPid -ErrorAction Stop).ProcessName } catch {}
$o.fg = [ordered]@{ hwnd = [long]$fgH; pid = $fgPid; proc = $fgProc }

if ($Hwnd -ne 0) {
  $h = [IntPtr]$Hwnd
  $ex = 0
  $vis = $false
  $wcls = New-Object System.Text.StringBuilder 256
  try {
    $ex = [Q.U]::GetWindowLongPtr($h, -20)
    $vis = [Q.U]::IsWindowVisible($h)
    [void][Q.U]::GetClassName($h, $wcls, 256)
  } catch {}
  $o.win = [ordered]@{
    hwnd        = $Hwnd
    class       = $wcls.ToString()
    visible     = $vis
    exStyle     = ('0x{0:X}' -f $ex)
    topmost     = ((($ex -band 0x8) -ne 0))
    transparent = ((($ex -band 0x20) -ne 0))
    layered     = ((($ex -band 0x80000) -ne 0))
  }

  # 同进程的其它顶层窗口：如果某个「本该穿透」的窗口卡成不穿透，
  # 它就会把覆盖层上的点击吞掉（主窗 990x520 正好压在宠物那块）。
  $selfPid = 0
  [void][Q.U]::GetWindowThreadProcessId($h, [ref]$selfPid)
  $sib = @()
  $w2 = [Q.U]::GetTopWindow([IntPtr]::Zero)
  $j = 0
  while ($w2 -ne [IntPtr]::Zero -and $j -lt 400) {
    if ($w2 -ne $h -and [Q.U]::IsWindowVisible($w2)) {
      $p2 = 0
      [void][Q.U]::GetWindowThreadProcessId($w2, [ref]$p2)
      if ($p2 -eq $selfPid) {
        $r2 = New-Object Q.U+RECT
        if ([Q.U]::GetWindowRect($w2, [ref]$r2)) {
          $ex2 = [Q.U]::GetWindowLongPtr($w2, -20)
          $c2 = New-Object System.Text.StringBuilder 128
          [void][Q.U]::GetClassName($w2, $c2, 128)
          $sib += [ordered]@{
            hwnd        = [long]$w2
            class       = $c2.ToString()
            rect        = "$($r2.L),$($r2.T),$($r2.R - $r2.L)x$($r2.B - $r2.T)"
            topmost     = ((($ex2 -band 0x8) -ne 0))
            transparent = ((($ex2 -band 0x20) -ne 0))
            layered     = ((($ex2 -band 0x80000) -ne 0))
          }
        }
      }
    }
    $w2 = [Q.U]::GetWindow($w2, 2)
    $j++
  }
  $o.siblings = $sib
}

$o | ConvertTo-Json -Compress -Depth 4
