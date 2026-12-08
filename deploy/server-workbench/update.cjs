'use strict';
// Application-only update. Existing server private configuration remains authoritative.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),cp=require('node:child_process');
const h=require('./run.cjs');
const batch=process.env.YFN_DEPLOY_BATCH||'overview-sales-deployment';
const profile=process.env.YFN_DEPLOY_PROFILE||'overview-sales';
if(!/^[a-z0-9-]{1,80}$/.test(batch)||!['overview-sales','inventory-keyword','keyword-history','fba-review','joint-release'].includes(profile))throw Error('INVALID_DEPLOY_BATCH_OR_PROFILE');
const out=path.join(h.root,'tmp',batch);
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const read=name=>JSON.parse(fs.readFileSync(path.join(out,name+'.json'),'utf8'));
function save(name,value){fs.mkdirSync(out,{recursive:true});const result={observedAt:new Date().toISOString(),...value};fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify(result,null,2),{flag:'wx'});console.log(JSON.stringify(result));return result;}
function walk(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{if(e.isSymbolicLink())throw Error('LOCAL_LINK_NOT_ALLOWED');return e.isDirectory()?walk(path.join(dir,e.name)).map(n=>e.name+'/'+n):[e.name];});}
function remote(mode,payload){let source=fs.readFileSync(path.join(__dirname,'update.py'),'utf8');if(profile==='joint-release')source=source.replace('def main():',()=>fs.readFileSync(path.join(__dirname,'verify-joint.py'),'utf8')+'\ndef main():');source=source.replace('__UPDATE_PAYLOAD__',()=>JSON.stringify(JSON.stringify({mode,profile,...payload})));return JSON.parse(h.python(source,300000));}
function prepare(build){
 const pre=read('01-preflight');if(!pre.ok||!build)throw Error('UPDATE_PREFLIGHT_AND_BUILD_REQUIRED');
 const api=path.resolve(build),dist=path.join(h.root,'frontend/dist');
 const built=fs.statSync(path.join(api,'Yfn.Workbench.Api.dll')).mtimeMs,web=fs.statSync(path.join(dist,'index.html')).mtimeMs;
 const backendSources=['Program.cs','Yfn.Workbench.Api.csproj','packages.lock.json',...['Modules','Infrastructure'].flatMap(d=>walk(path.join(h.root,'backend',d)).filter(n=>n.endsWith('.cs')).map(n=>d+'/'+n))].filter(n=>fs.existsSync(path.join(h.root,'backend',n)));
 const webSources=[...['src','public'].flatMap(d=>walk(path.join(h.root,'frontend',d)).map(n=>d+'/'+n)),'package.json','package-lock.json','vite.config.ts','index.html','tsconfig.json'].filter(n=>fs.existsSync(path.join(h.root,'frontend',n)));
 if(backendSources.some(n=>fs.statSync(path.join(h.root,'backend',n)).mtimeMs>built)||webSources.some(n=>fs.statSync(path.join(h.root,'frontend',n)).mtimeMs>web))throw Error('BUILD_OLDER_THAN_SOURCE');
 const sources=[...backendSources.map(n=>'backend/'+n),...webSources.map(n=>'frontend/'+n)].sort().map(name=>{const f=path.join(h.root,name);if(profile!=='joint-release')return {name,sha256:hash(fs.readFileSync(f))};const s=fs.statSync(f);return {name,bytes:s.size,mtimeMs:s.mtimeMs,ctimeMs:s.ctimeMs};});
 fs.writeFileSync(path.join(out,'source-baseline.json'),JSON.stringify(sources,null,2),{flag:'wx'});
 const deps=JSON.parse(fs.readFileSync(path.join(api,'Yfn.Workbench.Api.deps.json'),'utf8'));
 const runtime=Object.values(deps.targets[deps.runtimeTarget.name]).flatMap(x=>Object.keys(x.runtime||{})).filter(n=>n.endsWith('.dll')).map(n=>path.basename(n));
 const backend=[...new Set(['Yfn.Workbench.Api.dll','Yfn.Workbench.Api.deps.json','Yfn.Workbench.Api.runtimeconfig.json',...runtime])].sort();
 const frontend=walk(dist).sort();
 if(frontend.some(n=>n!=='mcp/catalog.json'&&!/^([A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+\.(html|js|css|svg|png|jpg|jpeg|ico|woff2?)$/.test(n)))throw Error('UNEXPECTED_FRONTEND_ARTIFACT');
 const releaseId='fix-'+new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z');
 const stage=path.join(out,'stage');if(fs.existsSync(stage))throw Error('UPDATE_STAGE_ALREADY_EXISTS');
 fs.mkdirSync(path.join(stage,'backend'),{recursive:true});fs.mkdirSync(path.join(stage,'frontend'),{recursive:true});
 const files=[];
 for(const [folder,source,names] of [['backend',api,backend],['frontend',dist,frontend]])for(const n of names){const target=path.join(stage,folder,n);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(path.join(source,n),target);files.push({name:folder+'/'+n,bytes:fs.statSync(target).size});}
 fs.writeFileSync(path.join(stage,'release-manifest.json'),JSON.stringify({releaseId,files},null,2));
 const archive=path.join(out,'release.tar.gz');const r=cp.spawnSync('tar.exe',['-czf',archive,'-C',stage,'.'],{encoding:'utf8'});if(r.status!==0)throw Error('UPDATE_ARCHIVE_FAILED');
 save('02-prepared',{ok:true,releaseId,previousRelease:pre.releaseId,machineFingerprint:pre.machineFingerprint,archiveSha256:hash(fs.readFileSync(archive)),archiveBytes:fs.statSync(archive).size,artifactCount:files.length,backendFileCount:backend.length,indexSha256:hash(fs.readFileSync(path.join(stage,'frontend/index.html'))),apiSha256:hash(fs.readFileSync(path.join(stage,'backend/Yfn.Workbench.Api.dll'))),privateFilesIncluded:0,reusedBuild:true});
}
function upload(p){
 const data=fs.readFileSync(path.join(out,'release.tar.gz'));if(hash(data)!==p.archiveSha256)throw Error('UPDATE_ARCHIVE_CHANGED');
 if(read('source-baseline').some(f=>{const file=path.join(h.root,f.name);if(f.sha256)return hash(fs.readFileSync(file))!==f.sha256;const s=fs.statSync(file);return s.size!==f.bytes||s.mtimeMs!==f.mtimeMs||s.ctimeMs!==f.ctimeMs;}))throw Error('SOURCE_CHANGED_AFTER_PREPARE');
 const dest='/opt/yfn-workbench/incoming/'+p.releaseId+'.tar.gz';
 const source=`import sys,hashlib,pathlib,os,json\nassert hashlib.sha256(pathlib.Path('/etc/machine-id').read_bytes()).hexdigest()==${JSON.stringify(p.machineFingerprint)}\nb=sys.stdin.buffer.read()\nassert hashlib.sha256(b).hexdigest()==${JSON.stringify(p.archiveSha256)}\nfd=os.open(${JSON.stringify(dest)},os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)\nwith os.fdopen(fd,'wb') as f:f.write(b)\nprint(json.dumps({'ok':True,'bytes':len(b)}))`;
 const quoted="'"+source.replace(/'/g,"'\\''")+"'";
 const ack=JSON.parse(h.ssh(data,['sudo','-n','python3','-c',quoted],300000));if(!ack.ok)throw Error('UPDATE_UPLOAD_NOT_CONFIRMED');
 save('03-installed',remote('install',{prepared:p,baseline:read('01-preflight')}));
}
async function main(){
 const mode=process.argv[2];
 if(mode==='preflight'){if(fs.existsSync(path.join(out,'01-preflight.json')))throw Error('BASELINE_ALREADY_EXISTS');const original=h.read('tmp/server-workbench/02-prepared.json');save('01-preflight',remote(mode,{machineFingerprint:original.machineFingerprint}));return;}
 if(mode==='prepare'){prepare(process.argv[3]);return;}
 const prepared=read('02-prepared'),baseline=read('01-preflight');
 if(mode==='upload'){upload(prepared);return;}
 if(mode==='activate'){if(!read('03-installed').ok)throw Error('INSTALLED_RECEIPT_REQUIRED');const result=remote(mode,{prepared,baseline});save('04-activated',result);if(!result.ok)process.exitCode=1;return;}
 if(mode==='verify'){if(!read('04-activated').ok)throw Error('ACTIVE_RECEIPT_REQUIRED');const localVerified=['inventory-keyword','keyword-history'].includes(profile)?h.read('tmp/keyword-provider-activation/local-verified.json'):null;const localHistory=profile==='keyword-history'?h.read('tmp/keyword-history-merge/local-verified.json'):null;const referenceWorkbook=profile==='joint-release'?fs.readFileSync(path.join(h.root,'参考/AD运营划分-9月.xlsx')).toString('base64'):null;const result=remote(mode,{prepared,baseline,access:h.read('private/server-workbench/access.json'),localVerified,localHistory,referenceWorkbook});if(result.responses){fs.writeFileSync(path.join(out,'05-responses.json'),JSON.stringify(result.responses,null,2),{flag:'wx'});delete result.responses;}save('05-verified',result);if(!result.ok)process.exitCode=1;return;}
 if(mode==='public'){let status=0,error=null;try{const r=await fetch('http://42.194.143.38:18080/',{signal:AbortSignal.timeout(12000),redirect:'manual'});status=r.status;await r.body?.cancel();}catch{error='PUBLIC_REQUEST_FAILED_OR_TIMED_OUT';}save('06-public',{ok:status===401,status,error,credentialsSent:false});return;}
 throw Error('UNKNOWN_UPDATE_STEP');
}
main().catch(e=>{console.error(/^[A-Z0-9_]+$/.test(e.message)?e.message:'UPDATE_FAILED_DETAILS_REDACTED_CHECK_STATE_BEFORE_RETRY');process.exitCode=1;});
