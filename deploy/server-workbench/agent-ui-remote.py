# One explicit phase per invocation. No first-install, collector, provider or business operations.
import datetime, hashlib, io, json, os, pathlib, re, shutil, subprocess, sys, tarfile, time
import urllib.error, urllib.request
BASE = pathlib.Path('/opt/yfn-workbench')
PRIVATE = BASE/'shared/private/api'
DATA = PRIVATE/'agent'
NODE = '/opt/yfn-node/current/bin/node'
UNITS = ('yfn-workbench-api.service','yfn-workbench-web.service','yfn-workbench-agent.service')
CONTAINERS = ('yfn-postgres','yfn-qinglong','yfn-redis')

def need(value, code):
    if not value: raise RuntimeError(code)
def sha(data): return hashlib.sha256(data).hexdigest()
def read_json(file):
    try: return json.loads(file.read_text(encoding='utf-8-sig'))
    except Exception: raise RuntimeError('JSON_UNREADABLE_DETAILS_REDACTED')
def command(args, timeout=40, cwd=None):
    result = subprocess.run(args, capture_output=True, text=True, timeout=timeout, cwd=cwd)
    need(result.returncode == 0, 'COMMAND_FAILED_DETAILS_REDACTED')
    return result.stdout.strip()
def service(unit):
    raw = command(['systemctl','show',unit,'--property=ActiveState,MainPID,ExecMainStartTimestamp','--no-pager'])
    return dict(row.split('=',1) for row in raw.splitlines() if '=' in row)
def container_states():
    out = []
    for name in CONTAINERS:
        state = json.loads(command(['docker','inspect','--format','{{json .State}}',name]))
        identifier = json.loads(command(['docker','inspect','--format','{{json .Id}}',name]))
        need(state.get('Running') is True, 'DATA_CONTAINER_NOT_RUNNING')
        out.append({'name':name,'id':identifier,'startedAt':state.get('StartedAt')})
    return out

def http(url, headers=None):
    if url.startswith('http://127.0.0.1:18080/'):
        headers = {'Host':'42.194.143.38:18080', **(headers or {})}
    request = urllib.request.Request(url, headers={'Connection':'close', **(headers or {})}, method='GET')
    try:
        with urllib.request.urlopen(request, timeout=15) as response: return response.status, response.read()
    except urllib.error.HTTPError as error: return error.code, b''
    except Exception: raise RuntimeError('HTTP_READ_FAILED_DETAILS_REDACTED')
def agent(route):
    runtime = read_json(DATA/'runtime.json')
    need(runtime.get('port') == 5091 and isinstance(runtime.get('internalKey'), str), 'RUNTIME_INVALID')
    code, data = http('http://127.0.0.1:5091/api/agent'+route, {'X-Yfn-Agent-Key':runtime['internalKey']})
    need(code == 200, 'AGENT_READ_NOT_200')
    try: return json.loads(data)
    except Exception: raise RuntimeError('AGENT_RESPONSE_INVALID_DETAILS_REDACTED')
def manifest(root, dependency_links=False):
    need(root.is_dir() and not root.is_symlink(), 'TREE_ROOT_INVALID')
    files = {}
    for directory, dirs, names in os.walk(root, followlinks=False):
        for name in sorted(dirs + names):
            file = pathlib.Path(directory)/name
            relative = file.relative_to(root).as_posix()
            if file.is_symlink():
                need(dependency_links and file.resolve(strict=True).is_relative_to(root.resolve()), 'UNEXPECTED_PUBLIC_LINK')
                files[relative] = {'link':os.readlink(file)}
            elif file.is_file():
                data = file.read_bytes(); files[relative] = {'bytes':len(data),'sha256':sha(data)}
            else: need(file.is_dir(), 'UNEXPECTED_FILE_TYPE')
    return files
def tree_digest(files): return sha(json.dumps(files, sort_keys=True, separators=(',',':')).encode())
def private_summary():
    files = manifest(DATA)
    return {'files':len(files),'sha256':tree_digest(files)}
def configuration_digest():
    protected = [PRIVATE/name for name in ('backend.local.json','ai-models.json','translation-sync.json','admin-login.json','agent/runtime.json','agent/models.json')]
    protected += [BASE/'shared/private/web/api-key.conf', BASE/'nginx.conf']
    protected += [pathlib.Path('/etc/systemd/system')/unit for unit in UNITS]
    digest = hashlib.sha256()
    for file in protected:
        need(file.is_file() and not file.is_symlink(), 'PROTECTED_CONFIGURATION_MISSING')
        digest.update(str(file).encode()+b'\0'+file.read_bytes()+b'\0')
    for file in (BASE/'shared/private/web/htpasswd', BASE/'shared/private/agent/agent-key.conf'):
        need(not file.is_symlink(), 'PROTECTED_CONFIGURATION_LINK')
        digest.update(str(file).encode()+b'\0'+(file.read_bytes() if file.exists() else b'absent')+b'\0')
    return digest.hexdigest()
def host_guard(p):
    need(sha(pathlib.Path('/etc/machine-id').read_bytes()) == p['machineFingerprint'], 'HOST_IDENTITY_MISMATCH')
    need(read_json(BASE/'deployment-owner.json').get('machineFingerprint') == p['machineFingerprint'], 'DEPLOYMENT_OWNER_MISMATCH')
    need(configuration_digest() == p['protectedConfigurationsSha256'], 'CONFIGURATION_CHANGED_RECONCILE')
def baseline_guard(p, current, agent_unchanged=True):
    host_guard(p)
    need((BASE/'current').resolve(strict=True) == current, 'CURRENT_CHANGED_RECONCILE')
    need((current/'private').is_symlink() and (current/'private').resolve(strict=True) == PRIVATE, 'PRIVATE_LINK_CHANGED')
    need(private_summary() == p['agentPrivate'], 'PRIVATE_DATA_CHANGED_RECONCILE_NO_OVERWRITE')
    need(manifest(current/'backend') == p['backendFiles'], 'BACKEND_BYTES_CHANGED_RECONCILE')
    services = {unit:service(unit) for unit in UNITS}
    for unit in UNITS:
        if agent_unchanged or unit != UNITS[2]: need(services[unit] == p['services'][unit], 'SERVICE_IDENTITY_CHANGED_RECONCILE')
        need(services[unit].get('ActiveState') == 'active', 'SERVICE_NOT_ACTIVE')
    need(container_states() == p['containers'], 'CONTAINER_IDENTITY_CHANGED_RECONCILE')
    return services

def secret_values():
    values = set()
    def collect(value):
        if not isinstance(value, dict):
            if isinstance(value, list):
                for item in value: collect(item)
            return
        for key, item in value.items():
            if isinstance(item,str) and len(item)>=8 and re.search(r'secret|api.?key|password|token|internal.?key|private.?key',key,re.I): values.add(item.encode())
            elif isinstance(item,(dict,list)): collect(item)
    for file in [PRIVATE/name for name in ('backend.local.json','ai-models.json','translation-sync.json','admin-login.json','agent/runtime.json','agent/models.json')]:
        collect(read_json(file))
    for file in (BASE/'shared/private/web/api-key.conf', BASE/'shared/private/agent/agent-key.conf'):
        if file.exists():
            for value in re.findall(r'(?:X-Yfn-[A-Za-z-]+|Authorization)\s+[\"\']?([^\s;\"\']+)',file.read_text(),re.I):
                if len(value)>=8: values.add(value.encode())
    return values

def archive_files(p, data):
    need(len(data) == p['archiveBytes'] and sha(data) == p['archiveSha256'], 'ARCHIVE_HASH_MISMATCH')
    files = {}; expected = set(p['manifest']['files']) | {'release-manifest.json'}
    with tarfile.open(fileobj=io.BytesIO(data),mode='r:gz') as archive:
        for item in archive.getmembers():
            need(item.isfile() and not item.issym() and not item.islnk() and item.name in expected and item.name not in files, 'ARCHIVE_MEMBER_NOT_ALLOWED')
            need(item.size <= 20*1024*1024, 'ARCHIVE_MEMBER_TOO_LARGE')
            content = archive.extractfile(item).read()
            if item.name == 'release-manifest.json': need(sha(content) == p['manifestSha256'] and json.loads(content) == p['manifest'], 'MANIFEST_HASH_MISMATCH')
            else: need({'bytes':len(content),'sha256':sha(content)} == p['manifest']['files'][item.name], 'MEMBER_HASH_MISMATCH')
            files[item.name] = content
    need(set(files) == expected, 'ARCHIVE_MEMBER_LIST_MISMATCH')
    secrets = secret_values()
    for content in files.values():
        need(not any(value in content for value in secrets), 'SERVER_SECRET_IN_PACKAGE_DETAILS_REDACTED')
        need(not re.search(rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----', content), 'PRIVATE_KEY_IN_PACKAGE')
    return files

def save(file, value):
    with file.open('x',encoding='utf-8') as stream:
        json.dump(value,stream,ensure_ascii=False,indent=2); stream.write('\n'); stream.flush(); os.fsync(stream.fileno())
    os.chmod(file,0o600)
def incoming_path(p):
    need(re.fullmatch(r'agent-ui-[0-9]{8}T[0-9]{6}Z',p['releaseId']), 'RELEASE_ID_INVALID')
    return BASE/'incoming'/p['releaseId']
def previous_guard(p):
    previous = pathlib.Path(p['previous'])
    need(previous.parent == BASE/'releases' and previous.is_dir() and not previous.is_symlink(), 'PREVIOUS_RELEASE_INVALID')
    need(sha((previous/'agent/package-lock.json').read_bytes()) == p['agentLockSha256'], 'PREVIOUS_DEPENDENCY_LOCK_CHANGED')
    for name, digest in p['previousAgentFiles'].items(): need(sha((previous/name).read_bytes()) == digest, 'PREVIOUS_AGENT_SOURCE_CHANGED')
    return previous

def upload(p):
    previous = previous_guard(p); baseline_guard(p,previous)
    incoming = incoming_path(p)
    need(not incoming.exists(), 'INCOMING_EXISTS_RECONCILE_DO_NOT_REPLAY')
    data = sys.stdin.buffer.read(p['archiveBytes']+1); files = archive_files(p,data)
    parent = incoming.parent
    need(not parent.is_symlink(), 'INCOMING_PARENT_LINK')
    parent.mkdir(exist_ok=True); incoming.mkdir(mode=0o700)
    with (incoming/'release.tar.gz').open('xb') as stream: stream.write(data); stream.flush(); os.fsync(stream.fileno())
    os.chmod(incoming/'release.tar.gz',0o600)
    return {'uploadedBytes':len(data),'archiveSha256':sha(data),'publicMembers':len(files),'secretScanPassed':True,'privateFilesUploaded':0,'applicationFilesWritten':0,'currentUnchanged':True}

def preserved_roots(previous):
    for child in sorted(previous.iterdir()):
        if child.name in ('frontend','private','release-manifest.json'): continue
        need(not child.is_symlink(), 'PRESERVED_ROOT_LINK')
        if child.name == 'agent':
            for item in sorted(child.iterdir()):
                if item.name not in ('src','node_modules','package.json','package-lock.json'):
                    need(not item.is_symlink(), 'PRESERVED_AGENT_ROOT_LINK')
                    yield item
        else: yield child

def preserved_manifest(previous):
    out = {}
    for item in preserved_roots(previous):
        if item.is_dir():
            for name, value in manifest(item).items(): out[(item.relative_to(previous)/name).as_posix()] = value
        else:
            need(item.is_file(), 'PRESERVED_FILE_TYPE_INVALID')
            data = item.read_bytes(); out[item.relative_to(previous).as_posix()] = {'bytes':len(data),'sha256':sha(data)}
    return out

def candidate_guard(p):
    candidate = BASE/'releases'/p['releaseId']
    need(candidate.is_dir() and not candidate.is_symlink(), 'CANDIDATE_MISSING')
    for name, expected in p['manifest']['files'].items():
        file = candidate/name
        need(file.is_file() and not file.is_symlink(), 'CANDIDATE_FILE_MISSING')
        data = file.read_bytes(); need({'bytes':len(data),'sha256':sha(data)} == expected,'CANDIDATE_BYTES_MISMATCH')
    need(sha((candidate/'release-manifest.json').read_bytes()) == p['manifestSha256'], 'CANDIDATE_MANIFEST_MISMATCH')
    need(manifest(candidate/'frontend') == {name[9:]:value for name,value in p['manifest']['files'].items() if name.startswith('frontend/')}, 'FRONTEND_MEMBER_SET_MISMATCH')
    need(manifest(candidate/'agent/src') == {name[10:]:value for name,value in p['manifest']['files'].items() if name.startswith('agent/src/')}, 'AGENT_SOURCE_MEMBER_SET_MISMATCH')
    need((candidate/'private').is_symlink() and (candidate/'private').resolve(strict=True) == PRIVATE, 'CANDIDATE_PRIVATE_LINK_MISMATCH')
    need(preserved_manifest(candidate) == preserved_manifest(pathlib.Path(p['previous'])), 'SERVER_PUBLIC_FILES_NOT_PRESERVED')
    return candidate

def install(p):
    previous = previous_guard(p); baseline_guard(p,previous)
    incoming = incoming_path(p)
    need(read_json(incoming/'02-upload.json').get('ok') is True,'UPLOAD_RECEIPT_MISSING')
    candidate = BASE/'releases'/p['releaseId']
    need(not candidate.exists() and not candidate.is_symlink(), 'CANDIDATE_EXISTS_RECONCILE_DO_NOT_REPLAY')
    files = archive_files(p,(incoming/'release.tar.gz').read_bytes())
    preserved = preserved_manifest(previous)
    dependencies = manifest(previous/'agent/node_modules',True)
    need(command([NODE,'--version']).startswith('v24.'), 'NODE_VERSION_INCOMPATIBLE')
    need(os.statvfs(BASE).f_bavail*os.statvfs(BASE).f_frsize > 2*1024*1024*1024, 'INSUFFICIENT_DISK_SPACE')
    candidate.mkdir(mode=0o755)
    for item in preserved_roots(previous):
        target = candidate/item.relative_to(previous); target.parent.mkdir(parents=True,exist_ok=True)
        if item.is_dir(): shutil.copytree(item,target)
        else: shutil.copy2(item,target)
    for name, content in files.items():
        target = candidate/name; target.parent.mkdir(parents=True,exist_ok=True)
        with target.open('xb') as stream: stream.write(content)
        os.chmod(target,0o644)
    command(['cp','-a',str(previous/'agent/node_modules'),str(candidate/'agent/node_modules')],timeout=300)
    need(manifest(candidate/'agent/node_modules',True) == dependencies,'LINUX_DEPENDENCY_COPY_MISMATCH')
    (candidate/'private').symlink_to(PRIVATE,target_is_directory=True)
    for directory, dirs, names in os.walk(candidate,followlinks=False):
        for name in list(dirs):
            item = pathlib.Path(directory)/name
            if item.is_symlink() or item == candidate/'agent/node_modules': dirs.remove(name)
        os.chmod(directory,0o755)
        for name in names:
            file = pathlib.Path(directory)/name
            if not file.is_symlink(): os.chmod(file,0o755 if file.stat().st_mode & 0o111 else 0o644)
    for file in sorted((candidate/'agent/src').glob('*.mjs')): command([NODE,'--check',str(file)])
    command(['sudo','-n','-u','yfn-workbench',NODE,'--input-type=module','-e',"await import('./src/server.mjs'); console.log('MODULE_IMPORT_OK')"],cwd=candidate/'agent',timeout=60)
    candidate_guard(p); baseline_guard(p,previous)
    return {'candidatePath':str(candidate),'currentUnchanged':True,'publicFilesVerified':len(p['manifest']['files']),'serverPreservedFiles':len(preserved),'linuxDependencyEntries':len(dependencies),'dependencyBytesVerified':True,'sourceSyntaxAndImportPassed':True,'privateFilesUploaded':0,'servicesRestarted':[]}

def idle_guard(p):
    health = agent('/health'); sessions = agent('/sessions').get('sessions')
    need(health.get('status') == 'ok' and isinstance(sessions,list),'AGENT_IDLE_PROBE_INVALID')
    need(len(sessions) == p['sessionCount'] and all(item.get('state') == 'idle' for item in sessions),'AGENT_BUSY_OR_SESSION_CHANGED')
    if 'activeRequests' in health: need(health['activeRequests'] == 0,'AGENT_ACTIVE_REQUESTS')
    sockets = command(['ss','-Htn','state','established','sport = :5091'])
    need(not sockets,'AGENT_CONNECTIONS_ACTIVE_NO_RESTART')
    return {'idleSessions':len(sessions),'activeRequestsProvided':'activeRequests' in health,'establishedAgentConnections':0}
def switch(target, p):
    temporary = BASE/('.current-'+p['releaseId'])
    need(not temporary.exists() and not temporary.is_symlink(),'TEMPORARY_LINK_EXISTS_RECONCILE')
    temporary.symlink_to(target,target_is_directory=True); os.replace(temporary,BASE/'current')
def health_wait(required_new):
    for attempt in range(25):
        try:
            health = agent('/health')
            if health.get('status') == 'ok' and (not required_new or (health.get('workspaceNext') is True and health.get('knowledgeBase') is True and health.get('activeRequests') == 0)): return health
        except RuntimeError: pass
        time.sleep(1)
    raise RuntimeError('AGENT_HEALTH_TIMEOUT')
def activate(p):
    previous = previous_guard(p); baseline_guard(p,previous)
    incoming = incoming_path(p)
    need(read_json(incoming/'03-install.json').get('ok') is True,'INSTALL_RECEIPT_MISSING')
    need(not (incoming/'04-started.json').exists(),'ACTIVATION_ALREADY_STARTED_RECONCILE')
    candidate = candidate_guard(p)
    installed = read_json(incoming/'03-install.json')
    need(installed.get('dependencyBytesVerified') is True,'DEPENDENCIES_NOT_VERIFIED')
    idle_guard(p); time.sleep(2); idle = idle_guard(p)
    baseline_guard(p,previous)
    save(incoming/'04-started.json',{'previous':str(previous),'candidate':str(candidate),'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'idleGuard':idle})
    changed = False
    try:
        command(['systemctl','stop',UNITS[2]],timeout=60)
        need(service(UNITS[2]).get('MainPID') == '0','AGENT_STOP_NOT_CONFIRMED')
        host_guard(p); need(private_summary() == p['agentPrivate'],'PRIVATE_DATA_CHANGED_DURING_STOP')
        need((BASE/'current').resolve(strict=True) == previous,'CURRENT_CHANGED_DURING_STOP')
        switch(candidate,p); changed = True
        command(['systemctl','start',UNITS[2]],timeout=60)
        health = health_wait(True)
        need(isinstance(agent('/workspace'),dict) and isinstance(agent('/knowledge-base'),dict),'REQUIRED_ENDPOINT_INVALID')
        services = baseline_guard(p,candidate,False)
        need(services[UNITS[2]]['MainPID'] != p['services'][UNITS[2]]['MainPID'],'AGENT_PID_NOT_CHANGED')
        need(pathlib.Path('/proc/'+services[UNITS[2]]['MainPID']+'/cwd').resolve() == candidate/'agent','AGENT_NOT_RUNNING_CANDIDATE')
        return {'activated':True,'rolledBack':False,'previousRelease':previous.name,'agentHealth':{k:health[k] for k in ('status','workspaceNext','knowledgeBase','activeRequests')},'idleGuard':idle,'services':services,'servicesRestarted':[UNITS[2]],'agentPrivate':private_summary(),'configurationPreserved':True,'containersPreserved':True}
    except Exception:
        # Code-only rollback. Shared private data is never restored or overwritten.
        rollback_ok = False
        try:
            need((BASE/'current').resolve(strict=True) in (previous,candidate),'ROLLBACK_CURRENT_CHANGED')
            command(['systemctl','stop',UNITS[2]],timeout=60)
            if changed: switch(previous,p)
            command(['systemctl','start',UNITS[2]],timeout=60)
            health_wait(False); rollback_ok = (BASE/'current').resolve(strict=True) == previous
        except Exception: pass
        return {'ok':False,'activated':False,'rolledBack':rollback_ok,'code':'ACTIVATION_FAILED_CODE_ROLLED_BACK' if rollback_ok else 'ACTIVATION_FAILED_RECOVERY_REQUIRED','privateDataRestored':False}

def verify(p):
    host_guard(p); candidate = candidate_guard(p)
    need((BASE/'current').resolve(strict=True) == candidate,'CURRENT_NOT_CANDIDATE')
    services = baseline_guard(p,candidate,False)
    activated = read_json(incoming_path(p)/'04-activate.json')
    need(activated.get('activated') is True and services[UNITS[2]] == activated['services'][UNITS[2]], 'AGENT_RESTARTED_SINCE_ACTIVATION')
    need('if ($host != "42.194.143.38") { return 444; }' in (BASE/'nginx.conf').read_text(), 'GATEWAY_HOST_RULE_UNEXPECTED')
    health = health_wait(True); sessions = agent('/sessions')['sessions']
    need(len(sessions) == p['sessionCount'] and all(row.get('state') == 'idle' for row in sessions),'SESSION_PRESERVATION_FAILED')
    models = read_json(DATA/'models.json'); metadata = {'revision':models.get('revision'),'channels':len(models.get('channels',[]))}
    need(metadata == p['modelMetadata'],'MODEL_METADATA_CHANGED')
    workspace = agent('/workspace'); kb = agent('/knowledge-base')
    need(isinstance(workspace,dict) and isinstance(kb,dict),'REQUIRED_ENDPOINTS_INVALID')
    code, data = http('http://127.0.0.1:5080/api/health')
    need(code == 200 and json.loads(data).get('status') == 'ok','API_NOT_HEALTHY')
    need(pathlib.Path('/proc/'+services[UNITS[2]]['MainPID']+'/cwd').resolve() == candidate/'agent','AGENT_CWD_NOT_CANDIDATE')
    frontend = {name[9:]:value for name,value in p['manifest']['files'].items() if name.startswith('frontend/')}
    served = 0
    for name, expected in frontend.items():
        code, data = http('http://127.0.0.1:18080/'+name)
        need(code == 200 and {'bytes':len(data),'sha256':sha(data)} == expected,'WEB_ASSET_BYTES_MISMATCH')
        served += 1
    protected_status, _ = http('http://127.0.0.1:18080/api/agent/workspace')
    need(protected_status == 401,'ANONYMOUS_AGENT_NOT_PROTECTED')
    return {'readOnly':True,'checks':{'requiredAgentHealth':True,'workspace200':True,'knowledgeBase200':True,'sessionsIdleAndPreserved':True,'modelsPreserved':True,'privateBytesPreserved':True,'configurationBytesPreserved':True,'apiHealthyAndIdentityPreserved':True,'webIdentityPreserved':True,'containersIdentityPreserved':True,'backendBytesPreserved':True,'agentCwdCandidate':True,'publicRuntimeBytesVerified':True,'allFrontendFilesServedExactly':True,'anonymousAgent401':True},'frontendFilesServed':served,'agentHealth':{k:health[k] for k in ('status','workspaceNext','knowledgeBase','activeRequests')},'sessionCount':len(sessions),'modelMetadata':metadata,'agentPrivate':private_summary(),'services':services,'containers':container_states(),'realModelCalls':0,'businessQueries':0,'collectorOperations':0,'privateFilesUploaded':0}

def main(phase,p):
    result = None
    receipt_names = {'upload':'02-upload.json','install':'03-install.json','activate':'04-activate.json','verify':'05-verify.json'}
    try:
        need(phase in receipt_names,'UNKNOWN_PHASE')
        incoming = incoming_path(p); receipt = incoming/receipt_names[phase]
        need(not receipt.exists(),'REMOTE_RECEIPT_EXISTS_DO_NOT_REPLAY')
        payload = {'upload':upload,'install':install,'activate':activate,'verify':verify}[phase](p)
        result = {'ok':True,'phase':phase,'releaseId':p['releaseId'],'observedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),**payload}
        if phase != 'verify': save(receipt,result)
    except Exception as error:
        code = str(error) if isinstance(error,RuntimeError) and re.fullmatch('[A-Z0-9_]+',str(error)) else 'REMOTE_PHASE_FAILED_DETAILS_REDACTED'
        result = {'ok':False,'phase':phase,'code':code,'releaseId':p.get('releaseId'),'reconcileBeforeRetry':True}
    print(json.dumps(result,ensure_ascii=False))
