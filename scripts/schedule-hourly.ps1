param(
  [string]$TaskName = "SatisfyLoopHourlyUpload",
  [string]$Url = "https://btechguyindia.github.io/satisfyloop/?autohourly=1",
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

# Daily hourly repetition. Start 5 minutes from now, then repeat every hour indefinitely.
$start = (Get-Date).AddMinutes(5)
$trigger = New-ScheduledTaskTrigger -Once -At $start -RepetitionInterval (New-TimeSpan -Hours 1) -RepetitionDuration (New-TimeSpan -Days 3650)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopOnIdleEnd -AllowStartIfOnBatteries -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Description "Open SatisfyLoop hourly for unattended auto upload (1 short/hour, 24/day max)" -Force | Out-Null
Write-Host "Registered task '$TaskName'. It opens $Url every hour; the app resumes its saved hourly job automatically."
