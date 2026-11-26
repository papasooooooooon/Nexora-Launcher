@echo off
chcp 65001 >nul
cd /d "%~dp0"
title NEXORA - сборка установщика
echo ================================================
echo   NEXORA Launcher: сборка установщика .exe
echo ================================================
echo.
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js не найден. Установите Node.js 22 LTS с nodejs.org и запустите файл снова.
  pause
  exit /b 1
)
echo [1/3] Установка зависимостей...
call npm install
if errorlevel 1 goto :err
call npm rebuild electron esbuild --foreground-scripts
if errorlevel 1 goto :err
echo.
echo [2/3] Сборка установщика, это займёт несколько минут...
set CSC_IDENTITY_AUTO_DISCOVERY=false
call npm run dist
if errorlevel 1 goto :err
echo.
echo [3/3] Готово! Установщик лежит в папке dist:
dir /b dist\*.exe
start "" explorer "%~dp0dist"
pause
exit /b 0

:err
echo.
echo Сборка не удалась. Если выше написано про symbolic link, запустите этот файл
echo от имени администратора: правой кнопкой мыши - Запуск от имени администратора.
echo Другие ошибки пришлите разработчику.
pause
exit /b 1
