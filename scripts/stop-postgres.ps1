param(
  [string]$InstallDir = "$env:LOCALAPPDATA\PharmaAnalytics\postgres",
  [string]$DataDir = "$env:LOCALAPPDATA\PharmaAnalytics\postgres-data"
)
$ErrorActionPreference = 'Stop'
$service = Get-CimInstance Win32_Service | Where-Object { $_.Name -like 'postgresql*' -and $_.PathName -match 'pg_ctl.exe' } | Select-Object -First 1
if ($service) {
  try { Stop-Service -Name $service.Name -ErrorAction Stop }
  catch { throw "Could not stop PostgreSQL service (administrator rights may be required): $($_.Exception.Message)" }
  Write-Host 'PostgreSQL service stopped.'
  exit 0
}
$pgctl = Get-ChildItem -LiteralPath $InstallDir -Recurse -Filter 'pg_ctl.exe' | Select-Object -First 1
if (-not $pgctl) { throw 'PostgreSQL is not installed here. Run npm run pg:setup first.' }
& $pgctl.FullName -D $DataDir -m fast -w stop
if ($LASTEXITCODE -ne 0) { throw "Could not stop PostgreSQL (exit $LASTEXITCODE)." }
Write-Host 'PostgreSQL stopped.'
