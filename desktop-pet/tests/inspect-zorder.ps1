Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class PetZOrder {
[DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr w);
[DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr w,uint c);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr w);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr w,out R r);
[DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr w,int i);
[DllImport("user32.dll")] public static extern int GetClassName(IntPtr w,StringBuilder s,int n);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr w,out uint p);
[StructLayout(LayoutKind.Sequential)] public struct R {public int x,y,r,b;}
}
"@

$cur = [PetZOrder]::GetTopWindow([IntPtr]::Zero)
$z = 0
while ($cur -ne [IntPtr]::Zero -and $z -lt 400) {
  if ([PetZOrder]::IsWindowVisible($cur)) {
    $r = New-Object PetZOrder+R
    [void][PetZOrder]::GetWindowRect($cur, [ref]$r)
    $w = $r.r - $r.x
    $h = $r.b - $r.y
    # 只报有实际面积的窗口，忽略输入法提示条之类的零尺寸壳
    if ($w -gt 40 -and $h -gt 40) {
      $procId = [uint32]0
      [void][PetZOrder]::GetWindowThreadProcessId($cur, [ref]$procId)
      $p = Get-Process -Id $procId -ErrorAction SilentlyContinue
      $cls = New-Object Text.StringBuilder 128
      [void][PetZOrder]::GetClassName($cur, $cls, 128)
      $ex = [PetZOrder]::GetWindowLong($cur, -20)
      [pscustomobject]@{
        z = $z; hwnd = $cur.ToInt64(); proc = $p.ProcessName; cls = $cls.ToString()
        rect = "$($r.x),$($r.y),${w}x${h}"; ex = ('{0:X}' -f $ex)
      } | ConvertTo-Json -Compress
    }
  }
  $cur = [PetZOrder]::GetWindow($cur, 2)
  $z++
}
