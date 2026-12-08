param(
    [string]$Username = 'admin',
    [switch]$Reset
)

# ADMIN LOGIN SETUP (single administrator, local, explicit).
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy\local\admin-login\set-admin.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy\local\admin-login\set-admin.ps1 -Reset
#
# This script never runs on its own and is never called by the application. It asks for the password twice with masked
# input, derives a salted PBKDF2-HMAC-SHA256 hash (600000 iterations, 16-byte salt, 32-byte hash - the values the API
# reads back), and writes ONLY private/admin-login.json inside this project. It refuses to replace an existing file
# unless -Reset is given explicitly, and it has no password argument: the secret never appears on a command line, in
# the console echo, in a log or in the written file.
#
# ASCII only on purpose: Windows PowerShell 5.1 reads a BOM-less script in the ANSI code page, so non-ASCII messages
# could corrupt the parse. Chinese guidance lives in docs/admin-login.md instead.
#
# Contract, rotation and deployment: docs/admin-login.md.

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$iterations = 600000
$saltBytes = 16
$hashBytes = 32
$minimumPasswordLength = 12
$maximumPasswordLength = 256

if ([Console]::IsInputRedirected -or -not [Environment]::UserInteractive) {
    throw 'INTERACTIVE_CONSOLE_REQUIRED: run this in an interactive local console; pipes and automation are not supported.'
}

$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..\..')).Path
$privateDirectory = Join-Path $root 'private'
$target = Join-Path $privateDirectory 'admin-login.json'

$Username = $Username.Trim()
if ($Username.Length -lt 1 -or $Username.Length -gt 64 -or $Username -match '[\x00-\x1f\x7f]') {
    throw 'USERNAME_INVALID: the username needs 1-64 characters and no control character.'
}
if (Test-Path -LiteralPath $target) {
    if (-not $Reset) {
        throw 'ADMIN_LOGIN_EXISTS: private\admin-login.json already exists; pass -Reset to replace it explicitly.'
    }
    Write-Output ('ADMIN_LOGIN_RESET: replacing the existing administrator credential at ' + $target)
}

function Read-MaskedValue([string]$Prompt) {
    $secure = Read-Host -Prompt $Prompt -AsSecureString
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
    finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
        $secure.Dispose()
    }
}

$password = Read-MaskedValue 'Administrator password (input hidden)'
$confirmation = Read-MaskedValue 'Repeat the same password (input hidden)'

$samePassword = [string]::Equals($password, $confirmation, [StringComparison]::Ordinal)
$confirmation = ''
$validPassword = $password.Length -ge $minimumPasswordLength -and
    $password.Length -le $maximumPasswordLength -and
    $password -notmatch '[\x00-\x1f\x7f]' -and
    [string]::Equals($password, $password.Trim(), [StringComparison]::Ordinal)

if (-not $samePassword) {
    $password = ''
    throw 'PASSWORD_MISMATCH: the two entries differ; nothing was written.'
}
if (-not $validPassword) {
    $password = ''
    throw ('PASSWORD_INVALID: the password needs ' + $minimumPasswordLength + '-' + $maximumPasswordLength +
        ' characters, no control character and no leading or trailing space.')
}

$salt = [byte[]]::new($saltBytes)
$random = [System.Security.Cryptography.RNGCryptoServiceProvider]::new()
try { $random.GetBytes($salt) } finally { $random.Dispose() }

$derive = [System.Security.Cryptography.Rfc2898DeriveBytes]::new(
    [Text.Encoding]::UTF8.GetBytes($password), $salt, $iterations, [System.Security.Cryptography.HashAlgorithmName]::SHA256)
try { $hash = $derive.GetBytes($hashBytes) } finally { $derive.Dispose() }
$password = ''

$document = [ordered]@{
    version    = 1
    algorithm  = 'pbkdf2-sha256'
    iterations = $iterations
    username   = $Username
    salt       = [Convert]::ToBase64String($salt)
    hash       = [Convert]::ToBase64String($hash)
    createdAt  = [DateTimeOffset]::UtcNow.ToString('o')
}
$json = $document | ConvertTo-Json

if (-not (Test-Path -LiteralPath $privateDirectory)) {
    New-Item -ItemType Directory -Path $privateDirectory -ErrorAction Stop | Out-Null
}
$temporary = Join-Path $privateDirectory ('admin-login.' + [Guid]::NewGuid().ToString('N') + '.tmp')
$utf8 = [Text.UTF8Encoding]::new($false)
$written = $false
try {
    [IO.File]::WriteAllText($temporary, $json, $utf8)
    if ($Reset -and (Test-Path -LiteralPath $target)) {
        # An explicit reset may replace the existing credential; removing it first keeps the following move non-overwriting.
        Remove-Item -LiteralPath $target -Force
    }
    # The authoritative guard: without -Reset this move must not replace anything, so a credential that appeared after the
    # early check above is never overwritten, even if another process wrote it in between.
    [IO.File]::Move($temporary, $target)
    $written = $true
}
catch {
    if (-not $Reset -and (Test-Path -LiteralPath $target)) {
        throw 'ADMIN_LOGIN_EXISTS: private\admin-login.json appeared while this script was running; nothing was replaced.'
    }
    throw
}
finally {
    $json = ''
    if (-not $written -and (Test-Path -LiteralPath $temporary)) {
        Remove-Item -LiteralPath $temporary -Force -ErrorAction SilentlyContinue
    }
}

Write-Output ('ADMIN_LOGIN_WRITTEN path=' + $target + ' username=' + $Username + ' iterations=' + $iterations)
Write-Output 'Restart the local .NET API: the hash is read once at startup and a restart invalidates every browser session.'
