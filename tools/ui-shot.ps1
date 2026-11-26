# Builds the desktop app (dev build in apps/desktop/out) and takes an off-screen screenshot with SIM_AUTOTEST.
# Serialized with a lock file so parallel workers do not overwrite each other's build.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File tools/ui-shot.ps1 -Out C:\...\shot.png [-ScriptFile steps.js] [-Delay 2500]
param(
    [Parameter(Mandatory = $true)][string]$Out,
    [string]$ScriptFile = '',
    [int]$Delay = 2500
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$desktop = Join-Path $root 'apps\desktop'
$lockPath = Join-Path $env:TEMP 'arduino-sim-ui-shot.lock'
$lock = $null
$deadline = (Get-Date).AddMinutes(15)
while (-not $lock) {
    try {
        $lock = [IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None')
    } catch {
        if ((Get-Date) -gt $deadline) { throw 'ui-shot: lock wait timed out' }
        Start-Sleep -Milliseconds 700
    }
}
try {
    Push-Location $desktop
    $log = Join-Path $env:TEMP ("ui-shot-build-{0}.log" -f $PID)
    cmd /c "npx electron-vite build > `"$log`" 2>&1"
    if ($LASTEXITCODE -ne 0) {
        Get-Content $log -Tail 30
        throw 'ui-shot: electron-vite build failed'
    }
    $env:SIM_AUTOTEST = $Out
    $env:SIM_AUTOTEST_DELAY = "$Delay"
    if ($ScriptFile) { $env:SIM_AUTOTEST_SCRIPT = [IO.File]::ReadAllText($ScriptFile) } else { Remove-Item env:SIM_AUTOTEST_SCRIPT -ErrorAction SilentlyContinue }
    $runLog = Join-Path $env:TEMP ("ui-shot-run-{0}.log" -f $PID)
    cmd /c "npx electron . > `"$runLog`" 2>&1"
    Get-Content $runLog -Encoding UTF8 | Select-String 'autotest\]|Error|error' | Select-Object -First 20 | ForEach-Object { $_.Line }
} finally {
    Remove-Item env:SIM_AUTOTEST, env:SIM_AUTOTEST_SCRIPT, env:SIM_AUTOTEST_DELAY -ErrorAction SilentlyContinue
    Pop-Location
    $lock.Close()
}
