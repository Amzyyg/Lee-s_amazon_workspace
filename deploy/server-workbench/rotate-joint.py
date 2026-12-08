import base64,hashlib,hmac,json,os,pathlib,re,subprocess,sys,time,urllib.request,urllib.error
P=json.loads(__PAYLOAD__)
BASE=pathlib.Path('/opt/yfn-workbench');PRIVATE=BASE/'shared/private/api';STATE=PRIVATE/'credential-rotation-20261105.json'
def require(ok,code):
    if not ok:raise RuntimeError(code)
def run(args,input=None,check=True):
    p=subprocess.run(args,input=input,capture_output=True,text=True,timeout=45)
    if check:require(p.returncode==0,'ROTATION_COMMAND_FAILED')
    return p
def read(p):return json.loads(p.read_text(encoding='utf-8-sig'))
def digest(b):return hashlib.sha256(b).hexdigest()
def write(p,text):
    st=p.stat();data=text.encode('utf-8');fd=os.open(p,os.O_WRONLY|os.O_TRUNC)
    with os.fdopen(fd,'wb') as f:f.write(data);f.flush();os.fsync(f.fileno())
    require(p.stat().st_uid==st.st_uid and p.stat().st_gid==st.st_gid and p.stat().st_mode==st.st_mode,'FILE_PERMISSIONS_CHANGED')
def journal(phase,**extra):
    data={'phase':phase,'machineFingerprint':P['machineFingerprint'],**extra}
    fd=os.open(STATE,os.O_WRONLY|os.O_CREAT|os.O_TRUNC,0o600)
    with os.fdopen(fd,'w') as f:json.dump(data,f);f.flush();os.fsync(f.fileno())
def pg(sql):return run(['docker','exec','-i','yfn-postgres','psql','-XAtq','-v','ON_ERROR_STOP=1','-U','yfn_admin','-d','yfn_data'],input=sql).stdout.strip()
def pg_auth(role,secret):
    command='IFS= read -r PGPASSWORD; export PGPASSWORD; export PGCONNECT_TIMEOUT=5; export PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=5000"; host=$(hostname -i); exec psql -XAtq -h "${host%% *}" -U '+role+' -d yfn_data -c "SELECT current_user"'
    p=run(['docker','exec','-i','yfn-postgres','sh','-c',command],input=secret+'\n',check=False)
    return p.returncode==0 and p.stdout.strip()==role
def redis(secret,args):
    require(all(re.fullmatch('[A-Za-z0-9_-]+',a) for a in args),'REDIS_COMMAND_ARGUMENT')
    command='IFS= read -r REDISCLI_AUTH; export REDISCLI_AUTH; exec redis-cli --no-auth-warning '+' '.join(args)
    return run(['docker','exec','-i','yfn-redis','sh','-c',command],input=secret+'\n',check=False).stdout.strip()
def scram(secret):
    salt=os.urandom(16);salted=hashlib.pbkdf2_hmac('sha256',secret.encode(),salt,4096)
    stored=hashlib.sha256(hmac.new(salted,b'Client Key','sha256').digest()).digest();server=hmac.new(salted,b'Server Key','sha256').digest()
    b64=lambda b:base64.b64encode(b).decode()
    return 'SCRAM-SHA-256$4096:'+b64(salt)+'$'+b64(stored)+':'+b64(server)
def status(route,key=None,gateway=False):
    headers={'Host':'42.194.143.38:18080'} if gateway else {}
    if key:headers['X-Yfn-Local-Key']=key
    if gateway:headers['Authorization']='Basic '+base64.b64encode((P['access']['username']+':'+P['access']['password']).encode()).decode()
    try:
        with urllib.request.urlopen(urllib.request.Request(('http://127.0.0.1:18080' if gateway else 'http://127.0.0.1:5080')+route,headers=headers),timeout=10) as r:return r.status
    except urllib.error.HTTPError as e:return e.code
    except Exception:return 0
def rotate():
    require(not STATE.exists(),'ROTATION_ALREADY_STARTED_RECONCILE')
    configPath=PRIVATE/'backend.local.json';text=configPath.read_text(encoding='utf-8-sig');c=json.loads(text)
    def pw(s):return re.search(r'(?:^|[;,])\s*password\s*=\s*([^;,]+)',s,re.I).group(1)
    actual={'reader':pw(c['ConnectionStrings']['Workbench']),'writer':pw(c['ConnectionStrings']['OperationsConfig']),'redis':pw(c['Cache']['Redis']['Connection']),'preview':c['LocalPreview']['Key']}
    require(actual==P['old'],'CURRENT_SERVER_CREDENTIAL_MISMATCH')
    require(all(re.fullmatch('[a-f0-9]{64}',v) for v in P['next'].values()),'NEW_SECRET_SHAPE')
    for family,role in (('reader','yfn_reader'),('writer','yfn_ops_app')):require(pg_auth(role,actual[family]),'OLD_DATABASE_AUTH_FAILED')
    require(redis(actual['redis'],['PING'])=='PONG','OLD_REDIS_AUTH_FAILED')
    rolesSql="SELECT json_agg(to_jsonb(r) ORDER BY rolname)::text FROM pg_roles r WHERE rolname IN ('yfn_reader','yfn_ops_app');"
    roles=pg(rolesSql)
    keep=[PRIVATE/'ai-models.json',PRIVATE/'translation-sync.json',BASE/'shared/private/web/htpasswd',BASE/'nginx.conf',pathlib.Path('/etc/systemd/system/yfn-workbench-api.service'),pathlib.Path('/etc/systemd/system/yfn-workbench-web.service')]
    keepBefore={str(f):digest(f.read_bytes()) for f in keep}
    started={n:run(['docker','inspect','--format','{{.State.StartedAt}}',n]).stdout.strip() for n in ('yfn-postgres','yfn-qinglong','yfn-redis')}
    acl=pathlib.Path('/opt/yfn-redis/users.acl');aclText=acl.read_text();lines=[l for l in aclText.splitlines() if l.strip() and not l.lstrip().startswith('#')]
    require(len(lines)==1 and lines[0].split()[:3]==['user','default','on'],'REDIS_ACL_SCOPE_CHANGED')
    tokens=[x for x in lines[0].split() if x.startswith(('>','#'))];require(len(tokens)==1,'REDIS_ACL_PASSWORD_COUNT')
    require(tokens[0] in ('>'+actual['redis'],'#'+digest(actual['redis'].encode())),'REDIS_ACL_PASSWORD_MISMATCH')
    keyPath=BASE/'shared/private/web/api-key.conf';keyText=keyPath.read_text();require(keyText.count(actual['preview'])==1,'GATEWAY_KEY_MISMATCH')
    newText=text
    for family,value in actual.items():
        token=json.dumps(value,ensure_ascii=False)[1:-1];require(token in newText,'SERVER_CONFIG_TOKEN_MISSING');newText=newText.replace(token,P['next'][family])
    json.loads(newText)
    journal('started',dataContainers=started,protectedBefore=keepBefore)
    sql="SET log_statement='none'; SET log_min_duration_statement=-1; BEGIN;\n"
    for family,role in (('reader','yfn_reader'),('writer','yfn_ops_app')):sql+='ALTER ROLE '+role+" PASSWORD '"+scram(P['next'][family])+"';\n"
    pg(sql+'COMMIT;');journal('database-passwords-updated')
    write(acl,aclText.replace(tokens[0],'#'+digest(P['next']['redis'].encode())))
    require(redis(actual['redis'],['ACL','LOAD'])=='OK','REDIS_ACL_LOAD_FAILED');journal('redis-password-updated')
    write(configPath,newText);write(keyPath,keyText.replace(actual['preview'],P['next']['preview']));journal('server-consumers-updated')
    run(['nginx','-t','-c',str(BASE/'nginx.conf')])
    # Revoke sessions authenticated with retired application credentials, not collector/admin sessions.
    pg("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename IN ('yfn_reader','yfn_ops_app') AND pid<>pg_backend_pid();")
    killed=redis(P['next']['redis'],['CLIENT','KILL','USER','default','SKIPME','yes']);require(killed.isdigit(),'REDIS_OLD_SESSION_REVOCATION_FAILED')
    run(['systemctl','restart','yfn-workbench-api.service']);run(['systemctl','reload','yfn-workbench-web.service']);journal('services-reloaded')
    for _ in range(20):
        if status('/api/modules',P['next']['preview'])==200:break
        time.sleep(1)
    checks={}
    for family,role in (('reader','yfn_reader'),('writer','yfn_ops_app')):
        checks[family+'NewAccepted']=pg_auth(role,P['next'][family]);checks[family+'OldRejected']=not pg_auth(role,actual[family])
    checks['redisNewAccepted']=redis(P['next']['redis'],['PING'])=='PONG';checks['redisOldRejected']=redis(actual['redis'],['PING'])!='PONG'
    checks['previewNewAccepted']=status('/api/modules',P['next']['preview'])==200;checks['previewOldRejected']=status('/api/modules',actual['preview'])==401
    checks['gatewayAuthenticated']=status('/api/modules',gateway=True)==200
    checks['databaseRolesUnchanged']=pg(rolesSql)==roles
    checks['unrelatedProtectedFilesUnchanged']=all(digest(f.read_bytes())==keepBefore[str(f)] for f in keep)
    checks['dataContainersNotRestarted']=all(run(['docker','inspect','--format','{{.State.StartedAt}}',n]).stdout.strip()==v for n,v in started.items())
    result={'ok':all(checks.values()),'checks':checks,'redisSessionsRevoked':int(killed),'databaseMigrationReplayed':False,'businessDataWrites':0,'gatewayLoginChanged':False,'apiRestarted':True,'gatewayReloaded':True,'qinglongRotation':'blocked-no-confirmed-admin-credential'}
    journal('verified' if result['ok'] else 'verification-failed',result=result)
    return result
def main():
    require(digest(pathlib.Path('/etc/machine-id').read_bytes())==P['machineFingerprint'],'HOST_IDENTITY_CHANGED')
    require(read(BASE/'deployment-owner.json')['machineFingerprint']==P['machineFingerprint'],'DEPLOYMENT_OWNER_CHANGED')
    if P['mode']=='reconcile':
        state=read(STATE) if STATE.exists() else {'phase':'not-started'}
        require(state.get('phase')=='verification-failed' and 'result' in state,'ROTATION_PHASE_REQUIRES_MANUAL_RECONCILIATION')
        result=state['result'];require(all(v for k,v in result['checks'].items() if k!='gatewayAuthenticated'),'OTHER_ROTATION_CHECK_FAILED')
        code=status('/api/modules',gateway=True);result['checks']['gatewayAuthenticated']=code==200;result['ok']=all(result['checks'].values())
        print(json.dumps({**result,'gatewayCorrectHostStatus':code,'reconciledFrom':state['phase'],'remoteWrites':0}));return
    require(P['mode']=='rotate','UNKNOWN_ROTATION_MODE');print(json.dumps(rotate()))
try:main()
except Exception as e:
    code=str(e) if isinstance(e,RuntimeError) and re.fullmatch('[A-Z0-9_]+',str(e)) else 'REMOTE_ROTATION_FAILED_REDACTED_RECONCILE_BEFORE_RETRY'
    print(code,file=sys.stderr);sys.exit(1)
