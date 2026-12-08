'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),cp=require('node:child_process');
const h=require('./run.cjs'),out=path.join(h.root,'tmp/joint-release-20261105'),secretDir=path.join(h.root,'private/joint-release-20261105'),stateFile=path.join(secretDir,'rotation.json');
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
const read=f=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));
function requireOk(ok,code){if(!ok)throw Error(code);}
function save(name,value){const result={observedAt:new Date().toISOString(),...value};fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify(result,null,2),{flag:'wx'});console.log(JSON.stringify(result));}
function pw(s){const m=/(?:^|[;,])\s*password\s*=\s*([^;,]+)/i.exec(s);requireOk(m,'CONNECTION_PASSWORD_FORMAT');return m[1];}
const carriers=['private/backend.local.json','private/redis.local.json','private/postgres.local.json','private/server-workbench/backend.local.json'];
function stage(){
 requireOk(!fs.existsSync(secretDir),'ROTATION_ALREADY_STAGED');
 const pre=read(path.join(out,'credentials-01-preflight.json'));requireOk(pre.ok&&pre.sameAsLocal.databaseReader&&pre.sameAsLocal.databaseWriter&&pre.sameAsLocal.redis,'CREDENTIAL_PREFLIGHT_REQUIRED');
 const c=h.read(carriers[0]),mirror=h.read(carriers[3]);
 const old={reader:pw(c.ConnectionStrings.Workbench),writer:pw(c.ConnectionStrings.OperationsConfig),redis:pw(c.Cache.Redis.Connection),preview:mirror.LocalPreview.Key};
 const next=Object.fromEntries(Object.keys(old).map(k=>[k,crypto.randomBytes(32).toString('hex')]));
 const files=carriers.map(file=>({file,sha256:digest(fs.readFileSync(path.join(h.root,file)))}));
 requireOk(h.read(carriers[2]).reader_password===old.reader,'READER_CARRIER_MISMATCH');
 requireOk(pw(h.read(carriers[1]).connection)===old.redis,'REDIS_CARRIER_MISMATCH');
 requireOk(pw(mirror.ConnectionStrings.Workbench)===old.reader&&pw(mirror.ConnectionStrings.OperationsConfig)===old.writer&&pw(mirror.Cache.Redis.Connection)===old.redis,'SERVER_MIRROR_MISMATCH');
 fs.mkdirSync(secretDir);
 const sid=cp.execFileSync('powershell.exe',['-NoProfile','-Command','[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value'],{encoding:'utf8'}).trim();requireOk(/^S-[\d-]+$/.test(sid),'OPERATOR_SID_INVALID');
 const acl=cp.spawnSync('icacls.exe',[secretDir,'/inheritance:r','/grant:r',`*${sid}:(OI)(CI)F`,'*S-1-5-18:(OI)(CI)F','*S-1-5-32-544:(OI)(CI)F'],{stdio:'ignore'});requireOk(acl.status===0,'PRIVATE_ACL_FAILED');
 fs.writeFileSync(stateFile,JSON.stringify({machineFingerprint:pre.machineFingerprint,old,next,files,phase:'staged'},null,2),{flag:'wx'});
 save('credentials-02-staged',{ok:true,families:Object.keys(next),localCarriers:carriers,newValuesPrinted:false,qinglongRotation:'blocked-no-confirmed-admin-credential'});
}
function remote(mode){
 const state=read(stateFile);requireOk(state.phase==='staged','ROTATION_PHASE_UNEXPECTED');
 const receipt=path.join(out,'credentials-03-rotated.json');if(mode==='rotate')requireOk(!fs.existsSync(receipt),'ROTATION_ALREADY_RECORDED');
 const source=fs.readFileSync(path.join(__dirname,'rotate-joint.py'),'utf8').replace('__PAYLOAD__',()=>JSON.stringify(JSON.stringify({...state,mode,access:h.read('private/server-workbench/access.json')})));
 const result=JSON.parse(h.python(source,240000));save(mode==='rotate'?'credentials-03-rotated':'credentials-reconciled',result);
 requireOk(result.ok,'REMOTE_ROTATION_NOT_VERIFIED');
}
function sync(){
 const reconciled=path.join(out,'credentials-reconciled.json');const result=read(fs.existsSync(reconciled)?reconciled:path.join(out,'credentials-03-rotated.json'));requireOk(result.ok,'REMOTE_ROTATION_REQUIRED');const s=read(stateFile);requireOk(s.phase==='staged','LOCAL_SYNC_ALREADY_APPLIED');
 const changes=[];
 for(const entry of s.files){
  const file=path.join(h.root,entry.file),text=fs.readFileSync(file,'utf8');requireOk(digest(Buffer.from(text))===entry.sha256,'LOCAL_CARRIER_CHANGED');
  let next=text;const families=[];
  for(const family of Object.keys(s.old)){if(family==='preview'&&entry.file!=='private/server-workbench/backend.local.json')continue;const a=JSON.stringify(s.old[family]).slice(1,-1),b=JSON.stringify(s.next[family]).slice(1,-1);if(next.includes(a)){next=next.split(a).join(b);families.push(family);}}
  JSON.parse(next.replace(/^\uFEFF/,''));requireOk(families.length>0,'CARRIER_NOT_UPDATED');changes.push({file,relative:entry.file,text:next,families});
 }
 const before=h.read('private/backend.local.json').LocalPreview.Key;
 for(const c of changes)fs.writeFileSync(c.file,c.text);
 requireOk(h.read('private/backend.local.json').LocalPreview.Key===before,'LOCAL_PREVIEW_CHANGED');
 s.phase='local-synchronized';delete s.old;fs.writeFileSync(stateFile,JSON.stringify(s,null,2));
 save('credentials-04-local-synced',{ok:true,changed:changes.map(x=>({file:x.relative,families:x.families})),localPreviewKeyPreserved:true,gatewayLoginPreserved:true,oldValuesRemovedFromTaskStaging:true,localApiRestartRequired:true});
}
try{const mode=process.argv[2];if(mode==='stage')stage();else if(mode==='rotate'||mode==='reconcile')remote(mode);else if(mode==='sync')sync();else throw Error('UNKNOWN_ROTATION_MODE');}catch(e){console.error(/^[A-Z0-9_]+$/.test(e.message)?e.message:'ROTATION_FAILED_REDACTED_RECONCILE_BEFORE_RETRY');process.exitCode=1;}
