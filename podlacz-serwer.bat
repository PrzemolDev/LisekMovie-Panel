@echo off
rem LisekMovie Panel: double-click to connect the panel to the machine that runs the LisekMovie server.
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Brakuje programu Node.js. Pobierz wersje LTS z https://nodejs.org i uruchom to jeszcze raz.
  pause
  exit /b 1
)
node scripts\check-node.mjs
if errorlevel 1 (
  pause
  exit /b 1
)
node --disable-warning=ExperimentalWarning scripts\connect.mjs
set rc=%errorlevel%
echo.
pause
exit /b %rc%
