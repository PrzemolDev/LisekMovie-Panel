@echo off
rem LisekMovie Panel: double-click to start. Needs Node.js LTS from https://nodejs.org
cd /d "%~dp0"
node scripts\panel.mjs
if errorlevel 1 pause
