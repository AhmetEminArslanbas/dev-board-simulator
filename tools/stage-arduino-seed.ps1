# Copies the installed arduino:avr core (with its tools and the board index) from the local arduino-cli data dir into
# tools/arduino-seed, which electron-builder bundles as resources/arduino-seed. A fresh install then compiles
# Uno/Nano/Mega sketches offline; other cores (rp2040, esp32) are still downloaded on first use. The installed user
# libraries are staged too (minus unused/huge ones) so sketches using them need no library download either.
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
$libSrc = Join-Path $env:LOCALAPPDATA 'arduino-sim\user\libraries'
$libDst = Join-Path $PSScriptRoot 'arduino-seed\user\libraries'
$skipLibs = 'FastLED', 'AX-12A', 'BlueRobotics_MS5837_Library', 'Bolder_Flight_Systems_SBUS', 'QTRSensors', 'TFLI2C', 'Arduino-HMC5883L-dev'
if (Test-Path $libDst) { Remove-Item -Recurse -Force $libDst }
New-Item -ItemType Directory -Force $libDst | Out-Null
if (Test-Path $libSrc) {
    Get-ChildItem $libSrc -Directory | Where-Object { $skipLibs -notcontains $_.Name -and $_.Name -notlike '*-master' } |
        ForEach-Object { Copy-Item -Recurse $_.FullName (Join-Path $libDst $_.Name) }
}
$dst = Join-Path $PSScriptRoot 'arduino-seed'
$size = (Get-ChildItem $dst -Recurse -File | Measure-Object Length -Sum).Sum / 1MB
Write-Host ("arduino-seed staged: {0:N0} MB" -f $size)
