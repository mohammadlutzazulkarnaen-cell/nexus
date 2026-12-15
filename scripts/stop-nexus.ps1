[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$RunDir = Join-Path $Root '.run'

Write-Host ''
Write-Host 'NEXUS // LOCAL SHUTDOWN' -ForegroundColor Green
Write-Host ''

$names = @('frontend', 'backend', 'agent')
$stopped = 0

foreach ($name in $names) {
    $pidFile = Join-Path $RunDir "$name.pid"
    if (-not (Test-Path $pidFile)) {
        continue
    }
    $processId = 0
    $raw = (Get-Content $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
    if (-not [int]::TryParse([string]$raw, [ref]$processId)) {
        Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
        continue
    }
    $process = Get-Process -Id $processId -ErrorAction SilentlyContinue
    if ($process) {
        & taskkill.exe /PID $processId /T /F 2>$null | Out-Null
        Write-Host "Stopped $name (PID $processId)"
        $stopped += 1
    } else {
        Write-Host "$name was not running (PID $processId)"
    }
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
}

if ($stopped -eq 0) {
    Write-Host 'No NEXUS processes were recorded as running.'
} else {
    Write-Host ''
    Write-Host 'NEXUS stopped.' -ForegroundColor Green
}
