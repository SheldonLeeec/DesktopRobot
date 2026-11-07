param([long]$Hwnd)

Add-Type -Namespace Q -Name U -MemberDefinition @'
[DllImport("user32.dll", SetLastError=true)] public static extern long GetWindowLongPtr(IntPtr hWnd, int nIndex);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
[DllImport("user32.dll", CharSet=CharSet.Auto)] public static extern int GetClassName(IntPtr hWnd, System.Text.StringBuilder s, int n);
[DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hWnd, uint flags);
'@

$h = [IntPtr]$Hwnd
$ex = [Q.U]::GetWindowLongPtr($h, -20)
$sb = New-Object System.Text.StringBuilder 256
[void][Q.U]::GetClassName($h, $sb, 256)
$root = [Q.U]::GetAncestor($h, 2)
$o = [ordered]@{
  hwnd        = $Hwnd
  root        = [long]$root
  class       = $sb.ToString()
  visible     = [Q.U]::IsWindowVisible($h)
  exStyle     = ('0x{0:X}' -f $ex)
  transparent = ((($ex -band 0x20) -ne 0))
  layered     = ((($ex -band 0x80000) -ne 0))
  topmost     = ((($ex -band 0x8) -ne 0))
  noactivate  = ((($ex -band 0x8000000) -ne 0))
}
$o | ConvertTo-Json -Compress
