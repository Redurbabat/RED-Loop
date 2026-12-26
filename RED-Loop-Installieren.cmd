@echo off
rem Doppelklick richtet RED Loop ein. Diese eine Datei genuegt, sie holt den Rest von GitHub.
setlocal
title RED Loop einrichten
set "PLAN=%~dp0hub\installer\windows.ps1"
if exist "%PLAN%" goto los
set "PLAN=%TEMP%\red-loop-einrichten.ps1"
curl.exe --fail --silent --location --output "%PLAN%" "https://raw.githubusercontent.com/Redurbabat/RED-Loop/main/hub/installer/windows.ps1"
if errorlevel 1 curl.exe --fail --silent --show-error --location --output "%PLAN%" "https://raw.githubusercontent.com/Redurbabat/RED-Loop/claude/eager-clarke-e1v7sx/hub/installer/windows.ps1"
if errorlevel 1 (
  echo RED Loop liess sich nicht holen. Bitte die Internet-Verbindung pruefen.
  goto ende
)
:los
powershell -NoProfile -ExecutionPolicy Bypass -File "%PLAN%"
:ende
pause
