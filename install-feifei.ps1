# 霏霏桌宠 · 一键安装（不用手动下载、不用先装 Node）
#
# 用法（在 PowerShell 里粘一条，国内推荐这条）：
#   iwr https://aka.doubaocdn.com/s/aUJrQMzHPM -OutFile "$env:TEMP\feifei.ps1"; & "$env:TEMP\feifei.ps1"
# 直连 GitHub 也能用：
#   iwr https://raw.githubusercontent.com/feiffeix/Feifei-Pet/main/install-feifei.ps1 -OutFile "$env:TEMP\feifei.ps1"; & "$env:TEMP\feifei.ps1"
#
# 它会做这几件事：
#   1. 从国内镜像下载霏霏的源码（失败再退回 GitHub）
#   2. 电脑里没 Node 就自动搭一个便携版 Node
#   3. npm install 装好 Electron（走国内镜像加速）
#   4. 装到 D 盘（没 D 盘依次试 E 盘、C:\霏霏桌宠、%LOCALAPPDATA%\霏霏桌宠）
#   5. 桌面放「霏霏」图标，并设成开机自启
#   6. 直接把她叫出来

param(
  [string]$TargetRoot = "",
  [string]$ZipFile = "",
  [switch]$NoAutoStart,
  [switch]$NoLaunch
)

$ErrorActionPreference = "Stop"
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}

$REPO   = "feiffeix/Feifei-Pet"
$BRANCH = "main"
$UA     = "feifei-installer"
$LogFile = Join-Path $env:TEMP "霏霏安装日志.txt"

function Say($msg, $color = "Gray") {
  Write-Host $msg -ForegroundColor $color
  try { Add-Content -LiteralPath $LogFile -Value $msg -Encoding UTF8 } catch {}
}

function Step($n, $msg) { Say ""; Say "[$n] $msg" "Cyan" }
function Ok($msg)   { Say "    $msg" "Green" }
function Warn($msg) { Say "    $msg" "Yellow" }

try { Remove-Item -LiteralPath $LogFile -Force -ErrorAction SilentlyContinue } catch {}

Say "====================================="  "Magenta"
Say "        霏霏桌宠 · 一键安装"        "Magenta"
Say "====================================="  "Magenta"

# ---------- 0. 选一个安装位置 ----------
if (-not $TargetRoot) {
  if (Test-Path "D:\")      { $TargetRoot = "D:\霏霏桌宠" }
  elseif (Test-Path "E:\")  { $TargetRoot = "E:\霏霏桌宠" }
  elseif (Test-Path "C:\霏霏桌宠") { $TargetRoot = "C:\霏霏桌宠" }
  else                      { $TargetRoot = Join-Path $env:LOCALAPPDATA "霏霏桌宠" }
}

Step 0 "安装位置：$TargetRoot"

# ---------- 1. 拿到源码包 ----------
$work = Join-Path $env:TEMP ("feifei-install-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory -Force -Path $work | Out-Null
$zip = Join-Path $work "feifei.zip"

$oldProgress = $ProgressPreference
$ProgressPreference = "SilentlyContinue"

# 脚本要是就躺在源码包里（别人解压后双击进来的情况），直接用本地源码，别再下一遍 70MB
$here = $PSScriptRoot
$hasLocalSrc = (Test-Path (Join-Path $here "main.js")) -and (Test-Path (Join-Path $here "package.json"))

if ($hasLocalSrc -and -not $ZipFile) {
  Step 1 "脚本就在安装包里，直接用，不用下载"
  $src = $here
  Ok "源码目录：$src"
} elseif ($ZipFile -and (Test-Path -LiteralPath $ZipFile)) {
  Step 1 "用你手上的压缩包：$ZipFile"
  Copy-Item -LiteralPath $ZipFile -Destination $zip -Force
  Ok ("大小 " + [math]::Round((Get-Item -LiteralPath $zip).Length / 1MB, 1) + " MB")
} else {
  Step 1 "下载霏霏（大约 70 MB，慢的话等一会）"

  $urls = @(
    "https://aka.doubaocdn.com/s/AsbWV1DHaw",
    "https://codeload.github.com/$REPO/zip/refs/heads/$BRANCH",
    "https://api.github.com/repos/$REPO/zipball/$BRANCH"
  )
  $downloaded = $false
  foreach ($u in $urls) {
    try {
      Say "    $u"
      Invoke-WebRequest -Uri $u -OutFile $zip -UseBasicParsing -TimeoutSec 900 -Headers @{ "User-Agent" = $UA }
      if ((Get-Item -LiteralPath $zip).Length -gt 1048576) { $downloaded = $true; break }
    } catch {
      Warn "这个地址不行：$($_.Exception.Message)"
    }
  }
  $ProgressPreference = $oldProgress

  if (-not $downloaded) {
    Say ""
    Say "下载失败。多半是网络问题，试试换手机热点再跑一次。" "Red"
    Say "日志在这里：$LogFile" "Red"
    exit 1
  }
  Ok ("下载好了：" + [math]::Round((Get-Item -LiteralPath $zip).Length / 1MB, 1) + " MB")
}

# ---------- 2. 解压 ----------
if (-not $src) {
  Step 2 "解压"
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $unz = Join-Path $work "unz"
  [System.IO.Compression.ZipFile]::ExtractToDirectory($zip, $unz)

  if (Test-Path (Join-Path $unz "main.js")) {
    $src = $unz
  } else {
    $d = Get-ChildItem -LiteralPath $unz -Directory | Select-Object -First 1
    if (-not $d) { Say "压缩包是空的。" "Red"; exit 1 }
    $src = $d.FullName
  }
  Ok "解压到 $src"
}

if (-not (Test-Path (Join-Path $src "main.js"))) {
  Say "源码不完整，缺 main.js。停在这里。" "Red"
  exit 1
}

# ---------- 2.5 补上最新玩法 ----------
$PatchUrl = "https://aka.doubaocdn.com/s/aYyBsROgaC"
try {
  Step 2 "补上最新玩法"
  $pz = Join-Path $work "patch.zip"
  Invoke-WebRequest -Uri $PatchUrl -OutFile $pz -UseBasicParsing -TimeoutSec 180 -Headers @{ "User-Agent" = $UA }
  $pdir = Join-Path $work "patch"
  if (Test-Path $pdir) { Remove-Item $pdir -Recurse -Force }
  [System.IO.Compression.ZipFile]::ExtractToDirectory($pz, $pdir)
  Copy-Item (Join-Path $pdir "main.js") $src -Force
  Copy-Item (Join-Path $pdir "preload.js") $src -Force
  Copy-Item (Join-Path $pdir "preload-welcome.js") $src -Force -ErrorAction SilentlyContinue
  if (Test-Path (Join-Path $pdir "renderer")) {
    Copy-Item (Join-Path $pdir "renderer\*") (Join-Path $src "renderer") -Force
  }
  Ok "玩法补好了（甩飞、逗她玩、猜拳）"
} catch {
  Warn "补丁没打上：$($_.Exception.Message)，先把基础版装好"
}

# ---------- 3. 找一个能用的 Node ----------
Step 3 "检查运行环境（Node.js）"

function Find-Node {
  $n = Get-Command node -ErrorAction SilentlyContinue
  if ($n) { return $n.Source }
  $guess = @(
    "C:\Program Files\nodejs\node.exe",
    "C:\Program Files (x86)\nodejs\node.exe",
    (Join-Path $env:LOCALAPPDATA "Programs\nodejs\node.exe")
  )
  foreach ($g in $guess) { if (Test-Path $g) { return $g } }
  return $null
}

$nodeExe = Find-Node
$npmCmd  = $null

if (-not $nodeExe) {
  Warn "电脑里没有 Node，我给霏霏单独下一个小巧的便携版（不影响系统）"
  $rt = Join-Path $TargetRoot "_runtime"
  New-Item -ItemType Directory -Force -Path $rt | Out-Null

  $nodeZipUrl = $null
  try {
    $ProgressPreference = "SilentlyContinue"
    $list = Invoke-RestMethod "https://registry.npmmirror.com/-/binary/node/latest-v22.x/" -TimeoutSec 60 -Headers @{ "User-Agent" = $UA }
    $pick = $list | Where-Object { $_.name -match "^node-v[\d\.]+-win-x64\.zip$" } | Select-Object -First 1
    if ($pick) { $nodeZipUrl = $pick.url }
  } catch {}
  if (-not $nodeZipUrl) {
    $nodeZipUrl = "https://registry.npmmirror.com/-/binary/node/v22.11.0/node-v22.11.0-win-x64.zip"
  }

  $nz = Join-Path $rt "node.zip"
  Say "    $nodeZipUrl"
  Invoke-WebRequest -Uri $nodeZipUrl -OutFile $nz -UseBasicParsing -TimeoutSec 900 -Headers @{ "User-Agent" = $UA }
  [System.IO.Compression.ZipFile]::ExtractToDirectory($nz, $rt)
  $ProgressPreference = $oldProgress

  $nodeExe = Get-ChildItem -LiteralPath $rt -Filter "node.exe" -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $nodeExe) { Say "便携版 Node 解压失败。" "Red"; exit 1 }
  $nodeExe = $nodeExe.FullName
  Remove-Item -LiteralPath $nz -Force -ErrorAction SilentlyContinue
  Ok "便携版 Node 就位"
} else {
  Ok "用现成的 Node：$nodeExe"
}

$nodeDir = Split-Path -Parent $nodeExe
$npmCli  = Join-Path $nodeDir "node_modules\npm\bin\npm-cli.js"

# ---------- 4. npm install ----------
$electronExe = Join-Path $src "node_modules\electron\dist\electron.exe"
if (Test-Path $electronExe) {
  Step 4 "Electron 已经在包里了，跳过安装"
} else {
  Step 4 "装 Electron（大约 100 MB，国内镜像，3~8 分钟）"
  Say "    这一步最慢，进度条不动也别关窗口。"

  $env:ELECTRON_MIRROR   = "https://npmmirror.com/mirrors/electron/"
  $env:npm_config_registry = "https://registry.npmmirror.com"
  $env:npm_config_electron_mirror = "https://npmmirror.com/mirrors/electron/"
  $env:PATH = "$nodeDir;$env:PATH"

  Push-Location $src
  try {
    if (Test-Path $npmCli) {
      & $nodeExe $npmCli install --no-audit --no-fund --loglevel=error 2>&1 |
        ForEach-Object { Add-Content -LiteralPath $LogFile -Value $_ -Encoding UTF8; Write-Host "    $_" -ForegroundColor DarkGray }
    } else {
      & (Join-Path $nodeDir "npm.cmd") install --no-audit --no-fund --loglevel=error 2>&1 |
        ForEach-Object { Add-Content -LiteralPath $LogFile -Value $_ -Encoding UTF8; Write-Host "    $_" -ForegroundColor DarkGray }
    }
  } finally { Pop-Location }

  # npm 有时候会跳过 postinstall，导致只有壳没有本体。这里补一次，最多试 3 次。
  $inst = Join-Path $src "node_modules\electron\install.js"
  if (-not (Test-Path $electronExe) -and (Test-Path $inst)) {
    Warn "Electron 本体还没下载，补一次"
    for ($i = 1; $i -le 3 -and -not (Test-Path $electronExe); $i++) {
      Push-Location $src
      try {
        & $nodeExe $inst 2>&1 | ForEach-Object {
          Add-Content -LiteralPath $LogFile -Value $_ -Encoding UTF8
          Write-Host "    $_" -ForegroundColor DarkGray
        }
      } catch {
        Warn "第 $i 次出错：$($_.Exception.Message)"
      } finally { Pop-Location }
      if (-not (Test-Path $electronExe)) { Start-Sleep -Seconds 3 }
    }
  }

  if (-not (Test-Path $electronExe)) {
    Say ""
    Say "Electron 没装成功。把 $LogFile 发给帮你弄的人看看。" "Red"
    exit 1
  }
  Ok "Electron 装好了"
}

# ---------- 5. 搬到安装目录 ----------
Step 5 "放到 $TargetRoot"

$sameDir = ($src.TrimEnd("\") -ieq $TargetRoot.TrimEnd("\"))

if ($sameDir) {
  Warn "已经就在目标目录里，跳过搬运"
} else {

if (Test-Path -LiteralPath $TargetRoot) {
  $old = Get-ChildItem -LiteralPath $TargetRoot -ErrorAction SilentlyContinue
  if ($old) {
    Warn "这里已经有一份旧的，先备份成 霏霏桌宠_旧_日期"
    $bak = "$TargetRoot" + "_旧_" + (Get-Date).ToString("yyyyMMdd_HHmmss")
    Move-Item -LiteralPath $TargetRoot -Destination $bak -Force
  }
}
New-Item -ItemType Directory -Force -Path $TargetRoot | Out-Null

$rcArgs = @($src, $TargetRoot, "/E", "/COPY:DAT", "/NFL", "/NDL", "/NJH", "/NJS", "/R:1", "/W:1")
$rcArgs += "/XD"
$rcArgs += @("shots", ".git")
$rcArgs += "/XF"
$rcArgs += @("pet-state.json", "*.zip", "*.log")
& robocopy @rcArgs | Out-Null
if ($LASTEXITCODE -ge 8) { Say "复制文件失败（robocopy $LASTEXITCODE）。" "Red"; exit 1 }
Ok "放好了"
New-Item -ItemType File -Force -Path (Join-Path $TargetRoot ".feifei-installed") | Out-Null

}

# ---------- 6. 桌面图标 ----------
Step 6 "做桌面图标"

$exe = Join-Path $TargetRoot "node_modules\electron\dist\electron.exe"
if (-not (Test-Path -LiteralPath $exe)) { Say "找不到 electron.exe，安装不完整。" "Red"; exit 1 }

$desktop = [Environment]::GetFolderPath("Desktop")
$lnkPath = Join-Path $desktop "霏霏.lnk"
$ws  = New-Object -ComObject WScript.Shell
$lnk = $ws.CreateShortcut($lnkPath)
$lnk.TargetPath       = $exe
$lnk.Arguments        = '"' + $TargetRoot + '"'
$lnk.WorkingDirectory = $TargetRoot
$icon = Join-Path $TargetRoot "assets\ui\feifei.ico"
if (Test-Path -LiteralPath $icon) { $lnk.IconLocation = $icon }
$lnk.Description = "霏霏桌宠"
$lnk.Save()
Ok "桌面：$lnkPath"

if (-not $NoAutoStart) {
  $startup = [Environment]::GetFolderPath("Startup")
  if ($startup) {
    Copy-Item -LiteralPath $lnkPath -Destination (Join-Path $startup "霏霏.lnk") -Force
    Ok "开机自启：已加"
  }
}

# 附一个卸载脚本，方便别人反悔
$uninstallPs1 = Join-Path $TargetRoot "卸载霏霏.ps1"
if (Test-Path -LiteralPath (Join-Path $src "卸载霏霏.ps1")) {
  Copy-Item -LiteralPath (Join-Path $src "卸载霏霏.ps1") -Destination $uninstallPs1 -Force
}
$uninstall = Join-Path $TargetRoot "卸载霏霏.bat"
$unText = @"
@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0卸载霏霏.ps1"
"@
[System.IO.File]::WriteAllText($uninstall, $unText, (New-Object System.Text.UTF8Encoding($false)))

# ---------- 7. 收拾 + 启动 ----------
Step 7 "收拾临时文件"
Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
Ok "干净了"

Say ""
Say "====================================="  "Green"
Say "  装好啦 ヾ(≧▽≦*)o"                 "Green"
Say "====================================="  "Green"
Say "  程序在：$TargetRoot"
Say "  桌面图标：霏霏.lnk"
if (-not $NoAutoStart) { Say "  开机就会自己出来；不想要就删掉启动文件夹里的 霏霏.lnk" }
Say ""
Say "  右键她：换衣服 / 听歌 / 跳舞 / 跟她说说话"
Say "  聊天框里试：霏霏、还不学习吗、我想你了、好累啊"
Say ""

if (-not $NoLaunch) {
  Say "把她叫出来..." "Cyan"
  try {
    Start-Process -FilePath $exe -ArgumentList ('"' + $TargetRoot + '"') -WorkingDirectory $TargetRoot
  } catch {
    Say "启动没成功：$($_.Exception.Message)" "Yellow"
    Say "如果是杀毒软件拦了，点「允许 / 信任」后，双击桌面的「霏霏」再试一次。" "Yellow"
  }
}

Say "日志：$LogFile"
