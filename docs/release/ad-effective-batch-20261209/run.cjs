'use strict';
// One invocation = one authorized step. The host runner is loaded only after local checks.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const dir = __dirname;
const root = path.resolve(dir, '../../..');
const base = 'docs/release/ad-effective-batch-20261209/';
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const ensure = (ok, msg) => { if (!ok) throw Error(msg); };
const [stage, dayArg] = process.argv.slice(2);
const day = Number(dayArg);
const rollback = /^RB-(inspect|setwise|0036|remove|index)$/.test(stage);
const manifest = JSON.parse(read(base+'manifest.json'));
const parents = {S0:null,S1:'S0','S2-sample':'S1',S2:'S1',S3:'S2','S3-repair':'S2',S4:'S3',S5:'S4','S5-verify':'S5','S6-sample':day===1?'S5-verify':'S6-'+(day-1),S6:day===1?'S5-verify':'S6-'+(day-1)};
function localCheck() {
  for (const [file, hash] of Object.entries(manifest)) {
    ensure(!file.split('/').some(part=>['private','.verify','pg_wal','base'].includes(part)),'Unapproved manifest input');
    ensure(digest(fs.readFileSync(path.join(root,file)))===hash, 'Local overlap or changed file: '+file);
  }
  const extra = fs.readdirSync(path.join(root,'database/migrations')).filter(n=>/^\d{4}.*\.sql$/.test(n) && n>='0037' && !manifest['database/migrations/'+n]);
  ensure(!extra.length,'Unreviewed migration overlap: '+extra.join(','));
}
function loadHttp(evidence, sample, required) {
  const file=path.join(evidence,sample+'-http.json');
  if(!fs.existsSync(file) && !required) return null;
  ensure(fs.existsSync(file),'HTTP blocked: missing normal-session '+sample+' receipt');
  const h=JSON.parse(fs.readFileSync(file,'utf8'));
  const expected=sample==='S4-local'?'http://127.0.0.1:5187':sample==='S4-shadow'?process.env.AD_SHADOW_ORIGIN:process.env.AD_LIVE_ORIGIN;
  ensure(expected && h.origin===expected && h.run===process.env.AD_RELEASE_RUN && h.stage===sample,'HTTP receipt run/origin/sample mismatch');
  const paths={campaigns:'/api/ads/campaigns/query',overview:'/api/ads/overview/query',anomalies:'/api/overview/anomalies?section=advertising&region=all&rule=all&page=1&pageSize=50',asin:'/api/business-diagnostics/asin?sourceAccount=jijia-main&marketId=49&asin=B0FJRML9W6&endDate=2026-12-08&displayCurrency=original'};
  for(const [key,route] of Object.entries(paths)) {
    const m=h.results[key]; ensure(m?.path===route && m.method===(['asin','anomalies'].includes(key)?'GET':'POST'),'HTTP route mismatch: '+key);
    if(required) ensure(m.status===200 && m.valid===true && !m.error && Number.isInteger(m.rows) && m.rows>0 && m.ms>0 && m.ms<=2000,'HTTP gate failed: '+key);
  }
  return h;
}
function run() {
  ensure(stage==='CHECK'||Object.hasOwn(parents,stage)||rollback,'Unknown stage');
  localCheck(); if(stage==='CHECK'){ console.log('Offline manifest, query source and overlap checks passed'); return; }
  ensure(!['S6','S6-sample'].includes(stage)||(Number.isInteger(day)&&day>=1&&day<=7),'S6 requires day 1..7');
  const label=['S6','S6-sample'].includes(stage)?stage+'-'+day:stage;
  ensure(process.env.AD_RELEASE_STEP===label,'Coordinator must set AD_RELEASE_STEP to this single authorized step');
  const evidence=path.join(root,'tmp','ad-effective-batch-release',process.env.AD_RELEASE_RUN || '');
  ensure(/^[A-Za-z0-9][A-Za-z0-9_-]{0,48}$/.test(process.env.AD_RELEASE_RUN||''),'Set a new AD_RELEASE_RUN once per rollout');
  fs.mkdirSync(evidence,{recursive:true});
  const lock=path.join(evidence,'in-progress'); fs.writeFileSync(lock,label,{flag:'wx'});
  let s0Sample=null;
  try {
    const files=fs.readdirSync(evidence); const parent=parents[stage];
    ensure(rollback||!files.some(f=>/^RB-(?!inspect-).*\.json$/.test(f)),'Rollout closed after rollback');
    const success=path.join(evidence,label+'.json');
    ensure(stage==='S2-sample'||!fs.existsSync(success),'Already completed');
    ensure(stage!=='S0'||files.every(f=>f==='in-progress'||f==='S0-http.json'||/^S0-(?:blocked-)?\d+\.json$/.test(f)),'S0 needs a fresh run directory');
    const previous=parent?JSON.parse(fs.readFileSync(path.join(evidence,parent+'.json'),'utf8')):{};
    if(parent) ensure(previous.ok && previous.stage===parent.split(/-\d+$/)[0] && previous.bundle===digest(JSON.stringify(manifest)), 'Incomplete or mismatched prior receipt');
    if(stage==='S2') {
      const samples=files.filter(f=>/^S2-sample-\d+\.json$/.test(f)).map(f=>JSON.parse(fs.readFileSync(path.join(evidence,f))));
      ensure(samples.some(s=>s.ok && s.age_hours>=1 && s.age_hours<12) && samples.some(s=>s.ok && s.age_hours>=12 && s.age_hours<24),'Missing first/second half-day drift observations');
    }
    if(stage==='S6') ensure(files.some(f=>f.startsWith('S6-sample-'+day+'-') && JSON.parse(fs.readFileSync(path.join(evidence,f))).ok),'Missing daily intermediate observation');
    if(!rollback && files.includes('S5-intent.json')) ensure(!files.some(f=>/^S5(?:-verify)?-blocked-/.test(f)),'S5 fault requires reconciliation and authorized rollback');
    const transport=require(path.join(root,'deploy/server-workbench/run.cjs'));
    let window_report=null;
    if(stage==='S0') {
      s0Sample=JSON.parse(transport.python(read(base+'checks.py')+'\n'+read(base+'s0-completed.py'),45000));
      ensure(Array.isArray(s0Sample.problems) && s0Sample.problems.length===0 && s0Sample.completed.length===5,
        'S0 completed execution check: '+(s0Sample.problems||[]).join(', '));
      window_report=s0Sample;
    } else if(['S1','S3','S3-repair','S5'].includes(stage)){
      window_report=transport.python(read(base+'checks.py')+'\n'+read(base+'write-window.py'),45000);
      const lines=window_report.trim().split(/\r?\n/); const jobs=JSON.parse(lines[0]);
      const runs=lines.filter(l=>l.startsWith('{')).map(l=>JSON.parse(l)); const logs=runs.filter(r=>r.log_kind);
      ensure(jobs.projection_id_schedule_disabled?.some(([id,cron,disabled])=>id && cron==='*/1 * * * *' && disabled===0) && runs.some(r=>r.active_writer_processes===0 && r.recent_log_files_examined===5) && logs.length===5 && logs.every(r=>r.errors===0 && (r.log_kind==='project'?r.projection_complete>0:r.end_markers===1)) && /^yfn_data\|on\|[1-9]\d*\|.*\|0$/.test(lines.at(-1)), 'Qinglong window/enabled schedule/five recent logs/activity unverified');
    }
    const sql={catalog:read(base+'catalog.sql'),parity:read(base+'parity.sql')};
    const select={S1:['install','database/migrations/0037_reporting_ad_effective_batch_table.sql'],S3:['build','database/migrations/0038_reporting_ad_fact_market_index.sql'],S5:['switch','database/migrations/0039_reporting_ad_daily_switch.sql'],'RB-setwise':['setwise','database/rollbacks/0039_down_setwise.sql'],'RB-0036':['original','database/rollbacks/0039_down_0036.sql'],'RB-remove':['remove','database/rollbacks/0037_down.sql']}[stage];
    if(select) sql[select[0]]=read(select[1]);
    const payload={run:process.env.AD_RELEASE_RUN,stage,day,previous,sql,window_report,api_sha:manifest['tmp/workbench-release-20261209/api-build/Yfn.Workbench.Api.dll'],queries:JSON.parse(read(base+'query-text.json'))};
    payload.product_query=read(base+'product-evidence.sql');
    if(stage==='S0') payload.http=loadHttp(evidence,'S0',false);
    if(stage==='S4' && process.env.AD_CANDIDATE_MODE!=='clone') {
      payload.http=loadHttp(evidence,'S4-local',true);
      payload.build=JSON.parse(fs.readFileSync(path.join(evidence,'candidate-build.json'),'utf8'));
      const p=payload.http.proof;
      ensure(p?.run===payload.build.run && p.run===process.env.AD_RELEASE_RUN && p.origin===payload.http.origin && p.candidate_sha===payload.build.candidate_sha && payload.build.api_sha===payload.api_sha && payload.build.verified_sources===117,'local candidate proof/build mismatch');
      ensure(Object.values(payload.http.results).every(m=>m.candidateReads>0),'full request did not execute rewritten SQL');
    } else if(stage==='S4') {
      payload.http=loadHttp(evidence,'S4-shadow',true);
      payload.shadow=JSON.parse(fs.readFileSync(path.join(evidence,'shadow-proof.json'),'utf8'));
      ensure(payload.shadow.run===process.env.AD_RELEASE_RUN && payload.shadow.origin===payload.http.origin && process.env.AD_LIVE_ORIGIN && payload.http.origin!==process.env.AD_LIVE_ORIGIN,'shadow identity/origin not verified');
    }
    if(stage==='S5-verify') payload.http=loadHttp(evidence,'S5-live',true);
    if(stage==='S5') fs.writeFileSync(path.join(evidence,'S5-intent.json'),JSON.stringify({stage,prior:previous.public_sha||previous.after.public_sha,created:Date.now()/1000,recovery:'Unknown until receipt. Inspect then restore independent view; never resend S5.'}),{flag:'wx'});
    const encoded=Buffer.from(JSON.stringify(payload)).toString('base64');
    const output=transport.python(`import base64,json\nP=json.loads(base64.b64decode('${encoded}'))\n`+read(base+'checks.py')+'\n'+read(base+'stages.py'),2400000);
    const receipt=JSON.parse(output); receipt.bundle=digest(JSON.stringify(manifest));
    if(stage==='S5' && !receipt.ok) receipt.recovery='Stop. Commit may have succeeded. RB-inspect, then authorized RB-setwise or RB-0036.';
    const suffix=(!receipt.ok||['S2-sample','S6-sample','RB-inspect'].includes(stage))?'-'+Date.now():'';
    fs.writeFileSync(path.join(evidence,label+suffix+'.json'),JSON.stringify(receipt,null,2),{flag:'wx'});
    console.log(JSON.stringify(receipt)); ensure(receipt.ok,'Stage failed; reconcile committed database state before retry');
  } catch(err) {
    const switched=['S5','S5-verify'].includes(stage) && fs.existsSync(path.join(evidence,'S5-intent.json'));
    fs.writeFileSync(path.join(evidence,`${label}-blocked-${Date.now()}.json`),JSON.stringify({stage,ok:false,error:err.message,...(s0Sample?{window_check:s0Sample,bundle:digest(JSON.stringify(manifest))}:{}),recovery:switched?'Freeze. Inspect S5 state with RB-inspect; rollback if switched. S6 blocked.':null}));
    throw err;
  } finally { fs.unlinkSync(lock); }
}
try {run();} catch(err){console.error(err.message); process.exitCode=1;}
