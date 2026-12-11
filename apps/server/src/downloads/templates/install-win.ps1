# Leaders Key Agent installer for Windows. Served by the Leaders Key server, which fills in its
# address below. Run it in PowerShell (no administrator needed):
#
#   irm __LK_SERVER_URL__/install-win.ps1 | iex
#
# What it does (ARCHITECTURE section 11):
#   1. downloads the agent installer with PowerShell (not the browser, so Windows SmartScreen does
#      not stop it) and checks its SHA-256;
#   2. installs it for this Windows user only (no administrator rights) and starts it.
# Install when you are not working (after End day): a running agent is closed by the installer.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

  $Server = '__LK_SERVER_URL__'

  Write-Host 'Looking for the Leaders Key Agent for Windows...'
  try {
    $list = Invoke-RestMethod -UseBasicParsing -Uri "$Server/api/v1/downloads"
  } catch {
    Write-Host "Install failed: could not reach $Server" -ForegroundColor Red
    return
  }
  $file = $list.data.files |
    Where-Object { $_.platform -eq 'windows' -and $_.kind -eq 'exe' } |
    Select-Object -First 1
  if (-not $file) {
    Write-Host 'Install failed: no Windows download is published yet. Ask the owner.' -ForegroundColor Red
    return
  }

  $path = Join-Path $env:TEMP $file.name
  Write-Host "Downloading $($file.name)..."
  try {
    Invoke-WebRequest -UseBasicParsing -Uri "$Server/downloads/files/$($file.name)" -OutFile $path
  } catch {
    Write-Host 'Install failed: the download did not finish. Try again.' -ForegroundColor Red
    return
  }
  $hash = (Get-FileHash -Algorithm SHA256 -Path $path).Hash.ToLowerInvariant()
  if ($hash -ne $file.sha256) {
    Remove-Item -Force $path
    Write-Host 'Install failed: the download is damaged (checksum differs). Try again.' -ForegroundColor Red
    return
  }

  Write-Host 'Installing (this takes a few seconds)...'
  # /S = silent, per-user; --force-run starts the agent when the install is done.
  $proc = Start-Process -FilePath $path -ArgumentList '/S', '--force-run' -Wait -PassThru
  Remove-Item -Force $path -ErrorAction SilentlyContinue
  if ($proc.ExitCode -ne 0) {
    Write-Host "Install failed (installer exit code $($proc.ExitCode))." -ForegroundColor Red
    return
  }
  Write-Host 'Done. The Leaders Key Agent is starting; look for its icon next to the clock.' -ForegroundColor Green
}
