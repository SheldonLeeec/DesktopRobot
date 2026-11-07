param([int]$X, [int]$Y)

Add-Type -Namespace Q -Name U -MemberDefinition @'
[DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
[DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hWnd, uint flags);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
[DllImport("user32.dll", CharSet=CharSet.Auto)] public static extern int GetClassName(IntPtr hWnd, System.Text.StringBuilder s, int n);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
[DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr hWnd);
[DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint cmd);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
[StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
[StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
'@

function Describe([IntPtr]$h) {
  if ($h -eq [IntPtr]::Zero) { return "NULL" }
  $root = [Q.U]::GetAncestor($h, 2)
  $pid = 0
  [void][Q.U]::GetWindowThreadProcessId($root, [ref]$pid)
  $sb = New-Object System.Text.StringBuilder 256
  [void][Q.U]::GetClassName($root, $sb, 256)
  $pname = "?"
  try { $pname = (Get-Process -Id $pid -ErrorAction Stop).ProcessName } catch {}
  return ("hwnd=" + [long]$root + " class=" + $sb.ToString() + " pid=" + $pid + " (" + $pname + ")")
}

$pt = New-Object Q.U+POINT
$pt.X = $X; $pt.Y = $Y
$hit = [Q.U]::WindowFromPoint($pt)
$direct = [Q.U]::WindowFromPoint($pt)
$desc = Describe $direct

Write-Output ("点 (" + $X + "," + $Y + ") 直接命中: " + $desc)

# 从该点向上找：WindowFromPoint 已经返回最顶层，这里列一下该点上层都有谁（按 z 序）
$list = @()
$h = [Q.U]::GetTopWindow([IntPtr]::Zero)
$i = 0
$targetPid = 0
[void][Q.U]::GetWindowThreadProcessId($hit, [ref]$targetPid)
while ($h -ne [IntPtr]::Zero -and $i -lt 400) {
  $r = New-Object Q.U+RECT
  if ([Q.U]::GetWindowRect($h, [ref]$r)) {
    if ($X -ge $r.L -and $X -lt $r.R -and $Y -ge $r.T -and $Y -lt $r.B) {
      if ([Q.U]::IsWindowVisible($h)) {
        $sb = New-Object System.Text.StringBuilder 256
        [void][Q.U]::GetClassName($h, $sb, 256)
        $p = 0
        [void][Q.U]::GetWindowThreadProcessId($h, [ref]$p)
        $pn = "?"
        try { $pn = (Get-Process -Id $p -ErrorAction Stop).ProcessName } catch {}
        $list += [ordered]@{ z = $i; hwnd = [long]$h; class = $sb.ToString(); pid = $p; proc = $pn }
      }
    }
  }
  $h = [Q.U]::GetWindow($h, 2)   # GW_HWNDNEXT
  $i++
}
Write-Output "--- 该点上所有可见顶层窗口（从最上层开始）---"
$list | Select-Object -First 12 | ForEach-Object { Write-Output ("  z=" + $_.z + " " + $_.class + " pid=" + $_.pid + " (" + $_.proc + ") hwnd=" + $_.hwnd) }
