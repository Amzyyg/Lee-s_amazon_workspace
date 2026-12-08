param(
    [string]$ReceiptDir = '',
    [switch]$Rollback
)

# STEP 06 PERFORMANCE GOALS: start the staged candidate API, or - only after a failed candidate - start the known previous
# DLL again. dotnet runs as a FOREGROUND child of a PI persistent background task (runInBackground=true): the script
# never uses Start-Process, never detaches and never stops or kills anything.
#
# Candidate (PI persistent background task, no timeout):
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy\local\performance-goals\start.ps1 `
#       -ReceiptDir "$env:PI_SCRATCH_DIR\performance-goals-activation"
#
# Start-old rollback (same persistent background task, only when the candidate is not listening):
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy\local\performance-goals\start.ps1 `
#       -ReceiptDir "$env:PI_SCRATCH_DIR\performance-goals-activation" -Rollback
#
# Candidate guards: the stop receipt exists with ok=true and port5080Free=true; 5080 is unbound; the recorded previous pid
# is gone; every staged file hash still matches. Start-old guards: 5080 is unbound and the recorded previous DLL is still
# byte-identical. Both launch with the CURRENT content root (backend), the current urls and the configuration that
# Program.cs loads today; no historical configuration is restored. Console output is mirrored to the receipt directory.

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..')).Path
. (Join-Path $PSScriptRoot 'common.ps1')

$backend = Join-Path $root 'backend'
$receiptDir = Get-GoalsReceiptDirectory $ReceiptDir
$prepared = Read-ReceiptFile (Join-Path $receiptDir '01-prepared.json') 'PREPARED_RECEIPT_MISSING'
if (-not [string]::Equals([string]$prepared.root, $root, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'PREPARED_ROOT_MISMATCH'
}

$dotnet = [string]$prepared.dotnet.path
if (-not $dotnet -or -not (Test-Path -LiteralPath $dotnet)) { throw 'DOTNET_EXECUTABLE_MISSING' }
if (-not (Test-Path -LiteralPath (Join-Path $backend 'appsettings.json'))) { throw 'CONTENT_ROOT_APPSETTINGS_MISSING' }
if (-not (Test-Path -LiteralPath (Join-Path $root 'private/backend.local.json'))) { throw 'PRIVATE_CONFIG_MISSING' }

if ((Get-PortListeners 5080).Count -ne 0) { throw 'PORT_5080_IN_USE' }

if ($Rollback) {
    if ($prepared.startOnly -eq $true) { throw 'NO_PREVIOUS_API_TO_RESTART' }
    $launchDll = [string]$prepared.old.dll
    if (-not $launchDll -or -not (Test-Path -LiteralPath $launchDll)) { throw 'ROLLBACK_DLL_MISSING' }
    if ((Get-FileSha256 $launchDll) -ne [string]$prepared.old.dllSha256) { throw 'ROLLBACK_DLL_CHANGED' }
    $launchArguments = @($launchDll, '--urls', 'http://127.0.0.1:5080', '--contentRoot', $backend)
    $mode = 'start-old'
    $logPath = Join-Path $receiptDir '06-api-old.log'
} else {
    $stopped = Read-ReceiptFile (Join-Path $receiptDir '05-stopped.json') 'STOP_RECEIPT_MISSING'
    if ($stopped.ok -ne $true -or $stopped.port5080Free -ne $true) { throw 'STOP_NOT_CONFIRMED' }
    if ($prepared.startOnly -ne $true) {
        if (Get-ProcessEntry ([int]$prepared.old.pid)) { throw 'OLD_API_STILL_RUNNING' }
    }
    Assert-StageComplete $prepared
    $launchDll = [string]$prepared.candidate.dll
    if (-not $launchDll -or -not (Test-Path -LiteralPath $launchDll)) { throw 'CANDIDATE_DLL_MISSING' }
    $launchArguments = @($prepared.candidate.arguments)
    if ($launchArguments.Count -eq 0) { throw 'CANDIDATE_ARGUMENTS_MISSING' }
    $mode = 'candidate'
    $logPath = Join-Path $receiptDir '06-api-runtime.log'
}

# Process-only environment (never persisted). The child loads the existing private configuration through Program.cs.
$env:ASPNETCORE_ENVIRONMENT = 'Development'
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
Set-Location -LiteralPath $backend
Write-Output ('PG_API_LAUNCH mode=' + $mode + ' host=' + $dotnet + ' dll=' + $launchDll +
    ' contentRoot=' + $backend + ' urls=http://127.0.0.1:5080')
Write-Output ('PG_API_LOG ' + $logPath)

$ErrorActionPreference = 'Continue'
& $dotnet @launchArguments 2>&1 | Tee-Object -FilePath $logPath
$exitCode = $LASTEXITCODE
Write-Output ('PG_API_EXITED mode=' + $mode + ' exitCode=' + $exitCode)
exit $exitCode
