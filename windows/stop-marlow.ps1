$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
foreach ($name in 'server', 'tunnel') {
  $f = Join-Path $Root "$name.pid"
  if (Test-Path $f) {
    $id = [int](Get-Content $f)
    Stop-Process -Id $id -Force -ErrorAction SilentlyContinue
    Remove-Item $f -Force
  }
}
Write-Host 'Marlow stopped.'
