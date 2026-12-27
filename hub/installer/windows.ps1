# Richtet RED Loop unter Windows ein: Programme, Ordner, Symbole. Mehrfach starten schadet nicht.
param([string]$Folder = (Join-Path $env:LOCALAPPDATA 'RED-Loop'), [string]$Source = '', [switch]$NoStart, [switch]$NoLinks)
$ErrorActionPreference = 'Stop'; $repo = 'Redurbabat/RED-Loop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8; $ue = [char]0xfc
function Say($t) { Write-Host "  $t" }
function Has($n) { [bool](Get-Command $n -ErrorAction SilentlyContinue) }
function Refresh { $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') + ';' + $env:Path }
# Programme melden Hinweise auf dem Fehlerkanal. Es zaehlt nur ihr Code.
function Call { $ErrorActionPreference = 'Continue'; $file, $rest = $args; & $file @rest 2>&1 | ForEach-Object { "$_" } }
function Need($name, $id, $text) { if (Has $name) { return }; if (-not (Has 'winget')) { throw "$text fehlt, und winget ist nicht da. Bitte $text von Hand installieren und nochmals starten." }; Say "$text wird installiert"; & winget install --id $id --exact --source winget --accept-source-agreements --accept-package-agreements; Refresh; if (-not (Has $name)) { throw "$text liess sich nicht installieren." } }
function NodeOk { if (-not (Has 'node')) { return $false }; $v = (& node --version) -replace '^v(\d+).*', '$1'; return [int]$v -ge 22 }
try {
  Write-Host "`nRED Loop einrichten`n"
  if (-not (NodeOk)) { if (Has 'node') { Say 'Node.js ist zu alt und wird erneuert'; & winget install --id OpenJS.NodeJS.LTS --exact --source winget --accept-source-agreements --accept-package-agreements; Refresh } else { Need 'node' 'OpenJS.NodeJS.LTS' 'Node.js' }; if (-not (NodeOk)) { throw 'RED Loop braucht Node.js 22 oder neuer.' } }
  Need 'git' 'Git.Git' 'Git'
  if (-not (Test-Path (Join-Path $Folder '.git'))) {
    if ((Test-Path $Folder) -and (Get-ChildItem $Folder -Force | Select-Object -First 1)) { throw "Der Ordner $Folder ist nicht leer und wird nicht angefasst." }
    if (-not $Source) { $Source = "https://github.com/$repo.git" }
    Say "RED Loop wird geholt"; Call git clone --quiet $Source $Folder; if ($LASTEXITCODE -ne 0) { throw 'RED Loop liess sich nicht holen.' }
    # Solange RED Loop noch nicht im Hauptzweig liegt, den Zweig nehmen, der es enthaelt.
    if (-not (Test-Path (Join-Path $Folder 'hub\server.mjs'))) { Call git -C $Folder checkout --quiet 'claude/eager-clarke-e1v7sx'; if ($LASTEXITCODE -ne 0) { throw 'In diesem Stand fehlt RED Loop.' } }
  } else { Say 'RED Loop ist schon da' }
  $app = Join-Path $Folder 'hub\installer\start.vbs'
  if (-not $NoLinks) {
    $ico = Join-Path $Folder 'hub\installer\red-loop.ico'; $shell = New-Object -ComObject WScript.Shell
    foreach ($place in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) { $l = $shell.CreateShortcut((Join-Path $place 'RED Loop.lnk')); $l.TargetPath = Join-Path $env:SystemRoot 'System32\wscript.exe'; $l.Arguments = "`"$app`""; $l.WorkingDirectory = $Folder; $l.IconLocation = $ico; $l.Description = 'RED Loop'; $l.Save() }
    Say "RED Loop liegt jetzt auf dem Schreibtisch und im Startmen$ue"
  }
  if (-not $NoLinks) { $extra = Join-Path $Folder 'hub\installer\extras.ps1'; if (Test-Path $extra) { Call (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') -NoProfile -ExecutionPolicy Bypass -File $extra | Out-Null; if ($LASTEXITCODE -eq 0) { Say 'Rechtsklick im Explorer und Sprungliste sind bereit' } } }
  if (-not $NoStart) { Say "RED Loop startet"; & (Join-Path $env:SystemRoot 'System32\wscript.exe') $app }
  Write-Host "`nFertig.`n"; exit 0
} catch { Write-Host "`n$($_.Exception.Message)`n" -ForegroundColor Red; exit 1 }
