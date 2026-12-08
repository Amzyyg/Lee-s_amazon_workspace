'use strict';
// One step for migration 0032 and the existing keyword collector; no collection dispatch.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const h=require('./run.cjs'),mode=process.argv[2],batch='keyword-natural-server-20261105';
const out=path.join(h.root,'tmp',batch),hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const load=name=>JSON.parse(fs.readFileSync(path.join(out,name+'.json'),'utf8'));
function save(name,value){fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify({observedAt:new Date().toISOString(),...value},null,2),{flag:'wx'});}
function requireThat(value,code){if(!value)throw Error(code);}
try{
 requireThat(['preflight','freeze','migrate','publish','verify','restore'].includes(mode),'INVALID_KEYWORD_STEP');
 requireThat(!fs.existsSync(path.join(out,'data-'+mode+'.json')),'KEYWORD_STEP_ALREADY_RECORDED');
 const payload={mode,machineFingerprint:h.read('tmp/server-workbench/02-prepared.json').machineFingerprint};
 if(mode!=='preflight')payload.baseline=load('data-preflight').snapshot;
 if(['migrate','publish','verify','restore'].includes(mode))payload.frozen=load('data-freeze');
 if(mode==='migrate'){
  requireThat(!fs.existsSync(path.join(out,'migration-started.json')),'DDL_RESULT_REQUIRES_INSPECTION');
  payload.migration=fs.readFileSync(path.join(h.root,'database/migrations/0032_keyword_natural_supplement.sql'),'utf8');
  save('migration-started',{sha256:hash(payload.migration)});
 }
 if(mode==='publish'){
  requireThat(load('data-migrate').committed,'MIGRATION_RECEIPT_REQUIRED');
  const bytes=fs.readFileSync(path.join(h.root,'collectors/keyword_monitoring.py'));
  payload.collectorBase64=bytes.toString('base64');payload.collectorSha256=hash(bytes);
 }
 if(['verify','restore'].includes(mode))payload.published=load('data-publish');
 if(mode==='restore'){
  requireThat(load('data-verify').ok && load('05-verified').ok && load('07-parser-verified').ok && load('08-policy-verified').ok,'MATCHING_COMPONENT_ACCEPTANCE_REQUIRED');
 }
 const source=fs.readFileSync(path.join(__dirname,'keyword-supplement.py'),'utf8').replace('__KEYWORD_PAYLOAD__',()=>JSON.stringify(JSON.stringify(payload)));
 const result=JSON.parse(h.python(source,180000));requireThat(result.ok,'KEYWORD_STEP_NOT_CONFIRMED');
 save('data-'+mode,result);
 console.log(JSON.stringify({mode,ok:result.ok,counts:result.snapshot?.database.counts,schema:result.snapshot?.database.schema,tasks:result.snapshot?.tasks,collector:mode==='preflight'?result.snapshot?.collector:undefined,frozen:result.frozen,committed:result.committed,published:result.published,sha256:result.sha256,roles:result.roles,readerRows:result.readerRows,opsRows:result.opsRows,historyPreserved:result.historyPreserved,restored:result.restored,executionEnabled:result.executionEnabled}));
}catch(error){const code=/^[A-Z0-9_]+$/.test(error.message)?error.message:'KEYWORD_STEP_FAILED_DETAILS_REDACTED_CHECK_STATE';if(!fs.existsSync(path.join(out,'data-'+mode+'-error.json')))save('data-'+mode+'-error',{code});console.error(code);process.exitCode=1;}
