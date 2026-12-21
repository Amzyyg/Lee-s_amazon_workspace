import json, subprocess, sys

# Server step 2 for the Hozelock PO tool (runs as root via sudo python3 -).
# Reads the custom firewall chain (read-only) and installs python3.12-venv from apt.
# Prints one JSON object, always exits 0.

out = {'ok': False}


def run(args, timeout=60, env=None):
    p = subprocess.run(args, capture_output=True, text=True, timeout=timeout, env=env)
    return p.returncode, (p.stdout + p.stderr).strip()


try:
    code, text = run(['iptables', '-S', 'YJ-FIREWALL-INPUT'])
    out['firewallChain'] = text.splitlines()[:60]
    out['firewallMentions6985'] = [l for l in text.splitlines() if '6985' in l]
    out['venvBefore'] = run(['python3', '-c', 'import venv, ensurepip'])[0] == 0
    if not out['venvBefore']:
        env = {'DEBIAN_FRONTEND': 'noninteractive', 'PATH': '/usr/sbin:/usr/bin:/sbin:/bin'}
        code, text = run(['apt-get', '-o', 'DPkg::Lock::Timeout=180', 'install', '-y', '-q', 'python3.12-venv'],
                         timeout=900, env=env)
        out['aptExit'] = code
        out['aptTail'] = text[-1200:]
    out['venvAfter'] = run(['python3', '-c', 'import venv, ensurepip'])[0] == 0
    out['ok'] = out['venvAfter']
except Exception as e:
    out['error'] = str(e)[:400] if str(e).isascii() else type(e).__name__
print(json.dumps(out, ensure_ascii=False))
sys.exit(0)
