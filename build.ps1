# Builds dist\DownloadSorter.exe (single file, no console) with PyInstaller, via uv.
# Usage:  .\build.ps1            (runs tests first)
#         .\build.ps1 -SkipTests
param([switch]$SkipTests)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

uv sync
if (-not $SkipTests) {
    uv run pytest -q
    if ($LASTEXITCODE -ne 0) { throw "tests failed; not building" }
}

New-Item -ItemType Directory -Force build | Out-Null
uv run python -c "from pathlib import Path; from download_sorter.icon import save_icon_files; save_icon_files(Path('build'))"

uv run pyinstaller --noconfirm --clean --onefile --noconsole `
    --name DownloadSorter `
    --icon build\icon.ico `
    --paths src `
    --collect-data customtkinter `
    --collect-submodules winrt `
    --collect-submodules windows_toasts `
    --hidden-import pystray._win32 `
    --exclude-module pytest `
    packaging\launcher.py
if ($LASTEXITCODE -ne 0) { throw "PyInstaller failed" }

$exe = Get-Item dist\DownloadSorter.exe
"Built {0} ({1:N1} MB)" -f $exe.FullName, ($exe.Length / 1MB)
