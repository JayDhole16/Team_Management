# Leaders Key: database backup (docs/DEPLOYMENT.md "Backups"). The nightly task from install.ps1
# runs this; you can run it any time:
#
#   powershell -ExecutionPolicy Bypass -File deploy\backup.ps1
#
# Writes BACKUP_DIR\leaderskey-<date>.dump (pg_dump custom format, checked with pg_restore --list)
# and deletes dumps older than BACKUP_KEEP_DAYS. The dump holds encrypted face data; it can only be
# read with FACE_ENCRYPTION_KEY from deploy\.env, so keep a copy of that file somewhere safe too.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib.ps1')

$dir = Get-DotEnvValue 'BACKUP_DIR' 'C:\LeadersKeyBackups'
$keep = [int](Get-DotEnvValue 'BACKUP_KEEP_DAYS' '30')
$user = Get-DotEnvValue 'POSTGRES_USER' 'workforce'
$db = Get-DotEnvValue 'POSTGRES_DB' 'workforce'
if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
$log = Join-Path $dir 'backup.log'
$file = Join-Path $dir ('leaderskey-{0:yyyy-MM-dd_HHmm}.dump' -f (Get-Date))
$inside = '/tmp/leaderskey-backup.dump'

function Write-Log([string]$Text) {
  $line = '{0:yyyy-MM-dd HH:mm:ss} {1}' -f (Get-Date), $Text
  Add-Content -Path $log -Value $line
  Write-Host $line
}

# The dump is made inside the database container and copied out: PowerShell 5.1 would damage a
# binary dump piped through ">".
$code = Invoke-Compose @('exec', '-T', 'db', 'pg_dump', '-U', $user, '-d', $db, '-Fc', '-f', $inside) -AllowFailure
if ($code -ne 0) { Write-Log 'FAILED: pg_dump (is Docker running?)'; exit 1 }
$code = Invoke-Compose @('exec', '-T', 'db', 'pg_restore', '--list', $inside) -AllowFailure -Quiet
if ($code -ne 0) { Write-Log 'FAILED: the dump could not be read back'; exit 1 }
$code = Invoke-Compose @('cp', "db:$inside", $file) -AllowFailure
$null = Invoke-Compose @('exec', '-T', 'db', 'rm', '-f', $inside) -AllowFailure
if ($code -ne 0 -or -not (Test-Path $file) -or (Get-Item $file).Length -eq 0) {
  Write-Log "FAILED: could not copy the dump to $file"
  exit 1
}
Write-Log ("OK {0} ({1:N1} MB)" -f $file, ((Get-Item $file).Length / 1MB))

$old = Get-ChildItem -Path $dir -Filter 'leaderskey-*.dump' |
  Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$keep) }
foreach ($f in $old) {
  Remove-Item -Force $f.FullName
  Write-Log "removed old backup $($f.Name)"
}
exit 0
