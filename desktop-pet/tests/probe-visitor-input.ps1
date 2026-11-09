Add-Type @"
using System;using System.Runtime.InteropServices;using System.Text;
public class PetMouseProbe {
[DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr p);
[DllImport("user32.dll")] public static extern bool GetCursorPos(out P p);
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
[DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(P p);
[DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr w,uint f);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr w,int i);
[StructLayout(LayoutKind.Sequential)] public struct P{public int x,y;}
}
"@
[void][PetMouseProbe]::SetProcessDpiAwarenessContext([IntPtr](-4))
$taskOrig=New-Object PetMouseProbe+P
[void][PetMouseProbe]::GetCursorPos([ref]$taskOrig)
try {
 [void][PetMouseProbe]::SetCursorPos(2177,853)
 Start-Sleep -Milliseconds 900
 $taskAt=New-Object PetMouseProbe+P
 [void][PetMouseProbe]::GetCursorPos([ref]$taskAt)
 $taskHit=[PetMouseProbe]::GetAncestor([PetMouseProbe]::WindowFromPoint($taskAt),2)
 [pscustomobject]@{point=$taskAt;hit=$taskHit.ToInt64();foreground=[PetMouseProbe]::GetForegroundWindow().ToInt64();style=('{0:X}' -f [PetMouseProbe]::GetWindowLong($taskHit,-20))}|ConvertTo-Json -Compress
}finally{[void][PetMouseProbe]::SetCursorPos($taskOrig.x,$taskOrig.y)}
