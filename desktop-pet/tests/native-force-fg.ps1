param([long]$Hwnd, [int]$X, [int]$Y, [int]$Clear = 0, [int]$Clicks = 3)

Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class PetForce {
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
[DllImport("user32.dll")] public static extern bool GetCursorPos(out P p);
[DllImport("user32.dll")] public static extern void mouse_event(uint f,uint dx,uint dy,uint d,UIntPtr e);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr w,out uint p);
[DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a,uint b,bool f);
[DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr w);
[DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr w,uint c);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr w);
[DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr w,int i);
[DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr w,int i,int v);
[StructLayout(LayoutKind.Sequential)] public struct P {public int x,y;}
}
"@

function ProcOf([IntPtr]$h) {
  if ($h -eq [IntPtr]::Zero) { return 'none' }
  $procId = [uint32]0
  [void][PetForce]::GetWindowThreadProcessId($h, [ref]$procId)
  $p = Get-Process -Id $procId -ErrorAction SilentlyContinue
  if ($p) { return $p.ProcessName }
  return '?'
}

function ClickAt([int]$x, [int]$y) {
  [void][PetForce]::SetCursorPos($x, $y)
  Start-Sleep -Milliseconds 240
  [void][PetForce]::SetCursorPos($x, ($y + 1))
  Start-Sleep -Milliseconds 140
  [void][PetForce]::SetCursorPos($x, $y)
  Start-Sleep -Milliseconds 380
  [PetForce]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 95
  [PetForce]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 300
}

# 找一个「别的程序」的可见顶层窗口当靶子（非 electron）
$other = [IntPtr]::Zero
$cur = [PetForce]::GetTopWindow([IntPtr]::Zero); $i = 0
while ($cur -ne [IntPtr]::Zero -and $i -lt 400) {
  if ([PetForce]::IsWindowVisible($cur)) {
    $procId = [uint32]0; [void][PetForce]::GetWindowThreadProcessId($cur, [ref]$procId)
    $p = Get-Process -Id $procId -ErrorAction SilentlyContinue
    if ($p -and $p.ProcessName -notin @('electron','explorer','TextInputHost','NVIDIA Overlay','ApplicationFrameHost')) { $other = $cur; break }
  }
  $cur = [PetForce]::GetWindow($cur, 2); $i++
}

$orig = New-Object PetForce+P
[void][PetForce]::GetCursorPos([ref]$orig)

$fgThread = [PetForce]::GetWindowThreadProcessId([PetForce]::GetForegroundWindow(), [ref]([uint32]0))
$otherProcId = [uint32]0
$otherThread = [PetForce]::GetWindowThreadProcessId($other, [ref]$otherProcId)
[void][PetForce]::AttachThreadInput($fgThread, $otherThread, $true)
[void][PetForce]::SetForegroundWindow($other)
[void][PetForce]::AttachThreadInput($fgThread, $otherThread, $false)
Start-Sleep -Milliseconds 350

$fgNow = ProcOf ([PetForce]::GetForegroundWindow())

$h = [IntPtr]$Hwnd
$ex0 = [PetForce]::GetWindowLong($h, -20)
if ($Clear -eq 1) {
  $new = $ex0 -band (-bnot 0x08000000) -band (-bnot 0x20)
  [void][PetForce]::SetWindowLong($h, -20, $new)
  Start-Sleep -Milliseconds 200
}

for ($k = 0; $k -lt $Clicks; $k++) { ClickAt $X $Y }

$fgAfter = ProcOf ([PetForce]::GetForegroundWindow())
[void][PetForce]::SetCursorPos($orig.X, $orig.Y)
if ($Clear -eq 1) {
  [void][PetForce]::SetWindowLong($h, -20, $ex0)
  Start-Sleep -Milliseconds 60
}

[pscustomobject]@{
  cleared = ($Clear -eq 1); clicks = $Clicks
  forcedForeground = $fgNow
  foregroundAfterClicks = $fgAfter
} | ConvertTo-Json -Compress
