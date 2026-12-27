# Entfernt RED Loop von Windows. Auftraege, Einstellungen und Projekte bleiben im Ordner .red-loop liegen.
param([string]$Folder = (Join-Path $env:LOCALAPPDATA 'RED-Loop'))
$ErrorActionPreference = 'SilentlyContinue'
$server = Join-Path $Folder 'hub\server.mjs'
Get-CimInstance Win32_Process -Filter "Name='node.exe' OR Name='powershell.exe'" | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -and ($_.CommandLine.Contains($server) -or $_.CommandLine -match 'hub\\server\.mjs' -or $_.CommandLine -match '\.red-loop\\start\.ps1') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
& (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe') -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Folder 'hub\installer\extras.ps1') -Off | Out-Null
Remove-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'RED Loop'
foreach ($p in 'Desktop', 'Programs') { Remove-Item -LiteralPath (Join-Path ([Environment]::GetFolderPath($p)) 'RED Loop.lnk') -Force }
# Eigene Aenderungen am Programm nicht wegwerfen.
$own = if (Get-Command git) { & git -C $Folder status --porcelain } else { '' }
Start-Sleep -Milliseconds 800; if (-not $own -and (Test-Path -LiteralPath (Join-Path $Folder '.git'))) { Remove-Item -LiteralPath $Folder -Recurse -Force }
exit 0
