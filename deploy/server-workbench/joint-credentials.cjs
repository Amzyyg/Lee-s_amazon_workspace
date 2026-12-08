'use strict';
// Authorized joint release credential maintenance. Never print private input or raw exceptions.
const fs=require('node:fs'),path=require('node:path');
const h=require('./run.cjs');
const out=path.join(h.root,'tmp/joint-release-20261105');
function save(name,value){fs.mkdirSync(out,{recursive:true});const result={observedAt:new Date().toISOString(),...value};fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify(result,null,2),{flag:'wx'});console.log(JSON.stringify(result));}
function remote(mode,extra={}){const expected=h.read('tmp/server-workbench/02-prepared.json').machineFingerprint;const source=fs.readFileSync(path.join(__dirname,'joint-credentials.py'),'utf8').replace('__PAYLOAD__',()=>JSON.stringify(JSON.stringify({mode,machineFingerprint:expected,...extra})));return JSON.parse(h.python(source,180000));}
async function main(){const mode=process.argv[2];if(mode==='preflight'){const c=h.read('private/backend.local.json');save('credentials-01-preflight',remote(mode,{local:c}));return;}if(['mounts','ql-contract'].includes(mode)){save('credentials-01-'+mode,remote(mode));return;}throw Error('UNKNOWN_CREDENTIAL_STEP');}
main().catch(e=>{console.error(/^[A-Z0-9_]+$/.test(e.message)?e.message:'CREDENTIAL_STEP_FAILED_REDACTED_RECONCILE_BEFORE_RETRY');process.exitCode=1;});
