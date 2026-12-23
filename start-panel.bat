@echo off
rem LisekMovie Panel: double-click to start. Needs Node.js LTS from https://nodejs.org
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Brakuje programu Node.js. Pobierz wersje LTS z https://nodejs.org i uruchom to jeszcze raz.
  pause
  exit /b 1
)
node scripts\panel.mjs
if errorlevel 1 pause
