@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Please install Node.js from https://nodejs.org then run START.cmd again.
  pause
  exit /b 1
)
echo Raya is available at http://127.0.0.1:4173
echo Keep this window open while using the app. Press Ctrl+C to stop.
node server.cjs dist
pause
