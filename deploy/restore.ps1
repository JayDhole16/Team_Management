# Leaders Key: restore a database backup (docs/DEPLOYMENT.md "Backups").
#
#   Restore test (changes nothing; do it once after installing and every few months):
#     powershell -ExecutionPolicy Bypass -File deploy\restore.ps1 -File C:\LeadersKeyBackups\leaderskey-....dump -Test
#   Real restore (REPLACES all current data; the server is stopped meanwhile):
#     powershell -ExecutionPolicy Bypass -File deploy\restore.ps1 -File C:\LeadersKeyBackups\leaderskey-....dump
#
# The restored data needs the same deploy\.env (FACE_ENCRYPTION_KEY and the other secrets) that
# was in use when the backup was made.
param(
  [Parameter(Mandatory)][string]$File,
  [switch]$Test
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib.ps1')

if (-not (Test-Path $File)) { Stop-WithError "no file $File" }
$user = Get-DotEnvValue 'POSTGRES_USER' 'workforce'
$db = Get-DotEnvValue 'POSTGRES_DB' 'workforce'
$inside = '/tmp/leaderskey-restore.dump'

$null = Invoke-Compose @('cp', (Resolve-Path $File).Path, "db:$inside")

if ($Test) {
  Write-Step 'Restore test into a separate, temporary database'
  $scratch = 'restore_test'
  $null = Invoke-Compose @('exec', '-T', 'db', 'dropdb', '-U', $user, '--if-exists', $scratch)
  $null = Invoke-Compose @('exec', '-T', 'db', 'createdb', '-U', $user, $scratch)
  $null = Invoke-Compose @('exec', '-T', 'db', 'pg_restore', '-U', $user, '-d', $scratch, '--no-owner', $inside)
  Write-Host 'Rows in a few tables of the restored copy:'
  $null = Invoke-Compose @('exec', '-T', 'db', 'psql', '-U', $user, '-d', $scratch, '-c',
    'select (select count(*) from users) as users, (select count(*) from work_sessions) as work_sessions, (select count(*) from tasks) as tasks;')
  $null = Invoke-Compose @('exec', '-T', 'db', 'dropdb', '-U', $user, $scratch)
  $null = Invoke-Compose @('exec', '-T', 'db', 'rm', '-f', $inside) -AllowFailure
  Write-Host 'Restore test passed: the backup can be read. The live data was not touched.' -ForegroundColor Green
  exit 0
}

Write-Host "This REPLACES all Leaders Key data with the backup $File." -ForegroundColor Yellow
$answer = Read-Host 'Type RESTORE to continue'
if ($answer -ne 'RESTORE') { Write-Host 'Cancelled. Nothing changed.'; exit 0 }

Write-Step 'Stopping the server'
$null = Invoke-Compose @('stop', 'server')
Write-Step 'Restoring'
$null = Invoke-Compose @('exec', '-T', 'db', 'pg_restore', '-U', $user, '-d', $db, '--clean', '--if-exists', '--no-owner', $inside)
$null = Invoke-Compose @('exec', '-T', 'db', 'rm', '-f', $inside) -AllowFailure
Write-Step 'Starting the server'
$null = Invoke-Compose ((Get-ProfileArgs) + @('up', '-d'))
if (-not (Wait-Healthy 300)) { Stop-WithError 'the server did not answer after the restore.' }
Write-Host 'Restored and running.' -ForegroundColor Green
