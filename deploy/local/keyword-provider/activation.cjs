'use strict';
// One explicitly selected activation step; never dispatches collection or changes server application services.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const transport = require('../performance-goals/remote.cjs');
const root = transport.root, receipts = path.join(root, 'tmp/keyword-provider-activation');
const scriptPath = '/ql/data/scripts/yfn_new/keyword_monitoring.py';
const runtimePath = '/ql/data/scripts/yfn_new/keyword_monitoring_runtime.json';
const backup = '/ql/data/yfn-new-private/keyword-provider-20261104';
const commands = ['yfn_new/yfn_keyword_monitoring.py', 'yfn_new/yfn_keyword_monitoring.py --manual'];
const phase = process.argv[2];
function requireThat(ok, code) { if (!ok) throw transport.safeError(code); }
function load(name) { return JSON.parse(fs.readFileSync(path.join(receipts, name + '.json'), 'utf8')); }
function save(name, value) { fs.mkdirSync(receipts, {recursive: true}); fs.writeFileSync(path.join(receipts, name + '.json'), JSON.stringify(value, null, 2)); }
function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function sha(bytes) { return crypto.createHash('sha256').update(bytes).digest('hex'); }
function sql(h, query) { return JSON.parse(h.sql('BEGIN READ ONLY;\n' + query + '\nROLLBACK;').split(/\r?\n/).filter(x => x && !['BEGIN','ROLLBACK','SET'].includes(x)).join('\n')); }
function python(h, source) { return JSON.parse(h.remote("set -eu\nsudo -n docker exec -i yfn-qinglong /ql/data/yfn-new-private/venv/bin/python -B - <<'KEYWORD_PY'\n" + source + '\nKEYWORD_PY\n').trim()); }
function services(h) {
  const source = `import subprocess,json
units=['yfn-workbench-api.service','yfn-workbench-web.service']
print(json.dumps({u:subprocess.check_output(['systemctl','show',u,'--property=ActiveState,MainPID,ExecMainStartTimestamp','--no-pager'],text=True).strip() for u in units}))`;
  return JSON.parse(h.remote("set -eu\npython3 - <<'KEYWORD_PY'\n" + source + '\nKEYWORD_PY\n').trim());
}
const inspectPython = `import json,os,hashlib
from pathlib import Path
base=Path('/ql/data/scripts/yfn_new')
files={}
for n in ['keyword_monitoring.py','yfn_keyword_monitoring.py','keyword_monitoring_runtime.json']:
 p=base/n;s=p.stat();files[n]={'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'bytes':s.st_size,'mode':s.st_mode&0o777,'uid':s.st_uid,'gid':s.st_gid}
r=json.loads((base/'keyword_monitoring_runtime.json').read_text(encoding='utf-8-sig'))
active=[]
for p in Path('/proc').iterdir():
 if not p.name.isdigit():continue
 try:a=(p/'cmdline').read_bytes().split(b'\\x00')
 except (FileNotFoundError,PermissionError,ProcessLookupError):continue
 if any(Path(x.decode(errors='replace')).name in ('yfn_keyword_monitoring.py','keyword_monitoring.py') for x in a if x):active.append(int(p.name))
print(json.dumps({'files':files,'runtime':{k:r.get(k) for k in ('execution_enabled','scope_confirmed','timezone')},'activeKeywordPids':active}))`;
const stateSql = `SELECT json_build_object(
 'database',current_database(),'role',current_user,'databaseStartedAt',pg_postmaster_start_time(),
 'providerColumn',(SELECT json_build_object('nullable',is_nullable,'default',column_default) FROM information_schema.columns WHERE table_schema='ops' AND table_name='keyword_monitor_configuration' AND column_name='provider_id'),
 'providerView',to_regclass('mart.keyword_rank_daily_by_provider')::text,
 'windows',(SELECT json_agg(json_build_object('column',column_name,'nullable',is_nullable) ORDER BY column_name) FROM information_schema.columns WHERE table_schema='raw' AND table_name='keyword_rank_response' AND column_name IN ('window_from','window_to')),
 'scopes',(SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY project_id,site_code),'[]'::jsonb) FROM ops.keyword_monitor_configuration c),
 'counts',json_build_object(
  'requests',(SELECT count(*) FROM ops.refresh_request WHERE module_key='keywordMonitoring'),
  'open',(SELECT count(*) FROM ops.refresh_request WHERE module_key='keywordMonitoring' AND state IN ('pending','processing')),
  'raw',(SELECT count(*) FROM raw.keyword_rank_response),
  'core',(SELECT count(*) FROM core.keyword_rank_observation),
  'usage',(SELECT count(*) FROM ops.usage_ledger u JOIN ops.refresh_request r ON r.request_id=u.request_id WHERE r.module_key='keywordMonitoring')),
 'providerHistory',(SELECT coalesce(json_agg(t ORDER BY provider_id),'[]'::json) FROM (SELECT provider_id,count(*) AS rows FROM core.keyword_rank_observation GROUP BY provider_id) t),
 'oldView',pg_get_viewdef('mart.keyword_rank_daily'::regclass,true),
 'agingView',to_regclass('mart.fba_inventory_aging')::text
);`;
async function tasks(h) {
  const target = JSON.parse(fs.readFileSync(path.join(root, 'private/backend.local.json'), 'utf8').replace(/^\uFEFF/, '')).Collection.Target;
  const token = (await h.call('/open/auth/token?' + new URLSearchParams({client_id: target.ClientId, client_secret: target.ClientSecret}))).token;
  const listed = await h.call('/open/crons', token), rows = Array.isArray(listed) ? listed : listed.data;
  requireThat(Array.isArray(rows), 'TASK_LIST_SHAPE');
  const result = [];
  for (const command of commands) {
    const found = rows.filter(x => x.command === command);
    requireThat(found.length === 1, 'KEYWORD_TASK_AMBIGUOUS');
    const t = found[0], response = await h.call('/open/crons/' + t.id + '/instances', token);
    const instances = Array.isArray(response) ? response : response.data;
    requireThat(Array.isArray(instances), 'INSTANCE_SHAPE');
    result.push({id:t.id,command:t.command,schedule:t.schedule,isDisabled:t.isDisabled,allow_multiple_instances:t.allow_multiple_instances,active:instances.filter(x => x.finished_at == null).length});
  }
  return result;
}
async function snapshot(h) { return {at:new Date().toISOString(),database:sql(h,stateSql),collector:python(h,inspectPython),tasks:await tasks(h),services:services(h)}; }
function idle(s) { requireThat(s.database.counts.open === 0 && s.tasks.every(x => x.active === 0) && s.collector.activeKeywordPids.length === 0, 'KEYWORD_NOT_IDLE'); }
function preserve(before, after, migrated) {
  requireThat(same(before.services,after.services), 'SERVER_APPLICATION_IDENTITY_CHANGED');
  requireThat(same(before.tasks,after.tasks), 'TASKS_CHANGED');
  requireThat(same(before.database.counts,after.database.counts), 'KEYWORD_COUNTS_CHANGED');
  requireThat(same(before.database.providerHistory,after.database.providerHistory), 'PROVIDER_HISTORY_CHANGED');
  requireThat(before.database.databaseStartedAt === after.database.databaseStartedAt, 'DATABASE_RESTARTED');
  requireThat(before.database.oldView === after.database.oldView, 'OLD_VIEW_CHANGED');
  const scopes = after.database.scopes.map(x => { const c={...x}; if(migrated) delete c.provider_id; return c; });
  requireThat(same(before.database.scopes, scopes), 'SCOPE_CONFIGURATION_CHANGED');
  requireThat(same(before.collector.files['yfn_keyword_monitoring.py'],after.collector.files['yfn_keyword_monitoring.py']), 'WRAPPER_CHANGED');
}
const mutationHeader = `import json,os,hashlib
from pathlib import Path
p=Path('${runtimePath}');b=Path('${backup}')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def atomic(p,data,mode,uid,gid):
 t=p.with_name(p.name+'.keyword-provider-stage')
 with t.open('xb') as f:f.write(data);f.flush();os.fsync(f.fileno())
 os.chmod(t,mode);os.chown(t,uid,gid);os.replace(t,p)
`;
async function main() {
  requireThat(['preflight','freeze','migrate','publish','verify','restore'].includes(phase), 'INVALID_STEP');
  requireThat(!fs.existsSync(path.join(receipts,phase+'.json')), 'STEP_ALREADY_RECORDED');
  const h = transport.guarded();
  if (phase === 'preflight') {
    const s = await snapshot(h); save(phase,s); idle(s);
    requireThat(s.database.database === 'yfn_data' && s.database.role === 'yfn_admin', 'DB_IDENTITY');
    requireThat(s.database.providerColumn === null && s.database.providerView === null, 'MIGRATION_STATE_REQUIRES_INSPECTION');
    console.log(JSON.stringify({ok:true,phase,scopes:s.database.scopes.map(x=>({project:x.project_id,site:x.site_code,enabled:x.enabled,asins:x.asins.length,keywords:x.keywords.length,pairs:x.enabled_pairs.length})),counts:s.database.counts,providerHistory:s.database.providerHistory,collector:s.collector,tasks:s.tasks,services:s.services},null,2)); return;
  }
  const before = load('preflight');
  if (phase === 'freeze') {
    const current=await snapshot(h); idle(current); preserve(before,current,false);
    requireThat(same(before.collector,current.collector), 'COLLECTOR_CHANGED');
    const result=python(h,mutationHeader+`
assert sha(p)=='${before.collector.files['keyword_monitoring_runtime.json'].sha256}','RUNTIME_CHANGED'
b.mkdir(mode=0o700)
original=p.read_bytes();saved=b/'keyword_monitoring_runtime.json';saved.write_bytes(original);saved.chmod(0o600)
r=json.loads(original.decode('utf-8-sig'));r['execution_enabled']=False;s=p.stat()
atomic(p,(json.dumps(r,ensure_ascii=False,indent=2)+'\\n').encode(),s.st_mode&0o777,s.st_uid,s.st_gid)
print(json.dumps({'frozen':json.loads(p.read_text())['execution_enabled'] is False,'runtimeSha256':sha(p),'backup':'${backup}'}))`);
    save(phase,result);requireThat(result.frozen,'FREEZE_FAILED');console.log(JSON.stringify({ok:true,phase,...result}));return;
  }
  if (phase === 'migrate') {
    const frozen=load('freeze'),s=await snapshot(h);idle(s);preserve(before,s,false);
    requireThat(s.collector.runtime.execution_enabled===false && s.collector.files['keyword_monitoring_runtime.json'].sha256===frozen.runtimeSha256,'NOT_FROZEN');
    requireThat(s.database.providerColumn===null && s.database.providerView===null,'MIGRATION_ALREADY_PRESENT');
    const migration=fs.readFileSync(path.join(root,'database/migrations/0031_keyword_monitor_provider.sql'),'utf8');
    requireThat(!fs.existsSync(path.join(receipts,'migration-started.json')),'PRIOR_DDL_OUTCOME_REQUIRES_INSPECTION');
    save('migration-started',{at:new Date().toISOString(),sha256:sha(migration)});
    const output=h.sql(migration+"\nSELECT 'MIGRATION_0031_COMMITTED';");
    requireThat(output.includes('MIGRATION_0031_COMMITTED'),'NO_COMMIT_RECEIPT');
    save(phase,{at:new Date().toISOString(),committed:true,sha256:sha(migration)});console.log('MIGRATION_0031_COMMITTED');return;
  }
  if (phase === 'publish') {
    requireThat(load('migrate').committed,'MIGRATION_NOT_RECORDED');
    const frozen=load('freeze'),s=await snapshot(h);idle(s);preserve(before,s,true);
    requireThat(s.collector.files['keyword_monitoring_runtime.json'].sha256===frozen.runtimeSha256,'NOT_FROZEN');
    const bytes=fs.readFileSync(path.join(root,'collectors/keyword_monitoring.py'));
    const result=python(h,mutationHeader+`
import base64,sys
assert sha(p)=='${frozen.runtimeSha256}','RUNTIME_CHANGED'
target=Path('${scriptPath}');assert sha(target)=='${before.collector.files['keyword_monitoring.py'].sha256}','SCRIPT_CHANGED'
data=base64.b64decode('${bytes.toString('base64')}');compile(data.decode('utf-8-sig'),str(target),'exec')
s=target.stat();saved=b/'keyword_monitoring.py';saved.write_bytes(target.read_bytes());saved.chmod(0o600)
atomic(target,data,s.st_mode&0o777,s.st_uid,s.st_gid)
assert sha(target)=='${sha(bytes)}','PUBLISHED_BYTES_MISMATCH'
sys.path.insert(0,str(target.parent));import keyword_monitoring
print(json.dumps({'published':True,'sha256':sha(target),'importOnly':True,'mode':target.stat().st_mode&0o777,'filesPublished':['keyword_monitoring.py']}))`);
    save(phase,result);console.log(JSON.stringify({ok:true,phase,...result}));return;
  }
  if (phase === 'verify') {
    const published=load('publish'),s=await snapshot(h);idle(s);preserve(before,s,true);
    requireThat(s.collector.runtime.execution_enabled===false,'NOT_FROZEN');
    requireThat(s.collector.files['keyword_monitoring.py'].sha256===published.sha256,'SCRIPT_BYTES_CHANGED');
    requireThat(s.database.scopes.every(x=>x.provider_id==='sorftime-legacy'),'DEFAULT_SOURCE_WRONG');
    requireThat(s.database.providerColumn?.nullable==='NO' && s.database.providerColumn.default==="'sorftime-legacy'::text" && s.database.windows.every(x=>x.nullable==='YES') && s.database.providerView==='mart.keyword_rank_daily_by_provider','SCHEMA_NOT_READY');
    s.reader=sql(h,"SET LOCAL ROLE yfn_reader; SELECT json_build_object('readable',true,'rows',(SELECT count(*) FROM mart.keyword_rank_daily_by_provider),'byProvider',(SELECT coalesce(json_agg(t ORDER BY provider_id),'[]'::json) FROM (SELECT provider_id,count(*) AS rows FROM mart.keyword_rank_daily_by_provider GROUP BY provider_id) t));");
    save(phase,s);console.log(JSON.stringify({ok:true,phase,historyAndScopesPreserved:true,serverApplicationsUnchanged:true,counts:s.database.counts,reader:s.reader}));return;
  }
  if (phase === 'restore') {
    load('verify');const frozen=load('freeze'),s=await snapshot(h);idle(s);preserve(before,s,true);
    requireThat(s.collector.files['keyword_monitoring.py'].sha256===load('publish').sha256,'PUBLISHED_SCRIPT_CHANGED');
    const result=python(h,mutationHeader+`
assert sha(p)=='${frozen.runtimeSha256}','FROZEN_RUNTIME_CHANGED'
saved=b/'keyword_monitoring_runtime.json';assert sha(saved)=='${before.collector.files['keyword_monitoring_runtime.json'].sha256}','BACKUP_CHANGED'
s=p.stat();atomic(p,saved.read_bytes(),s.st_mode&0o777,s.st_uid,s.st_gid)
print(json.dumps({'restored':sha(p)=='${before.collector.files['keyword_monitoring_runtime.json'].sha256}','executionEnabled':json.loads(p.read_text(encoding='utf-8-sig'))['execution_enabled']}))`);
    save(phase,result);requireThat(result.restored,'RESTORE_FAILED');console.log(JSON.stringify({ok:true,phase,...result}));
  }
}
main().catch(error=>{const code=transport.safeCode(error,'ACTIVATION_STEP_FAILED');save(phase+'-error',{at:new Date().toISOString(),code,pgIdentifier:transport.pgIdentifier(error)});console.error(code);process.exitCode=1;});
