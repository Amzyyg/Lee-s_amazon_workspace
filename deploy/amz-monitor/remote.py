import json,hashlib,pathlib,subprocess,sys,re,os
P=json.loads(__PAYLOAD__)
ROLES=['amz_runner','amz_web','amz_config']
def require(ok,code):
    if not ok: raise RuntimeError(code)
def run(args,input=None):
    r=subprocess.run(args,input=input,capture_output=True,text=True,timeout=40)
    require(r.returncode==0,'REMOTE_COMMAND_FAILED_REDACTED')
    return r.stdout.strip()
def sql(query,db='postgres'):
    return run(['docker','exec','-i','yfn-postgres','psql','-XqAt','-v','ON_ERROR_STOP=1','-U','yfn_admin','-d',db],query)
def container():
    d=json.loads(run(['docker','inspect','yfn-postgres']))[0]
    require(d['State']['Running'],'DATABASE_NOT_RUNNING')
    return {'name':d['Name'],'startedAt':d['State']['StartedAt'],'ports':d['NetworkSettings']['Ports']}
def presence():
    return json.loads(sql("SELECT json_build_object('version',version(),'admin',current_user,'superuser',(SELECT rolsuper FROM pg_roles WHERE rolname=current_user),'timezone',current_setting('TimeZone'),'ssl',current_setting('ssl'),'databases',(SELECT json_agg(datname) FROM pg_database WHERE datname IN ('yfn_data','amz_monitor')),'roles',(SELECT coalesce(json_agg(rolname),'[]'::json) FROM pg_roles WHERE rolname IN ('amz_owner','amz_runner','amz_web','amz_config')),'startedAt',pg_postmaster_start_time());"))
def private_dir():
    p=pathlib.Path('/opt/yfn-workbench/shared/private/amz-monitor');p.mkdir(mode=0o700,exist_ok=True);return p
def quote(v):
    require(bool(re.fullmatch('[A-Za-z0-9_-]{40,60}',v)),'PASSWORD_FORMAT_INVALID');return "'"+v+"'"
def database():
    before=presence();require('amz_monitor' not in before['databases'] and not before['roles'],'TARGET_ALREADY_EXISTS_RECONCILE')
    c=P['credentials'];d=private_dir();f=d/'credentials.json'
    require(not f.exists(),'REMOTE_CREDENTIAL_FILE_EXISTS_RECONCILE')
    fd=os.open(str(f),os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
    with os.fdopen(fd,'w') as out: json.dump(c,out)
    sql('BEGIN; CREATE ROLE amz_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;\n'+'\n'.join('CREATE ROLE '+r+' LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION CONNECTION LIMIT 8 PASSWORD '+quote(c['roles'][r])+';' for r in ROLES)+'\nCOMMIT;')
    sql("CREATE DATABASE amz_monitor OWNER amz_owner ENCODING 'UTF8' TEMPLATE template0;")
    sql("REVOKE ALL ON DATABASE amz_monitor FROM PUBLIC; GRANT CONNECT ON DATABASE amz_monitor TO amz_runner,amz_web,amz_config; ALTER DATABASE amz_monitor SET timezone='UTC'; ALTER DATABASE amz_monitor SET statement_timeout='30s'; ALTER DATABASE amz_monitor SET idle_in_transaction_session_timeout='60s';")
    sql('REVOKE ALL ON SCHEMA public FROM PUBLIC; ALTER SCHEMA public OWNER TO amz_owner;', 'amz_monitor')
    sql(P['schema'],'amz_monitor')
    # Only the new login roles are affected. Existing clients keep their original HBA rules.
    hba=sql('SHOW hba_file;');original=run(['docker','exec','yfn-postgres','cat',hba])+'\n'
    require('YFN_AMZ_MONITOR' not in original,'HBA_RULE_ALREADY_EXISTS_RECONCILE')
    (d/'pg_hba.before.conf').write_text(original);os.chmod(d/'pg_hba.before.conf',0o600)
    roles=','.join(ROLES)
    rules='# BEGIN YFN_AMZ_MONITOR\n'+'\n'.join(['hostssl amz_monitor '+roles+' 0.0.0.0/0 scram-sha-256','hostssl amz_monitor '+roles+' ::/0 scram-sha-256','host all '+roles+' 0.0.0.0/0 reject','host all '+roles+' ::/0 reject','local all '+roles+' reject'])+'\n# END YFN_AMZ_MONITOR\n'
    run(['docker','exec','-i','yfn-postgres','sh','-c','cat > "$1"','amz-hba',hba],rules+original)
    require(sql('SELECT count(*) FROM pg_hba_file_rules WHERE error IS NOT NULL;')=='0','HBA_VALIDATION_FAILED')
    require(sql('SELECT pg_reload_conf();')=='t','HBA_RELOAD_FAILED')
    return {'ok':True,'database':'amz_monitor','tables':int(sql("SELECT count(*) FROM pg_tables WHERE schemaname='public';",'amz_monitor')),'hbaRestrictedRoles':ROLES,'container':container(),'baselineStartedAt':before['startedAt'],'importedRows':0,'serviceRestarts':0}
def tunnel():
    require('amz_monitor' in presence()['databases'],'DATABASE_MISSING')
    r=subprocess.run(['getent','passwd','amz_tunnel'],capture_output=True,text=True)
    require(r.returncode==2,'TUNNEL_USER_ALREADY_EXISTS_RECONCILE')
    config=pathlib.Path('/etc/ssh/sshd_config');original=config.read_text()
    require(re.search(r'^Include\s+/etc/ssh/sshd_config.d/\*\.conf',original,re.M),'SSH_INCLUDE_NOT_FOUND')
    target=pathlib.Path('/etc/ssh/sshd_config.d/70-amz-monitor.conf');require(not target.exists(),'SSH_CONFIG_ALREADY_EXISTS_RECONCILE')
    run(['useradd','--create-home','--shell','/usr/sbin/nologin','amz_tunnel'])
    run(['chpasswd'],'amz_tunnel:'+P['credentials']['tunnel']['password']+'\n')
    target.write_text('Match User amz_tunnel\n    PasswordAuthentication yes\n    AuthenticationMethods password\n    AllowTcpForwarding local\n    PermitOpen 127.0.0.1:5432\n    PermitListen none\n    AllowStreamLocalForwarding no\n    GatewayPorts no\n    X11Forwarding no\n    AllowAgentForwarding no\n    PermitTTY no\n    MaxSessions 0\nMatch all\n')
    run(['sshd','-t'])
    effective=run(['sshd','-T','-C','user=amz_tunnel,host=localhost,addr=127.0.0.1'])
    wanted=['allowtcpforwarding local','permitopen 127.0.0.1:5432','permitlisten none','maxsessions 0','permittty no']
    require(all(x in effective.splitlines() for x in wanted),'SSH_EFFECTIVE_POLICY_MISMATCH')
    run(['systemctl','reload','ssh'])
    return {'ok':True,'user':'amz_tunnel','policy':wanted,'shell':'/usr/sbin/nologin','sshReloaded':True,'databaseRestarted':False}
def probe(role,query,db='amz_monitor',expect=True):
    password=P['credentials']['roles'][role]
    command=['docker','exec','-i','yfn-postgres','sh','-c','IFS= read -r PGPASSWORD; export PGPASSWORD; export PGSSLMODE=require; exec psql -XqAt -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -h 127.0.0.1 -U "$1" -d "$2"','amz-probe',role,db]
    r=subprocess.run(command,input=password+'\n'+query,capture_output=True,text=True,timeout=20)
    if expect:require(r.returncode==0,'ROLE_PROBE_FAILED_'+role.upper())
    else: require(r.returncode!=0 and ('28000' in r.stderr or '42501' in r.stderr or 'rejects connection' in r.stderr),'NEGATIVE_PROBE_UNEXPECTED_'+role.upper())
    return r.stdout.strip() if expect else True
def verify():
    checks={}
    for role in ROLES:
        checks[role+'LoginTls']=json.loads(probe(role,"SELECT json_build_object('user',current_user,'db',current_database(),'ssl',(SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()));"))
        checks[role+'BusinessDbDenied']=probe(role,'SELECT 1;','yfn_data',False)
        checks[role+'DdlDenied']=probe(role,'BEGIN; CREATE TABLE public.__amz_denied_probe(id int); ROLLBACK;',expect=False)
    checks['runnerConfigDenied']=probe('amz_runner','BEGIN; UPDATE settings SET revision=revision WHERE false; ROLLBACK;',expect=False)
    checks['webWriteDenied']=probe('amz_web',"BEGIN; INSERT INTO workers(id,last_seen) VALUES ('__probe',''); ROLLBACK;",expect=False)
    checks['configResultsDenied']=probe('amz_config',"BEGIN; INSERT INTO workers(id,last_seen) VALUES ('__probe',''); ROLLBACK;",expect=False)
    probe('amz_runner',"BEGIN; INSERT INTO workers(id,last_seen) VALUES ('__amz_probe','2026-01-01T00:00:00Z'); UPDATE workers SET last_seen='2026-01-02T00:00:00Z' WHERE id='__amz_probe'; ROLLBACK;")
    probe('amz_config',"BEGIN; INSERT INTO settings(key,value,revision,created_at,updated_at) VALUES ('__amz_probe','{}',1,'',''); UPDATE settings SET revision=2 WHERE key='__amz_probe'; ROLLBACK;")
    tables=json.loads(sql("SELECT json_agg(json_build_object('name',tablename,'owner',tableowner,'primaryKey',EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid=(quote_ident(schemaname)||'.'||quote_ident(tablename))::regclass AND c.contype='p'))) FROM pg_tables WHERE schemaname='public';",'amz_monitor'))
    require(len(tables)==20 and all(t['primaryKey'] and t['owner']=='amz_owner' for t in tables),'TABLE_CONTRACT_MISMATCH')
    counts={t['name']:int(sql('SELECT count(*) FROM "'+t['name']+'";','amz_monitor')) for t in tables}
    require(sum(counts.values())==0,'UNEXPECTED_PERSISTED_ROWS')
    return {'ok':True,'checks':checks,'tables':tables,'rowCounts':counts,'positiveWritesRolledBack':True,'container':container(),'database':presence(),'serviceRestarts':0}
def main():
    require(hashlib.sha256(pathlib.Path('/etc/machine-id').read_bytes()).hexdigest()==P['fingerprint'],'HOST_IDENTITY_CHANGED')
    if P['mode']=='preflight':
        result={'ok':True,'database':presence(),'container':container(),'sshPolicy':[x for x in run(['sshd','-T']).splitlines() if x.startswith(('allowtcpforwarding ','permitopen ','passwordauthentication ','pubkeyauthentication '))],'writes':0}
    elif P['mode']=='database': result=database()
    elif P['mode']=='tunnel': result=tunnel()
    elif P['mode']=='verify': result=verify()
    else: raise RuntimeError('UNKNOWN_STEP')
    print(json.dumps(result))
try: main()
except Exception as e:
    print(str(e) if isinstance(e,RuntimeError) else 'REMOTE_FAILED_REDACTED_RECONCILE_BEFORE_RETRY',file=sys.stderr);sys.exit(1)
