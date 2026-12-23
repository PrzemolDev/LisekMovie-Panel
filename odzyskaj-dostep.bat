@echo off
rem LisekMovie Panel: double-click when nobody can sign in any more. Makes a one-time link for a new administrator account.
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Brakuje programu Node.js. Pobierz wersje LTS z https://nodejs.org i uruchom to jeszcze raz.
  pause
  exit /b 1
)
node --disable-warning=ExperimentalWarning scripts\rescue.mjs
set rc=%errorlevel%
echo.
pause
exit /b %rc%
