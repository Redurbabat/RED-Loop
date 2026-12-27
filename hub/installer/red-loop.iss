; Installationsprogramm für Windows. Gebaut mit Inno Setup, siehe .github/workflows/hub-setup.yml.
; Es holt RED Loop über Git, damit Updates im Dashboard weiter gehen, und trägt es unter «Installierte Apps» ein.
#define Version GetEnv("RED_LOOP_VERSION")
[Setup]
AppId={{6E0B0F7C-52E9-4D36-9B0B-3C1D3B0A7E51}
AppName=RED Loop
AppVersion={#Version}
AppPublisher=RED Loop
AppPublisherURL=https://github.com/Redurbabat/RED-Loop
DefaultDirName={localappdata}\RED-Loop-Setup
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible or arm64
MinVersion=10.0.17763
OutputDir=.
OutputBaseFilename=RED-Loop-Setup
SetupIconFile=red-loop.ico
UninstallDisplayIcon={app}\red-loop.ico
UninstallDisplayName=RED Loop
WizardStyle=modern
Compression=lzma2
SolidCompression=yes
[Languages]
Name: "de"; MessagesFile: "compiler:Languages\German.isl"
[Files]
Source: "windows.ps1"; DestDir: "{app}"
Source: "weg.ps1"; DestDir: "{app}"
Source: "red-loop.ico"; DestDir: "{app}"
[Run]
Filename: "{sys}\wscript.exe"; Parameters: """{localappdata}\RED-Loop\hub\installer\start.vbs"""; Description: "RED Loop starten"; Flags: postinstall nowait skipifsilent
[UninstallRun]
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\weg.ps1"""; Flags: runhidden; RunOnceId: "weg"
[Code]
{ Lief das Einrichten nicht durch, sagt es das hier und nicht still im Hintergrund. }
procedure CurStepChanged(CurStep: TSetupStep);
var Code: Integer; Line: String;
begin
  if CurStep = ssPostInstall then begin
    WizardForm.StatusLabel.Caption := 'RED Loop wird geholt. Fehlen Git oder Node.js, dauert das ein paar Minuten.';
    Line := '-NoProfile -ExecutionPolicy Bypass -File "' + ExpandConstant('{app}\windows.ps1') + '" -NoStart';
    if GetEnv('RED_LOOP_SOURCE') <> '' then Line := Line + ' -Source "' + GetEnv('RED_LOOP_SOURCE') + '"';
    if not Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'), Line, '', SW_SHOW, ewWaitUntilTerminated, Code) or (Code <> 0) then
      RaiseException('RED Loop liess sich nicht einrichten. Bitte prüfe die Internetverbindung und starte das Programm nochmals.');
  end;
end;
