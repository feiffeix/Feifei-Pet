@echo off
chcp 65001 >nul
title 霏霏桌宠 · 一键安装
cd /d "%~dp0"
echo.
echo   正在准备安装霏霏，窗口别关...
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-feifei.ps1"
echo.
echo   窗口可以关了。
pause
