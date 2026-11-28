param(
  [string]$TaskName = "SatisfyLoopHourlyUpload",
  [string]$Url = "http://localhost:5173",
  [string]$Browser = ""
)

$ErrorActionPreference = "Stop"

if (-not $Browser) {
  $Browser = (Get-Command msedge.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1)
  if (-not $Browser) { $Browser = (Get-Command chrome.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1) }
  if (-not $Browser) { $Browser = "cmd.exe" }
}

$actionArgs = if ($Browser -like "*cmd.exe") { "/c start `"$Url`"" } else { "`"$Url`"" }
$action = New-ScheduledTaskAction -Execute $Browser -Argument $actionArgs
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Hours 1)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopOnIdleEnd -AllowStartIfOnBatteries
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Description "Open SatisfyLoop hourly for auto upload mode" -Force | Out-Null
Write-Host "Registered task '$TaskName'. It opens $Url every hour. Keep SatisfyLoop auto-hourly mode enabled in the app."