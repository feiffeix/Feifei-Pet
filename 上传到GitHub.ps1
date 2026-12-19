# 霏霏桌宠 · 上传到 GitHub
# 用法（在项目目录里打开 PowerShell）：
#   .\上传到GitHub.ps1 -Token ghp_你的令牌 -Owner feiffeix -Repo Feifei-Pet -NoShaCheck
#
# 令牌在 https://github.com/settings/tokens 生成，勾选 repo 权限。
# 仓库不存在会自动新建（公开）。这个脚本走 GitHub API 逐文件上传，不需要装 git。
# -NoShaCheck：全新仓库第一次传时用，跳过查 sha，速度快一倍。

param(
  [Parameter(Mandatory = $true)][string]$Token,
  [string]$Owner = "feiffeix",
  [string]$Repo = "Feifei-Pet",
  [string]$Branch = "main",
  [string]$Message = "上传霏霏桌宠源码与素材",
  [switch]$NoShaCheck
)

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$api = "https://api.github.com"
$headers = @{
  Authorization          = "Bearer $Token"
  Accept                 = "application/vnd.github+json"
  "X-GitHub-Api-Version" = "2022-11-28"
  "User-Agent"           = "feifei-pet-uploader"
}

function Invoke-Gh($Method, $Url, $Body) {
  $req = @{ Method = $Method; Uri = $Url; Headers = $headers; TimeoutSec = 180; UseBasicParsing = $true }
  if ($Body) {
    $req.Body = [System.Text.Encoding]::UTF8.GetBytes(($Body | ConvertTo-Json -Depth 6 -Compress))
    $req.ContentType = "application/json; charset=utf-8"
  }
  return Invoke-RestMethod @req
}

# 1. 确认仓库，没有就建
try {
  Invoke-Gh "GET" "$api/repos/$Owner/$Repo" $null | Out-Null
  Write-Host "仓库 $Owner/$Repo 已存在。"
} catch {
  Write-Host "仓库不存在，正在新建 $Owner/$Repo ..."
  $body = @{
    name        = $Repo
    description = "霏霏：一个会换衣服、会撒娇、会听歌、会跳舞、听得懂话的 Windows 桌面小人"
    private     = $false
    has_issues  = $true
  }
  Invoke-Gh "POST" "$api/user/repos" $body | Out-Null
  Start-Sleep -Seconds 2
  Write-Host "建好了。"
}

# 2. 收集要传的文件（白名单：只传程序真正用到的，中间素材一律不传）
$rootFiles = @(
  "main.js", "preload.js", "package.json", "package-lock.json", "README.md", ".gitignore",
  "安装霏霏.ps1", "打包分发包.ps1", "启动霏霏.bat", "上传到GitHub.ps1"
)
$allowPrefix = @(
  "renderer\",
  "assets\audio\sfx\",
  "assets\audio\songs\",
  "assets\audio\dance\",
  "assets\motions\norm\",
  "assets\motions\norm2\",
  "assets\outfits\bunny\",
  "assets\outfits\lolita\",
  "assets\outfits\down\",
  "assets\outfits\knit\"
)
$allowExact = @(
  "assets\audio\song.m4a",
  "assets\audio\sing.wav",
  "assets\motions\motions.json",
  "assets\outfits\outfits.json",
  "assets\ui\feifei.ico",
  "assets\ui\feifei-256.png"
)

$files = Get-ChildItem $root -Recurse -File | Where-Object {
  $rel = $_.FullName.Substring($root.Length + 1)
  if ($rootFiles -contains $rel) { return $true }
  if ($allowExact -contains $rel) { return $true }
  foreach ($pre in $allowPrefix) { if ($rel.StartsWith($pre)) { return $true } }
  return $false
}
Write-Host ("要传 " + $files.Count + " 个文件，共 " + ("{0:N1}" -f (($files | Measure-Object Length -Sum).Sum / 1MB)) + " MB")

# 3. 逐个 PUT（存在就更新，不存在就新建）
$i = 0
$fail = @()
foreach ($f in $files) {
  $i += 1
  $rel = $f.FullName.Substring($root.Length + 1).Replace('\', '/')
  $enc = ($rel -split '/' | ForEach-Object { [uri]::EscapeDataString($_) }) -join '/'
  $url = "$api/repos/$Owner/$Repo/contents/$enc"

  $body = @{
    message = $Message
    branch  = $Branch
    content = [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($f.FullName))
  }

  if (-not $NoShaCheck) {
    try {
      $old = Invoke-Gh "GET" "$url?ref=$Branch" $null
      if ($old -and $old.sha) { $body.sha = $old.sha }
    } catch {
      # 404 就是新文件，正常
    }
  }

  try {
    Invoke-Gh "PUT" $url $body | Out-Null
    Write-Host ("[{0}/{1}] {2}" -f $i, $files.Count, $rel)
  } catch {
    $fail += "$rel -> $($_.Exception.Message)"
    Write-Host ("[{0}/{1}] 失败 {2}" -f $i, $files.Count, $rel) -ForegroundColor Yellow
    Start-Sleep -Milliseconds 600
  }
  Start-Sleep -Milliseconds 100
}

Write-Host ""
if ($fail.Count -eq 0) {
  Write-Host "全部传完：https://github.com/$Owner/$Repo" -ForegroundColor Green
} else {
  Write-Host ("有 " + $fail.Count + " 个没传上去：") -ForegroundColor Yellow
  $fail | ForEach-Object { Write-Host "  $_" }
}
