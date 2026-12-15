[CmdletBinding()]
param(
    [switch]$Dev,
    [switch]$Build,
    [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Venv = Join-Path $Root '.venv'
$Python = Join-Path $Venv 'Scripts\python.exe'
$RunDir = Join-Path $Root '.run'
$LogDir = Join-Path $Root 'logs'
$Frontend = Join-Path $Root 'frontend'
$Backend = Join-Path $Root 'backend'
$Agent = Join-Path $Root 'desktop-agent'

New-Item -ItemType Directory -Force -Path $RunDir, $LogDir | Out-Null

function Test-LocalPort {
    param([int]$Port)
    try {
        $client = New-Object System.Net.Sockets.TcpClient
        $client.Connect('127.0.0.1', $Port)
        $client.Close()
        return $true
    } catch {
        return $false
    }
}

function Wait-Endpoint {
    param([string]$Url, [int]$Seconds = 45)
    $deadline = (Get-Date).AddSeconds($Seconds)
    while ((Get-Date) -lt $deadline) {
        try {
            $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2
            if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 500) {
                return $true
            }
        } catch {
            # The service is still starting.
        }
        Start-Sleep -Milliseconds 500
    }
    return $false
}

function Start-NexusProcess {
    param(
        [string]$Name,
        [string]$FilePath,
        [string[]]$Arguments,
        [string]$WorkingDirectory
    )
    $stdout = Join-Path $LogDir "$Name.log"
    $stderr = Join-Path $LogDir "$Name.err.log"
    $process = Start-Process -FilePath $FilePath -ArgumentList $Arguments -WorkingDirectory $WorkingDirectory `
        -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
    Set-Content -Path (Join-Path $RunDir "$Name.pid") -Value $process.Id -Encoding ascii
    Write-Host "Started $Name (PID $($process.Id))"
    return $process
}

Write-Host ''
Write-Host 'NEXUS // LOCAL STARTUP' -ForegroundColor Green
Write-Host "Root: $Root"
Write-Host ''

if (-not (Test-Path $Python)) {
    Write-Host 'Creating Python virtual environment...'
    $pythonCommand = Get-Command python -ErrorAction SilentlyContinue
    if (-not $pythonCommand) {
        throw 'Python was not found. Install Python 3.11 or newer and add it to PATH.'
    }
    & python -m venv $Venv
    if ($LASTEXITCODE -ne 0) {
        throw 'Could not create the Python virtual environment.'
    }
    & $Python -m pip install --upgrade pip
    & $Python -m pip install -r (Join-Path $Root 'requirements.txt')
    if ($LASTEXITCODE -ne 0) {
        throw 'Could not install Python requirements.'
    }
}

if (-not (Test-Path (Join-Path $Frontend 'node_modules'))) {
    Write-Host 'Installing frontend packages...'
    Push-Location $Frontend
    try {
        & npm install
        if ($LASTEXITCODE -ne 0) {
            throw 'npm install failed.'
        }
    } finally {
        Pop-Location
    }
}

$distIndex = Join-Path $Frontend 'dist\index.html'
if (-not $Dev -and ($Build -or -not (Test-Path $distIndex))) {
    Write-Host 'Building frontend...'
    Push-Location $Frontend
    try {
        & npm run build
        if ($LASTEXITCODE -ne 0) {
            throw 'Frontend build failed.'
        }
    } finally {
        Pop-Location
    }
}

if (-not (Test-LocalPort 8765)) {
    Start-NexusProcess -Name 'agent' -FilePath $Python -Arguments @('main.py') -WorkingDirectory $Agent | Out-Null
} else {
    Write-Host 'Desktop Agent is already running on port 8765.'
}

if (-not (Test-LocalPort 8000)) {
    Start-NexusProcess -Name 'backend' -FilePath $Python -Arguments @('main.py') -WorkingDirectory $Backend | Out-Null
} else {
    Write-Host 'Backend is already running on port 8000.'
}

if (-not (Wait-Endpoint 'http://127.0.0.1:8765/health' 60)) {
    Write-Host 'The Desktop Agent did not answer. Last log lines:' -ForegroundColor Yellow
    if (Test-Path (Join-Path $LogDir 'agent.err.log')) {
        Get-Content (Join-Path $LogDir 'agent.err.log') -Tail 20
    }
    if (Test-Path (Join-Path $LogDir 'agent.log')) {
        Get-Content (Join-Path $LogDir 'agent.log') -Tail 20
    }
    throw 'Desktop Agent startup failed.'
}

if (-not (Wait-Endpoint 'http://127.0.0.1:8000/api/health' 60)) {
    Write-Host 'The backend did not answer. Last log lines:' -ForegroundColor Yellow
    if (Test-Path (Join-Path $LogDir 'backend.err.log')) {
        Get-Content (Join-Path $LogDir 'backend.err.log') -Tail 20
    }
    if (Test-Path (Join-Path $LogDir 'backend.log')) {
        Get-Content (Join-Path $LogDir 'backend.log') -Tail 20
    }
    throw 'Backend startup failed.'
}

$url = 'http://127.0.0.1:8000'
if ($Dev) {
    if (-not (Test-LocalPort 5173)) {
        Start-NexusProcess -Name 'frontend' -FilePath 'cmd.exe' -Arguments @('/c', 'npm run dev') -WorkingDirectory $Frontend | Out-Null
    } else {
        Write-Host 'Vite is already running on port 5173.'
    }
    if (-not (Wait-Endpoint 'http://127.0.0.1:5173' 45)) {
        Write-Host 'Vite did not answer. Last log lines:' -ForegroundColor Yellow
        if (Test-Path (Join-Path $LogDir 'frontend.err.log')) {
            Get-Content (Join-Path $LogDir 'frontend.err.log') -Tail 20
        }
        throw 'Frontend development server startup failed.'
    }
    $url = 'http://127.0.0.1:5173'
}

Write-Host ''
Write-Host 'NEXUS is ready.' -ForegroundColor Green
Write-Host "Open: $url"
Write-Host "Logs: $LogDir"
Write-Host 'Stop: .\scripts\stop-nexus.ps1'
Write-Host ''

if (-not $NoBrowser) {
    Start-Process $url
}
