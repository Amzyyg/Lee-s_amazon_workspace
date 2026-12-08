# Server-side half of the combined update. Executed only through run.cjs `h.python` (sudo -n python3 - on stdin),
# one mode per explicit command. Every mode is stateful and strictly guarded: host identity, deployment owner, the
# current release, the protected configuration digest and the existing service/container identities are all re-checked
# before anything is written, and every result is one JSON object of bounded, secret-free facts.
import datetime
import hashlib
import json
import os
import pathlib
import pwd
import re
import shutil
import subprocess
import sys
import tarfile
import time
import urllib.error
import urllib.request

P = json.loads(__COMBINED_PAYLOAD__)

BASE = pathlib.Path('/opt/yfn-workbench')
PRIVATE = BASE / 'shared/private/api'
WEB_PRIVATE = BASE / 'shared/private/web'
AGENT_PRIVATE = BASE / 'shared/private/agent'
RELEASES = BASE / 'releases'
INCOMING = BASE / 'incoming'
DEPLOY_OWNER = BASE / 'deployment-owner.json'
NODE = pathlib.Path('/opt/yfn-node/current/bin/node')

API_UNIT = 'yfn-workbench-api.service'
WEB_UNIT = 'yfn-workbench-web.service'
AGENT_UNIT = 'yfn-workbench-agent.service'
UNITS = (API_UNIT, WEB_UNIT, AGENT_UNIT)
DATA_CONTAINERS = ('yfn-postgres', 'yfn-qinglong', 'yfn-redis')

NGINX = 'http://127.0.0.1:18080'
# The deployed gateway rejects any request whose Host is not the public authority (`if ($host != ...) return 444`), so a
# loopback call to it must carry that exact Host. It is a local constant and is never derived from a caller or a header.
GATEWAY_HOST = '42.194.143.38:18080'
API = 'http://127.0.0.1:5080'
AGENT = 'http://127.0.0.1:5091'

QL_CONTAINER = 'yfn-qinglong'
QL_SCRIPTS = '/ql/data/scripts/yfn_new'
QL_PRIVATE = '/ql/data/yfn-new-private'
QL_PYTHON = QL_PRIVATE + '/venv/bin/python'
COLLECTOR_SCRIPTS = ('keyword_monitoring.py', 'market_traffic.py')
COLLECTOR_PROTECTED = ('yfn_keyword_monitoring.py', 'yfn_market_traffic.py',
                       'keyword_monitoring_runtime.json', 'market_traffic_runtime.json')
# Only these two Accept-header edits are authorized; any other difference in a collector stops the step.
MAX_ACCEPT_CHANGED_LINES = 8

DEFAULT_RUN_LIMITS = {'maxBusinessReads': 60, 'maxModelSteps': 32, 'timeoutSeconds': 600}
AGENT_METHOD_COUNT = 4
AGENT_ENTRY_FILES = ('src/main.mjs', 'src/server.mjs', 'src/settings.mjs', 'package.json')

PROTECTED_REQUIRED = (
    PRIVATE / 'backend.local.json',
    PRIVATE / 'ai-models.json',
    PRIVATE / 'translation-sync.json',
    PRIVATE / 'admin-login.json',
    PRIVATE / 'agent/runtime.json',
    PRIVATE / 'agent/models.json',
    WEB_PRIVATE / 'api-key.conf',
    BASE / 'nginx.conf',
    pathlib.Path('/etc/systemd/system') / API_UNIT,
    pathlib.Path('/etc/systemd/system') / WEB_UNIT,
    pathlib.Path('/etc/systemd/system') / AGENT_UNIT,
)
PROTECTED_OPTIONAL = (
    WEB_PRIVATE / 'htpasswd',
    AGENT_PRIVATE / 'agent-key.conf',
)
ARCHIVE_NAME = re.compile(r'(backend|frontend|agent)/[A-Za-z0-9_./-]+\Z')


def require(ok, code):
    if not ok:
        raise RuntimeError(code)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def sh(args, timeout=120, stdin=None, code='REMOTE_COMMAND_FAILED', check=True, env=None):
    try:
        done = subprocess.run(args, input=stdin, capture_output=True, text=True, timeout=timeout, env=env)
    except subprocess.TimeoutExpired:
        raise RuntimeError(code + '_TIMEOUT')
    if check and done.returncode != 0:
        raise RuntimeError(code)
    return done


def run(args, timeout=120, stdin=None, code='REMOTE_COMMAND_FAILED'):
    return sh(args, timeout=timeout, stdin=stdin, code=code).stdout.strip()


def http(url, body=None, headers=None, timeout=60):
    """One bounded loopback request. Network failures return (None, b'') instead of a traceback.

    Only the local gateway needs the public authority: that fixed Host is added for gateway URLs and for nothing else, so
    the API and Agent keep their own loopback Host. A caller-supplied Host is dropped, so no caller can pick the origin.
    """
    data = None if body is None else json.dumps(body).encode()
    supplied = {name: value for name, value in (headers or {}).items() if name.lower() != 'host'}
    request = urllib.request.Request(url, data=data, headers=supplied,
                                     method='GET' if data is None else 'POST')
    if isinstance(url, str) and url.startswith(NGINX + '/'):
        request.add_header('Host', GATEWAY_HOST)
    if data is not None:
        request.add_header('Content-Type', 'application/json')
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        return error.code, error.read()
    except Exception:
        return None, b''


def http_json(url, body=None, headers=None, timeout=60):
    status, raw = http(url, body, headers, timeout)
    if status != 200:
        return status, None
    try:
        return status, json.loads(raw)
    except Exception:
        return status, None


def current():
    release = (BASE / 'current').resolve(strict=True)
    require(release.parent == RELEASES, 'CURRENT_PATH_UNEXPECTED')
    require((release / 'private').resolve() == PRIVATE, 'PRIVATE_LINK_UNEXPECTED')
    return release


def host_fingerprint():
    return digest(pathlib.Path('/etc/machine-id').read_bytes())


def protected():
    """One digest over every file this deployment must never rewrite, plus the presence counts."""
    parts = []
    files = 0
    for path in PROTECTED_REQUIRED:
        require(path.is_file() and not path.is_symlink(), 'PROTECTED_CONFIGURATION_MISSING')
        parts.append(str(path).encode() + b'\0' + path.read_bytes())
        files += 1
    optional = 0
    for path in PROTECTED_OPTIONAL:
        require(not path.is_symlink(), 'PROTECTED_CONFIGURATION_LINK')
        state = b'absent'
        if path.exists():
            require(path.is_file(), 'PROTECTED_CONFIGURATION_NOT_FILE')
            state = path.read_bytes()
            optional += 1
        parts.append(str(path).encode() + b'\0' + state)
    return {'sha256': digest(b'\0'.join(parts)), 'files': files, 'optionalPresent': optional}


def secrets():
    """Secret values read from the server's own configuration in memory. Only the boolean hit is ever reported."""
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

    for path in (PRIVATE / 'backend.local.json', PRIVATE / 'ai-models.json', PRIVATE / 'translation-sync.json',
                 PRIVATE / 'agent/runtime.json'):
        if path.is_file():
            try:
                collect(json.loads(path.read_text(encoding='utf-8-sig')))
            except Exception:
                pass
    config_path = PRIVATE / 'backend.local.json'
    if config_path.is_file():
        try:
            config = json.loads(config_path.read_text(encoding='utf-8-sig'))
            for value in (config.get('ConnectionStrings') or {}).values():
                match = re.search(r'Password=([^;]+)', value or '', re.I)
                if match:
                    values.add(match.group(1))
            match = re.search(r'password=([^,]+)', ((config.get('Cache') or {}).get('Redis') or {}).get('Connection', ''), re.I)
            if match:
                values.add(match.group(1))
        except Exception:
            pass
    for path in (WEB_PRIVATE / 'api-key.conf', AGENT_PRIVATE / 'agent-key.conf'):
        if path.is_file():
            match = re.search(r'"([^"]{8,})"', path.read_text(encoding='utf-8-sig', errors='replace'))
            if match:
                values.add(match.group(1))
    return [value.encode() for value in values if len(value) >= 8]


def service_fields(name):
    raw = run(['systemctl', 'show', name, '--property=ActiveState,MainPID,ExecMainStartTimestamp', '--no-pager'],
              code='SERVICE_STATE_UNREADABLE')
    fields = {}
    for line in raw.splitlines():
        key, _, value = line.partition('=')
        fields[key] = value
    return fields


def services():
    return {name: service_fields(name) for name in UNITS}


def containers():
    result = []
    for name in DATA_CONTAINERS:
        state = json.loads(run(['docker', 'inspect', '--format', '{{json .State}}', name], code='CONTAINER_STATE_UNREADABLE'))
        identifier = json.loads(run(['docker', 'inspect', '--format', '{{json .Id}}', name], code='CONTAINER_STATE_UNREADABLE'))
        require(state.get('Running') is True, 'EXISTING_CONTAINER_NOT_RUNNING')
        result.append({'name': name, 'id': identifier[:12], 'startedAt': state.get('StartedAt')})
    return result


def api_health():
    status, value = http_json(API + '/api/health', timeout=5)
    if status != 200 or not isinstance(value, dict):
        return None
    return {'status': value.get('status'), 'mode': value.get('mode')}


def api_healthy():
    value = api_health()
    return bool(value and value['status'] == 'ok' and value['mode'] == 'server-preview')


def api_healthy_wait(attempts=25):
    for _ in range(attempts):
        if api_healthy():
            return True
        time.sleep(1)
    return False


def agent_key():
    runtime = json.loads((PRIVATE / 'agent/runtime.json').read_text(encoding='utf-8-sig'))
    key = runtime.get('internalKey')
    require(isinstance(key, str) and len(key) >= 32, 'AGENT_RUNTIME_KEY_UNREADABLE')
    return key


def agent_call(path, agent_token, body=None, timeout=30):
    return http(AGENT + path, body, {'x-yfn-agent-key': agent_token}, timeout)


def agent_healthy(agent_token):
    status, value = http_json_agent('/api/agent/health', agent_token)
    return bool(status == 200 and isinstance(value, dict) and value.get('status') == 'ok')


def http_json_agent(path, agent_token, body=None, timeout=30):
    status, raw = agent_call(path, agent_token, body, timeout)
    if status != 200:
        return status, None
    try:
        return status, json.loads(raw)
    except Exception:
        return status, None


def agent_healthy_wait(agent_token, attempts=25):
    for _ in range(attempts):
        if agent_healthy(agent_token):
            return True
        time.sleep(1)
    return False


RUN_LIMIT_FIELDS = {'maxBusinessReads': (1, 10000), 'maxModelSteps': (1, 1000), 'timeoutSeconds': (1, 86400)}
def settings_summary(settings):
    """Effective limits, their source, channel/model counts and revision. Never a key, URL or channel name.

    The previously deployed Agent has no runLimits in its settings response at all, so an absent key means the built-in
    defaults and is labelled as the legacy shape. An explicit object is validated as a whole: three known integer-or-null
    fields, nothing else. An explicit all-null object stays all-null (limits disabled) and is never turned into defaults.
    """
    require(isinstance(settings, dict), 'AGENT_SETTINGS_UNREADABLE')
    if 'runLimits' not in settings:
        effective, source = dict(DEFAULT_RUN_LIMITS), 'legacyDefaults'
    else:
        limits = settings['runLimits']
        require(isinstance(limits, dict) and not isinstance(limits, bool), 'AGENT_SETTINGS_RUN_LIMITS_INVALID')
        require(set(limits) == set(RUN_LIMIT_FIELDS), 'AGENT_SETTINGS_RUN_LIMITS_INVALID')
        effective = {}
        for field, (minimum, maximum) in RUN_LIMIT_FIELDS.items():
            value = limits[field]
            if value is None:
                effective[field] = None
                continue
            require(isinstance(value, int) and not isinstance(value, bool) and minimum <= value <= maximum,
                    'AGENT_SETTINGS_RUN_LIMITS_INVALID')
            effective[field] = value
        source = 'explicit'
    channels = settings.get('channels') or []
    models = sum(len(channel.get('models') or []) for channel in channels)
    return {'runLimits': effective, 'runLimitsSource': source,
            'revision': settings.get('revision'), 'channels': len(channels), 'models': models}


def sessions_summary(payload):
    """Metadata only: counts and error codes. Session text, titles and messages are never read out."""
    require(isinstance(payload, dict) and isinstance(payload.get('sessions'), list), 'AGENT_SESSIONS_UNREADABLE')
    rows = payload['sessions']
    running = 0
    stale = 0
    codes = set()
    for row in rows:
        state = row.get('state')
        if state == 'running':
            running += 1
        error = row.get('lastError')
        code = error.get('code') if isinstance(error, dict) else None
        if isinstance(code, str) and re.fullmatch(r'[A-Za-z0-9_-]{1,40}', code):
            codes.add(code)
            if code == 'interrupted' and state != 'running':
                stale += 1
    return {'total': len(rows), 'running': running, 'interruptedView': stale, 'lastErrorCodes': sorted(codes)}


CONTAINER_INSPECT = r'''import hashlib, json, pathlib, sqlite3
SCRIPTS = pathlib.Path('/ql/data/scripts/yfn_new')
PRIVATE = pathlib.Path('/ql/data/yfn-new-private')
DB = pathlib.Path('/ql/data/db/database.sqlite')
WATCHED = ('keyword_monitoring.py', 'market_traffic.py', 'yfn_keyword_monitoring.py', 'yfn_market_traffic.py')
RUNTIME = ('keyword_monitoring_runtime.json', 'market_traffic_runtime.json')
PROTECTED = ('yfn_keyword_monitoring.py', 'yfn_market_traffic.py') + RUNTIME
def describe(name):
    path = SCRIPTS / name
    if not path.exists():
        return {'exists': False, 'symlink': path.is_symlink()}
    stat = path.lstat()
    entry = {'exists': True, 'symlink': path.is_symlink(), 'bytes': stat.st_size,
             'uid': stat.st_uid, 'gid': stat.st_gid, 'mode': stat.st_mode & 0o777}
    if path.is_file() and not path.is_symlink():
        data = path.read_bytes()
        entry['sha256'] = hashlib.sha256(data).hexdigest()
        if name in ('keyword_monitoring.py', 'market_traffic.py'):
            lines = data.decode('utf-8-sig', 'replace').splitlines()
            entry['acceptLines'] = [{'line': index, 'text': line.strip()[:160]}
                                    for index, line in enumerate(lines, 1) if 'Accept' in line][:12]
    return entry
scripts = {name: describe(name) for name in WATCHED + RUNTIME}
watched = set(WATCHED)
processes = []
for entry in pathlib.Path('/proc').iterdir():
    if not entry.name.isdigit():
        continue
    try:
        args = [part for part in (entry / 'cmdline').read_bytes().split(b'\0') if part]
    except (FileNotFoundError, PermissionError, ProcessLookupError):
        continue
    if any(pathlib.Path(part.decode('utf-8', 'replace')).name in watched for part in args):
        processes.append(int(entry.name))
tasks = []
sqlite_state = {'path': str(DB), 'exists': DB.exists()}
if DB.exists():
    sqlite_state['bytes'] = DB.stat().st_size
    connection = sqlite3.connect('file:' + str(DB) + '?mode=ro', uri=True, timeout=10)
    try:
        tables = [row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")]
        sqlite_state['tables'] = len(tables)
        def table(name):
            return next((item for item in tables if item.lower() == name.lower()), None)
        crontabs = table('Crontabs')
        instances = table('RunningInstances')
        sqlite_state['crontabTable'] = bool(crontabs)
        sqlite_state['instanceTable'] = bool(instances)
        if crontabs:
            columns = [row[1] for row in connection.execute('PRAGMA table_info("%s")' % crontabs)]
            sqlite_state['crontabColumns'] = columns
            command = next((item for item in columns if item.lower() in ('command', 'cmd')), None)
            schedule = next((item for item in columns if item.lower() == 'schedule'), None)
            disabled = next((item for item in columns if item.lower() in ('isdisabled', 'is_disabled', 'disabled')), None)
            multiple = next((item for item in columns if item.lower() in ('allow_multiple_instances', 'allowmultipleinstances')), None)
            identifier = next((item for item in columns if item.lower() in ('id', 'cron_id', 'cronid')), None)
            if command and identifier:
                wanted = [name for name in (identifier, command, schedule, disabled, multiple) if name]
                statement = ('SELECT %s FROM "%s" WHERE "%s" LIKE ? OR "%s" LIKE ? ORDER BY "%s" LIMIT 20'
                             % (', '.join('"%s"' % name for name in wanted), crontabs, command, command, identifier))
                for row in connection.execute(statement, ('yfn_new/yfn_keyword_monitoring.py%',
                                                          'yfn_new/yfn_market_traffic.py%')):
                    values = dict(zip(wanted, row))
                    record = {'id': values.get(identifier), 'command': values.get(command)}
                    if schedule:
                        record['schedule'] = values.get(schedule)
                    if disabled:
                        record['disabled'] = values.get(disabled)
                    if multiple:
                        record['allowMultiple'] = values.get(multiple)
                    record['instances'] = None
                    record['unfinished'] = None
                    tasks.append(record)
        if instances and tasks:
            columns = [row[1] for row in connection.execute('PRAGMA table_info("%s")' % instances)]
            sqlite_state['instanceColumns'] = columns
            cron = next((item for item in columns if item.lower() in ('cron_id', 'cronid')), None)
            finished = next((item for item in columns if item.lower() in
                             ('finished_at', 'finishedat', 'end_time', 'endtime', 'stopped_at', 'stoppedat')), None)
            sqlite_state['finishedColumn'] = finished
            if cron and finished:
                for record in tasks:
                    total = connection.execute('SELECT count(*) FROM "%s" WHERE "%s"=?' % (instances, cron),
                                               (record['id'],)).fetchone()[0]
                    open_rows = connection.execute(
                        'SELECT count(*) FROM "%s" WHERE "%s"=? AND ("%s" IS NULL OR "%s"=\'\')'
                        % (instances, cron, finished, finished), (record['id'],)).fetchone()[0]
                    record['instances'] = total
                    record['unfinished'] = open_rows
    finally:
        connection.close()
print(json.dumps({'scripts': scripts,
                  'protected': {name: scripts[name] for name in PROTECTED},
                  'processes': sorted(processes)[:20],
                  'tasks': tasks,
                  'sqlite': sqlite_state}))
'''

CONTAINER_COLLECTOR = r'''import base64, difflib, hashlib, json, os, pathlib, sqlite3, sys
SCRIPTS = pathlib.Path('/ql/data/scripts/yfn_new')
PRIVATE = pathlib.Path('/ql/data/yfn-new-private')
DB = pathlib.Path('/ql/data/db/database.sqlite')
P = json.loads(__COLLECTOR_PAYLOAD__)
PROTECTED = ('yfn_keyword_monitoring.py', 'yfn_market_traffic.py', 'keyword_monitoring_runtime.json', 'market_traffic_runtime.json')
WATCHED = ('keyword_monitoring.py', 'market_traffic.py') + PROTECTED
MAX_CHANGED = __MAX_CHANGED__
def digest(data):
    return hashlib.sha256(data).hexdigest()
def fail(code):
    raise RuntimeError(code)
def require(ok, code):
    if not ok:
        fail(code)
def state(name):
    path = SCRIPTS / name
    require(path.exists(), 'COLLECTOR_SCRIPT_MISSING')
    require(not path.is_symlink(), 'COLLECTOR_SCRIPT_IS_LINK')
    info = path.lstat()
    return {'path': path, 'bytes': info.st_size, 'uid': info.st_uid, 'gid': info.st_gid, 'mode': info.st_mode & 0o777}
def snapshot():
    result = {}
    for name in WATCHED:
        path = SCRIPTS / name
        require(path.exists() and not path.is_symlink(), 'COLLECTOR_PROTECTED_MISSING')
        info = path.lstat()
        result[name] = {'sha256': digest(path.read_bytes()), 'bytes': info.st_size,
                        'uid': info.st_uid, 'gid': info.st_gid, 'mode': info.st_mode & 0o777}
    return result
def processes():
    found = []
    watched = set(WATCHED)
    for entry in pathlib.Path('/proc').iterdir():
        if not entry.name.isdigit():
            continue
        try:
            args = [part for part in (entry / 'cmdline').read_bytes().split(b'\0') if part]
        except (FileNotFoundError, PermissionError, ProcessLookupError):
            continue
        if any(pathlib.Path(part.decode('utf-8', 'replace')).name in watched for part in args):
            found.append(int(entry.name))
    return sorted(found)
def unfinished():
    if not DB.exists():
        fail('COLLECTOR_IDLENESS_UNKNOWN')
    connection = sqlite3.connect('file:' + str(DB) + '?mode=ro', uri=True, timeout=10)
    try:
        tables = [row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")]
        def table(name):
            return next((item for item in tables if item.lower() == name.lower()), None)
        crontabs, instances = table('Crontabs'), table('RunningInstances')
        require(bool(crontabs) and bool(instances), 'COLLECTOR_IDLENESS_UNKNOWN')
        columns = [row[1] for row in connection.execute('PRAGMA table_info("%s")' % crontabs)]
        command = next((item for item in columns if item.lower() in ('command', 'cmd')), None)
        require(bool(command), 'COLLECTOR_IDLENESS_UNKNOWN')
        ids = [row[0] for row in connection.execute('SELECT id FROM "%s" WHERE "%s" LIKE ? OR "%s" LIKE ?'
                                                   % (crontabs, command, command),
                                                   ('yfn_new/yfn_keyword_monitoring.py%',
                                                    'yfn_new/yfn_market_traffic.py%'))]
        columns = [row[1] for row in connection.execute('PRAGMA table_info("%s")' % instances)]
        cron = next((item for item in columns if item.lower() in ('cron_id', 'cronid')), None)
        finished = next((item for item in columns if item.lower() in
                         ('finished_at', 'finishedat', 'end_time', 'endtime', 'stopped_at', 'stoppedat')), None)
        require(bool(cron) and bool(finished), 'COLLECTOR_IDLENESS_UNKNOWN')
        open_rows = 0
        for identifier in ids:
            open_rows += connection.execute(
                'SELECT count(*) FROM "%s" WHERE "%s"=? AND ("%s" IS NULL OR "%s"=\'\')'
                % (instances, cron, finished, finished), (identifier,)).fetchone()[0]
        return {'taskIds': len(ids), 'unfinished': open_rows}
    finally:
        connection.close()
KEYWORD_COMMENTS = ('# Both supported providers were observed requiring BOTH media types: a missing text/event-stream is',
                    '# answered with HTTP 406 (Sorftime) even when the body would have been JSON. The same real decoder',
                    '# below accepts either reply shape, so one Accept header is sent for both providers.')
# The only authorized change: one recognized old Accept literal becomes the exact documented block. Any other difference,
# including another Accept-looking line, is not approved.
OLD_LITERALS = {
    'keyword_monitoring.py': ("'Accept': 'application/json, text/event-stream' if self.provider == 'xydc' else '*/*',",
                              "'Accept': 'application/json, text/event-stream',",
                              "'Accept': '*/*',"),
    'market_traffic.py': ("request.add_header('Accept', 'application/json' if provider_id == 'sorftime-legacy' else 'application/json, text/event-stream')",
                          "request.add_header('Accept', 'application/json, text/event-stream' if provider_id == 'sellersprite' else 'application/json')",
                          "request.add_header('Accept', 'application/json')"),
}
NEW_LITERALS = {
    'keyword_monitoring.py': "'Accept': 'application/json, text/event-stream',",
    'market_traffic.py': "request.add_header('Accept', 'application/json, text/event-stream')",
}
NEW_COMMENTS = {'keyword_monitoring.py': KEYWORD_COMMENTS, 'market_traffic.py': ()}
def expected_candidate(name, old_text):
    """The exact expected candidate built from the deployed bytes, or (None, None) when no known form matches once."""
    lines = old_text.splitlines(keepends=True)
    positions = {}
    for literal in OLD_LITERALS[name]:
        hits = [index for index, line in enumerate(lines) if line.strip() == literal]
        if hits:
            positions[literal] = hits
    unique = [literal for literal, hits in positions.items() if len(hits) == 1]
    if len(unique) != 1:
        return None, None
    literal = unique[0]
    index = positions[literal][0]
    line = lines[index]
    indent = line[:len(line) - len(line.lstrip())]
    ending = '\r\n' if line.endswith('\r\n') else '\n'
    block = [indent + comment + ending for comment in NEW_COMMENTS[name]]
    block.append(indent + NEW_LITERALS[name] + ending)
    return ''.join(lines[:index] + block + lines[index + 1:]), {'line': index + 1, 'old': literal, 'new': NEW_LITERALS[name],
                                                               'comments': len(NEW_COMMENTS[name])}
def bounded_diff(old_text, new_text):
    old_lines = old_text.splitlines(keepends=True)
    new_lines = new_text.splitlines(keepends=True)
    changed = []
    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, old_lines, new_lines, autojunk=False).get_opcodes():
        if tag == 'equal':
            continue
        for index in range(i1, i2):
            changed.append({'side': 'old', 'line': index + 1, 'text': old_lines[index].strip()[:160]})
        for index in range(j1, j2):
            changed.append({'side': 'new', 'line': index + 1, 'text': new_lines[index].strip()[:160]})
    return changed[:MAX_CHANGED]
def approved_delta(name, old_text, new_text):
    expected, evidence = expected_candidate(name, old_text)
    if expected is not None and expected == new_text:
        return True, evidence
    return False, bounded_diff(old_text, new_text)
def write_atomic(target, data, info):
    stage = target.with_name('.' + target.name + '.combined-' + P['suffix'] + '.stage')
    descriptor = os.open(str(stage), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(descriptor, 'wb') as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.chmod(stage, info['mode'])
        os.chown(stage, info['uid'], info['gid'])
        require(digest(stage.read_bytes()) == digest(data), 'COLLECTOR_STAGE_MISMATCH')
        os.replace(stage, target)
    finally:
        if stage.exists():
            stage.unlink()
def main():
    before = snapshot()
    for name, expected in P['expectedProtected'].items():
        require(before[name] == expected, 'COLLECTOR_PROTECTED_CHANGED')
    running = processes()
    require(not running, 'COLLECTOR_PROCESS_RUNNING')
    busy = unfinished()
    require(busy['unfinished'] == 0, 'COLLECTOR_TASK_UNFINISHED')
    plan = []
    rejected = []
    for name in P['candidates']:
        candidate = P['candidates'][name]
        expected_old = P['expectedScripts'][name]
        info = state(name)
        current_bytes = info['path'].read_bytes()
        current_sha = digest(current_bytes)
        require(current_sha == expected_old['sha256'], 'COLLECTOR_CHANGED_SINCE_PREFLIGHT')
        require(info['bytes'] == expected_old['bytes'], 'COLLECTOR_CHANGED_SINCE_PREFLIGHT')
        data = base64.b64decode(candidate['base64'])
        require(digest(data) == candidate['sha256'], 'COLLECTOR_CANDIDATE_CORRUPT')
        compile(data.decode('utf-8-sig'), str(info['path']), 'exec')
        if current_sha == candidate['sha256']:
            plan.append({'name': name, 'state': 'unchanged', 'beforeSha256': current_sha,
                         'afterSha256': current_sha, 'bytes': info['bytes'], 'changed': []})
            continue
        approved, changed = approved_delta(name, current_bytes.decode('utf-8-sig'), data.decode('utf-8-sig'))
        if not approved:
            rejected.append({'name': name, 'beforeSha256': current_sha, 'candidateSha256': candidate['sha256'],
                             'changed': changed})
            continue
        plan.append({'name': name, 'state': 'pending', 'beforeSha256': current_sha,
                     'afterSha256': candidate['sha256'], 'bytes': len(data), 'changed': changed,
                     '_data': data, '_info': info})
    if rejected:
        return {'ok': False, 'code': 'UNAPPROVED_COLLECTOR_DELTA', 'rejected': rejected}
    changed_plan = [item for item in plan if item['state'] == 'pending']
    backup = None
    if changed_plan:
        backup = PRIVATE / P['backup']
        os.mkdir(backup, 0o700)
        for item in changed_plan:
            saved = backup / item['name']
            descriptor = os.open(str(saved), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(descriptor, 'wb') as handle:
                handle.write(item['_info']['path'].read_bytes())
                handle.flush()
                os.fsync(handle.fileno())
            os.chmod(saved, 0o600)
            require(digest(saved.read_bytes()) == item['beforeSha256'], 'COLLECTOR_BACKUP_MISMATCH')
        require(not processes(), 'COLLECTOR_PROCESS_RUNNING')
        require(unfinished()['unfinished'] == 0, 'COLLECTOR_TASK_UNFINISHED')
        again = snapshot()
        for name in PROTECTED:
            require(again[name] == before[name], 'COLLECTOR_PROTECTED_CHANGED')
        for item in changed_plan:
            info = state(item['name'])
            require(digest(info['path'].read_bytes()) == item['beforeSha256'], 'COLLECTOR_CHANGED_BEFORE_REPLACE')
            write_atomic(info['path'], item['_data'], info)
            require(digest(info['path'].read_bytes()) == item['afterSha256'], 'COLLECTOR_READBACK_MISMATCH')
            info_after = state(item['name'])
            require(info_after['uid'] == item['_info']['uid'] and info_after['gid'] == item['_info']['gid']
                    and info_after['mode'] == item['_info']['mode'], 'COLLECTOR_OWNER_CHANGED')
            item['state'] = 'replaced'
            item.pop('_data')
            item.pop('_info')
    after = snapshot()
    for name, info in after.items():
        if name in P['candidates']:
            require(info['sha256'] == (next(item['afterSha256'] for item in plan if item['name'] == name)),
                    'COLLECTOR_FINAL_STATE_MISMATCH')
        else:
            require(info == before[name], 'COLLECTOR_PROTECTED_CHANGED')
    return {'ok': True, 'suffix': P['suffix'], 'backup': None if backup is None else str(backup),
            'files': [{key: value for key, value in item.items() if key in
                       ('name', 'state', 'beforeSha256', 'afterSha256', 'bytes', 'changed')} for item in plan],
            'after': {name: after[name]['sha256'] for name in P['candidates']},
            'idle': {'processes': 0, 'unfinished': busy['unfinished'], 'tasks': busy['taskIds']}}
try:
    outcome = main()
    print(json.dumps(outcome))
    if outcome.get('ok') is not True:
        sys.exit(1)
except Exception as error:
    code = str(error) if isinstance(error, RuntimeError) and re.fullmatch(r'[A-Z0-9_]+', str(error)) else 'COLLECTOR_STEP_FAILED_DETAILS_REDACTED'
    print(json.dumps({'ok': False, 'code': code}))
    sys.exit(1)
'''.replace('__MAX_CHANGED__', str(MAX_ACCEPT_CHANGED_LINES))


def ql_inspect():
    raw = run(['docker', 'exec', '-i', QL_CONTAINER, QL_PYTHON, '-B', '-'], stdin=CONTAINER_INSPECT, timeout=180,
              code='QINGLONG_INSPECTION_FAILED')
    try:
        value = json.loads(raw)
    except Exception:
        raise RuntimeError('QINGLONG_INSPECTION_UNREADABLE')
    require(isinstance(value, dict) and isinstance(value.get('scripts'), dict), 'QINGLONG_INSPECTION_UNREADABLE')
    return value


def ql_scripts_summary(value):
    summary = {}
    for name in COLLECTOR_SCRIPTS + COLLECTOR_PROTECTED:
        entry = value['scripts'].get(name) or {'exists': False}
        summary[name] = entry
    return summary


def disk():
    usage = shutil.disk_usage(BASE)
    return {'totalBytes': usage.total, 'freeBytes': usage.free}


def agent_lock(release):
    lock = release / 'agent/package-lock.json'
    require(lock.is_file(), 'AGENT_LOCK_MISSING')
    return digest(lock.read_bytes())


def node_version():
    require(NODE.is_file(), 'AGENT_NODE_RUNTIME_MISSING')
    return run([str(NODE), '--version'], code='AGENT_NODE_RUNTIME_MISSING')


def preflight():
    expected = P['machineFingerprint']
    require(host_fingerprint() == expected, 'HOST_IDENTITY_CHANGED')
    require(json.loads(DEPLOY_OWNER.read_text())['machineFingerprint'] == expected, 'DEPLOYMENT_OWNER_CHANGED')
    release = current()
    require(release.name == P['expectedCurrent'], 'CURRENT_RELEASE_UNEXPECTED')
    units = services()
    for name in UNITS:
        require(units[name].get('ActiveState') == 'active', 'EXISTING_SERVICE_NOT_ACTIVE')
    health = api_health()
    require(health and health['status'] == 'ok' and health['mode'] == 'server-preview', 'CURRENT_API_NOT_HEALTHY')
    session_status, session = http_json(NGINX + '/api/auth/session', timeout=10)
    require(session_status == 200 and isinstance(session, dict) and session.get('configured') is True,
            'ADMIN_LOGIN_NOT_CONFIGURED')
    anonymous_status, _ = http(NGINX + '/api/sales/options', timeout=10)
    require(anonymous_status == 401, 'ANONYMOUS_API_NOT_GATED')
    protected_state = protected()
    container_state = containers()
    agent_token = agent_key()
    health_status, agent_health_value = http_json_agent('/api/agent/health', agent_token)
    require(health_status == 200 and agent_health_value.get('status') == 'ok', 'CURRENT_AGENT_NOT_HEALTHY')
    settings_status, settings = http_json_agent('/api/agent/settings', agent_token)
    require(settings_status == 200, 'AGENT_SETTINGS_UNREADABLE')
    limits = settings_summary(settings)
    sessions_status, sessions = http_json_agent('/api/agent/sessions', agent_token)
    require(sessions_status == 200, 'AGENT_SESSIONS_UNREADABLE')
    methods_status, methods = http_json_agent('/api/agent/analysis/methods', agent_token)
    require(methods_status == 200 and isinstance(methods.get('methods'), list), 'AGENT_METHOD_CATALOG_UNREADABLE')
    require(len(methods['methods']) == AGENT_METHOD_COUNT, 'AGENT_METHOD_CATALOG_CHANGED')
    lock = agent_lock(release)
    require((release / 'agent/node_modules').is_dir(), 'AGENT_DEPENDENCIES_MISSING')
    ql = ql_inspect()
    scripts = ql_scripts_summary(ql)
    for name in COLLECTOR_SCRIPTS:
        require(scripts[name].get('exists') is True, 'COLLECTOR_SCRIPT_MISSING')
        require(scripts[name].get('symlink') is not True, 'COLLECTOR_SCRIPT_IS_LINK')
        require(bool(scripts[name].get('sha256')), 'COLLECTOR_SCRIPT_UNREADABLE')
    for name in COLLECTOR_PROTECTED:
        require(scripts[name].get('exists') is True, 'COLLECTOR_PROTECTED_MISSING')
    require(ql.get('sqlite', {}).get('exists') is True, 'QINGLONG_DATABASE_MISSING')
    return {
        'ok': True,
        'machineFingerprint': expected,
        'releaseId': release.name,
        'releasePath': str(release),
        'privateLink': str((release / 'private').resolve()),
        'services': units,
        'containers': container_state,
        'api': health,
        'auth': {'sessionStatus': session_status, 'configured': True},
        'anonymousApi': {'route': '/api/sales/options', 'status': 401},
        'protected': protected_state,
        'agent': {'nodeVersion': node_version(), 'lockSha256': lock,
                  'nodeModulesPresent': True, 'health': 'ok',
                  'settings': limits, 'methodCount': len(methods['methods']),
                  'sessions': sessions_summary(sessions)},
        'qinglong': {'container': QL_CONTAINER, 'processes': ql['processes'], 'tasks': ql['tasks'],
                     'sqlite': {'exists': ql['sqlite']['exists'], 'tables': ql['sqlite'].get('tables'),
                                'crontabTable': ql['sqlite'].get('crontabTable'),
                                'instanceTable': ql['sqlite'].get('instanceTable'),
                                'finishedColumn': ql['sqlite'].get('finishedColumn')},
                     'scripts': {name: {key: value for key, value in scripts[name].items()
                                        if key in ('sha256', 'bytes', 'uid', 'gid', 'mode', 'acceptLines')}
                                 for name in COLLECTOR_SCRIPTS},
                     'protected': {name: {key: value for key, value in scripts[name].items()
                                          if key in ('sha256', 'bytes', 'uid', 'gid', 'mode')}
                                   for name in COLLECTOR_PROTECTED}},
        'disk': disk(),
    }


def guard_baseline(expected_current=None):
    expected = P['baseline']['machineFingerprint']
    require(host_fingerprint() == expected, 'HOST_IDENTITY_CHANGED')
    require(json.loads(DEPLOY_OWNER.read_text())['machineFingerprint'] == expected, 'DEPLOYMENT_OWNER_CHANGED')
    require(protected()['sha256'] == P['baseline']['protected']['sha256'], 'SERVER_CONFIGURATION_CHANGED')
    require(current().name == (expected_current or P['baseline']['releaseId']), 'CURRENT_RELEASE_CHANGED')
    require(containers() == P['baseline']['containers'], 'EXISTING_CONTAINER_CHANGED')
    require(services()[WEB_UNIT] == P['baseline']['services'][WEB_UNIT], 'WEB_SERVICE_CHANGED')


def chown_tree(root, uid, gid, prune=()):
    """Set ownership and modes on the extracted tree; a pruned subtree (the copied node_modules) keeps its own."""
    root = pathlib.Path(root)
    for dirpath, dirnames, filenames in os.walk(root):
        relative = pathlib.Path(dirpath).relative_to(root)
        dirnames[:] = [name for name in dirnames
                       if not any(str(relative / name) == item or str(relative / name).startswith(item + '/')
                                  for item in prune)]
        os.chown(dirpath, uid, gid)
        os.chmod(dirpath, 0o755)
        for name in filenames:
            file = pathlib.Path(dirpath) / name
            os.chown(file, uid, gid)
            os.chmod(file, 0o644)


def validate_dependency_links(root):
    """The reused Linux node_modules may keep its own relative .bin links, but nothing may point outside it."""
    base = root.resolve()
    for dirpath, dirnames, filenames in os.walk(root):
        for name in list(dirnames) + list(filenames):
            path = pathlib.Path(dirpath) / name
            if not path.is_symlink():
                continue
            require(path.exists(), 'AGENT_DEPENDENCY_LINK_BROKEN')
            require(path.resolve().is_relative_to(base), 'AGENT_DEPENDENCY_LINK_OUTSIDE')


def install():
    prepared = P['prepared']
    guard_baseline()
    release = RELEASES / prepared['releaseId']
    require(not release.exists(), 'NEW_RELEASE_ALREADY_EXISTS')
    archive = INCOMING / (prepared['releaseId'] + '.tar.gz')
    require(archive.is_file(), 'UPLOADED_ARCHIVE_MISSING')
    require(digest(archive.read_bytes()) == prepared['archiveSha256'], 'ARCHIVE_HASH_MISMATCH')
    require(archive.stat().st_size == prepared['archiveBytes'], 'ARCHIVE_SIZE_MISMATCH')
    require(disk()['freeBytes'] > prepared['archiveBytes'] * 6 + 512 * 1024 * 1024, 'INSUFFICIENT_DISK')
    owner = pwd.getpwnam('yfn-workbench')
    lock_expected = prepared['agentLockSha256']
    require(lock_expected == P['baseline']['agent']['lockSha256'], 'AGENT_LOCK_CHANGED_CONTRACT_CONFLICT')
    names = set()
    with tarfile.open(archive) as tar:
        members = tar.getmembers()
        require(all(member.isfile() or member.isdir() for member in members), 'UNEXPECTED_ARCHIVE_LINK')
        for member in members:
            require('..' not in pathlib.PurePosixPath(member.name).parts and not member.name.startswith('/'),
                    'ARCHIVE_PATH_NOT_ALLOWED')
        names = {str(pathlib.PurePosixPath(member.name)) for member in members if member.isfile()}
        require('release-manifest.json' in names, 'ARCHIVE_MANIFEST_MISSING')
        require(all(name == 'release-manifest.json' or ARCHIVE_NAME.match(name) for name in names),
                'ARTIFACT_PATH_NOT_ALLOWED')
        manifest = json.load(tar.extractfile('./release-manifest.json'))
        require(manifest['releaseId'] == prepared['releaseId'], 'MANIFEST_RELEASE_MISMATCH')
        require(len(manifest['files']) == prepared['artifactCount'], 'MANIFEST_COUNT_MISMATCH')
        require(names == {entry['name'] for entry in manifest['files']} | {'release-manifest.json'},
                'ARTIFACT_LIST_MISMATCH')
        values = secrets()
        for member in members:
            if not member.isfile():
                continue
            data = tar.extractfile(member).read()
            require(not any(value in data for value in values), 'SECRET_FOUND_IN_PUBLIC_ARTIFACT')
        release.mkdir(mode=0o755)
        tar.extractall(release, filter='data')
    require({str(path.relative_to(release)) for path in release.rglob('*') if path.is_file()} == names,
            'EXTRACTED_FILES_MISMATCH')
    for entry in manifest['files']:
        file = release / entry['name']
        require(file.stat().st_size == entry['bytes'], 'ARTIFACT_SIZE_MISMATCH')
        require(digest(file.read_bytes()) == entry['sha256'], 'ARTIFACT_HASH_MISMATCH')
    require(digest((release / 'backend/Yfn.Workbench.Api.dll').read_bytes()) == prepared['apiSha256'],
            'API_ARTIFACT_MISMATCH')
    require(digest((release / 'frontend/index.html').read_bytes()) == prepared['indexSha256'],
            'WEB_ARTIFACT_MISMATCH')
    require(digest((release / 'agent/package-lock.json').read_bytes()) == lock_expected, 'AGENT_LOCK_CHANGED')
    for name in AGENT_ENTRY_FILES:
        require((release / 'agent' / name).is_file(), 'AGENT_ENTRY_MISSING')
    previous = RELEASES / P['baseline']['releaseId']
    require(previous.is_dir(), 'PREVIOUS_RELEASE_MISSING')
    require((previous / 'deploy/translation-sync-local.cjs').is_file(), 'EXISTING_SYNC_TRANSPORT_MISSING')
    (release / 'deploy').mkdir()
    shutil.copyfile(previous / 'deploy/translation-sync-local.cjs', release / 'deploy/translation-sync-local.cjs')
    source_modules = previous / 'agent/node_modules'
    require(source_modules.is_dir(), 'AGENT_DEPENDENCIES_MISSING')
    require(digest((previous / 'agent/package-lock.json').read_bytes()) == lock_expected,
            'AGENT_ACTIVE_LOCK_MISMATCH')
    validate_dependency_links(source_modules)
    copied = sh(['cp', '-a', str(source_modules), str(release / 'agent/node_modules')], timeout=300,
                code='AGENT_DEPENDENCY_COPY_FAILED')
    require((release / 'agent/node_modules').is_dir(), 'AGENT_DEPENDENCY_COPY_FAILED')
    validate_dependency_links(release / 'agent/node_modules')
    chown_tree(release, owner.pw_uid, owner.pw_gid, prune=('agent/node_modules',))
    before_import = sum(1 for path in (release / 'agent/src').rglob('*') if path.is_file())
    environment = dict(os.environ, NODE_ENV='production', HOME=str(BASE / 'shared/npm-home'), NODE_OPTIONS='')
    probe = sh([str(NODE), '--input-type=module', '-e',
                'await import(' + json.dumps('file://' + str(release / 'agent/src/server.mjs')) + ')'],
               timeout=120, code='AGENT_IMPORT_FAILED', env=environment)
    require(probe.returncode == 0, 'AGENT_IMPORT_FAILED')
    require(sum(1 for path in (release / 'agent/src').rglob('*') if path.is_file()) == before_import,
            'AGENT_IMPORT_WROTE_FILES')
    (release / 'private').symlink_to(PRIVATE, target_is_directory=True)
    require((release / 'private').resolve() == PRIVATE, 'CANDIDATE_PRIVATE_LINK_INVALID')
    return {'ok': True, 'releaseId': prepared['releaseId'], 'artifactCount': len(manifest['files']),
            'apiSha256': prepared['apiSha256'], 'indexSha256': prepared['indexSha256'],
            'agentLockSha256': lock_expected, 'agentDependencyState': 'copied-from-active-release',
            'agentDependencyImport': 'passed', 'agentImportWroteFiles': False,
            'existingSyncTransportPreserved': True, 'secretScanPassed': True, 'privateFilesUploaded': 0,
            'activeRelease': current().name, 'servicesRestarted': False, 'nodeModulesLinksEscaping': 0}


def collector():
    prepared = P['prepared']
    baseline = P['baseline']
    require(set(P['candidates']) == set(COLLECTOR_SCRIPTS), 'COLLECTOR_CANDIDATE_SET_UNEXPECTED')
    require(prepared['collectorCandidates'] == {name: P['candidates'][name]['sha256'] for name in COLLECTOR_SCRIPTS},
            'COLLECTOR_CANDIDATE_MISMATCH')
    guard_baseline()
    ql = ql_inspect()
    require(not ql['processes'], 'COLLECTOR_PROCESS_RUNNING')
    tasks = ql['tasks']
    require(tasks == baseline['qinglong']['tasks'], 'COLLECTOR_TASK_DEFINITION_CHANGED')
    for record in tasks:
        require(record.get('unfinished') is not None, 'COLLECTOR_IDLENESS_UNKNOWN')
        require(record['unfinished'] == 0, 'COLLECTOR_TASK_UNFINISHED')
    scripts = ql_scripts_summary(ql)
    protected_baseline = baseline['qinglong']['protected']
    for name in COLLECTOR_PROTECTED:
        entry = scripts[name]
        current_protected = {key: entry.get(key) for key in ('sha256', 'bytes', 'uid', 'gid', 'mode')}
        require(current_protected == protected_baseline[name], 'COLLECTOR_PROTECTED_CHANGED')
    payload = {
        'suffix': P['suffix'],
        'backup': P['backup'],
        'candidates': {name: P['candidates'][name] for name in COLLECTOR_SCRIPTS},
        'expectedScripts': {name: {'sha256': baseline['qinglong']['scripts'][name]['sha256'],
                                   'bytes': baseline['qinglong']['scripts'][name]['bytes']}
                            for name in COLLECTOR_SCRIPTS},
        'expectedProtected': protected_baseline,
    }
    source = CONTAINER_COLLECTOR.replace('__COLLECTOR_PAYLOAD__', json.dumps(json.dumps(payload)))
    done = sh(['docker', 'exec', '-i', QL_CONTAINER, QL_PYTHON, '-B', '-'], stdin=source, timeout=300,
              code='COLLECTOR_STEP_FAILED', check=False)
    try:
        result = json.loads(done.stdout.strip().splitlines()[-1])
    except Exception:
        raise RuntimeError('COLLECTOR_RESULT_UNREADABLE')
    if result.get('ok') is not True:
        code = str(result.get('code') or 'COLLECTOR_STEP_FAILED')
        require(re.fullmatch(r'[A-Z0-9_]+', code) is not None, 'COLLECTOR_STEP_FAILED')
        return {'ok': False, 'code': code, 'rejected': result.get('rejected') or []}
    require(done.returncode == 0, 'COLLECTOR_STEP_FAILED')
    after = ql_inspect()
    require(not after['processes'], 'COLLECTOR_PROCESS_RUNNING')
    require(after['tasks'] == tasks, 'COLLECTOR_TASK_DEFINITION_CHANGED')
    scripts_after = ql_scripts_summary(after)
    for name in COLLECTOR_SCRIPTS:
        require(scripts_after[name]['sha256'] == result['after'][name], 'COLLECTOR_READBACK_MISMATCH')
    for name in COLLECTOR_PROTECTED:
        entry = scripts_after[name]
        require({key: entry.get(key) for key in ('sha256', 'bytes', 'uid', 'gid', 'mode')} == protected_baseline[name],
                'COLLECTOR_PROTECTED_CHANGED')
    require(all(record.get('unfinished') is not None for record in after['tasks']), 'COLLECTOR_IDLENESS_UNKNOWN')
    require(all(record['unfinished'] == 0 for record in after['tasks']), 'COLLECTOR_TASK_UNFINISHED')
    return {'ok': True, 'files': result['files'], 'after': result['after'], 'backup': result['backup'],
            'tasks': after['tasks'], 'protectedUnchanged': True, 'processesRunning': 0,
            'schedulerWrites': 0, 'collectionDispatches': 0, 'containerRestarted': False,
            'acceptLinesAfter': {name: scripts_after[name].get('acceptLines') for name in COLLECTOR_SCRIPTS}}


def switch(release):
    link = BASE / 'current.next'
    require(not link.exists() and not link.is_symlink(), 'CURRENT_NEXT_EXISTS')
    link.symlink_to(release, target_is_directory=True)
    os.replace(link, BASE / 'current')


def release_fingerprint(release):
    """File count and byte total of one release tree; the private symlink is never followed."""
    files = 0
    total = 0
    for dirpath, _, filenames in os.walk(release, followlinks=False):
        for name in filenames:
            path = pathlib.Path(dirpath) / name
            if path.is_symlink() or not path.is_file():
                continue
            files += 1
            total += path.stat().st_size
    return {'files': files, 'bytes': total}


def activate():
    prepared = P['prepared']
    baseline = P['baseline']
    guard_baseline()
    release = RELEASES / prepared['releaseId']
    require(release.is_dir(), 'CANDIDATE_RELEASE_MISSING')
    require((release / 'private').resolve() == PRIVATE, 'CANDIDATE_PRIVATE_LINK_INVALID')
    require(digest((release / 'backend/Yfn.Workbench.Api.dll').read_bytes()) == prepared['apiSha256'],
            'API_ARTIFACT_MISMATCH')
    require(digest((release / 'frontend/index.html').read_bytes()) == prepared['indexSha256'],
            'WEB_ARTIFACT_MISMATCH')
    require(digest((release / 'agent/package-lock.json').read_bytes()) == prepared['agentLockSha256'],
            'AGENT_LOCK_CHANGED')
    for name in AGENT_ENTRY_FILES:
        require((release / 'agent' / name).is_file(), 'AGENT_ENTRY_MISSING')
    agent_token = agent_key()
    status, sessions = http_json_agent('/api/agent/sessions', agent_token)
    require(status == 200, 'AGENT_SESSIONS_UNREADABLE')
    summary = sessions_summary(sessions)
    require(summary['running'] == 0, 'AGENT_CONVERSATION_RUNNING_NO_ACTIVATION')
    expected = P['collector']['files']
    ql = ql_inspect()
    scripts = ql_scripts_summary(ql)
    for name in COLLECTOR_SCRIPTS:
        require(scripts[name]['sha256'] == expected[name], 'COLLECTOR_STATE_CHANGED_SINCE_RECEIPT')
    old = current()
    run(['systemctl', 'stop', AGENT_UNIT], timeout=90, code='AGENT_STOP_FAILED')
    try:
        switch(release)
        run(['systemctl', 'restart', API_UNIT], timeout=120, code='API_RESTART_FAILED')
        require(api_healthy_wait(), 'NEW_API_NOT_HEALTHY')
        run(['systemctl', 'start', AGENT_UNIT], timeout=120, code='AGENT_START_FAILED')
        require(agent_healthy_wait(agent_token), 'NEW_AGENT_NOT_HEALTHY')
    except Exception as error:
        restore = {'ok': False, 'rolledBackTo': old.name, 'steps': []}
        # A failed health wait can leave the NEW Agent active; `systemctl start` would then be a no-op and the rollback
        # would keep serving the new code behind the restored link. Stop it first, then restore link, API, Agent in order.
        try:
            run(['systemctl', 'stop', AGENT_UNIT], timeout=90, code='AGENT_STOP_FAILED')
            restore['steps'].append('agentStopped')
        except Exception:
            restore['agentStopped'] = False
        restore.setdefault('agentStopped', True)
        try:
            switch(old)
            restore['steps'].append('linkRestored')
        except Exception:
            restore['switchedBack'] = False
        restore.setdefault('switchedBack', True)
        try:
            run(['systemctl', 'restart', API_UNIT], timeout=120, code='API_RESTART_FAILED')
            restore['steps'].append('apiRestarted')
        except Exception:
            restore['apiRestarted'] = False
        restore.setdefault('apiRestarted', True)
        restore['apiHealthy'] = api_healthy_wait()
        try:
            run(['systemctl', 'start', AGENT_UNIT], timeout=120, code='AGENT_START_FAILED')
            restore['steps'].append('agentStarted')
        except Exception:
            restore['agentStarted'] = False
        restore.setdefault('agentStarted', True)
        restore['agentHealthy'] = agent_healthy_wait(agent_token)
        retained = {name: 'unknown' for name in COLLECTOR_SCRIPTS}
        try:
            scripts_now = ql_scripts_summary(ql_inspect())
            retained = {name: scripts_now[name].get('sha256') for name in COLLECTOR_SCRIPTS}
        except Exception:
            pass
        restore['collectorRetained'] = retained
        restore['collectorRolledBack'] = False
        code = str(error) if isinstance(error, RuntimeError) and re.fullmatch(r'[A-Z0-9_]+', str(error)) else 'ACTIVATION_FAILED'
        return {'ok': False, 'code': code, 'releaseId': prepared['releaseId'], 'rollback': restore,
                'collectorRetainedState': retained,
                'collectorRevertedAutomatically': False}
    units = services()
    return {'ok': True, 'releaseId': prepared['releaseId'], 'previousRelease': old.name,
            'apiHealthy': True, 'agentHealthy': True, 'webServiceUnchanged': units[WEB_UNIT] == baseline['services'][WEB_UNIT],
            'dataServicesUnchanged': containers() == baseline['containers'],
            'protectedUnchanged': protected()['sha256'] == baseline['protected']['sha256'],
            'agentSessionsAtActivation': summary, 'services': units, 'webRestarted': False,
            'bootEnabledChanged': False, 'collectorState': {name: scripts[name]['sha256'] for name in COLLECTOR_SCRIPTS}}


def internal_headers(key):
    return {'X-Yfn-Local-Key': key, 'X-Yfn-Internal-Service': 'agent'}


def local_key():
    config = json.loads((PRIVATE / 'backend.local.json').read_text(encoding='utf-8-sig'))
    key = ((config or {}).get('LocalPreview') or {}).get('Key')
    require(isinstance(key, str) and len(key) >= 8, 'LOCAL_TRANSPORT_KEY_UNREADABLE')
    return key


def verify():
    prepared = P['prepared']
    baseline = P['baseline']
    checks = []
    http_log = []
    responses = {}
    transport_key = local_key()
    agent_token = agent_key()

    def check(name, ok):
        checks.append({'name': name, 'ok': bool(ok)})
    def parsed(raw):
        try:
            return json.loads(raw)
        except Exception:
            return {}

    def public(route, body=None, wanted=200, keep=None):
        status, raw = http(NGINX + route, body, None, 90)
        http_log.append({'name': 'public ' + route, 'status': status})
        check('public' + route, status == wanted)
        if keep and status == wanted:
            responses[keep] = {'route': route, 'status': status, 'bodyBytes': len(raw),
                               'body': parsed(raw) if len(raw) <= 65536 else None}
        return status, raw

    def internal(route, body=None, wanted=200, keep=None):
        status, raw = http(API + route, body, internal_headers(transport_key), 120)
        http_log.append({'name': 'internal ' + route, 'status': status})
        check('internal' + route, status == wanted)
        if keep and status == wanted:
            responses[keep] = {'route': route, 'status': status, 'bodyBytes': len(raw),
                               'body': parsed(raw) if len(raw) <= 65536 else None}
        return status, raw

    release = current()
    check('current-release', release.name == prepared['releaseId'])
    check('protected-configuration-unchanged', protected()['sha256'] == baseline['protected']['sha256'])
    check('existing-data-services-not-restarted', containers() == baseline['containers'])
    units = services()
    check('web-gateway-not-restarted', units[WEB_UNIT] == baseline['services'][WEB_UNIT])
    check('running-api-binary', digest((release / 'backend/Yfn.Workbench.Api.dll').read_bytes()) == prepared['apiSha256'])
    check('running-agent-source', digest((release / 'agent/src/server.mjs').read_bytes()) ==
          prepared['agentFiles']['src/server.mjs'])
    check('running-agent-lock', digest((release / 'agent/package-lock.json').read_bytes()) == prepared['agentLockSha256'])
    storage_before = release_fingerprint(release)
    # The gateway protects every /api route with the session cookie, so an anonymous health probe through it is 401.
    # The real health answer is read directly from the loopback API, whose own /api/health path is the one route that does
    # not need the local transport key.
    status, _ = public('/api/health', wanted=401)
    health_body = api_health() or {}
    check('api-health-ok', health_body.get('status') == 'ok')
    check('api-health-mode', health_body.get('mode') == 'server-preview')
    status, _ = public('/login', keep=None)
    check('login-route-200', status == 200)
    status, session_raw = public('/api/auth/session', keep='authSession')
    check('auth-session-configured', status == 200 and parsed(session_raw).get('configured') is True)
    public('/api/sales/options', wanted=401)
    public('/api/overview/query', body={'preset': 'custom', 'startDate': '2000-01-01', 'endDate': '2000-01-01',
                                        'includeToday': False, 'displayCurrency': 'CNY', 'siteIds': []}, wanted=401)
    public('/api/agent/health', wanted=401)
    status, index_raw = public('/', keep=None)
    check('served-current-index', status == 200 and digest(index_raw) == prepared['indexSha256'])
    previous = RELEASES / baseline['releaseId']
    added = []
    if (previous / 'frontend/assets').is_dir():
        old_names = {path.name for path in (previous / 'frontend/assets').glob('*.js')}
        for path in (release / 'frontend/assets').glob('*.js'):
            if path.name not in old_names:
                added.append(path)
    added.sort(key=lambda path: path.stat().st_size, reverse=True)
    if added:
        chunk = added[0]
        status, chunk_raw = public('/assets/' + chunk.name)
        check('new-chunk-bytes', status == 200 and digest(chunk_raw) == digest(chunk.read_bytes()))
        new_chunk = {'name': chunk.name, 'bytes': chunk.stat().st_size}
    else:
        check('new-chunk-available', False)
        new_chunk = None
    # The settings view is its own hashed chunk; the largest new chunk above can be a different view. This is the feature
    # acceptance for the run-limits UI: the served bytes must equal the deployed file and still carry the limit markers.
    settings_chunks = sorted((release / 'frontend/assets').glob('AgentSettingsView-*.js'))
    require(len(settings_chunks) == 1, 'AGENT_SETTINGS_CHUNK_NOT_UNIQUE')
    settings_chunk = settings_chunks[0]
    status, settings_chunk_raw = public('/assets/' + settings_chunk.name)
    check('agent-settings-chunk-bytes', status == 200 and digest(settings_chunk_raw) == digest(settings_chunk.read_bytes()))
    markers = [marker for marker in RUN_LIMIT_FIELDS if marker.encode() in settings_chunk_raw]
    check('agent-settings-chunk-run-limits', len(markers) == len(RUN_LIMIT_FIELDS))
    settings_chunk_info = {'name': settings_chunk.name, 'bytes': settings_chunk.stat().st_size, 'markers': markers}
    health_status, agent_health_value = http_json_agent('/api/agent/health', agent_token)
    check('agent-health-with-agent-key', health_status == 200 and (agent_health_value or {}).get('status') == 'ok')
    settings_status, settings = http_json_agent('/api/agent/settings', agent_token)
    check('agent-settings-200', settings_status == 200)
    limits = settings_summary(settings) if settings_status == 200 else {}
    baseline_limits = baseline['agent']['settings']['runLimits']
    check('agent-run-limits-effective', limits.get('runLimits') == baseline_limits)
    check('agent-run-limits-source-valid', limits.get('runLimitsSource') in ('legacyDefaults', 'explicit'))
    check('agent-run-limits-defaults-visible',
          baseline['agent']['settings']['runLimitsSource'] != 'legacyDefaults' or limits.get('runLimits') == DEFAULT_RUN_LIMITS)
    check('agent-settings-revision-unchanged', limits.get('revision') == baseline['agent']['settings']['revision'])
    check('agent-channel-model-counts-unchanged',
          (limits.get('channels'), limits.get('models')) ==
          (baseline['agent']['settings']['channels'], baseline['agent']['settings']['models']))
    check('agent-settings-no-key-material', settings_status == 200 and 'apiKey' not in json.dumps(settings))
    methods_status, methods = http_json_agent('/api/agent/analysis/methods', agent_token)
    check('agent-method-catalog-four', methods_status == 200 and len((methods or {}).get('methods') or []) == AGENT_METHOD_COUNT)
    sessions_status, sessions = http_json_agent('/api/agent/sessions', agent_token)
    summary = sessions_summary(sessions) if sessions_status == 200 else {'total': None, 'running': None}
    check('agent-no-running-conversation', summary.get('running') == 0)
    status, options_raw = internal('/api/sales/options', keep='salesOptions')
    options = parsed(options_raw) if status == 200 else {}
    sites = (((options or {}).get('sites') or {}).get('options') or [])
    check('sales-options-sites', bool(sites))
    site = str(sites[0]['id']) if sites else ''
    day = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).date() - datetime.timedelta(days=1)
    overview_body = {'preset': 'custom', 'startDate': str(day), 'endDate': str(day), 'includeToday': False,
                     'displayCurrency': 'CNY', 'siteIds': [site]}
    status, overview_raw = internal('/api/overview/query', overview_body, keep='overview')
    overview = parsed(overview_raw) if status == 200 else {}
    check('overview-optimized-aggregate-200', status == 200)
    check('overview-envelope-source', overview.get('source') == 'overview' and overview.get('grain') == 'period')
    echo = overview.get('queryEcho') or {}
    check('overview-query-echo', echo.get('startDate') == str(day) and echo.get('siteIds') == [site])
    item = overview.get('item') or {}
    sales_block = item.get('sales') or {}
    check('overview-four-parts', isinstance(sales_block.get('totals'), list)
          and isinstance(sales_block.get('trend'), list)
          and isinstance((item.get('categories') or {}).get('lines'), list)
          and isinstance((item.get('marketplaces') or {}).get('lines'), list))
    coverage = overview.get('coverage') or {}
    check('overview-coverage-block', isinstance(coverage.get('coveredDays'), int)
          and isinstance(coverage.get('expectedDays'), int)
          and overview.get('completeness') in ('complete', 'partial', 'unavailable'))
    inventory = item.get('inventory') or {}
    check('overview-inventory-block', 'fba' in inventory and 'domestic' in inventory)
    trend_points = sum(len(line.get('points') or []) for line in sales_block.get('trend') or [])
    totals_lines = len(sales_block.get('totals') or [])
    storage_after = release_fingerprint(release)
    check('storage-unchanged-by-verify', storage_before == storage_after)
    sample = {'siteId': site, 'startDate': str(day), 'endDate': str(day),
              'totalsLines': totals_lines, 'trendPoints': trend_points,
              'categoryLines': len((item.get('categories') or {}).get('lines') or []),
              'marketplaceLines': len((item.get('marketplaces') or {}).get('lines') or []),
              'completeness': overview.get('completeness'), 'coveredDays': coverage.get('coveredDays'),
              'expectedDays': coverage.get('expectedDays'),
              'salesState': (overview.get('item') or {}).get('sales', {}).get('state'),
              'runLimits': limits.get('runLimits'), 'runLimitsSource': limits.get('runLimitsSource'),
              'agentSessions': summary, 'newFrontendChunk': new_chunk,
              'agentSettingsChunk': settings_chunk_info}
    return {'ok': all(entry['ok'] for entry in checks), 'releaseId': release.name, 'checks': checks,
            'http': http_log, 'sample': sample, 'responses': responses,
            'modelCalls': 0, 'collectionDispatches': 0, 'businessWrites': 0, 'browserChecked': False,
            'storageFingerprint': storage_before}


def main():
    expected = P.get('machineFingerprint') or P['baseline']['machineFingerprint']
    require(host_fingerprint() == expected, 'HOST_IDENTITY_CHANGED')
    mode = P['mode']
    if mode == 'preflight':
        result = preflight()
    elif mode == 'install':
        result = install()
    elif mode == 'collector':
        result = collector()
    elif mode == 'activate':
        result = activate()
    elif mode == 'verify':
        result = verify()
    else:
        raise RuntimeError('UNKNOWN_COMBINED_MODE')
    print(json.dumps(result))


try:
    main()
except Exception as error:
    code = str(error) if isinstance(error, RuntimeError) and re.fullmatch(r'[A-Z0-9_]+', str(error)) else 'REMOTE_COMBINED_FAILED_DETAILS_REDACTED_CHECK_STATE'
    print(code, file=sys.stderr)
    sys.exit(1)
