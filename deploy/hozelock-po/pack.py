import base64, contextlib, hashlib, io, json, os, secrets, shutil, sys, tarfile
from pathlib import Path

# Local packer for the Hozelock PO tool. Prints one JSON object on stdout:
# manifest, sha256, bytes, package (base64 tar.gz) and env (hashes + session secret).
# Passwords are read from private/hozelock-po.local.json and never printed.

ROOT = Path(__file__).resolve().parents[2]
BACKEND = ROOT / 'tools/hozelock-po/backend'
DIST = ROOT / 'tools/hozelock-po/frontend/dist'
SEED_XLSX = ROOT / '参考/小工具/2027水管采购订单汇总表.xlsx'
SEED_DIR = ROOT / 'tmp/hozelock-po-20261215/deploy-seed'
BACKEND_FILES = ['auth.py', 'catalog.py', 'db.py', 'excel.py', 'main.py', 'orders.py', 'po.py', 'requirements.txt', 'flowchart.html']

sys.path.insert(0, str(BACKEND))


def fresh_seed():
    if SEED_DIR.exists():
        shutil.rmtree(SEED_DIR)
    SEED_DIR.mkdir(parents=True)
    os.environ['HOZELOCK_DATA_DIR'] = str(SEED_DIR)
    import seed
    sys.argv = ['seed', str(SEED_XLSX)]
    with contextlib.redirect_stdout(io.StringIO()):
        seed.main()


def add(tar, path: Path, arcname: str, manifest: list):
    info = tar.gettarinfo(str(path), arcname)
    info.uid = info.gid = 0
    info.uname = info.gname = 'root'
    info.mode = 0o755 if info.isdir() else 0o644
    if info.isdir():
        tar.addfile(info)
        return
    with open(path, 'rb') as f:
        tar.addfile(info, f)
    manifest.append(arcname)


def build() -> tuple[bytes, list]:
    manifest = []
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode='w:gz') as tar:
        for name in BACKEND_FILES:
            add(tar, BACKEND / name, f'app/backend/{name}', manifest)
        for path in sorted(DIST.rglob('*')):
            if path.is_file():
                add(tar, path, 'app/frontend/dist/' + path.relative_to(DIST).as_posix(), manifest)
        for path in sorted(SEED_DIR.rglob('*')):
            if path.is_file() and not path.name.endswith(('-wal', '-shm', '-journal')):
                add(tar, path, 'seed-data/' + path.relative_to(SEED_DIR).as_posix(), manifest)
    return buf.getvalue(), manifest


def env() -> dict:
    import auth
    conf = json.loads((ROOT / 'private/hozelock-po.local.json').read_text(encoding='utf-8-sig'))
    access, admin = conf.get('accessPassword') or '', conf.get('adminPassword') or ''
    if not access or not admin or access == admin:
        raise SystemExit('PASSWORDS_MISSING_OR_EQUAL')
    return {
        'ACCESS_PASSWORD_HASH': auth.hash_password(access),
        'ADMIN_PASSWORD_HASH': auth.hash_password(admin),
        'SESSION_SECRET': secrets.token_hex(32),
    }


def main():
    if not (DIST / 'index.html').exists():
        raise SystemExit('FRONTEND_DIST_MISSING')
    fresh_seed()
    data, manifest = build()
    print(json.dumps({
        'manifest': manifest,
        'bytes': len(data),
        'sha256': hashlib.sha256(data).hexdigest(),
        'package': base64.b64encode(data).decode('ascii'),
        'env': env(),
    }))


main()
