# Frontend-only incremental release. Existing API/Agent/web processes and shared private data remain untouched.
# Preceded by the reviewed read-only/common functions from agent-ui-remote.py (before archive_files).
MACHINE = '54463079ba5edae35d5cbf1d4797402e152da231434e0738c97f9abfa0cd730b'

def identity(p):
    need(sha(pathlib.Path('/etc/machine-id').read_bytes()) == MACHINE, 'HOST_IDENTITY_MISMATCH')
    need(read_json(BASE/'deployment-owner.json').get('machineFingerprint') == MACHINE, 'DEPLOYMENT_OWNER_MISMATCH')
    current = (BASE/'current').resolve(strict=True)
    need(current.parent == BASE/'releases' and not current.is_symlink(), 'CURRENT_PATH_INVALID')
    need((current/'private').is_symlink() and (current/'private').resolve(strict=True) == PRIVATE, 'SHARED_PRIVATE_LINK_CHANGED')
    return current

def other_snapshot(release):
    files = {}
    for child in sorted(release.iterdir()):
        if child.name in ('frontend','private','release-manifest.json'): continue
        need(not child.is_symlink(), 'PUBLIC_ROOT_LINK_NOT_ALLOWED')
        if child.is_dir():
            for name, value in manifest(child, child.name == 'agent').items(): files[child.name+'/'+name] = value
        else:
            need(child.is_file(), 'PUBLIC_ROOT_TYPE_INVALID')
            data = child.read_bytes(); files[child.name] = {'bytes':len(data),'sha256':sha(data)}
    # Dependency links must remain specifically within node_modules, not just the Agent folder.
    manifest(release/'agent/node_modules', True)
    return {'files':len(files),'sha256':tree_digest(files)}

def states():
    services = {unit:service(unit) for unit in UNITS}
    need(all(item.get('ActiveState') == 'active' for item in services.values()), 'SERVICE_NOT_ACTIVE')
    cwd = {}
    for unit, item in services.items():
        need(re.fullmatch('[1-9][0-9]*',item.get('MainPID','')) is not None, 'SERVICE_PID_INVALID')
        cwd[unit] = str(pathlib.Path('/proc/'+item['MainPID']+'/cwd').resolve(strict=True))
    return services, cwd

def guard(p, expected):
    need(identity(p) == expected, 'CURRENT_CHANGED_RECONCILE')
    need(configuration_digest() == p['protectedConfigurationsSha256'], 'CONFIGURATION_CHANGED_RECONCILE')
    need(private_summary() == p['agentPrivate'], 'USER_DATA_CHANGED_RECONCILE_NEVER_RESTORE')
    services, cwd = states()
    need(services == p['services'] and cwd == p['processCwd'], 'SERVICE_IDENTITY_CHANGED_RECONCILE')
    need(container_states() == p['containers'], 'CONTAINER_IDENTITY_CHANGED_RECONCILE')
    need(other_snapshot(expected) == p['otherPublic'], 'NONFRONTEND_PUBLIC_BYTES_CHANGED')
    return services

def preflight(p):
    current = identity(p)
    need(str(current) == p['expectedCurrent'], 'UNEXPECTED_CURRENT_RELEASE')
    old_manifest = current/'release-manifest.json'
    need(sha(old_manifest.read_bytes()) == p['previousManifestSha256'], 'PREVIOUS_MANIFEST_CHANGED')
    old = read_json(old_manifest)
    need(manifest(current/'frontend') == {name[9:]:value for name,value in old['files'].items() if name.startswith('frontend/')}, 'ACTIVE_FRONTEND_CHANGED')
    for name, value in old['files'].items():
        if name.startswith('agent/'):
            data = (current/name).read_bytes(); need({'bytes':len(data),'sha256':sha(data)} == value, 'ACTIVE_AGENT_CHANGED')
    health = agent('/health')
    need(health.get('status') == 'ok' and health.get('workspaceNext') is True and health.get('knowledgeBase') is True, 'AGENT_REQUIRED_CAPABILITIES_UNAVAILABLE')
    need(isinstance(agent('/workspace'),dict) and isinstance(agent('/knowledge-base'),dict), 'REQUIRED_GET_INVALID')
    code, body = http('http://127.0.0.1:5080/api/health')
    need(code == 200 and json.loads(body).get('status') == 'ok', 'API_NOT_HEALTHY')
    services, cwd = states(); sessions = agent('/sessions')['sessions']; models = read_json(DATA/'models.json')
    return {'readOnly':True,'previous':str(current),'machineFingerprint':MACHINE,'protectedConfigurationsSha256':configuration_digest(),'agentPrivate':private_summary(),
      'otherPublic':other_snapshot(current),'agentSourceSha256':tree_digest(manifest(current/'agent/src')),'previousFrontendSha256':tree_digest(manifest(current/'frontend')),
      'services':services,'processCwd':cwd,'containers':container_states(),'sessionCount':len(sessions),'runningSessions':sum(item.get('state') != 'idle' for item in sessions),
      'modelMetadata':{'revision':models.get('revision'),'channels':len(models.get('channels',[]))},'agentHealth':{key:health.get(key) for key in ('status','workspaceNext','knowledgeBase','activeRequests')},
      'freeBytes':os.statvfs(BASE).f_bavail*os.statvfs(BASE).f_frsize,'applicationFilesWritten':0,'servicesRestarted':[]}

def incoming(p):
    need(re.fullmatch(r'agent-data-permission-[0-9]{8}T[0-9]{6}Z',p['releaseId']) is not None, 'RELEASE_ID_INVALID')
    return BASE/'incoming'/p['releaseId']

def archive(p, data):
    need(len(data) == p['archiveBytes'] and sha(data) == p['archiveSha256'], 'ARCHIVE_HASH_MISMATCH')
    files = {}; expected = set(p['manifest']['files']) | {'release-manifest.json'}
    with tarfile.open(fileobj=io.BytesIO(data),mode='r:gz') as tar:
        for item in tar.getmembers():
            need(item.isfile() and not item.issym() and not item.islnk() and item.name in expected and item.name not in files and item.size < 20*1024*1024, 'NONPUBLIC_ARCHIVE_MEMBER')
            content = tar.extractfile(item).read()
            if item.name == 'release-manifest.json': need(sha(content) == p['manifestSha256'] and json.loads(content) == p['manifest'], 'MANIFEST_MISMATCH')
            else:
                need(re.fullmatch(r'frontend/(index\.html|mcp/catalog\.json|assets/[A-Za-z0-9_.-]+\.(js|css|woff2?|ttf|svg|png|jpe?g|webp|gif|ico))',item.name) is not None, 'FRONTEND_ALLOWLIST_VIOLATION')
                need({'bytes':len(content),'sha256':sha(content)} == p['manifest']['files'][item.name], 'PUBLIC_FILE_HASH_MISMATCH')
            files[item.name] = content
    need(set(files) == expected, 'ARCHIVE_MEMBERS_MISMATCH')
    secrets = secret_values()
    for content in files.values():
        need(not any(value in content for value in secrets),'SECRET_IN_PUBLIC_PACKAGE_DETAILS_REDACTED')
        need(not re.search(rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',content),'PRIVATE_KEY_IN_PUBLIC_PACKAGE')
    return files

def save_receipt(file, value):
    with file.open('x',encoding='utf-8') as stream:
        json.dump(value,stream,ensure_ascii=False,indent=2); stream.write('\n'); stream.flush(); os.fsync(stream.fileno())
    os.chmod(file,0o600)

def upload(p):
    previous = pathlib.Path(p['previous']); guard(p,previous)
    need(tree_digest(manifest(previous/'frontend')) == p['previousFrontendSha256'], 'ACTIVE_FRONTEND_CHANGED')
    target = incoming(p); need(not target.exists() and not target.is_symlink(),'INCOMING_EXISTS_RECONCILE_DO_NOT_REPLAY')
    data = sys.stdin.buffer.read(p['archiveBytes']+1); files = archive(p,data)
    need(not target.parent.is_symlink(),'INCOMING_PARENT_LINK')
    target.parent.mkdir(exist_ok=True); target.mkdir(mode=0o700)
    with (target/'release.tar.gz').open('xb') as stream: stream.write(data); stream.flush(); os.fsync(stream.fileno())
    os.chmod(target/'release.tar.gz',0o600)
    return {'uploadedBytes':len(data),'archiveSha256':sha(data),'publicMembers':len(files),'privateFilesUploaded':0,'secretScanPassed':True,'currentUnchanged':True,'servicesRestarted':[]}

def candidate_guard(p):
    candidate = BASE/'releases'/p['releaseId']
    need(candidate.is_dir() and not candidate.is_symlink(),'CANDIDATE_MISSING')
    need((candidate/'private').is_symlink() and (candidate/'private').resolve(strict=True) == PRIVATE,'CANDIDATE_PRIVATE_LINK_CHANGED')
    need(sha((candidate/'release-manifest.json').read_bytes()) == p['manifestSha256'],'CANDIDATE_MANIFEST_CHANGED')
    need(manifest(candidate/'frontend') == {name[9:]:value for name,value in p['manifest']['files'].items()},'CANDIDATE_FRONTEND_MISMATCH')
    need(other_snapshot(candidate) == p['otherPublic'],'CANDIDATE_SERVER_FILES_NOT_PRESERVED')
    return candidate

def install(p):
    previous = pathlib.Path(p['previous']); guard(p,previous)
    target = incoming(p); need(read_json(target/'02-upload.json').get('ok') is True,'UPLOAD_NOT_CONFIRMED')
    candidate = BASE/'releases'/p['releaseId']; need(not candidate.exists() and not candidate.is_symlink(),'CANDIDATE_EXISTS_RECONCILE_DO_NOT_REPLAY')
    files = archive(p,(target/'release.tar.gz').read_bytes())
    need(os.statvfs(BASE).f_bavail*os.statvfs(BASE).f_frsize > 2*1024*1024*1024,'INSUFFICIENT_DISK_SPACE')
    candidate.mkdir(mode=0o755)
    for child in sorted(previous.iterdir()):
        if child.name in ('frontend','private','release-manifest.json'): continue
        command(['cp','-a',str(child),str(candidate/child.name)],timeout=180)
    for name, content in files.items():
        file = candidate/name; file.parent.mkdir(parents=True,exist_ok=True)
        with file.open('xb') as stream: stream.write(content)
        os.chmod(file,0o644)
    (candidate/'private').symlink_to(PRIVATE,target_is_directory=True)
    candidate_guard(p); guard(p,previous)
    return {'candidatePath':str(candidate),'frontendFilesVerified':len(p['manifest']['files']),'serverPreserved':p['otherPublic'],'currentUnchanged':True,'privateFilesUploaded':0,'servicesRestarted':[]}

def switch(p, target):
    temporary = BASE/('.current-'+p['releaseId'])
    need(not temporary.exists() and not temporary.is_symlink(),'TEMPORARY_LINK_EXISTS_RECONCILE')
    temporary.symlink_to(target,target_is_directory=True); os.replace(temporary,BASE/'current')

def verify(p):
    candidate = candidate_guard(p); services = guard(p,candidate)
    health = agent('/health'); sessions = agent('/sessions')['sessions']; models = read_json(DATA/'models.json')
    need(health.get('status') == 'ok' and health.get('workspaceNext') is True and health.get('knowledgeBase') is True,'AGENT_HEALTH_INVALID')
    need(isinstance(agent('/workspace'),dict) and isinstance(agent('/knowledge-base'),dict),'REQUIRED_ENDPOINTS_INVALID')
    need(len(sessions) == p['sessionCount'],'SESSION_COUNT_CHANGED_RECONCILE')
    need({'revision':models.get('revision'),'channels':len(models.get('channels',[]))} == p['modelMetadata'],'MODEL_METADATA_CHANGED')
    code, body = http('http://127.0.0.1:5080/api/health'); need(code == 200 and json.loads(body).get('status') == 'ok','API_NOT_HEALTHY')
    for name, value in p['manifest']['files'].items():
        code, content = http('http://127.0.0.1:18080/'+name[9:])
        need(code == 200 and {'bytes':len(content),'sha256':sha(content)} == value,'SERVED_FRONTEND_BYTES_MISMATCH')
    need(http('http://127.0.0.1:18080/api/agent/workspace')[0] == 401,'ANONYMOUS_AGENT_NOT_PROTECTED')
    need(http('http://127.0.0.1:18080/private/agent/models.json')[0] == 404,'PRIVATE_PATH_NOT_DENIED')
    return {'readOnly':True,'checks':{'frontendExact':True,'allFrontendServedExactly':True,'apiAndAgentPublicFilesPreserved':True,'allServiceIdentitiesAndCwdPreserved':True,'containersPreserved':True,'configurationPreserved':True,'privateBytesPreserved':True,'sessionsPreserved':True,'modelsPreserved':True,'apiHealthy':True,'agentHealthy':True,'requiredEndpoints200':True,'anonymousAgent401':True,'privatePath404':True},'frontendFilesServed':len(p['manifest']['files']),'services':services,'processCwd':p['processCwd'],'agentHealth':{key:health.get(key) for key in ('status','workspaceNext','knowledgeBase','activeRequests')},'sessionCount':len(sessions),'modelMetadata':p['modelMetadata'],'agentPrivate':private_summary(),'servicesRestarted':[],'privateFilesUploaded':0,'realModelCalls':0,'businessQueries':0,'collectorOperations':0}

def activate(p):
    previous = pathlib.Path(p['previous']); guard(p,previous); candidate = candidate_guard(p); target = incoming(p)
    need(read_json(target/'03-install.json').get('ok') is True,'INSTALL_NOT_CONFIRMED')
    need(not (target/'04-started.json').exists(),'ACTIVATION_ALREADY_STARTED_RECONCILE')
    save_receipt(target/'04-started.json',{'previous':str(previous),'candidate':str(candidate),'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'servicesRestarted':[]})
    switched = False
    try:
        switch(p,candidate); switched = True
        result = verify(p)
        return {**result,'readOnly':False,'verificationReadOnly':True,'activated':True,'rolledBack':False,'previousRelease':previous.name}
    except Exception:
        rolled_back = False
        try:
            need((BASE/'current').resolve(strict=True) in (previous,candidate),'ROLLBACK_CURRENT_CHANGED')
            if switched: switch(p,previous)
            rolled_back = (BASE/'current').resolve(strict=True) == previous and states()[0] == p['services']
        except Exception: pass
        return {'ok':False,'activated':False,'rolledBack':rolled_back,'code':'FRONTEND_ACTIVATION_FAILED_LINK_ROLLED_BACK' if rolled_back else 'FRONTEND_ACTIVATION_FAILED_RECONCILE','servicesRestarted':[],'privateDataRestored':False}

def main(phase,p):
    names = {'upload':'02-upload.json','install':'03-install.json','activate':'04-activate.json'}
    try:
        if phase in names: need(not (incoming(p)/names[phase]).exists(),'REMOTE_RECEIPT_EXISTS_DO_NOT_REPLAY')
        need(phase in ('preflight','upload','install','activate','verify'),'UNKNOWN_PHASE')
        result = {'ok':True,'phase':phase,'observedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'releaseId':p.get('releaseId'),**{'preflight':preflight,'upload':upload,'install':install,'activate':activate,'verify':verify}[phase](p)}
        if phase in names: save_receipt(incoming(p)/names[phase],result)
    except Exception as error:
        code = str(error) if isinstance(error,RuntimeError) and re.fullmatch('[A-Z0-9_]+',str(error)) else 'FRONTEND_PHASE_FAILED_DETAILS_REDACTED'
        result = {'ok':False,'phase':phase,'releaseId':p.get('releaseId'),'code':code,'reconcileBeforeRetry':True}
    print(json.dumps(result,ensure_ascii=False))
