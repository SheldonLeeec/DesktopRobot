Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class PetInputAudit {
[DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr w);
[DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr w,uint c);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr w);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr w,out R r);
[DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr w,int i);
[DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr w,StringBuilder s,int n);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr w,out uint p);
[DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr w);
[StructLayout(LayoutKind.Sequential)] public struct R {public int x,y,r,b;}
}
"@
$taskHwnd=[PetInputAudit]::GetTopWindow([IntPtr]::Zero)
$taskIndex=0
while($taskHwnd -ne [IntPtr]::Zero -and $taskIndex -lt 500){
 if([PetInputAudit]::IsWindowVisible($taskHwnd)){
  $taskText=New-Object Text.StringBuilder 256
  [void][PetInputAudit]::GetWindowText($taskHwnd,$taskText,256)
  $taskProcId=[uint32]0
  [void][PetInputAudit]::GetWindowThreadProcessId($taskHwnd,[ref]$taskProcId)
  $taskProc=Get-Process -Id $taskProcId -ErrorAction SilentlyContinue
  if($taskProc.ProcessName -match 'electron|chrome|msedge'){
   $taskRect=New-Object PetInputAudit+R
   [void][PetInputAudit]::GetWindowRect($taskHwnd,[ref]$taskRect)
   [pscustomobject]@{z=$taskIndex;handle=$taskHwnd.ToInt64();process=$taskProc.ProcessName;pet=($taskText.ToString() -match '联机|桌宠');rect=$taskRect;style=('{0:X}' -f [PetInputAudit]::GetWindowLong($taskHwnd,-20));dpi=[PetInputAudit]::GetDpiForWindow($taskHwnd)}|ConvertTo-Json -Compress
  }
 }
 $taskHwnd=[PetInputAudit]::GetWindow($taskHwnd,2);$taskIndex++
}
