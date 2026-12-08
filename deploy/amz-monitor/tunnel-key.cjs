'use strict';
const fs=require('node:fs'),path=require('node:path');
const h=require('../server-workbench/run.cjs');
const mode=process.argv[2];
if(!['preflight','apply'].includes(mode))throw Error('UNKNOWN_KEY_STEP');
const dir=path.join(h.root,'tmp/amz-monitor');
fs.mkdirSync(dir,{recursive:true});
const payload={mode,fingerprint:h.read('tmp/server-workbench/02-prepared.json').machineFingerprint,publicKey:'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIM0FDAPwBhMQHOis0SC8WaG8FCjmNHp14le3NbAm+wLp amz-runner@windows'};
if(mode==='apply'){
 payload.baseline=h.read('tmp/amz-monitor/key-preflight.json');
 if(Date.now()-Date.parse(payload.baseline.at)>3600000)throw Error('KEY_PREFLIGHT_STALE');
 fs.writeFileSync(path.join(dir,'key-apply-started.json'),JSON.stringify({at:new Date().toISOString()}),{flag:'wx'});
}
try {
 const source=fs.readFileSync(path.join(__dirname,'tunnel-key.py'),'utf8').replace('__PAYLOAD__',()=>JSON.stringify(JSON.stringify(payload)));
 const result=JSON.parse(h.python(source,120000));
 fs.writeFileSync(path.join(dir,'key-'+mode+'.json'),JSON.stringify({at:new Date().toISOString(),...result},null,2));
 console.log(JSON.stringify(result,null,2));
}catch(e){console.error(/^[A-Z0-9_]+$/.test(e.message)?e.message:'KEY_STEP_FAILED_REDACTED_RECONCILE_BEFORE_RETRY');process.exitCode=1;}
