param([int]$X, [int]$Y, [int]$Clear)

# 对照实验：把覆盖层的 WS_EX_NOACTIVATE（0x08000000）清掉/恢复，再真点一下。
# 用来验证「不可激活窗口的点击被 Chromium 当成激活点击吞掉」这个假设。

Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class PetAct {
[DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr w);
[DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr w,uint c);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr w);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr w,out R r);
[DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr w,int i);
[DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr w,int i,int v);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr w,out uint p);
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
[DllImport("user32.dll")] public static extern bool GetCursorPos(out P p);
[DllImport("user32.dll")] public static extern void mouse_event(uint f,uint dx,uint dy,uint d,UIntPtr e);
[StructLayout(LayoutKind.Sequential)] public struct R {public int x,y,r,b;}
[StructLayout(LayoutKind.Sequential)] public struct P {public int x,y;}
}
"@

$cur = [PetAct]::GetTopWindow([IntPtr]::Zero); $i = 0; $ov = [IntPtr]::Zero
while ($cur -ne [IntPtr]::Zero -and $i -lt 400) {
  if ([PetAct]::IsWindowVisible($cur)) {
    $r = New-Object PetAct+R; [void][PetAct]::GetWindowRect($cur, [ref]$r)
    $w = $r.r - $r.x; $h = $r.b - $r.y
    $ex = [PetAct]::GetWindowLong($cur, -20)
    $procId = [uint32]0; [void][PetAct]::GetWindowThreadProcessId($cur, [ref]$procId)
    $p = Get-Process -Id $procId -ErrorAction SilentlyContinue
    # 不能要求 LAYERED：Electron 在「非穿透」状态下会摘掉 WS_EX_LAYERED，
    # 只按「全屏 + electron」找覆盖层，否则交互态下就找不到窗口。
    if ($p -and $p.ProcessName -eq 'electron' -and $w -ge 1600 -and $h -ge 800) { $ov = $cur; break }
  }
  $cur = [PetAct]::GetWindow($cur, 2); $i++
}
if ($ov -eq [IntPtr]::Zero) { Write-Output '{"ok":false,"why":"overlay-not-found"}'; exit 0 }

$orig = New-Object PetAct+P; [void][PetAct]::GetCursorPos([ref]$orig)
$ex0 = [PetAct]::GetWindowLong($ov, -20)

if ($Clear -eq 1) {
  # 清 NOACTIVATE(0x08000000) 与 TRANSPARENT(0x20)
  $new = $ex0 -band (-bnot 0x08000000) -band (-bnot 0x20)
  [void][PetAct]::SetWindowLong($ov, -20, $new)
  Start-Sleep -Milliseconds 150
}

[void][PetAct]::SetCursorPos($X, $Y)
Start-Sleep -Milliseconds 200
[void][PetAct]::SetCursorPos($X, ($Y + 1))
Start-Sleep -Milliseconds 120
[void][PetAct]::SetCursorPos($X, $Y)
Start-Sleep -Milliseconds 500

$exHover = [PetAct]::GetWindowLong($ov, -20)
[PetAct]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 100
[PetAct]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 250

[void][PetAct]::SetCursorPos($orig.X, $orig.Y)

if ($Clear -eq 1) {
  [void][PetAct]::SetWindowLong($ov, -20, $ex0)
  Start-Sleep -Milliseconds 80
}

[pscustomobject]@{
  ok        = $true
  cleared   = ($Clear -eq 1)
  exBefore  = ('0x{0:X8}' -f ($ex0 -band 0xFFFFFFFF))
  exHover   = ('0x{0:X8}' -f ($exHover -band 0xFFFFFFFF))
  noactivateBefore = (($ex0 -band 0x08000000) -ne 0)
  noactivateHover  = (($exHover -band 0x08000000) -ne 0)
  transparentHover = (($exHover -band 0x20) -ne 0)
  clickedAt = "$X,$Y"
} | ConvertTo-Json -Compress
