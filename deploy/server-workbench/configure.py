import base64, grp, hashlib, json, os, pathlib, pwd, re, subprocess, sys, tarfile
P = json.loads(__DEPLOY_PAYLOAD__)
BASE = pathlib.Path('/opt/yfn-workbench')
def run(args, **kwargs):
    p = subprocess.run(args,capture_output=True,text=True,timeout=60,**kwargs)
    if p.returncode: raise RuntimeError('CONFIGURE_COMMAND_FAILED')
    return p.stdout.strip()
def write(path, data, mode=0o644, uid=0, gid=0):
    if path.exists(): raise RuntimeError('REFUSE_OVERWRITE_EXISTING_FILE')
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,mode)
    with os.fdopen(fd,'wb') as f: f.write(data if isinstance(data,bytes) else data.encode('utf-8'))
    os.chmod(path,mode);os.chown(path,uid,gid)
def main():
    if hashlib.sha256(pathlib.Path('/etc/machine-id').read_bytes()).hexdigest()!=P['machineFingerprint']: raise RuntimeError('HOST_CHANGED')
    if json.loads((BASE/'deployment-owner.json').read_text())['machineFingerprint']!=P['machineFingerprint']: raise RuntimeError('ROOT_IDENTITY_CHANGED')
    if (BASE/'current').exists() or (BASE/'configured.json').exists(): raise RuntimeError('ALREADY_CONFIGURED')
    for name in ('yfn-workbench-api.service','yfn-workbench-web.service'):
        if pathlib.Path('/etc/systemd/system',name).exists(): raise RuntimeError('SERVICE_ALREADY_EXISTS')
    runtime=BASE/'incoming/aspnetcore-runtime.tar.gz'
    if hashlib.sha512(runtime.read_bytes()).hexdigest()!=P['runtime']['sha512']: raise RuntimeError('RUNTIME_HASH_MISMATCH')
    archive=BASE/'incoming'/(P['releaseId']+'.tar.gz')
    if hashlib.sha256(archive.read_bytes()).hexdigest()!=P['archiveSha256']: raise RuntimeError('ARCHIVE_HASH_MISMATCH')
    release=BASE/'releases'/P['releaseId'];release.mkdir(mode=0o755)
    with tarfile.open(archive) as t:
        if any(not (m.isfile() or m.isdir()) for m in t.getmembers()): raise RuntimeError('UNEXPECTED_ARCHIVE_MEMBER')
        t.extractall(release,filter='data')
    manifest=json.loads((release/'release-manifest.json').read_text())
    if manifest['releaseId']!=P['releaseId'] or len(manifest['files'])!=P['artifactCount']: raise RuntimeError('MANIFEST_MISMATCH')
    expected={f['name'] for f in manifest['files']}|{'release-manifest.json'}
    if {str(f.relative_to(release)) for f in release.rglob('*') if f.is_file()}!=expected: raise RuntimeError('FILE_WHITELIST_MISMATCH')
    for entry in manifest['files']:
        f=release/entry['name']
        if hashlib.sha256(f.read_bytes()).hexdigest()!=entry['sha256']: raise RuntimeError('RELEASE_FILE_HASH_MISMATCH')
    for f in release.rglob('*'): f.chmod(0o755 if f.is_dir() else 0o644)
    with tarfile.open(runtime) as t: t.extractall(BASE/'runtime',filter='data')
    runtimes=run([str(BASE/'runtime/dotnet'),'--list-runtimes'])
    if 'Microsoft.AspNetCore.App 10.0.13' not in runtimes: raise RuntimeError('RUNTIME_VERSION_MISMATCH')
    try: pwd.getpwnam('yfn-workbench'); raise RuntimeError('ACCOUNT_ALREADY_EXISTS')
    except KeyError: pass
    run(['useradd','--system','--user-group','--home-dir',str(BASE),'--no-create-home','--shell','/usr/sbin/nologin','yfn-workbench'])
    user=pwd.getpwnam('yfn-workbench');www=grp.getgrnam('www-data').gr_gid
    private=BASE/'shared/private';private.mkdir(mode=0o711)
    api=private/'api';api.mkdir(mode=0o700);os.chown(api,user.pw_uid,user.pw_gid)
    web=private/'web';web.mkdir(mode=0o750);os.chown(web,0,www)
    if set(P['privateFiles'])!={'backend.local.json','ai-models.json','collection-accepted-runs.json','translation-sync.json'}: raise RuntimeError('PRIVATE_WHITELIST_MISMATCH')
    for name,text in P['privateFiles'].items():
        data=base64.b64decode(text,validate=True);json.loads(data.decode('utf-8-sig'))
        write(api/name,data,0o600,user.pw_uid,user.pw_gid)
    config=json.loads((api/'backend.local.json').read_text(encoding='utf-8-sig'))
    key=config['LocalPreview']['Key']
    if not re.fullmatch('[a-fA-F0-9]{32,128}',key): raise RuntimeError('INVALID_GATEWAY_KEY')
    write(web/'api-key.conf','proxy_set_header X-Yfn-Local-Key "'+key+'";\n',0o600)
    access=P['access']
    if not re.fullmatch('[A-Za-z0-9_-]{1,32}',access['username']) or len(access['password'])<24: raise RuntimeError('ACCESS_CONFIG_INVALID')
    password_hash=run(['openssl','passwd','-6','-stdin'],input=access['password']+'\n')
    write(web/'htpasswd',access['username']+':'+password_hash+'\n',0o640,0,www)
    (release/'private').symlink_to(api,target_is_directory=True)
    (BASE/'current').symlink_to(release,target_is_directory=True)
    for name in ('nginx','logs'):(BASE/'shared'/name).mkdir(mode=0o755)
    for name in ('client_temp','proxy_temp'):
        d=BASE/'shared/nginx'/name;d.mkdir(mode=0o700);os.chown(d,pwd.getpwnam('www-data').pw_uid,www)
    wrapper='#!/bin/sh\nset -eu\n[ "$#" -eq 0 ] || exit 64\nexec /usr/bin/docker exec -i yfn-qinglong /ql/data/yfn-new-private/venv/bin/python /ql/data/scripts/yfn_new/translation_sync.py\n'
    write(BASE/'bin/translation-sync',wrapper,0o755)
    sudoers=pathlib.Path('/etc/sudoers.d/yfn-workbench-sync')
    write(sudoers,'yfn-workbench ALL=(root) NOPASSWD: /opt/yfn-workbench/bin/translation-sync ""\n',0o440)
    run(['visudo','-cf',str(sudoers)])
    write(BASE/'nginx.conf',P['nginxTemplate'])
    write(pathlib.Path('/etc/systemd/system/yfn-workbench-api.service'),P['apiService'])
    write(pathlib.Path('/etc/systemd/system/yfn-workbench-web.service'),P['webService'])
    write(pathlib.Path('/etc/logrotate.d/yfn-workbench'),'/opt/yfn-workbench/shared/logs/*.log {\n daily\n rotate 7\n compress\n delaycompress\n missingok\n notifempty\n copytruncate\n}\n')
    run(['nginx','-t','-c',str(BASE/'nginx.conf')])
    run(['systemd-analyze','verify','/etc/systemd/system/yfn-workbench-api.service','/etc/systemd/system/yfn-workbench-web.service'])
    model_bytes=(api/'ai-models.json').read_bytes()
    if hashlib.sha256(model_bytes).hexdigest()!=P['modelFileSha256']: raise RuntimeError('MODEL_FILE_MISMATCH')
    result={'ok':True,'releaseId':P['releaseId'],'artifactCount':len(manifest['files']),'runtimeVersion':'10.0.13','modelCounts':P['modelCounts'],'modelFileExactMatch':True,'privateFileModes':'0600','nginxConfigValid':True,'serviceUnitsValid':True,'servicesStarted':False}
    write(BASE/'configured.json',json.dumps(result))
    print(json.dumps(result))
try: main()
except Exception as e:
    code=str(e) if isinstance(e,RuntimeError) and re.fullmatch('[A-Z0-9_]+',str(e)) else 'CONFIGURE_FAILED_DETAILS_REDACTED'
    print(code,file=sys.stderr);sys.exit(1)
