import hashlib,json,pathlib,re,subprocess,sys,urllib.request
P=json.loads(__PAYLOAD__)
BASE=pathlib.Path('/opt/yfn-workbench')
PRIVATE=BASE/'shared/private/api'
def require(ok,code):
    if not ok:raise RuntimeError(code)
def run(args,input=None):
    p=subprocess.run(args,input=input,capture_output=True,text=True,timeout=45)
    require(p.returncode==0,'CREDENTIAL_COMMAND_FAILED')
    return p.stdout.strip()
def read(p):return json.loads(p.read_text(encoding='utf-8-sig'))
def password(c):
    m=re.search(r'(?:^|[;,])\s*password\s*=\s*([^;,]+)',c,re.I)
    require(m is not None,'PASSWORD_FORMAT_UNEXPECTED')
    return m.group(1)
def preflight():
    config=read(PRIVATE/'backend.local.json');local=P['local']
    services={n:run(['systemctl','show',n,'--property=ActiveState,MainPID,ExecMainStartTimestamp','--no-pager']) for n in ('yfn-workbench-api.service','yfn-workbench-web.service')}
    containers=[]
    for n in ('yfn-postgres','yfn-qinglong','yfn-redis'):
        d=json.loads(run(['docker','inspect',n]))[0]
        require(d['State']['Running'],'DATA_CONTAINER_STOPPED')
        containers.append({'name':n,'startedAt':d['State']['StartedAt'],'mounts':[{'source':m['Source'],'target':m['Destination'],'rw':m['RW']} for m in d['Mounts']]})
    sql="SELECT json_build_object('database',current_database(),'objects',(SELECT count(*) FROM (VALUES ('ops.sales_personnel_settings'),('raw.sales_personnel_import'),('core.sales_personnel_row'),('mart.sales_personnel_row'),('ops.sales_personnel_audit')) t(n) WHERE to_regclass(n) IS NOT NULL),'roles',(SELECT json_agg(json_build_object('name',rolname,'login',rolcanlogin,'superuser',rolsuper)) FROM pg_roles WHERE rolname IN ('yfn_reader','yfn_ops_app','yfn_admin')));"
    db=json.loads(run(['docker','exec','-e','PGOPTIONS=-c default_transaction_read_only=on -c statement_timeout=10000','yfn-postgres','psql','-XAt','-v','ON_ERROR_STOP=1','-U','yfn_admin','-d','yfn_data','-c',sql]))
    require(db['objects']==5,'MIGRATION_0033_NOT_PRESENT')
    acl=pathlib.Path(next(m['source'] for c in containers if c['name']=='yfn-redis' for m in c['mounts'] if m['target']=='/usr/local/etc/redis/users.acl'))
    aclLines=acl.read_text().splitlines()
    users=[]
    for line in aclLines:
        tokens=line.split()
        if len(tokens)>1 and tokens[0]=='user':users.append({'name':tokens[1],'passwordTokens':sum(x.startswith(('>','#')) for x in tokens),'permissions':[x for x in tokens[2:] if not x.startswith(('>','#','<','!'))]})
    qlcode="""const fs=require('fs');const dirs=['/ql/back/api','/ql/back/services','/ql/back/config','/ql/data/config'];const files=Object.fromEntries(dirs.map(p=>[p,fs.existsSync(p)?fs.readdirSync(p).filter(n=>/app|auth|user|index|config/i.test(n)):[]]));let auth={present:false};const p='/ql/data/config/auth.json';if(fs.existsSync(p)){const c=JSON.parse(fs.readFileSync(p,'utf8'));auth={present:true,keys:Object.keys(c),tokenPresent:typeof c.token==='string'&&c.token.length>0};}console.log(JSON.stringify({files,auth}));"""
    ql=json.loads(run(['docker','exec','yfn-qinglong','node','-e',qlcode]))
    consumers=[]
    for f in PRIVATE.glob('*.json'):
        text=f.read_text(encoding='utf-8-sig')
        found=[]
        for key,value in [('database-reader',password(config['ConnectionStrings']['Workbench'])),('database-writer',password(config['ConnectionStrings']['OperationsConfig'])),('redis',password(config['Cache']['Redis']['Connection'])),('qinglong',config['Collection']['Target']['ClientSecret']),('preview',config['LocalPreview']['Key'])]:
            if value in text:found.append(key)
        consumers.append({'file':str(f),'credentialFamilies':found})
    with urllib.request.urlopen('http://127.0.0.1:5080/api/health',timeout=5) as r:health=json.load(r)
    return {'ok':True,'machineFingerprint':P['machineFingerprint'],'releaseId':(BASE/'current').resolve().name,'services':services,'containers':containers,'database':db,'redis':{'aclPath':str(acl),'users':users},'qinglong':ql,'serverConsumers':consumers,'sameAsLocal':{'databaseReader':password(config['ConnectionStrings']['Workbench'])==password(local['ConnectionStrings']['Workbench']),'databaseWriter':password(config['ConnectionStrings']['OperationsConfig'])==password(local['ConnectionStrings']['OperationsConfig']),'redis':password(config['Cache']['Redis']['Connection'])==password(local['Cache']['Redis']['Connection']),'qinglong':config['Collection']['Target']['ClientSecret']==local['Collection']['Target']['ClientSecret'],'preview':config['LocalPreview']['Key']==local['LocalPreview']['Key']},'healthy':health.get('status')=='ok','writes':0}
def ql_contract():
    code="""const fs=require('fs');const files=fs.readdirSync('/ql/back/api');const selected=['/ql/back/api/open.ts','/ql/back/services/open.ts','/ql/back/api/user.ts','/ql/back/services/user.ts','/ql/back/config/index.ts'];const snippets=selected.filter(p=>fs.existsSync(p)).map(p=>{const lines=fs.readFileSync(p,'utf8').split('\\n');const wanted=new Set();lines.forEach((l,i)=>{if(/client_secret|clientSecret|resetSecret|reset.*[Ss]ecret|authFile|authPath|tokenFile|openDb|authDb|route\\.(put|post)|reset-secret/.test(l))for(let j=Math.max(0,i-4);j<Math.min(lines.length,i+11);j++)wanted.add(j);});return {file:p,lines:[...wanted].sort((a,b)=>a-b).slice(0,170).map(i=>({line:i+1,text:lines[i]}))};});console.log(JSON.stringify({apiFiles:files,snippets}));"""
    q=json.loads(run(['docker','exec','yfn-qinglong','node','-e',code]))
    c=read(PRIVATE/'backend.local.json');secrets=[password(v) for v in c['ConnectionStrings'].values()]+[password(c['Cache']['Redis']['Connection']),c['Collection']['Target']['ClientSecret']]
    consumers=[]
    for root in (pathlib.Path('/opt/yfn-qinglong/data/yfn-new-private'),pathlib.Path('/opt/yfn-data')):
        for f in root.glob('*.json'):
            text=f.read_text(encoding='utf-8-sig');matches=[i for i,v in enumerate(secrets) if v in text]
            if matches:consumers.append({'file':str(f),'families':matches})
    return {'ok':True,'qinglong':q,'additionalConsumers':consumers,'writes':0}
def main():
    require(hashlib.sha256(pathlib.Path('/etc/machine-id').read_bytes()).hexdigest()==P['machineFingerprint'],'HOST_IDENTITY_CHANGED')
    require(read(BASE/'deployment-owner.json')['machineFingerprint']==P['machineFingerprint'],'DEPLOYMENT_OWNER_CHANGED')
    if P['mode']=='mounts':
        result=[]
        for name in ('yfn-postgres','yfn-qinglong','yfn-redis'):
            d=json.loads(run(['docker','inspect',name]))[0]
            result.append({'name':name,'mounts':[{'source':m['Source'],'target':m['Destination'],'rw':m['RW']} for m in d['Mounts']]})
        print(json.dumps({'ok':True,'containers':result,'writes':0}));return
    if P['mode']=='ql-contract':print(json.dumps(ql_contract()));return
    require(P['mode']=='preflight','UNKNOWN_CREDENTIAL_MODE')
    print(json.dumps(preflight()))
try:main()
except Exception as e:
    code=str(e) if isinstance(e,RuntimeError) and re.fullmatch('[A-Z0-9_]+',str(e)) else 'CREDENTIAL_REMOTE_FAILED_REDACTED_RECONCILE_BEFORE_RETRY'
    print(code,file=sys.stderr);sys.exit(1)
