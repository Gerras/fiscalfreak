[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$Backup)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$python = Join-Path $root '.venv\Scripts\python.exe'
& $python -B (Join-Path $root 'finance_db.py') restore (Resolve-Path -LiteralPath $Backup).Path
if ($LASTEXITCODE -ne 0) { throw 'Restore failed.' }
