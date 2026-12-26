# Windows PowerShell 5.1. Read-only check of live and proposed write cards.
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$ProjectRoot,
    [Parameter(Mandatory = $true)][string[]]$CardPath
)

$ErrorActionPreference = 'Stop'
$comparison = [StringComparison]::OrdinalIgnoreCase

function Assert-PathSpelling([string]$Path) {
    $parts = $Path -replace '^[A-Za-z]:\\', ''
    foreach ($part in ($parts -split '\\')) {
        if ($part -match '^(private|secrets?|坚果云|坚果云同步|我的坚果云|nutstore|nutstore files|私密|\.git)$|^\.env(\..*)?$|\.env$') {
            throw '私密或受保护路径已拦下。'
        }
        if ($part -in '', '.', '..') { continue }
        if ($part -match '[\x00-\x1f<>:"|?*~]|[ .]$|^\s|^(CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9¹²³]|LPT[1-9¹²³])(?:\s*\.|$)') {
            throw '路径含设备名、短名或无法安全识别的字符。'
        }
    }
}

function Get-PathKind([string]$DriveRoot, [string[]]$Parts) {
    $current = $DriveRoot
    $state = 'Directory'
    foreach ($part in $Parts) {
        if ($state -ne 'Directory') { throw '上级路径是文件。' }
        # Exact-name lookup only. Compare the returned long name before touching it.
        try {
            $entries = @([IO.Directory]::EnumerateFileSystemEntries($current, $part))
            if ($entries.Count -eq 0) { return 'Missing' }
            if ($entries.Count -ne 1) { throw 'ambiguous' }
            $entry = $entries[0]
            if (-not [IO.Path]::GetFileName($entry).Equals($part, $comparison)) { throw 'alias' }
            $attrs = [IO.File]::GetAttributes($entry)
        } catch {
            throw '路径、别名或访问权限无法确认。'
        }
        if ($attrs -band ([IO.FileAttributes]::ReparsePoint -bor [IO.FileAttributes]::Offline)) {
            throw '路径含链接、重解析点或离线文件。'
        }
        $current = $entry
        if ($attrs -band [IO.FileAttributes]::Directory) { continue }
        try {
            $link = (Get-Item -LiteralPath $entry -Force -ErrorAction Stop).LinkType
        } catch {
            throw '无法确认文件链接状态。'
        }
        if ($link) { throw '文件是硬链接或其他别名。' }
        $state = 'File'
    }
    return $state
}

try {
    if ($env:OS -ne 'Windows_NT') { throw '请使用 Windows PowerShell 5.1。' }
    $rootInput = $ProjectRoot.Replace('/', '\') -replace '\\+', '\'
    if ($rootInput -notmatch '^[A-Za-z]:\\[^\\]') { throw '请给出本地项目根的绝对路径。' }
    if ($ProjectRoot -match '^[\\/]{2}' -or $rootInput -match '(?:^|\\)\.{1,2}(?:\\|$)') { throw '项目根请使用规范化后的实际路径。' }
    Assert-PathSpelling $rootInput
    $root = [IO.Path]::GetFullPath($rootInput).TrimEnd('\')
    $driveRoot = [IO.Path]::GetPathRoot($root + '\')
    if ($root.Length -le 3) { throw '项目根不能是盘符根目录。' }
    $subst = Join-Path ([Environment]::SystemDirectory) 'subst.exe'
    $aliases = @(& $subst 2>$null)
    if ($LASTEXITCODE -ne 0 -or ($aliases -match ('^' + [regex]::Escape($driveRoot.Substring(0, 2))))) {
        throw '项目盘符无法确认，或属于替代盘符。'
    }
    $drive = [IO.DriveInfo]::new($driveRoot)
    if ($drive.DriveType -ne 'Fixed' -or $drive.DriveFormat -ne 'NTFS') { throw '预检仅支持本机固定 NTFS 盘。' }
    $rootParts = $root.Substring($driveRoot.Length) -split '\\'
    if ((Get-PathKind $driveRoot $rootParts) -ne 'Directory') { throw '项目根不存在或无法确认。' }
    if ($CardPath.Count -lt 1) { throw '至少提供一项卡号和路径。' }
} catch {
    Write-Output ("预检停止：{0}" -f $_.Exception.Message)
    exit 2
}

$prefix = $root + '\'
$scopes = @()
$blocked = $false
foreach ($item in $CardPath) {
    if ($item -notmatch '^([A-Za-z0-9_-]+)\|(.+)$') {
        Write-Output '输入格式应为 卡号|路径，卡号用英文字母、数字、下划线或连字符。'
        exit 2
    }
    $id = $Matches[1]
    $raw = $Matches[2].Replace('/', '\')
    $display = '(路径未确认)'
    try {
        if ($raw.StartsWith('\') -or ($raw -match '^[A-Za-z]:(?!\\)')) { throw '拒绝网络、设备、盘符相对或根相对路径。' }
        Assert-PathSpelling $raw
        $display = $raw
        $full = if ($raw -match '^[A-Za-z]:\\') { $raw } else { [IO.Path]::Combine($root, $raw) }
        $full = [IO.Path]::GetFullPath($full).TrimEnd('\')
        if (-not $full.StartsWith($prefix, $comparison)) { throw '路径越界或覆盖整个项目根。' }
        $relative = $full.Substring($prefix.Length)
        $scopes += [pscustomobject]@{ Id = $id; Path = $relative }
        if ($raw -match '(?:^|\\)\.\.(?:\\|$)') {
            # Validate any component that a later ".." would hide from the final path.
            $walk = $raw -replace '\\+', '\'
            if ($walk -match '^[A-Za-z]:\\') {
                if (-not $walk.StartsWith($prefix, $comparison)) { throw '含点段的绝对路径必须从项目根开始。' }
                $walk = $walk.Substring($prefix.Length)
            }
            $stack = [Collections.Generic.List[string]]::new()
            foreach ($part in ($walk -split '\\')) {
                if ($part -in '', '.') { continue }
                if ($part -eq '..') {
                    if ($stack.Count -eq 0) { throw '点段越过项目根。' }
                    if ((Get-PathKind $driveRoot ($rootParts + $stack.ToArray())) -eq 'File') {
                        throw '点段上级是文件。'
                    }
                    $stack.RemoveAt($stack.Count - 1)
                } else {
                    $stack.Add($part)
                }
            }
        }
        $kind = Get-PathKind $driveRoot ($rootParts + ($relative -split '\\'))
        if ($kind -eq 'Directory' -or $raw.EndsWith('\')) {
            throw '目录可能包含未检查的链接。请列明文件再并行。'
        }
    } catch {
        $blocked = $true
        Write-Output ("拦下 {0} [{1}]：{2}" -f $id, $display, $_.Exception.Message)
    }
}

for ($i = 0; $i -lt $scopes.Count; $i++) {
    $a = $scopes[$i]
    for ($j = $i + 1; $j -lt $scopes.Count; $j++) {
        $b = $scopes[$j]
        if ($a.Id -ceq $b.Id) { continue }
        if ($a.Path.Equals($b.Path, $comparison) -or
            $a.Path.StartsWith($b.Path + '\', $comparison) -or
            $b.Path.StartsWith($a.Path + '\', $comparison)) {
            $blocked = $true
            Write-Output ("路径冲突：{0} [{1}] <-> {2} [{3}]" -f $a.Id, $a.Path, $b.Id, $b.Path)
        }
    }
}
if ($blocked) { exit 1 }
Write-Output ("路径预检通过，共 {0} 项。" -f $scopes.Count)
exit 0
