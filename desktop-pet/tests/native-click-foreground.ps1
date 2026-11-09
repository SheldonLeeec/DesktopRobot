param([long]$Hwnd, [int]$X, [int]$Y, [int]$Clear = 1, [int]$Clicks = 3)

Add-Type @"
using System; using System.Runtime.InteropServices;
public class PetAct3 {
[DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr w,int i);
[DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr w,int i,int v);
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
  [void][PetAct3]::GetWindowThreadProcessId($h, [ref]$procId)
  $p = Get-Process -Id $procId -ErrorAction SilentlyContinue
  if ($p) { return $p.ProcessName }
  return '?'
}

$h = [IntPtr]$Hwnd
$orig = New-Object PetAct3+P
[void][PetAct3]::GetCursorPos([ref]$orig)
$ex0 = [PetAct3]::GetWindowLong($h, -20)

if ($Clear -eq 1) {
  $new = $ex0 -band (-bnot 0x08000000) -band (-bnot 0x20)
  [void][PetAct3]::SetWindowLong($h, -20, $new)
  Start-Sleep -Milliseconds 200
}

$fgBefore = ProcOf ([PetAct3]::GetForegroundWindow())

[void][PetAct3]::SetCursorPos($X, $Y)
Start-Sleep -Milliseconds 250
[void][PetAct3]::SetCursorPos($X, ($Y + 1))
Start-Sleep -Milliseconds 120
[void][PetAct3]::SetCursorPos($X, $Y)
Start-Sleep -Milliseconds 550

$exHover = [PetAct3]::GetWindowLong($h, -20)
for ($k = 0; $k -lt $Clicks; $k++) {
  [PetAct3]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 90
  [PetAct3]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 320
}

$fgAfter = ProcOf ([PetAct3]::GetForegroundWindow())
[void][PetAct3]::SetCursorPos($orig.X, $orig.Y)

if ($Clear -eq 1) {
  [void][PetAct3]::SetWindowLong($h, -20, $ex0)
  Start-Sleep -Milliseconds 80
}

[pscustomobject]@{
  hwnd = $Hwnd; cleared = ($Clear -eq 1); clicks = $Clicks
  exBefore = ('0x{0:X8}' -f ($ex0 -band 0xFFFFFFFF))
  exHover  = ('0x{0:X8}' -f ($exHover -band 0xFFFFFFFF))
  noactHover = (($exHover -band 0x08000000) -ne 0)
  transHover = (($exHover -band 0x20) -ne 0)
  fgBefore = $fgBefore
  fgAfter  = $fgAfter
} | ConvertTo-Json -Compress
