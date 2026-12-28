[CmdletBinding(DefaultParameterSetName='Empty')]
param(
    [Parameter(ParameterSetName='Demo')][switch]$Demo,
    [Parameter(ParameterSetName='Restore', Mandatory=$true)][string]$RestoreFrom,
    [switch]$AtSignIn
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if ($RestoreFrom) { $RestoreFrom = (Resolve-Path -LiteralPath $RestoreFrom).Path }
Push-Location -LiteralPath $root
try {
    function Invoke-SetupStep([string]$Executable, [string[]]$Arguments) {
        & $Executable @Arguments
        if ($LASTEXITCODE -ne 0) { throw "Setup failed running $Executable $($Arguments -join ' ')" }
    }
    $python = Join-Path $root '.venv\Scripts\python.exe'
    if (!(Test-Path -LiteralPath $python)) {
        Invoke-SetupStep 'python' @('-m','venv','.venv')
    }
    Invoke-SetupStep $python @('-m','pip','install','--disable-pip-version-check','-r','requirements.txt')
    if (!(Test-Path -LiteralPath '.env')) { Copy-Item -LiteralPath '.env.example' -Destination '.env' }
    Push-Location -LiteralPath 'frontend'
    try {
        Invoke-SetupStep 'npm.cmd' @('ci','--no-audit','--no-fund')
        Invoke-SetupStep 'npm.cmd' @('run','build')
    } finally { Pop-Location }
    if (Test-Path -LiteralPath '.git') {
        Invoke-SetupStep 'git' @('config','--local','core.hooksPath','.githooks')
    }
    if ($RestoreFrom) {
        & (Join-Path $PSScriptRoot 'restore.ps1') -Backup $RestoreFrom
    } elseif ($Demo) {
        Invoke-SetupStep $python @('-B','finance_db.py','seed-demo')
    } else {
        Invoke-SetupStep $python @('-B','scripts/initialize.py')
    }
    if ($AtSignIn) {
        $link = Join-Path ([Environment]::GetFolderPath('Startup')) 'FiscalFreak.lnk'
        if (Test-Path -LiteralPath $link) { throw "Startup shortcut already exists at $link" }
        $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
        $shortcut.TargetPath = Join-Path $root '.venv\Scripts\pythonw.exe'
        $shortcut.Arguments = '-B "' + (Join-Path $root 'serve_dashboard.py') + '"'
        $shortcut.WorkingDirectory = $root
        $shortcut.WindowStyle = 7
        $shortcut.Save()
    }
    Write-Host 'FiscalFreak setup complete. Run .\scripts\start.ps1 to start the dashboard.'
} finally { Pop-Location }
