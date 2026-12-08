param([Parameter(Mandatory=$true)][ValidateSet('prepare','stop','start','verify')][string]$Step,
    [string]$ReceiptName = 'ads-fix-activation', [string]$BuildName = 'ads-fix-checks/backend')
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
$receiptDir = Join-Path $env:PI_SCRATCH_DIR $ReceiptName
New-Item -ItemType Directory -Path $receiptDir -Force | Out-Null
function Save($name, $value) { [IO.File]::WriteAllText((Join-Path $receiptDir $name), ($value | ConvertTo-Json -Depth 30), [Text.UTF8Encoding]::new($false)) }
function Load($name) { [IO.File]::ReadAllText((Join-Path $receiptDir $name)) | ConvertFrom-Json }
function Owner([int]$port) {
    $ids = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique)
    if ($ids.Count -gt 1) { throw "MULTIPLE_LISTENERS:$port" }
    if ($ids.Count -eq 0) { return $null }
    $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($ids[0])"
    if (-not $p) { throw "PROCESS_MISSING:$port" }
    return [pscustomobject]@{ port=$port; pid=[int]$p.ProcessId; created=$p.CreationDate.ToUniversalTime().ToString('o'); executable=$p.ExecutablePath; command=$p.CommandLine }
}
function Same($expected) {
    $live = Owner ([int]$expected.port)
    return $live -and $live.pid -eq $expected.pid -and $live.created -eq $expected.created -and $live.executable -eq $expected.executable -and $live.command -ceq $expected.command
}
function Keep($state) {
    foreach ($s in $state.kept) {
        if (-not (Same $s)) { throw "KEPT_SERVICE_CHANGED:$($s.port)" }
    }
}
if ($Step -eq 'prepare') {
    if (Test-Path (Join-Path $receiptDir 'prepared.json')) { throw 'ALREADY_PREPARED' }
    $old = Owner 5080
    $backend = Join-Path $root 'backend'
    if ($old -and ($old.executable -notlike '*dotnet.exe' -or $old.command -notmatch 'Yfn\.Workbench\.Api\.dll' -or -not $old.command.Contains($root) -or -not $old.command.Contains($backend) -or -not $old.command.Contains('http://127.0.0.1:5080'))) { throw 'UNEXPECTED_API_IDENTITY' }
    $kept = @(); foreach ($port in @(5174,15433,15701,15434)) { $service = Owner $port; if ($service) { $kept += $service } }
    $build = Join-Path $env:PI_SCRATCH_DIR $BuildName
    $dll = Join-Path $build 'Yfn.Workbench.Api.dll'
    foreach ($relative in @('backend/Modules/AdvertisingWorkflowQueries.cs','backend/Modules/AdvertisingQueries.cs','backend/Infrastructure/JevProviderTransport.cs','backend/Modules/JevJudgementQueries.cs')) {
        if ((Get-Item $dll).LastWriteTimeUtc -lt (Get-Item (Join-Path $root $relative)).LastWriteTimeUtc) { throw 'BUILD_STALE' }
    }
    $files = @('Yfn.Workbench.Api.dll','Yfn.Workbench.Api.deps.json','Yfn.Workbench.Api.runtimeconfig.json','appsettings.json')
    $deps = [IO.File]::ReadAllText((Join-Path $build 'Yfn.Workbench.Api.deps.json')) | ConvertFrom-Json
    foreach ($target in $deps.targets.PSObject.Properties.Value) {
        foreach ($library in $target.PSObject.Properties.Value) {
            if ($library.runtime) { foreach ($name in $library.runtime.PSObject.Properties.Name) { $files += [IO.Path]::GetFileName($name) } }
        }
    }
    $files = @($files | Select-Object -Unique)
    $settings = [IO.File]::ReadAllText((Join-Path $build 'appsettings.json'))
    if ($settings -match '(?i)(password|passwd|pwd|secret|apikey|api_key|accesskey|private_key)["'']?\s*[:=]') { throw 'APPSETTINGS_NOT_PUBLIC' }
    foreach ($file in $files) {
        if ($file -match '(?i)private|secret|test|\.pdb$|[\\/]') { throw 'UNSAFE_RUNTIME_FILE' }
        if (-not (Test-Path (Join-Path $build $file))) { throw "MISSING_FILE:$file" }
    }
    $stage = Join-Path $root ('tmp/ads-global-fix-activation/api-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
    New-Item -ItemType Directory -Path $stage -ErrorAction Stop | Out-Null
    foreach ($file in $files) {
        Copy-Item -LiteralPath (Join-Path $build $file) -Destination (Join-Path $stage $file)
        if ((Get-Item (Join-Path $build $file)).Length -ne (Get-Item (Join-Path $stage $file)).Length) { throw "COPY_SIZE_MISMATCH:$file" }
    }
    if (@(Get-ChildItem -LiteralPath $stage -File).Count -ne $files.Count) { throw 'UNEXPECTED_STAGE_FILES' }
    Save 'prepared.json' @{at=[DateTimeOffset]::Now.ToString('o'); root=$root; old=$old; kept=$kept; stage=$stage; files=$files; dotnet=(Join-Path $root 'private/tools/dotnet/dotnet.exe'); backend=$backend}
    Write-Output ('PREPARED ' + (@{oldPid=$(if($old){$old.pid}else{$null}); keptPorts=@($kept.port); stage=$stage; files=$files} | ConvertTo-Json -Compress))
    exit 0
}
$state = Load 'prepared.json'
if ($state.root -ne $root) { throw 'ROOT_MISMATCH' }
Keep $state
if ($Step -eq 'stop') {
    if (Test-Path (Join-Path $receiptDir 'stopped.json')) { throw 'STOP_ALREADY_RECORDED' }
    if ($state.old) {
        if (-not (Same $state.old)) { throw 'API_IDENTITY_CHANGED' }
        Stop-Process -Id ([int]$state.old.pid) -ErrorAction Stop
        Wait-Process -Id ([int]$state.old.pid) -Timeout 15 -ErrorAction SilentlyContinue
        if (Get-CimInstance Win32_Process -Filter "ProcessId=$($state.old.pid)") { throw 'OLD_API_STILL_ALIVE' }
    }
    if (Owner 5080) { throw 'PORT_STILL_IN_USE' }
    Keep $state
    Save 'stopped.json' @{at=[DateTimeOffset]::Now.ToString('o'); oldPid=$state.old.pid; portFree=$true; keptUnchanged=$true}
    Write-Output 'STOPPED: API port free; frontend and tunnels unchanged.'
    exit 0
}
if ($Step -eq 'start') {
    $stopped = Load 'stopped.json'
    if (-not $stopped.portFree -or (Owner 5080)) { throw 'START_NOT_SAFE' }
    $env:ASPNETCORE_ENVIRONMENT = 'Development'
    $env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
    Set-Location -LiteralPath $state.backend
    & $state.dotnet (Join-Path $state.stage 'Yfn.Workbench.Api.dll') --urls http://127.0.0.1:5080 --contentRoot $state.backend 2>&1 | Tee-Object -FilePath (Join-Path $receiptDir 'api.log')
    exit $LASTEXITCODE
}
if ($Step -eq 'verify') {
    $live = Owner 5080
    if (-not $live -or -not $live.command.Contains((Join-Path $state.stage 'Yfn.Workbench.Api.dll'))) { throw 'CANDIDATE_NOT_RUNNING' }
    $response = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:5080/api/health' -TimeoutSec 30
    $health = $response.Content | ConvertFrom-Json
    if ($response.StatusCode -ne 200 -or $health.status -ne 'ok') { throw 'HEALTH_FAILED' }
    Keep $state
    $runtimePath = Join-Path $root 'private/local-runtime.json'
    $runtime = [IO.File]::ReadAllText($runtimePath) | ConvertFrom-Json
    $entries = @($runtime.processes | Where-Object { $_.name -eq 'local-api' })
    if ($entries.Count -ne 1) { throw 'RUNTIME_API_ENTRY_AMBIGUOUS' }
    $entries[0].pid = $live.pid
    $runtime | Add-Member -NotePropertyName apiUpdatedAt -NotePropertyValue ([DateTimeOffset]::Now.ToString('o')) -Force
    [IO.File]::WriteAllText($runtimePath, ($runtime | ConvertTo-Json -Depth 50), [Text.UTF8Encoding]::new($false))
    $receipt = @{at=[DateTimeOffset]::Now.ToString('o'); pid=$live.pid; stage=$state.stage; httpStatus=$response.StatusCode; health=$health.status; keptUnchanged=$true; runtimePidUpdated=$true}
    Save 'verified.json' $receipt
    Write-Output ('VERIFIED ' + ($receipt | ConvertTo-Json -Compress))
}
