' Rechtsklick im Explorer und Sprungliste. Startet nur senden.mjs ohne Fenster, der Pfad geht als Umgebungsvariable mit.
Dim shell, files, env
Set shell = CreateObject("WScript.Shell") : Set files = CreateObject("Scripting.FileSystemObject") : Set env = shell.Environment("PROCESS")
If WScript.Arguments.Count > 1 Then
  env("RED_LOOP_PAGE") = WScript.Arguments(1)
ElseIf WScript.Arguments.Count = 1 Then
  env("RED_LOOP_PLACE") = WScript.Arguments(0)
End If
shell.CurrentDirectory = files.GetParentFolderName(WScript.ScriptFullName)
On Error Resume Next
shell.Run "node senden.mjs", 0, True
If Err.Number <> 0 Then MsgBox "Node.js fehlt. Bitte den Installer von RED Loop nochmals starten.", 48, "RED Loop"
