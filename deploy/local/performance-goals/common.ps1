# Shared helpers for the performance-goals local activation pack (deploy/local/performance-goals).
#
# The generic local-activation helpers (receipt files, hashing, masked command line, loopback port owner, live process
# identity, staged-file completeness, JSON dot-path lookup, one bounded GET) are maintained in
# deploy/local/business-diagnostics/common.ps1 and are reused here instead of being copied. That file is read-only for
# this pack and is never modified. Nothing in this file (or in its import) starts, stops, kills or connects to anything.
#
# No private configuration value is ever printed, logged, receipted or copied by these helpers.

$sharedHelpers = Join-Path $PSScriptRoot '../business-diagnostics/common.ps1'
if (-not (Test-Path -LiteralPath $sharedHelpers)) {
    throw 'SHARED_HELPER_MISSING:deploy/local/business-diagnostics/common.ps1'
}
. $sharedHelpers

function Get-GoalsReceiptDirectory([string]$Path) {
    if (-not $Path) {
        if (-not $env:PI_SCRATCH_DIR) { throw 'RECEIPT_DIR_REQUIRED' }
        $Path = Join-Path $env:PI_SCRATCH_DIR 'performance-goals-activation'
    }
    return Get-ReceiptDirectory $Path
}

# A performance-goals build must contain the module route literals. .NET stores string literals as UTF-16LE inside the
# assembly metadata, so an exact byte search of the staged DLL proves the candidate is this build without loading,
# loading-into-AppDomain or executing it. Latin-1 is used as a byte-preserving view so the search is a single string
# operation rather than a per-byte PowerShell loop.
function Test-GoalsModuleMarkers([string]$DllPath) {
    $bytes = [IO.File]::ReadAllBytes($DllPath)
    $latin1 = [Text.Encoding]::GetEncoding(28591)
    $haystack = $latin1.GetString($bytes)
    $markers = @('/api/performance-goals/options', '/api/performance-goals/roster/', '/api/performance-goals/plan/',
        '/api/performance-goals/dashboard', '/api/performance-goals/audit')
    $missing = @()
    foreach ($marker in $markers) {
        $needle = $latin1.GetString([Text.Encoding]::Unicode.GetBytes($marker))
        if (-not $haystack.Contains($needle)) { $missing += $marker }
    }
    return [ordered]@{
        dll = $DllPath
        markers = $markers
        missing = $missing
        ok = ($missing.Count -eq 0)
    }
}

# The migration file is the only schema change this pack applies; its hash is pinned by prepare and re-compared by every
# database step so a file edited mid-activation cannot be applied silently.
function Get-MigrationRecord([string]$Root) {
    $path = Join-Path $Root 'database/migrations/0029_performance_goals.sql'
    if (-not (Test-Path -LiteralPath $path)) { throw 'MIGRATION_FILE_MISSING:0029_performance_goals.sql' }
    $bytes = [IO.File]::ReadAllBytes($path)
    return [ordered]@{
        path = 'database/migrations/0029_performance_goals.sql'
        sha256 = (Get-FileSha256 $path)
        bytes = $bytes.Length
    }
}
