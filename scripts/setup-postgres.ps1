param(
  [string]$Password = 'postgres',
  [int]$Port = 5432,
  [string]$Database = 'pharmaanalytics',
  [string]$Zip = "$env:LOCALAPPDATA\Temp\opencode\postgresql-17-binaries.zip",
  [string]$InstallDir = "$env:LOCALAPPDATA\PharmaAnalytics\postgres",
  [string]$DataDir = "$env:LOCALAPPDATA\PharmaAnalytics\postgres-data"
)

# Prepares PostgreSQL for the hexagonal backend.
# Preferred: the PostgreSQL 17 Windows service installed by winget.
# Fallback: a portable server under your user profile (no admin rights).
$ErrorActionPreference = 'Stop'
$bin = $null
$service = Get-CimInstance Win32_Service | Where-Object { $_.Name -like 'postgresql*' -and $_.PathName -match 'pg_ctl.exe' } | Select-Object -First 1

if ($service) {
  $exe = ($service.PathName -split '"')[1]
  $bin = Split-Path -Parent $exe
  Write-Host "Found installed service: $($service.Name)"
  if ($service.State -ne 'Running') {
    try { Start-Service -Name $service.Name -ErrorAction Stop }
    catch { throw "PostgreSQL service is stopped and could not be started (administrator rights may be required): $($_.Exception.Message)" }
  }
} else {
  # No service: use the portable binaries zip.
  if (-not (Test-Path -LiteralPath $Zip)) {
    throw "No PostgreSQL service found and the portable zip is missing: $Zip"
  }
  New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $DataDir) | Out-Null
  if (-not (Test-Path -LiteralPath (Join-Path $InstallDir 'pgsql\bin\initdb.exe'))) {
    Write-Host "Extracting PostgreSQL into $InstallDir ..."
    Expand-Archive -LiteralPath $Zip -DestinationPath $InstallDir -Force
  }
  $initdb = Get-ChildItem -LiteralPath $InstallDir -Recurse -Filter 'initdb.exe' | Select-Object -First 1
  if (-not $initdb) { throw 'initdb.exe was not found after extracting the zip.' }
  $bin = $initdb.Directory.FullName
  if (-not (Test-Path -LiteralPath (Join-Path $DataDir 'PG_VERSION'))) {
    New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
    Write-Host "Initialising data directory $DataDir ..."
    & $initdb.FullName -D $DataDir -U postgres --auth=trust --encoding=UTF8 --no-instructions | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "initdb failed with exit code $LASTEXITCODE" }
  }
  $pgctl = Join-Path $bin 'pg_ctl.exe'
  $status = & $pgctl -D $DataDir status 2>$null
  if ($LASTEXITCODE -ne 0) {
    Write-Host "Starting portable PostgreSQL on 127.0.0.1:$Port ..."
    & $pgctl -D $DataDir -l (Join-Path $DataDir 'server.log') -o "-h 127.0.0.1 -p $Port" -w start
    if ($LASTEXITCODE -ne 0) { throw "pg_ctl start failed with exit code $LASTEXITCODE" }
  }
  $Password = ''  # the portable setup uses trust authentication
}

$psql = Join-Path $bin 'psql.exe'
$createdb = Join-Path $bin 'createdb.exe'
$env:PGPASSWORD = $Password

$exists = & $psql -h 127.0.0.1 -p $Port -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$Database'"
if (-not ($exists -match '1')) {
  Write-Host "Creating database $Database ..."
  & $createdb -h 127.0.0.1 -p $Port -U postgres $Database
  if ($LASTEXITCODE -ne 0) { throw "createdb failed with exit code $LASTEXITCODE" }
}

$credential = if ($Password) { "postgres:$Password@" } else { 'postgres@' }
Write-Host ''
Write-Host 'PostgreSQL is ready. Start PharmaAnalytics in this terminal with:'
Write-Host ("  `$env:DATABASE_URL = 'postgres://$credential" + "127.0.0.1:$Port/$Database'")
Write-Host '  npm.cmd start'
Write-Host ''
Write-Host "Binaries: $bin"
if (-not $service) {
  Write-Host "Data:     $DataDir"
  Write-Host "Log:      $(Join-Path $DataDir 'server.log')"
}
