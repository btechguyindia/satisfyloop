param(
  [string]$TaskName = "SatisfyLoopServerUpload",
  [ValidateRange(1, 23)]
  [int]$StartHour = 6,
  [ValidateRange(0, 59)]
  [int]$StartMinute = 0
)

$ErrorActionPreference = "Stop"

$projectDir = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1)
if (-not $node) { throw "node.exe was not found on PATH." }

$daemon = Join-Path $PSScriptRoot "server-upload-daemon.mjs"
if (-not (Test-Path $daemon)) { throw "Daemon script not found: $daemon" }

# The daemon itself owns the daily schedule (default 06:00, then one upload every
# 30 minutes). This task just keeps it running whenever the Windows user logs on.
$arguments = "`"$daemon`" run --start-at $([string]::Format('{0:00}:{1:00}', $StartHour, $StartMinute))"
$action = New-ScheduledTaskAction -Execute $node -Argument $arguments -WorkingDirectory $projectDir
$trigger = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet `
  -StartWhenAvailable `
  -RestartCount 3 `
  -RestartInterval (New-TimeSpan -Minutes 2) `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal `
  -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) `
  -LogonType Interactive `
  -RunLevel Limited

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $action `
  -Trigger $trigger `
  -Settings $settings `
  -Principal $principal `
  -Description "SatisfyLoop server-side Shorts uploader: validates auth daily, uploads one existing Short every 30 minutes." `
  -Force | Out-Null

Write-Host "Registered '$TaskName'. It starts at logon and runs $daemon continuously."
Write-Host "The Windows user must be signed in and the PC awake for uploads to continue."
Write-Host "Configure auth first: npm run server-upload -- login"
