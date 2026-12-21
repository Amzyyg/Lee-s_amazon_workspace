import base64, hashlib, io, json, os, pwd, shutil, sqlite3, subprocess, sys, tarfile, time, urllib.request

# Remote install for the Hozelock PO tool (runs as root via sudo python3 -).
# Installs app + venv + env file + systemd unit, starts the service, checks it locally.
# Existing /opt/hozelock-po/data is kept; the only change to it is the one-time
# accessory cell picture backfill below. Prints one JSON object, always exits 0.

PAYLOAD = json.loads(base64.b64decode('__PAYLOAD_B64__'))
BASE = '/opt/hozelock-po'
APP, DATA, VENV = BASE + '/app', BASE + '/data', BASE + '/venv'
ENV_DIR, ENV_FILE = '/etc/hozelock-po', '/etc/hozelock-po/hozelock-po.env'
UNIT_FILE = '/etc/systemd/system/hozelock-po.service'
USER = 'hozelock-po'
MIRROR = 'https://mirrors.cloud.tencent.com/pypi/simple'

UNIT = """[Unit]
Description=Hozelock PO generator
After=network-online.target
Wants=network-online.target

[Service]
User=hozelock-po
Group=hozelock-po
WorkingDirectory=/opt/hozelock-po/app/backend
EnvironmentFile=/etc/hozelock-po/hozelock-po.env
Environment=HOZELOCK_DATA_DIR=/opt/hozelock-po/data
Environment=PYTHONDONTWRITEBYTECODE=1
ExecStart=/opt/hozelock-po/venv/bin/python -m uvicorn main:app --host 0.0.0.0 --port 6985 --no-server-header
Restart=on-failure
RestartSec=3
MemoryMax=256M
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
ReadWritePaths=/opt/hozelock-po/data

[Install]
WantedBy=multi-user.target
"""

out = {'ok': False, 'steps': []}


def run(args, timeout=60):
    p = subprocess.run(args, capture_output=True, text=True, timeout=timeout)
    return p.returncode, (p.stdout + p.stderr).strip()


def step(name, detail=None):
    out['steps'].append(name if detail is None else {name: detail})


def backfill_cell_pics(seed):
    # One-time migration for data kept from before per-cell accessory pictures.
    # Runs only while product_accessories has no pic_filename column, so cells cleared
    # later by an admin are never refilled. Matches cells by (sku, accessory name).
    live = sqlite3.connect(DATA + '/hozelock.sqlite3', isolation_level=None)
    try:
        if 'pic_filename' in [r[1] for r in live.execute('PRAGMA table_info(product_accessories)')]:
            return 'skipped: column exists'
        src = sqlite3.connect(seed + '/hozelock.sqlite3')
        try:
            pairs = src.execute(
                'SELECT p.sku, a.name, pa.pic_filename FROM product_accessories pa'
                ' JOIN products p ON p.id = pa.product_id JOIN accessories a ON a.id = pa.accessory_id'
                ' WHERE pa.pic_filename IS NOT NULL').fetchall()
        finally:
            src.close()
        copied = 0
        for name in sorted({pic for _, _, pic in pairs}):
            if not os.path.exists(DATA + '/pics/' + name):
                shutil.copyfile(seed + '/pics/' + name, DATA + '/pics/' + name)
                copied += 1
        live.execute('BEGIN IMMEDIATE')
        live.execute('ALTER TABLE product_accessories ADD COLUMN pic_filename TEXT')
        filled = 0
        for sku, name, pic in pairs:
            filled += live.execute(
                'UPDATE product_accessories SET pic_filename = ?'
                ' WHERE product_id IN (SELECT id FROM products WHERE sku = ?)'
                ' AND accessory_id IN (SELECT id FROM accessories WHERE name = ?)',
                (pic, sku, name)).rowcount
        live.execute('COMMIT')
        return {'cellsFilled': filled, 'seedCells': len(pairs), 'picsCopied': copied}
    finally:
        live.close()


def main():
    package = base64.b64decode(PAYLOAD['package'])
    if hashlib.sha256(package).hexdigest() != PAYLOAD['sha256']:
        raise RuntimeError('PACKAGE_SHA_MISMATCH')
    code, text = run(['python3', '-c', 'import venv, ensurepip'])
    if code:
        raise RuntimeError('PYTHON_VENV_MISSING')

    try:
        pwd.getpwnam(USER)
        step('user exists')
    except KeyError:
        code, text = run(['useradd', '--system', '--home-dir', BASE, '--no-create-home', '--shell', '/usr/sbin/nologin', USER])
        if code:
            raise RuntimeError('USERADD_FAILED: ' + text[-300:])
        step('user created')
    os.makedirs(BASE, mode=0o755, exist_ok=True)

    staging = BASE + '/staging'
    shutil.rmtree(staging, ignore_errors=True)
    os.makedirs(staging)
    with tarfile.open(fileobj=io.BytesIO(package), mode='r:gz') as tar:
        tar.extractall(staging, filter='data')
    shutil.rmtree(APP + '.old', ignore_errors=True)
    if os.path.exists(APP):
        os.rename(APP, APP + '.old')
    os.rename(staging + '/app', APP)
    step('app installed', len(PAYLOAD['manifest']))

    if os.path.exists(DATA):
        step('data kept')
        try:
            out['cellPics'] = backfill_cell_pics(staging + '/seed-data')
        except Exception as e:
            out['cellPics'] = 'error: ' + (str(e)[:200] if str(e).isascii() else type(e).__name__)
    else:
        shutil.copytree(staging + '/seed-data', DATA)
        step('data seeded')
    shutil.rmtree(staging, ignore_errors=True)
    run(['chown', '-R', f'{USER}:{USER}', DATA])
    os.chmod(DATA, 0o700)

    if not os.path.exists(VENV + '/bin/python'):
        code, text = run(['python3', '-m', 'venv', VENV], timeout=180)
        if code:
            raise RuntimeError('VENV_FAILED: ' + text[-300:])
        step('venv created')
    code, text = run([VENV + '/bin/pip', 'install', '--disable-pip-version-check', '-q', '-i', MIRROR,
                      '-r', APP + '/backend/requirements.txt'], timeout=900)
    out['pipTail'] = text[-600:]
    if code:
        raise RuntimeError('PIP_FAILED')
    step('requirements installed')

    os.makedirs(ENV_DIR, mode=0o700, exist_ok=True)
    os.chmod(ENV_DIR, 0o700)
    fd = os.open(ENV_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w') as f:
        for key, value in PAYLOAD['env'].items():
            f.write(f"{key}='{value}'\n")
    os.chmod(ENV_FILE, 0o600)
    step('env written')

    with open(UNIT_FILE, 'w') as f:
        f.write(UNIT)
    for args in (['systemctl', 'daemon-reload'], ['systemctl', 'enable', 'hozelock-po'], ['systemctl', 'restart', 'hozelock-po']):
        code, text = run(args)
        if code:
            raise RuntimeError(' '.join(args[1:]).upper().replace(' ', '_') + '_FAILED: ' + text[-300:])
    step('service restarted')

    body = None
    for _ in range(30):
        time.sleep(1)
        try:
            with urllib.request.urlopen('http://127.0.0.1:6985/api/session', timeout=3) as r:
                body = r.read().decode()
                out['localSession'] = {'status': r.status, 'body': body}
                break
        except Exception as e:
            out['localSession'] = type(e).__name__
    with urllib.request.urlopen('http://127.0.0.1:6985/', timeout=5) as r:
        out['localIndex'] = {'status': r.status, 'hasApp': b'id="app"' in r.read()}

    pid = run(['systemctl', 'show', '-p', 'MainPID', '--value', 'hozelock-po'])[1]
    with open(f'/proc/{pid}/environ', 'rb') as f:
        environ = dict(item.split(b'=', 1) for item in f.read().split(b'\0') if b'=' in item)
    out['envIntact'] = all(environ.get(k.encode()) == v.encode() for k, v in PAYLOAD['env'].items())
    out['active'] = run(['systemctl', 'is-active', 'hozelock-po'])[1]
    out['memory'] = run(['systemctl', 'show', '-p', 'MemoryCurrent', '-p', 'MemoryMax', 'hozelock-po'])[1]
    out['listen'] = [l for l in run(['ss', '-H', '-lnt'])[1].splitlines() if ':6985 ' in l]
    out['ok'] = bool(body) and out['envIntact'] and out['active'] == 'active'


try:
    main()
except Exception as e:
    out['error'] = str(e)[:400] if str(e).isascii() else type(e).__name__
    try:
        out['journalTail'] = run(['journalctl', '-u', 'hozelock-po', '-n', '25', '--no-pager', '-o', 'cat'])[1][-2500:]
    except Exception:
        pass
print(json.dumps(out, ensure_ascii=False))
sys.exit(0)
