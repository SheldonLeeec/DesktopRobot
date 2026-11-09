param([long]$Hwnd, [int]$X, [int]$Y, [int]$PreX = 700, [int]$PreY = 700, [int]$Clicks = 3)

Add-Type @"
using System; using System.Runtime.InteropServices;
public class PetFg {
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
[DllImport("user32.dll")] public static extern bool GetCursorPos(out P p);
[DllImport("user32.dll")] public static extern void mouse_event(uint f,uint dx,uint dy,uint d,UIntPtr e);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr w,out uint p);
[StructLayout(LayoutKind.Sequential)] public struct P {public int x,y;}
}
"@

function ProcOf([IntPtr]$h) {
  if ($h -eq [IntPtr]::Zero) { return 'none' }
  $procId = [uint32]0
  [void][PetFg]::GetWindowThreadProcessId($h, [ref]$procId)
  $p = Get-Process -Id $procId -ErrorAction SilentlyContinue
  if ($p) { return $p.ProcessName }
  return '?'
}

function ClickAt([int]$x, [int]$y) {
  [void][PetFg]::SetCursorPos($x, $y)
  Start-Sleep -Milliseconds 220
  [void][PetFg]::SetCursorPos($x, ($y + 1))
  Start-Sleep -Milliseconds 120
  [void][PetFg]::SetCursorPos($x, $y)
  Start-Sleep -Milliseconds 320
  [PetFg]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 90
  [PetFg]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 260
}

$orig = New-Object PetFg+P
[void][PetFg]::GetCursorPos([ref]$orig)

# 1) 先把前台换成别的程序（点一下桌面空白处）
ClickAt $PreX $PreY
$fgAfterPre = ProcOf ([PetFg]::GetForegroundWindow())

# 2) 在前台是别人的情况下点宠物
ClickAt $X $Y
$fgAfter1 = ProcOf ([PetFg]::GetForegroundWindow())
ClickAt $X $Y
ClickAt $X $Y
$fgAfter3 = ProcOf ([PetFg]::GetForegroundWindow())

[void][PetFg]::SetCursorPos($orig.X, $orig.Y)

[pscustomobject]@{
  hwnd = $Hwnd
  fgAfterPreClick = $fgAfterPre
  fgAfterPetClick1 = $fgAfter1
  fgAfterPetClick3 = $fgAfter3
  petAt = "$X,$Y"
} | ConvertTo-Json -Compress
