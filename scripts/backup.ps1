[CmdletBinding()]
param([string]$Destination)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$python = Join-Path $root '.venv\Scripts\python.exe'
$arguments = @('-B', (Join-Path $root 'portable_backup.py'))
if ($Destination) { $arguments += $Destination }
& $python @arguments
if ($LASTEXITCODE -ne 0) { throw 'Portable backup failed.' }
