import json, os, shutil, subprocess, sys

# Read-only inspection for the Hozelock PO tool. Changes nothing on the server.

def run(args, timeout=30):
    try:
        p = subprocess.run(args, capture_output=True, text=True, timeout=timeout)
        return {'code': p.returncode, 'out': p.stdout.strip()[:4000]}
    except Exception as e:
        return {'code': None, 'out': type(e).__name__}

def main():
    os_info = {}
    with open('/etc/os-release') as f:
        for line in f:
            if '=' in line:
                key, value = line.rstrip().split('=', 1)
                if key in ('ID', 'VERSION_ID', 'PRETTY_NAME'):
                    os_info[key] = value.strip('"')
    py = shutil.which('python3')
    listen = run(['ss', '-H', '-lntp'])
    out = {
        'ok': True,
        'os': os_info,
        'python3': run([py, '--version']) if py else None,
        'venvModule': run([py, '-c', 'import venv, ensurepip; print("ok")']) if py else None,
        'zoneinfoShanghai': run([py, '-c', 'from zoneinfo import ZoneInfo; ZoneInfo("Asia/Shanghai"); print("ok")']) if py else None,
        'pipConfig': run([py, '-m', 'pip', 'config', 'list']) if py else None,
        'pypiReachable': run(['curl', '-sS', '-o', '/dev/null', '-w', '%{http_code}', '--max-time', '8', 'https://pypi.org/simple/fastapi/']),
        'tencentMirrorReachable': run(['curl', '-sS', '-o', '/dev/null', '-w', '%{http_code}', '--max-time', '8', 'https://mirrors.cloud.tencent.com/pypi/simple/fastapi/']),
        'port6985': [l for l in listen['out'].splitlines() if ':6985 ' in l],
        'listenPorts': sorted({l.split()[3].rsplit(':', 1)[-1] for l in listen['out'].splitlines() if len(l.split()) > 3}),
        'dockerContainers': run(['docker', 'ps', '-a', '--format', '{{.Names}}\t{{.Status}}']),
        'ufw': run(['ufw', 'status']),
        'iptablesInputPolicy': run(['iptables', '-S', 'INPUT']),
        'nginxActive': run(['systemctl', 'is-active', 'nginx']),
        'hozelockUnit': run(['systemctl', 'status', 'hozelock-po', '--no-pager']),
        'optHozelockExists': os.path.exists('/opt/hozelock-po'),
        'diskFreeGiB': round(shutil.disk_usage('/opt').free / 1024**3, 2),
        'memory': run(['free', '-m']),
        'timezone': run(['timedatectl', 'show', '-p', 'Timezone', '--value']),
    }
    print(json.dumps(out, ensure_ascii=False))

try:
    main()
except Exception as e:
    print(json.dumps({'ok': False, 'error': type(e).__name__}))
sys.exit(0)
