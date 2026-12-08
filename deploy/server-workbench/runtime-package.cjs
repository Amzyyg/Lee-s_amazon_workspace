'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');const {root,save}=require('./run.cjs');
(async()=>{
 const version='10.0.13';
 const response=await fetch('https://dotnetcli.blob.core.windows.net/dotnet/release-metadata/10.0/releases.json',{signal:AbortSignal.timeout(60000)});if(!response.ok)throw Error('RUNTIME_METADATA_HTTP');
 const metadata=await response.json(),release=metadata.releases.find(r=>r['release-version']===version);
 const artifact=release?.['aspnetcore-runtime']?.files?.find(f=>f.rid==='linux-x64'&&f.name.endsWith('.tar.gz'));
 if(!artifact||!/^https:\/\/builds\.dotnet\.microsoft\.com\/dotnet\//.test(artifact.url)||!/^\w{128}$/.test(artifact.hash))throw Error('RUNTIME_ARTIFACT_NOT_FOUND');
 const downloadUrl=artifact.url.replace('https://builds.dotnet.microsoft.com/dotnet/','https://dotnetcli.blob.core.windows.net/dotnet/');
 const download=await fetch(downloadUrl,{signal:AbortSignal.timeout(300000)});if(!download.ok)throw Error('RUNTIME_DOWNLOAD_HTTP');
 const data=Buffer.from(await download.arrayBuffer());if(crypto.createHash('sha512').update(data).digest('hex')!==artifact.hash.toLowerCase())throw Error('RUNTIME_HASH_MISMATCH');
 fs.mkdirSync(path.join(root,'tmp/server-workbench'),{recursive:true});fs.writeFileSync(path.join(root,'tmp/server-workbench/aspnetcore-runtime.tar.gz'),data);
 save('02-runtime',{ok:true,version,url:artifact.url,sha512:artifact.hash.toLowerCase(),bytes:data.length});
})().catch(e=>{console.error(/^[A-Z0-9_]+$/.test(e.message)?e.message:'RUNTIME_PREPARE_FAILED');process.exitCode=1;});
