import json,hashlib,pathlib,subprocess,sys,datetime
P=json.loads(__PAYLOAD__)
def require(ok,code):
    if not ok:raise RuntimeError(code)
def run(args,input=None):
    r=subprocess.run(args,input=input,capture_output=True,text=True,timeout=40)
    require(r.returncode==0,'BOOTSTRAP_DB_COMMAND_FAILED_RECONCILE')
    return r.stdout.strip()
def sql(q):return run(['docker','exec','-i','yfn-postgres','psql','-XqAt','-v','ON_ERROR_STOP=1','-U','yfn_admin','-d','amz_monitor'],q)
def literal(obj):
    s=json.dumps(obj,ensure_ascii=True);require('$amzbootstrap$' not in s,'JSON_DELIMITER_CONFLICT');return '$amzbootstrap$'+s+'$amzbootstrap$'
def state():
    tables=json.loads(sql("SELECT json_agg(tablename ORDER BY tablename) FROM pg_tables WHERE schemaname='public';"))
    require(len(tables)==20,'BOOTSTRAP_TABLE_COUNT_CHANGED')
    counts={t:int(sql('SELECT count(*) FROM "'+t+'";')) for t in tables}
    d=json.loads(run(['docker','inspect','yfn-postgres']))[0]
    return {'counts':counts,'databaseStartedAt':d['State']['StartedAt'],'databasePorts':d['NetworkSettings']['Ports']}
def main():
    require(hashlib.sha256(pathlib.Path('/etc/machine-id').read_bytes()).hexdigest()==P['fingerprint'],'HOST_IDENTITY_CHANGED')
    c=P['candidate'];require(c['settings']['automation']['enabled'] is False and 'meta_public' not in c,'AUTOMATION_MUST_STAY_DISABLED')
    sha=hashlib.sha256(json.dumps(c,sort_keys=True).encode()).hexdigest()
    before=state();require(all(n==0 for n in before['counts'].values()),'BOOTSTRAP_TABLES_NOT_EMPTY_RECONCILE')
    if P['mode']=='preflight':
        print(json.dumps({'ok':True,**before,'candidateSha256':sha,'writes':0}));return
    require(P['mode']=='apply' and P['baseline']['candidateSha256']==sha,'BOOTSTRAP_INPUT_CHANGED')
    require(before['databaseStartedAt']==P['baseline']['databaseStartedAt'] and before['databasePorts']==P['baseline']['databasePorts'],'BOOTSTRAP_DATABASE_CHANGED')
    now=datetime.datetime.now(datetime.timezone.utc).isoformat()
    rows=[{'key':k,'value':json.dumps(v,ensure_ascii=False),'revision':1,'created_at':now,'updated_at':now} for k,v in c['settings'].items()]
    targets=c['monitor_targets'];require(len(rows)==2 and len(targets)==7 and sum(t['enabled'] for t in targets)==6,'BOOTSTRAP_SHAPE_CHANGED')
    q='BEGIN; SET LOCAL lock_timeout=\'5s\'; SET LOCAL statement_timeout=\'30s\'; SET LOCAL ROLE amz_config; LOCK TABLE settings,monitor_targets IN EXCLUSIVE MODE;\n'
    q+="DO $$ BEGIN IF EXISTS(SELECT 1 FROM settings) OR EXISTS(SELECT 1 FROM monitor_targets) THEN RAISE EXCEPTION 'CONFIG_NOT_EMPTY'; END IF; END $$;\n"
    q+='INSERT INTO settings SELECT * FROM json_populate_recordset(NULL::settings,'+literal(rows)+'::json);\n'
    q+='INSERT INTO monitor_targets SELECT * FROM json_populate_recordset(NULL::monitor_targets,'+literal(targets)+'::json);\nCOMMIT;\n'
    sql(q)
    actualSettings=json.loads(sql('SELECT json_agg(row_to_json(s) ORDER BY key) FROM settings s;'))
    actualTargets=json.loads(sql('SELECT json_agg(row_to_json(t) ORDER BY id) FROM monitor_targets t;'))
    require(actualSettings==sorted(rows,key=lambda x:x['key']),'SETTINGS_ROUNDTRIP_MISMATCH')
    require(actualTargets==sorted(targets,key=lambda x:x['id']),'TARGETS_ROUNDTRIP_MISMATCH')
    after=state();require(all(n==(2 if t=='settings' else 7 if t=='monitor_targets' else 0) for t,n in after['counts'].items()),'BOOTSTRAP_UNEXPECTED_COUNTS')
    require(after['databaseStartedAt']==before['databaseStartedAt'] and after['databasePorts']==before['databasePorts'],'BOOTSTRAP_RUNTIME_CHANGED')
    readable=json.loads(sql("BEGIN READ ONLY; SET LOCAL ROLE amz_runner; SELECT json_build_object('settings',(SELECT count(*) FROM settings),'targets',(SELECT count(*) FROM monitor_targets),'automationEnabled',(SELECT (value::json->>'enabled')::boolean FROM settings WHERE key='automation'),'timezone',(SELECT value::json->>'timezone' FROM settings WHERE key='automation')); ROLLBACK;"))
    require(readable['automationEnabled'] is False,'AUTOMATION_READBACK_UNSAFE')
    print(json.dumps({'ok':True,**after,'candidateSha256':sha,'settingsRevision':1,'targetRevisionsPreserved':True,'configurationRoundtripExact':True,'runnerReadback':readable,'targetEnabled':6,'targetDisabled':1,'metaImported':False,'historicalRowsImported':0,'collectionStarted':False,'servicesRestarted':False}))
try:main()
except Exception as e:
    print(str(e) if isinstance(e,RuntimeError) else 'BOOTSTRAP_REMOTE_FAILED_RECONCILE',file=sys.stderr);sys.exit(1)
