# Run with the project-local SDK; no global environment or server changes.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$dotnet = Join-Path $root 'private/tools/dotnet/dotnet.exe'
if (-not (Test-Path -LiteralPath $dotnet)) { throw 'Project-local .NET SDK is missing; see docs/DEVELOPMENT.md.' }
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:DOTNET_CLI_HOME = Join-Path $root 'private/tools/dotnet-home'
$env:NUGET_PACKAGES = Join-Path $root 'private/tools/nuget-packages'
Push-Location $PSScriptRoot
try {
    & $dotnet run --launch-profile Yfn
    if ($LASTEXITCODE -ne 0) { throw 'API process failed; see console output.' }
} finally {
    Pop-Location
}
