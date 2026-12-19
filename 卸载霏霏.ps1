# 霏霏桌宠 · 卸载
# 用法：右键这个文件 → 使用 PowerShell 运行；或在 PowerShell 里执行：
#   powershell -NoProfile -ExecutionPolicy Bypass -File ".\卸载霏霏.ps1"

$ErrorActionPreference = "Continue"

function Line($msg, $color = "Gray") { Write-Host $msg -ForegroundColor $color }

Line "=====================================" "Magenta"
Line "        霏霏桌宠 · 卸载"             "Magenta"
Line "=====================================" "Magenta"
Line ""

# 安装目录：优先用脚本所在目录（但必须确认它是装好的那一份）
$root = $PSScriptRoot
$isInstalled = (Test-Path (Join-Path $root ".feifei-installed")) -and
  (Test-Path (Join-Path $root "node_modules\electron\dist\electron.exe"))
if (-not $isInstalled) {
  $guess = @(
    (Join-Path $env:LOCALAPPDATA "霏霏桌宠"),
    "D:\霏霏桌宠",
    "E:\霏霏桌宠"
  )
  $root = $null
  foreach ($g in $guess) {
    if (Test-Path (Join-Path $g "node_modules\electron\dist\electron.exe")) { $root = $g; break }
  }
}
if (-not $root) {
  Line "没找到装好的霏霏。要是你只是想清理，请把安装目录告诉我。" "Yellow"
  Read-Host "按回车关闭"
  exit 1
}
Line "安装目录：$root"
Line ""

$answer = Read-Host "要卸载霏霏吗？输入 y 继续，其他键取消"
if ($answer -notmatch '^[yY]') {
  Line "好，那就不动她了。" "Green"
  Start-Sleep -Seconds 2
  exit 0
}

# 1. 先好好关掉她：只关霏霏自己的进程，不碰别的 Electron 软件
Line "[1/4] 关掉正在运行的霏霏…"
$procs = Get-CimInstance Win32_Process -Filter "Name='electron.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -and ($_.CommandLine -like "*霏霏桌宠*" -or $_.CommandLine -like "*feifei*") }
foreach ($p in $procs) {
  try { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } catch {}
}
Start-Sleep -Seconds 2
Line "      关好了" "Green"

# 2. 问要不要留存档
Line ""
$keep = Read-Host "要保留存档吗？（衣服、好感、设置）输入 n 就一起删掉，直接回车＝保留"
$keepSave = ($keep -notmatch '^[nN]')

if ($keepSave) {
  $stamp = (Get-Date).ToString("yyyyMMdd_HHmmss")
  $backup = Join-Path ([Environment]::GetFolderPath("Desktop")) ("霏霏存档_" + $stamp)
  New-Item -ItemType Directory -Force -Path $backup | Out-Null
  $files = @("pet-state.json", "friend-state.json", "config.json")
  $copied = 0
  foreach ($f in $files) {
    $src = Join-Path $root $f
    if (Test-Path -LiteralPath $src) {
      Copy-Item -LiteralPath $src -Destination $backup -Force
      $copied++
    }
  }
  Line "[2/4] 存档已备份到：$backup（$copied 个文件）" "Green"
} else {
  Line "[2/4] 存档不保留" "Yellow"
}

# 3. 清快捷方式和开机自启
Line "[3/4] 清桌面图标和开机自启…"
$desktop = [Environment]::GetFolderPath("Desktop")
$startup = [Environment]::GetFolderPath("Startup")
foreach ($lnk in @(
    (Join-Path $desktop "霏霏.lnk"),
    (Join-Path $startup "霏霏.lnk")
  )) {
  if (Test-Path -LiteralPath $lnk) {
    Remove-Item -LiteralPath $lnk -Force -ErrorAction SilentlyContinue
    Line "      删掉 $lnk" "Green"
  }
}

# 4. 删程序目录（只删霏霏自己的目录，路径不对就停下来问）
Line "[4/4] 删除程序文件…"
$safe = $root -and (Test-Path $root) -and ($root -match "霏霏|feifei") -and ($root -notmatch "^[A-Za-z]:\\?$")
if (-not $safe) {
  Line "      这个路径看着不像霏霏的目录，我不动它：$root" "Yellow"
  Line "      要删的话请手动确认后删除。" "Yellow"
} else {
  Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
  if (Test-Path $root) {
    Line "      有文件正被占用，关掉资源管理器窗口后再删一次，或重启后删除：$root" "Yellow"
  } else {
    Line "      删干净了" "Green"
  }
}

Line ""
Line "=====================================" "Green"
Line "  卸载完成，谢谢这段时间的陪伴。"     "Green"
Line "=====================================" "Green"
if ($keepSave) { Line "  想她的时候，存档还在桌面：霏霏存档_*" }
Line ""
Read-Host "按回车关闭"
