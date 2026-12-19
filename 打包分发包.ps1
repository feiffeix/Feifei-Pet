# 霏霏桌宠 · 打分发包
# 运行后在当前目录生成「霏霏桌宠-分发包.zip」，发给别人解压后跑 安装霏霏.ps1 就能装。

$ErrorActionPreference = "Stop"
$src = $PSScriptRoot
$stamp = Get-Date -Format "yyyyMMdd"
$stage = Join-Path $env:TEMP ("feifei-pack-" + $stamp)
$zip = Join-Path $src "霏霏桌宠-分发包.zip"

if (-not (Test-Path (Join-Path $src "node_modules\electron\dist\electron.exe"))) {
  Write-Host "缺少 node_modules\electron，先执行 npm install 再打包。" -ForegroundColor Red
  exit 1
}

if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Force -Path $stage | Out-Null

$excludeDirs = @("raw5", "raw6", "raw7", "raw7a", "raw7b", "cut5", "cut6", "cut7", "shots", ".git", "ui\cut")
$rcArgs = @($src, $stage, "/E", "/NFL", "/NDL", "/NJH", "/NJS", "/R:1", "/W:1", "/XD")
$rcArgs += $excludeDirs
$rcArgs += @("/XF", "temp-*", "pet-state.json", "*.zip")
& robocopy @rcArgs | Out-Null
if ($LASTEXITCODE -ge 8) { throw "复制失败：$LASTEXITCODE" }

if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path (Join-Path $stage "*") -DestinationPath $zip -CompressionLevel Optimal
Remove-Item $stage -Recurse -Force

$mb = [math]::Round((Get-Item $zip).Length / 1MB, 1)
Write-Host ""
Write-Host "打包好了：$zip（$mb MB）" -ForegroundColor Green
Write-Host "对方解压后右键 安装霏霏.ps1 -> 用 PowerShell 运行即可。"
