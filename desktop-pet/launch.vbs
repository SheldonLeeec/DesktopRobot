' 手动启动入口（双击即可）。开机自启不再走这个脚本，见 autostart.js。
' 注意：Windows 11 25H2 起 VBScript 默认关闭，双击没反应时请直接运行
' node_modules\electron\dist\electron.exe ..\desktop-pet（或打包版 exe）。
Set shell = CreateObject("WScript.Shell")
Set fs = CreateObject("Scripting.FileSystemObject")
folder = fs.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = folder
' 清掉可能被继承的 ELECTRON_RUN_AS_NODE。
' 注意要用 Remove：赋空字符串会把变量「设成空值」而不是删掉，
' Electron 只看变量在不在，空值一样会进 Node 模式，然后因为 ipcMain 未定义直接崩。
On Error Resume Next
shell.Environment("Process").Remove("ELECTRON_RUN_AS_NODE")
On Error GoTo 0
shell.Run Chr(34) & folder & "\node_modules\electron\dist\electron.exe" & Chr(34) & " " & Chr(34) & folder & Chr(34), 0, False
