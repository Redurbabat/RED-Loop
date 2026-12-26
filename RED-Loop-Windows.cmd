@echo off
rem Doppelklick startet RED Loop und oeffnet das Dashboard.
setlocal
title RED Loop
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js fehlt. Bitte Version 22 oder neuer von https://nodejs.org installieren.
  echo Danach diese Datei nochmals doppelklicken.
  pause
  exit /b 1
)
set "RED_LOOP_OPEN=1"
node hub\server.mjs
if errorlevel 1 pause
