param([long]$Hwnd)

# 读一个窗口真实的扩展样式。
# 用途：我们这边记着「已经取消穿透」，系统那边却可能还挂着 WS_EX_TRANSPARENT——
# 表现就是「鼠标移上去有反应、按下去没有事件」。这个探针是唯一能看见真相的途径。

Add-Type -Namespace Q -Name U -MemberDefinition @'
[DllImport("user32.dll", SetLastError=true)] public static extern long GetWindowLongPtr(IntPtr hWnd, int nIndex);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
'@

$h = [IntPtr]$Hwnd
if ($h -eq [IntPtr]::Zero) { Write-Output '{"err":"no-hwnd"}'; exit 0 }
$ex = [Q.U]::GetWindowLongPtr($h, -20)
$o = [ordered]@{
  hwnd        = $Hwnd
  visible     = [Q.U]::IsWindowVisible($h)
  minimized   = [Q.U]::IsIconic($h)
  exStyle     = ('0x{0:X}' -f $ex)
  transparent = ((($ex -band 0x20) -ne 0))
  layered     = ((($ex -band 0x80000) -ne 0))
  topmost     = ((($ex -band 0x8) -ne 0))
  noactivate  = ((($ex -band 0x8000000) -ne 0))
}
$o | ConvertTo-Json -Compress
