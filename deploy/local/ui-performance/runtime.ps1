param(
    [Parameter(Mandatory=$true)][ValidateSet('preflight','baseline','stop','start','verify','rollback')][string]$Step,
    [ValidateSet('fba','ads')][string]$Candidate = 'fba',
    [switch]$Overview,
    [switch]$AllowVolatileAsOf)
# LOCAL API candidate activation, one local action per invocation and one receipt per action. Two candidates share
# these mechanics and differ only in receipts, build output, gate evidence and the captured endpoint:
#   -Candidate fba : the FBA /options change       (receipt fba-options-local, build build-out)
#   -Candidate ads : the advertising cohort change (receipt ads-local, build ads-build-out)
# No server, no remote host, no Git, no install, and no build here: a stale build is refused, never rebuilt.
# Identity is re-grounded at execution time from the live port owner; no historical PID or path is assumed.
# Target runtime: Windows PowerShell 5.1 / .NET Framework. Only APIs available there are used (no SHA256.HashData).
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
$candidateConfig = @{
    fba = [ordered]@{ Receipt='fba-options-local'; Build='build-out'; StagePrefix='candidate-fba-'; CampaignUri=$null }
    ads = [ordered]@{ Receipt='ads-local'; Build='ads-build-out'; StagePrefix='candidate-ads-'; CampaignUri='http://127.0.0.1:5080/api/ads/campaigns/query' }
}[$Candidate]
$receiptDir = Join-Path $env:PI_SCRATCH_DIR $candidateConfig.Receipt
New-Item -ItemType Directory -Path $receiptDir -Force | Out-Null
$build = Join-Path $env:PI_SCRATCH_DIR $candidateConfig.Build
$backend = Join-Path $root 'backend'
$dotnet = Join-Path $root 'private/tools/dotnet/dotnet.exe'
$explainReceipt = Join-Path $root 'tmp/ui-performance/02-fba-options-explain-summary.json'
$equalityReceipt = Join-Path $root 'tmp/ui-performance/07-ads-equality.json'
$adsPlanReceipt = Join-Path $root 'tmp/ui-performance/08-ads-candidate-plan-summary.json'
$PostTimeoutSec = 90
$script:AdsCampaignUri = $candidateConfig.CampaignUri
$script:AdsOverviewUri = 'http://127.0.0.1:5080/api/ads/overview/query'
# The fixed public campaign-list body for 2026-10-31..2026-11-06: exactly the frontend contract, not a guess.
$script:AdsCampaignBody = '{"adType":"all","campaignState":"enabled","targetingMode":"all","preset":"custom","startDate":"2026-10-31","endDate":"2026-11-06","shopIds":[],"siteIds":[],"campaignText":"","campaignIds":[],"portfolioIds":[],"ownerIds":[],"asinText":"","skuText":"","comparisonEnabled":false,"displayCurrency":"CNY","sort":{"field":"cost","direction":"desc"},"page":1,"pageSize":50}'
# No path is excluded by default. -AllowVolatileAsOf excludes exactly the two publication-derived top-level fields
# and nothing else; it must be justified, and whichever list was used is recorded in the receipt.
$script:ExcludedPaths = @()
if ($AllowVolatileAsOf) { $script:ExcludedPaths = @('/asOf','/lastPublishedAt') }
# Services that must be proven unchanged across stop/start. 5091 is included because another session moved it,
# so its owner is re-grounded now rather than assumed from any earlier receipt.
$keptPorts = @(5174, 5091, 15433, 15701, 15434)
# Only a flag whitelist is accepted from the running command line, so no credential-bearing switch can be replayed.
$allowedFlags = @('--urls', '--contentRoot', '--environment')
$testArtifacts = @('Yfn.Workbench.Checks.dll', 'Yfn.Workbench.Checks.exe',
    'Yfn.Workbench.Checks.deps.json', 'Yfn.Workbench.Checks.runtimeconfig.json')

function Save($name, $value) { [IO.File]::WriteAllText((Join-Path $receiptDir $name), ($value | ConvertTo-Json -Depth 30), [Text.UTF8Encoding]::new($false)) }
function Load($name) { [IO.File]::ReadAllText((Join-Path $receiptDir $name)) | ConvertFrom-Json }
function Die($code) { throw $code }
# .NET Framework has no SHA256.HashData; Create()/ComputeHash is the portable form and must be disposed.
function HashBytes([byte[]]$bytes) {
    if ($null -eq $bytes) { return '' }
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-', '').ToLowerInvariant() }
    finally { $sha.Dispose() }
}
# A credential-shaped fragment in the running command line is refused outright instead of being stored and scrubbed:
# the reconstruction would be lossy, so the safe outcome is to stop before anything is terminated.
function HasCredentialShape([string]$text) {
    return ($text -match '(?i)(password|passwd|pwd|secret|apikey|api_key|accesskey|private_key|localpreview:key)\s*[:=]\s*\S')
}
function HashText([string]$text) { if ([string]::IsNullOrEmpty($text)) { return '' }; return HashBytes ([Text.Encoding]::UTF8.GetBytes($text)) }
function Owner([int]$port) {
    $ids = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique)
    if ($ids.Count -gt 1) { Die "MULTIPLE_LISTENERS:$port" }
    if ($ids.Count -eq 0) { return $null }
    $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($ids[0])"
    if (-not $p) { Die "PROCESS_MISSING:$port" }
    return [pscustomobject]@{ port=$port; pid=[int]$p.ProcessId; created=$p.CreationDate.ToUniversalTime().ToString('o'); executable=$p.ExecutablePath;
        command=$p.CommandLine; commandSha256=(HashText $p.CommandLine) }
}
function Same($expected) {
    $live = Owner ([int]$expected.port)
    # An unreadable command line hashes to '' and must never be accepted as an identity match.
    return $live -and $live.commandSha256 -and $expected.commandSha256 -and
        $live.pid -eq $expected.pid -and $live.created -eq $expected.created -and
        $live.executable -eq $expected.executable -and $live.commandSha256 -eq $expected.commandSha256
}
# Only a hash of a command line is ever persisted, so an exact identity comparison needs no command text on disk.
function Safe($service) {
    if (-not $service) { return $null }
    return [ordered]@{ port=$service.port; pid=$service.pid; created=$service.created; executable=$service.executable; commandSha256=$service.commandSha256 }
}
# The local preview key is read from the app's own private configuration at runtime and never written or printed.
function LocalKey() {
    $path = Join-Path $root 'private/backend.local.json'
    if (-not (Test-Path $path)) { Die 'PRIVATE_CONFIG_MISSING' }
    $cfg = [IO.File]::ReadAllText($path) | ConvertFrom-Json
    $key = $cfg.LocalPreview.Key
    if ([string]::IsNullOrWhiteSpace($key)) { Die 'LOCAL_KEY_MISSING' }
    return $key
}
# Every local API call carries the key header: /api/health is exempt from it in the middleware, but sending it
# keeps one code path and stays correct if that exemption changes. The value is never written or echoed.
function Request([string]$uri) {
    $headers = @{ 'X-Yfn-Local-Key' = (LocalKey) }
    return Invoke-WebRequest -UseBasicParsing -Uri $uri -Headers $headers -TimeoutSec 120
}
function HealthOk() {
    try { return ((Request 'http://127.0.0.1:5080/api/health').StatusCode -eq 200) } catch { return $false }
}
# RawContentStream exists on Windows PowerShell 5.1; fall back to the decoded body so the hash stays deterministic.
function BodyBytes($response) {
    if ($response.PSObject.Properties['RawContentStream'] -and $response.RawContentStream) {
        return $response.RawContentStream.ToArray()
    }
    return [Text.Encoding]::UTF8.GetBytes([string]$response.Content)
}
# Structural fingerprint only: option counts and flag names, never an option value or a business figure.
function Fingerprint($response) {
    $modes = $response.modes
    if (-not $modes -or -not $modes.current -or -not $modes.daily -or -not $modes.movements) { Die 'OPTIONS_SHAPE_UNEXPECTED' }
    $fp = [ordered]@{
        current = [ordered]@{
            regions = @($modes.current.regions.options).Count; warehouses = @($modes.current.warehouses.options).Count
            owners = @($modes.current.owners.options).Count; categories = @($modes.current.categories.options).Count
            columns = @($modes.current.columns).Count; sortable = @($modes.current.sortableFields).Count
            state = $modes.current.regions.state; warehousesState = $modes.current.warehouses.state
            capabilities = (@($modes.current.capabilities | ForEach-Object { "$($_.key)=$($_.available)" }) -join ',')
        }
        daily = [ordered]@{
            countries = @($modes.daily.countries.options).Count; warehouses = @($modes.daily.warehouses.options).Count
            dispositions = @($modes.daily.dispositions.options).Count; columns = @($modes.daily.columns).Count
            capabilities = (@($modes.daily.capabilities | ForEach-Object { "$($_.key)=$($_.available)" }) -join ',')
        }
        movements = [ordered]@{
            countries = @($modes.movements.countries.options).Count; warehouses = @($modes.movements.warehouses.options).Count
            dispositions = @($modes.movements.dispositions.options).Count; eventTypes = @($modes.movements.eventTypes.options).Count
            columns = @($modes.movements.columns).Count
            capabilities = (@($modes.movements.capabilities | ForEach-Object { "$($_.key)=$($_.available)" }) -join ',')
        }
        dateLimits = $response.dateLimits; paging = $response.paging
    }
    return $fp
}
# Exactly ONE timed request per side, as instructed: no warm-up and no repeats (fba mode: GET /inventory/fba/options).
function CaptureFba([string]$name) {
    $uri = 'http://127.0.0.1:5080/api/inventory/fba/options'
    $sw = [Diagnostics.Stopwatch]::StartNew()
    $r = Request $uri
    $sw.Stop()
    if ($r.StatusCode -ne 200) { Die "OPTIONS_NOT_200:$($r.StatusCode)" }
    $bytes = BodyBytes $r
    $fp = Fingerprint ([Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json)
    Save "$name.json" ([ordered]@{
        at = [DateTimeOffset]::Now.ToString('o'); status='captured'; uri=$uri; requests=1
        timedMs = [int]$sw.ElapsedMilliseconds
        bytes = $bytes.Length; sha256 = (HashBytes $bytes)
        fingerprintSha256 = (HashText ($fp | ConvertTo-Json -Depth 10 -Compress))
        fingerprint = $fp
        note = 'Single timed request per side with no warm-up and no repeat, so a side may include its own first-request JIT/pool warm-up. It is not a steady-state figure and database time is not isolated.'
    })
    return (Load "$name.json")
}

# ---------------------------------------------------------------- ads candidate: one fixed public POST
function PostJson([string]$uri, [string]$body) {
    $headers = @{ 'X-Yfn-Local-Key' = (LocalKey); 'Accept' = 'application/json' }
    return Invoke-WebRequest -UseBasicParsing -Method Post -Uri $uri -Headers $headers -Body ([Text.Encoding]::UTF8.GetBytes($body)) -ContentType 'application/json' -TimeoutSec $PostTimeoutSec
}
function CanonicalString([string]$value) { return (ConvertTo-Json -InputObject ([string]$value) -Compress) }
# Semantic JSON: object keys sorted ordinally, numbers invariant, array order preserved. Only a path listed in
# $script:ExcludedPaths is skipped, so key order can never mask a change and no undeclared field is ignored.
function CanonicalNode($node, [string]$path) {
    if ($null -eq $node) { return 'null' }
    if ($node -is [bool]) { if ($node) { return 'true' } return 'false' }
    if ($node -is [string]) { return (CanonicalString $node) }
    if ($node -is [int] -or $node -is [long] -or $node -is [double] -or $node -is [decimal] -or $node -is [single]) {
        return ([double]$node).ToString('R', [Globalization.CultureInfo]::InvariantCulture)
    }
    if ($node -is [System.Management.Automation.PSCustomObject]) {
        $parts = @()
        foreach ($property in ($node.PSObject.Properties | Sort-Object -CaseSensitive -Property Name)) {
            $child = $path + '/' + $property.Name
            if ($script:ExcludedPaths -contains $child) { continue }
            $parts += (CanonicalString $property.Name) + ':' + (CanonicalNode $property.Value $child)
        }
        return '{' + ($parts -join ',') + '}'
    }
    if (($node -is [System.Collections.IEnumerable]) -and ($node -isnot [string])) {
        $items = @(); $index = 0
        foreach ($item in $node) { $items += (CanonicalNode $item ($path + '/' + [string]$index)); $index++ }
        return '[' + ($items -join ',') + ']'
    }
    return (CanonicalString ([string]$node))
}
function SectionNames { @('rows','count','total','page','pageSize','totals','comparison','comparisonCohort','queryEcho','coverage','source','grain','currency','asOf','lastPublishedAt','completeness','conversion','warnings','unavailableReason') }
# Per top-level section: presence, element count and a canonical hash. No response value is ever stored.
function SectionDigests($response) {
    $sections = [ordered]@{}
    foreach ($name in (SectionNames)) {
        $property = $response.PSObject.Properties[$name]
        $present = [bool]$property
        $value = $null; if ($present) { $value = $property.Value }
        $elements = $null
        if ($present -and ($value -is [System.Collections.IEnumerable]) -and ($value -isnot [string])) { $elements = @($value).Count }
        # A section that is explicitly excluded is hashed as a fixed token, so the exclusion also holds for the
        # per-section comparison. Presence and element count are still recorded.
        $canonical = '<absent>'
        if ($present) {
            if ($script:ExcludedPaths -contains ('/' + $name)) { $canonical = '<excluded>' }
            else { $canonical = CanonicalNode $value ('/' + $name) }
        }
        $sections[$name] = [ordered]@{ present=$present; elements=$elements; canonicalSha256=(HashText $canonical) }
    }
    return $sections
}
function CaptureAdsMain([string]$uri) {
    $body = $script:AdsCampaignBody
    $sw = [Diagnostics.Stopwatch]::StartNew()
    $response = PostJson $uri $body
    $sw.Stop()
    if ($response.StatusCode -ne 200) { Die "ADS_NOT_200:$($response.StatusCode)" }
    $bytes = BodyBytes $response
    $parsed = [Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json
    return [ordered]@{
        endpoint=$uri; method='POST'; requests=1; requestSha256=(HashText $body); request=$body
        timedMs=[int]$sw.ElapsedMilliseconds; bytes=$bytes.Length; sha256=(HashBytes $bytes)
        canonicalSha256=(HashText (CanonicalNode $parsed ''))
        sections=(SectionDigests $parsed)
    }
}
function CaptureAds([string]$name, [bool]$withOverview) {
    $main = CaptureAdsMain $script:AdsCampaignUri
    $overview = $null
    if ($withOverview) { $overview = CaptureAdsMain $script:AdsOverviewUri }
    Save "$name.json" ([ordered]@{
        at=[DateTimeOffset]::Now.ToString('o'); status='captured'; candidate='ads'; requests=1
        main=$main; overview=$overview; excludedPaths=$script:ExcludedPaths
        note='One POST per endpoint per side, no warm-up and no repeat. Receipts hold hashes, element counts and the fixed public request body only, never response values.'
    })
    return (Load "$name.json")
}
# Section sets are read from either an in-memory ordered dictionary or a JSON-loaded object, so the keys are
# enumerated explicitly instead of through PSObject.Properties (which lists dictionary CLR members, not entries).
function GetSectionKeys($sections) {
    if ($sections -is [System.Collections.IDictionary]) { return @($sections.Keys) }
    if ($sections -is [System.Management.Automation.PSCustomObject]) { return @($sections.PSObject.Properties | ForEach-Object { $_.Name }) }
    Die 'SECTIONS_SHAPE_UNEXPECTED'
}
function GetSection($sections, [string]$name) {
    if ($sections -is [System.Collections.IDictionary]) { return $sections[$name] }
    return $sections.$name
}
function CompareSectionSet($beforeSections, $afterSections) {
    $equal = @(); $unequal = @()
    foreach ($name in (GetSectionKeys $beforeSections)) {
        $b = GetSection $beforeSections $name
        $a = GetSection $afterSections $name
        if (-not $a) { $unequal += [ordered]@{ section=$name; reason='missingAfter' }; continue }
        $same = ($b.present -eq $a.present) -and ($b.elements -eq $a.elements) -and ($b.canonicalSha256 -eq $a.canonicalSha256)
        if ($same) { $equal += $name } else {
            $unequal += [ordered]@{ section=$name; beforeElements=$b.elements; afterElements=$a.elements
                beforeCanonicalSha256=$b.canonicalSha256; afterCanonicalSha256=$a.canonicalSha256 }
        }
    }
    return [ordered]@{ equalSections=$equal; unequalSections=$unequal }
}
function CompareAds($before, $after, [bool]$withOverview) {
    $beforeExclusions = @($before.excludedPaths); $afterExclusions = @($after.excludedPaths)
    $exclusionsMatch = (($beforeExclusions -join ',') -eq ($afterExclusions -join ','))
    $evidence = [ordered]@{
        excludedPathsBefore=$beforeExclusions; excludedPathsAfter=$afterExclusions; exclusionsMatch=$exclusionsMatch
        comparedSections=(SectionNames)
    }
    $requestChanged = ($before.main.requestSha256 -ne $after.main.requestSha256)
    $evidence['requestShaEqual'] = (-not $requestChanged)
    $strict = ($before.main.sha256 -eq $after.main.sha256)
    $canonical = ($before.main.canonicalSha256 -eq $after.main.canonicalSha256)
    $sections = CompareSectionSet $before.main.sections $after.main.sections
    $evidence['strictByteEqual'] = $strict
    $evidence['canonicalJsonEqual'] = $canonical
    $evidence['equalSectionCount'] = @($sections.equalSections).Count
    $evidence['unequalSections'] = $sections.unequalSections
    $evidence['before'] = [ordered]@{ bytes=$before.main.bytes; sha256=$before.main.sha256; timedMs=$before.main.timedMs }
    $evidence['after'] = [ordered]@{ bytes=$after.main.bytes; sha256=$after.main.sha256; timedMs=$after.main.timedMs }
    # Both sides must have been captured with the same overview choice, otherwise the overview is neither compared
    # nor silently ignored: that would quietly narrow the evidence.
    $beforeHasOverview = [bool]$before.overview
    $afterHasOverview = [bool]$after.overview
    if ($beforeHasOverview -ne $afterHasOverview) { Die 'OVERVIEW_SIDE_MISMATCH_USE_SAME_SWITCH_ON_BOTH_STEPS' }
    $withOverview = ($beforeHasOverview -and $afterHasOverview)
    $overviewDiffers = $false
    if ($withOverview) {
        $overviewSections = CompareSectionSet $before.overview.sections $after.overview.sections
        $overviewDiffers = (@($overviewSections.unequalSections).Count -ne 0) -or ($before.overview.sha256 -ne $after.overview.sha256)
        $evidence['overview'] = [ordered]@{
            strictByteEqual=($before.overview.sha256 -eq $after.overview.sha256)
            canonicalJsonEqual=($before.overview.canonicalSha256 -eq $after.overview.canonicalSha256)
            equalSectionCount=@($overviewSections.equalSections).Count
            unequalSections=$overviewSections.unequalSections
        }
    }
    $status = 'payload_different'
    if (-not $exclusionsMatch) { $status = 'exclusion_mismatch' }
    elseif ($requestChanged) { $status = 'request_changed' }
    elseif ($strict -and -not $overviewDiffers) { $status = 'identical' }
    elseif ($canonical -and -not $overviewDiffers -and @($sections.unequalSections).Count -eq 0) { $status = 'identical_modulo_key_order' }
    return [ordered]@{ status=$status; evidence=$evidence }
}
function Capture([string]$name) {
    if ($Candidate -eq 'ads') { return (CaptureAds $name ([bool]$Overview)) }
    return (CaptureFba $name)
}
# Splits an argument string into tokens, honouring double quotes, so the running command shape can be verified
# without ever storing or echoing it.
function SplitCommand([string]$command) {
    $tokens = New-Object System.Collections.Generic.List[string]
    $current = New-Object System.Text.StringBuilder
    $quoted = $false
    foreach ($ch in $command.ToCharArray()) {
        if ($ch -eq '"') { $quoted = -not $quoted; continue }
        if (-not $quoted -and [char]::IsWhiteSpace($ch)) {
            if ($current.Length -gt 0) { $tokens.Add($current.ToString()); [void]$current.Clear() }
            continue
        }
        [void]$current.Append($ch)
    }
    if ($current.Length -gt 0) { $tokens.Add($current.ToString()) }
    return $tokens.ToArray()
}
# The only accepted launch shape is: dotnet.exe <api dll> [--urls ..] [--contentRoot ..] [--environment ..].
# Anything else could not be reproduced faithfully by the rollback, so it is refused BEFORE anything is stopped.
function AcceptedShape([string[]]$tokens) {
    if ($tokens.Count -lt 2) { Die 'OLD_COMMAND_SHAPE_UNSUPPORTED' }
    if ([IO.Path]::GetFileName($tokens[0]) -ine 'dotnet.exe') { Die 'OLD_COMMAND_SHAPE_UNSUPPORTED' }
    if ([IO.Path]::GetFileName($tokens[1]) -ine 'Yfn.Workbench.Api.dll') { Die 'OLD_COMMAND_SHAPE_UNSUPPORTED' }
    $rest = @()
    if ($tokens.Count -gt 2) { $rest = @($tokens[2..($tokens.Count - 1)]) }
    if (($rest.Count % 2) -ne 0) { Die 'OLD_COMMAND_SHAPE_UNSUPPORTED_VALUE_MISSING' }
    $urls = $null; $contentRoot = $null
    for ($i = 0; $i -lt $rest.Count; $i += 2) {
        $flag = $rest[$i]; $value = $rest[$i + 1]
        if ($allowedFlags -notcontains $flag) { Die "OLD_COMMAND_FLAG_UNSUPPORTED:$flag" }
        if ($flag -eq '--urls') { $urls = $value }
        if ($flag -eq '--contentRoot') { $contentRoot = $value }
    }
    if ($urls -ne 'http://127.0.0.1:5080') { Die 'OLD_COMMAND_URLS_UNEXPECTED' }
    if (-not $contentRoot) { Die 'OLD_COMMAND_CONTENTROOT_MISSING' }
    try { $resolved = (Resolve-Path -LiteralPath $contentRoot).Path } catch { Die 'OLD_COMMAND_CONTENTROOT_UNRESOLVED' }
    if ($resolved -ne $backend) { Die 'OLD_COMMAND_CONTENTROOT_UNEXPECTED' }
    if (-not (Test-Path -LiteralPath $tokens[1])) { Die 'OLD_DLL_PATH_UNRESOLVED' }
    return [pscustomobject]@{ dll = $tokens[1]; args = $rest }
}
# The stage must be the API only: no test assembly, no symbols, no extra file, matching the build's own deps list.
function Stage() {
    $dll = Join-Path $build 'Yfn.Workbench.Api.dll'
    if (-not (Test-Path $dll)) { Die 'BUILD_OUTPUT_MISSING' }
    # The staged DLL is compiled from the whole backend tree, so it must be newer than BOTH changed modules.
    # A stale build is refused here and never rebuilt: -Candidate fba therefore requires a rebuild of build-out
    # now that AdvertisingQueries.cs has changed; the ads candidate is already current.
    foreach ($relative in @('backend/Modules/FbaInventoryQueries.cs','backend/Modules/AdvertisingQueries.cs')) {
        if ((Get-Item $dll).LastWriteTimeUtc -lt (Get-Item (Join-Path $root $relative)).LastWriteTimeUtc) { Die 'BUILD_STALE_REBUILD_NEEDED' }
    }
    $files = @('Yfn.Workbench.Api.dll','Yfn.Workbench.Api.deps.json','Yfn.Workbench.Api.runtimeconfig.json','appsettings.json')
    $deps = [IO.File]::ReadAllText((Join-Path $build 'Yfn.Workbench.Api.deps.json')) | ConvertFrom-Json
    foreach ($target in $deps.targets.PSObject.Properties.Value) {
        foreach ($library in $target.PSObject.Properties.Value) {
            if ($library.runtime) { foreach ($name in $library.runtime.PSObject.Properties.Name) { $files += [IO.Path]::GetFileName($name) } }
        }
    }
    # Exclusion names the actual test artifacts and symbols only. A substring rule such as /test|checks/ would also
    # drop a legitimate runtime assembly whose name merely contains those letters, so it is not used.
    $files = @($files | Select-Object -Unique | Where-Object {
        ($testArtifacts -notcontains $_) -and ($_ -notlike '*.pdb') -and ($_ -notmatch '[\\/]') })
    if (@($files | Where-Object { $testArtifacts -contains $_ -or $_ -like '*.pdb' }).Count -ne 0) { Die 'TEST_ARTIFACT_IN_WHITELIST' }
    foreach ($file in $files) { if (-not (Test-Path (Join-Path $build $file))) { Die "MISSING_FILE:$file" } }
    $settings = [IO.File]::ReadAllText((Join-Path $build 'appsettings.json'))
    if ($settings -match '(?i)(password|passwd|pwd|secret|apikey|api_key|accesskey|private_key)\s*["'']?\s*[:=]') { Die 'APPSETTINGS_NOT_PUBLIC' }
    $stage = Join-Path $root ('tmp/ui-performance/' + $candidateConfig.StagePrefix + (Get-Date -Format 'yyyyMMdd-HHmmss'))
    New-Item -ItemType Directory -Path $stage -ErrorAction Stop | Out-Null
    foreach ($file in $files) {
        Copy-Item -LiteralPath (Join-Path $build $file) -Destination (Join-Path $stage $file)
        if ((Get-Item (Join-Path $build $file)).Length -ne (Get-Item (Join-Path $stage $file)).Length) { Die "COPY_SIZE_MISMATCH:$file" }
    }
    if (@(Get-ChildItem -LiteralPath $stage -File).Count -ne $files.Count) { Die 'UNEXPECTED_STAGE_FILES' }
    return [pscustomobject]@{ path=$stage; files=$files }
}
function Quote([string]$value) { if ($value -match '\s') { return '"' + $value + '"' }; return $value }

# ---------------------------------------------------------------- preflight
if ($Step -eq 'preflight') {
    if (Test-Path (Join-Path $receiptDir 'prepared.json')) { Die 'ALREADY_PREPARED' }
    # Gate: the candidate's own SQL evidence must have passed before anything is staged or stopped.
    if ($Candidate -eq 'fba') {
        if (-not (Test-Path $explainReceipt)) { Die 'FBA_PLAN_STEP_NOT_RUN' }
        $plan = [IO.File]::ReadAllText($explainReceipt) | ConvertFrom-Json
        if ($plan.status -ne 'planned' -or -not $plan.ok) { Die 'FBA_PLAN_STEP_NOT_PASSED' }
        $gate = [ordered]@{ candidate='fba'; status=$plan.status; executionTimeMs=$plan.executionTimeMs; planningTimeMs=$plan.planningTimeMs }
    } else {
        if (-not (Test-Path $equalityReceipt)) { Die 'ADS_EQUALITY_STEP_NOT_RUN' }
        $eq = [IO.File]::ReadAllText($equalityReceipt) | ConvertFrom-Json
        if ($eq.status -ne 'equal' -or -not $eq.ok -or $eq.oldMinusNew -ne 0 -or $eq.newMinusOld -ne 0) { Die 'ADS_EQUALITY_NOT_PASSED' }
        if (-not (Test-Path $adsPlanReceipt)) { Die 'ADS_CANDIDATE_PLAN_STEP_NOT_RUN' }
        $cp = [IO.File]::ReadAllText($adsPlanReceipt) | ConvertFrom-Json
        if ($cp.status -ne 'planned' -or -not $cp.ok) { Die 'ADS_CANDIDATE_PLAN_NOT_PASSED' }
        $gate = [ordered]@{ candidate='ads'; status='equal'; oldRowCount=$eq.oldRowCount; newRowCount=$eq.newRowCount
            oldMinusNew=$eq.oldMinusNew; newMinusOld=$eq.newMinusOld
            candidateExecutionMs=$cp.executionTimeMs; oldExecutionMs=$cp.oldExecutionTimeMs; deltaMs=$cp.deltaMs }
    }
    if (-not (Test-Path $dotnet)) { Die 'PROJECT_DOTNET_MISSING' }
    $old = Owner 5080
    if (-not $old) { Die 'NO_API_ON_5080' }
    if ($old.executable -notlike '*dotnet.exe' -or -not $old.command -or
        -not $old.command.Contains($root) -or -not $old.command.Contains($backend)) { Die 'UNEXPECTED_API_IDENTITY' }
    if (HasCredentialShape $old.command) { Die 'OLD_COMMAND_CONTAINS_CREDENTIAL_SHAPE' }
    # Shape + DLL are derived from tokens, never from a greedy match that could span the executable path.
    $shape = AcceptedShape (SplitCommand $old.command)
    $stage = Stage
    $kept = @()
    foreach ($port in $keptPorts) { $service = Owner $port; if ($service) { $kept += $service } }
    Save 'prepared.json' ([ordered]@{
        at=[DateTimeOffset]::Now.ToString('o'); root=$root; backend=$backend; dotnet=$dotnet
        old=(Safe $old)
        oldDllPath=$shape.dll; oldArgs=$shape.args
        kept=@($kept | ForEach-Object { Safe $_ }); keptPorts=$keptPorts; stage=$stage.path; stageFiles=$stage.files
        gate=$gate
    })
    # No command text is written to any receipt: identity is compared by hash and rollback replays the accepted args.
    Write-Output ('PREPARED ' + (@{ candidate=$Candidate; oldPid=$old.pid; oldCreated=$old.created; oldArgsFlags=@($shape.args | Where-Object { $_.StartsWith('--') });
        stage=$stage.path; files=@($stage.files).Count; keptPorts=@($kept.port); gateStatus=$gate.status } | ConvertTo-Json -Compress))
    exit 0
}

$state = Load 'prepared.json'
if ($state.root -ne $root) { Die 'ROOT_MISMATCH' }

# ---------------------------------------------------------------- baseline (old process still serving)
if ($Step -eq 'baseline') {
    if (-not (Same $state.old)) { Die 'API_IDENTITY_CHANGED' }
    if (Test-Path (Join-Path $receiptDir 'before.json')) { Die 'BASELINE_ALREADY_CAPTURED' }
    $before = Capture 'before'
    Write-Output ('BASELINE ' + (@{ pid=$state.old.pid; timedMs=$before.timedMs; bytes=$before.bytes;
        sha256=$before.sha256 } | ConvertTo-Json -Compress))
    exit 0
}

# ---------------------------------------------------------------- stop (only the verified 5080 instance)
if ($Step -eq 'stop') {
    if (-not (Test-Path (Join-Path $receiptDir 'before.json'))) { Die 'STOP_REQUIRES_BASELINE' }
    if (Test-Path (Join-Path $receiptDir 'stopped.json')) { Die 'STOP_ALREADY_RECORDED' }
    if (-not (Same $state.old)) { Die 'API_IDENTITY_CHANGED' }
    Stop-Process -Id ([int]$state.old.pid) -ErrorAction Stop
    Wait-Process -Id ([int]$state.old.pid) -Timeout 15 -ErrorAction SilentlyContinue
    if (Get-CimInstance Win32_Process -Filter "ProcessId=$($state.old.pid)") { Die 'OLD_API_STILL_ALIVE' }
    if (Owner 5080) { Die 'PORT_STILL_IN_USE' }
    foreach ($s in $state.kept) { if (-not (Same $s)) { Die "KEPT_SERVICE_CHANGED:$($s.port)" } }
    Save 'stopped.json' ([ordered]@{ at=[DateTimeOffset]::Now.ToString('o'); oldPid=$state.old.pid; portFree=$true; keptUnchanged=$true })
    Write-Output 'STOPPED: 5080 free; frontend, 5091 and tunnels unchanged.'
    exit 0
}

# ---------------------------------------------------------------- start (parent runs this in background)
if ($Step -eq 'start') {
    $stopped = Load 'stopped.json'
    if (-not $stopped.portFree -or (Owner 5080)) { Die 'START_NOT_SAFE' }
    $env:ASPNETCORE_ENVIRONMENT = 'Development'
    $env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
    Set-Location -LiteralPath $state.backend
    & $state.dotnet (Join-Path $state.stage 'Yfn.Workbench.Api.dll') --urls http://127.0.0.1:5080 --contentRoot $state.backend 2>&1 |
        Tee-Object -FilePath (Join-Path $receiptDir 'api.log')
    exit $LASTEXITCODE
}

# ---------------------------------------------------------------- verify (after the candidate is started)
if ($Step -eq 'verify') {
    $live = Owner 5080
    if (-not $live -or -not $live.command -or -not $live.command.Contains((Join-Path $state.stage 'Yfn.Workbench.Api.dll'))) {
        Save 'verify.json' ([ordered]@{ at=[DateTimeOffset]::Now.ToString('o'); status='start_failed'; owner=(Safe $live); next='run rollback' })
        Die 'CANDIDATE_NOT_RUNNING'
    }
    $deadline = (Get-Date).AddSeconds(60); $healthy = $false
    while ((Get-Date) -lt $deadline) {
        if (HealthOk) { $healthy = $true; break }
        Start-Sleep -Seconds 2
    }
    if (-not $healthy) {
        Save 'verify.json' ([ordered]@{ at=[DateTimeOffset]::Now.ToString('o'); status='health_failed'; owner=(Safe $live); next='run rollback' })
        Die 'HEALTH_FAILED'
    }
    $before = Load 'before.json'
    $after = Capture 'after'
    if ($Candidate -eq 'fba') {
        $strict = ($before.sha256 -eq $after.sha256)
        $fingerprintEqual = ($before.fingerprintSha256 -eq $after.fingerprintSha256)
        $status = if ($strict) { 'identical' } elseif ($fingerprintEqual) { 'equivalent_structure_values_differ' } else { 'payload_different' }
        $evidence = [ordered]@{
            strictByteEqual = $strict; structuralFingerprintEqual = $fingerprintEqual
            before = [ordered]@{ timedMs=$before.timedMs; bytes=$before.bytes; sha256=$before.sha256 }
            after = [ordered]@{ timedMs=$after.timedMs; bytes=$after.bytes; sha256=$after.sha256 }
        }
    } else {
        $comparison = CompareAds $before $after ([bool]$Overview)
        $status = $comparison.status
        $evidence = $comparison.evidence
    }
    foreach ($s in $state.kept) { if (-not (Same $s)) { Die "KEPT_SERVICE_CHANGED:$($s.port)" } }
    Save 'verify.json' ([ordered]@{
        at=[DateTimeOffset]::Now.ToString('o'); status=$status; candidate=$Candidate; pid=$live.pid; stage=$state.stage
        evidence=$evidence
        note='One timed request per side, no warm-up and no repeat. Local HTTP wall time; database time is not isolated. Receipts hold hashes and element counts only, never response values.'
    })
    Write-Output ('VERIFIED ' + (@{ candidate=$Candidate; status=$status } | ConvertTo-Json -Compress))
    if ($status -eq 'payload_different') { exit 3 }
    exit 0
}

# ---------------------------------------------------------------- rollback (replay the accepted old args)
if ($Step -eq 'rollback') {
    if (-not $state.oldDllPath) { Die 'ROLLBACK_HAS_NO_VERIFIED_DLL' }
    if (-not $state.oldArgs) { Die 'ROLLBACK_HAS_NO_ACCEPTED_ARGS' }
    $live = Owner 5080
    if ($live) {
        if (-not $live.command -or -not $live.command.Contains((Join-Path $state.stage 'Yfn.Workbench.Api.dll'))) { Die 'PORT_NOT_CANDIDATE' }
        Stop-Process -Id $live.pid -ErrorAction Stop
        Wait-Process -Id $live.pid -Timeout 15 -ErrorAction SilentlyContinue
        if (Owner 5080) { Die 'PORT_STILL_IN_USE' }
    }
    $env:ASPNETCORE_ENVIRONMENT = 'Development'
    $arguments = (@($state.oldDllPath) + @($state.oldArgs)) | ForEach-Object { Quote $_ }
    Start-Process -FilePath $state.dotnet -WorkingDirectory $state.backend -PassThru -ArgumentList ($arguments -join ' ') | Out-Null
    $deadline = (Get-Date).AddSeconds(60); $ok = $false
    while ((Get-Date) -lt $deadline) {
        if (HealthOk) { $ok = $true; break }
        Start-Sleep -Seconds 2
    }
    $now = Owner 5080
    Save 'rolled-back.json' ([ordered]@{ at=[DateTimeOffset]::Now.ToString('o'); restored=$ok; owner=(Safe $now); dll=$state.oldDllPath })
    if (-not $ok) { Die 'ROLLBACK_HEALTH_FAILED_MANUAL_RESTORE_REQUIRED' }
    Write-Output ('ROLLED BACK ' + (@{ pid=$now.pid; dll=$state.oldDllPath } | ConvertTo-Json -Compress))
    exit 0
}
