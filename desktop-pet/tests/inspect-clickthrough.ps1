param([int]$X, [int]$Y)

# 外部实验：直接把全屏覆盖层的 WS_EX_TRANSPARENT 位清掉，
# 再问系统「这个点上最顶层是谁」，最后原样恢复。
# 目的：区分「覆盖层不在最上层」和「应用以为清了穿透、系统其实没清」。

Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class PetCT {
[DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr w);
[DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr w,uint c);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr w);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr w,out R r);
[DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr w,int i);
[DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr w,int i,int v);
[DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(P p);
[DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr w,uint f);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr w,out uint p);
[DllImport("user32.dll")] public static extern int GetClassName(IntPtr w,StringBuilder s,int n);
[StructLayout(LayoutKind.Sequential)] public struct R {public int x,y,r,b;}
[StructLayout(LayoutKind.Sequential)] public struct P {public int x,y;}
}
"@

function Describe([IntPtr]$h) {
  if ($h -eq [IntPtr]::Zero) { return 'none' }
  $root = [PetCT]::GetAncestor($h, 2)
  $procId = [uint32]0
  [void][PetCT]::GetWindowThreadProcessId($root, [ref]$procId)
  $p = Get-Process -Id $procId -ErrorAction SilentlyContinue
  $cls = New-Object Text.StringBuilder 128
  [void][PetCT]::GetClassName($root, $cls, 128)
  return ("$($p.ProcessName):$($cls.ToString()):$($root.ToInt64())")
}

# 1) 找出全屏的 electron 覆盖层
$target = [IntPtr]::Zero
$cur = [PetCT]::GetTopWindow([IntPtr]::Zero)
$i = 0
while ($cur -ne [IntPtr]::Zero -and $i -lt 400) {
  if ([PetCT]::IsWindowVisible($cur)) {
    $r = New-Object PetCT+R
    [void][PetCT]::GetWindowRect($cur, [ref]$r)
    $w = $r.r - $r.x; $h = $r.b - $r.y
    $ex = [PetCT]::GetWindowLong($cur, -20)
    $procId = [uint32]0
    [void][PetCT]::GetWindowThreadProcessId($cur, [ref]$procId)
    $p = Get-Process -Id $procId -ErrorAction SilentlyContinue
    if ($p -and $p.ProcessName -eq 'electron' -and $w -ge 1600 -and $h -ge 800 -and ($ex -band 0x80000)) {
      $target = $cur
      break
    }
  }
  $cur = [PetCT]::GetWindow($cur, 2)
  $i++
}

if ($target -eq [IntPtr]::Zero) {
  [pscustomobject]@{ ok = $false; why = 'overlay-not-found' } | ConvertTo-Json -Compress
  exit 0
}

$before = [PetCT]::GetWindowLong($target, -20)
# 2) 清掉 WS_EX_TRANSPARENT（0x20），模拟「应用真的关掉了穿透」
$cleared = $before -band (-bnot 0x20)
[void][PetCT]::SetWindowLong($target, -20, $cleared)
Start-Sleep -Milliseconds 120

# 3) 问系统：这个点上到底是谁
$pt = New-Object PetCT+P
$pt.x = $X
$pt.y = $Y
$hit = Describe ([PetCT]::WindowFromPoint($pt))

# 4) 原样恢复
[void][PetCT]::SetWindowLong($target, -20, $before)
Start-Sleep -Milliseconds 60

[pscustomobject]@{
  ok      = $true
  overlay = $target.ToInt64()
  exBefore = ('0x{0:X}' -f $before)
  exCleared = ('0x{0:X}' -f $cleared)
  point   = "$X,$Y"
  hitWithTransparentOff = $hit
} | ConvertTo-Json -Compress
