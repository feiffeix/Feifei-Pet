@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title 霏霏

set "ELECTRON=node_modules\electron\dist\electron.exe"

if not exist "%ELECTRON%" (
  echo 第一次启动，正在准备运行环境，需要等一会儿……
  if not exist node_modules (
    call npm install
  )
  if not exist "%ELECTRON%" (
    echo 正在下载 Electron 程序文件……
    call node "node_modules\electron\install.js"
  )
)

if not exist "%ELECTRON%" (
  echo.
  echo 没找到 Electron，环境没装好。请确认已经安装 Node.js，然后在项目目录里执行：
  echo     npm install
  echo 或者直接右键「安装霏霏.ps1」用 PowerShell 运行，让它自己装好。
  echo.
  pause
  exit /b 1
)

start "" "%ELECTRON%" .
exit /b 0