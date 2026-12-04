$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$bin = Join-Path $Root 'bin'; $app = Join-Path $Root 'app'; $data = Join-Path $Root 'data'
$port = [int](Get-Content (Join-Path $Root 'port.txt'))
$nodeDir = (Get-Content (Join-Path $Root 'nodedir.txt')).Trim()
& (Join-Path $Root 'stop-marlow.ps1') | Out-Null
New-Item -ItemType Directory -Force $data | Out-Null
$env:Path = "$bin;$nodeDir;$env:Path"
$env:PORT = "$port"; $env:HOST = '127.0.0.1'; $env:MARLOW_TMP = $data
$server = Start-Process -FilePath "$nodeDir\node.exe" -ArgumentList 'server/index.js' -WorkingDirectory $app -WindowStyle Hidden -PassThru -RedirectStandardOutput "$Root\server.log" -RedirectStandardError "$Root\server.err.log"
$server.Id | Set-Content "$Root\server.pid"
for ($i = 0; $i -lt 120; $i++) {
  try { $h = Invoke-RestMethod "http://127.0.0.1:$port/api/health" -TimeoutSec 3; if ($h.status -eq 'ready') { break } } catch {}
  Start-Sleep 2
}
Remove-Item "$Root\tunnel.err.log" -ErrorAction SilentlyContinue
$tunnel = Start-Process -FilePath "$bin\cloudflared.exe" -ArgumentList "tunnel --no-autoupdate --url http://127.0.0.1:$port" -WindowStyle Hidden -PassThru -RedirectStandardOutput "$Root\tunnel.log" -RedirectStandardError "$Root\tunnel.err.log"
$tunnel.Id | Set-Content "$Root\tunnel.pid"
$url = $null
for ($i = 0; $i -lt 60 -and -not $url; $i++) {
  Start-Sleep 1
  $text = (Get-Content "$Root\tunnel.err.log", "$Root\tunnel.log" -ErrorAction SilentlyContinue) -join "`n"
  if ($text -match 'https://[a-z0-9-]+\.trycloudflare\.com') { $url = $Matches[0] }
}
if ($url) { Set-Content "$Root\link.txt" $url -Encoding ascii; Write-Host "Marlow is live: $url" } else { Write-Host 'Tunnel did not start. See tunnel.err.log' }
