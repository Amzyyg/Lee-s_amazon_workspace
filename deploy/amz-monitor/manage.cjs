'use strict';
const fs=require('node:fs'),path=require('node:path');
const h=require('../server-workbench/run.cjs');
const mode=process.argv[2];
if(!['preflight','database','tunnel','verify'].includes(mode))throw Error('UNKNOWN_STEP');
const fingerprint=h.read('tmp/server-workbench/02-prepared.json').machineFingerprint;
const payload={mode,fingerprint};
if(mode!=='preflight')payload.credentials=h.read('private/amz-monitor/credentials.json');
if(mode==='database')payload.schema=fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8');
const dir=path.join(h.root,'tmp/amz-monitor');fs.mkdirSync(dir,{recursive:true});
if(['database','tunnel'].includes(mode))fs.writeFileSync(path.join(dir,mode+'-started.json'),JSON.stringify({at:new Date().toISOString()}),{flag:'wx'});
const source=fs.readFileSync(path.join(__dirname,'remote.py'),'utf8').replace('__PAYLOAD__',()=>JSON.stringify(JSON.stringify(payload)));
try {
 const result=JSON.parse(h.python(source,180000));
 fs.writeFileSync(path.join(dir,mode+'.json'),JSON.stringify({at:new Date().toISOString(),...result},null,2));
 console.log(JSON.stringify(result,null,2));
} catch(e){console.error(/^[A-Z0-9_]+$/.test(e.message)?e.message:'AMZ_STEP_FAILED_REDACTED_RECONCILE_BEFORE_RETRY');process.exitCode=1;}
