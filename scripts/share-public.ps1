<#
.SYNOPSIS
  Share this NEXUS install read-only through a Cloudflare quick tunnel.

.DESCRIPTION
  Starts the backend in public mode with a shared access key, then opens a
  Cloudflare quick tunnel and prints the public HTTPS link. Visitors must enter
  the key. Control, launcher, and settings calls are blocked for visitors.

.PARAMETER NoBackend
  Only start the tunnel. Use this when the backend already runs in public mode.
#>
param([switch]$NoBackend)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$python = Join-Path $root '.venv\Scripts\python.exe'
$backendDir = Join-Path $root 'backend'
$cloudflared = Join-Path $root 'tools\cloudflared.exe'
$keyFile = Join-Path $root '.nexus_access_key'
$logDir = Join-Path $root 'logs'
$backendLog = Join-Path $logDir 'nexus-public-backend.log'
$tunnelLog = Join-Path $logDir 'cloudflared.log'

if (-not (Test-Path $cloudflared)) {
    throw "Missing $cloudflared. Download cloudflared-windows-amd64.exe from https://github.com/cloudflare/cloudflared/releases and save it as tools/cloudflared.exe."
}
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir | Out-Null }

# Shared access key: keep the existing one, or create a new one.
if (Test-Path $keyFile) {
    $key = (Get-Content $keyFile -Raw).Trim()
} else {
    $key = $null
}
if (-not $key) {
    $key = [guid]::NewGuid().ToString('N')
    Set-Content -Path $keyFile -Value $key -NoNewline
}

$env:NEXUS_PUBLIC_MODE = '1'
$env:NEXUS_ACCESS_KEY = $key

function Get-PublicInfo {
    try {
        return Invoke-RestMethod -Uri 'http://127.0.0.1:8000/api/public-info' -TimeoutSec 3
    } catch {
        return $null
    }
}

if (-not $NoBackend) {
    $info = Get-PublicInfo
    if ($info -and -not $info.public) {
        throw "A backend is already running in local mode on port 8000. Stop it first (scripts\stop-nexus.ps1), then run this script again."
    }
    if (-not $info) {
        if (-not (Test-Path $python)) { throw "Missing virtual environment: $python. See README setup steps." }
        Write-Host 'Starting NEXUS backend in public read-only mode...'
        Start-Process -FilePath $python -ArgumentList 'main.py' -WorkingDirectory $backendDir `
            -WindowStyle Hidden -RedirectStandardOutput $backendLog -RedirectStandardError "$backendLog.err"
        $ready = $null
        for ($i = 0; $i -lt 40; $i++) {
            Start-Sleep -Seconds 1
            $ready = Get-PublicInfo
            if ($ready -and $ready.public) { break }
        }
        if (-not ($ready -and $ready.public)) {
            throw "The backend did not start in public mode. Check $backendLog and $backendLog.err."
        }
    }
}

Write-Host 'Opening the Cloudflare tunnel...'
if (Test-Path $tunnelLog) { Remove-Item $tunnelLog -Force }
$tunnel = Start-Process -FilePath $cloudflared `
    -ArgumentList 'tunnel', '--url', 'http://127.0.0.1:8000', '--no-autoupdate', '--logfile', $tunnelLog `
    -WindowStyle Hidden -PassThru

$url = $null
for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 1
    if (Test-Path $tunnelLog) {
        $hit = Select-String -Path $tunnelLog -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -AllMatches | Select-Object -First 1
        if ($hit) { $url = $hit.Matches[0].Value; break }
    }
    if ($tunnel.HasExited) { break }
}

if (-not $url) {
    throw "The tunnel did not return a public link. Check $tunnelLog."
}

Set-Content -Path (Join-Path $root '.nexus_public_url') -Value $url -NoNewline

Write-Host ''
Write-Host 'NEXUS is shared read-only.' -ForegroundColor Green
Write-Host "  Link     : $url"
Write-Host "  Key      : $key"
Write-Host "  Key file : $keyFile"
Write-Host ''
Write-Host 'Send the link and the key to the people who may view it.'
Write-Host 'Close the tunnel with: Get-Process cloudflared | Stop-Process'
