param(
    [Parameter(Mandatory = $true)][string]$BuildPath,
    [string]$ReceiptDir = ''
)

# STEP 01 PERFORMANCE GOALS: stage the accepted .NET API build, pin the 0029 migration hash and record the exact live
# identities. NOTHING is stopped or started, no database is contacted and no endpoint is called.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy\local\performance-goals\prepare.ps1 `
#       -BuildPath "$env:PI_SCRATCH_DIR\performance-goals-activation-build" `
#       -ReceiptDir "$env:PI_SCRATCH_DIR\performance-goals-activation"
#
# Whitelist: Yfn.Workbench.Api.dll + deps.json + runtimeconfig.json + public appsettings.json + every runtime asset
# named by deps.json (flattened file name). No directory, PDB, test assembly, private file or tmp file is copied; the
# whole build tree is never copied. The stage is the durable tmp/performance-goals-activation/api-<timestamp>.
# The receipt keeps process attributes, file hashes and schema metadata only: no environment value, no secret.
#
# Gates: the DLL is not older than any backend source; appsettings.json carries no secret; the staged DLL contains the
# performance-goals route literals (this is the goals build); 5080/5174/15433/15701/15434 identities are recorded so the
# later steps can prove nothing unfamiliar was touched.

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..')).Path
. (Join-Path $PSScriptRoot 'common.ps1')

$backend = Join-Path $root 'backend'
$receiptDir = Get-GoalsReceiptDirectory $ReceiptDir
$preparedPath = Join-Path $receiptDir '01-prepared.json'
if (Test-Path -LiteralPath $preparedPath) { throw 'PREPARED_RECEIPT_ALREADY_EXISTS' }

$migration = Get-MigrationRecord $root

$source = (Resolve-Path -LiteralPath $BuildPath).Path
$requiredNames = @('Yfn.Workbench.Api.dll', 'Yfn.Workbench.Api.deps.json', 'Yfn.Workbench.Api.runtimeconfig.json', 'appsettings.json')
foreach ($name in $requiredNames) {
    if (-not (Test-Path -LiteralPath (Join-Path $source $name))) { throw ('BUILD_FILE_MISSING:' + $name) }
}

# Freshness: the DLL must not be older than any backend source or project file (bin/obj/node_modules excluded).
$sources = @(Get-ChildItem -LiteralPath $backend -Recurse -File -Include '*.cs', '*.csproj' -ErrorAction SilentlyContinue |
    Where-Object { $_.FullName -notmatch '\\(bin|obj|node_modules)\\' })
if ($sources.Count -eq 0) { throw 'BACKEND_SOURCE_MISSING' }
$newestSource = @($sources | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1)[0]
$dllInfo = Get-Item -LiteralPath (Join-Path $source 'Yfn.Workbench.Api.dll')
if ($dllInfo.LastWriteTimeUtc -lt $newestSource.LastWriteTimeUtc) { throw ('BUILD_IS_STALE:' + $newestSource.FullName) }

# The copied appsettings.json must be the public one: a secret-bearing file is never staged.
$appsettingsText = [IO.File]::ReadAllText((Join-Path $source 'appsettings.json'))
if ($appsettingsText -match '(?i)(password|passwd|pwd|secret|apikey|api_key|accesskey|private_key)["'']?\s*[:=]') {
    throw 'BUILD_APPSETTINGS_NOT_PUBLIC'
}

# deps.json runtime assets, flattened to a file name and validated before any copy.
$deps = [IO.File]::ReadAllText((Join-Path $source 'Yfn.Workbench.Api.deps.json')) | ConvertFrom-Json
$files = @($requiredNames)
foreach ($target in $deps.targets.PSObject.Properties.Value) {
    foreach ($library in $target.PSObject.Properties.Value) {
        if ($library.runtime) {
            foreach ($name in $library.runtime.PSObject.Properties.Name) { $files += [IO.Path]::GetFileName($name) }
        }
    }
}
$files = @($files | Select-Object -Unique)
foreach ($name in $files) {
    if ($name -match '[\\/]') { throw ('UNSAFE_MANIFEST_ENTRY:' + $name) }
    if ($name -match '(?i)private|secret|test|\.pdb$|\.xml$|^tmp') { throw ('UNSAFE_MANIFEST_ENTRY:' + $name) }
    if (-not (Test-Path -LiteralPath (Join-Path $source $name))) { throw ('MISSING_BUILD_FILE:' + $name) }
}

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$stageRoot = Join-Path $root 'tmp/performance-goals-activation'
$stage = Join-Path $stageRoot ('api-' + $stamp)
if (Test-Path -LiteralPath $stage) { throw 'STAGE_ALREADY_EXISTS' }
New-Item -ItemType Directory -Path $stage -Force -ErrorAction Stop | Out-Null
$hashes = @()
foreach ($name in $files) {
    Copy-Item -LiteralPath (Join-Path $source $name) -Destination (Join-Path $stage $name)
    $stageHash = Get-FileSha256 (Join-Path $stage $name)
    if ((Get-FileSha256 (Join-Path $source $name)) -ne $stageHash) { throw ('COPY_HASH_MISMATCH:' + $name) }
    $hashes += [ordered]@{ name = $name; sha256 = $stageHash }
}
if (@(Get-ChildItem -LiteralPath $stage -File).Count -ne $files.Count) { throw 'STAGE_FILE_COUNT_MISMATCH' }
if (@(Get-ChildItem -LiteralPath $stage -Directory).Count -ne 0) { throw 'STAGE_SUBDIRECTORY_PRESENT' }

# This candidate must be the build that actually serves /api/performance-goals.
$stageDll = Join-Path $stage 'Yfn.Workbench.Api.dll'
$moduleMarkers = Test-GoalsModuleMarkers $stageDll
if (-not $moduleMarkers.ok) { throw ('CANDIDATE_MODULE_MISSING:' + ($moduleMarkers.missing -join ',')) }

# Frontend sources this backend contract is paired with. Recorded only so step 07 can prove the running Vite serves
# them; nothing is built or written here.
$frontendFiles = @()
foreach ($relative in @('frontend/src/router/index.ts', 'frontend/src/api/performanceGoals.ts',
    'frontend/src/types/performanceGoals.ts', 'frontend/src/views/goals/PerformanceGoalsView.vue')) {
    $path = Join-Path $root $relative
    if (-not (Test-Path -LiteralPath $path)) { throw ('FRONTEND_FILE_MISSING:' + $relative) }
    $frontendFiles += [ordered]@{ path = $relative; sha256 = (Get-FileSha256 $path) }
}

# ---------------------------------------------------------------- live identities (nothing is changed)

$services = @()
foreach ($target in @(
    @{ name = 'local-api'; port = 5080 },
    @{ name = 'local-web'; port = 5174 },
    @{ name = 'db-tunnel'; port = 15433 },
    @{ name = 'ql-tunnel'; port = 15701 },
    @{ name = 'redis-tunnel'; port = 15434 })) {
    $services += Get-ServiceRecord $target.name $target.port
}
$apiRecord = @($services | Where-Object { $_.name -eq 'local-api' })[0]
$webRecord = @($services | Where-Object { $_.name -eq 'local-web' })[0]

# Vite and the tunnels may be absent; a present one must still look like the expected process.
if ($webRecord.present -eq $true) {
    if ([IO.Path]::GetFileName($webRecord.executable) -notmatch '(?i)^node') { throw 'WEB_EXECUTABLE_UNEXPECTED' }
    if ($webRecord.commandLine -notmatch '(?i)vite' -or $webRecord.commandLine -notmatch '5174') { throw 'WEB_IDENTITY_UNEXPECTED' }
}
foreach ($tunnel in @($services | Where-Object { $_.name -like '*-tunnel' -and $_.present -eq $true })) {
    if ($tunnel.commandLine -notmatch '(?i)ssh' -or $tunnel.commandLine -notmatch [string]$tunnel.port) {
        throw ('TUNNEL_IDENTITY_UNEXPECTED:' + $tunnel.name)
    }
}

# The current API command must be the expected project .NET API with a parseable DLL, urls and content root.
$old = $null
$startOnly = $true
if ($apiRecord.present -eq $true) {
    $startOnly = $false
    $live = Get-ProcessEntry ([int]$apiRecord.pid)
    $rawCommand = [string]$live.CommandLine
    if ([IO.Path]::GetFileName([string]$live.ExecutablePath) -notin @('dotnet.exe', 'Yfn.Workbench.Api.exe')) {
        throw 'API_EXECUTABLE_UNEXPECTED'
    }
    $tokens = Split-CommandLine $rawCommand
    if ($tokens.Count -lt 2) { throw 'API_COMMAND_UNREADABLE' }
    $dllToken = $null
    foreach ($token in $tokens) {
        if ($token -match '(?i)Yfn\.Workbench\.Api\.dll$') { $dllToken = $token; break }
    }
    if (-not $dllToken) { throw 'API_DLL_UNRECOGNISED' }
    $oldDll = if ([IO.Path]::IsPathRooted($dllToken)) { $dllToken } else { Join-Path (Split-Path -Parent ([string]$live.ExecutablePath)) $dllToken }
    if (-not (Test-Path -LiteralPath $oldDll)) { throw 'OLD_DLL_MISSING' }
    $oldUrl = Get-CommandLineArgument $tokens '--urls'
    if (-not $oldUrl) { throw 'API_URLS_UNKNOWN' }
    if ($oldUrl.TrimEnd('/') -ne 'http://127.0.0.1:5080') { throw 'API_URLS_UNEXPECTED' }
    $oldContent = Get-CommandLineArgument $tokens '--contentRoot'
    if (-not $oldContent) { throw 'API_CONTENT_ROOT_UNKNOWN' }
    if (-not [string]::Equals($oldContent.TrimEnd('\'), $backend.TrimEnd('\'), [StringComparison]::OrdinalIgnoreCase)) {
        throw 'API_CONTENT_ROOT_UNEXPECTED'
    }
    $old = [ordered]@{
        pid = [int]$apiRecord.pid
        createdAt = $apiRecord.createdAt
        executable = $apiRecord.executable
        commandLine = $apiRecord.commandLine
        commandLineSha256 = $apiRecord.commandLineSha256
        dll = $oldDll
        dllSha256 = (Get-FileSha256 $oldDll)
        urls = $oldUrl
        contentRoot = $oldContent
    }
}

# SDK/runtime host resolution: the live executable of the same project API first, then the project tool, then PATH.
$dotnet = $null
foreach ($candidate in @(
    @{ path = $(if ($apiRecord.present -eq $true) { [string]$apiRecord.executable } else { '' }); source = 'live-api-executable' },
    @{ path = (Join-Path $root 'private/tools/dotnet/dotnet.exe'); source = 'project-tools' })) {
    if ([IO.Path]::GetFileName($candidate.path) -eq 'dotnet.exe' -and (Test-Path -LiteralPath $candidate.path)) { $dotnet = $candidate; break }
}
if (-not $dotnet) {
    $command = Get-Command dotnet -ErrorAction SilentlyContinue
    if ($command) { $dotnet = @{ path = [string]$command.Source; source = 'path-lookup' } }
}
if (-not $dotnet) { throw 'DOTNET_NOT_FOUND' }

$candidateArguments = @($stageDll, '--urls', 'http://127.0.0.1:5080', '--contentRoot', $backend)

# private/local-runtime.json is read for a pid cross-check only; its content is never echoed, copied or stored.
$runtimePath = Join-Path $root 'private/local-runtime.json'
$runtimeApiEntryCount = $null
$runtimeApiPidMatches = $null
if (Test-Path -LiteralPath $runtimePath) {
    $runtime = [IO.File]::ReadAllText($runtimePath) | ConvertFrom-Json
    $runtimeEntries = @($runtime.processes | Where-Object { $_.name -eq 'local-api' })
    $runtimeApiEntryCount = $runtimeEntries.Count
    if ($runtimeEntries.Count -eq 1 -and $apiRecord.present -eq $true) {
        $runtimeApiPidMatches = ([int]$runtimeEntries[0].pid -eq [int]$apiRecord.pid)
    }
}

$receipt = [ordered]@{
    at = [DateTimeOffset]::Now.ToString('o')
    phase = 'performance-goals 01 prepare'
    root = $root
    build = $source
    freshness = 'dll not older than any backend .cs/.csproj'
    dllMtime = $dllInfo.LastWriteTimeUtc.ToString('o')
    newestSource = $newestSource.FullName
    newestSourceMtime = $newestSource.LastWriteTimeUtc.ToString('o')
    stage = $stage
    dll = $stageDll
    files = $files
    hashes = $hashes
    moduleMarkers = $moduleMarkers
    migration = $migration
    frontend = $frontendFiles
    dotnet = $dotnet
    startOnly = $startOnly
    old = $old
    candidate = [ordered]@{ dll = $stageDll; arguments = $candidateArguments }
    rollback = [ordered]@{ dll = $(if ($old) { [string]$old.dll } else { $null })
        arguments = $(if ($old) { @([string]$old.dll, '--urls', 'http://127.0.0.1:5080', '--contentRoot', $backend) } else { $null })
        note = 'derived now from the current backend content root and the current private configuration, not from any historical configuration' }
    services = $services
    runtime = [ordered]@{ path = $runtimePath; localApiEntryCount = $runtimeApiEntryCount; localApiPidMatches = $runtimeApiPidMatches }
    ok = $true
}
Write-ReceiptFile $preparedPath $receipt
Write-Output ('PREPARED stage=' + $stage + ' files=' + $files.Count + ' startOnly=' + $startOnly +
    ' apiPid=' + $(if ($apiRecord.present -eq $true) { $apiRecord.pid } else { 'none' }) +
    ' webPresent=' + $webRecord.present + ' dotnet=' + $dotnet.path +
    ' migrationSha256=' + $migration.sha256 + ' receipt=' + $preparedPath)
