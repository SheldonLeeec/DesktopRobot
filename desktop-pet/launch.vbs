Set shell = CreateObject("WScript.Shell")
Set fs = CreateObject("Scripting.FileSystemObject")
folder = fs.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = folder
shell.Environment("Process")("ELECTRON_RUN_AS_NODE") = ""
shell.Run Chr(34) & folder & "\node_modules\electron\dist\electron.exe" & Chr(34) & " " & Chr(34) & folder & Chr(34), 0, False
