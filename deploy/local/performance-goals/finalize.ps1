param([string]$ReceiptDir = '')

# STEP 09 PERFORMANCE GOALS: finalize. Guarded write of ONLY the local-api pid and apiUpdatedAt of
# private/local-runtime.json after the read-only verify step passed for the candidate process.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy\local\performance-goals\finalize.ps1 `
#       -ReceiptDir "$env:PI_SCRATCH_DIR\performance-goals-activation"
#
# Guards: 07-verified.json exists with ok=true and a successful performance-goals options endpoint; the stage files still
# match; 5080 is still the verified pid with the verified executable and command-line hash; Vite and the recorded tunnels
# are unchanged; one direct health read answers 200/ok. Every other field of private/local-runtime.json is preserved
# byte-for-byte in the serialized comparison; no secret is read, printed, copied or replaced.
# Receipt: <ReceiptDir>\09-finalized.json.

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..')).Path
. (Join-Path $PSScriptRoot 'common.ps1')

$receiptDir = Get-GoalsReceiptDirectory $ReceiptDir
$prepared = Read-ReceiptFile (Join-Path $receiptDir '01-prepared.json') 'PREPARED_RECEIPT_MISSING'
if (-not [string]::Equals([string]$prepared.root, $root, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'PREPARED_ROOT_MISMATCH'
}
$verified = Read-ReceiptFile (Join-Path $receiptDir '07-verified.json') 'VERIFY_RECEIPT_MISSING'
if ($verified.ok -ne $true) { throw 'VERIFY_NOT_OK' }
$optionsEntry = @($verified.endpoints | Where-Object { $_.label -eq 'options' })[0]
if (-not $optionsEntry -or [int]$optionsEntry.directStatus -ne 200 -or [int]$optionsEntry.proxiedStatus -ne 200) {
    throw 'VERIFY_OPTIONS_NOT_OK'
}
$finalizedPath = Join-Path $receiptDir '09-finalized.json'
if (Test-Path -LiteralPath $finalizedPath) { throw 'FINALIZE_RECEIPT_ALREADY_EXISTS' }

Assert-StageComplete $prepared
Assert-KeptServices $prepared

$apiPid = Get-PortOwner 5080 'API'
if ($apiPid -ne [int]$verified.identity.apiPid) { throw 'API_PID_CHANGED_SINCE_VERIFY' }
$apiProcess = Get-ProcessEntry $apiPid
if (-not $apiProcess) { throw 'API_PROCESS_MISSING' }
if ([string]$apiProcess.ExecutablePath -ne [string]$verified.identity.executable) { throw 'API_EXECUTABLE_CHANGED' }
if ((Get-Sha256Text ([string]$apiProcess.CommandLine)) -ne [string]$verified.identity.commandLineSha256) {
    throw 'API_COMMAND_CHANGED'
}

$health = Invoke-JsonGet 'http://127.0.0.1:5080/api/health' @{} 20
if ($health.status -ne 200 -or -not $health.json -or [string]$health.json.status -ne 'ok') { throw 'HEALTH_CHECK_FAILED' }

# ---------------------------------------------------------------- guarded metadata write

$runtimePath = Join-Path $root 'private/local-runtime.json'
if (-not (Test-Path -LiteralPath $runtimePath)) { throw 'RUNTIME_FILE_MISSING' }
$runtime = [IO.File]::ReadAllText($runtimePath) | ConvertFrom-Json
$entries = @($runtime.processes | Where-Object { $_.name -eq 'local-api' })
if ($entries.Count -ne 1) { throw 'RUNTIME_LOCAL_API_ENTRY_NOT_UNIQUE' }
$beforeOther = (@($runtime.processes | Where-Object { $_.name -ne 'local-api' }) | ConvertTo-Json -Depth 6 -Compress)
$beforeTop = @{}
foreach ($property in $runtime.PSObject.Properties) {
    if ($property.Name -notin @('processes', 'apiUpdatedAt')) {
        $beforeTop[$property.Name] = ($property.Value | ConvertTo-Json -Depth 6 -Compress)
    }
}
$previousPid = $entries[0].pid
$updatedAt = [DateTimeOffset]::Now.ToString('o')
$entries[0].pid = $apiPid
$runtime | Add-Member -NotePropertyName apiUpdatedAt -NotePropertyValue $updatedAt -Force
[IO.File]::WriteAllText($runtimePath, ($runtime | ConvertTo-Json -Depth 10), [Text.UTF8Encoding]::new($false))

$after = [IO.File]::ReadAllText($runtimePath) | ConvertFrom-Json
$afterEntry = @($after.processes | Where-Object { $_.name -eq 'local-api' })
if ($afterEntry.Count -ne 1 -or [int]$afterEntry[0].pid -ne $apiPid) { throw 'RUNTIME_UPDATE_NOT_READ_BACK' }
if ((@($after.processes | Where-Object { $_.name -ne 'local-api' }) | ConvertTo-Json -Depth 6 -Compress) -ne $beforeOther) {
    throw 'RUNTIME_OTHER_PROCESSES_CHANGED'
}
foreach ($name in $beforeTop.Keys) {
    $value = if ($null -eq $after.$name) { '' } else { $after.$name | ConvertTo-Json -Depth 6 -Compress }
    if ($value -ne $beforeTop[$name]) { throw ('RUNTIME_FIELD_CHANGED:' + $name) }
}

$receipt = [ordered]@{
    at = [DateTimeOffset]::Now.ToString('o')
    phase = 'performance-goals 09 finalize runtime metadata'
    ok = $true
    apiPid = $apiPid
    previousPid = $previousPid
    apiUpdatedAt = $updatedAt
    runtime = [ordered]@{ path = $runtimePath; fields = @('processes.local-api.pid', 'apiUpdatedAt') }
    verifyReceipt = (Join-Path $receiptDir '07-verified.json')
    verifiedEndpoints = @($verified.endpoints | ForEach-Object { [string]$_.label })
    rosterState = [string]$verified.rosterState
    effects = 'one private/local-runtime.json metadata update (local-api pid, apiUpdatedAt); no other field, secret or process changed'
}
Write-ReceiptFile $finalizedPath $receipt
Write-Output ('FINALIZED ok=True apiPid=' + $apiPid + ' previousPid=' + $previousPid + ' receipt=' + $finalizedPath)
