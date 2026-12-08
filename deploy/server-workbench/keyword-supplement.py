import base64, hashlib, json, pathlib, re, subprocess, sys, urllib.parse, urllib.request
P=json.loads(__KEYWORD_PAYLOAD__)
BASE=pathlib.Path('/opt/yfn-workbench')
BACKUP='/ql/data/yfn-new-private/keyword-natural-20261105'
COMMANDS=('yfn_new/yfn_keyword_monitoring.py','yfn_new/yfn_keyword_monitoring.py --manual')
def require(ok,code):
    if not ok:raise RuntimeError(code)
def run(args,source=None):
    r=subprocess.run(args,input=source,capture_output=True,text=True,timeout=90)
    require(r.returncode==0,'KEYWORD_REMOTE_COMMAND_FAILED')
    return r.stdout.strip()
def sql(text,readonly=True):
    query=('BEGIN READ ONLY; SET LOCAL statement_timeout=\'15s\';\n'+text+'\nROLLBACK;') if readonly else text
    return run(['docker','exec','-i','yfn-postgres','psql','-XqAt','-v','ON_ERROR_STOP=1','-U','yfn_admin','-d','yfn_data'],query)
def query(text):return json.loads(sql(text))
def container_python(source):
    return json.loads(run(['docker','exec','-i','yfn-qinglong','/ql/data/yfn-new-private/venv/bin/python','-B','-'],source))
def ql(route,token=None):
    headers={'Authorization':'Bearer '+token} if token else {}
    with urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:15700'+route,headers=headers),timeout=20) as response:data=json.load(response)
    require(data.get('code')==200,'QINGLONG_READ_FAILED')
    return data['data']
def array(value):
    rows=value if isinstance(value,list) else value.get('data')
    require(isinstance(rows,list),'QINGLONG_ARRAY_SHAPE')
    return rows
def tasks():
    target=json.loads((BASE/'shared/private/api/backend.local.json').read_text(encoding='utf-8-sig'))['Collection']['Target']
    token=ql('/open/auth/token?'+urllib.parse.urlencode({'client_id':target['ClientId'],'client_secret':target['ClientSecret']}))['token']
    listed=array(ql('/open/crons',token));result=[]
    for command in COMMANDS:
        found=[t for t in listed if t['command']==command];require(len(found)==1,'KEYWORD_TASK_NOT_UNIQUE')
        t=found[0];require(str(t['id']).isdigit(),'KEYWORD_TASK_ID_INVALID')
        instances=array(ql('/open/crons/'+str(t['id'])+'/instances',token))
        result.append({k:t.get(k) for k in ('id','command','schedule','isDisabled','allow_multiple_instances')})
        result[-1]['active']=sum(1 for i in instances if i.get('finished_at') is None)
    return result
INSPECT=r'''import hashlib,json,pathlib
root=pathlib.Path('/ql/data/scripts/yfn_new');files={}
for name in ('keyword_monitoring.py','yfn_keyword_monitoring.py','keyword_monitoring_runtime.json'):
 p=root/name;s=p.stat();files[name]={'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'bytes':s.st_size,'mode':s.st_mode&0o777,'uid':s.st_uid,'gid':s.st_gid}
r=json.loads((root/'keyword_monitoring_runtime.json').read_text(encoding='utf-8-sig'))
config=pathlib.Path(r['config_path']);cfg=json.loads(config.read_text(encoding='utf-8-sig'))
active=[]
for p in pathlib.Path('/proc').iterdir():
 if not p.name.isdigit():continue
 try:args=(p/'cmdline').read_bytes().split(b'\0')
 except (FileNotFoundError,PermissionError,ProcessLookupError):continue
 if any(pathlib.Path(a.decode(errors='replace')).name in ('keyword_monitoring.py','yfn_keyword_monitoring.py') for a in args if a):active.append(int(p.name))
print(json.dumps({'files':files,'runtime':{k:r.get(k) for k in ('execution_enabled','scope_confirmed','timezone')},'activePids':active,'configSha256':hashlib.sha256(config.read_bytes()).hexdigest(),'collectorRoleMatches':cfg['postgres'].get('user')=='yfn_collector'}))
'''
STATE_SQL="""SELECT json_build_object(
 'database',current_database(),'role',current_user,'startedAt',pg_postmaster_start_time(),
 'schema',json_build_object('checkTable',to_regclass('ops.keyword_natural_check')::text,'statusView',to_regclass('mart.keyword_natural_status')::text),
 'scopes',(SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY project_id,site_code),'[]'::jsonb) FROM ops.keyword_monitor_configuration c),
 'counts',json_build_object('requests',(SELECT count(*) FROM ops.refresh_request WHERE module_key='keywordMonitoring'),
  'open',(SELECT count(*) FROM ops.refresh_request WHERE module_key='keywordMonitoring' AND state IN ('pending','processing')),
  'raw',(SELECT count(*) FROM raw.keyword_rank_response),'core',(SELECT count(*) FROM core.keyword_rank_observation),
  'usage',(SELECT count(*) FROM ops.usage_ledger u JOIN ops.refresh_request r USING(request_id) WHERE r.module_key='keywordMonitoring')),
 'oldView',pg_get_viewdef('mart.keyword_rank_daily'::regclass,true),
 'providerView',pg_get_viewdef('mart.keyword_rank_daily_by_provider'::regclass,true));"""
def snapshot():return {'database':query(STATE_SQL),'collector':container_python(INSPECT),'tasks':tasks()}
def idle(s):
    require(s['database']['counts']['open']==0 and not s['collector']['activePids'] and all(t['active']==0 for t in s['tasks']),'KEYWORD_WORK_IN_FLIGHT')
def preserved(s):
    b=P['baseline']
    for name in ('scopes','counts','startedAt','oldView','providerView'):require(s['database'][name]==b['database'][name],'KEYWORD_DATA_OR_CONFIG_CHANGED')
    require(s['tasks']==b['tasks'],'KEYWORD_TASK_DEFINITION_CHANGED')
    require(s['collector']['files']['yfn_keyword_monitoring.py']==b['collector']['files']['yfn_keyword_monitoring.py'],'KEYWORD_WRAPPER_CHANGED')
    require(s['collector']['configSha256']==b['collector']['configSha256'],'COLLECTOR_PRIVATE_CONFIG_CHANGED')
def frozen(s):
    require(s['collector']['runtime']['execution_enabled'] is False,'KEYWORD_NOT_FROZEN')
    require(s['collector']['files']['keyword_monitoring_runtime.json']['sha256']==P['frozen']['runtimeSha256'],'FROZEN_RUNTIME_CHANGED')
MUTATE=r'''import base64,hashlib,json,os,pathlib,sys
p=pathlib.Path('/ql/data/scripts/yfn_new/keyword_monitoring_runtime.json')
b=pathlib.Path('__BACKUP__')
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def atomic(path,data,stat):
 t=path.with_name(path.name+'.natural-stage')
 with t.open('xb') as f:f.write(data);f.flush();os.fsync(f.fileno())
 os.chmod(t,stat.st_mode&0o777);os.chown(t,stat.st_uid,stat.st_gid);os.replace(t,path)
'''.replace('__BACKUP__',BACKUP)
def main():
    require(hashlib.sha256(pathlib.Path('/etc/machine-id').read_bytes()).hexdigest()==P['machineFingerprint'],'HOST_IDENTITY_CHANGED')
    require(json.loads((BASE/'deployment-owner.json').read_text())['machineFingerprint']==P['machineFingerprint'],'DEPLOYMENT_OWNER_CHANGED')
    s=snapshot();idle(s)
    require(s['database']['database']=='yfn_data' and s['database']['role']=='yfn_admin','DATABASE_IDENTITY_CHANGED')
    require(s['collector']['collectorRoleMatches'],'COLLECTOR_ROLE_UNEXPECTED')
    mode=P['mode']
    if mode=='preflight':
        require(s['database']['schema']=={'checkTable':None,'statusView':None},'MIGRATION_STATE_REQUIRES_INSPECTION')
        return {'ok':True,'snapshot':s}
    preserved(s)
    if mode=='freeze':
        require(s['collector']==P['baseline']['collector'],'COLLECTOR_CHANGED_BEFORE_FREEZE')
        original=s['collector']['files']['keyword_monitoring_runtime.json']['sha256']
        result=container_python(MUTATE+f"""
assert sha(p)=={original!r}
b.mkdir(mode=0o700)
saved=b/'keyword_monitoring_runtime.json';saved.write_bytes(p.read_bytes());saved.chmod(0o600)
r=json.loads(p.read_text(encoding='utf-8-sig'));r['execution_enabled']=False
atomic(p,(json.dumps(r,ensure_ascii=False,indent=2)+'\\n').encode(),p.stat())
print(json.dumps({{'frozen':json.loads(p.read_text())['execution_enabled'] is False,'runtimeSha256':sha(p)}}))
""")
        require(result['frozen'],'FREEZE_NOT_CONFIRMED');return {'ok':True,**result}
    frozen(s)
    if mode=='migrate':
        require(s['database']['schema']=={'checkTable':None,'statusView':None},'MIGRATION_ALREADY_PRESENT_OR_PARTIAL')
        receipt=sql(P['migration']+"\nSELECT 'MIGRATION_0032_COMMITTED';",readonly=False)
        require('MIGRATION_0032_COMMITTED' in receipt,'MIGRATION_OUTCOME_UNKNOWN')
        return {'ok':True,'committed':True,'migrationSha256':hashlib.sha256(P['migration'].encode()).hexdigest()}
    require(s['database']['schema']=={'checkTable':'ops.keyword_natural_check','statusView':'mart.keyword_natural_status'},'NATURAL_SCHEMA_NOT_READY')
    if mode=='publish':
        old=P['baseline']['collector']['files']['keyword_monitoring.py']['sha256']
        result=container_python(MUTATE+f"""
assert sha(p)=={P['frozen']['runtimeSha256']!r}
target=p.with_name('keyword_monitoring.py');assert sha(target)=={old!r}
data=base64.b64decode({P['collectorBase64']!r});compile(data.decode('utf-8-sig'),str(target),'exec')
saved=b/'keyword_monitoring.py';saved.write_bytes(target.read_bytes());saved.chmod(0o600)
atomic(target,data,target.stat());assert sha(target)=={P['collectorSha256']!r}
sys.path.insert(0,str(target.parent));import keyword_monitoring as km
assert km.NATURAL_GAP_POLICY=='naturalGapXiyouV1' and callable(km.collect_pair) and callable(km.missing_natural_dates)
print(json.dumps({{'published':True,'sha256':sha(target),'importOnly':True,'policy':km.NATURAL_GAP_POLICY,'mode':target.stat().st_mode&0o777}}))
""")
        return {'ok':True,**result}
    require(s['collector']['files']['keyword_monitoring.py']['sha256']==P['published']['sha256'],'PUBLISHED_COLLECTOR_CHANGED')
    if mode=='verify':
        roles=query("""SELECT json_build_object(
         'collectorInsert',has_table_privilege('yfn_collector','ops.keyword_natural_check','INSERT'),
         'collectorSelect',has_table_privilege('yfn_collector','ops.keyword_natural_check','SELECT'),
         'collectorUpdate',has_table_privilege('yfn_collector','ops.keyword_natural_check','UPDATE'),
         'collectorDelete',has_table_privilege('yfn_collector','ops.keyword_natural_check','DELETE'),
         'opsSelect',has_table_privilege('yfn_ops_app','ops.keyword_natural_check','SELECT'),
         'readerView',has_table_privilege('yfn_reader','mart.keyword_natural_status','SELECT'),
         'readerTable',has_table_privilege('yfn_reader','ops.keyword_natural_check','SELECT'),
         'columns',(SELECT count(*) FROM information_schema.columns WHERE table_schema='ops' AND table_name='keyword_natural_check'),
         'constraints',(SELECT count(*) FROM pg_constraint WHERE conrelid='ops.keyword_natural_check'::regclass));""")
        require(roles['collectorInsert'] and roles['opsSelect'] and roles['readerView'],'NATURAL_GRANTS_MISSING')
        require(not any(roles[k] for k in ('collectorSelect','collectorUpdate','collectorDelete','readerTable')),'NATURAL_GRANTS_TOO_BROAD')
        require(roles['columns']==10 and roles['constraints']==6,'NATURAL_SCHEMA_SHAPE_CHANGED')
        reader=query('SET LOCAL ROLE yfn_reader; SELECT to_json(count(*)) FROM mart.keyword_natural_status;')
        ops=query('SET LOCAL ROLE yfn_ops_app; SELECT to_json(count(*)) FROM ops.keyword_natural_check;')
        require(reader==0 and ops==0,'UNEXPECTED_NATURAL_CHECK_ROWS')
        return {'ok':True,'historyPreserved':True,'roles':roles,'readerRows':reader,'opsRows':ops,'snapshot':s}
    if mode=='restore':
        require(query('SELECT to_json(count(*)) FROM ops.keyword_natural_check;')==0,'UNEXPECTED_NATURAL_CHECK_ROWS')
        original=P['baseline']['collector']['files']['keyword_monitoring_runtime.json']['sha256']
        result=container_python(MUTATE+f"""
assert sha(p)=={P['frozen']['runtimeSha256']!r}
saved=b/'keyword_monitoring_runtime.json';assert sha(saved)=={original!r}
atomic(p,saved.read_bytes(),p.stat())
print(json.dumps({{'restored':sha(p)=={original!r},'executionEnabled':json.loads(p.read_text(encoding='utf-8-sig'))['execution_enabled']}}))
""")
        require(result['restored'],'RESTORE_NOT_CONFIRMED');return {'ok':True,'historyPreserved':True,**result}
    raise RuntimeError('INVALID_KEYWORD_MODE')
try:print(json.dumps(main()))
except Exception as e:
    code=str(e) if isinstance(e,RuntimeError) and re.fullmatch('[A-Z0-9_]+',str(e)) else 'KEYWORD_REMOTE_FAILED_DETAILS_REDACTED_CHECK_STATE'
    print(code,file=sys.stderr);sys.exit(1)
