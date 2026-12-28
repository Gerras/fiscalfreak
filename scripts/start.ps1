[CmdletBinding()]
param([switch]$Background)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$python = Join-Path $root '.venv\Scripts\python.exe'
if (!(Test-Path -LiteralPath $python) -or !(Test-Path -LiteralPath (Join-Path $root 'frontend\dist\index.html'))) {
    throw 'Run scripts\setup.ps1 first.'
}
Push-Location -LiteralPath $root
try {
    $url = & $python -B -c "import settings;print('http://%s:%s/' % (settings.HOST, settings.PORT))"
    if ($LASTEXITCODE -ne 0) { throw 'Check your local configuration.' }
    Write-Host "FiscalFreak dashboard $url"
    if ($Background) {
        Start-Process -FilePath (Join-Path $root '.venv\Scripts\pythonw.exe') -ArgumentList '-B','serve_dashboard.py' -WorkingDirectory $root -WindowStyle Hidden
    } else {
        & $python -B serve_dashboard.py
        if ($LASTEXITCODE -ne 0) { throw 'The dashboard could not start.' }
    }
} finally { Pop-Location }
