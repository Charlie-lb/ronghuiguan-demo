@echo off
setlocal
cd /d "%~dp0"
where.exe node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 from https://nodejs.org/ and run this file again.
  pause
  exit /b 1
)
node -e "process.exit(process.versions.node.split('.')[0] === '24' ? 0 : 1)"
if errorlevel 1 (
  echo This demo requires Node.js 24. Check your version with node -v.
  pause
  exit /b 1
)
node server.mjs
if errorlevel 1 pause
