import base64, hashlib, json, pathlib, re, socket, stat, subprocess, sys, urllib.error, urllib.request
P=json.loads(__DEPLOY_PAYLOAD__)
BASE=pathlib.Path('/opt/yfn-workbench');checks=[];http_results=[]
def check(name,ok):checks.append({'name':name,'ok':bool(ok)})
def run(args,**kwargs):
    p=subprocess.run(args,capture_output=True,text=True,timeout=120,**kwargs)
    if p.returncode:raise RuntimeError('VERIFY_COMMAND_FAILED')
    return p.stdout.strip()
def request(route,auth=True,headers=None,port=18080):
    h={'Host':'42.194.143.38:18080'}
    if auth:h['Authorization']='Basic '+base64.b64encode((P['access']['username']+':'+P['access']['password']).encode()).decode()
    h.update(headers or {})
    req=urllib.request.Request('http://127.0.0.1:'+str(port)+route,headers=h)
    try:
        with urllib.request.urlopen(req,timeout=45) as r:return r.status,r.read(),dict(r.headers)
    except urllib.error.HTTPError as e:return e.code,e.read(),dict(e.headers)
    except Exception:return 0,b'',{}
def expect(name,route,wanted,**kwargs):
    status,body,headers=request(route,**kwargs);http_results.append({'name':name,'status':status});check(name,status==wanted);return body,headers
def main():
    if hashlib.sha256(pathlib.Path('/etc/machine-id').read_bytes()).hexdigest()!=P['machineFingerprint']:raise RuntimeError('HOST_CHANGED')
    api=BASE/'shared/private/api'
    config=json.loads((api/'backend.local.json').read_text(encoding='utf-8-sig'))
    model_bytes=(api/'ai-models.json').read_bytes();models=json.loads(model_bytes.decode('utf-8-sig'))
    check('model-file-exact-match',hashlib.sha256(model_bytes).hexdigest()==P['modelFileSha256'])
    check('private-file-modes',all(stat.S_IMODE((api/n).stat().st_mode)==0o600 for n in P['privateFileNames']))
    for unit in ('yfn-workbench-api.service','yfn-workbench-web.service'):
        check(unit+'-active',run(['systemctl','is-active',unit])=='active')
        check(unit+'-enabled',run(['systemctl','is-enabled',unit])=='enabled')
    expect('anonymous-page-rejected','/',401,auth=False)
    expect('anonymous-api-rejected','/api/health',401,auth=False)
    expect('wrong-password-rejected','/',401,headers={'Authorization':'Basic '+base64.b64encode(b'yfnadmin:invalid').decode()})
    home,headers=expect('authenticated-home','/',200)
    check('static-home-not-vite',b'/assets/' in home and b'/@vite/client' not in home)
    check('static-security-headers',headers.get('X-Frame-Options')=='SAMEORIGIN' and headers.get('X-Content-Type-Options')=='nosniff')
    assets=re.findall(rb'(?:src|href)="(/assets/[^"\s]+)"',home)
    for i,asset in enumerate(assets):expect('entry-asset-'+str(i),asset.decode(),200)
    expect('spa-deep-link','/overview/diagnostics',200)
    body,_=expect('api-health','/api/health',200)
    health=json.loads(body or b'{}');check('server-preview-mode',health.get('mode')=='server-preview')
    expect('direct-api-needs-internal-key','/api/modules',401,auth=False,port=5080)
    expect('cross-origin-rejected','/api/health',403,headers={'Origin':'http://untrusted.invalid'})
    expect('cross-site-rejected','/api/health',403,headers={'Sec-Fetch-Site':'cross-site'})
    expect('private-path-unavailable','/private/ai-models.json',404)
    for route in ('/api/modules','/api/performance-goals/options','/api/business-diagnostics/options','/api/translations/automation','/api/collection/status'):
        expect('read-only'+route,route,200)
    body,_=expect('model-settings-readable','/api/model-settings',200)
    response=json.loads(body or b'{}')
    fields=('id','channel','baseUrl','model','enabled','priority')
    for group in ('translation','jev'):
        rows=response.get(group,[])
        expected=sorted(models[group],key=lambda r:r['priority'])
        check(group+'-settings-preserved',[{k:r[k] for k in fields} for r in rows]==[{k:r[k] for k in fields} for r in expected])
    check('model-response-does-not-disclose-secrets',all(r['secret'].encode() not in body for r in models['translation']+models['jev']))
    password=re.search(r'(?:^|,)password=([^,]+)',config['Cache']['Redis']['Connection']).group(1)
    with socket.create_connection(('127.0.0.1',6379),timeout=5) as s:
        b=password.encode();s.sendall(b'*2\r\n$4\r\nAUTH\r\n$'+str(len(b)).encode()+b'\r\n'+b+b'\r\n');auth_ok=s.recv(1024).startswith(b'+OK')
        s.sendall(b'*1\r\n$4\r\nPING\r\n');check('redis-authenticated-ping',auth_ok and s.recv(1024).startswith(b'+PONG'))
    states=[]
    for old in P['baseline']['containers']:
        state=json.loads(run(['docker','inspect','--format','{{json .State}}',old['name']]))
        unchanged=state['Running'] and state['StartedAt']==old['startedAt'];check(old['name']+'-not-restarted',unchanged);states.append({'name':old['name'],'running':state['Running'],'notRestarted':unchanged})
    sockets=run(['ss','-H','-lnt'])
    check('api-only-loopback','127.0.0.1:5080' in sockets and '0.0.0.0:5080' not in sockets and '[::]:5080' not in sockets)
    check('http-listening','0.0.0.0:18080' in sockets)
    helper=run(['docker','exec','yfn-qinglong','cat','/ql/data/scripts/yfn_new/translation_sync.py'])
    helper_match=hashlib.sha256((helper+'\n').replace('\r\n','\n').encode()).hexdigest()==P['helperSha256']
    check('sync-helper-matches-audited-source',helper_match)
    before=run(['docker','exec','yfn-qinglong','cat','/ql/data/yfn-new-private/translation-keys.json'])
    snapshot=json.loads(before)
    key_fields=('id','channel','baseUrl','model','secret','enabled','priority')
    same_keys=snapshot['keys']==[{k:r[k] for k in key_fields} for r in sorted(models['translation'],key=lambda r:r['priority'])]
    check('worker-keys-match-server-settings',same_keys)
    if helper_match and same_keys:
        payload={**snapshot,'configPath':str(api/'translation-sync.json')}
        result=run(['runuser','-u','yfn-workbench','--','/usr/bin/node',str(BASE/'current/deploy/translation-sync-local.cjs')],input=json.dumps(payload))
        ack=json.loads(result);check('same-revision-sync-ack',ack=={'revision':snapshot['revision'],'count':len(snapshot['keys'])})
        after=run(['docker','exec','yfn-qinglong','cat','/ql/data/yfn-new-private/translation-keys.json'])
        check('worker-key-snapshot-unchanged',before==after)
    else:check('same-revision-sync-ack',False)
    print(json.dumps({'ok':all(x['ok'] for x in checks),'checkCount':len(checks),'checks':checks,'http':http_results,'modelCounts':{g:len(models[g]) for g in ('translation','jev')},'containers':states,'modelCalls':0,'collectionDispatches':0,'browserVisualChecked':False,'serverRebootTested':False}))
try:main()
except Exception:
    print(json.dumps({'ok':False,'checks':checks,'http':http_results,'error':'VERIFY_FAILED_DETAILS_REDACTED'}));sys.exit(0)
