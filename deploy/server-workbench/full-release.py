import grp, hashlib, json, os, pathlib, pwd, re, shutil, socket, stat, subprocess, sys, tarfile, tempfile, time, urllib.error, urllib.request

P = json.loads(__FULL_RELEASE_PAYLOAD__)
BASE = pathlib.Path('/opt/yfn-workbench')
PRIVATE = BASE / 'shared/private/api'
WEB_PRIVATE = BASE / 'shared/private/web'
PRIVATE_INCLUDE = BASE / 'shared/private/agent'
INCOMING = BASE / 'incoming'
RELEASES = BASE / 'releases'
UNITS = ('yfn-workbench-api.service', 'yfn-workbench-web.service')
AGENT_UNIT = 'yfn-workbench-agent.service'
UNIT_DIR = pathlib.Path('/etc/systemd/system')
SESSION_FILE = re.compile(r'^agent/sessions/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.json$', re.I)

def require(ok, code):
    if not ok:
        raise RuntimeError(code)

def run_status(args, timeout=60, cwd=None, env=None):
    return subprocess.run(args, capture_output=True, text=True, timeout=timeout, cwd=cwd, env=env)

def run(args, timeout=60, cwd=None, env=None):
    p = run_status(args, timeout, cwd, env)
    require(p.returncode == 0, 'FULL_RELEASE_COMMAND_FAILED')
    return p.stdout.strip()

def run_optional(args, timeout=60):
    try:
        subprocess.run(args, capture_output=True, text=True, timeout=timeout)
    except Exception:
        pass

def digest(data):
    return hashlib.sha256(data).hexdigest()

def file_digest(path):
    return digest(path.read_bytes())

def tree_files(root):
    result = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [name for name in dirnames if not os.path.islink(os.path.join(dirpath, name))]
        for name in filenames:
            path = pathlib.Path(dirpath) / name
            if not path.is_symlink():
                result.append(path)
    return result

def public_origin():
    return P.get('publicOrigin') or P.get('publicUrl') or P['prepared']['allowedOrigins'][0]

def host_check():
    expected = P.get('machineFingerprint') or P['prepared']['machineFingerprint']
    require(digest(pathlib.Path('/etc/machine-id').read_bytes()) == expected, 'HOST_IDENTITY_CHANGED')
    owner = json.loads((BASE / 'deployment-owner.json').read_text())
    require(owner.get('machineFingerprint') == expected, 'DEPLOYMENT_OWNER_CHANGED')
    return expected

def current():
    release = (BASE / 'current').resolve(strict=True)
    require(release.parent == RELEASES, 'CURRENT_PATH_UNEXPECTED')
    require((release / 'private').resolve() == PRIVATE, 'PRIVATE_LINK_UNEXPECTED')
    return release


def protected_paths():
    return [PRIVATE / name for name in ('backend.local.json', 'ai-models.json', 'translation-sync.json')] + [WEB_PRIVATE / name for name in ('api-key.conf', 'htpasswd')]

def protected_digest():
    value = hashlib.sha256()
    for file in protected_paths():
        require(file.is_file(), 'PROTECTED_FILE_MISSING')
        value.update(str(file).encode())
        value.update(file.read_bytes())
    return value.hexdigest()

def containers():
    result = []
    for name in ('yfn-postgres', 'yfn-qinglong', 'yfn-redis'):
        state = json.loads(run(['docker', 'inspect', '--format', '{{json .State}}', name]))
        require(state['Running'], 'EXISTING_CONTAINER_NOT_RUNNING')
        result.append({'name': name, 'running': True, 'startedAt': state['StartedAt']})
    return result

def service_fields(name):
    p = run_status(['systemctl', 'show', name, '--property=ActiveState,MainPID,ExecMainStartTimestamp,FragmentPath', '--no-pager'])
    fields = {}
    for line in p.stdout.splitlines():
        if '=' in line:
            key, value = line.split('=', 1)
            fields[key] = value
    return fields

def unit_meta(path):
    if not path.exists():
        return {'path': str(path), 'exists': False}
    value = stat.S_IMODE(path.stat().st_mode)
    return {'path': str(path), 'exists': True, 'mode': oct(value), 'uid': path.stat().st_uid, 'gid': path.stat().st_gid}

def port_open(port):
    with socket.socket() as s:
        return s.connect_ex(('127.0.0.1', port)) == 0

def node_env():
    """PATH that puts the deployed Node 24 first, so `npm`'s absolute launcher shebang resolves the same Node."""
    env = dict(os.environ)
    env['PATH'] = '/opt/yfn-node/current/bin:' + env.get('PATH', '')
    env['npm_config_update_notifier'] = 'false'
    return env

def version_line(args, timeout=30, env=None):
    result = run_status(args, timeout=timeout, env=env)
    text_value = ((result.stdout or '') + (result.stderr or '')).strip()
    return text_value.splitlines()[0] if result.returncode == 0 and text_value else None

def tool_info():
    node = pathlib.Path('/opt/yfn-node/current/bin/node')
    npm = pathlib.Path('/opt/yfn-node/current/bin/npm')
    dotnet = BASE / 'runtime/dotnet'
    nginx = shutil.which('nginx') or '/usr/sbin/nginx'
    env = node_env()
    version = run_status([nginx, '-V'])
    nginx_text = (version.stdout or '') + (version.stderr or '')
    dotnet_runtimes = run_status([str(dotnet), '--list-runtimes'], timeout=30).stdout if dotnet.is_file() else ''
    # Availability/versions only: no resolved tool paths, no environment values.
    return {
        'nodeAvailable': node.is_file(),
        'nodeVersion': version_line([str(node), '--version'], 15, env) if node.is_file() else None,
        'npmAvailable': npm.is_file(),
        'npmVersion': version_line([str(npm), '--version'], 30, env) if npm.is_file() else None,
        'dotnetAvailable': dotnet.is_file(),
        'aspNetCoreRuntime': 'Microsoft.AspNetCore.App' in dotnet_runtimes,
        'nginxAvailable': bool(nginx and (pathlib.Path(nginx).is_file() or shutil.which(nginx))),
        'nginxVersion': nginx_text.splitlines()[0] if nginx_text else None,
        'authRequestModule': 'http_auth_request_module' in nginx_text,
        'tarAvailable': bool(shutil.which('tar')),
        'curlAvailable': bool(shutil.which('curl')),
    }

def listeners():
    return run(['ss', '-H', '-lnt'], timeout=30)

def private_meta():
    result = {}
    for path in (PRIVATE, PRIVATE_INCLUDE, WEB_PRIVATE):
        result[str(path)] = {'exists': path.is_dir(), 'mode': oct(stat.S_IMODE(path.stat().st_mode)) if path.exists() else None, 'uid': path.stat().st_uid if path.exists() else None, 'gid': path.stat().st_gid if path.exists() else None}
    return result

def preflight():
    expected = host_check()
    release = current()
    require(release.name == P['expectedCurrent'], 'CURRENT_RELEASE_CHANGED')
    require(P.get('publicUrl') == public_origin(), 'PUBLIC_ORIGIN_CHANGED')
    services = {name: service_fields(name) for name in UNITS}
    for name in UNITS:
        require(services[name].get('ActiveState') == 'active', 'CURRENT_SERVICE_NOT_ACTIVE')
    agent = service_fields(AGENT_UNIT)
    require(agent.get('ActiveState') != 'active', 'AGENT_SERVICE_ALREADY_ACTIVE')
    require(port_open(5080), 'API_PORT_NOT_LISTENING')
    require(port_open(18080), 'PUBLIC_PORT_NOT_LISTENING')
    require(not port_open(5091), 'AGENT_PORT_ALREADY_LISTENING')
    require(not port_open(5174), 'INTERNAL_PORT_ALREADY_LISTENING')
    nginx_check = run_status([shutil.which('nginx') or '/usr/sbin/nginx', '-t', '-c', str(BASE / 'nginx.conf')], timeout=30)
    memory = {}
    for line in pathlib.Path('/proc/meminfo').read_text().splitlines():
        key, value = line.split(':', 1)
        if key in ('MemTotal', 'MemAvailable'):
            memory[key] = int(value.strip().split()[0]) // 1024
    return {
        'ok': True,
        'machineFingerprint': expected,
        'releaseId': release.name,
        'previousRelease': release.name,
        'privateLink': str((BASE / 'current/private').resolve()),
        'protectedSha256': protected_digest(),
        'protectedFiles': {path.name: file_digest(path) for path in protected_paths()},
        'containers': containers(),
        'services': services,
        'agentService': agent,
        'agentEnabled': run_status(['systemctl', 'is-enabled', AGENT_UNIT]).stdout.strip() or 'not-found',
        'listeners': listeners(),
        'tools': tool_info(),
        'unitMeta': {name: unit_meta(UNIT_DIR / name) for name in UNITS + (AGENT_UNIT,)},
        'accounts': {name: {'uid': pwd.getpwnam(name).pw_uid, 'gid': pwd.getpwnam(name).pw_gid, 'home': pwd.getpwnam(name).pw_dir, 'shell': pwd.getpwnam(name).pw_shell} for name in ('yfn-workbench', 'www-data')},
        'privateMeta': private_meta(),
        'nginxConfigValid': nginx_check.returncode == 0,
        'diskFreeGiB': round(shutil.disk_usage('/opt').free / 1024 ** 3, 2),
        'memoryMiB': memory,
        'publicUrl': public_origin(),
        'tls': False,
    }

def allowed_public(name):
    if name == 'release-manifest.json':
        return True
    if re.fullmatch(r'backend/[A-Za-z0-9_.-]+', name):
        return True
    if name == 'frontend/mcp/catalog.json':
        return True
    if re.fullmatch(r'frontend/(?:[A-Za-z0-9_.-]+/)*[A-Za-z0-9_.-]+\.(html|js|css|svg|png|jpg|jpeg|ico|woff2?)', name):
        return True
    if re.fullmatch(r'agent/src/(?:[A-Za-z0-9_.-]+/)*[A-Za-z0-9_.-]+\.mjs', name):
        return True
    if name in ('agent/package.json', 'agent/package-lock.json', 'agent/.npmrc'):
        return True
    if name in ('deploy/nginx-full.conf', 'deploy/yfn-workbench-agent.service'):
        return True
    return False

def allowed_private(name):
    if name in ('full-release-private-manifest.json', 'admin-login.json'):
        return True
    if re.fullmatch(r'agent/(runtime|models|knowledge|memories|skills|roles|mcp-connections|settings)\.json', name):
        return True
    return bool(SESSION_FILE.fullmatch(name))

def extract_archive(archive, destination, allowed):
    with tarfile.open(archive) as tar:
        members = tar.getmembers()
        require(all(member.isfile() or member.isdir() for member in members), 'UNEXPECTED_ARCHIVE_LINK')
        names = set()
        for member in members:
            pure = pathlib.PurePosixPath(member.name)
            require(not pure.is_absolute() and '..' not in pure.parts, 'ARCHIVE_PATH_NOT_ALLOWED')
            if member.isfile():
                name = str(pure)
                require(allowed(name), 'ARTIFACT_PATH_NOT_ALLOWED')
                names.add(name)
        tar.extractall(destination, filter='data')
        return names

def verify_manifest(root, manifest, manifest_name, extra=()):
    files = manifest['files']
    expected = {entry['name'] for entry in files} | {manifest_name} | set(extra)
    actual = {str(path.relative_to(root)) for path in tree_files(root)}
    require(actual == expected, 'ARTIFACT_LIST_MISMATCH')
    for entry in files:
        file = root / entry['name']
        require(file.stat().st_size == entry['bytes'], 'ARTIFACT_SIZE_MISMATCH')
        require(file_digest(file) == entry['sha256'], 'ARTIFACT_HASH_MISMATCH')

def chown_tree(root, uid, gid, private):
    for dirpath, _, filenames in os.walk(root):
        os.chown(dirpath, uid, gid)
        os.chmod(dirpath, 0o700 if private else 0o755)
        for name in filenames:
            file = pathlib.Path(dirpath) / name
            os.chown(file, uid, gid)
            os.chmod(file, 0o600 if private else 0o644)

def atomic_new(path, data, mode, uid, gid):
    require(not path.exists(), 'REFUSE_OVERWRITE_EXISTING_FILE')
    temporary = path.with_name('.' + path.name + '.tmp-' + os.urandom(6).hex())
    fd = os.open(str(temporary), os.O_WRONLY | os.O_CREAT | os.O_EXCL, mode)
    try:
        with os.fdopen(fd, 'wb') as handle:
            handle.write(data)
        os.chmod(temporary, mode)
        os.chown(temporary, uid, gid)
        os.link(temporary, path)
    finally:
        try:
            temporary.unlink()
        except FileNotFoundError:
            pass

def write_replaced(path, data, mode, uid, gid, backupdir=None):
    if path.exists():
        if path.read_bytes() == data:
            os.chmod(path, mode)
            os.chown(path, uid, gid)
            return {'path': str(path), 'changed': False}
        if backupdir is not None:
            backup = backupdir / path.name
            if not backup.exists():
                shutil.copy2(path, backup)
    temporary = path.with_name('.' + path.name + '.tmp-' + os.urandom(6).hex())
    fd = os.open(str(temporary), os.O_WRONLY | os.O_CREAT | os.O_EXCL, mode)
    try:
        with os.fdopen(fd, 'wb') as handle:
            handle.write(data)
        os.chmod(temporary, mode)
        os.chown(temporary, uid, gid)
        os.replace(temporary, path)
    finally:
        try:
            temporary.unlink()
        except FileNotFoundError:
            pass
    return {'path': str(path), 'changed': True}

def install_file(source, target):
    temporary = target.with_name('.' + target.name + '.tmp-' + os.urandom(6).hex())
    shutil.copy2(source, temporary)
    os.chmod(temporary, 0o644)
    os.chown(temporary, 0, 0)
    os.replace(temporary, target)

def secret_values():
    values = set()
    def collect(value):
        if isinstance(value, dict):
            for key, item in value.items():
                if isinstance(item, str) and len(item) >= 8 and re.search(r'secret|apiKey|password|token|internalKey', key, re.I):
                    values.add(item)
                collect(item)
        elif isinstance(value, list):
            for item in value:
                collect(item)
    for path in (PRIVATE / 'backend.local.json', PRIVATE / 'ai-models.json', PRIVATE / 'translation-sync.json', PRIVATE / 'agent/runtime.json'):
        if path.is_file():
            try:
                collect(json.loads(path.read_text(encoding='utf-8-sig')))
            except Exception:
                pass
    return values

def install_public():
    prepared = P['prepared']
    archive = INCOMING / (prepared['releaseId'] + '.tar.gz')
    require(archive.is_file(), 'PUBLIC_ARCHIVE_MISSING')
    require(file_digest(archive) == prepared['publicArchiveSha256'], 'PUBLIC_ARCHIVE_HASH_MISMATCH')
    release = RELEASES / prepared['releaseId']
    if release.exists():
        # Idempotent rerun after a partially failed configure: the archived manifest is the source of truth, so only the
        # file count and the hashes of the archived artifacts are checked. Later install steps may add extra trees
        # (agent/node_modules, the private symlink, the preserved sync transport); those never widen this whitelist.
        require((release / 'release-manifest.json').is_file(), 'EXISTING_RELEASE_INCOMPLETE')
        manifest = json.loads((release / 'release-manifest.json').read_text())
        require(manifest['releaseId'] == prepared['releaseId'] and len(manifest['files']) == prepared['artifactCount'], 'MANIFEST_MISMATCH')
        for entry in manifest['files']:
            file = release / entry['name']
            require(file.stat().st_size == entry['bytes'] and file_digest(file) == entry['sha256'], 'EXISTING_RELEASE_ARTIFACT_MISMATCH')
        require(file_digest(release / 'backend/Yfn.Workbench.Api.dll') == prepared['apiSha256'], 'API_ARTIFACT_MISMATCH')
        require(file_digest(release / 'frontend/index.html') == prepared['indexSha256'], 'WEB_ARTIFACT_MISMATCH')
        require((release / 'private').resolve() == PRIVATE, 'CANDIDATE_PRIVATE_LINK_INVALID')
        require((release / 'deploy/translation-sync-local.cjs').is_file(), 'EXISTING_SYNC_TRANSPORT_MISSING')
        return {'releaseId': release.name, 'reused': True, 'artifactCount': len(manifest['files']), 'verifiedFrom': 'release-manifest.json'}
    RELEASES.mkdir(mode=0o755, exist_ok=True)
    temporary = pathlib.Path(tempfile.mkdtemp(prefix='.release-', dir=str(RELEASES)))
    try:
        extract_archive(archive, temporary, allowed_public)
        manifest = json.loads((temporary / 'release-manifest.json').read_text())
        require(manifest['releaseId'] == prepared['releaseId'] and len(manifest['files']) == prepared['artifactCount'], 'MANIFEST_MISMATCH')
        verify_manifest(temporary, manifest, 'release-manifest.json')
        require(file_digest(temporary / 'backend/Yfn.Workbench.Api.dll') == prepared['apiSha256'], 'API_ARTIFACT_MISMATCH')
        require(file_digest(temporary / 'frontend/index.html') == prepared['indexSha256'], 'WEB_ARTIFACT_MISMATCH')
        old = current()
        sync = old / 'deploy/translation-sync-local.cjs'
        require(sync.is_file(), 'EXISTING_SYNC_TRANSPORT_MISSING')
        shutil.copy2(sync, temporary / 'deploy/translation-sync-local.cjs')
        user = pwd.getpwnam('yfn-workbench')
        chown_tree(temporary, user.pw_uid, user.pw_gid, False)
        os.symlink(PRIVATE, temporary / 'private', target_is_directory=True)
        require(not release.exists(), 'NEW_RELEASE_ALREADY_EXISTS')
        os.rename(temporary, release)
    finally:
        if temporary.exists():
            shutil.rmtree(temporary, ignore_errors=True)
    secrets = secret_values()
    secrets = secret_values()
    for file in tree_files(release):
        data = file.read_bytes()
        require(not any(secret.encode() in data for secret in secrets), 'SECRET_FOUND_IN_PUBLIC_ARTIFACT')
    return {'releaseId': release.name, 'reused': False, 'artifactCount': len(manifest['files'])}

def install_private():
    prepared = P['prepared']
    archive = INCOMING / (prepared['releaseId'] + '-private.tar.gz')
    require(archive.is_file(), 'PRIVATE_ARCHIVE_MISSING')
    require(file_digest(archive) == prepared['privateArchiveSha256'], 'PRIVATE_ARCHIVE_HASH_MISMATCH')
    extraction = pathlib.Path(tempfile.mkdtemp(prefix='.private-', dir=str(INCOMING)))
    try:
        extract_archive(archive, extraction, allowed_private)
        manifest = json.loads((extraction / 'full-release-private-manifest.json').read_text())
        require(manifest['releaseId'] == prepared['releaseId'], 'PRIVATE_MANIFEST_MISMATCH')
        verify_manifest(extraction, manifest, 'full-release-private-manifest.json')
        user = pwd.getpwnam('yfn-workbench')
        admin_target = PRIVATE / 'admin-login.json'
        admin_data = (extraction / 'admin-login.json').read_bytes()
        json.loads(admin_data.decode('utf-8-sig'))
        require(not admin_target.is_symlink(), 'ADMIN_LOGIN_LINK_NOT_ALLOWED')
        if admin_target.exists():
            require(admin_target.read_bytes() == admin_data, 'EXISTING_ADMIN_LOGIN_DIFFERS')
            os.chmod(admin_target, 0o600)
            os.chown(admin_target, user.pw_uid, user.pw_gid)
            admin_state = 'existing-identical'
        else:
            atomic_new(admin_target, admin_data, 0o600, user.pw_uid, user.pw_gid)
            admin_state = 'added'
        incoming_agent = extraction / 'agent'
        incoming_files = sorted(str(path.relative_to(incoming_agent)) for path in incoming_agent.rglob('*') if path.is_file())
        target_agent = PRIVATE / 'agent'
        require(not target_agent.is_symlink(), 'AGENT_CONFIG_LINK_NOT_ALLOWED')
        if target_agent.exists():
            existing_files = sorted(str(path.relative_to(target_agent)) for path in target_agent.rglob('*') if path.is_file())
            require(existing_files == incoming_files, 'EXISTING_AGENT_CONFIG_UNEXPECTED')
            for relative in incoming_files:
                require((target_agent / relative).read_bytes() == (incoming_agent / relative).read_bytes(), 'EXISTING_AGENT_CONFIG_DIFFERS')
            chown_tree(target_agent, user.pw_uid, user.pw_gid, True)
            agent_state = 'existing-identical'
        else:
            temporary = pathlib.Path(tempfile.mkdtemp(prefix='.agent-', dir=str(PRIVATE)))
            try:
                for relative in incoming_files:
                    source = incoming_agent / relative
                    destination = temporary / relative
                    destination.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
                    shutil.copyfile(source, destination)
                chown_tree(temporary, user.pw_uid, user.pw_gid, True)
                require(not target_agent.exists(), 'AGENT_CONFIG_APPEARED_DURING_INSTALL')
                os.rename(temporary, target_agent)
            finally:
                if temporary.exists():
                    shutil.rmtree(temporary, ignore_errors=True)
            agent_state = 'added'
        runtime = json.loads((target_agent / 'runtime.json').read_text(encoding='utf-8-sig'))
        require(runtime.get('port') == 5091, 'AGENT_RUNTIME_PORT_INVALID')
        require(isinstance(runtime.get('internalKey'), str) and re.fullmatch(r'[A-Za-z0-9_-]{32,128}', runtime['internalKey']), 'AGENT_RUNTIME_KEY_INVALID')
        require(runtime.get('allowedOrigins') == prepared['allowedOrigins'], 'AGENT_RUNTIME_ORIGINS_MISMATCH')
        key = runtime['internalKey']
        require(not PRIVATE_INCLUDE.is_symlink(), 'AGENT_INCLUDE_LINK_NOT_ALLOWED')
        PRIVATE_INCLUDE.mkdir(mode=0o700, parents=True, exist_ok=True)
        os.chown(PRIVATE_INCLUDE, 0, 0)
        os.chmod(PRIVATE_INCLUDE, 0o700)
        backupdir = BASE / 'shared/backups' / prepared['releaseId']
        backupdir.mkdir(parents=True, exist_ok=True, mode=0o700)
        key_conf = ('proxy_set_header X-Yfn-Agent-Key "' + key + '";\n').encode()
        gate_conf = ('# Generated private internal-service gate; never commit or serve this file.\n'
                     'map $http_x_yfn_service_key $yfn_internal_service_ok {\n'
                     '    default 0;\n'
                     '    "' + key + '" 1;\n'
                     '}\n').encode()
        key_file = write_replaced(PRIVATE_INCLUDE / 'agent-key.conf', key_conf, 0o600, 0, 0, backupdir)
        gate_file = write_replaced(PRIVATE_INCLUDE / 'internal-gate.conf', gate_conf, 0o600, 0, 0, backupdir)
        return {
            'adminLogin': admin_state,
            'agentConfig': agent_state,
            'agentFiles': len(incoming_files),
            'runtimeSha256': digest((target_agent / 'runtime.json').read_bytes()),
            'allowedOrigins': runtime['allowedOrigins'],
            'includeFiles': [{'path': key_file['path'], 'changed': key_file['changed'], 'mode': '0600'}, {'path': gate_file['path'], 'changed': gate_file['changed'], 'mode': '0600'}],
            'privateModes': {'adminLogin': oct(stat.S_IMODE(admin_target.stat().st_mode)), 'agentDir': oct(stat.S_IMODE(target_agent.stat().st_mode))},
        }
    finally:
        shutil.rmtree(extraction, ignore_errors=True)

def install_agent_dependencies(release):
    prepared = P['prepared']
    agent_dir = release / 'agent'
    lock = agent_dir / 'package-lock.json'
    require(lock.is_file(), 'AGENT_LOCK_MISSING')
    lock_sha = file_digest(lock)
    require(lock_sha == prepared['agentLockSha256'], 'AGENT_LOCK_CHANGED')
    marker = BASE / 'shared' / ('agent-deps-' + prepared['releaseId'] + '.json')
    if marker.is_file() and (agent_dir / 'node_modules').is_dir():
        state = json.loads(marker.read_text())
        if state.get('lockSha256') == lock_sha:
            return True, None, {'reused': True, 'nodeModules': True}
    node = pathlib.Path('/opt/yfn-node/current/bin/node')
    npm = pathlib.Path('/opt/yfn-node/current/bin/npm')
    require(node.is_file() and npm.is_file(), 'AGENT_NODE_RUNTIME_MISSING')
    home = BASE / 'shared/npm-home'
    cache = BASE / 'shared/npm-cache'
    for path in (home, cache):
        path.mkdir(mode=0o700, parents=True, exist_ok=True)
    env = node_env()
    env['HOME'] = str(home)
    env['npm_config_cache'] = str(cache)
    install = run_status([str(npm), 'ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], timeout=300, cwd=str(agent_dir), env=env)
    if install.returncode != 0:
        return False, 'AGENT_NPM_CI_FAILED', {'reused': False, 'nodeModules': (agent_dir / 'node_modules').is_dir()}
    require(file_digest(lock) == lock_sha, 'AGENT_LOCK_CHANGED_BY_INSTALL')
    import_check = run_status([str(node), '--input-type=module', '-e', 'await import(' + json.dumps('file://' + str(agent_dir / 'src/server.mjs')) + ')'], timeout=60, cwd=str(agent_dir), env=env)
    if import_check.returncode != 0:
        return False, 'AGENT_IMPORT_FAILED', {'reused': False, 'nodeModules': True}
    marker.write_text(json.dumps({'lockSha256': lock_sha, 'installedAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}))
    os.chmod(marker, 0o644)
    return True, None, {'reused': False, 'nodeModules': True}

# Rendered-candidate-only runtime adaptation. The packaged template (a public artifact) is never modified:
# the private internal-gate.conf map uses a 64-hex key plus long variable names, which exceeds nginx's default
# map_hash_bucket_size (64) and makes `nginx -t` fail with "could not build map_hash". The directive is injected
# into the in-memory candidate text only, at the http block, guarded by an exact expected marker.
HTTP_BLOCK_MARKER = '\nhttp {\n    include /etc/nginx/mime.types;\n'
MAP_HASH_BUCKET_LINE = 'map_hash_bucket_size 256;'

def render_candidate_nginx(release, template):
    manifest = json.loads((release / 'release-manifest.json').read_text())
    entry = next((item for item in manifest['files'] if item['name'] == 'deploy/nginx-full.conf'), None)
    require(entry is not None, 'NGINX_TEMPLATE_NOT_IN_MANIFEST')
    packaged = release / 'deploy/nginx-full.conf'
    require(packaged.stat().st_size == entry['bytes'] and file_digest(packaged) == entry['sha256'], 'NGINX_TEMPLATE_MODIFIED')
    if template.count(MAP_HASH_BUCKET_LINE) == 1 and template.count('map_hash_bucket_size') == 1:
        # A template that already declares the correct bucket size is used verbatim.
        return template, {'mode': 'existing', 'templateSha256': digest(template.encode()), 'candidateSha256': digest(template.encode())}
    require(template.count('map_hash_bucket_size') == 0, 'NGINX_MAP_BUCKET_MARKER_UNEXPECTED')
    require(template.count(HTTP_BLOCK_MARKER) == 1, 'NGINX_HTTP_BLOCK_MARKER_UNEXPECTED')
    rendered = template.replace(HTTP_BLOCK_MARKER, '\nhttp {\n    ' + MAP_HASH_BUCKET_LINE + '\n    include /etc/nginx/mime.types;\n', 1)
    require(rendered.count(MAP_HASH_BUCKET_LINE) == 1 and rendered.count('map_hash_bucket_size') == 1, 'NGINX_MAP_BUCKET_RENDER_FAILED')
    require(rendered != template and len(rendered) == len(template) + len(MAP_HASH_BUCKET_LINE) + 5, 'NGINX_MAP_BUCKET_RENDER_MISMATCH')
    # The packaged artifact must still be byte-identical after rendering: the adaptation lives only in memory.
    require(packaged.stat().st_size == entry['bytes'] and file_digest(packaged) == entry['sha256'], 'NGINX_TEMPLATE_MODIFIED_AFTER_RENDER')
    return rendered, {'mode': 'inserted', 'directive': MAP_HASH_BUCKET_LINE, 'templateSha256': digest(template.encode()), 'candidateSha256': digest(rendered.encode())}

def configure():
    prepared = P['prepared']
    require(current().name == prepared['previousRelease'], 'CURRENT_RELEASE_CHANGED')
    require(protected_digest() == P['baseline']['protectedSha256'], 'SERVER_CONFIGURATION_CHANGED')
    require(containers() == P['baseline']['containers'], 'EXISTING_CONTAINER_CHANGED')
    public = install_public()
    private = install_private()
    release = RELEASES / prepared['releaseId']
    backupdir = BASE / 'shared/backups' / prepared['releaseId']
    backupdir.mkdir(parents=True, exist_ok=True, mode=0o700)
    backup_config(backupdir)
    template = (release / 'deploy/nginx-full.conf').read_text(encoding='utf-8')
    require(public_origin() in template, 'NGINX_ORIGIN_MISMATCH')
    require('include /opt/yfn-workbench/shared/private/agent/internal-gate.conf;' in template, 'NGINX_PRIVATE_INCLUDE_MISSING')
    runtime = json.loads((PRIVATE / 'agent/runtime.json').read_text(encoding='utf-8-sig'))
    require(runtime['internalKey'] not in template, 'NGINX_TEMPLATE_CONTAINS_SECRET')
    rendered, render_info = render_candidate_nginx(release, template)
    require(rendered.encode() != template.encode() or render_info['mode'] == 'existing', 'NGINX_CANDIDATE_UNCHANGED')
    candidate_nginx = write_replaced(BASE / 'nginx-full-candidate.conf', rendered.encode(), 0o644, 0, 0, backupdir)
    nginx = shutil.which('nginx') or '/usr/sbin/nginx'
    www = pwd.getpwnam('www-data')
    for name in ('client_temp', 'proxy_temp'):
        directory = BASE / 'shared/nginx' / name
        directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        os.chown(directory, www.pw_uid, www.pw_gid)
        os.chmod(directory, 0o700)
    test = run_status([nginx, '-t', '-c', str(BASE / 'nginx-full-candidate.conf')], timeout=30)
    require(test.returncode == 0, 'NGINX_CANDIDATE_INVALID')
    unit = (release / 'deploy/yfn-workbench-agent.service').read_text(encoding='utf-8')
    candidate_unit = write_replaced(BASE / 'candidate-yfn-workbench-agent.service', unit.encode(), 0o644, 0, 0, backupdir)
    verify_text = unit.replace('/opt/yfn-workbench/current/agent', '/opt/yfn-workbench/releases/' + prepared['releaseId'] + '/agent')
    write_replaced(BASE / 'verify-yfn-workbench-agent.service', verify_text.encode(), 0o644, 0, 0, backupdir)
    verify = run_status(['systemd-analyze', 'verify', str(BASE / 'verify-yfn-workbench-agent.service')], timeout=30)
    require(verify.returncode == 0, 'AGENT_UNIT_CANDIDATE_INVALID')
    deps_ok, deps_error, deps = install_agent_dependencies(release)
    result = {
        'ok': deps_ok,
        'releaseId': prepared['releaseId'],
        'public': public,
        'private': private,
        'agentDependenciesOk': deps_ok,
        'agentDependenciesError': deps_error,
        'agentDependencies': deps,
        'nginxCandidate': candidate_nginx,
        'nginxRendered': {'mode': render_info['mode'], 'directive': render_info.get('directive'), 'templateSha256': render_info['templateSha256'], 'candidateSha256': render_info['candidateSha256'], 'packagedTemplateUnchanged': True},
        'agentUnitCandidate': candidate_unit,
        'nginxCandidateValid': True,
        'agentUnitValid': True,
        'protectedSha256': protected_digest(),
        'currentRelease': current().name,
        'servicesStopped': False,
    }
    write_replaced(BASE / 'configured-full.json', (json.dumps({'ok': deps_ok, 'releaseId': prepared['releaseId'], 'publicArchiveSha256': prepared['publicArchiveSha256'], 'privateArchiveSha256': prepared['privateArchiveSha256'], 'agentDependenciesOk': deps_ok, 'nginxTemplateSha256': render_info['templateSha256'], 'nginxCandidateSha256': render_info['candidateSha256'], 'nginxRenderedMode': render_info['mode'], 'configuredAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}, indent=2) + '\n').encode(), 0o644, 0, 0)
    return result

def switch(release):
    link = BASE / 'current.next'
    require(not link.exists() and not link.is_symlink(), 'CURRENT_NEXT_EXISTS')
    link.symlink_to(release, target_is_directory=True)
    os.replace(link, BASE / 'current')

def http(port, path, headers=None, timeout=30):
    request_headers = dict(headers or {})
    req = urllib.request.Request('http://127.0.0.1:' + str(port) + path, headers=request_headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        return error.code, error.read()
    except Exception:
        return 0, b''

def wait_api():
    for _ in range(30):
        status, body = http(5080, '/api/health', timeout=3)
        if status == 200:
            try:
                value = json.loads(body)
                if value.get('status') == 'ok' and value.get('mode') == 'server-preview':
                    return True
            except Exception:
                pass
        time.sleep(1)
    return False

def wait_agent():
    runtime = json.loads((PRIVATE / 'agent/runtime.json').read_text(encoding='utf-8-sig'))
    for _ in range(30):
        status, body = http(5091, '/api/agent/health', {'X-Yfn-Agent-Key': runtime['internalKey']}, timeout=3)
        if status == 200:
            try:
                if json.loads(body).get('status') == 'ok':
                    return True
            except Exception:
                pass
        time.sleep(1)
    return False

def wait_web():
    for _ in range(30):
        status, body = http(18080, '/api/auth/session', {'Host': '42.194.143.38:18080'}, timeout=3)
        if status == 200:
            try:
                if json.loads(body).get('configured') is True:
                    return True
            except Exception:
                pass
        time.sleep(1)
    return False

def backup_config(backupdir):
    # First-seen copy wins: a rerun of configure/activate must never replace the pre-release backup with an
    # already-installed candidate config.
    sources = [BASE / 'nginx.conf'] + [UNIT_DIR / name for name in UNITS + (AGENT_UNIT,)]
    for source in sources:
        target = backupdir / source.name
        if source.exists() and not target.exists():
            shutil.copy2(source, target)

def restore_config(backupdir, agent_was_enabled):
    """Restore nginx/units and the prior Agent boot state. Never leave a dangling enabled symlink to a removed unit."""
    nginx_backup = backupdir / 'nginx.conf'
    require(nginx_backup.is_file(), 'NGINX_BACKUP_MISSING')
    # Disable first, while the newly installed unit file still exists, so systemd can drop its wants symlink.
    if not agent_was_enabled:
        run_optional(['systemctl', 'disable', AGENT_UNIT])
    install_file(nginx_backup, BASE / 'nginx.conf')
    for name in UNITS + (AGENT_UNIT,):
        backup = backupdir / name
        target = UNIT_DIR / name
        if backup.exists():
            install_file(backup, target)
        elif name == AGENT_UNIT and (target.exists() or target.is_symlink()):
            target.unlink()
    run(['systemctl', 'daemon-reload'])
    if not agent_was_enabled:
        require(run_status(['systemctl', 'is-enabled', AGENT_UNIT]).stdout.strip() in ('disabled', 'not-found', 'masked'), 'AGENT_DISABLE_INCOMPLETE')

def activate():
    prepared = P['prepared']
    configured = json.loads((BASE / 'configured-full.json').read_text())
    require(configured.get('ok') is True and configured.get('releaseId') == prepared['releaseId'] and configured.get('publicArchiveSha256') == prepared['publicArchiveSha256'] and configured.get('privateArchiveSha256') == prepared['privateArchiveSha256'], 'CONFIGURATION_NOT_READY')
    host_check()
    release = RELEASES / prepared['releaseId']
    require(release.is_dir(), 'CANDIDATE_RELEASE_MISSING')
    require((BASE / 'nginx-full-candidate.conf').is_file(), 'NGINX_CANDIDATE_MISSING')
    # The candidate installed at activation must be exactly the rendered file that passed `nginx -t` in configure.
    require(configured.get('nginxCandidateSha256') and file_digest(BASE / 'nginx-full-candidate.conf') == configured['nginxCandidateSha256'], 'NGINX_CANDIDATE_CHANGED')
    require('map_hash_bucket_size 256;' in (BASE / 'nginx-full-candidate.conf').read_text(encoding='utf-8'), 'NGINX_MAP_BUCKET_MISSING')
    require((BASE / 'candidate-yfn-workbench-agent.service').is_file(), 'AGENT_UNIT_CANDIDATE_MISSING')
    old = current()
    require(old.name == prepared['previousRelease'], 'CURRENT_RELEASE_CHANGED')
    require(protected_digest() == P['baseline']['protectedSha256'], 'SERVER_CONFIGURATION_CHANGED')
    require(containers() == P['baseline']['containers'], 'EXISTING_CONTAINER_CHANGED')
    require(not port_open(5091), 'AGENT_PORT_ALREADY_LISTENING')
    require(not port_open(5174), 'INTERNAL_PORT_ALREADY_LISTENING')
    require(service_fields(AGENT_UNIT).get('ActiveState') != 'active', 'AGENT_SERVICE_ALREADY_ACTIVE')
    require(run_status(['pgrep', '-f', 'agent/src/main.mjs']).returncode != 0, 'AGENT_PROCESS_ALREADY_RUNNING')
    require(not (BASE / 'current.next').exists() and not (BASE / 'current.next').is_symlink(), 'CURRENT_NEXT_EXISTS')
    backupdir = BASE / 'shared/backups' / prepared['releaseId']
    backupdir.mkdir(parents=True, exist_ok=True, mode=0o700)
    backup_config(backupdir)
    agent_was_enabled = P['baseline'].get('agentEnabled') == 'enabled'
    require(not agent_was_enabled, 'AGENT_WAS_ENABLED_BEFORE_ACTIVATION')
    try:
        run(['systemctl', 'stop', 'yfn-workbench-web.service'])
        run(['systemctl', 'stop', 'yfn-workbench-api.service'])
        switch(release)
        install_file(BASE / 'nginx-full-candidate.conf', BASE / 'nginx.conf')
        install_file(BASE / 'candidate-yfn-workbench-agent.service', UNIT_DIR / AGENT_UNIT)
        run(['systemctl', 'daemon-reload'])
        run(['systemctl', 'enable', AGENT_UNIT])
        run(['systemctl', 'start', 'yfn-workbench-api.service'])
        require(wait_api(), 'NEW_API_NOT_HEALTHY')
        run(['systemctl', 'start', AGENT_UNIT])
        require(wait_agent(), 'NEW_AGENT_NOT_HEALTHY')
        run(['systemctl', 'start', 'yfn-workbench-web.service'])
        require(wait_web(), 'NEW_WEB_NOT_HEALTHY')
        run(['systemctl', 'enable', 'yfn-workbench-api.service', 'yfn-workbench-web.service'])
        return {
            'ok': True,
            'releaseId': release.name,
            'previousRelease': old.name,
            'apiHealthy': True,
            'agentHealthy': True,
            'webHealthy': True,
            'services': {name: service_fields(name) for name in UNITS + (AGENT_UNIT,)},
            'agentEnabled': run(['systemctl', 'is-enabled', AGENT_UNIT]) == 'enabled',
            'backupDir': str(backupdir),
            'activeRelease': current().name,
            'dataServicesTouched': False,
        }
    except Exception as caught:
        code = str(caught) if isinstance(caught, RuntimeError) and re.fullmatch('[A-Z0-9_]+', str(caught)) else 'ACTIVATION_FAILED'
        for name in ('yfn-workbench-web.service', AGENT_UNIT, 'yfn-workbench-api.service'):
            run_optional(['systemctl', 'stop', name])
        rollback_error = None
        next_link = BASE / 'current.next'
        if next_link.exists() or next_link.is_symlink():
            try:
                next_link.unlink()
            except FileNotFoundError:
                pass
        try:
            if current().name != old.name:
                switch(old)
            restore_config(backupdir, agent_was_enabled)
            run(['systemctl', 'start', 'yfn-workbench-api.service'])
            api_recovered = wait_api()
            run(['systemctl', 'start', 'yfn-workbench-web.service'])
            web_recovered = run_status(['systemctl', 'is-active', 'yfn-workbench-web.service']).stdout.strip() == 'active'
        except Exception as rollback_caught:
            api_recovered = False
            web_recovered = False
            rollback_error = str(rollback_caught) if isinstance(rollback_caught, RuntimeError) and re.fullmatch('[A-Z0-9_]+', str(rollback_caught)) else 'ROLLBACK_FAILED'
        return {
            'ok': False,
            'error': code,
            'releaseId': release.name,
            'rolledBackTo': old.name,
            'rollbackError': rollback_error,
            'rollbackApiHealthy': api_recovered,
            'rollbackWebHealthy': web_recovered,
            'rollbackAgentDisabled': agent_was_enabled or run_status(['systemctl', 'is-enabled', AGENT_UNIT]).stdout.strip() in ('disabled', 'not-found', 'masked'),
            'activeRelease': current().name,
            'newAgentStopped': True,
            'backupDir': str(backupdir),
        }

def verify():
    prepared = P['prepared']
    checks = []
    http_results = []
    responses = {}
    def check(name, ok):
        checks.append({'name': name, 'ok': bool(ok)})
    def expect(name, port, path, wanted, headers=None):
        status, body = http(port, path, headers)
        http_results.append({'name': name, 'port': port, 'status': status})
        check(name, status == wanted)
        return body
    release = current()
    runtime = json.loads((PRIVATE / 'agent/runtime.json').read_text(encoding='utf-8-sig'))
    key = runtime['internalKey']
    host = {'Host': '42.194.143.38:18080'}
    check('current-release', release.name == prepared['releaseId'])
    check('previous-release-retained', (RELEASES / prepared['previousRelease']).is_dir())
    check('server-private-configs-unchanged', protected_digest() == P['baseline']['protectedSha256'])
    check('existing-data-services-not-restarted', containers() == P['baseline']['containers'])
    services = {name: service_fields(name) for name in UNITS + (AGENT_UNIT,)}
    for name in UNITS + (AGENT_UNIT,):
        check(name + '-active', services[name].get('ActiveState') == 'active')
    check('agent-enabled-at-boot', run_status(['systemctl', 'is-enabled', AGENT_UNIT]).stdout.strip() == 'enabled')
    check('current-nginx-config-valid', run_status([shutil.which('nginx') or '/usr/sbin/nginx', '-t', '-c', str(BASE / 'nginx.conf')], timeout=30).returncode == 0)
    check('admin-login-preserved', file_digest(PRIVATE / 'admin-login.json') == prepared['adminLoginSha256'])
    check('admin-login-mode', stat.S_IMODE((PRIVATE / 'admin-login.json').stat().st_mode) == 0o600)
    check('admin-login-owner', (PRIVATE / 'admin-login.json').stat().st_uid == pwd.getpwnam('yfn-workbench').pw_uid and (PRIVATE / 'admin-login.json').stat().st_gid == pwd.getpwnam('yfn-workbench').pw_gid)
    check('agent-runtime-preserved', file_digest(PRIVATE / 'agent/runtime.json') == prepared['runtimeSha256'])
    check('agent-runtime-origins', runtime.get('allowedOrigins') == prepared['allowedOrigins'])
    check('agent-config-mode', stat.S_IMODE((PRIVATE / 'agent').stat().st_mode) == 0o700 and stat.S_IMODE((PRIVATE / 'agent/runtime.json').stat().st_mode) == 0o600 and stat.S_IMODE((PRIVATE / 'agent/models.json').stat().st_mode) == 0o600)
    check('agent-config-owner', (PRIVATE / 'agent').stat().st_uid == pwd.getpwnam('yfn-workbench').pw_uid and (PRIVATE / 'agent/runtime.json').stat().st_uid == pwd.getpwnam('yfn-workbench').pw_uid and (PRIVATE / 'agent/models.json').stat().st_uid == pwd.getpwnam('yfn-workbench').pw_uid)
    check('agent-dependencies-present', (release / 'agent/node_modules').is_dir() and file_digest(release / 'agent/package-lock.json') == prepared['agentLockSha256'])
    check('private-include-modes', stat.S_IMODE((PRIVATE_INCLUDE / 'agent-key.conf').stat().st_mode) == 0o600 and stat.S_IMODE((PRIVATE_INCLUDE / 'internal-gate.conf').stat().st_mode) == 0o600)
    check('private-include-owner', (PRIVATE_INCLUDE / 'agent-key.conf').stat().st_uid == 0 and (PRIVATE_INCLUDE / 'agent-key.conf').stat().st_gid == 0 and (PRIVATE_INCLUDE / 'internal-gate.conf').stat().st_uid == 0)
    check('running-api-artifact', file_digest(release / 'backend/Yfn.Workbench.Api.dll') == prepared['apiSha256'])
    check('running-web-index', file_digest(release / 'frontend/index.html') == prepared['indexSha256'])
    api_pid = services['yfn-workbench-api.service'].get('MainPID', '0')
    agent_pid = services[AGENT_UNIT].get('MainPID', '0')
    check('api-process-path', api_pid.isdigit() and api_pid != '0' and os.path.realpath('/proc/' + api_pid + '/cwd') == str(release / 'backend'))
    check('agent-process-path', agent_pid.isdigit() and agent_pid != '0' and os.path.realpath('/proc/' + agent_pid + '/cwd') == str(release / 'agent'))
    home = expect('public-index', 18080, '/', 200, host)
    check('public-index-current', digest(home) == prepared['indexSha256'])
    login = expect('public-login-shell', 18080, '/login', 200, host)
    check('public-login-current', digest(login) == prepared['indexSha256'])
    assets = re.findall(rb'(?:src|href)="(/assets/[^"]+)"', home)
    asset = assets[0].decode() if assets else None
    if asset:
        body = expect('public-entry-asset', 18080, asset, 200, host)
        check('public-entry-asset-current', digest(body) == digest((release / 'frontend' / asset.lstrip('/')).read_bytes()))
    else:
        check('public-entry-asset-current', False)
    session = expect('public-session-anonymous', 18080, '/api/auth/session', 200, host)
    try:
        value = json.loads(session)
        check('public-session-configured', value.get('configured') is True and value.get('authenticated') is False)
    except Exception:
        check('public-session-configured', False)
    expect('public-api-anonymous', 18080, '/api/sales/options', 401, host)
    expect('public-health-anonymous', 18080, '/api/health', 401, host)
    expect('public-agent-anonymous', 18080, '/api/agent/health', 401, host)
    expect('public-service-key-bypass-denied', 18080, '/api/sales/options', 401, {**host, 'X-Yfn-Internal-Service': 'agent', 'X-Yfn-Service-Key': key, 'X-Yfn-Local-Key': key})
    expect('public-agent-key-bypass-denied', 18080, '/api/agent/health', 401, {**host, 'X-Yfn-Agent-Key': key, 'X-Yfn-Service-Key': key})
    expect('public-private-path-denied', 18080, '/private/ai-models.json', 404, host)
    expect('public-backend-path-denied', 18080, '/backend/Yfn.Workbench.Api.dll', 404, host)
    expect('public-deploy-path-denied', 18080, '/deploy/nginx-full.conf', 404, host)
    internal = {'X-Yfn-Service-Key': key}
    expect('internal-health', 5174, '/api/health', 200, internal)
    modules = expect('internal-modules', 5174, '/api/modules', 200, internal)
    try:
        responses['modules'] = json.loads(modules) if modules else None
    except Exception:
        responses['modules'] = None
        check('internal-modules-json', False)
    expect('internal-wrong-key-denied', 5174, '/api/health', 401, {'X-Yfn-Service-Key': 'x' * 64})
    expect('internal-auth-denied', 5174, '/api/auth/session', 404, internal)
    expect('internal-agent-denied', 5174, '/api/agent/health', 404, internal)
    agent_headers = {'X-Yfn-Agent-Key': key}
    agent_health = expect('agent-health-direct', 5091, '/api/agent/health', 200, agent_headers)
    try:
        check('agent-health-shape', json.loads(agent_health).get('status') == 'ok')
    except Exception:
        check('agent-health-shape', False)
    methods_body = expect('agent-method-catalog', 5091, '/api/agent/analysis/methods', 200, agent_headers)
    try:
        methods = json.loads(methods_body).get('methods', [])
        ids = {method.get('id') for method in methods}
        check('agent-method-catalog-four', len(methods) == 4 and ids == {'daily-overview', 'asin-diagnosis', 'asin-ads', 'asin-growth'})
        responses['methodIds'] = sorted(ids)
    except Exception:
        check('agent-method-catalog-four', False)
    sessions_body = expect('agent-sessions-list', 5091, '/api/agent/sessions', 200, agent_headers)
    try:
        sessions = json.loads(sessions_body).get('sessions', [])
        if sessions:
            detail = expect('agent-session-detail', 5091, '/api/agent/sessions/' + sessions[0]['id'], 200, agent_headers)
            check('agent-session-usage-readable', 'usage' in json.loads(detail))
        else:
            check('agent-session-usage-readable', True)
        responses['carriedSessions'] = len(sessions)
    except Exception:
        check('agent-session-usage-readable', False)
    expect('agent-wrong-origin-denied', 5091, '/api/agent/health', 403, {**agent_headers, 'Origin': 'http://evil.invalid'})
    expect('agent-missing-key-denied', 5091, '/api/agent/health', 401, {})
    sockets = run(['ss', '-H', '-lnt'], timeout=30)
    check('api-loopback-only', '127.0.0.1:5080' in sockets and '0.0.0.0:5080' not in sockets and '[::]:5080' not in sockets)
    check('public-http-listening', '0.0.0.0:18080' in sockets or '*:18080' in sockets)
    check('agent-loopback-only', '127.0.0.1:5091' in sockets and '0.0.0.0:5091' not in sockets and '[::]:5091' not in sockets)
    check('internal-loopback-only', '127.0.0.1:5174' in sockets and '0.0.0.0:5174' not in sockets and '[::]:5174' not in sockets)
    return {
        'ok': all(item['ok'] for item in checks),
        'releaseId': release.name,
        'activeRelease': current().name,
        'checks': checks,
        'http': http_results,
        'responses': responses,
        'services': services,
        'modelCalls': 0,
        'collectionDispatches': 0,
        'configurationWrites': 0,
        'browserChecked': False,
        'publicLoginUserTested': False,
        'tls': False,
        'publicHttp': True,
        'note': 'No TLS, no public user-login test and no real model/business call were performed. Browser localStorage cannot be migrated.',
    }

def main():
    expected = host_check()
    mode = P['mode']
    if mode == 'preflight':
        result = preflight()
    elif mode == 'configure':
        result = configure()
    elif mode == 'activate':
        result = activate()
    elif mode == 'verify':
        result = verify()
    else:
        raise RuntimeError('UNKNOWN_FULL_RELEASE_MODE')
    require(result.get('machineFingerprint', expected) == expected, 'HOST_IDENTITY_CHANGED')
    print(json.dumps(result))

try:
    main()
except Exception as error:
    code = str(error) if isinstance(error, RuntimeError) and re.fullmatch('[A-Z0-9_]+', str(error)) else 'FULL_RELEASE_REMOTE_FAILED_DETAILS_REDACTED_CHECK_STATE'
    print(code, file=sys.stderr)
    sys.exit(1)
