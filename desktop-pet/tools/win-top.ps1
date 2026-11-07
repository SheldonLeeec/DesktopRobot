param([int]$X, [int]$Y)

# 输出单行 JSON：这个屏幕坐标上，最顶层是哪个窗口。
# 注意：PowerShell 默认不是 DPI 感知的，所以这里接收的是逻辑坐标（DIP），
# 与 Electron 的 getBounds()/命中盒同一坐标系，不要传物理像素。

Add-Type -Namespace Q -Name U -MemberDefinition @'
[DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
[DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hWnd, uint flags);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
[DllImport("user32.dll", CharSet=CharSet.Auto)] public static extern int GetClassName(IntPtr hWnd, System.Text.StringBuilder s, int n);
[DllImport("user32.dll", CharSet=CharSet.Auto)] public static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder s, int n);
[StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
'@

$pt = New-Object Q.U+POINT
$pt.X = $X
$pt.Y = $Y

$hit = [Q.U]::WindowFromPoint($pt)
if ($hit -eq [IntPtr]::Zero) {
  Write-Output '{"hit":null}'
  exit 0
}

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
  # 控制台输出编码不一定是 UTF-8，非 ASCII 字符会变成乱码甚至破坏 JSON；
  # 这里统一压成可打印 ASCII，窗口标题只用来人工辨认，够用。
  title = ($txt.ToString() -replace '[^\x20-\x5B\x5D-\x7E]', '?')
}
$o | ConvertTo-Json -Compress
