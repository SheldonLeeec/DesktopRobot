param([int]$X1, [int]$Y1, [int]$X2, [int]$Y2, [int]$Steps = 8)

Add-Type -Namespace Q -Name M -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
[DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
[DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
[StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
'@

$orig = New-Object Q.M+POINT
[void][Q.M]::GetCursorPos([ref]$orig)

[void][Q.M]::SetCursorPos($X1, $Y1)
Start-Sleep -Milliseconds 150
# 先动一下，让窗口收到 hover
[void][Q.M]::SetCursorPos($X1, ($Y1 + 1))
Start-Sleep -Milliseconds 60
[void][Q.M]::SetCursorPos($X1, $Y1)
Start-Sleep -Milliseconds 80

[Q.M]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)   # LEFTDOWN
Start-Sleep -Milliseconds 80

for ($i = 1; $i -le $Steps; $i++) {
  $x = [int]($X1 + (($X2 - $X1) * $i / $Steps))
  $y = [int]($Y1 + (($Y2 - $Y1) * $i / $Steps))
  [void][Q.M]::SetCursorPos($x, $y)
  Start-Sleep -Milliseconds 30
}

Start-Sleep -Milliseconds 80
[Q.M]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)   # LEFTUP
Start-Sleep -Milliseconds 60

[void][Q.M]::SetCursorPos($orig.X, $orig.Y)
Write-Output "done"
