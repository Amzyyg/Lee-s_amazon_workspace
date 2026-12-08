import hashlib, json, os, pathlib, shutil, subprocess, sys
P = json.loads(__DEPLOY_PAYLOAD__)
BASE = pathlib.Path('/opt/yfn-workbench')
def run(args, **kwargs):
    p = subprocess.run(args, capture_output=True, text=True, timeout=600, **kwargs)
    if p.returncode: raise RuntimeError('DEPENDENCY_COMMAND_FAILED')
    return p.stdout.strip()
def main():
    if hashlib.sha256(pathlib.Path('/etc/machine-id').read_bytes()).hexdigest() != P['machineFingerprint']: raise RuntimeError('HOST_CHANGED')
    if BASE.exists() or shutil.which('nginx') or shutil.which('node'): raise RuntimeError('DEPENDENCY_BASELINE_CHANGED')
    policy = pathlib.Path('/usr/sbin/policy-rc.d')
    if policy.exists(): raise RuntimeError('EXISTING_POLICY_REQUIRES_INSPECTION')
    policy.write_text('#!/bin/sh\nexit 101\n'); policy.chmod(0o755)
    env = dict(os.environ, DEBIAN_FRONTEND='noninteractive', NEEDRESTART_MODE='l')
    try:
        run(['apt-get','update','-qq'],env=env)
        run(['apt-get','install','-y','--no-install-recommends','nginx','nodejs','libicu74'],env=env)
    finally:
        if policy.read_text() == '#!/bin/sh\nexit 101\n': policy.unlink()
    run(['systemctl','disable','nginx'])
    if subprocess.run(['systemctl','is-active','--quiet','nginx']).returncode == 0: raise RuntimeError('UNEXPECTED_DEFAULT_NGINX_ACTIVE')
    BASE.mkdir(mode=0o755)
    for name in ('incoming','releases','runtime','shared','bin'):
        (BASE/name).mkdir(mode=0o700 if name == 'incoming' else 0o755)
    (BASE/'deployment-owner.json').write_text(json.dumps({'application':'yfn-workbench','machineFingerprint':P['machineFingerprint']}))
    print(json.dumps({'ok':True,'nginxInstalled':bool(shutil.which('nginx')),'nodeVersion':run(['node','--version']),'defaultNginxInactive':True,'applicationRoot':str(BASE)}))
try: main()
except Exception:
    print('DEPENDENCY_INSTALL_FAILED_DETAILS_REDACTED',file=sys.stderr);sys.exit(1)
