<#
.SYNOPSIS
    Jarvis Desktop (Windows) - 3-second hot-sync for Python daemon & React web dist.
    Applies backend/frontend updates directly to the installed app without rebuilding Rust/NSIS.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\desktop\win\sync-win-hot.ps1
.EXAMPLE
    .\desktop\win\sync-win-hot.ps1 -BuildWeb
#>
[CmdletBinding()]
param(
    [string]$InstallDir = "",
    [switch]$BuildWeb,
    [switch]$NoLaunch
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[System.Net.WebRequest]::DefaultWebProxy = New-Object System.Net.WebProxy

function Say([string]$Msg) { Write-Host "[sync-win-hot] $Msg" -ForegroundColor Cyan }
function Die([string]$Msg) { Write-Host "[sync-win-hot] $Msg" -ForegroundColor Red; exit 1 }

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$DesktopDir = Split-Path -Parent $ScriptDir
$DaemonAppSrc = Join-Path $DesktopDir 'daemon\app'
$WebDir = Join-Path $DesktopDir 'web'
$WebDistSrc = Join-Path $WebDir 'dist'

if (-not (Test-Path $DaemonAppSrc)) { Die "Missing source: $DaemonAppSrc" }

# 1. Resolve installed location
if (-not $InstallDir) {
    $regPaths = @(
        'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
        'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
    )
    $entry = Get-ItemProperty $regPaths -ErrorAction SilentlyContinue |
        Where-Object { $_.DisplayName -like '*Jarvis Desktop*' } |
        Select-Object -First 1
    if ($entry -and $entry.InstallLocation) {
        $InstallDir = $entry.InstallLocation.Trim().Trim('"')
    }
}
if (-not $InstallDir) { $InstallDir = 'D:\JAID\Jarvis Desktop' }
$ExePath = Join-Path $InstallDir 'jarvis-desktop.exe'
if (-not (Test-Path $ExePath)) { Die "Installed executable not found at: $ExePath" }
Say "Target install dir: $InstallDir"

# 2. Build frontend if requested or if src is newer than dist/index.html
$DistIndex = Join-Path $WebDistSrc 'index.html'
$NeedWebBuild = [bool]$BuildWeb -or (-not (Test-Path $DistIndex))
if (-not $NeedWebBuild) {
    $distTime = (Get-Item $DistIndex).LastWriteTimeUtc
    $newerSrc = Get-ChildItem -Path (Join-Path $WebDir 'src') -Recurse -File -ErrorAction SilentlyContinue |
        Where-Object { $_.LastWriteTimeUtc -gt $distTime } |
        Select-Object -First 1
    if ($newerSrc) { $NeedWebBuild = $true }
}
if ($NeedWebBuild) {
    Say "Building desktop\web console..."
    Push-Location $WebDir
    try {
        npm run build
        if ($LASTEXITCODE -ne 0) { Die "npm run build failed ($LASTEXITCODE)" }
    } finally {
        Pop-Location
    }
}

# 3. Stop running desktop shell + daemon on port 7890
Say "Stopping running Jarvis Desktop processes..."
Get-Process -Name 'jarvis-desktop' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

$pids7890 = @()
try {
    $conns = Get-NetTCPConnection -LocalPort 7890 -State Listen -ErrorAction SilentlyContinue
    if ($conns) { $pids7890 += ($conns | Select-Object -ExpandProperty OwningProcess) }
} catch {
    # Fallback to netstat if Get-NetTCPConnection is unavailable
    $lines = netstat -ano | Select-String ':7890\s+.*LISTENING\s+(\d+)'
    foreach ($m in $lines) {
        if ($m.Matches.Count -gt 0) { $pids7890 += [int]$m.Matches[0].Groups[1].Value }
    }
}
foreach ($procId in ($pids7890 | Sort-Object -Unique)) {
    if ($procId -gt 0) {
        Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
    }
}
Start-Sleep -Milliseconds 500

# 4. Mirror daemon\app and web\dist into installed folder
function Invoke-Mirror([string]$Src, [string]$Dst, [string[]]$ExtraArgs) {
    if (-not (Test-Path $Dst)) { New-Item -ItemType Directory -Path $Dst -Force | Out-Null }
    $args = @($Src, $Dst, '/MIR', '/NFL', '/NDL', '/NJH', '/NJS', '/NP') + $ExtraArgs
    & robocopy @args | Out-Null
    $rc = $LASTEXITCODE
    if ($rc -ge 8) { Die "robocopy failed ($Src -> $Dst, exit code $rc)" }
}

Say "Syncing daemon\app -> $InstallDir\daemon\app ..."
Invoke-Mirror $DaemonAppSrc (Join-Path $InstallDir 'daemon\app') @('/XD', '__pycache__', '/XF', '*.pyc', '*.pyo')

Say "Syncing web\dist -> $InstallDir\web\dist ..."
Invoke-Mirror $WebDistSrc (Join-Path $InstallDir 'web\dist') @()

# 5. Relaunch and wait for health
if (-not $NoLaunch) {
    Say "Launching $ExePath ..."
    Start-Process -FilePath $ExePath
    $healthy = $false
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Milliseconds 500
        try {
            $resp = Invoke-RestMethod -Uri 'http://127.0.0.1:7890/api/v1/health' -TimeoutSec 2
            if ($resp.status -eq 'ok') {
                $healthy = $true
                break
            }
        } catch {
            # still starting
        }
    }
    if (-not $healthy) { Die "Jarvis Desktop launched, but http://127.0.0.1:7890/api/v1/health did not become ready within 15s." }
    Say "Hot-sync complete and daemon is healthy on http://127.0.0.1:7890"
} else {
    Say "Hot-sync complete (-NoLaunch set)."
}
