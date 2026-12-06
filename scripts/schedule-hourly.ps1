param(
  [string]$TaskName = "SatisfyLoopHourlyUpload",
  [string]$Url = "https://btechguyindia.github.io/satisfyloop/?autohourly=1",
  [string]$Browser = "",
  [string]$StartTime = "06:00",
  [ValidateRange(1, 23)]
  [int]$WindowHours = 12,
  [ValidateRange(5, 720)]
  [int]$IntervalMinutes = 30
)

$ErrorActionPreference = "Stop"

if (-not $Browser) {
  $Browser = (Get-Command msedge.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1)
  if (-not $Browser) { $Browser = (Get-Command chrome.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1) }
  if (-not $Browser) { $Browser = "cmd.exe" }
}

$startTimeOfDay = [TimeSpan]::ParseExact($StartTime, "hh\:mm", [Globalization.CultureInfo]::InvariantCulture)
$now = Get-Date
$start = $now.Date.Add($startTimeOfDay)
if ($start -le $now) { $start = $start.AddDays(1) }

$actionArgs = if ($Browser -like "*cmd.exe") { '/c start "" "{0}"' -f $Url } else { "`"$Url`"" }
$action = New-ScheduledTaskAction -Execute $Browser -Argument $actionArgs
$trigger = New-ScheduledTaskTrigger `
  -Once `
  -At $start `
  -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes) `
  -RepetitionDuration (New-TimeSpan -Hours $WindowHours)
$settings = New-ScheduledTaskSettingsSet `
  -StartWhenAvailable `
  -DontStopOnIdleEnd `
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
  -Description "Open SatisfyLoop every $IntervalMinutes minutes for $WindowHours hours for scheduled Shorts uploads" `
  -Force | Out-Null

$end = $start.AddHours($WindowHours)
Write-Host "Registered '$TaskName' for $($start.ToString('yyyy-MM-dd HH:mm')) through $($end.ToString('HH:mm')) local time, every $IntervalMinutes minutes."
Write-Host "The Windows user must be signed in, the PC awake, and YouTube OAuth authorized."
