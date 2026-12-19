# 霏霏桌宠 · 一键安装
# 用法：右键这个文件 -> 用 PowerShell 运行；或在 PowerShell 里执行
#   powershell -ExecutionPolicy Bypass -File "安装霏霏.ps1"
# 默认装到 D:\霏霏桌宠（没有 D 盘会装到 %LOCALAPPDATA%\霏霏桌宠），并创建桌面快捷方式。

param(
  [string]$TargetRoot = ""
)

$ErrorActionPreference = "Stop"
$src = $PSScriptRoot

if (-not $TargetRoot) {
  if (Test-Path "D:\") { $TargetRoot = "D:\霏霏桌宠" }
  elseif (Test-Path "E:\") { $TargetRoot = "E:\霏霏桌宠" }
  else { $TargetRoot = Join-Path $env:LOCALAPPDATA "霏霏桌宠" }
}

Write-Host "把霏霏装到：$TargetRoot"

if (-not (Test-Path (Join-Path $src "node_modules\electron\dist\electron.exe"))) {
  Write-Host "这个安装包不完整：缺少 node_modules\electron。" -ForegroundColor Red
  Write-Host "请在项目目录里先执行 npm install，再重新打包分发。" -ForegroundColor Yellow
  exit 1
}

New-Item -ItemType Directory -Force -Path $TargetRoot | Out-Null

# 复制文件，跳过中间素材（raw/cut/shots/临时脚本）
$excludeDirs = @("raw5", "raw6", "raw7", "raw7a", "raw7b", "cut5", "cut6", "cut7", "shots", ".git")
$excludeFiles = @("temp-*", "pet-state.json", "*.zip")
$rcArgs = @($src, $TargetRoot, "/E", "/NFL", "/NDL", "/NJH", "/NJS", "/R:1", "/W:1")
$rcArgs += "/XD"
$rcArgs += $excludeDirs
$rcArgs += "/XF"
$rcArgs += $excludeFiles
& robocopy @rcArgs | Out-Null
if ($LASTEXITCODE -ge 8) { throw "复制文件失败，robocopy 返回 $LASTEXITCODE" }

# 桌面快捷方式
$desktop = [Environment]::GetFolderPath("Desktop")
$lnkPath = Join-Path $desktop "霏霏.lnk"
$ws = New-Object -ComObject WScript.Shell
$lnk = $ws.CreateShortcut($lnkPath)
$lnk.TargetPath = Join-Path $TargetRoot "node_modules\electron\dist\electron.exe"
$lnk.Arguments = '"' + $TargetRoot + '"'
$lnk.WorkingDirectory = $TargetRoot
$lnk.IconLocation = Join-Path $TargetRoot "assets\ui\feifei.ico"
$lnk.Description = "霏霏桌宠"
$lnk.Save()

# 开机自启（可选，删掉下面两行就不自启）
$startup = [Environment]::GetFolderPath("Startup")
$auto = Join-Path $startup "霏霏.lnk"
Copy-Item $lnkPath $auto -Force

Write-Host ""
Write-Host "装好了。" -ForegroundColor Green
Write-Host "  程序位置：$TargetRoot"
Write-Host "  桌面图标：$lnkPath"
Write-Host "  开机自启：$auto"
Write-Host ""
Write-Host "双击桌面上的「霏霏」就能叫她出来。第一次启动大概要 3 秒。"
Write-Host "右键她可以换衣服、听歌、跳舞、跟她说话。"
