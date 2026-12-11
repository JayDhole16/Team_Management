# Leaders Key: update the server PC to a new version (docs/DEPLOYMENT.md "Updating").
#
#   1. Replace the project folder's files with the new version (git pull, or copy the new folder
#      over the old one; keep deploy\.env and deploy\downloads).
#   2. powershell -ExecutionPolicy Bypass -File deploy\update.ps1
#
# It backs up the database first, rebuilds the server, adds any new settings to deploy\.env
# (existing values are never changed), restarts, and waits until the server answers. The server
# applies database changes and new defaults by itself when it starts.
param([switch]$SkipBackup)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib.ps1')

if (-not (Test-Path $script:EnvFile)) {
  Stop-WithError 'deploy\.env is missing: this PC is not installed yet. Run install.ps1.'
}

Write-Step 'Checking Docker'
if (-not (Test-DockerReady)) {
  Stop-WithError 'Docker is not running. Start Docker Desktop and run this again.'
}

if (-not $SkipBackup) {
  Write-Step 'Backing up the database first'
  & (Join-Path $PSScriptRoot 'backup.ps1')
  if ($LASTEXITCODE -ne 0) { Stop-WithError 'the backup failed, so nothing was updated.' }
}

Write-Step 'Building the new server'
$null = Invoke-Compose @('build', 'server')

Write-Step 'Adding new settings (existing values are kept)'
Invoke-SetupEnv @('--add-missing')

Write-Step 'Restarting'
$null = Invoke-Compose ((Get-ProfileArgs) + @('up', '-d'))

Write-Step 'Waiting for the server'
if (-not (Wait-Healthy 300)) {
  $null = Invoke-Compose @('logs', '--tail', '80', 'server') -AllowFailure
  Stop-WithError 'the server did not answer in 5 minutes (log above). The backup from a minute ago is in BACKUP_DIR.'
}
Write-Host 'Updated and running.' -ForegroundColor Green
Write-Host 'If the desktop agent changed too: build the installers and run pnpm installers:collect (docs/DEPLOYMENT.md).'
