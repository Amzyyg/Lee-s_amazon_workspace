'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const h=require('../server-workbench/run.cjs');
const mode=process.argv[2];if(!['prepare','preflight','apply'].includes(mode))throw Error('UNKNOWN_BOOTSTRAP_STEP');
const file='private/amz-monitor/config-bootstrap.json';
if(mode==='prepare'){
 const p=process.argv[3];const c=JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''));
 if(c.settings.automation.enabled!==true||c.monitor_targets.length!==7||c.monitor_targets.filter(x=>x.enabled===1).length!==6)throw Error('CANDIDATE_SHAPE_CHANGED');
 c.settings.automation.enabled=false;delete c.meta_public;
 const ids=new Set();const identities=new Set();
 for(const t of c.monitor_targets){if(ids.has(t.id)||!t.id||!Number.isInteger(t.revision)||t.revision<1)throw Error('TARGET_INVALID');ids.add(t.id);JSON.parse(t.settings_json);const k=[t.target_type,t.site,t.seller_id,t.asin,t.keyword].join('|');if(identities.has(k))throw Error('TARGET_DUPLICATE');identities.add(k);t.deleted_at=null;}
 fs.writeFileSync(path.join(h.root,file),JSON.stringify(c,null,2),{flag:'wx'});
 console.log(JSON.stringify({ok:true,settings:2,targets:7,targetEnabled:6,automationEnabled:false,metaExcluded:true}));process.exit(0);
}
const candidate=h.read(file);if(candidate.settings.automation.enabled!==false||candidate.meta_public)throw Error('UNSAFE_BOOTSTRAP');
const payload={mode,candidate,fingerprint:h.read('tmp/server-workbench/02-prepared.json').machineFingerprint};
const dir=path.join(h.root,'tmp/amz-monitor');
if(mode==='apply'){const b=h.read('tmp/amz-monitor/config-preflight.json');if(!b.ok||Date.now()-Date.parse(b.at)>3600000)throw Error('BOOTSTRAP_PREFLIGHT_STALE');payload.baseline=b;fs.writeFileSync(path.join(dir,'config-apply-started.json'),JSON.stringify({at:new Date().toISOString()}),{flag:'wx'});}
try{const source=fs.readFileSync(path.join(__dirname,'bootstrap.py'),'utf8').replace('__PAYLOAD__',()=>JSON.stringify(JSON.stringify(payload)));const r=JSON.parse(h.python(source,120000));fs.writeFileSync(path.join(dir,'config-'+mode+'.json'),JSON.stringify({at:new Date().toISOString(),...r},null,2));console.log(JSON.stringify(r,null,2));}catch(e){console.error(/^[A-Z0-9_]+$/.test(e.message)?e.message:'BOOTSTRAP_FAILED_RECONCILE_BEFORE_RETRY');process.exitCode=1;}
