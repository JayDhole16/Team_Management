# Shared helpers for the Leaders Key deploy scripts (install.ps1, update.ps1, backup.ps1,
# restore.ps1). Dot-sourced; not run on its own. Windows PowerShell 5.1 and PowerShell 7.

$script:DeployDir = $PSScriptRoot
$script:ComposeFile = Join-Path $PSScriptRoot 'docker-compose.prod.yml'
$script:EnvFile = Join-Path $PSScriptRoot '.env'

function Write-Step([string]$Text) {
  Write-Host ''
  Write-Host "== $Text" -ForegroundColor Cyan
}

function Stop-WithError([string]$Text) {
  Write-Host ''
  Write-Host "STOPPED: $Text" -ForegroundColor Red
  exit 1
}

# Runs a native program and fails on a non-zero exit code. Docker writes progress to stderr, which
# Windows PowerShell 5.1 would otherwise turn into errors.
function Invoke-Native {
  param(
    [Parameter(Mandatory)][string]$Exe,
    [string[]]$Arguments = @(),
    [switch]$AllowFailure,
    [switch]$Quiet
  )
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    # Output goes to the screen (or nowhere), never into the return value.
    # stderr is not redirected: PowerShell 5.1 would show each line as a red error record.
    if ($Quiet) { & $Exe @Arguments 2>$null | Out-Null } else { & $Exe @Arguments | Out-Host }
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previous
  }
  if ($code -ne 0 -and -not $AllowFailure) {
    Stop-WithError "$Exe $($Arguments -join ' ') failed (exit code $code)."
  }
  return $code
}

function Invoke-Compose {
  param([string[]]$Arguments, [switch]$AllowFailure, [switch]$Quiet)
  $all = @('compose', '-f', $script:ComposeFile) + $Arguments
  return (Invoke-Native -Exe 'docker' -Arguments $all -AllowFailure:$AllowFailure -Quiet:$Quiet)
}

# The profile flag that also starts the Cloudflare tunnel container when a token is set.
function Get-ProfileArgs {
  if ((Get-DotEnvValue 'TUNNEL_TOKEN') -ne '') { return @('--profile', 'tunnel') }
  return @()
}

function Get-DotEnv {
  $values = @{}
  if (-not (Test-Path $script:EnvFile)) { return $values }
  foreach ($line in [IO.File]::ReadAllLines($script:EnvFile)) {
    if ($line -match '^([A-Z0-9_]+)=(.*)$') { $values[$Matches[1]] = $Matches[2].Trim() }
  }
  return $values
}

function Get-DotEnvValue([string]$Key, [string]$Default = '') {
  $values = Get-DotEnv
  if ($values.ContainsKey($Key) -and $values[$Key] -ne '') { return $values[$Key] }
  return $Default
}

# Sets KEY=value in deploy\.env (UTF-8 without BOM: Docker misreads the first line after a BOM).
function Set-DotEnvValue([string]$Key, [string]$Value) {
  $lines = [Collections.Generic.List[string]]::new()
  $found = $false
  foreach ($line in [IO.File]::ReadAllLines($script:EnvFile)) {
    if ($line -match "^$Key=") {
      $lines.Add("$Key=$Value")
      $found = $true
    } else {
      $lines.Add($line)
    }
  }
  if (-not $found) { $lines.Add("$Key=$Value") }
  $utf8 = New-Object Text.UTF8Encoding $false
  [IO.File]::WriteAllText($script:EnvFile, (($lines -join "`n") + "`n"), $utf8)
}

function Test-DockerReady {
  $code = Invoke-Native -Exe 'docker' -Arguments @('info') -AllowFailure -Quiet
  return ($code -eq 0)
}

function Test-IsAdmin {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  return (New-Object Security.Principal.WindowsPrincipal $identity).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)
}

# Waits until /api/v1/health answers 200 on this PC.
function Wait-Healthy([int]$Seconds = 300) {
  $port = Get-DotEnvValue 'HTTP_PORT' '8080'
  $url = "http://127.0.0.1:$port/api/v1/health"
  $deadline = (Get-Date).AddSeconds($Seconds)
  while ((Get-Date) -lt $deadline) {
    try {
      $res = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 5
      if ($res.StatusCode -eq 200) { return $true }
    } catch {
      Start-Sleep -Seconds 5
    }
  }
  return $false
}

# Runs scripts/setup-env.mjs inside the built server image with the deploy folder mounted, so the
# server PC needs no Node.js. Never prints secret values.
function Invoke-SetupEnv([string[]]$Extra) {
  $mount = "$($script:DeployDir):/deploy"
  $arguments = @('compose', '-f', $script:ComposeFile, 'run', '--rm', '--no-deps', '-v', $mount,
    '--entrypoint', 'node', 'server', '/app/scripts/setup-env.mjs',
    '--example', '/deploy/.env.production.example', '--out', '/deploy/.env', '--db-host', 'db') + $Extra
  $null = Invoke-Native -Exe 'docker' -Arguments $arguments
}
