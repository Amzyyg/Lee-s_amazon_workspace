param(
    [string]$ReceiptDir = '',
    [int]$TimeoutSec = 25
)

# STEP 07 PERFORMANCE GOALS: READ-ONLY verification of the running candidate through the existing Vite dev server (5174,
# same origin as the browser) and directly against loopback 5080. Nothing is started, stopped or written to
# private/local-runtime.json; finalize is a separate step.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy\local\performance-goals\verify.ps1 `
#       -ReceiptDir "$env:PI_SCRATCH_DIR\performance-goals-activation"
#
# Endpoint policy: only GET /api/health and GET /api/performance-goals/* are requested. No write endpoint
# endpoint (PUT/POST/PATCH), no model/translation/JEV/collection/provider endpoint and no unrelated module is called.
# An empty roster is a valid answer and is recorded as empty; nothing is fabricated and no persisted person/target is
# created just to make the response look populated.
#
# Guards: prepare stage hashes still match; Vite and the recorded tunnels are the recorded processes; the 5080 listener is
# a NEW process (not the recorded previous pid) whose executable, DLL argument, content root and urls match the staged
# candidate. Receipt: <ReceiptDir>\07-verified.json (+ <ReceiptDir>\http\<stamp>\*.json).

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..')).Path
. (Join-Path $PSScriptRoot 'common.ps1')

$failures = New-Object System.Collections.Generic.List[string]
function Add-Failure([string]$Code) {
    if (-not $script:failures.Contains($Code)) { $script:failures.Add($Code) }
}

function Assert-Equal($Actual, $Expected, [string]$Code) {
    if ([string]$Actual -ne [string]$Expected) { Add-Failure ($Code + ':' + [string]$Actual) }
}

# ---------------------------------------------------------------- guards on the candidate and the preserved processes

$receiptDir = Get-GoalsReceiptDirectory $ReceiptDir
$prepared = Read-ReceiptFile (Join-Path $receiptDir '01-prepared.json') 'PREPARED_RECEIPT_MISSING'
if (-not [string]::Equals([string]$prepared.root, $root, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'PREPARED_ROOT_MISMATCH'
}
$backend = Join-Path $root 'backend'
Assert-StageComplete $prepared
Assert-KeptServices $prepared
function Get-JsonArray($Json, [string]$DotPath) {
    $value = Get-JsonPathValue $Json $DotPath
    if ($null -eq $value) { return @() }
    return @($value)
}

# PowerShell unwraps an empty array returned from a function to $null, so "is this field present" is answered by walking
# the properties instead of comparing a value with $null. This keeps an empty people/rows array valid and only reports a
# genuinely missing property.
function Test-JsonProperty($Json, [string]$DotPath) {
    if (-not $DotPath) { return $false }
    $segments = $DotPath.Split('.')
    $current = $Json
    for ($index = 0; $index -lt $segments.Count; $index++) {
        if ($null -eq $current) { return $false }
        $segment = $segments[$index]
        if ($segment -match '^\d+$') {
            $items = @($current)
            $position = [int]$segment
            if ($position -ge $items.Count) { return $false }
            $current = $items[$position]
            continue
        }
        $found = $null
        foreach ($property in $current.PSObject.Properties) {
            if ($property.Name -ceq $segment) { $found = $property; break }
        }
        if (-not $found) { return $false }
        if ($index -eq $segments.Count - 1) { return $true }
        $current = $found.Value
    }
    return $false
}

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

# The local preview key is read into memory only; it is never printed, stored, receipted or written anywhere.
$localConfigPath = Join-Path $root 'private/backend.local.json'
if (-not (Test-Path -LiteralPath $localConfigPath)) { throw 'PRIVATE_CONFIG_MISSING' }
$localKey = [string](([IO.File]::ReadAllText($localConfigPath) | ConvertFrom-Json).LocalPreview.Key)
if (-not $localKey) { throw 'PRIVATE_CONFIG_KEY_MISSING' }
$keyHeaders = @{ 'X-Yfn-Local-Key' = $localKey }

# ---------------------------------------------------------------- expected business date (Asia/Shanghai is UTC+8, no DST)

$businessToday = ([DateTimeOffset]::UtcNow.ToOffset([TimeSpan]::FromHours(8))).Date
$expectedBusinessDate = $businessToday.ToString('yyyy-MM-dd')
$expectedLastElapsedDay = $businessToday.AddDays(-1).ToString('yyyy-MM-dd')
$expectedYear = $businessToday.Year
$expectedQuarter = [int][math]::Floor(($businessToday.Month - 1) / 3) + 1

# ---------------------------------------------------------------- one bounded read per explicit check (no retry)

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$payloadDir = Join-Path $receiptDir ('http\' + $stamp)
New-Item -ItemType Directory -Path $payloadDir -Force -ErrorAction Stop | Out-Null
$maxPayloadBytes = 524288

function Save-Payload([string]$Label, [string]$Text) {
    $file = Join-Path $payloadDir ($Label + '.json')
    $body = [string]$Text
    if ($body.Length -gt $maxPayloadBytes) { $body = $body.Substring(0, $maxPayloadBytes) }
    [IO.File]::WriteAllText($file, $body, [Text.UTF8Encoding]::new($false))
    return $file
}

# The same GET is issued twice: directly to loopback 5080 (proves the candidate itself) and through the running Vite
# proxy (proves what the browser actually receives, including the injected local key). A disagreement is a failure.
function Invoke-GoalGet([string]$Label, [string]$PathAndQuery) {
    $direct = Invoke-JsonGet ('http://127.0.0.1:5080' + $PathAndQuery) $keyHeaders $TimeoutSec
    $proxied = Invoke-JsonGet ('http://127.0.0.1:5174' + $PathAndQuery) $keyHeaders $TimeoutSec
    $payloadFile = Save-Payload $Label ([string]$proxied.text)
    return @{ label = $Label; path = $PathAndQuery; direct = $direct; proxied = $proxied; json = $proxied.json
        payloadFile = $payloadFile; bothOk = ($direct.status -eq 200 -and $proxied.status -eq 200) }
}

function Test-Endpoint($Result, [string]$Label) {
    $codes = @()
    if ($Result.direct.status -ne 200) { $codes += $Label + '_DIRECT_HTTP_' + $Result.direct.status + '_' + $Result.direct.errorCode }
    if ($Result.proxied.status -ne 200) { $codes += $Label + '_PROXY_HTTP_' + $Result.proxied.status + '_' + $Result.proxied.errorCode }
    if ($Result.proxied.status -eq 200 -and -not $Result.json) { $codes += $Label + '_JSON_UNREADABLE' }
    if ($Result.json -and @($Result.json.PSObject.Properties.Name) -contains 'title') { $codes += $Label + '_ERROR_ENVELOPE' }
    foreach ($code in $codes) { Add-Failure $code }
    return @($codes)
}

$healthDirect = Invoke-JsonGet 'http://127.0.0.1:5080/api/health' @{} $TimeoutSec
$healthWeb = Invoke-JsonGet 'http://127.0.0.1:5174/api/health' @{} $TimeoutSec
$healthOk = $healthDirect.status -eq 200 -and $healthDirect.json -and ([string]$healthDirect.json.status -eq 'ok') -and
    $healthWeb.status -eq 200 -and $healthWeb.json -and ([string]$healthWeb.json.status -eq 'ok')
if (-not $healthOk) { Add-Failure 'HEALTH_CHECK_FAILED' }

# ---------------------------------------------------------------- options: the module entry route and its contract

$options = Invoke-GoalGet 'options' '/api/performance-goals/options'
$optionsCodes = Test-Endpoint $options 'options'
$optionsOk = ($optionsCodes.Count -eq 0 -and $options.json)
if ($options.json) {
    Assert-Equal (Get-JsonPathValue $options.json 'module') 'performance-goals' 'OPTIONS_MODULE'
    Assert-Equal (Get-JsonPathValue $options.json 'route') '/api/performance-goals' 'OPTIONS_ROUTE'
    Assert-Equal (Get-JsonPathValue $options.json 'actor') 'local-preview' 'OPTIONS_ACTOR'
    Assert-Equal (Get-JsonPathValue $options.json 'currency.code') 'CNY' 'OPTIONS_CURRENCY'
    Assert-Equal (Get-JsonPathValue $options.json 'businessTimeZone') 'Asia/Shanghai' 'OPTIONS_TIMEZONE'
    Assert-Equal (Get-JsonPathValue $options.json 'businessDate') $expectedBusinessDate 'OPTIONS_BUSINESS_DATE'
    Assert-Equal (Get-JsonPathValue $options.json 'lastElapsedDay') $expectedLastElapsedDay 'OPTIONS_LAST_ELAPSED_DAY'
    Assert-Equal (Get-JsonPathValue $options.json 'currentYear') $expectedYear 'OPTIONS_CURRENT_YEAR'
    Assert-Equal (Get-JsonPathValue $options.json 'currentQuarter') $expectedQuarter 'OPTIONS_CURRENT_QUARTER'
    Assert-Equal (Get-JsonPathValue $options.json 'yearRange.from') 2000 'OPTIONS_YEAR_RANGE_FROM'
    Assert-Equal (Get-JsonPathValue $options.json 'yearRange.to') 2100 'OPTIONS_YEAR_RANGE_TO'
    $fields = Get-JsonArray $options.json 'goalFields'
    if ($fields.Count -ne 2) { Add-Failure ('OPTIONS_GOAL_FIELDS:' + $fields.Count) }
    $fieldNames = @($fields | ForEach-Object { [string](Get-JsonPathValue $_ 'field') })
    foreach ($required in @('salesTarget', 'profitTarget')) {
        if ($fieldNames -notcontains $required) { Add-Failure ('OPTIONS_GOAL_FIELD_MISSING:' + $required) }
    }
    foreach ($field in $fields) {
        if ([string](Get-JsonPathValue $field 'currency') -ne 'CNY') { Add-Failure 'OPTIONS_GOAL_FIELD_CURRENCY' }
    }
    if (-not (Test-JsonProperty $options.json 'people')) { Add-Failure 'OPTIONS_PEOPLE_MISSING' }
    if (-not (Test-JsonProperty $options.json 'years')) { Add-Failure 'OPTIONS_YEARS_MISSING' }
    if (-not (Test-JsonProperty $options.json 'limits')) { Add-Failure 'OPTIONS_LIMITS_MISSING' }
}

# Source mapping options: the real historical owner identities must be readable, not silently empty-by-error.
$observedState = [string](Get-JsonPathValue $options.json 'observedOwnerIdentities.state')
$observedSource = [string](Get-JsonPathValue $options.json 'observedOwnerIdentities.source')
$observedRows = Get-JsonArray $options.json 'observedOwnerIdentities.rows'
$observed = [ordered]@{
    state = $observedState
    source = $observedSource
    rowCount = $observedRows.Count
    truncated = (Get-JsonPathValue $options.json 'observedOwnerIdentities.truncated')
    sample = $(if ($observedRows.Count -gt 0) {
        [ordered]@{ sourceAccount = [string](Get-JsonPathValue $observedRows[0] 'sourceAccount')
            ownerName = [string](Get-JsonPathValue $observedRows[0] 'ownerName')
            firstMonth = [string](Get-JsonPathValue $observedRows[0] 'firstMonth')
            lastMonth = [string](Get-JsonPathValue $observedRows[0] 'lastMonth') } } else { $null })
}
if ($observedSource -ne 'mart.reporting_sales_daily') { Add-Failure ('OPTIONS_OBSERVED_SOURCE:' + $observedSource) }
if ($observedState -notin @('available', 'empty')) {
    Add-Failure ('OPTIONS_OBSERVED_STATE:' + $observedState)
} elseif ($observedState -eq 'available') {
    if (-not $observed.sample.sourceAccount -or -not $observed.sample.ownerName) { Add-Failure 'OPTIONS_OBSERVED_ROW_INCOMPLETE' }
}


# ---------------------------------------------------------------- roster + plan for the current business year

$roster = Invoke-GoalGet ('roster-' + $expectedYear) ('/api/performance-goals/roster/' + $expectedYear)
$rosterCodes = Test-Endpoint $roster 'roster'
if ($roster.json) {
    Assert-Equal (Get-JsonPathValue $roster.json 'year') $expectedYear 'ROSTER_YEAR'
    Assert-Equal (Get-JsonPathValue $roster.json 'currency') 'CNY' 'ROSTER_CURRENCY'
    Assert-Equal (Get-JsonPathValue $roster.json 'businessTimeZone') 'Asia/Shanghai' 'ROSTER_TIMEZONE'
    Assert-Equal (Get-JsonPathValue $roster.json 'businessDate') $expectedBusinessDate 'ROSTER_BUSINESS_DATE'
    if (-not (Test-JsonProperty $roster.json 'people')) { Add-Failure 'ROSTER_PEOPLE_MISSING' }
}
$rosterPeople = Get-JsonArray $roster.json 'people'

$plan = Invoke-GoalGet ('plan-' + $expectedYear) ('/api/performance-goals/plan/' + $expectedYear)
$planCodes = Test-Endpoint $plan 'plan'
if ($plan.json) {
    Assert-Equal (Get-JsonPathValue $plan.json 'year') $expectedYear 'PLAN_YEAR'
    Assert-Equal (Get-JsonPathValue $plan.json 'currency') 'CNY' 'PLAN_CURRENCY'
    if ($null -eq (Get-JsonPathValue $plan.json 'team.peopleCount')) { Add-Failure 'PLAN_TEAM_PEOPLE_COUNT_MISSING' }
}
$planPeople = Get-JsonArray $plan.json 'people'
$planTransferredMonthsPresent = $true
foreach ($person in $planPeople) {
    $personId = [string](Get-JsonPathValue $person 'personId')
    if ($personId -notmatch '^pgp_[0-9a-f]{32}$') { Add-Failure ('PLAN_PERSON_ID:' + $personId) }
    if ([long](Get-JsonPathValue $person 'revision') -lt 1) { Add-Failure ('PLAN_PERSON_REVISION:' + $personId) }
    if (-not (Get-JsonPathValue $person 'displayName')) { Add-Failure ('PLAN_PERSON_DISPLAY_NAME:' + $personId) }
    $months = Get-JsonArray $person 'months'
    foreach ($month in $months) { if ([int]$month -lt 1 -or [int]$month -gt 12) { Add-Failure ('PLAN_PERSON_MONTH:' + $personId) } }
    $quarters = Get-JsonArray $person 'quarters'
    if ($quarters.Count -ne 4) { Add-Failure ('PLAN_PERSON_QUARTERS:' + $personId) }
    # transferredMonths exists for every person (empty when nothing was transferred); a missing property is a contract break.
    if (-not (Test-JsonProperty $person 'transferredMonths')) {
        $planTransferredMonthsPresent = $false
        Add-Failure ('PLAN_TRANSFERRED_MONTHS_MISSING:' + $personId)
    }
    else {
        $transferred = Get-JsonArray $person 'transferredMonths'
        foreach ($cell in @($transferred)) {
            if ([string](Get-JsonPathValue $cell 'state') -ne 'transferred') { Add-Failure ('PLAN_TRANSFERRED_STATE:' + $personId) }
            if (-not (Get-JsonPathValue $cell 'transferId')) { Add-Failure ('PLAN_TRANSFERRED_ID:' + $personId) }
            if (-not (Get-JsonPathValue $cell 'transferredToPersonId')) { Add-Failure ('PLAN_TRANSFERRED_TO:' + $personId) }
        }
    }
}

# ---------------------------------------------------------------- dashboard: default (current quarter) and explicit quarter

$dashboard = Invoke-GoalGet 'dashboard-default' '/api/performance-goals/dashboard'
$dashboardCodes = Test-Endpoint $dashboard 'dashboard'
if ($dashboard.json) {
    Assert-Equal (Get-JsonPathValue $dashboard.json 'scope.year') $expectedYear 'DASHBOARD_YEAR'
    Assert-Equal (Get-JsonPathValue $dashboard.json 'scope.quarter') $expectedQuarter 'DASHBOARD_DEFAULT_QUARTER'
    Assert-Equal (Get-JsonPathValue $dashboard.json 'scope.today') $expectedBusinessDate 'DASHBOARD_TODAY'
    Assert-Equal (Get-JsonPathValue $dashboard.json 'scope.lastElapsedDay') $expectedLastElapsedDay 'DASHBOARD_LAST_ELAPSED_DAY'
    Assert-Equal (Get-JsonPathValue $dashboard.json 'currency.requested') 'CNY' 'DASHBOARD_CURRENCY_REQUESTED'
    Assert-Equal (Get-JsonPathValue $dashboard.json 'currency.applied') 'CNY' 'DASHBOARD_CURRENCY_APPLIED'
    Assert-Equal (Get-JsonPathValue $dashboard.json 'actualScope.currency') 'CNY' 'DASHBOARD_ACTUAL_CURRENCY'
    if ($null -eq (Get-JsonPathValue $dashboard.json 'actualScope.state')) { Add-Failure 'DASHBOARD_ACTUAL_STATE_MISSING' }
    if ($null -eq (Get-JsonPathValue $dashboard.json 'actualScope.coverage')) { Add-Failure 'DASHBOARD_COVERAGE_MISSING' }
    if ($null -eq (Get-JsonPathValue $dashboard.json 'team.actual.state')) { Add-Failure 'DASHBOARD_TEAM_ACTUAL_MISSING' }
    if ($null -eq (Get-JsonPathValue $dashboard.json 'team.completion.sales')) { Add-Failure 'DASHBOARD_TEAM_COMPLETION_MISSING' }
    if (-not (Test-JsonProperty $dashboard.json 'warnings')) { Add-Failure 'DASHBOARD_WARNINGS_MISSING' }
    if (-not (Test-JsonProperty $dashboard.json 'people')) { Add-Failure 'DASHBOARD_PEOPLE_MISSING' }
    # Never accept a non-CNY amount block: applied must be CNY whenever the module reports money.
    $applied = [string](Get-JsonPathValue $dashboard.json 'currency.applied')
    if ($applied -and $applied -ne 'CNY') { Add-Failure ('DASHBOARD_SOURCE_CURRENCY:' + $applied) }
}
$dashboardPeople = Get-JsonArray $dashboard.json 'people'
foreach ($person in $dashboardPeople) {
    $personId = [string](Get-JsonPathValue $person 'personId')
    if ($personId -notmatch '^pgp_[0-9a-f]{32}$') { Add-Failure ('DASHBOARD_PERSON_ID:' + $personId) }
    if (-not (Get-JsonPathValue $person 'displayName')) { Add-Failure ('DASHBOARD_PERSON_NAME:' + $personId) }
    if ($null -eq (Get-JsonPathValue $person 'actual.state')) { Add-Failure ('DASHBOARD_PERSON_ACTUAL:' + $personId) }
}

$dashboardQuarter = Invoke-GoalGet 'dashboard-quarter' ('/api/performance-goals/dashboard?year=' + $expectedYear + '&quarter=' + $expectedQuarter)
$dashboardQuarterCodes = Test-Endpoint $dashboardQuarter 'dashboardQuarter'
if ($dashboardQuarter.json) {
    Assert-Equal (Get-JsonPathValue $dashboardQuarter.json 'scope.year') $expectedYear 'DASHBOARD_QUARTER_YEAR'
    Assert-Equal (Get-JsonPathValue $dashboardQuarter.json 'scope.quarter') $expectedQuarter 'DASHBOARD_QUARTER'
}

# ---------------------------------------------------------------- audit with bounded pagination

$audit = Invoke-GoalGet 'audit' '/api/performance-goals/audit?limit=5&offset=0'
$auditCodes = Test-Endpoint $audit 'audit'
if ($audit.json) {
    Assert-Equal (Get-JsonPathValue $audit.json 'page') 5 'AUDIT_PAGE'
    Assert-Equal (Get-JsonPathValue $audit.json 'offset') 0 'AUDIT_OFFSET'
    if ($null -eq (Get-JsonPathValue $audit.json 'hasMore')) { Add-Failure 'AUDIT_HAS_MORE_MISSING' }
    if (-not (Test-JsonProperty $audit.json 'rows')) { Add-Failure 'AUDIT_ROWS_MISSING' }
    $actions = Get-JsonArray $audit.json 'actions'
    foreach ($action in @('personCreated', 'personUpdated', 'sourceIdentityAdded', 'sourceIdentityEnded',
        'rosterChanged', 'targetsSaved', 'transferOut', 'transferIn')) {
        if ($actions -notcontains $action) { Add-Failure ('AUDIT_ACTION_MISSING:' + $action) }
    }
    foreach ($row in (Get-JsonArray $audit.json 'rows')) {
        if ([string](Get-JsonPathValue $row 'actor') -ne 'local-preview') { Add-Failure 'AUDIT_ROW_ACTOR' }
        if ($actions -notcontains [string](Get-JsonPathValue $row 'action')) { Add-Failure 'AUDIT_ROW_ACTION' }
    }
}

# ---------------------------------------------------------------- served frontend sources (read HTTP only, no browser)

$frontendChecks = @()
foreach ($request in @(
    @{ label = 'route-goals-performance'; url = 'http://127.0.0.1:5174/goals/performance'; markers = @('id="app"') },
    @{ label = 'router'; url = 'http://127.0.0.1:5174/src/router/index.ts'; markers = @('goals/performance') },
    @{ label = 'api-client'; url = 'http://127.0.0.1:5174/src/api/performanceGoals.ts'; markers = @('performance-goals') },
    @{ label = 'view'; url = 'http://127.0.0.1:5174/src/views/goals/PerformanceGoalsView.vue'; markers = @('PgPlanPanel') })) {
    $result = Invoke-JsonGet $request.url @{} $TimeoutSec
    $missing = @()
    if ($result.status -ne 200) { Add-Failure ('FRONTEND_' + $request.label + '_HTTP_' + $result.status) }
    else {
        foreach ($marker in @($request.markers)) {
            if (-not ([string]$result.text).Contains($marker)) { $missing += $marker }
        }
        foreach ($marker in $missing) { Add-Failure ('FRONTEND_' + $request.label + '_MARKER:' + $marker) }
    }
    $frontendChecks += [ordered]@{ label = $request.label; url = $request.url; httpStatus = $result.status
        markers = @($request.markers); missing = $missing }
}

# ---------------------------------------------------------------- receipt

$identityOk = (@($identityCodes).Count -eq 0)
$ok = $identityOk -and $healthOk -and $optionsOk -and ($failures.Count -eq 0)
$code = if ($ok) { $null } elseif ($failures.Count -gt 0) { $failures[0] } else { 'VERIFY_UNEXPECTED' }

$receipt = [ordered]@{
    at = [DateTimeOffset]::Now.ToString('o')
    phase = 'performance-goals 07 verify read-only'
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
        direct5080 = [ordered]@{ status = $healthDirect.status; statusField = $healthDirect.json.status; mode = $healthDirect.json.mode }
        via5174 = [ordered]@{ status = $healthWeb.status; statusField = $healthWeb.json.status; mode = $healthWeb.json.mode }
        providerConnectivity = 'not tested; no provider was contacted'
    }
    expected = [ordered]@{ businessDate = $expectedBusinessDate; lastElapsedDay = $expectedLastElapsedDay
        year = $expectedYear; quarter = $expectedQuarter; currency = 'CNY'; actor = 'local-preview' }
    endpoints = @(
        [ordered]@{ label = 'options'; path = $options.path; directStatus = $options.direct.status
            proxiedStatus = $options.proxied.status; payloadFile = $options.payloadFile; failures = @($optionsCodes) }
        [ordered]@{ label = 'roster'; path = $roster.path; directStatus = $roster.direct.status
            proxiedStatus = $roster.proxied.status; payloadFile = $roster.payloadFile; people = $rosterPeople.Count
            failures = @($rosterCodes) }
        [ordered]@{ label = 'plan'; path = $plan.path; directStatus = $plan.direct.status
            proxiedStatus = $plan.proxied.status; payloadFile = $plan.payloadFile; people = $planPeople.Count
            transferredMonthsPresent = $planTransferredMonthsPresent; failures = @($planCodes) }
        [ordered]@{ label = 'dashboard-default'; path = $dashboard.path; directStatus = $dashboard.direct.status
            proxiedStatus = $dashboard.proxied.status; payloadFile = $dashboard.payloadFile; people = $dashboardPeople.Count
            failures = @($dashboardCodes) }
        [ordered]@{ label = 'dashboard-quarter'; path = $dashboardQuarter.path; directStatus = $dashboardQuarter.direct.status
            proxiedStatus = $dashboardQuarter.proxied.status; payloadFile = $dashboardQuarter.payloadFile
            failures = @($dashboardQuarterCodes) }
        [ordered]@{ label = 'audit'; path = $audit.path; directStatus = $audit.direct.status
            proxiedStatus = $audit.proxied.status; payloadFile = $audit.payloadFile
            rows = (Get-JsonArray $audit.json 'rows').Count; failures = @($auditCodes) }
    )
    observedOwnerIdentities = $observed
    rosterState = $(if ($rosterPeople.Count -eq 0) { 'empty roster is a valid unconfigured state; nothing was fabricated' } else { 'populated roster returned by the server' })
    frontend = $frontendChecks
    payloadDir = $payloadDir
    endpointPolicy = 'only GET /api/health and GET /api/performance-goals/* were requested; no PUT/POST/PATCH, no model, translation, JEV, collection or provider call'
    runtime = 'private/local-runtime.json was not modified; finalize is a separate step'
    effects = 'read-only HTTP GETs; no process change, no database write and no private file write'
}
Write-ReceiptFile (Join-Path $receiptDir '07-verified.json') $receipt -AllowOverwrite
Write-Output ('VERIFIED ok=' + $ok + ' code=' + $code + ' apiPid=' + $apiPid +
    ' options=' + $options.proxied.status + ' rosterPeople=' + $rosterPeople.Count +
    ' planPeople=' + $planPeople.Count + ' dashboardPeople=' + $dashboardPeople.Count +
    ' failures=' + ($failures -join ',') + ' payloads=' + $payloadDir)
if (-not $ok) { exit 1 }
