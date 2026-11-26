# Downloads arduino-cli into tools/arduino-cli/ (not tracked in git).
# Usage (PowerShell 5.1): powershell -ExecutionPolicy Bypass -File tools\fetch-arduino-cli.ps1 [-Version 1.6.0]
param([string]$Version = '1.6.0')
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$dest = Join-Path $PSScriptRoot 'arduino-cli'
$exe = Join-Path $dest 'arduino-cli.exe'
if (Test-Path $exe) {
    Write-Host "Already present: $exe"
    & $exe version
    return
}
New-Item -ItemType Directory -Force $dest | Out-Null
$zip = Join-Path $env:TEMP "arduino-cli_$Version.zip"
$url = "https://github.com/arduino/arduino-cli/releases/download/v$Version/arduino-cli_${Version}_Windows_64bit.zip"
Write-Host "Downloading $url"
Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing
Expand-Archive -Path $zip -DestinationPath $dest -Force
Remove-Item $zip
& $exe version
