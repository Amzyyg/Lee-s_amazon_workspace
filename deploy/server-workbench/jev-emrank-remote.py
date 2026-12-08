# Appended to the existing strict-host agent-ui-remote.py helpers. JEV-only release; never invoke Agent mutations.
import base64, urllib.parse

def jev_public(root):
    out = {}
    for directory, dirs, names in os.walk(root, followlinks=False):
        folder = pathlib.Path(directory)
        for name in list(dirs):
            item = folder/name
            if item in (root/'private', root/'agent/node_modules'): dirs.remove(name)
            else: need(not item.is_symlink(), 'PUBLIC_DIRECTORY_LINK')
        for name in names:
            file = folder/name
            need(file.is_file() and not file.is_symlink(), 'PUBLIC_FILE_TYPE_INVALID')
            out[file.relative_to(root).as_posix()] = {'bytes':file.stat().st_size, 'sha256':sha(file.read_bytes())}
    return out

def jev_guard(p, current, changed=False):
    host_guard(p)
    need((BASE/'current').resolve(strict=True) == current, 'CURRENT_CHANGED_RECONCILE')
    need((current/'private').resolve(strict=True) == PRIVATE, 'PRIVATE_LINK_CHANGED')
    need(sha((PRIVATE/'ai-models.json').read_bytes()) == p['modelFileSha256'], 'MODEL_CONFIGURATION_CHANGED')
    states = {unit:service(unit) for unit in UNITS}
    for unit in UNITS:
        need(states[unit]['ActiveState'] == 'active', 'SERVICE_NOT_ACTIVE')
        if not changed or unit != UNITS[0]: need(states[unit] == p['services'][unit], 'UNEXPECTED_SERVICE_CHANGE')
    need(container_states() == p['containers'], 'DATA_CONTAINERS_CHANGED')
    return states

def jev_api(route):
    need(route in ('/api/health', '/api/model-settings') or route.startswith('/api/ads/jev/options?'), 'READ_ROUTE_NOT_ALLOWED')
    key = read_json(PRIVATE/'backend.local.json')['LocalPreview']['Key']
    code, body = http('http://127.0.0.1:5080'+route, {'X-Yfn-Local-Key':key, 'X-Yfn-Internal-Service':'agent'})
    need(code == 200, 'READ_ROUTE_NOT_200')
    return json.loads(body)

def jev_expected(p):
    return {**p['preservedPublic'], **p['manifest']['files'], 'release-manifest.json':{'bytes':p['manifestBytes'], 'sha256':p['manifestSha256']}}

def jev_step(phase, p):
    previous = pathlib.Path(p['previous'])
    if phase == 'snapshot':
        jev_guard(p, previous)
        need(jev_public(previous) == p['publicFiles'], 'PUBLIC_BASELINE_CHANGED')
        output = io.BytesIO()
        with tarfile.open(fileobj=output, mode='w:gz') as archive:
            for name, expected in sorted(p['publicFiles'].items()):
                if not name.startswith('frontend/'): continue
                content = (previous/name).read_bytes()
                need({'bytes':len(content), 'sha256':sha(content)} == expected, 'SNAPSHOT_FILE_CHANGED')
                info = tarfile.TarInfo(name); info.size = len(content); info.mode = 0o644
                archive.addfile(info, io.BytesIO(content))
        jev_guard(p, previous)
        data = output.getvalue()
        return {'readOnly':True, 'archiveBytes':len(data), 'archiveSha256':sha(data), 'archiveBase64':base64.b64encode(data).decode(), 'frontendFiles':sum(n.startswith('frontend/') for n in p['publicFiles']), 'agentPrivateAtSnapshot':private_summary(), 'agentPrivateWrites':0, 'protectedConfigurationPreserved':True}
    need(re.fullmatch(r'jev-emrank-\d{8}T\d{6}Z', p['releaseId']), 'INVALID_RELEASE_ID')
    incoming, candidate = BASE/'incoming'/p['releaseId'], BASE/'releases'/p['releaseId']
    if phase == 'upload':
        jev_guard(p, previous)
        need(jev_public(previous) == p['previousPublic'], 'PUBLIC_BASELINE_CHANGED')
        need(not incoming.exists(), 'INCOMING_EXISTS_RECONCILE_NO_REPLAY')
        data = sys.stdin.buffer.read(p['archiveBytes']+1)
        files = archive_files(p, data)
        incoming.mkdir(mode=0o700)
        with (incoming/'release.tar.gz').open('xb') as stream:
            stream.write(data); stream.flush(); os.fsync(stream.fileno())
        (incoming/'release.tar.gz').chmod(0o600)
        return {'uploadedBytes':len(data), 'archiveSha256':sha(data), 'members':len(files), 'privateUpload':0, 'servicesRestarted':[]}
    if phase == 'install':
        jev_guard(p, previous)
        need(read_json(incoming/'03-upload.json')['ok'], 'UPLOAD_RECEIPT_REQUIRED')
        need(jev_public(previous) == p['previousPublic'], 'PUBLIC_BASELINE_CHANGED')
        need(not candidate.exists(), 'CANDIDATE_EXISTS_RECONCILE_NO_REPLAY')
        need(os.statvfs(BASE).f_bavail*os.statvfs(BASE).f_frsize > 1024*1024*1024, 'INSUFFICIENT_DISK')
        files = archive_files(p, (incoming/'release.tar.gz').read_bytes())
        candidate.mkdir(mode=0o755)
        # Copy server-local public implementation and dependencies; no private file crosses this boundary.
        for item in previous.iterdir():
            if item.name in ('private', 'release-manifest.json'): continue
            need(not item.is_symlink(), 'UNEXPECTED_ROOT_LINK')
            command(['cp', '-a', str(item), str(candidate/item.name)], timeout=240)
        for name, data in files.items():
            file = candidate/name; file.parent.mkdir(parents=True, exist_ok=True)
            need(not file.is_symlink(), 'CANDIDATE_FILE_LINK')
            file.write_bytes(data); file.chmod(0o644)
        (candidate/'private').symlink_to(PRIVATE, target_is_directory=True)
        need(jev_public(candidate) == jev_expected(p), 'CANDIDATE_PUBLIC_FILES_DIFFER')
        jev_guard(p, previous)
        return {'candidate':str(candidate), 'publicFilesChecked':len(jev_expected(p)), 'agentAndOtherFrontendCodePreserved':True, 'configurationPreserved':True, 'servicesRestarted':[]}
    if phase == 'activate':
        jev_guard(p, previous)
        need(read_json(incoming/'04-install.json')['ok'], 'INSTALL_RECEIPT_REQUIRED')
        need(not (incoming/'activation-started.json').exists(), 'ACTIVATION_ALREADY_STARTED_RECONCILE')
        need(jev_public(candidate) == jev_expected(p), 'CANDIDATE_PUBLIC_FILES_DIFFER')
        # No model request or long business request may be interrupted by the API-only restart.
        for _ in range(2):
            need(not command(['ss','-Htn','state','established','sport = :5080']), 'API_CONNECTIONS_ACTIVE_RETRY_AFTER_IDLE')
            time.sleep(1)
        jev_guard(p, previous)
        save(incoming/'activation-started.json', {'previous':str(previous), 'candidate':str(candidate)})
        try:
            switch(candidate, p)
            command(['systemctl','restart',UNITS[0]], timeout=60)
            ready = False
            for _ in range(30):
                try:
                    if jev_api('/api/health').get('status') == 'ok': ready = True; break
                except Exception: pass
                time.sleep(1)
            need(ready, 'API_HEALTH_TIMEOUT')
            states = jev_guard(p, candidate, True)
            need(states[UNITS[0]]['MainPID'] != p['services'][UNITS[0]]['MainPID'], 'API_NOT_RESTARTED')
            need(pathlib.Path('/proc/'+states[UNITS[0]]['MainPID']+'/cwd').resolve() == candidate/'backend', 'WRONG_API_CWD')
            return {'activated':True, 'rolledBack':False, 'onlyApiRestarted':True, 'services':states, 'protectedConfigurationPreserved':True, 'agentPrivateWrites':0}
        except Exception:
            need((BASE/'current').resolve() in (previous,candidate), 'ROLLBACK_CURRENT_CHANGED')
            switch(previous, p); command(['systemctl','restart',UNITS[0]], timeout=60)
            raise RuntimeError('ACTIVATION_FAILED_CODE_ROLLED_BACK_CHECK_HEALTH')
    if phase == 'verify':
        states = jev_guard(p, candidate, True)
        need(read_json(incoming/'05-activate.json').get('activated'), 'ACTIVATION_RECEIPT_REQUIRED')
        need(jev_public(candidate) == jev_expected(p), 'LIVE_PUBLIC_FILES_DIFFER')
        settings = jev_api('/api/model-settings')
        fields = ('id','channel','baseUrl','model','enabled','priority')
        metadata = [{k:x.get(k) for k in fields} for x in settings['jev']]
        need(metadata == p['jevCredentials'], 'JEV_SETTINGS_CHANGED')
        options = jev_api('/api/ads/jev/options?'+urllib.parse.urlencode(p['jevScope']))
        offered = options.get('models', [])
        need(options.get('available') is True and len(offered) == 1 and not options.get('unsupported'), 'JEV_CREDENTIAL_STILL_UNAVAILABLE')
        chosen = offered[0]
        need(chosen['credentialId'] == 'mc_59cdf6da3f8b' and chosen['model'] == 'commandcode/jev-1.14.0' and chosen['provider'] == 'emrank' and chosen['endpoint'] == 'https://emrank.tech/v1/decisions' and chosen['selectedByDefault'], 'WRONG_JEV_SELECTION')
        # Formal Host routing, never use the old deployment verifier or public HTTP credentials.
        def web(route):
            code, body = http('http://127.0.0.1:18080'+route)
            need(code == 200, 'FORMAL_HOST_ASSET_NOT_200')
            return body
        index = web('/')
        expected = p['manifest']['files']['frontend/index.html']
        need({'bytes':len(index),'sha256':sha(index)} == expected, 'SERVED_INDEX_MISMATCH')
        served = []
        for name in p['verifyAssets']:
            data = web('/'+name[9:]); expected = p['manifest']['files'][name]
            need({'bytes':len(data),'sha256':sha(data)} == expected, 'SERVED_ASSET_BYTES_MISMATCH')
            served.append(name)
        need(http('http://127.0.0.1:18080/api/model-settings')[0] == 401, 'ANONYMOUS_SETTINGS_NOT_REJECTED')
        need(http('http://127.0.0.1:5080/api/model-settings')[0] == 401, 'DIRECT_SETTINGS_NOT_REJECTED')
        jev_guard(p, candidate, True)
        return {'verified':True,'readOnly':True,'jevOptions':options,'jevCredentials':metadata,'services':states,'containersPreserved':True,'agentPrivateAtVerification':private_summary(),'agentPrivateWrites':0,'protectedConfigurationPreserved':True,'publicFilesVerified':len(jev_expected(p)),'formalHostAssetsVerified':served,'onlyApiRestarted':True,'anonymousSettingsStatus':401,'directSettingsStatus':401,'inferenceCalls':0,'collectorOperations':0,'configurationWrites':0,'databaseWrites':0}
    raise RuntimeError('UNKNOWN_PHASE')

def jev_main(phase, p):
    try:
        out = {'ok':True,'phase':phase,'observedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),**jev_step(phase,p)}
        if phase in ('upload','install','activate'):
            names = {'upload':'03-upload.json','install':'04-install.json','activate':'05-activate.json'}
            save(BASE/'incoming'/p['releaseId']/names[phase], out)
    except Exception as error:
        out = {'ok':False,'phase':phase,'code':str(error) if isinstance(error,RuntimeError) and re.fullmatch('[A-Z0-9_]+',str(error)) else 'STEP_FAILED_'+type(error).__name__,'detailsRedacted':True,'reconcileBeforeRetry':True}
    print(json.dumps(out,ensure_ascii=True))
