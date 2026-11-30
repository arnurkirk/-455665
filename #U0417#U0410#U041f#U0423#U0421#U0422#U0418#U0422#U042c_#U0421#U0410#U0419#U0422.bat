@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js не найден. Установи Node.js версии 22.5 или новее.
  pause
  exit /b 1
)
node -e "const v=process.versions.node.split('.').map(Number); if(v[0]<22 || (v[0]===22 && v[1]<5)) process.exit(1)"
if errorlevel 1 (
  echo Нужен Node.js версии 22.5 или новее для встроенной SQLite.
  pause
  exit /b 1
)
start "" http://127.0.0.1:3000
node server.js
pause
