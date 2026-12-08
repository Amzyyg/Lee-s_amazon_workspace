param([string]$ReceiptDir = '')

# STEP 05 PERFORMANCE GOALS: stop ONLY the local 5080 API process recorded by prepare.ps1, after every recorded guard
# still matches. This step never starts anything and never kills by port or by a historical pid written in a document.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy\local\performance-goals\stop.ps1 `
#       -ReceiptDir "$env:PI_SCRATCH_DIR\performance-goals-activation"
#
# Guards: the staged files still match the receipt hashes; Vite (5174) and the recorded tunnels are the recorded
# processes (or still absent); the live 5080 listener is exactly the recorded API pid with the recorded creation time,
# executable and command-line hash. When prepare found no API (startOnly), this step only confirms 5080 is still empty.
# After Stop-Process the script waits once, bounded, for this exact process to exit and the port to be free; a race is
# reported as a failure and is never retried. Receipt: <ReceiptDir>\05-stopped.json.

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..')).Path
. (Join-Path $PSScriptRoot 'common.ps1')

$receiptDir = Get-GoalsReceiptDirectory $ReceiptDir
$prepared = Read-ReceiptFile (Join-Path $receiptDir '01-prepared.json') 'PREPARED_RECEIPT_MISSING'
if (-not [string]::Equals([string]$prepared.root, $root, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'PREPARED_ROOT_MISMATCH'
}
$stoppedPath = Join-Path $receiptDir '05-stopped.json'
if (Test-Path -LiteralPath $stoppedPath) { throw 'STOP_RECEIPT_ALREADY_EXISTS' }

Assert-StageComplete $prepared
Assert-KeptServices $prepared

$stopped = $false
$gone = $false
$portFree = $false
$startOnly = ($prepared.startOnly -eq $true)
$apiPid = $null

if ($startOnly) {
    # prepare recorded no API listener: there is nothing to stop, but 5080 must still be unbound.
    if ((Get-PortListeners 5080).Count -ne 0) { throw 'PORT_5080_APPEARED_AFTER_PREPARE' }
    $gone = $true
    $portFree = $true
} else {
    $apiPid = [int]$prepared.old.pid
    $entry = [ordered]@{ name = 'local-api'; port = 5080; pid = $apiPid; createdAt = $prepared.old.createdAt
        executable = $prepared.old.executable; commandLineSha256 = $prepared.old.commandLineSha256 }
    Assert-ProcessIdentity $entry
    try {
        Stop-Process -Id $apiPid -ErrorAction Stop
        $stopped = $true
    } catch {
        throw 'API_STOP_FAILED'
    }
    for ($attempt = 0; $attempt -lt 20; $attempt++) {
        if (-not (Get-ProcessEntry $apiPid)) { $gone = $true }
        if ((Get-PortListeners 5080).Count -eq 0) { $portFree = $true }
        if ($gone -and $portFree) { break }
        Start-Sleep -Milliseconds 500
    }
}

$keptAfter = @()
$keptUnchanged = $true
foreach ($service in @($prepared.services | Where-Object { $_.name -ne 'local-api' })) {
    $same = $false
    if ($service.present -eq $true) {
        $live = Get-ProcessEntry ([int]$service.pid)
        if ($live) {
            $same = ([string]$live.ExecutablePath -eq [string]$service.executable) -and
                ($live.CreationDate.ToUniversalTime().ToString('o') -eq [string]$service.createdAt) -and
                ((Get-Sha256Text ([string]$live.CommandLine)) -eq [string]$service.commandLineSha256)
        }
    } else {
        $same = ((Get-PortListeners ([int]$service.port)).Count -eq 0)
    }
    if (-not $same) { $keptUnchanged = $false }
    $keptAfter += [ordered]@{ name = [string]$service.name; port = [int]$service.port; present = [bool]$service.present; same = $same }
}

$ok = $gone -and $portFree -and $keptUnchanged -and ($startOnly -or $stopped)
$code = $null
if (-not $ok) {
    if (-not $keptUnchanged) { $code = 'KEPT_SERVICE_CHANGED' }
    elseif (-not $gone) { $code = 'STOP_PROCESS_STILL_RUNNING' }
    elseif (-not $portFree) { $code = 'PORT_5080_STILL_BOUND' }
    else { $code = 'STOP_INCOMPLETE' }
}
$receipt = [ordered]@{
    at = [DateTimeOffset]::Now.ToString('o')
    phase = 'performance-goals 05 stop local api'
    ok = $ok
    code = $code
    startOnly = $startOnly
    oldPid = $apiPid
    stopped = $stopped
    processGone = $gone
    port5080Free = $portFree
    stageVerified = $true
    keptServicesUnchanged = $keptUnchanged
    keptServices = $keptAfter
    effects = 'only the recorded 5080 API process was stopped; Vite and the recorded tunnels were left untouched; no database connection was made'
}
Write-ReceiptFile $stoppedPath $receipt
Write-Output ('STOPPED_OR_FAILED ok=' + $ok + ' startOnly=' + $startOnly + ' pid=' + $apiPid +
    ' port5080Free=' + $portFree + ' keptUnchanged=' + $keptUnchanged + ' receipt=' + $stoppedPath)
if (-not $ok) { exit 1 }
