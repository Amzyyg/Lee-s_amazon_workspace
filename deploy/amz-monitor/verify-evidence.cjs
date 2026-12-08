'use strict';
const fs=require('node:fs'),path=require('node:path');const h=require('../server-workbench/run.cjs');
const payload={fingerprint:h.read('tmp/server-workbench/02-prepared.json').machineFingerprint,approved:h.read('private/amz-monitor/config-bootstrap.json')};
try{const source=fs.readFileSync(path.join(__dirname,'verify-evidence.py'),'utf8').replace('__PAYLOAD__',()=>JSON.stringify(JSON.stringify(payload)));const r=JSON.parse(h.python(source,120000));fs.writeFileSync(path.join(h.root,'tmp/amz-monitor/independent-evidence.json'),JSON.stringify({at:new Date().toISOString(),...r},null,2));console.log(JSON.stringify(r,null,2));if(!r.ok)process.exitCode=1;}catch(e){console.error(/^[A-Z0-9_]+$/.test(e.message)?e.message:'EVIDENCE_VERIFY_FAILED_REDACTED');process.exitCode=1;}
