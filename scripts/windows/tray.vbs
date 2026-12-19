' LisekMovie Panel: starts the tray icon (tray.ps1) without any console window.
' Used by "npm run tray" and by the "LisekMovie Panel" shortcut in the Startup folder.
Dim fso, here, args, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
here = fso.GetParentFolderName(WScript.ScriptFullName)
args = ""
If WScript.Arguments.Count > 0 Then
  If WScript.Arguments(0) = "autostart" Then args = " -Autostart"
End If
cmd = "powershell.exe -NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File """ & here & "\tray.ps1""" & args
CreateObject("WScript.Shell").Run cmd, 0, False
