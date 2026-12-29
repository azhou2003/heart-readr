param(
    [string]$OutputDirectory = "$PSScriptRoot/../dist-release"
)

$ErrorActionPreference = "Stop"
$PSNativeCommandUseErrorActionPreference = $true

if ([System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne "X64" -or
    -not $IsWindows) {
    throw "Build this setup with PowerShell 7 on Windows x64."
}

$repo = (Resolve-Path "$PSScriptRoot/..").Path
$output = (New-Item -Path $OutputDirectory -ItemType Directory -Force).FullName
# NSIS still needs source paths below its Windows path-length limit.
$stage = (New-Item -Path (Join-Path ([IO.Path]::GetTempPath()) ([IO.Path]::GetRandomFileName())) -ItemType Directory).FullName
Push-Location $repo
try {
    $version = (Get-Content src-tauri/tauri.conf.json -Raw | ConvertFrom-Json).version
    $setup = Join-Path $output "HeartReadr-$version-windows-x64-setup.exe"
    if (Test-Path $setup) {
        throw "Move the existing $setup before rebuilding."
    }

    $archive = Join-Path $stage "python.tar.gz"
    $distribution = "cpython-3.13.18%2B20261215-x86_64-pc-windows-msvc-install_only_stripped.tar.gz"
    Invoke-WebRequest "https://github.com/astral-sh/python-build-standalone/releases/download/20261215/$distribution" -OutFile $archive
    if ((Get-FileHash $archive -Algorithm SHA256).Hash -ne "8eeb270d51cc9cd544cb6c314719f170b251859b61016ec7915494d016ef5932") {
        throw "The Python archive did not match its expected SHA-256."
    }

    $runtime = (New-Item -Path "$stage/Runtime" -ItemType Directory).FullName
    tar.exe -xf $archive -C $runtime
    & "$runtime/python/python.exe" -m pip install --disable-pip-version-check --no-compile -r worker/requirements-paddle.txt
    New-Item -Path "$runtime/worker" -ItemType Directory | Out-Null
    Copy-Item worker/jobs.py, worker/main.py, worker/ocr.py, worker/tracking.py -Destination "$runtime/worker"
    Copy-Item LICENSE -Destination "$runtime/HeartReadr-LICENSE.txt"

    $windows = @{
        nsis = @{ installMode = "currentUser" }
        webviewInstallMode = @{ type = "embedBootstrapper" }
    }
    if ($env:HEARTREADR_WINDOWS_SIGN_COMMAND) {
        $windows.signCommand = $env:HEARTREADR_WINDOWS_SIGN_COMMAND
    }
    $config = @{
        bundle = @{
            active = $true
            resources = @{ $runtime = "Runtime" }
            windows = $windows
        }
    }
    $configPath = Join-Path $stage "tauri.conf.json"
    $config | ConvertTo-Json -Depth 8 | Set-Content -Path $configPath -Encoding utf8

    npm.cmd run tauri build -- --target x86_64-pc-windows-msvc --bundles nsis --features packaged --config $configPath
    $target = if ($env:CARGO_TARGET_DIR) { $env:CARGO_TARGET_DIR } else { "$repo/src-tauri/target" }
    $generated = Join-Path $target "x86_64-pc-windows-msvc/release/bundle/nsis/HeartReadr_${version}_x64-setup.exe"
    Move-Item $generated -Destination $setup
    Get-FileHash $setup -Algorithm SHA256
} finally {
    Pop-Location
    Remove-Item -LiteralPath $stage -Recurse -Force
}
