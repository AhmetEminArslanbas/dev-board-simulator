# Copies the installed arduino:avr core (with its tools and the board index) from the local arduino-cli data dir into
# tools/arduino-seed, which electron-builder bundles as resources/arduino-seed. A fresh install then compiles
# Uno/Nano/Mega sketches offline; other cores (rp2040, esp32) are still downloaded on first use.
$ErrorActionPreference = 'Stop'
$src = Join-Path $env:LOCALAPPDATA 'arduino-sim\data'
$dst = Join-Path $PSScriptRoot 'arduino-seed\data'
if (-not (Test-Path (Join-Path $src 'packages\arduino\hardware\avr'))) {
    throw "arduino:avr is not installed in $src (compile an Uno sketch once, or run arduino-cli core install arduino:avr)."
}
if (Test-Path $dst) { Remove-Item -Recurse -Force $dst }
New-Item -ItemType Directory -Force (Join-Path $dst 'packages') | Out-Null
foreach ($file in 'package_index.json', 'package_index.json.sig') {
    Copy-Item (Join-Path $src $file) $dst
}
foreach ($dir in 'packages\arduino', 'packages\builtin') {
    Copy-Item -Recurse (Join-Path $src $dir) (Join-Path $dst $dir)
}
$size = (Get-ChildItem $dst -Recurse -File | Measure-Object Length -Sum).Sum / 1MB
Write-Host ("arduino-seed staged: {0:N0} MB" -f $size)
