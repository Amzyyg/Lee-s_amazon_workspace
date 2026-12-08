'use strict';
// Frontend/API-only release; preserves live Agent code, cwd, process and cloud-private data.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),cp=require('node:child_process'),zlib=require('node:zlib');
const h=require('./run.cjs'),root=h.root,batch=path.join(root,'tmp/performance-cloud-20261116'),prefix='performance-release-20261116';
const api=path.join(root,'tmp/performance-quality-20261116/api-20261116');
const sha=d=>crypto.createHash('sha256').update(d).digest('hex'),need=(v,c)=>{if(!v)throw Error(c);};
const read=n=>JSON.parse(fs.readFileSync(path.join(batch,n),'utf8'));
const save=(n,v)=>fs.writeFileSync(path.join(batch,n),JSON.stringify(v,null,2)+'\n',{flag:'wx'});
const commandPath=n=>path.join(root,'docs/release/server-workbench/'+prefix+'-'+n+'.txt');
function walk(dir){return fs.readdirSync(path.join(root,dir),{withFileTypes:true}).flatMap(e=>{const n=dir+'/'+e.name;need(!fs.lstatSync(path.join(root,n)).isSymbolicLink(),'SOURCE_LINK_INVALID');return e.isDirectory()?walk(n):[n];}).sort();}
function sourceSnapshot(){
 const names=['backend/Program.cs','backend/Yfn.Workbench.Api.csproj','backend/packages.lock.json',...['backend/Modules','backend/Infrastructure','frontend/src','frontend/public','frontend/server'].flatMap(walk)];
 for(const name of fs.readdirSync(path.join(root,'frontend')))if(/^(package(?:-lock)?\.json|tsconfig.*\.json|vite\.config\.ts|index\.html|\.npmrc)$/.test(name))names.push('frontend/'+name);
 return [...new Set(names)].sort().map(name=>{const data=fs.readFileSync(path.join(root,name)),s=fs.statSync(path.join(root,name));return {name,bytes:data.length,sha256:sha(data),mtimeMs:s.mtimeMs};});
}
function remoteSource(){const common=fs.readFileSync(path.join(__dirname,'agent-ui-remote.py'),'utf8');need(common.split('def incoming_path(p):').length===2,'COMMON_HELPER_CHANGED');return common.split('def incoming_path(p):')[0]+'\n'+fs.readFileSync(path.join(__dirname,'performance-release-remote.py'),'utf8');}
function command(step,phase,p){const header='# STEP '+step+' '+phase+' ONLY.\n# node .\\deploy\\server-workbench\\performance-release.cjs '+step+'\n# Strict SSH host identity; public frontend/API only. API restart ONLY in step04.\n# No Agent/Web/container restart, private upload, migrations, collectors or paid calls.\n# Step02 archive is supplied in-memory via the existing SSH stdin channel, not argv.\n';fs.writeFileSync(commandPath(step+'-'+phase),header+remoteSource()+(p?'\nPLAN = json.loads('+JSON.stringify(JSON.stringify(p))+')\nmain('+JSON.stringify(phase)+', PLAN)\n':'\nmain("preflight")\n'),{flag:'wx'});}
function init(){need(!fs.existsSync(batch),'BATCH_EXISTS_DO_NOT_REPLAY');fs.mkdirSync(batch);command('01','preflight');console.log(JSON.stringify({ok:true,prepared:path.relative(root,commandPath('01-preflight')),remoteExecuted:false}));}
function verifyInputs(){const old=read('source-baseline.json');need(JSON.stringify(old)===JSON.stringify(sourceSnapshot()),'SOURCES_CHANGED_RECONCILE');const m=read('manifest.json');for(const [n,x]of Object.entries(m.files)){const file=n.startsWith('backend/')?path.join(api,n.slice(8)):path.join(root,'frontend/dist',n.slice(9));const d=fs.readFileSync(file);need(d.length===x.bytes&&sha(d)===x.sha256,'BUILD_ARTIFACT_CHANGED');}}
function tarFile(name,data){need(Buffer.byteLength(name)<100&&/^[A-Za-z0-9_./-]+$/.test(name)&&!name.includes('..'),'TAR_PATH_INVALID');const b=Buffer.alloc(512),put=(s,i,n)=>b.write(s,i,n,'ascii');put(name,0,100);put('0000644\0',100,8);put('0000000\0',108,8);put('0000000\0',116,8);put(data.length.toString(8).padStart(11,'0')+'\0',124,12);put('00000000000\0',136,12);b.fill(32,148,156);put('0',156,1);put('ustar\0',257,6);put('00',263,2);put(b.reduce((a,v)=>a+v,0).toString(8).padStart(6,'0')+'\0 ',148,8);return Buffer.concat([b,data,Buffer.alloc((512-data.length%512)%512)]);}
function secretValues(v,set){if(!v||typeof v!=='object')return;for(const [k,x]of Object.entries(v)){if(typeof x==='string'&&x.length>=8&&/password|secret|token|api.?key|private.?key|internal.?key/i.test(k))set.add(x);else if(x&&typeof x==='object')secretValues(x,set);}}
function prepare(){
 need(!fs.existsSync(path.join(batch,'prepared.json')),'PACKAGE_ALREADY_PREPARED');const pre=read('01-preflight.json');need(pre.ok&&pre.readOnly&&pre.releaseId==='agent-ui-20261116T020333Z','PREFLIGHT_REQUIRED');
 const sources=sourceSnapshot(),apiBuilt=fs.statSync(path.join(api,'Yfn.Workbench.Api.dll')).mtimeMs,webBuilt=fs.statSync(path.join(root,'frontend/dist/index.html')).mtimeMs;
 need(sources.every(f=>f.mtimeMs<=(f.name.startsWith('backend/')?apiBuilt:webBuilt)),'BUILD_OLDER_THAN_SOURCE');
 const local=JSON.parse(fs.readFileSync(path.join(root,'tmp/performance-quality-20261116/local-runtime.json'),'utf8'));
 for(const f of local.files){const d=fs.readFileSync(path.join(api,f.name));need(d.length===f.bytes&&sha(d)===f.sha256,'VERIFIED_LOCAL_API_CHANGED');}
 need(sha(fs.readFileSync(path.join(api,'Yfn.Workbench.Api.dll')))==='ef1c1d1f8125043b84e83c52ffd1291622a6c92fbed1e6a3505fe01fd3f23c98','VERIFIED_API_HASH_MISMATCH');
 const deps=JSON.parse(fs.readFileSync(path.join(api,'Yfn.Workbench.Api.deps.json'),'utf8'));const backend=[...new Set(['Yfn.Workbench.Api.dll','Yfn.Workbench.Api.deps.json','Yfn.Workbench.Api.runtimeconfig.json',...Object.values(deps.targets[deps.runtimeTarget.name]).flatMap(x=>Object.keys(x.runtime||{})).map(n=>path.basename(n))])].sort();
 need(backend.every(n=>/^[A-Za-z0-9_.-]+\.(dll|json)$/.test(n)&&!/(checks|test)/i.test(n)),'RUNTIME_WHITELIST_INVALID');
 const secrets=new Set();for(const name of ['private/backend.local.json','private/agent/models.json','private/agent/runtime.json','private/new-server/ssh.local.json'])secretValues(JSON.parse(fs.readFileSync(path.join(root,name),'utf8').replace(/^\uFEFF/,'')),secrets);
 const files={},data={};
 for(const [folder,items]of [['backend',backend.map(n=>'backend/'+n)],['frontend',walk('frontend/dist').map(n=>'frontend/'+n.slice('frontend/dist/'.length))]])for(const n of items){
   need(folder==='backend'||/^frontend\/(index\.html|mcp\/catalog\.json|assets\/[A-Za-z0-9_.-]+\.(js|css|woff2?|ttf|svg|png|jpe?g|webp|gif|ico))$/.test(n),'PUBLIC_MEMBER_INVALID');
   const b=fs.readFileSync(folder==='backend'?path.join(api,n.slice(8)):path.join(root,'frontend/dist',n.slice(9)));
   need(![...secrets].some(s=>b.includes(Buffer.from(s)))&&!/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(b.toString('utf8')),'SECRET_IN_PACKAGE_DETAILS_REDACTED');files[n]={bytes:b.length,sha256:sha(b)};data[n]=b;
 }
 const backendPreserved=Object.fromEntries(Object.entries(pre.backendFiles).filter(([name])=>!backend.includes(name)));
 need(Object.keys(backendPreserved).every(n=>n==='appsettings.json'||n==='translation-sync.cjs'),'UNEXPECTED_SERVER_BACKEND_FILE_RECONCILE');
 const releaseId='performance-'+new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z');const manifest={schema:1,releaseId,scope:['frontend','business-api-performance-quality'],files};const mb=Buffer.from(JSON.stringify(manifest,null,2)+'\n');
 const archive=zlib.gzipSync(Buffer.concat([...Object.entries(data).map(([n,d])=>tarFile(n,d)),tarFile('release-manifest.json',mb),Buffer.alloc(1024)]),{level:9});
 fs.writeFileSync(path.join(batch,'release.tar.gz'),archive,{flag:'wx'});const list=cp.spawnSync('tar.exe',['-tzf',path.join(batch,'release.tar.gz')],{encoding:'utf8',windowsHide:true});need(list.status===0&&JSON.stringify(list.stdout.trim().split(/\r?\n/).sort())===JSON.stringify([...Object.keys(files),'release-manifest.json'].sort()),'ARCHIVE_MEMBER_MISMATCH');
 const scratch=path.join(process.env.PI_SCRATCH_DIR,prefix+'-archive');fs.mkdirSync(scratch);need(cp.spawnSync('tar.exe',['-xzf',path.join(batch,'release.tar.gz'),'-C',scratch],{windowsHide:true}).status===0,'ARCHIVE_EXTRACTION_FAILED');for(const [n,x]of Object.entries(files)){const d=fs.readFileSync(path.join(scratch,n));need(d.length===x.bytes&&sha(d)===x.sha256,'EXTRACTED_BYTES_MISMATCH');}need(sha(fs.readFileSync(path.join(scratch,'release-manifest.json')))===sha(mb),'MANIFEST_BYTES_MISMATCH');
 save('source-baseline.json',sources);save('manifest.json',manifest);
 const sampleBaseline=read('01-responses.json');const plan={releaseId,previous:pre.releasePath,machineFingerprint:pre.machineFingerprint,protectedConfigurationsSha256:pre.protectedConfigurationsSha256,services:pre.services,serviceCwds:pre.serviceCwds,containers:pre.containers,agentPrivate:pre.agentPrivate,sessionCount:pre.sessionCount,modelMetadata:pre.modelMetadata,backendFiles:pre.backendFiles,preservedFilesSha256:pre.preservedFilesSha256,preservedFileCount:pre.preservedFileCount,backendPreserved,sampleBaseline,archiveBytes:archive.length,archiveSha256:sha(archive),manifestSha256:sha(mb),manifest};save('plan.json',plan);
 for(const [step,phase]of Object.entries({'02':'upload','03':'install','04':'activate'}))command(step,phase,plan);
 verifyInputs();const out={ok:true,releaseId,sourceFiles:sources.length,frontendFiles:Object.keys(files).filter(n=>n.startsWith('frontend/')).length,backendFiles:backend.length,archiveBytes:archive.length,archiveSha256:sha(archive),reusedVerifiedBuild:true,independentArchiveCheck:true,privateFilesUploaded:0,backendServerFilesPreserved:Object.keys(backendPreserved)};save('prepared.json',out);console.log(JSON.stringify(out));
}
function remote(step){
 const phases={'01':'preflight','02':'upload','03':'install','04':'activate'},phase=phases[step];need(phase,'STEP_UNKNOWN');need(!fs.existsSync(path.join(batch,step+'-'+phase+'.json')),'RECEIPT_EXISTS_DO_NOT_REPLAY');let source=fs.readFileSync(commandPath(step+'-'+phase),'utf8');
 if(step==='02'){verifyInputs();const p=read('plan.json'),data=fs.readFileSync(path.join(batch,'release.tar.gz'));need(sha(data)===p.archiveSha256&&data.length===p.archiveBytes,'ARCHIVE_CHANGED');source="import base64,io,sys\nsys.stdin=io.TextIOWrapper(io.BytesIO(base64.b64decode('"+data.toString('base64')+"')))\n"+source;}
 const result=JSON.parse(h.python(source,600000));need(result.phase===phase,'RECEIPT_PHASE_INVALID');
 if(result.responses){save(step+'-responses.json',result.responses);result.responseSummaries=Object.fromEntries(Object.entries(result.responses).map(([n,{body,...rest}])=>[n,rest]));delete result.responses;}
 save(step+'-'+phase+'.json',result);console.log(JSON.stringify(result,null,2));if(!result.ok)process.exitCode=1;
}
async function publicCheck(){
 need(read('04-activate.json').activated===true,'ACTIVATION_REQUIRED');need(!fs.existsSync(path.join(batch,'05-public.json')),'PUBLIC_RECEIPT_EXISTS');const p=read('plan.json'),checks=[];
 async function check(route,wanted,expected){const r=await fetch('http://42.194.143.38:18080'+route,{method:'GET',redirect:'error',signal:AbortSignal.timeout(20000),headers:{'Cache-Control':'no-cache'}}),d=Buffer.from(await r.arrayBuffer()),same=!expected||(d.length===expected.bytes&&sha(d)===expected.sha256);checks.push({route,status:r.status,wanted,ok:r.status===wanted&&same,...(expected?{sha256Matches:same}:{})});}
 await check('/login',200,p.manifest.files['frontend/index.html']);await check('/agent',200,p.manifest.files['frontend/index.html']);await check('/api/ads/options',401);await check('/api/agent/workspace',401);await check('/private/backend.local.json',404);
 const assets=Object.entries(p.manifest.files).filter(([n])=>/^frontend\/assets\/(index-|CampaignDetailView-|DailyReviewView-|AgentChatView-).+\.(js|css)$/.test(n));need(assets.length>=4,'PUBLIC_ASSET_SELECTION_INVALID');for(const [n,x]of assets)await check('/'+n.slice(9),200,x);
 const result={ok:checks.every(x=>x.ok),phase:'public-anonymous',releaseId:p.releaseId,observedAt:new Date().toISOString(),checks,checked:checks.length,authenticatedRequests:0,modelCalls:0,businessQueries:0,privateFilesUploaded:0,httpWithoutTLS:true};save('05-public.json',result);console.log(JSON.stringify(result,null,2));if(!result.ok)process.exitCode=1;
}
(async()=>{const step=process.argv[2];if(step==='init')init();else if(step==='prepare')prepare();else if(step==='public')await publicCheck();else remote(step);})().catch(e=>{console.error(/^[A-Z0-9_]+$/.test(e.message)?e.message:'PERFORMANCE_RELEASE_RESULT_UNKNOWN_RECONCILE');process.exitCode=1;});
