import hashlib, json, os, platform, shutil, subprocess, sys

def run(args, required=True):
    p = subprocess.run(args, capture_output=True, text=True, timeout=30)
    if required and p.returncode != 0:
        raise RuntimeError('PREFLIGHT_COMMAND_FAILED')
    return p.stdout.strip() if p.returncode == 0 else None

def main():
    containers = json.loads(run(['docker', 'inspect', '--format', '{{json .State}}', 'yfn-postgres']))
    if not containers.get('Running'):
        raise RuntimeError('DATABASE_NOT_RUNNING')
    sql = "SELECT json_build_object('database',current_database(),'version',current_setting('server_version'),'shops',to_regclass('mart.shops') IS NOT NULL,'goals',to_regclass('ops.performance_goal_person') IS NOT NULL,'translations',to_regclass('ops.search_term_translation') IS NOT NULL);"
    db = json.loads(run(['docker', 'exec', 'yfn-postgres', 'psql', '-XAt', '-v', 'ON_ERROR_STOP=1', '-U', 'yfn_admin', '-d', 'yfn_data', '-c', sql]))
    os_info = {}
    with open('/etc/os-release') as f:
        for line in f:
            if '=' in line:
                key, value = line.rstrip().split('=', 1)
                if key in ('ID', 'VERSION_ID', 'PRETTY_NAME'):
                    os_info[key] = value.strip('"')
    states = []
    for name in ('yfn-postgres', 'yfn-qinglong', 'yfn-redis'):
        item = json.loads(run(['docker', 'inspect', '--format', '{{json .State}}', name]))
        states.append({'name':name, 'running':item['Running'], 'startedAt':item['StartedAt']})
    paths = {name: shutil.which(name) for name in ('nginx', 'node', 'dotnet', 'openssl', 'curl', 'tar', 'sudo')}
    out = {'ok':True, 'machineFingerprint':hashlib.sha256(open('/etc/machine-id','rb').read()).hexdigest(), 'hostname':platform.node(), 'os':os_info, 'arch':platform.machine(), 'database':db, 'containers':states, 'tools':paths, 'diskFreeGiB':round(shutil.disk_usage('/opt').free / 1024**3, 2), 'memory':run(['free','-m']), 'listenSockets':run(['ss','-H','-lnt']), 'appRootExists':os.path.exists('/opt/yfn-workbench'), 'nginxActive':run(['systemctl','is-active','nginx'],False), 'nodeVersion':run(['node','--version'],False) if paths['node'] else None, 'dotnetRuntimes':run(['dotnet','--list-runtimes'],False) if paths['dotnet'] else None}
    print(json.dumps(out))
try:
    main()
except Exception:
    print('PREFLIGHT_FAILED_DETAILS_REDACTED', file=sys.stderr)
    sys.exit(1)
