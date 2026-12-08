'use strict';
// New frontend-only batch. Uses existing strict SSH stdin; never restarts a service or replays old receipts.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib'),cp=require('node:child_process');
const h=require('./run.cjs'),root=h.root,batch=path.join(root,'tmp/data-permission-cloud-20261113');
const prefix='docs/release/server-workbench/data-permission-20261113-';
const phases={'01':'preflight','02':'upload','03':'install','04':'activate','05':'verify'};
const sha=data=>crypto.createHash('sha256').update(data).digest('hex');
const need=(value,code)=>{if(!value)throw Error(code)};
const read=name=>JSON.parse(fs.readFileSync(path.join(batch,name),'utf8'));
function walk(folder){const names=[];for(const entry of fs.readdirSync(path.join(root,folder),{withFileTypes:true})){const name=folder+'/'+entry.name;need(!fs.lstatSync(path.join(root,name)).isSymbolicLink(),'PUBLIC_LINK_NOT_ALLOWED');if(entry.isDirectory())names.push(...walk(name));else{need(entry.isFile(),'PUBLIC_FILE_TYPE_INVALID');names.push(name)}}return names.sort()}
function snapshot(){const names=['frontend/src','frontend/public','agent/src'].flatMap(walk);for(const name of ['frontend/package.json','frontend/package-lock.json','frontend/vite.config.ts','frontend/index.html','frontend/tsconfig.json','frontend/tsconfig.app.json','frontend/tsconfig.node.json','agent/package.json','agent/package-lock.json'])if(fs.existsSync(path.join(root,name)))names.push(name);return names.sort().map(name=>{const data=fs.readFileSync(path.join(root,name));return{name,bytes:data.length,sha256:sha(data)}})}
function commandSource(phase,plan){
  const full=fs.readFileSync(path.join(__dirname,'agent-ui-remote.py'),'utf8');
  const marker='\ndef archive_files(';need(full.split(marker).length===2,'REVIEWED_COMMON_BOUNDARY_CHANGED');
  return '# '+phase.toUpperCase()+' — frontend only, no service restart/private upload/provider or business calls.\n# Execute the documented single step with data-permission-release.cjs.\n'+full.split(marker)[0]+'\n'+fs.readFileSync(path.join(__dirname,'data-permission-remote.py'),'utf8')+'\nPLAN = json.loads('+JSON.stringify(JSON.stringify(plan))+')\nmain('+JSON.stringify(phase)+', PLAN)\n';
}
function prepare(){
  fs.mkdirSync(batch,{recursive:true});const old=JSON.parse(fs.readFileSync(path.join(root,'tmp/agent-ui-cloud-20261113/plan.json'),'utf8'));
  const plan={expectedCurrent:'/opt/yfn-workbench/releases/'+old.releaseId,previousManifestSha256:old.manifestSha256};
  fs.writeFileSync(path.join(root,prefix+'01-preflight.txt'),'# node .\\deploy\\server-workbench\\data-permission-release.cjs 01\n'+commandSource('preflight',plan),{flag:'wx'});
  console.log('FRONTEND_READ_ONLY_PREFLIGHT_PREPARED');
}
function tarFile(name,data){
  need(Buffer.byteLength(name)<100&&/^[A-Za-z0-9_./-]+$/.test(name)&&!name.includes('..'),'TAR_PATH_INVALID');
  const b=Buffer.alloc(512),put=(s,o,n)=>b.write(s,o,n,'ascii');put(name,0,100);put('0000644\0',100,8);put('0000000\0',108,8);put('0000000\0',116,8);put(data.length.toString(8).padStart(11,'0')+'\0',124,12);put('00000000000\0',136,12);b.fill(32,148,156);put('0',156,1);put('ustar\0',257,6);put('00',263,2);put(b.reduce((a,v)=>a+v,0).toString(8).padStart(6,'0')+'\0 ',148,8);return Buffer.concat([b,data,Buffer.alloc((512-data.length%512)%512)]);
}
function collectSecrets(value,set){if(!value||typeof value!=='object')return;for(const [key,item]of Object.entries(value)){if(typeof item==='string'&&item.length>=8&&/secret|api.?key|password|token|internal.?key|private.?key/i.test(key))set.add(item);else if(item&&typeof item==='object')collectSecrets(item,set)}}
function packageFrontend(){
  need(!fs.existsSync(path.join(batch,'prepared.json')),'PACKAGE_EXISTS_DO_NOT_REPLAY');
  const pre=read('01-preflight.json');need(pre.ok&&pre.readOnly,'PREFLIGHT_NOT_PASSED');
  const inputs=snapshot(),prior=JSON.parse(fs.readFileSync(path.join(root,'tmp/agent-ui-cloud-20261113/build-source-baseline.json'),'utf8'));
  need(JSON.stringify(inputs.map(x=>x.name))===JSON.stringify(prior.map(x=>x.name)),'UNEXPECTED_NEW_PRODUCTION_INPUT');
  const allowed=['frontend/src/i18n/agentAuthoring.ts','frontend/src/views/agent/AgentChatView.vue','frontend/src/views/agent/agentPrototype.css'].sort();
  need(JSON.stringify(inputs.filter((x,i)=>x.sha256!==prior[i].sha256).map(x=>x.name))===JSON.stringify(allowed),'UNEXPECTED_PRODUCTION_CHANGE');
  const buildLog=fs.readFileSync(path.join(process.env.PI_SCRATCH_DIR,'agent-data-permission-build.log'),'utf8');need(buildLog.includes('built in'),'PREVIOUS_BUILD_NOT_VERIFIED');
  const buildTime=fs.statSync(path.join(root,'frontend/dist/index.html')).mtimeMs;
  need(inputs.filter(x=>x.name.startsWith('frontend/')).every(x=>fs.statSync(path.join(root,x.name)).mtimeMs<=buildTime),'SOURCE_NEWER_THAN_VERIFIED_BUILD');
  const js=walk('frontend/dist').filter(n=>n.endsWith('.js')).map(n=>fs.readFileSync(path.join(root,n),'utf8'));
  need(js.some(s=>s.includes('data-permission'))&&js.some(s=>s.includes('数据权限')),'BUILT_PERMISSION_BUTTON_MISSING');
  const secrets=new Set();for(const name of ['private/agent/models.json','private/agent/runtime.json','private/backend.local.json','private/ai-models.json','private/new-server/ssh.local.json'])if(fs.existsSync(path.join(root,name)))collectSecrets(JSON.parse(fs.readFileSync(path.join(root,name),'utf8').replace(/^\uFEFF/,'')),secrets);
  const files={},dataFiles={};for(const source of walk('frontend/dist')){
    const name=source.replace(/^frontend\/dist\//,'frontend/');need(/^frontend\/(index\.html|mcp\/catalog\.json|assets\/[A-Za-z0-9_.-]+\.(js|css|woff2?|ttf|svg|png|jpe?g|webp|gif|ico))$/.test(name),'FRONTEND_ALLOWLIST_VIOLATION');
    const data=fs.readFileSync(path.join(root,source));for(const secret of secrets)need(!data.includes(Buffer.from(secret)),'LOCAL_SECRET_IN_PACKAGE_DETAILS_REDACTED');need(!/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(data.toString('utf8')),'PRIVATE_KEY_IN_PACKAGE');files[name]={bytes:data.length,sha256:sha(data)};dataFiles[name]=data;
  }
  const releaseId='agent-data-permission-'+new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z');
  const manifest={schema:1,releaseId,scope:['frontend-only'],sourceFingerprint:sha(Buffer.from(JSON.stringify(inputs))),files};
  const manifestBytes=Buffer.from(JSON.stringify(manifest,null,2)+'\n');dataFiles['release-manifest.json']=manifestBytes;
  const archive=zlib.gzipSync(Buffer.concat([...Object.entries(dataFiles).map(([n,b])=>tarFile(n,b)),Buffer.alloc(1024)]),{level:9});const archivePath=path.join(batch,'release.tar.gz');fs.writeFileSync(archivePath,archive,{flag:'wx'});
  const listing=cp.spawnSync('tar.exe',['-tzf',archivePath],{encoding:'utf8',windowsHide:true});need(listing.status===0&&JSON.stringify(listing.stdout.trim().split(/\r?\n/).sort())===JSON.stringify(Object.keys(dataFiles).sort()),'INDEPENDENT_ARCHIVE_MEMBERS_MISMATCH');
  const extracted=path.join(process.env.PI_SCRATCH_DIR,releaseId+'-archive-check');fs.mkdirSync(extracted);const unpack=cp.spawnSync('tar.exe',['-xzf',archivePath,'-C',extracted],{encoding:'utf8',windowsHide:true});need(unpack.status===0,'INDEPENDENT_ARCHIVE_EXTRACT_FAILED');for(const [name,data]of Object.entries(dataFiles))need(sha(fs.readFileSync(path.join(extracted,name)))===sha(data),'INDEPENDENT_MEMBER_BYTES_MISMATCH');
  need(JSON.stringify(inputs)===JSON.stringify(snapshot()),'SOURCE_CHANGED_DURING_PACKAGE');
  const plan={...pre,releaseId,manifest,manifestSha256:sha(manifestBytes),archiveBytes:archive.length,archiveSha256:sha(archive)};delete plan.ok;delete plan.phase;delete plan.readOnly;
  fs.writeFileSync(path.join(batch,'source-baseline.json'),JSON.stringify(inputs,null,2)+'\n',{flag:'wx'});fs.writeFileSync(path.join(batch,'manifest.json'),manifestBytes,{flag:'wx'});fs.writeFileSync(path.join(batch,'plan.json'),JSON.stringify(plan,null,2)+'\n',{flag:'wx'});
  for(const [step,phase]of Object.entries(phases))if(step!=='01')fs.writeFileSync(path.join(root,prefix+step+'-'+phase+'.txt'),'# node .\\deploy\\server-workbench\\data-permission-release.cjs '+step+'\n# Upload supplies the verified PUBLIC archive via an in-memory SSH stdin buffer.\n'+commandSource(phase,plan),{flag:'wx'});
  fs.writeFileSync(path.join(root,prefix+'06-public.txt'),'Public anonymous GET verification only, no credentials, cookies, models, business queries or writes.\nnode .\\deploy\\server-workbench\\data-permission-release.cjs 06\nTargets: http://42.194.143.38:18080/login, /agent, protected Agent401, private path404 and manifest-pinned main/Agent static files.\n',{flag:'wx'});
  const result={ok:true,releaseId,phase:'prepared',frontendFiles:Object.keys(files).length,archiveBytes:archive.length,archiveSha256:sha(archive),sourceFiles:inputs.length,sourceFingerprint:manifest.sourceFingerprint,existingBuildReused:true,privateFilesUploaded:0,independentArchiveVerification:true,localSecretScanPassed:true};fs.writeFileSync(path.join(batch,'prepared.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(result,null,2));
}
function execute(step){
  const phase=phases[step];need(phase,'UNKNOWN_STEP');const receipt=path.join(batch,step+'-'+phase+'.json');need(!fs.existsSync(receipt),'RECEIPT_EXISTS_DO_NOT_REPLAY');
  const source=fs.readFileSync(path.join(root,prefix+step+'-'+phase+'.txt'),'utf8');let result;
  if(step==='02'){
    const plan=read('plan.json');need(JSON.stringify(snapshot())===JSON.stringify(read('source-baseline.json')),'SOURCE_CHANGED_BEFORE_UPLOAD');const archive=fs.readFileSync(path.join(batch,'release.tar.gz'));need(archive.length===plan.archiveBytes&&sha(archive)===plan.archiveSha256,'ARCHIVE_CHANGED_BEFORE_UPLOAD');
    const bootstrap="import base64,io,sys\nsys.stdin=io.TextIOWrapper(io.BytesIO(base64.b64decode('"+archive.toString('base64')+"')))\n";result=JSON.parse(h.python(bootstrap+source,300000));
  }else result=JSON.parse(h.python(source,600000));
  need(result.phase===phase,'UNEXPECTED_RECEIPT_RECONCILE');fs.writeFileSync(receipt,JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({...result,receipt:path.relative(root,receipt)},null,2));if(!result.ok)process.exitCode=1;
}
async function publicCheck(){
  const receipt=path.join(batch,'06-public.json');need(!fs.existsSync(receipt),'RECEIPT_EXISTS_DO_NOT_REPLAY');const p=read('plan.json'),activated=read('04-activate.json');need(activated.ok&&activated.activated&&Object.values(activated.checks).every(value=>value===true),'SERVER_VERIFICATION_NOT_PASSED');const checks=[];
  async function check(route,wanted,expected){const r=await fetch('http://42.194.143.38:18080'+route,{method:'GET',redirect:'error',signal:AbortSignal.timeout(20000),headers:{'Cache-Control':'no-cache'}});const b=Buffer.from(await r.arrayBuffer());checks.push({route,status:r.status,ok:r.status===wanted&&(!expected||(b.length===expected.bytes&&sha(b)===expected.sha256))})}
  await check('/login',200,p.manifest.files['frontend/index.html']);await check('/agent',200,p.manifest.files['frontend/index.html']);await check('/api/agent/workspace',401);await check('/private/agent/models.json',404);
  const selected=Object.entries(p.manifest.files).filter(([n])=>/^frontend\/assets\/(index-|AgentChatView-|AgentSettingsView-).+\.(js|css)$/.test(n));need(selected.length>=4,'REQUIRED_ASSETS_MISSING');for(const [n,value]of selected)await check('/'+n.slice(9),200,value);
  const result={ok:checks.every(c=>c.ok),phase:'public',releaseId:p.releaseId,observedAt:new Date().toISOString(),checks,checked:checks.length,assetHashesChecked:selected.length,authenticatedRequests:0,realModelCalls:0,businessQueries:0,httpWithoutTLS:true};fs.writeFileSync(receipt,JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(result,null,2));if(!result.ok)process.exitCode=1;
}
async function main(){const step=process.argv[2];if(step==='prepare')return prepare();if(step==='package')return packageFrontend();if(step==='06')return publicCheck();execute(step)}
main().catch(error=>{console.error(/^[A-Z0-9_]+$/.test(error.message)?error.message:'FRONTEND_RELEASE_RESULT_UNKNOWN_RECONCILE_BEFORE_RETRY');process.exitCode=1});
