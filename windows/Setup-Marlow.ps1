# Installs Marlow into one folder (default C:\Users\<you>\Marlow) using portable official tools.
# Nothing outside that folder is touched. Run: powershell -ExecutionPolicy Bypass -File Setup-Marlow.ps1
param([string]$Root = (Join-Path $env:USERPROFILE 'Marlow'), [int]$Port = 8790)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$bin = Join-Path $Root 'bin'; $app = Join-Path $Root 'app'; $tmp = Join-Path $Root 'dl'
New-Item -ItemType Directory -Force $Root, $bin, $tmp | Out-Null
function Get-File($url, $dest) { Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $dest -Headers @{ 'User-Agent' = 'Marlow-Setup' } }

# 1. app source
Get-File 'https://codeload.github.com/maverick-521/marlow-video-downloader/zip/refs/heads/main' "$tmp\app.zip"
if (Test-Path $app) { Remove-Item -Recurse -Force $app }
Expand-Archive -Force "$tmp\app.zip" $tmp
Move-Item "$tmp\marlow-video-downloader-main" $app

# 2. node (system node if >= 22, else portable)
$nodeDir = $null
$sys = Get-Command node -ErrorAction SilentlyContinue
if ($sys -and ([int](& node -p 'process.versions.node.split(".")[0]') -ge 22)) { $nodeDir = Split-Path $sys.Source }
else {
  $idx = Invoke-RestMethod 'https://nodejs.org/dist/index.json' | Where-Object { $_.lts -and $_.version -like 'v22.*' } | Select-Object -First 1
  $nodeDir = Join-Path $Root "node-$($idx.version)-win-x64"
  if (-not (Test-Path "$nodeDir\node.exe")) {
    Get-File "https://nodejs.org/dist/$($idx.version)/node-$($idx.version)-win-x64.zip" "$tmp\node.zip"
    Expand-Archive -Force "$tmp\node.zip" $Root
  }
}
Set-Content -Path (Join-Path $Root 'nodedir.txt') -Value $nodeDir -Encoding ascii

# 3. yt-dlp, ffmpeg, cloudflared
Get-File 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe' "$bin\yt-dlp.exe"
Get-File 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip' "$tmp\ffmpeg.zip"
Expand-Archive -Force "$tmp\ffmpeg.zip" "$tmp\ff"
Get-ChildItem "$tmp\ff" -Recurse -Include ffmpeg.exe, ffprobe.exe | Copy-Item -Destination $bin -Force
Get-File 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' "$bin\cloudflared.exe"

# 4. dependencies
$env:Path = "$nodeDir;$env:Path"
Push-Location $app; & "$nodeDir\npm.cmd" ci --omit=dev --no-audit --no-fund; Pop-Location

# 5. launcher scripts
@"
@echo off
rem Starts Marlow and a free public link. The link changes every time.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-marlow.ps1"
pause
"@ | Set-Content (Join-Path $Root 'Start-Marlow.cmd') -Encoding ascii
@"
@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0stop-marlow.ps1"
pause
"@ | Set-Content (Join-Path $Root 'Stop-Marlow.cmd') -Encoding ascii
Copy-Item "$app\windows\start-marlow.ps1", "$app\windows\stop-marlow.ps1" $Root -Force
Set-Content (Join-Path $Root 'port.txt') $Port -Encoding ascii
Write-Host "Installed to $Root. Run Start-Marlow.cmd"
