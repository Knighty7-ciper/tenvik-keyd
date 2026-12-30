# Installs the Tenvik LAN router gateway as an always-on Windows service
# (a SYSTEM Scheduled Task at startup with automatic restart and no time limit).
#
# Usage (elevated PowerShell):
#   powershell -NoProfile -ExecutionPolicy Bypass -File install-windows-service.ps1 `
#     -BinaryPath C:\path\to\tenvik-router-gateway.exe `
#     -EnvFile C:\path\to\gateway.env
#
# The env file must contain non-empty KEY=VALUE lines, including:
#   TENVIK_ROUTER_GATEWAY_TOKEN=...
#   TENVIK_COLLECTOR_PLATFORM_URL=https://your-platform.example
#   TENVIK_COLLECTOR_TOKEN=...
#   TENVIK_COLLECTOR_POLL_SECONDS=5
#
# The env file is copied to the install directory and readable only by SYSTEM
# and Administrators. The wrapper restarts the gateway five seconds after any
# exit, and the scheduled task restarts the wrapper if it ever stops.

param(
  [Parameter(Mandatory = $true)][string]$BinaryPath,
  [Parameter(Mandatory = $true)][string]$EnvFile,
  [string]$InstallDir = "$env:ProgramData\Tenvik\router-gateway",
  [string]$TaskName = "TenvikRouterGateway"
)

$ErrorActionPreference = "Stop"

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw "Run this installer from an elevated PowerShell window (Administrator)."
}

if (-not (Test-Path -LiteralPath $BinaryPath -PathType Leaf)) {
  throw "Gateway binary not found: $BinaryPath"
}
if (-not (Test-Path -LiteralPath $EnvFile -PathType Leaf)) {
  throw "Env file not found: $EnvFile"
}

$envLines = Get-Content -LiteralPath $EnvFile |
  Where-Object { $_.Trim().Length -gt 0 -and -not $_.TrimStart().StartsWith("#") }
foreach ($required in @("TENVIK_ROUTER_GATEWAY_TOKEN", "TENVIK_COLLECTOR_PLATFORM_URL", "TENVIK_COLLECTOR_TOKEN")) {
  if (-not ($envLines | Where-Object { $_ -match "^$required=" })) {
    throw "Env file is missing $required"
  }
}

New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
$existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($existing) {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 1
}
Get-CimInstance Win32_Process -Filter "Name = 'tenvik-router-gateway.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($InstallDir, [StringComparison]::OrdinalIgnoreCase) } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 500

$targetExe = Join-Path $InstallDir "tenvik-router-gateway.exe"
$targetEnv = Join-Path $InstallDir "gateway.env"
$wrapper = Join-Path $InstallDir "run-gateway.cmd"
$log = Join-Path $InstallDir "gateway.log"

Copy-Item -LiteralPath $BinaryPath -Destination $targetExe -Force
Copy-Item -LiteralPath $EnvFile -Destination $targetEnv -Force

$icacls = @(
  "$targetEnv", "/inheritance:r",
  "/grant:r", "*S-1-5-18:(F)",
  "/grant:r", "*S-1-5-32-544:(F)"
)
& icacls.exe @icacls | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Could not restrict permissions on $targetEnv" }

$wrapperContent = @"
@echo off
setlocal
for /f "usebackq tokens=1,* delims==" %%A in ("%~dp0gateway.env") do set "%%A=%%B"
:loop
"%~dp0tenvik-router-gateway.exe" >> "%~dp0gateway.log" 2>&1
timeout /t 5 /nobreak >nul
goto loop
"@
Set-Content -LiteralPath $wrapper -Value $wrapperContent -Encoding ASCII

$action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c `"$wrapper`"" -WorkingDirectory $InstallDir
$trigger = New-ScheduledTaskTrigger -AtStartup
$taskPrincipal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -MultipleInstances IgnoreNew `
  -RestartCount 999 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -ExecutionTimeLimit (New-TimeSpan -Seconds 0)

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $taskPrincipal -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName
Start-Sleep -Seconds 4

$task = Get-ScheduledTask -TaskName $TaskName
$info = Get-ScheduledTaskInfo -TaskName $TaskName
Write-Output "Task: $TaskName"
Write-Output "State: $($task.State)"
Write-Output "Last task result: $($info.LastTaskResult)"
Write-Output "Binary: $targetExe"
Write-Output "Log: $log"
if (Test-Path -LiteralPath $log) {
  Write-Output "--- recent log ---"
  Get-Content -LiteralPath $log -Tail 12
}
