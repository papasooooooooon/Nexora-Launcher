@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Сервер NEXORA запускается на порту 8787. Закройте окно, чтобы остановить.
node server.js
pause
