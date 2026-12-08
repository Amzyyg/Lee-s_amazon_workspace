import hashlib, json, pathlib, socket, subprocess, sys, time, urllib.request
P=json.loads(__DEPLOY_PAYLOAD__)
BASE=pathlib.Path('/opt/yfn-workbench')
def run(args):
    p=subprocess.run(args,capture_output=True,text=True,timeout=45)
    if p.returncode: raise RuntimeError('ACTIVATION_COMMAND_FAILED')
    return p.stdout.strip()
def main():
    if hashlib.sha256(pathlib.Path('/etc/machine-id').read_bytes()).hexdigest()!=P['machineFingerprint']: raise RuntimeError('HOST_CHANGED')
    if json.loads((BASE/'configured.json').read_text())['releaseId']!=P['releaseId']: raise RuntimeError('RELEASE_MISMATCH')
    for port in (5080,18080):
        with socket.socket() as s:
            if s.connect_ex(('127.0.0.1',port))==0: raise RuntimeError('PORT_ALREADY_LISTENING')
    run(['systemctl','daemon-reload'])
    run(['systemctl','start','yfn-workbench-api.service'])
    healthy=False
    for _ in range(30):
        try:
            with urllib.request.urlopen('http://127.0.0.1:5080/api/health',timeout=2) as r:
                value=json.load(r);healthy=value.get('status')=='ok' and value.get('mode')=='server-preview'
            if healthy: break
        except Exception: pass
        time.sleep(1)
    if not healthy: raise RuntimeError('API_NOT_HEALTHY')
    run(['systemctl','start','yfn-workbench-web.service'])
    for name in ('yfn-workbench-api.service','yfn-workbench-web.service'):run(['systemctl','is-active',name])
    run(['systemctl','enable','yfn-workbench-api.service','yfn-workbench-web.service'])
    print(json.dumps({'ok':True,'releaseId':P['releaseId'],'apiHealthy':True,'servicesActive':True,'servicesEnabled':True,'apiBind':'127.0.0.1:5080','publicUrl':'http://42.194.143.38:18080'}))
try: main()
except Exception:
    print('ACTIVATION_FAILED_CHECK_STATE_BEFORE_RETRY',file=sys.stderr);sys.exit(1)
