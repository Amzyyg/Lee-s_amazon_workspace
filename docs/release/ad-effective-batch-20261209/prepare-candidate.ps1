param([switch]$VerifyOnly)
$ErrorActionPreference='Stop'
$root=(Resolve-Path "$PSScriptRoot/../../..").Path
$api=Join-Path $root 'tmp/workbench-release-20261209/api-build'
$manifest=Get-Content "$PSScriptRoot/manifest.json" -Raw -Encoding utf8 | ConvertFrom-Json -AsHashtable
function Assert-Pin($rel){if((Get-FileHash -LiteralPath (Join-Path $root $rel)).Hash -ne $manifest[$rel]){throw "Release input changed: $rel"}}
foreach($rel in $manifest.Keys){Assert-Pin $rel}
$stream=[IO.File]::OpenRead("$api/Yfn.Workbench.Api.pdb")
$provider=[Reflection.Metadata.MetadataReaderProvider]::FromPortablePdbStream($stream)
$files=@{}
try {
 $reader=$provider.GetMetadataReader()
 foreach($h in $reader.Documents){
  $d=$reader.GetDocument($h); $n=$reader.GetString($d.Name)
  if($n -match '[/\\]backend[/\\]((?:Modules|Infrastructure)[/\\].+?\.cs)$'){
   $name=$Matches[1].Replace('\','/'); $src=Join-Path "$root/backend" $name
   $hash=[Convert]::ToHexString($reader.GetBlobBytes($d.Hash)); if((Get-FileHash -LiteralPath $src).Hash -ne $hash){throw "Deployed source mismatch: $name"}; $files[$name]=$src
  }
 }
} finally {$provider.Dispose(); $stream.Dispose()}
if($files.Count -ne 117){throw 'Unexpected shipped domain source inventory'}
$assembly=[Reflection.Assembly]::LoadFile("$api/Yfn.Workbench.Api.dll")
$flags=[Reflection.BindingFlags]'Static,NonPublic,Public'
$queries=Get-Content "$PSScriptRoot/query-text.json" -Raw -Encoding utf8 | ConvertFrom-Json -AsHashtable
$queries['product']=Get-Content "$PSScriptRoot/product-evidence.sql" -Raw -Encoding utf8
foreach($check in @(@('AdvertisingQueries','CohortSqlText','campaigns'),@('AdvertisingQueries','DailySqlText','overview'),@('OverviewAnomalyQueries','CampaignSql','anomalies'),@('BusinessDiagnosticsQueries','CampaignGrainSql','asin'),@('BusinessDiagnosticsQueries','ProductEvidenceSql','product'))){
 $type=$assembly.GetType('Yfn.Workbench.Api.Modules.'+$check[0],$true)
 $field=$type.GetField($check[1],$flags)
 $sql=if($field){$field.GetRawConstantValue()}else{$type.GetProperty($check[1],$flags).GetValue($null)}
 if($check[2] -eq 'campaigns'){$sql+=' SELECT * FROM matched ORDER BY source_account,market_id,campaign_id,ad_type,currency'}
 if($sql.Replace("`r`n","`n").Trim() -cne $queries[$check[2]].Replace("`r`n","`n").Trim()){throw "Released SQL mismatch: $($check[2])"}
}
$sqlFile='Infrastructure/ReadQueries.cs'; $original='new NpgsqlCommand(sql, (NpgsqlConnection)db.Database.GetDbConnection())'
$source=[IO.File]::ReadAllText($files[$sqlFile]); if(([regex]::Matches($source,[regex]::Escape($original))).Count -ne 1){throw 'Query boundary changed'}
if($VerifyOnly){Write-Output "Verified $($files.Count) domain source hashes against the release PDB and unique SQL boundary";return}
if($env:AD_RELEASE_RUN -notmatch '^[A-Za-z0-9][A-Za-z0-9_-]{0,48}$'){throw 'Set AD_RELEASE_RUN'}
$dest=Join-Path $root "tmp/ad-effective-batch-release/$env:AD_RELEASE_RUN/candidate"
if(Test-Path -LiteralPath $dest){throw 'Candidate directory already exists; preserve the prior evidence'}
[IO.Directory]::CreateDirectory($dest) | Out-Null
foreach($name in $files.Keys){$file=Join-Path $dest $name; [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($file))|Out-Null; [IO.File]::Copy($files[$name],$file)}
[IO.File]::WriteAllText((Join-Path $dest $sqlFile),$source.Replace($original,$original.Replace('sql,','CandidateSql.SelectView(sql),')))
foreach($f in 'Yfn.Workbench.Api.csproj','packages.lock.json','global.json'){Copy-Item -LiteralPath "$root/backend/$f" -Destination $dest}
Copy-Item -LiteralPath "$PSScriptRoot/CandidateHost.cs" -Destination "$dest/Program.cs"
Push-Location $dest
try {
 & dotnet restore --locked-mode -p:NuGetAudit=false; if($LASTEXITCODE){throw 'Locked restore failed'}
 & dotnet build -c Release --no-restore; if($LASTEXITCODE){throw 'Candidate build failed'}
 $apiSha=$manifest['tmp/workbench-release-20261209/api-build/Yfn.Workbench.Api.dll']; $candidateSha=(Get-FileHash 'bin/Release/net10.0/Yfn.Workbench.Api.dll').Hash.ToLowerInvariant()
 @{run=$env:AD_RELEASE_RUN;api_sha=$apiSha;candidate_sha=$candidateSha;verified_sources=$files.Count} | ConvertTo-Json | Set-Content ../candidate-build.json -Encoding utf8NoBOM
 Write-Output 'Build ready. Start the candidate only after S3 and authorization as described in README.'
} finally {Pop-Location}
