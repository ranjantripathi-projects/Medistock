@echo off
REM MediStock one-click setup for Windows. Double-click this file.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Download the LTS version from https://nodejs.org, install it, then double-click setup.bat again.
  start https://nodejs.org
  pause
  exit /b 1
)
set /p ADMIN=Your email (for the Admin menu):
node scripts\setup.js --admin "%ADMIN%" --demo --start
pause
