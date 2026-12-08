param(
    [string]$ReceiptDir = '',
    [Parameter(Mandatory = $true)][AllowEmptyString()][string]$OptionsQuery,
    [string]$OptionsPath = '/api/business-diagnostics/options',
    [string]$DashboardPath = '',
    [string]$DashboardQuery = '',
    [string]$AsinPath = '',
    [string]$AsinQuery = '',
    [string]$CampaignPath = '',
    [string]$CampaignQuery = '',
    [string]$ShopField = '',
    [string]$ShopIdField = '',
    [string]$EndDateField = '',
    [string]$ExpectedEndDate = '',
    [string[]]$OptionsRequiredFields = @(),
    [string[]]$RequiredFields = @(),
    [int]$TimeoutSec = 20
)

# STEP 04 BUSINESS-DIAGNOSTICS: read-only verification through Vite (5174). Nothing is started, stopped or written to
# private/local-runtime.json here; finalize is a separate action.
#
# The new module contract is implemented in parallel, so every query is supplied explicitly by the caller and never
# guessed. Invocation (one command per response; omit a drill when its contract is not yet known):
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy\local\business-diagnostics\verify.ps1 `
#       -ReceiptDir "$env:PI_SCRATCH_DIR\diagnostics-activation" `
#       -OptionsQuery "sourceAccount=<account>&marketId=<market>&startDate=<yyyy-MM-dd>&endDate=<yyyy-MM-dd>" `
#       -ShopField "shops" -ShopIdField "id" -EndDateField "range.endDate" `
#       -DashboardPath "/api/business-diagnostics/dashboard" -DashboardQuery "marketId=<market>&endDate=<yyyy-MM-dd>" `
#       -AsinPath "/api/business-diagnostics/asin" -AsinQuery "marketId=<market>&asin=<asin>&endDate=<yyyy-MM-dd>"
#
# Paths are restricted to GET /api/health and GET /api/business-diagnostics/*; model, JEV, translation, collection and
# provider endpoints are refused before any request. Every response body is stored in <ReceiptDir>\http\<stamp>\ so the
# real frontend parser can be run against the actual payload. Receipt: <ReceiptDir>\04-verified.json (latest attempt).

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..')).Path
. (Join-Path $PSScriptRoot 'common.ps1')

$failures = New-Object System.Collections.Generic.List[string]
function Add-Failure([string]$Code) {
    if (-not $script:failures.Contains($Code)) { $script:failures.Add($Code) }
}

function Assert-AllowedPath([string]$Path) {
    if (-not $Path) { throw 'REQUEST_PATH_EMPTY' }
    if ($Path -notmatch '^/api/(health|business-diagnostics)(/|$)') { throw ('REQUEST_PATH_NOT_ALLOWED:' + $Path) }
    if ($Path -match '(?i)model|jev|translat|collect|judge|credential|provider') { throw ('REQUEST_PATH_NOT_ALLOWED:' + $Path) }
}

function Test-Response($Result, [string]$Label, [string[]]$FieldsToCheck) {
    $codes = @()
    if (-not $Result.ok) { return @($Label + '_HTTP_' + $Result.status + '_' + $Result.errorCode) }
    if ($Result.status -ne 200) { return @($Label + '_HTTP_' + $Result.status) }
    if (-not $Result.json) { return @($Label + '_JSON_UNREADABLE') }
    $names = @($Result.json.PSObject.Properties.Name)
    if ($names.Count -eq 0) { $codes += $Label + '_EMPTY_OBJECT' }
    if ($names -contains 'code') { $codes += $Label + '_ERROR_ENVELOPE' }
    foreach ($field in $FieldsToCheck) {
        $value = Get-JsonPathValue $Result.json $field
        if ($null -eq $value) { $codes += $Label + '_FIELD_MISSING:' + $field; continue }
        if ($value -is [string] -and -not $value) { $codes += $Label + '_FIELD_EMPTY:' + $field; continue }
        if ($value -is [array] -and @($value).Count -eq 0) { $codes += $Label + '_FIELD_EMPTY:' + $field }
    }
    return $codes
}

# ---------------------------------------------------------------- guards on the candidate and the preserved processes

$receiptDir = Get-ReceiptDirectory $ReceiptDir
$prepared = Read-ReceiptFile (Join-Path $receiptDir '01-prepared.json') 'PREPARED_RECEIPT_MISSING'
if (-not [string]::Equals([string]$prepared.root, $root, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'PREPARED_ROOT_MISMATCH'
}
$backend = Join-Path $root 'backend'
Assert-StageComplete $prepared
Assert-KeptServices $prepared

$apiPid = Get-PortOwner 5080 'API'
if ($prepared.startOnly -ne $true -and $apiPid -eq [int]$prepared.old.pid) { throw 'API_PID_NOT_REPLACED' }
$apiProcess = Get-ProcessEntry $apiPid
if (-not $apiProcess) { throw 'API_PROCESS_MISSING' }
$apiExecutable = [string]$apiProcess.ExecutablePath
$apiCommandLine = [string]$apiProcess.CommandLine
$identityCodes = @()
$normalized = $apiCommandLine.Replace('/', '\')
if ($apiExecutable -ne [string]$prepared.dotnet.path) { $identityCodes += 'API_HOST_CHANGED' }
if (-not $normalized.Contains(([string]$prepared.dll).Replace('/', '\'))) { $identityCodes += 'CANDIDATE_DLL_NOT_RUNNING' }
if (-not $normalized.Contains($backend)) { $identityCodes += 'API_CONTENT_ROOT_CHANGED' }
if (-not $apiCommandLine.Contains('--urls') -or -not $apiCommandLine.Contains('http://127.0.0.1:5080')) {
    $identityCodes += 'API_URLS_CHANGED'
}
foreach ($code in $identityCodes) { Add-Failure $code }

$webEntry = @($prepared.services | Where-Object { $_.name -eq 'local-web' })[0]
if ($webEntry.present -ne $true) { throw 'VITE_NOT_RUNNING' }

# The local preview key is read into memory only; it is never printed, stored or written to a receipt.
$localConfigPath = Join-Path $root 'private/backend.local.json'
if (-not (Test-Path -LiteralPath $localConfigPath)) { throw 'PRIVATE_CONFIG_MISSING' }
$localKey = [string](([IO.File]::ReadAllText($localConfigPath) | ConvertFrom-Json).LocalPreview.Key)
if (-not $localKey) { throw 'PRIVATE_CONFIG_KEY_MISSING' }
$keyHeaders = @{ 'X-Yfn-Local-Key' = $localKey }

# ---------------------------------------------------------------- one bounded read per explicit check (no retry)

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$payloadDir = Join-Path $receiptDir ('http\' + $stamp)
New-Item -ItemType Directory -Path $payloadDir -Force -ErrorAction Stop | Out-Null

$healthDirect = Invoke-JsonGet 'http://127.0.0.1:5080/api/health' @{} $TimeoutSec
$healthWeb = Invoke-JsonGet 'http://127.0.0.1:5174/api/health' @{} $TimeoutSec
$healthOk = $healthDirect.status -eq 200 -and $healthDirect.json -and ([string]$healthDirect.json.status -eq 'ok') -and
    $healthWeb.status -eq 200 -and $healthWeb.json -and ([string]$healthWeb.json.status -eq 'ok')
if (-not $healthOk) { Add-Failure 'HEALTH_CHECK_FAILED' }

function Invoke-BusinessGet([string]$Label, [string]$Path, [string]$Query) {
    Assert-AllowedPath $Path
    $uri = 'http://127.0.0.1:5174' + $Path
    if ($Query) { $uri += '?' + $Query }
    $result = Invoke-JsonGet $uri $keyHeaders $TimeoutSec
    $file = Join-Path $payloadDir ($Label + '.json')
    [IO.File]::WriteAllText($file, [string]$result.text, [Text.UTF8Encoding]::new($false))
    return @{ label = $Label; path = $Path; query = $Query; status = $result.status; ok = $result.ok
        errorCode = $result.errorCode; json = $result.json; payloadFile = $file }
}

$endDateExpected = if ($ExpectedEndDate) { $ExpectedEndDate } else { (Get-Date).Date.AddDays(-1).ToString('yyyy-MM-dd') }

# Options: the entry route of the module. It decides nothing on its own; the caller supplies its query.
$options = Invoke-BusinessGet 'options' $OptionsPath $OptionsQuery
$optionsCodes = Test-Response $options 'options' $OptionsRequiredFields
foreach ($code in $optionsCodes) { Add-Failure $code }
$optionsOk = ($options.status -eq 200 -and $options.json -and @($optionsCodes).Count -eq 0)
$optionsNames = @()
if ($options.json) { $optionsNames = @($options.json.PSObject.Properties.Name) }

$endDateCheck = [ordered]@{ field = $(if ($EndDateField) { $EndDateField } else { $null }); expected = $endDateExpected
    actual = $null; status = 'skipped' }
if (-not $optionsOk) {
    $endDateCheck.status = 'notCheckedOptionsFailed'
} elseif (-not $EndDateField) {
    $endDateCheck.status = 'skippedEndDateFieldNotConfigured'
} else {
    $actual = [string](Get-JsonPathValue $options.json $EndDateField)
    $endDateCheck.actual = $actual
    if ($actual -ne $endDateExpected) {
        $endDateCheck.status = 'mismatch'
        Add-Failure ('OPTIONS_END_DATE:' + $actual)
    } else {
        $endDateCheck.status = 'match'
    }
}

# A shop is taken only from a caller-declared path; a real shop returned by the API is never invented.
$shop = $null
if (-not $optionsOk) {
    $shop = [ordered]@{ status = 'notCheckedOptionsFailed'; value = $null }
} elseif (-not $ShopField -or -not $ShopIdField) {
    $shop = [ordered]@{ status = 'skippedShopFieldNotConfigured'; value = $null }
} else {
    $list = @(Get-JsonPathValue $options.json $ShopField)
    if ($list.Count -eq 0 -or $null -eq $list[0]) {
        $shop = [ordered]@{ status = 'empty'; value = $null }
        Add-Failure 'OPTIONS_SHOP_LIST_EMPTY'
    } else {
        $first = $list[0]
        $shopId = [string](Get-JsonPathValue $first $ShopIdField)
        if (-not $shopId) {
            $shop = [ordered]@{ status = 'idMissing'; value = $null }
            Add-Failure 'OPTIONS_SHOP_ID_MISSING'
        } else {
            $shop = [ordered]@{ status = 'present'; value = $shopId }
        }
    }
}

# Optional drills. Each needs its own explicit path + query; a drill that is not supplied is reported as notAttempted,
# never as passed.
$drills = @()
foreach ($request in @(
    @{ label = 'dashboard'; path = $DashboardPath; query = $DashboardQuery },
    @{ label = 'asin'; path = $AsinPath; query = $AsinQuery },
    @{ label = 'campaign'; path = $CampaignPath; query = $CampaignQuery })) {
    if (-not $request.path -and -not $request.query) {
        $drills += [ordered]@{ label = $request.label; status = 'notAttempted'; reason = 'path and query not supplied' }
        continue
    }
    if (-not $request.path -or -not $request.query) {
        $drills += [ordered]@{ label = $request.label; status = 'notAttempted'; reason = 'path and query must both be supplied' }
        continue
    }
    $query = [string]$request.query
    if ($query.Contains('{shop}')) {
        if (-not $shop -or $shop.status -ne 'present') {
            $drills += [ordered]@{ label = $request.label; status = 'notAttempted'; reason = 'query needs {shop} but no shop was selected' }
            continue
        }
        $query = $query.Replace('{shop}', [uri]::EscapeDataString([string]$shop.value))
    }
    $result = Invoke-BusinessGet $request.label ([string]$request.path) $query
    $codes = Test-Response $result $request.label $RequiredFields
    foreach ($code in $codes) { Add-Failure $code }
    $drills += [ordered]@{
        label = $request.label
        status = $(if (@($codes).Count -eq 0) { 'responded' } else { 'failed' })
        path = $result.path
        query = $result.query
        httpStatus = $result.status
        errorCode = $result.errorCode
        payloadFile = $result.payloadFile
        failures = @($codes)
        completeness = $(if (@($RequiredFields).Count -eq 0) { 'http-and-shape-only; caller supplied no required fields' } else { 'required fields checked' })
    }
}

$identityOk = (@($identityCodes).Count -eq 0)
$ok = $identityOk -and $healthOk -and $optionsOk -and ($failures.Count -eq 0)
$code = if ($ok) { $null } elseif ($failures.Count -gt 0) { $failures[0] } else { 'VERIFY_UNEXPECTED' }

$receipt = [ordered]@{
    at = [DateTimeOffset]::Now.ToString('o')
    phase = 'business-diagnostics 04 verify read-only'
    ok = $ok
    code = $code
    failures = @($failures)
    identity = [ordered]@{
        apiPid = $apiPid
        previousPid = $(if ($prepared.startOnly -eq $true) { $null } else { [int]$prepared.old.pid })
        createdAt = $apiProcess.CreationDate.ToUniversalTime().ToString('o')
        executable = $apiExecutable
        commandLineSha256 = (Get-Sha256Text $apiCommandLine)
        candidateDll = [string]$prepared.dll
        contentRoot = $backend
        urls = 'http://127.0.0.1:5080'
        keptServicesUnchanged = $true
        vitePid = [int]$webEntry.pid
    }
    health = [ordered]@{
        direct5080 = [ordered]@{ status = $healthDirect.status; statusField = $healthDirect.json.status }
        via5174 = [ordered]@{ status = $healthWeb.status; statusField = $healthWeb.json.status }
        providerConnectivity = 'not tested; no provider was contacted'
    }
    options = [ordered]@{
        path = $options.path
        query = $options.query
        httpStatus = $options.status
        errorCode = $options.errorCode
        ok = $optionsOk
        topLevelProperties = $optionsNames
        payloadFile = $options.payloadFile
    }
    endDate = $endDateCheck
    shop = $shop
    drills = $drills
    payloadDir = $payloadDir
    endpointPolicy = 'only GET /api/health and GET /api/business-diagnostics/* were requested; no model, JEV, translation, collection or provider call'
    runtime = 'private/local-runtime.json was not modified; finalize is a separate step'
    effects = 'read-only HTTP GETs; no process change and no private file write'
}
Write-ReceiptFile (Join-Path $receiptDir '04-verified.json') $receipt -AllowOverwrite
Write-Output ('VERIFIED ok=' + $ok + ' code=' + $code + ' apiPid=' + $apiPid + ' options=' + $options.status +
    ' failures=' + ($failures -join ',') + ' payloads=' + $payloadDir)
if (-not $ok) { exit 1 }
