# Espressif QEMU'yu Windows'ta (MSYS2 UCRT64) kaynaktan derler ve tools/qemu-esp32-custom/ altina toplar.
# Idempotent: her adim yapilmissa atlanir. Kullanim (PowerShell 5.1):
#   powershell -ExecutionPolicy Bypass -File tools\build-qemu.ps1 [-Tag esp-develop-9.2.2-20261109] [-Reconfigure] [-SkipTest]
param(
    [string]$Tag = 'esp-develop-9.2.2-20261109',
    [string]$Msys = 'C:\msys64',
    [string]$SrcDir = 'C:\sim-build\qemu',
    [switch]$Reconfigure,
    [switch]$SkipTest
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$outDir = Join-Path $PSScriptRoot 'qemu-esp32-custom'
$bash = Join-Path $Msys 'usr\bin\bash.exe'
$stepsDir = 'C:\sim-build\steps'
$packages = @(
    'mingw-w64-ucrt-x86_64-toolchain', 'mingw-w64-ucrt-x86_64-glib2', 'mingw-w64-ucrt-x86_64-pixman',
    'mingw-w64-ucrt-x86_64-meson', 'mingw-w64-ucrt-x86_64-ninja', 'mingw-w64-ucrt-x86_64-python',
    'mingw-w64-ucrt-x86_64-pkgconf', 'mingw-w64-ucrt-x86_64-libgcrypt', 'mingw-w64-ucrt-x86_64-libslirp',
    'mingw-w64-ucrt-x86_64-libiconv', 'mingw-w64-ucrt-x86_64-gettext-runtime',
    'git', 'make', 'bison', 'flex', 'diffutils', 'sed', 'grep'
)

function Write-Step([string]$msg) { Write-Host "==> $msg" -ForegroundColor Cyan }

# Bash betigini (LF, BOM'suz) yazip UCRT64 ortaminda calistirir; basarisizsa durur.
function Invoke-Msys([string]$name, [string]$script, [switch]$IgnoreExit) {
    New-Item -ItemType Directory -Force $stepsDir | Out-Null
    $file = Join-Path $stepsDir "$name.sh"
    [IO.File]::WriteAllText($file, ($script -replace "`r`n", "`n"), (New-Object Text.UTF8Encoding($false)))
    $env:MSYSTEM = 'UCRT64'
    $env:CHERE_INVOKING = '1'
    $env:LC_ALL = 'C'
    $unixPath = '/c/' + ($file.Substring(3) -replace '\\', '/')
    & $bash -lc "bash '$unixPath'"
    if ($LASTEXITCODE -ne 0 -and -not $IgnoreExit) { throw "Adim basarisiz: $name (cikis $LASTEXITCODE)" }
}

# 1) MSYS2
if (-not (Test-Path $bash)) {
    Write-Step 'MSYS2 kuruluyor'
    $installer = Join-Path $env:TEMP 'msys2-x86_64-latest.exe'
    Invoke-WebRequest 'https://github.com/msys2/msys2-installer/releases/latest/download/msys2-x86_64-latest.exe' -OutFile $installer
    & $installer in --confirm-command --accept-messages --root ($Msys -replace '\\', '/')
    if (-not (Test-Path $bash)) { throw 'MSYS2 kurulumu basarisiz' }
}

# 2) Sistem guncellemesi (cekirdek guncellemesi kabugu kapatabilir, bu yuzden iki tur) ve paketler
$stamp = Join-Path $stepsDir 'packages.ok'
if (-not (Test-Path $stamp)) {
    Write-Step 'pacman guncelleme + paketler'
    Remove-Item (Join-Path $Msys 'var\lib\pacman\db.lck') -ErrorAction SilentlyContinue
    Invoke-Msys 'update1' 'pacman -Syu --noconfirm < /dev/null' -IgnoreExit
    Invoke-Msys 'update2' 'pacman -Syu --noconfirm < /dev/null'
    Invoke-Msys 'install' ("pacman -S --needed --noconfirm " + ($packages -join ' ') + ' < /dev/null')
    # Yarim kalmis guncellemeden sonra libgcc DLL'i eksik kalabiliyor (python calismaz)
    Invoke-Msys 'repair' "[ -f /ucrt64/bin/libgcc_s_seh-1.dll ] || pacman -S --noconfirm --overwrite '*' mingw-w64-ucrt-x86_64-libgcc < /dev/null"
    New-Item -ItemType Directory -Force $stepsDir | Out-Null
    Set-Content $stamp (Get-Date -Format s)
}

# 3) Kaynak (OneDrive disinda)
Write-Step "Kaynak: $Tag"
if (-not (Test-Path (Join-Path $SrcDir '.git'))) {
    New-Item -ItemType Directory -Force (Split-Path $SrcDir) | Out-Null
    git clone --depth 1 --branch $Tag https://github.com/espressif/qemu $SrcDir
    if ($LASTEXITCODE -ne 0) { throw 'git clone basarisiz' }
} else {
    $head = (git -C $SrcDir describe --tags --exact-match 2>$null)
    if ($head -ne $Tag) {
        git -C $SrcDir fetch --depth 1 origin "refs/tags/${Tag}:refs/tags/$Tag"
        git -C $SrcDir checkout --force $Tag
        if ($LASTEXITCODE -ne 0) { throw 'git checkout basarisiz' }
        $Reconfigure = $true
    }
}
$commit = git -C $SrcDir rev-parse HEAD
Write-Host "Commit: $commit"

# 3b) Simulator yamalari (GPIO kopru cihazi); zaten uygulanmissa atlanir
foreach ($patch in Get-ChildItem (Join-Path $PSScriptRoot 'qemu-patches\*.patch') | Sort-Object Name) {
    git -C $SrcDir apply --reverse --check $patch.FullName 2>$null
    if ($LASTEXITCODE -eq 0) { Write-Host "Yama zaten uygulanmis: $($patch.Name)"; continue }
    git -C $SrcDir apply --whitespace=nowarn $patch.FullName
    if ($LASTEXITCODE -ne 0) { throw "Yama uygulanamadi: $($patch.Name)" }
    Write-Host "Yama uygulandi: $($patch.Name)"
}

# 4) Configure + derleme (Espressif CI configure-win.sh tarifi; UCRT64 + statik baglama)
$srcUnix = '/c/' + ($SrcDir.Substring(3) -replace '\\', '/')
$install = "$srcUnix/install/qemu"
$buildScript = @"
set -eo pipefail
cd '$srcUnix'
if [ ! -f build/build.ninja ] || [ '$([int]$Reconfigure.IsPresent)' = 1 ]; then
  rm -rf build
  ./configure \
    --cc=gcc --cxx=g++ --bindir=bin --datadir=share/qemu \
    --enable-gcrypt --enable-slirp --enable-pixman --enable-stack-protector \
    --disable-werror --disable-docs --disable-capstone --disable-sdl --disable-gtk \
    --prefix='$install' --static \
    --target-list=xtensa-softmmu,riscv32-softmmu \
    --with-pkgversion='$Tag' --with-suffix='' --without-default-features \
    || { cat build/meson-logs/meson-log.txt | tail -60; false; }
  # CI duzeltmesi: libgcrypt pkg-config'i statik baglamada .dll.a ve unix yolu veriyor
  MSYS_BASE=`$(cygpath -w / | sed 's/\\/\//g')
  MSYS_BASE=`${MSYS_BASE/:/\`$:}
  sed -i -E "s|[^ ]*/ucrt64/lib/libintl\.dll\.a|`${MSYS_BASE}/ucrt64/lib/libintl.a|g; s|[^ ]*/ucrt64/lib/libiconv\.dll\.a|`${MSYS_BASE}/ucrt64/lib/libiconv.a|g" build/build.ninja
fi
ninja -C build install
"@
Write-Step 'configure + ninja'
$t0 = Get-Date
Invoke-Msys 'build' $buildScript
Write-Host ("Derleme suresi: {0:N1} dk" -f ((Get-Date) - $t0).TotalMinutes)

# 5) Toplama: bin + share (+ gerekirse DLL'ler)
Write-Step "Toplama: $outDir"
$inst = Join-Path $SrcDir 'install\qemu'
New-Item -ItemType Directory -Force (Join-Path $outDir 'bin'), (Join-Path $outDir 'share\qemu') | Out-Null
Copy-Item (Join-Path $inst 'bin\qemu-system-*.exe') (Join-Path $outDir 'bin') -Force
Copy-Item (Join-Path $inst 'share\qemu\*') (Join-Path $outDir 'share\qemu') -Recurse -Force
$dllScript = @"
set -eo pipefail
cd '/c/$((Join-Path $outDir 'bin').Substring(3) -replace '\\', '/')'
for exe in qemu-system-*.exe; do
  ldd "`$exe" | { grep -i '/ucrt64/' || true; } | awk '{print `$3}'
done | sort -u | while read -r dll; do cp -v "`$dll" .; done
"@
Invoke-Msys 'dlls' $dllScript
# Isaret: packages/mcu-esp32 bu dosyayi gorunce GPIO koprusunu (BRIDGE_VERSION) kullanir
[IO.File]::WriteAllText((Join-Path $outDir 'sim-bridge.txt'), '1', (New-Object Text.UTF8Encoding($false)))

# 6) Test: MSYS2 PATH'i olmadan, temiz ortamla
if (-not $SkipTest) {
    Write-Step 'Test'
    $cleanPath = "$env:SystemRoot\System32;$env:SystemRoot"
    $xt = Join-Path $outDir 'bin\qemu-system-xtensa.exe'
    $rv = Join-Path $outDir 'bin\qemu-system-riscv32.exe'
    $savedPath = $env:PATH
    $env:PATH = $cleanPath
    try {
        $m1 = (& $xt -machine help) -match 'esp32\b'
        $m2 = (& $rv -machine help) -match 'esp32c3'
        if (-not $m1 -or -not $m2) { throw 'machine help esp32/esp32c3 gostermiyor' }
        $cases = @(
            @{ Machine = 'esp32'; Exe = $xt; Image = 'build_esp32\sk_esp32.ino.merged.bin' },
            @{ Machine = 'esp32c3'; Exe = $rv; Image = 'build_c3\sk_c3.ino.merged.bin' }
        )
        foreach ($c in $cases) {
            $flash = Join-Path $PSScriptRoot "esp32-spike\$($c.Image)"
            if (-not (Test-Path $flash)) { Write-Warning "$($c.Image) yok; $($c.Machine) Serial testi atlandi"; continue }
            $log = Join-Path $env:TEMP "qemu-custom-$($c.Machine).log"
            $p = Start-Process $c.Exe -ArgumentList '-nographic', '-machine', $c.Machine, '-drive', "file=$flash,if=mtd,format=raw,snapshot=on" `
                -RedirectStandardOutput $log -NoNewWindow -PassThru
            Start-Sleep -Seconds 12
            if (-not $p.HasExited) { $p.Kill() }
            $out = Get-Content $log -Raw
            if ($out -notmatch 't=\d+') { throw "$($c.Machine): Serial ciktisi (t=...) gelmedi" }
            Write-Host "$($c.Machine) Serial OK"
        }
        Write-Host 'Test OK' -ForegroundColor Green
    } finally {
        $env:PATH = $savedPath
    }
}
