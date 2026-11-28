param(
  [int]$Port = 5432,
  [string]$InstallDir = "$env:LOCALAPPDATA\PharmaAnalytics\postgres",
  [string]$DataDir = "$env:LOCALAPPDATA\PharmaAnalytics\postgres-data"
)
$ErrorActionPreference = 'Stop'
$service = Get-CimInstance Win32_Service | Where-Object { $_.Name -like 'postgresql*' -and $_.PathName -match 'pg_ctl.exe' } | Select-Object -First 1
if ($service) {
  if ($service.State -ne 'Running') {
    try { Start-Service -Name $service.Name -ErrorAction Stop }
    catch { throw "Could not start PostgreSQL service: $($_.Exception.Message)" }
  }
  Write-Host "PostgreSQL service running on 127.0.0.1:$Port"
  exit 0
}
$pgctl = Get-ChildItem -LiteralPath $InstallDir -Recurse -Filter 'pg_ctl.exe' | Select-Object -First 1
if (-not $pgctl) { throw 'PostgreSQL is not installed here. Run npm run pg:setup first.' }
$status = & $pgctl.FullName -D $DataDir status 2>$null
if ($LASTEXITCODE -eq 0) { Write-Host "PostgreSQL already running on 127.0.0.1:$Port"; exit 0 }
& $pgctl.FullName -D $DataDir -l (Join-Path $DataDir 'server.log') -o "-h 127.0.0.1 -p $Port" -w start
if ($LASTEXITCODE -ne 0) { throw "Could not start PostgreSQL (exit $LASTEXITCODE)." }
Write-Host "PostgreSQL started on 127.0.0.1:$Port"
