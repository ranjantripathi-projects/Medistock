@echo off
REM Double-click to start the MediStock syncer. Fill config.json first (copy config.example.json).
cd /d "%~dp0"
node syncer.js
pause
