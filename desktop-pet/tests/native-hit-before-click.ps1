param([long]$Hwnd, [int]$X, [int]$Y)

Add-Type @"
using System; using System.Runtime.InteropServices;
public class PetHit {
[DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr w,int i);
[DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr w,int i,int v);
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
[DllImport("user32.dll")] public static extern bool GetCursorPos(out P p);
[DllImport("user32.dll")] public static extern void mouse_event(uint f,uint dx,uint dy,uint d,UIntPtr e);
[DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(P p);
[DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr w,uint f);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr w,out uint p);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[StructLayout(LayoutKind.Sequential)] public struct P {public int x,y;}
}
"@

function ProcOf([IntPtr]$h) {
  if ($h -eq [IntPtr]::Zero) { return 'none' }
  $procId = [uint32]0
  [void][PetHit]::GetWindowThreadProcessId($h, [ref]$procId)
  $p = Get-Process -Id $procId -ErrorAction SilentlyContinue
  if ($p) { return "$($p.ProcessName):$($h.ToInt64())" }
  return "?:$($h.ToInt64())"
}

$h = [IntPtr]$Hwnd
$orig = New-Object PetHit+P
[void][PetHit]::GetCursorPos([ref]$orig)
$ex0 = [PetHit]::GetWindowLong($h, -20)

# 只清穿透位，保留 NOACTIVATE（不改变可激活语义）
$new = $ex0 -band (-bnot 0x20)
[void][PetHit]::SetWindowLong($h, -20, $new)
Start-Sleep -Milliseconds 200

[void][PetHit]::SetCursorPos($X, $Y)
Start-Sleep -Milliseconds 300
[void][PetHit]::SetCursorPos($X, ($Y + 1))
Start-Sleep -Milliseconds 150
[void][PetHit]::SetCursorPos($X, $Y)
Start-Sleep -Milliseconds 450

# 点击之前，同一瞬间问系统
$pt = New-Object PetHit+P
$pt.x = $X; $pt.y = $Y
$hit = ProcOf ([PetHit]::GetAncestor([PetHit]::WindowFromPoint($pt), 2))
$fgNow = ProcOf ([PetHit]::GetForegroundWindow())
$exNow = [PetHit]::GetWindowLong($h, -20)

[PetHit]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 110
[PetHit]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 300

[void][PetHit]::SetCursorPos($orig.X, $orig.Y)
[void][PetHit]::SetWindowLong($h, -20, $ex0)
Start-Sleep -Milliseconds 80

[pscustomobject]@{
  hitBeforeClick = $hit
  foregroundBefore = $fgNow
  exAtClick = ('0x{0:X8}' -f ($exNow -band 0xFFFFFFFF))
  transparentAtClick = (($exNow -band 0x20) -ne 0)
  point = "$X,$Y"
} | ConvertTo-Json -Compress
