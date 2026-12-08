# Common strict host/config/archive/Agent helpers are prepended from the reviewed agent-ui-remote.py.
# This batch changes frontend and API only. Never imports collectors or creates services/migrations.
MACHINE = '54463079ba5edae35d5cbf1d4797402e152da231434e0738c97f9abfa0cd730b'
EXPECTED_CURRENT = 'agent-ui-20261116T020333Z'
SAMPLE_BODY = {'adType':'all','campaignState':'enabled','targetingMode':'all','preset':'custom','startDate':'2026-11-09','endDate':'2026-11-15','shopIds':[],'siteIds':['49'],'campaignText':'','campaignIds':['106880036415071'],'portfolioIds':[],'ownerIds':[],'asinText':'','skuText':'','comparisonEnabled':False,'displayCurrency':'CNY','sort':{'field':'cost','direction':'desc'},'page':1,'pageSize':50}
SAMPLES = [('campaigns','/api/ads/campaigns/query',SAMPLE_BODY),('overview','/api/ads/overview/query',SAMPLE_BODY),('diagnostics','/api/business-diagnostics/asin?sourceAccount=jijia-main&marketId=49&asin=B0FWR3LSTR&endDate=2026-11-15&displayCurrency=original',None)]

def current():
    value = (BASE/'current').resolve(strict=True)
    need(value.parent == BASE/'releases' and not value.is_symlink(),'CURRENT_PATH_INVALID')
    return value

def api_request(route, body=None):
    need(route == '/api/health' or any(route == item[1] for item in SAMPLES),'BUSINESS_ROUTE_NOT_APPROVED')
    key = read_json(PRIVATE/'backend.local.json')['LocalPreview']['Key']
    headers = {'X-Yfn-Local-Key':key,'X-Yfn-Internal-Service':'agent','Content-Type':'application/json','Connection':'close'}
    request = urllib.request.Request('http://127.0.0.1:5080'+route,data=None if body is None else json.dumps(body,separators=(',',':')).encode(),headers=headers,method='GET' if body is None else 'POST')
    start = time.monotonic()
    try:
        with urllib.request.urlopen(request,timeout=90) as response:
            data = response.read(4*1024*1024+1); code = response.status
        need(len(data)<=4*1024*1024,'BUSINESS_RESPONSE_TOO_LARGE')
        value = json.loads(data)
        need(code == 200 and isinstance(value,dict),'BUSINESS_SAMPLE_INVALID')
        return {'status':code,'wallMs':round((time.monotonic()-start)*1000,2),'bytes':len(data),'sha256':sha(data),'body':value}
    except RuntimeError: raise
    except Exception: raise RuntimeError('API_SAMPLE_FAILED_DETAILS_REDACTED')

def service_cwds(states):
    return {unit:str(pathlib.Path('/proc/'+value['MainPID']+'/cwd').resolve()) for unit,value in states.items()}

def idle_agent():
    health = agent('/health'); rows = agent('/sessions').get('sessions')
    need(health.get('status') == 'ok' and health.get('activeRequests') == 0,'AGENT_ACTIVE_NO_API_RESTART')
    need(isinstance(rows,list) and all(row.get('state') == 'idle' for row in rows),'AGENT_SESSION_ACTIVE')
    need(not command(['ss','-Htn','state','established','sport = :5091']),'AGENT_CONNECTION_ACTIVE')
    return len(rows)

def kept_roots(release):
    for item in sorted(release.iterdir()):
        if item.name in ('backend','frontend','private','release-manifest.json'): continue
        need(not item.is_symlink(),'PRESERVED_ROOT_LINK')
        yield item

def kept_files(release):
    result = {}
    for item in kept_roots(release):
        if item.is_dir():
            for name,value in manifest(item,True).items(): result[(item.relative_to(release)/name).as_posix()] = value
        else:
            need(item.is_file(),'PRESERVED_ROOT_INVALID')
            data=item.read_bytes(); result[item.relative_to(release).as_posix()]={'bytes':len(data),'sha256':sha(data)}
    return result

def preflight():
    need(sha(pathlib.Path('/etc/machine-id').read_bytes())==MACHINE,'MACHINE_ID_MISMATCH')
    need(read_json(BASE/'deployment-owner.json').get('machineFingerprint')==MACHINE,'OWNER_ID_MISMATCH')
    release=current(); need(release.name==EXPECTED_CURRENT,'CURRENT_VERSION_CHANGED_RECONCILE')
    need((release/'private').is_symlink() and (release/'private').resolve()==PRIVATE,'PRIVATE_ROOT_INVALID')
    states={unit:service(unit) for unit in UNITS}
    need(all(v.get('ActiveState')=='active' for v in states.values()),'SERVICE_NOT_ACTIVE')
    count=idle_agent(); before=private_summary(); protected=configuration_digest()
    health=api_request('/api/health'); need(health['body'].get('status')=='ok','API_UNHEALTHY')
    responses={name:api_request(route,body) for name,route,body in SAMPLES}
    for route in ('/workspace','/knowledge-base','/assets/skills'): need(isinstance(agent(route),dict),'AGENT_ENDPOINT_INVALID')
    rows=agent('/sessions')['sessions']
    if rows:
        sid=rows[0]['id']; need(re.fullmatch('[A-Za-z0-9_-]+',sid),'SESSION_ID_INVALID')
        need(isinstance(agent('/sessions/'+sid+'/task-context'),dict),'TASK_CONTEXT_INVALID')
        need(isinstance(agent('/sessions/'+sid+'/runs').get('items'),list),'ROOT_RUNS_INVALID')
    need(private_summary()==before and configuration_digest()==protected,'PREFLIGHT_DATA_CHANGED_RECONCILE')
    need({unit:service(unit) for unit in UNITS}==states,'PREFLIGHT_SERVICE_CHANGED')
    models=read_json(DATA/'models.json'); keep=kept_files(release)
    space=os.statvfs(BASE)
    return {'readOnly':True,'machineFingerprint':MACHINE,'releaseId':release.name,'releasePath':str(release),'privateLink':str(PRIVATE),'services':states,'serviceCwds':service_cwds(states),'containers':container_states(),'agentPrivate':before,'sessionCount':count,'modelMetadata':{'revision':models.get('revision'),'channels':len(models.get('channels',[]))},'protectedConfigurationsSha256':protected,'backendFiles':manifest(release/'backend'),'preservedFilesSha256':tree_digest(keep),'preservedFileCount':len(keep),'freeBytes':space.f_bavail*space.f_frsize,'apiHealthy':True,'responses':responses,'businessQueries':3,'realModelCalls':0,'collectorOperations':0,'privateFilesUploaded':0}

def incoming(p):
    need(re.fullmatch(r'performance-[0-9]{8}T[0-9]{6}Z',p['releaseId']),'RELEASE_ID_INVALID')
    return BASE/'incoming'/p['releaseId']

def baseline(p, expected_current, api_changed=False):
    host_guard(p); need(current()==expected_current,'CURRENT_CHANGED_RECONCILE')
    need(private_summary()==p['agentPrivate'],'AGENT_PRIVATE_CHANGED_RECONCILE')
    need((expected_current/'private').resolve()==PRIVATE,'PRIVATE_LINK_CHANGED')
    states={unit:service(unit) for unit in UNITS}
    for unit in UNITS:
        need(states[unit].get('ActiveState')=='active','SERVICE_NOT_ACTIVE')
        if not api_changed or unit!=UNITS[0]: need(states[unit]==p['services'][unit],'KEPT_SERVICE_CHANGED')
    cwds=service_cwds(states)
    for unit in UNITS[1:]: need(cwds[unit]==p['serviceCwds'][unit],'KEPT_CWD_CHANGED')
    need(container_states()==p['containers'],'DATA_CONTAINER_CHANGED')
    need(tree_digest(kept_files(expected_current))==p['preservedFilesSha256'],'AGENT_OR_SERVER_CODE_CHANGED')
    if not api_changed: need(manifest(expected_current/'backend')==p['backendFiles'],'OLD_BACKEND_CHANGED')
    return states

def upload(p):
    old=pathlib.Path(p['previous']); baseline(p,old)
    dest=incoming(p); need(not dest.exists(),'UPLOAD_EXISTS_RECONCILE')
    data=sys.stdin.buffer.read(p['archiveBytes']+1); files=archive_files(p,data)
    need(not dest.parent.is_symlink(),'INCOMING_PARENT_LINK'); dest.parent.mkdir(exist_ok=True); dest.mkdir(mode=0o700)
    with (dest/'release.tar.gz').open('xb') as stream: stream.write(data); stream.flush(); os.fsync(stream.fileno())
    os.chmod(dest/'release.tar.gz',0o600)
    return {'uploadedBytes':len(data),'archiveSha256':sha(data),'publicMembers':len(files),'secretScanPassed':True,'privateFilesUploaded':0,'currentUnchanged':True}

def candidate(p):
    dest=BASE/'releases'/p['releaseId']; need(dest.is_dir() and not dest.is_symlink(),'CANDIDATE_MISSING')
    for name,expected in p['manifest']['files'].items():
        file=dest/name; need(file.is_file() and not file.is_symlink(),'CANDIDATE_FILE_MISSING')
        data=file.read_bytes(); need({'bytes':len(data),'sha256':sha(data)}==expected,'CANDIDATE_BYTES_CHANGED')
    need(sha((dest/'release-manifest.json').read_bytes())==p['manifestSha256'],'CANDIDATE_MANIFEST_CHANGED')
    for folder in ('frontend','backend'):
        expected={name[len(folder)+1:]:value for name,value in p['manifest']['files'].items() if name.startswith(folder+'/')}
        if folder=='backend': expected.update(p['backendPreserved'])
        need(manifest(dest/folder)==expected,'CANDIDATE_MEMBER_SET_CHANGED')
    need(tree_digest(kept_files(dest))==p['preservedFilesSha256'],'SERVER_AGENT_COPY_CHANGED')
    need((dest/'private').is_symlink() and (dest/'private').resolve()==PRIVATE,'CANDIDATE_PRIVATE_LINK_INVALID')
    return dest

def install(p):
    old=pathlib.Path(p['previous']); baseline(p,old); inc=incoming(p)
    need(read_json(inc/'02-upload.json').get('ok') is True,'UPLOAD_NOT_VERIFIED')
    dest=BASE/'releases'/p['releaseId']; need(not dest.exists(),'CANDIDATE_EXISTS_RECONCILE')
    files=archive_files(p,(inc/'release.tar.gz').read_bytes())
    need(os.statvfs(BASE).f_bavail*os.statvfs(BASE).f_frsize>2*1024*1024*1024,'DISK_SPACE_LOW')
    dest.mkdir(mode=0o755)
    for item in kept_roots(old):
        target=dest/item.relative_to(old)
        if item.is_dir(): shutil.copytree(item,target,symlinks=True)
        else: shutil.copy2(item,target)
    (dest/'backend').mkdir()
    for name,expected in p['backendPreserved'].items(): shutil.copy2(old/'backend'/name,dest/'backend'/name)
    for name,data in files.items():
        target=dest/name; target.parent.mkdir(parents=True,exist_ok=True)
        with target.open('xb') as stream: stream.write(data)
        os.chmod(target,0o644)
    for directory,dirs,names in os.walk(dest,followlinks=False):
        if pathlib.Path(directory).is_relative_to(dest/'agent/node_modules'):
            dirs[:]=[]; continue
        os.chmod(directory,0o755)
    (dest/'private').symlink_to(PRIVATE,target_is_directory=True)
    runtime=command([str(BASE/'runtime/dotnet'),'--list-runtimes'])
    need('Microsoft.AspNetCore.App 10.' in runtime and 'Microsoft.NETCore.App 10.' in runtime,'DOTNET_RUNTIME_UNAVAILABLE')
    candidate(p); baseline(p,old)
    return {'candidatePath':str(dest),'publicFilesVerified':len(p['manifest']['files']),'preservedFileCount':p['preservedFileCount'],'serverAgentAndDependenciesCopiedExactly':True,'privateFilesUploaded':0,'currentUnchanged':True,'servicesRestarted':[]}

def switch(target,p):
    link=BASE/('.current-'+p['releaseId']); need(not link.exists() and not link.is_symlink(),'TEMP_LINK_EXISTS_RECONCILE')
    link.symlink_to(target,target_is_directory=True); os.replace(link,BASE/'current')

def wait_api():
    for _ in range(25):
        try:
            code,data=http('http://127.0.0.1:5080/api/health')
            if code==200 and json.loads(data).get('status')=='ok': return
        except Exception: pass
        time.sleep(1)
    raise RuntimeError('API_HEALTH_TIMEOUT')

def response_differences(a,b,path=''):
    if a==b: return []
    if isinstance(a,dict) and isinstance(b,dict):
        out=[]
        for key in sorted(set(a)|set(b)):
            if not path and key=='generatedAt': continue
            if key not in a or key not in b: out.append(path+'/'+key)
            else: out+=response_differences(a[key],b[key],path+'/'+key)
        return out
    if isinstance(a,list) and isinstance(b,list) and len(a)==len(b):
        return sum((response_differences(x,y,path+'/'+str(i)) for i,(x,y) in enumerate(zip(a,b))),[])
    return [path]

def verify_state(p,dest,api_identity=None):
    states=baseline(p,dest,True); candidate(p)
    need(states[UNITS[0]]['MainPID']!=p['services'][UNITS[0]]['MainPID'],'API_PID_NOT_CHANGED')
    need(pathlib.Path('/proc/'+states[UNITS[0]]['MainPID']+'/cwd').resolve()==dest/'backend','API_CWD_NOT_CANDIDATE')
    if api_identity: need(states[UNITS[0]]==api_identity,'API_RESTARTED_AGAIN')
    wait_api(); health=agent('/health'); need(health.get('status')=='ok','AGENT_UNHEALTHY')
    count=idle_agent(); need(count==p['sessionCount'],'SESSION_COUNT_CHANGED')
    models=read_json(DATA/'models.json'); metadata={'revision':models.get('revision'),'channels':len(models.get('channels',[]))}
    need(metadata==p['modelMetadata'],'MODEL_METADATA_CHANGED')
    need(isinstance(agent('/workspace'),dict) and isinstance(agent('/assets/skills'),dict),'AGENT_ENDPOINT_INVALID')
    served=0
    for name,expected in p['manifest']['files'].items():
        if not name.startswith('frontend/'): continue
        code,data=http('http://127.0.0.1:18080/'+name[9:]); need(code==200 and {'bytes':len(data),'sha256':sha(data)}==expected,'SERVED_FRONTEND_MISMATCH'); served+=1
    need(http('http://127.0.0.1:18080/api/agent/workspace')[0]==401,'AGENT_ANONYMOUS_UNPROTECTED')
    need(http('http://127.0.0.1:18080/api/ads/options')[0]==401,'API_ANONYMOUS_UNPROTECTED')
    responses={}; comparisons=[]
    for name,route,body in SAMPLES:
        observed=api_request(route,body); responses[name]=observed
        differences=response_differences(p['sampleBaseline'][name]['body'],observed['body'])
        need(not differences,'BUSINESS_RESPONSE_CHANGED_RECONCILE_'+name.upper())
        comparisons.append({'name':name,'semanticEqual':True,'excludedTopLevelFields':['generatedAt'] if name=='diagnostics' else [],'exactByteEqual':p['sampleBaseline'][name]['sha256']==observed['sha256'],'beforeMs':p['sampleBaseline'][name]['wallMs'],'afterMs':observed['wallMs'],'status':observed['status']})
    baseline(p,dest,True)
    checks={name:True for name in ('newApiHealthy','apiCwdCandidate','apiRuntimeBytesExact','apiPidChangedOnce','agentPidStartCwdPreserved','agentCodeAndLinuxDependenciesPreserved','agentHealthyAndIdle','sessionsPreserved','modelsPreserved','privateBytesPreserved','configurationBytesPreserved','webIdentityPreserved','dataContainerIdentityPreserved','allFrontendBytesServed','anonymousAgent401','anonymousApi401','fixedBusinessResponsesEqual')}
    return {'verificationReadOnly':True,'checks':checks,'frontendFilesServed':served,'businessComparisons':comparisons,'responses':responses,'services':states,'serviceCwds':service_cwds(states),'agentPrivate':private_summary(),'sessionCount':count,'modelMetadata':metadata,'businessQueries':3,'realModelCalls':0,'collectorOperations':0,'privateFilesUploaded':0}

def activate(p):
    old=pathlib.Path(p['previous']); baseline(p,old); inc=incoming(p)
    need(read_json(inc/'03-install.json').get('ok') is True,'INSTALL_NOT_VERIFIED')
    need(not (inc/'04-started.json').exists(),'ACTIVATION_ALREADY_STARTED_RECONCILE')
    dest=candidate(p); idle_agent(); time.sleep(2); idle_agent(); baseline(p,old)
    need(not command(['ss','-Htn','state','established','sport = :5080']),'API_CONNECTION_ACTIVE')
    save(inc/'04-started.json',{'previous':str(old),'candidate':str(dest),'at':datetime.datetime.now(datetime.timezone.utc).isoformat()})
    switched=False
    try:
        command(['systemctl','stop',UNITS[0]],timeout=60)
        need(service(UNITS[0]).get('MainPID')=='0','API_STOP_NOT_CONFIRMED')
        host_guard(p); need(private_summary()==p['agentPrivate'],'PRIVATE_CHANGED_DURING_STOP')
        need(current()==old,'CURRENT_CHANGED_DURING_STOP'); switch(dest,p); switched=True
        command(['systemctl','start',UNITS[0]],timeout=60); wait_api()
        # Read-only checks are inside activation so any failure can restore code before leaving the batch.
        result=verify_state(p,dest)
        return {'readOnly':False,'activated':True,'rolledBack':False,'previousRelease':old.name,'servicesRestarted':[UNITS[0]],**result}
    except Exception as error:
        rollback=False
        try:
            need(current() in (old,dest),'ROLLBACK_CURRENT_CHANGED')
            command(['systemctl','stop',UNITS[0]],timeout=60)
            if switched: switch(old,p)
            command(['systemctl','start',UNITS[0]],timeout=60); wait_api(); rollback=current()==old
        except Exception: pass
        code=str(error) if isinstance(error,RuntimeError) and re.fullmatch('[A-Z0-9_]+',str(error)) else 'ACTIVATION_CHECK_FAILED_DETAILS_REDACTED'
        return {'ok':False,'readOnly':False,'activated':False,'rolledBack':rollback,'code':code,'privateDataRestored':False,'needsReconciliation':True}

def main(phase,p=None):
    try:
        if phase=='preflight': result={'ok':True,'phase':phase,'observedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),**preflight()}
        else:
            names={'upload':'02-upload.json','install':'03-install.json','activate':'04-activate.json'}
            need(phase in names,'UNKNOWN_PHASE'); target=incoming(p)/names[phase]
            need(not target.exists(),'REMOTE_RECEIPT_EXISTS_DO_NOT_REPLAY')
            payload={'upload':upload,'install':install,'activate':activate}[phase](p)
            result={'ok':True,'phase':phase,'releaseId':p['releaseId'],'observedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),**payload}
            # Business responses return to the authorized local acceptance file, not into immutable release receipts.
            saved={k:v for k,v in result.items() if k!='responses'}; save(target,saved)
    except Exception as error:
        code=str(error) if isinstance(error,RuntimeError) and re.fullmatch('[A-Z0-9_]+',str(error)) else 'REMOTE_PHASE_FAILED_DETAILS_REDACTED'
        result={'ok':False,'phase':phase,'readOnly':phase=='preflight','code':code,'reconcileBeforeRetry':True}
    print(json.dumps(result,ensure_ascii=False))
