param([long]$Hwnd, [int]$X, [int]$Y, [int]$Clear = 1)

# 给定覆盖层 hwnd：可选地清掉 WS_EX_NOACTIVATE / WS_EX_TRANSPARENT，
# 把光标移到 (X,Y)、真点一下，然后恢复原样式。
# 用来验证「不可激活窗口的点击被吞掉」这个假设。

Add-Type @"
using System; using System.Runtime.InteropServices;
public class PetAct2 {
[DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr w,int i);
[DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr w,int i,int v);
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
[DllImport("user32.dll")] public static extern bool GetCursorPos(out P p);
[DllImport("user32.dll")] public static extern void mouse_event(uint f,uint dx,uint dy,uint d,UIntPtr e);
[StructLayout(LayoutKind.Sequential)] public struct P {public int x,y;}
}
"@

$h = [IntPtr]$Hwnd
$orig = New-Object PetAct2+P
[void][PetAct2]::GetCursorPos([ref]$orig)
$ex0 = [PetAct2]::GetWindowLong($h, -20)

if ($Clear -eq 1) {
  $new = $ex0 -band (-bnot 0x08000000) -band (-bnot 0x20)
  [void][PetAct2]::SetWindowLong($h, -20, $new)
  Start-Sleep -Milliseconds 150
}

[void][PetAct2]::SetCursorPos($X, $Y)
Start-Sleep -Milliseconds 200
[void][PetAct2]::SetCursorPos($X, ($Y + 1))
Start-Sleep -Milliseconds 120
[void][PetAct2]::SetCursorPos($X, $Y)
Start-Sleep -Milliseconds 550

$exHover = [PetAct2]::GetWindowLong($h, -20)
[PetAct2]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 100
[PetAct2]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 250
[void][PetAct2]::SetCursorPos($orig.X, $orig.Y)

if ($Clear -eq 1) {
  [void][PetAct2]::SetWindowLong($h, -20, $ex0)
  Start-Sleep -Milliseconds 80
}

[pscustomobject]@{
  hwnd      = $Hwnd
  cleared   = ($Clear -eq 1)
  exBefore  = ('0x{0:X8}' -f ($ex0 -band 0xFFFFFFFF))
  exHover   = ('0x{0:X8}' -f ($exHover -band 0xFFFFFFFF))
  noactBefore = (($ex0 -band 0x08000000) -ne 0)
  noactHover  = (($exHover -band 0x08000000) -ne 0)
  transHover  = (($exHover -band 0x20) -ne 0)
  clickedAt = "$X,$Y"
} | ConvertTo-Json -Compress
