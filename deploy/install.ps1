# Leaders Key: first installation on the server PC (Windows + Docker Desktop). docs/DEPLOYMENT.md.
#
#   powershell -ExecutionPolicy Bypass -File deploy\install.ps1
#
# 1. checks Docker; 2. builds the server image; 3. creates deploy\.env with new random secrets and
# asks for the public address, the owner email and the Cloudflare tunnel token; 4. starts the
# database, the server (and the tunnel); 5. waits until it answers; 6. as administrator: a nightly
# backup task and firewall rules that block ports 11434 (Ollama) and 5432 (PostgreSQL).
#
# Safe to run again: an existing deploy\.env is kept (its secrets must never change, or saved
# face scans and logins stop working). Only step 6:  install.ps1 -TasksOnly  (as administrator).
param([switch]$TasksOnly)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib.ps1')

function Install-Tasks {
  Write-Step 'Nightly backup and firewall (administrator)'
  if (-not (Test-IsAdmin)) {
    Write-Host 'Not running as administrator: skipped. Later, in an administrator PowerShell:' -ForegroundColor Yellow
    Write-Host "  powershell -ExecutionPolicy Bypass -File `"$PSScriptRoot\install.ps1`" -TasksOnly"
    return
  }
  $backup = Join-Path $PSScriptRoot 'backup.ps1'
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$backup`""
  $trigger = New-ScheduledTaskTrigger -Daily -At '02:00'
  # Runs later if the PC was off at 02:00; only while this user is signed in (Docker Desktop
  # runs in the user's session).
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 2)
  Register-ScheduledTask -TaskName 'Leaders Key backup' -Action $action -Trigger $trigger `
    -Settings $settings -User $env:USERNAME -Force | Out-Null
  Write-Host 'Scheduled task "Leaders Key backup" runs every night at 02:00 (or as soon as the PC is on).'

  foreach ($rule in @(@{ Name = 'Leaders Key - block Ollama'; Port = 11434 },
      @{ Name = 'Leaders Key - block PostgreSQL'; Port = 5432 })) {
    Get-NetFirewallRule -DisplayName $rule.Name -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    New-NetFirewallRule -DisplayName $rule.Name -Direction Inbound -Protocol TCP `
      -LocalPort $rule.Port -Action Block -Profile Any | Out-Null
    Write-Host "Firewall: inbound TCP $($rule.Port) blocked from the network."
  }
}

if ($TasksOnly) {
  Install-Tasks
  exit 0
}

Write-Step 'Checking Docker'
if (-not (Test-DockerReady)) {
  Stop-WithError 'Docker is not running. Start Docker Desktop, wait until it says "Engine running", then run this again.'
}
Write-Host 'Docker is running.'

Write-Step 'Building the server (the first time takes 5 to 15 minutes)'
$null = Invoke-Compose @('build', 'server')

if (Test-Path $script:EnvFile) {
  Write-Step 'Settings'
  Write-Host 'deploy\.env already exists: kept as it is (its secrets must not change).'
} else {
  Write-Step 'Creating deploy\.env with new random secrets'
  Invoke-SetupEnv @()

  $url = ''
  while ($url -notmatch '^https://[A-Za-z0-9.-]+(:\d{1,5})?$') {
    $url = (Read-Host 'Public address everyone will use, e.g. https://work.example.com').Trim().TrimEnd('/')
  }
  $email = ''
  while ($email -notmatch '^[^@\s]+@[^@\s]+\.[^@\s]+$') {
    $email = (Read-Host "Owner's email (used to log in)").Trim()
  }
  $name = (Read-Host "Owner's name (Enter for 'Owner')").Trim()
  if ($name -eq '') { $name = 'Owner' }
  $secure = Read-Host 'Cloudflare tunnel token (paste it; Enter to add it later)' -AsSecureString
  $token = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
    [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)).Trim()

  Set-DotEnvValue 'APP_BASE_URL' $url
  Set-DotEnvValue 'OWNER_EMAIL' $email
  Set-DotEnvValue 'OWNER_NAME' $name
  Set-DotEnvValue 'VAPID_SUBJECT' "mailto:$email"
  Set-DotEnvValue 'TUNNEL_TOKEN' $token
  Write-Host 'Saved. The owner password was generated: open deploy\.env in Notepad to read OWNER_PASSWORD,'
  Write-Host 'log in, then change it. Keep a copy of deploy\.env in a safe place (not with the backups).'
}

$backupDir = Get-DotEnvValue 'BACKUP_DIR' 'C:\LeadersKeyBackups'
if (-not (Test-Path $backupDir)) { New-Item -ItemType Directory -Force -Path $backupDir | Out-Null }
$downloads = Join-Path $PSScriptRoot 'downloads'
if (-not (Test-Path $downloads)) { New-Item -ItemType Directory -Force -Path $downloads | Out-Null }

Write-Step 'Starting the database and the server'
$null = Invoke-Compose ((Get-ProfileArgs) + @('up', '-d'))

Write-Step 'Waiting for the server (migrations and first start take a minute)'
if (-not (Wait-Healthy 300)) {
  Write-Host 'The server did not answer in 5 minutes. Its log:' -ForegroundColor Yellow
  $null = Invoke-Compose @('logs', '--tail', '80', 'server') -AllowFailure
  Stop-WithError 'see the log above and docs/DEPLOYMENT.md "Troubleshooting".'
}
$port = Get-DotEnvValue 'HTTP_PORT' '8080'
Write-Host "The server is running: http://127.0.0.1:$port/status on this PC." -ForegroundColor Green
if ((Get-DotEnvValue 'TUNNEL_TOKEN') -eq '') {
  Write-Host 'No tunnel token yet: add TUNNEL_TOKEN to deploy\.env and run update.ps1 to go online.' -ForegroundColor Yellow
} else {
  Write-Host "Everyone else uses $(Get-DotEnvValue 'APP_BASE_URL')"
}

Install-Tasks

Write-Step 'Done'
Write-Host 'Next: docs/DEPLOYMENT.md "After installing" (owner password, AI check, agent installers, backups).'
