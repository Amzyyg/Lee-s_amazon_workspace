'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const h=require('./run.cjs');
const digest=(b,alg='sha256')=>crypto.createHash(alg).update(b).digest('hex');
function remoteFile(name,payload,timeout=180000){let source=fs.readFileSync(path.join(__dirname,name),'utf8');if(!source.includes('__DEPLOY_PAYLOAD__'))throw Error('PAYLOAD_PLACEHOLDER_MISSING');source=source.replace('__DEPLOY_PAYLOAD__',()=>JSON.stringify(JSON.stringify(payload)));return JSON.parse(h.python(source,timeout));}
function upload(local,remote,hash,algorithm,machineFingerprint){
 const data=fs.readFileSync(path.join(h.root,local));if(digest(data,algorithm)!==hash)throw Error('UPLOAD_SOURCE_CHANGED');
 const source=`import sys,hashlib,pathlib,json,os\np=pathlib.Path(${JSON.stringify(remote)})\nassert hashlib.sha256(pathlib.Path('/etc/machine-id').read_bytes()).hexdigest()==${JSON.stringify(machineFingerprint)}\nassert p.parent==pathlib.Path('/opt/yfn-workbench/incoming')\nb=sys.stdin.buffer.read()\nassert hashlib.new(${JSON.stringify(algorithm)},b).hexdigest()==${JSON.stringify(hash)}\nfd=os.open(p,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)\nwith os.fdopen(fd,'wb') as f: f.write(b)\nprint(json.dumps({'ok':True,'bytes':len(b),'name':p.name}))`;
 const quoted="'"+source.replace(/'/g,"'\\''")+"'";
 return JSON.parse(h.ssh(data,['sudo','-n','python3','-c',quoted],600000));
}
(async()=>{
 const mode=process.argv[2],prepared=h.read('tmp/server-workbench/02-prepared.json');
 if(mode==='dependencies'){h.save('03-dependencies',remoteFile('dependencies.py',prepared,900000));return;}
 if(mode==='runtime-upload'){const r=h.read('tmp/server-workbench/02-runtime.json');h.save('04-runtime-upload',upload('tmp/server-workbench/aspnetcore-runtime.tar.gz','/opt/yfn-workbench/incoming/aspnetcore-runtime.tar.gz',r.sha512,'sha512',prepared.machineFingerprint));return;}
 if(mode==='release-upload'){h.save('05-release-upload',upload('tmp/server-workbench/release.tar.gz','/opt/yfn-workbench/incoming/'+prepared.releaseId+'.tar.gz',prepared.archiveSha256,'sha256',prepared.machineFingerprint));return;}
 if(mode==='configure'){
  const names=prepared.privateFileNames,privateFiles={};for(const n of names)privateFiles[n]=fs.readFileSync(path.join(h.root,'private/server-workbench',n)).toString('base64');
  if(digest(Buffer.from(privateFiles['ai-models.json'],'base64'))!==prepared.modelFileSha256||digest(fs.readFileSync(path.join(h.root,'private/ai-models.json')))!==prepared.modelFileSha256)throw Error('MODEL_CONFIG_CHANGED');
  const payload={...prepared,runtime:h.read('tmp/server-workbench/02-runtime.json'),privateFiles,access:h.read('private/server-workbench/access.json'),nginxTemplate:fs.readFileSync(path.join(__dirname,'nginx.conf'),'utf8'),apiService:fs.readFileSync(path.join(__dirname,'yfn-workbench-api.service'),'utf8'),webService:fs.readFileSync(path.join(__dirname,'yfn-workbench-web.service'),'utf8')};
  h.save('06-configured',remoteFile('configure.py',payload));return;
 }
 if(mode==='activate'){h.save('07-activated',remoteFile('activate.py',prepared));return;}
 if(mode==='verify'){const result=remoteFile('verify.py',{...prepared,access:h.read('private/server-workbench/access.json'),baseline:h.read('tmp/server-workbench/01-preflight.json'),helperSha256:digest(fs.readFileSync(path.join(h.root,'deploy/qinglong/translation_sync.py'),'utf8').replace(/\r\n/g,'\n'))});h.save('08-verified',result);if(!result.ok)process.exitCode=1;return;}
 throw Error('UNKNOWN_STEP');
})().catch(e=>{console.error(/^[A-Z0-9_]+$/.test(e.message)?e.message:'SERVER_STEP_FAILED_DETAILS_REDACTED');process.exitCode=1;});
