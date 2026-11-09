param([int]$X, [int]$Y)

Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class PetE2E {
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
[DllImport("user32.dll")] public static extern bool GetCursorPos(out P p);
[DllImport("user32.dll")] public static extern void mouse_event(uint f,uint dx,uint dy,uint d,UIntPtr e);
[DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr w);
[DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr w,uint c);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr w);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr w,out R r);
[DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr w,int i);
[DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(P p);
[DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr w,uint f);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr w,out uint p);
[StructLayout(LayoutKind.Sequential)] public struct R {public int x,y,r,b;}
[StructLayout(LayoutKind.Sequential)] public struct P {public int x,y;}
}
"@

function Overlay {
  $cur = [PetE2E]::GetTopWindow([IntPtr]::Zero); $i = 0
  while ($cur -ne [IntPtr]::Zero -and $i -lt 400) {
    if ([PetE2E]::IsWindowVisible($cur)) {
      $r = New-Object PetE2E+R; [void][PetE2E]::GetWindowRect($cur, [ref]$r)
      $w = $r.r - $r.x; $h = $r.b - $r.y
      $ex = [PetE2E]::GetWindowLong($cur, -20)
      $procId = [uint32]0; [void][PetE2E]::GetWindowThreadProcessId($cur, [ref]$procId)
      $p = Get-Process -Id $procId -ErrorAction SilentlyContinue
      if ($p -and $p.ProcessName -eq 'electron' -and $w -ge 1600 -and $h -ge 800 -and ($ex -band 0x80000)) { return $cur }
    }
    $cur = [PetE2E]::GetWindow($cur, 2); $i++
  }
  return [IntPtr]::Zero
}

$orig = New-Object PetE2E+P
[void][PetE2E]::GetCursorPos([ref]$orig)

$ov = Overlay
$exIdle = if ($ov -ne [IntPtr]::Zero) { [PetE2E]::GetWindowLong($ov, -20) } else { 0 }

# 把光标移到宠物身上，等应用自己决定「解除穿透」
[void][PetE2E]::SetCursorPos($X, $Y)
Start-Sleep -Milliseconds 150
[void][PetE2E]::SetCursorPos($X, ($Y + 1))
Start-Sleep -Milliseconds 150
[void][PetE2E]::SetCursorPos($X, $Y)
Start-Sleep -Milliseconds 650

$exHover = if ($ov -ne [IntPtr]::Zero) { [PetE2E]::GetWindowLong($ov, -20) } else { 0 }
$pt = New-Object PetE2E+P; $pt.x = $X; $pt.y = $Y
$hitHover = [PetE2E]::GetAncestor([PetE2E]::WindowFromPoint($pt), 2)
$hitProc = 'none'
if ($hitHover -ne [IntPtr]::Zero) {
  $procId = [uint32]0; [void][PetE2E]::GetWindowThreadProcessId($hitHover, [ref]$procId)
  $p = Get-Process -Id $procId -ErrorAction SilentlyContinue
  $hitProc = "$($p.ProcessName)"
}

# 真点一下（按下 → 抬起，不移动）
[PetE2E]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 90
[PetE2E]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 200

[void][PetE2E]::SetCursorPos($orig.X, $orig.Y)

[pscustomobject]@{
  overlayHwnd      = $ov.ToInt64()
  idleEx           = ('0x{0:X8}' -f ($exIdle -band 0xFFFFFFFF))
  idleTransparent  = (($exIdle -band 0x20) -ne 0)
  idleTopmost      = (($exIdle -band 0x8) -ne 0)
  hoverEx          = ('0x{0:X8}' -f ($exHover -band 0xFFFFFFFF))
  hoverTransparent = (($exHover -band 0x20) -ne 0)
  hoverTopmost     = (($exHover -band 0x8) -ne 0)
  hitAtHover       = $hitProc
  clickedAt        = "$X,$Y"
} | ConvertTo-Json -Compress
