# Shared helpers for the business-diagnostics local activation scripts (deploy/local/business-diagnostics).
#
# Receipts contain project paths, process attributes, file hashes and business response payloads only. No private
# configuration value is ever printed, logged or copied; private files are read into memory when a step needs them.
# These helpers never start, stop or kill a process: each caller decides that explicitly.

function Get-ReceiptDirectory([string]$Path) {
    if (-not $Path) {
        if (-not $env:PI_SCRATCH_DIR) { throw 'RECEIPT_DIR_REQUIRED' }
        $Path = Join-Path $env:PI_SCRATCH_DIR 'diagnostics-activation'
    }
    $full = [IO.Path]::GetFullPath($Path)
    if (-not (Test-Path -LiteralPath $full)) { New-Item -ItemType Directory -Path $full -ErrorAction Stop | Out-Null }
    return $full
}

function Read-ReceiptFile([string]$Path, [string]$MissingCode) {
    if (-not (Test-Path -LiteralPath $Path)) { throw $MissingCode }
    return [IO.File]::ReadAllText($Path) | ConvertFrom-Json
}

function Write-ReceiptFile([string]$Path, $Value, [switch]$AllowOverwrite) {
    if ((Test-Path -LiteralPath $Path) -and -not $AllowOverwrite) { throw 'RECEIPT_ALREADY_EXISTS' }
    [IO.File]::WriteAllText($Path, ($Value | ConvertTo-Json -Depth 12), [Text.UTF8Encoding]::new($false))
}

function Get-Sha256Text([string]$Text) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        return ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($Text)))).Replace('-', '').ToLowerInvariant()
    } finally { $sha.Dispose() }
}

function Get-FileSha256([string]$Path) {
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}

function Hide-Secrets([string]$Text) {
    if (-not $Text) { return '' }
    $masked = [regex]::Replace($Text,
        '(?i)(password|passwd|pwd|secret|token|apikey|api_key|authorization|private_key|connectionstring)(\s*[=:]\s*|\s+)(\S+)', '$1$2***')
    if ($masked.Length -gt 600) { $masked = $masked.Substring(0, 600) + '...' }
    return $masked
}

function Split-CommandLine([string]$Text) {
    $tokens = @()
    foreach ($match in [regex]::Matches($Text, '"([^"]*)"|(\S+)')) {
        if ($match.Groups[1].Success) { $tokens += $match.Groups[1].Value } else { $tokens += $match.Groups[2].Value }
    }
    return $tokens
}

function Get-CommandLineArgument([string[]]$Tokens, [string]$Name) {
    for ($index = 0; $index -lt $Tokens.Count; $index++) {
        if ($Tokens[$index] -eq $Name -and $index + 1 -lt $Tokens.Count) { return $Tokens[$index + 1] }
        if ($Tokens[$index].StartsWith($Name + '=')) { return $Tokens[$index].Substring($Name.Length + 1) }
    }
    return $null
}

function Get-PortListeners([int]$Port) {
    return @(Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue)
}

function Get-PortOwner([int]$Port, [string]$Label) {
    $listeners = Get-PortListeners $Port
    if ($listeners.Count -eq 0) { throw ($Label + '_LISTENER_MISSING') }
    if (@($listeners | Where-Object { $_.LocalAddress -notin @('127.0.0.1', '::1') }).Count -ne 0) {
        throw ($Label + '_NON_LOOPBACK')
    }
    $owners = @($listeners.OwningProcess | Select-Object -Unique)
    if ($owners.Count -ne 1) { throw ($Label + '_OWNER_NOT_UNIQUE') }
    return [int]$owners[0]
}

function Get-ProcessEntry([int]$ProcessId) {
    return Get-CimInstance Win32_Process -Filter "ProcessId=$ProcessId" -ErrorAction SilentlyContinue
}

# A service record is either present (pid, creation time, executable, masked command line, command-line hash) or
# explicitly absent. An absent optional listener is recorded as absent and never fabricated.
function Get-ServiceRecord([string]$Name, [int]$Port) {
    if ((Get-PortListeners $Port).Count -eq 0) {
        return [ordered]@{ name = $Name; port = $Port; present = $false; pid = $null; createdAt = $null
            executable = $null; commandLine = $null; commandLineSha256 = $null }
    }
    $ownerId = Get-PortOwner $Port $Name
    $process = Get-ProcessEntry $ownerId
    if (-not $process) { throw ($Name + '_PROCESS_MISSING') }
    $raw = [string]$process.CommandLine
    if (-not $raw) { throw ($Name + '_COMMAND_LINE_UNREADABLE') }
    return [ordered]@{
        name = $Name
        port = $Port
        present = $true
        pid = $ownerId
        createdAt = $process.CreationDate.ToUniversalTime().ToString('o')
        executable = [string]$process.ExecutablePath
        commandLine = (Hide-Secrets $raw)
        commandLineSha256 = (Get-Sha256Text $raw)
    }
}

function Assert-ProcessIdentity($Entry) {
    $label = [string]$Entry.name
    $live = Get-ProcessEntry ([int]$Entry.pid)
    if (-not $live) { throw ('PROCESS_GONE:' + $label) }
    if ([string]$live.ExecutablePath -ne [string]$Entry.executable) { throw ('PROCESS_EXECUTABLE_CHANGED:' + $label) }
    if ($live.CreationDate.ToUniversalTime().ToString('o') -ne [string]$Entry.createdAt) {
        throw ('PROCESS_CREATION_CHANGED:' + $label)
    }
    if ((Get-Sha256Text ([string]$live.CommandLine)) -ne [string]$Entry.commandLineSha256) {
        throw ('PROCESS_COMMAND_CHANGED:' + $label)
    }
    if ((Get-PortOwner ([int]$Entry.port) $label) -ne [int]$Entry.pid) { throw ('PROCESS_PORT_OWNER_CHANGED:' + $label) }
}

# Vite (5174) and the three tunnels (15433/15701/15434) are preserved: present ones must still be the recorded
# process, absent ones must still be absent.
function Assert-KeptServices($Prepared) {
    foreach ($entry in @($Prepared.services)) {
        if ([string]$entry.name -eq 'local-api') { continue }
        if ($entry.present -ne $true) {
            if ((Get-PortListeners ([int]$entry.port)).Count -ne 0) { throw ('SERVICE_APPEARED:' + $entry.name) }
            continue
        }
        Assert-ProcessIdentity $entry
    }
}

function Assert-StageComplete($Prepared) {
    $count = 0
    foreach ($item in @($Prepared.hashes)) {
        $file = Join-Path ([string]$Prepared.stage) ([string]$item.name)
        if (-not (Test-Path -LiteralPath $file)) { throw ('STAGE_FILE_MISSING:' + $item.name) }
        if ((Get-FileSha256 $file) -ne [string]$item.sha256) { throw ('STAGE_HASH_CHANGED:' + $item.name) }
        $count++
    }
    if (@(Get-ChildItem -LiteralPath ([string]$Prepared.stage) -File).Count -ne $count) { throw 'STAGE_FILE_COUNT_CHANGED' }
    if (@(Get-ChildItem -LiteralPath ([string]$Prepared.stage) -Directory).Count -ne 0) { throw 'STAGE_SUBDIRECTORY_PRESENT' }
}

# Dot path into a ConvertFrom-Json object, e.g. 'options.shops.0.id'. Returns $null when the path does not exist.
function Get-JsonPathValue($Json, [string]$DotPath) {
    if (-not $DotPath) { return $null }
    $current = $Json
    foreach ($segment in $DotPath.Split('.')) {
        if ($null -eq $current) { return $null }
        if ($segment -match '^\d+$') {
            $items = @($current)
            $position = [int]$segment
            if ($position -ge $items.Count) { return $null }
            $current = $items[$position]
            continue
        }
        $found = $null
        foreach ($property in $current.PSObject.Properties) {
            if ($property.Name -ceq $segment) { $found = $property; break }
        }
        if (-not $found) { return $null }
        $current = $found.Value
    }
    return $current
}

# One bounded GET per call. No retry, no polling.
function Invoke-JsonGet([string]$Uri, [hashtable]$Headers, [int]$TimeoutSec) {
    try {
        $response = Invoke-WebRequest -Uri $Uri -Headers $Headers -UseBasicParsing -TimeoutSec $TimeoutSec -ErrorAction Stop
        $json = $null
        try { $json = $response.Content | ConvertFrom-Json } catch { }
        return @{ ok = $true; status = [int]$response.StatusCode; json = $json; text = [string]$response.Content; errorCode = $null }
    } catch {
        $status = 0
        $body = ''
        if ($_.Exception.Response) {
            $status = [int]$_.Exception.Response.StatusCode
            try {
                $stream = $_.Exception.Response.GetResponseStream()
                if ($stream) {
                    $reader = New-Object IO.StreamReader($stream)
                    $body = $reader.ReadToEnd()
                    $reader.Dispose()
                }
            } catch { }
        }
        $code = $null
        $match = [regex]::Match($body, '"code"\s*:\s*"([A-Za-z0-9_]+)"')
        if ($match.Success) { $code = $match.Groups[1].Value }
        return @{ ok = $false; status = $status; json = $null; text = $body; errorCode = $code }
    }
}
