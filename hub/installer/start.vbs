' Startet RED Loop ohne Fenster und oeffnet das Dashboard. Beenden: Symbol neben der Uhr.
Dim shell, files, root
Set shell = CreateObject("WScript.Shell") : Set files = CreateObject("Scripting.FileSystemObject")
root = files.GetParentFolderName(files.GetParentFolderName(files.GetParentFolderName(WScript.ScriptFullName)))
shell.CurrentDirectory = root
shell.Environment("PROCESS")("RED_LOOP_OPEN") = "1"
On Error Resume Next
shell.Run "node hub\server.mjs", 0, False
If Err.Number <> 0 Then MsgBox "Node.js fehlt. Bitte den Installer von RED Loop nochmals starten.", 48, "RED Loop"
