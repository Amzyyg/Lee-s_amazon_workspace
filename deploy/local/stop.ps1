# Stop only the three local processes recorded by this project's start.cjs.
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$receipt = Join-Path $root 'private/local-runtime.json'
if (-not (Test-Path -LiteralPath $receipt)) { Write-Output 'No local runtime receipt.'; return }
$runtime = Get-Content -LiteralPath $receipt -Raw -Encoding UTF8 | ConvertFrom-Json
$unixRoot = $root.Replace('\', '/') -replace '^([A-Za-z]):', '/$1'
$verified = @()
foreach ($item in $runtime.processes) {
    $process = Get-CimInstance Win32_Process -Filter "ProcessId=$([int]$item.pid)"
    if (-not $process) { continue }
    $expected = switch ($item.name) {
        'local-web' { $root.Replace('\', '/') + '/frontend/node_modules/vite/bin/vite.js' }
        'local-api' { $root.Replace('\', '/') + '/backend/bin/Debug/net10.0/Yfn.Workbench.Api.dll' }
        'local-db-tunnel' { $unixRoot + '/private/new-server/known_hosts' }
        default { throw 'Unknown process in project runtime receipt; stopped nothing.' }
    }
    $command = ([string]$process.CommandLine).Replace('\', '/')
    if ($command.IndexOf($expected, [StringComparison]::OrdinalIgnoreCase) -lt 0) {
        throw 'Recorded PID no longer matches the project; stopped nothing.'
    }
    $verified += $process
}
[array]::Reverse($verified)
foreach ($process in $verified) { Stop-Process -Id $process.ProcessId }
Remove-Item -LiteralPath $receipt
Write-Output 'Stopped only this local preview. Old workbench, servers and Qinglong unchanged.'
