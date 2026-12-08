# Appended to the existing reviewed agent-ui-remote.py helpers. One explicit phase only.
MACHINE = '54463079ba5edae35d5cbf1d4797402e152da231434e0738c97f9abfa0cd730b'

# The first retention-enabled start adds expiry metadata to old workflow task files.
# Only the recorded task JSON fields may normalize; every other private file stays byte-identical.
_strict_baseline_guard = baseline_guard
def retention_migration_check(p):
    migration = p['retentionMigration']
    actual = manifest(DATA)
    task_names = set(migration['tasks'])
    need(set(actual) == task_names | set(migration['unchangedFiles']), 'RETENTION_PRIVATE_FILE_SET_CHANGED')
    need({name:value for name,value in actual.items() if name not in task_names} == migration['unchangedFiles'], 'RETENTION_NON_TASK_PRIVATE_CHANGED')
    artifact_count = 0
    for name, expected in migration['tasks'].items():
        need(re.fullmatch(r'workflows/[0-9a-f-]{36}/task.json',name), 'RETENTION_TASK_PATH_INVALID')
        task = read_json(DATA/name)
        need([a['id'] for a in task['artifacts']] == expected['artifactIds'], 'RETENTION_ARTIFACT_SET_CHANGED')
        task.pop('updatedAt',None)
        for artifact in task['artifacts']:
            deadline = datetime.datetime.fromisoformat(artifact['createdAt'].replace('Z','+00:00')) + datetime.timedelta(hours=72)
            # This release's observed files are all new. A later overdue activation must be reconciled, not broadly ignored.
            need(deadline > datetime.datetime.now(datetime.timezone.utc), 'RETENTION_WINDOW_ELAPSED_RECONCILE')
            need(artifact.pop('expiresAt',None) == deadline.isoformat(timespec='milliseconds').replace('+00:00','Z'), 'RETENTION_EXPIRY_METADATA_INVALID')
            need('expiredAt' in artifact and artifact.pop('expiredAt') is None, 'RETENTION_EXPIRY_STATE_INVALID')
            artifact_count += 1
        digest = sha(json.dumps(task,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode())
        need(digest == expected['normalizedSha256'], 'RETENTION_TASK_CONTENT_CHANGED')
    return {'taskMetadataNormalized':len(task_names),'artifactsWith72hExpiry':artifact_count,'otherPrivateFilesBytePreserved':len(migration['unchangedFiles']),'expiredFilesRemovedAtActivation':0}

def baseline_guard(p,current,agent_unchanged=True):
    if agent_unchanged or 'retentionMigration' not in p:
        return _strict_baseline_guard(p,current,agent_unchanged)
    p['_retentionReceipt'] = retention_migration_check(p)
    return _strict_baseline_guard({**p,'agentPrivate':private_summary()},current,False)

def current_release():
    current = (BASE/'current').resolve(strict=True)
    need(current.parent == BASE/'releases' and not current.is_symlink(), 'CURRENT_PATH_INVALID')
    need((current/'private').is_symlink() and (current/'private').resolve() == PRIVATE, 'PRIVATE_LINK_INVALID')
    return current

def preflight(p):
    need(sha(pathlib.Path('/etc/machine-id').read_bytes()) == MACHINE, 'HOST_IDENTITY_MISMATCH')
    need(read_json(BASE/'deployment-owner.json').get('machineFingerprint') == MACHINE, 'DEPLOYMENT_OWNER_MISMATCH')
    current = current_release()
    units = {u:service(u) for u in UNITS}
    need(all(x.get('ActiveState') == 'active' for x in units.values()), 'SERVICE_NOT_ACTIVE')
    health = agent('/health')
    need(health.get('status') == 'ok' and health.get('activeRequests') == 0, 'AGENT_BUSY_OR_HEALTH_UNKNOWN')
    sessions = agent('/sessions')['sessions']
    need(all(x.get('state') == 'idle' for x in sessions), 'AGENT_SESSION_BUSY')
    need(not command(['ss','-Htn','state','established','sport = :5091']), 'AGENT_CONNECTION_ACTIVE')
    runtime = read_json(DATA/'runtime.json')
    python = runtime.get('workflowPython') or 'python3'
    py = json.loads(command(['sudo','-n','-u','yfn-workbench',python,'-I','-B','-c','import sys,json;print(json.dumps({"version":list(sys.version_info[:3]),"supported":sys.version_info>=(3,10)}))']))
    need(py['supported'], 'PYTHON_310_REQUIRED')
    unit = command(['systemctl','show',UNITS[2],'--property=ReadWritePaths,ProtectSystem,User','--no-pager'])
    need(str(DATA) in unit and 'User=yfn-workbench' in unit, 'WORKFLOW_WRITE_ROOT_NOT_ALLOWED')
    gateway = (BASE/'nginx.conf').read_text()
    block = gateway.split('location ^~ /api/agent/ {',1)
    need(len(block) == 2 and 'client_max_body_size 16m;' in block[1].split('\n        }',1)[0], 'WORKFLOW_GATEWAY_UPLOAD_LIMIT_NOT_CONFIRMED')
    source = {str(f.relative_to(current)):sha(f.read_bytes()) for f in sorted((current/'agent/src').glob('*.mjs'))}
    source.update({'agent/'+n:sha((current/'agent'/n).read_bytes()) for n in ('package.json','package-lock.json')})
    models = read_json(DATA/'models.json')
    public = public_manifest(current)
    return {'readOnly':True,'machineFingerprint':MACHINE,'previous':str(current),'protectedConfigurationsSha256':configuration_digest(),'agentPrivate':private_summary(),'sessionCount':len(sessions),'modelMetadata':{'revision':models.get('revision'),'channels':len(models.get('channels',[]))},'services':units,'serviceCwds':{u:str(pathlib.Path('/proc/'+v['MainPID']+'/cwd').resolve()) for u,v in units.items()},'containers':container_states(),'publicFiles':public,'backendFiles':manifest(current/'backend'),'previousAgentFiles':source,'agentLockSha256':source['agent/package-lock.json'],'nodeVersion':command([NODE,'--version']),'python':py,'gatewayUploadLimitCompatible':True,'activeRequests':0,'freeBytes':os.statvfs(BASE).f_bavail*os.statvfs(BASE).f_frsize,'applicationFilesWritten':0}

def incoming_path(p):
    need(re.fullmatch(r'workflow-[0-9]{8}T[0-9]{6}Z',p['releaseId']), 'RELEASE_ID_INVALID')
    return BASE/'incoming'/p['releaseId']

def public_manifest(root):
    # Only public release files; dependencies have a separate local-copy layout check.
    out = {}
    for directory, dirs, names in os.walk(root, followlinks=False):
        folder = pathlib.Path(directory)
        for name in list(dirs):
            item = folder/name
            if item == root/'private' or item == root/'agent/node_modules': dirs.remove(name)
            else: need(not item.is_symlink(), 'PUBLIC_DIRECTORY_LINK')
        for name in names:
            file = folder/name
            need(file.is_file() and not file.is_symlink(), 'PUBLIC_FILE_TYPE_INVALID')
            out[file.relative_to(root).as_posix()] = {'bytes':file.stat().st_size,'sha256':sha(file.read_bytes())}
    return out

def dependency_layout(root):
    need(root.is_dir() and not root.is_symlink(), 'DEPENDENCY_ROOT_INVALID')
    out = {}
    for directory, dirs, names in os.walk(root, followlinks=False):
        for name in dirs + names:
            file = pathlib.Path(directory)/name
            relative = file.relative_to(root).as_posix()
            if file.is_symlink():
                need(file.resolve(strict=True).is_relative_to(root.resolve()), 'DEPENDENCY_LINK_ESCAPES')
                out[relative] = {'link':os.readlink(file)}
            elif file.is_file():
                stat = file.stat(); out[relative] = {'bytes':stat.st_size,'mtimeNs':stat.st_mtime_ns,'mode':stat.st_mode & 0o777}
    return out

def candidate_guard(p):
    candidate = BASE/'releases'/p['releaseId']
    need(candidate.is_dir() and not candidate.is_symlink(), 'CANDIDATE_MISSING')
    actual = public_manifest(candidate)
    expected = dict(p['preservedPublic'])
    expected.update(p['manifest']['files'])
    expected['release-manifest.json'] = {'bytes':p['manifestBytes'],'sha256':p['manifestSha256']}
    need(actual == expected, 'CANDIDATE_EXACT_PUBLIC_FILES_MISMATCH')
    need((candidate/'private').is_symlink() and (candidate/'private').resolve() == PRIVATE, 'PRIVATE_LINK_CHANGED')
    return candidate

def install(p):
    previous = previous_guard(p); baseline_guard(p,previous)
    incoming = incoming_path(p)
    need(read_json(incoming/'02-upload.json').get('ok') is True, 'UPLOAD_RECEIPT_MISSING')
    candidate = BASE/'releases'/p['releaseId']
    need(not candidate.exists(), 'CANDIDATE_EXISTS_RECONCILE')
    files = archive_files(p,(incoming/'release.tar.gz').read_bytes())
    need(os.statvfs(BASE).f_bavail*os.statvfs(BASE).f_frsize > 2*1024*1024*1024, 'INSUFFICIENT_SPACE')
    original = public_manifest(previous)
    removed = p.get('removedPublic', {})
    need(isinstance(removed,dict) and set(removed) <= {'agent/src/workflow-review.mjs'}, 'REMOVED_PUBLIC_PATH_NOT_ALLOWED')
    for name, expected in removed.items():
        need(p.get('agentOnly') and expected == original.get(name) and expected.get('sha256') == '9077aca743251f512f7ee0a64dcccba34143b29357b318f83e6f2e70caa84a3e', 'REMOVED_PUBLIC_SOURCE_CHANGED')
        need(name not in p['manifest']['files'] and name not in p['preservedPublic'], 'REMOVED_PUBLIC_CONFLICT')
    need(p['manifest'].get('removedPublic', {}) == removed, 'REMOVAL_MANIFEST_MISMATCH')
    retained = {n:v for n,v in original.items() if (p.get('agentOnly') or p.get('twoStage') or not n.startswith('frontend/')) and n != 'release-manifest.json' and n not in p['manifest']['files'] and n not in removed}
    need(retained == p['preservedPublic'], 'PRESERVED_SOURCE_CHANGED')
    dependencies = dependency_layout(previous/'agent/node_modules')
    candidate.mkdir(mode=0o755)
    for item in previous.iterdir():
        if item.name in ('private','release-manifest.json') or (item.name == 'frontend' and not (p.get('agentOnly') or p.get('twoStage'))): continue
        need(not item.is_symlink(), 'PRESERVED_ROOT_LINK')
        if item.is_dir():
            shutil.copytree(item,candidate/item.name,symlinks=True,ignore=lambda folder,names: ['node_modules'] if pathlib.Path(folder) == previous/'agent' else [])
        else: shutil.copy2(item,candidate/item.name)
    for name in removed: (candidate/name).unlink()
    for name,content in files.items():
        target = candidate/name; target.parent.mkdir(parents=True,exist_ok=True)
        if target.exists(): need(name in p['manifest']['files'] and (name.startswith('agent/') or (p.get('twoStage') and name == 'frontend/index.html')), 'UNEXPECTED_OVERWRITE')
        target.write_bytes(content); os.chmod(target,0o644)
    for directory, dirs, names in os.walk(candidate,followlinks=False): os.chmod(directory,0o755)
    command(['cp','-a',str(previous/'agent/node_modules'),str(candidate/'agent/node_modules')],timeout=300)
    need(dependency_layout(candidate/'agent/node_modules') == dependencies, 'DEPENDENCY_COPY_LAYOUT_MISMATCH')
    (candidate/'private').symlink_to(PRIVATE,target_is_directory=True)
    for name in p['manifest']['files']:
        if name.startswith('agent/src/'): command([NODE,'--check',str(candidate/name)])
    command(['sudo','-n','-u','yfn-workbench',NODE,'--input-type=module','-e',"await import('./src/server.mjs')"],cwd=candidate/'agent',timeout=60)
    # Compile scripts in memory, with bytecode disabled; no workflow task or model is started.
    script_root = candidate/'agent/resources/workflows/alexa-v1'
    command(['python3','-I','-B','-c',"import pathlib,sys;[compile(p.read_bytes(),str(p),'exec') for p in pathlib.Path(sys.argv[1]).glob('*.py')]",str(script_root)])
    runtime = read_json(DATA/'runtime.json')
    probe = "import {WorkflowExecutor} from './src/workflow-executor.mjs'; const x=new WorkflowExecutor({directory:"+json.dumps(str(DATA))+",python:"+json.dumps(runtime.get('workflowPython') or 'python3')+"}); const r=x.runtime(); if(!r.available)process.exit(2); console.log(JSON.stringify({available:r.available,executionMode:r.executionMode}));"
    capability = json.loads(command(['sudo','-n','-u','yfn-workbench',NODE,'--input-type=module','-e',probe],cwd=candidate/'agent',timeout=30))
    candidate_guard(p); baseline_guard(p,previous)
    return {'candidatePath':str(candidate),'currentUnchanged':True,'publicFilesVerified':len(p['manifest']['files']),'preservedPublicFiles':len(retained),'removedPublicFiles':list(removed),'dependencyLayoutVerified':True,'dependencyEntries':len(dependencies),'dependencyLockMatched':True,'syntaxAndImportPassed':True,'workflowRuntime':capability,'servicesRestarted':[],'privateFilesUploaded':0}

def workflow_probe():
    value = agent('/workflows/templates')
    need(value.get('runtime',{}).get('available') is True, 'WORKFLOW_RUNTIME_UNAVAILABLE')
    need(any(x.get('id')=='alexa-research' and x.get('version')==1 for x in value.get('items',[])), 'WORKFLOW_TEMPLATE_MISSING')
    return {'available':True,'executionMode':value['runtime']['executionMode'],'templates':len(value['items'])}

def activate(p):
    previous = previous_guard(p); baseline_guard(p,previous)
    incoming = incoming_path(p); installed = read_json(incoming/'03-install.json')
    need(installed.get('ok') and installed.get('dependencyLayoutVerified'), 'INSTALL_NOT_VERIFIED')
    need(not (incoming/'04-started.json').exists(), 'ACTIVATION_STARTED_RECONCILE')
    candidate = candidate_guard(p)
    idle_guard(p); time.sleep(2); idle = idle_guard(p)
    baseline_guard(p,previous)
    save(incoming/'04-started.json',{'previous':str(previous),'candidate':str(candidate),'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'idle':idle})
    switched = False
    try:
        command(['systemctl','stop',UNITS[2]],timeout=60)
        need(service(UNITS[2]).get('MainPID') == '0', 'AGENT_NOT_STOPPED')
        host_guard(p); need(private_summary() == p['agentPrivate'],'PRIVATE_CHANGED_DURING_STOP')
        need(current_release() == previous,'CURRENT_CHANGED_DURING_STOP')
        switch(candidate,p); switched = True
        command(['systemctl','start',UNITS[2]],timeout=60)
        health = health_wait(True); runtime = workflow_probe()
        units = baseline_guard(p,candidate,False)
        need(units[UNITS[2]]['MainPID'] != p['services'][UNITS[2]]['MainPID'], 'AGENT_PID_UNCHANGED')
        need(pathlib.Path('/proc/'+units[UNITS[2]]['MainPID']+'/cwd').resolve() == candidate/'agent', 'AGENT_CWD_MISMATCH')
        return {'activated':True,'rolledBack':False,'previous':str(previous),'services':units,'servicesRestarted':[UNITS[2]],'workflowRuntime':runtime,'activeRequests':health['activeRequests'],'privateDataPreserved':True,'configurationPreserved':True,'apiWebContainersPreserved':True,'workflowRetentionMigration':p.get('_retentionReceipt')}
    except Exception:
        rollback = False
        try:
            need(current_release() in (previous,candidate),'ROLLBACK_CURRENT_CHANGED')
            command(['systemctl','stop',UNITS[2]],timeout=60)
            if switched: switch(previous,p)
            command(['systemctl','start',UNITS[2]],timeout=60)
            health_wait(False); rollback = current_release() == previous
        except Exception: pass
        return {'ok':False,'activated':False,'rolledBack':rollback,'code':'ACTIVATION_FAILED_CODE_ROLLBACK' if rollback else 'ACTIVATION_FAILED_RECONCILE','privateDataRestored':False}

def verify(p):
    candidate = candidate_guard(p); units = baseline_guard(p,candidate,False)
    activated = read_json(incoming_path(p)/'04-activate.json')
    need(activated.get('activated') and activated['services'][UNITS[2]] == units[UNITS[2]],'AGENT_IDENTITY_CHANGED')
    need('if ($host != "42.194.143.38") { return 444; }' in (BASE/'nginx.conf').read_text(),'GATEWAY_HOST_CHANGED')
    served_manifest = {**p['preservedPublic'], **p['manifest']['files']}
    if p.get('twoStage'):
        names = ['frontend/index.html'] + p['workflowUI']['verify']
        need(len(names) == len(set(names)) and all(n in served_manifest and n.startswith('frontend/') for n in names), 'ROUTE_MANIFEST_INVALID')
    else:
        names = ['frontend/index.html'] + [n for n in served_manifest if re.search(r'/assets/(AgentWorkflowView|WordRepeaterView|index)-.*\.js$',n)]
        need(any('AgentWorkflowView-' in n for n in names) and any('WordRepeaterView-' in n for n in names),'REQUIRED_FRONTEND_CHUNK_MISSING')
    for name in names:
        code, data = http('http://127.0.0.1:18080/'+name[9:])
        need(code == 200 and {'bytes':len(data),'sha256':sha(data)} == served_manifest[name], 'SERVED_ASSET_MISMATCH')
    anonymous_code, _ = http('http://127.0.0.1:18080/api/agent/workflows/templates')
    need(anonymous_code == 401, 'ANONYMOUS_WORKFLOW_ACCESS_NOT_DENIED')
    if p.get('agentOnly'):
        # Pure local module capability only: no service construction, task writes, provider or script job.
        probe = "import {serializeWorkflowChange} from './src/workflow-json.mjs'; const rows=['M01','M02'].map(source_id=>({source_id,complete:true,findings:[]})),body=JSON.stringify({issue_reviews:rows}); const lost=serializeWorkflowChange(body,{path:'analysis.json',data:{issue_reviews:[rows[0]]}},'report'); if(lost.error?.code!=='workflowFileCoverageLoss')process.exit(2); const fixed=serializeWorkflowChange(body,{path:'analysis.json',data:{issue_reviews:[rows[0]]},mode:'upsert'},'report'); if(JSON.parse(fixed.content).issue_reviews.length!==2)process.exit(3); console.log('REPORT_REPAIR_CAPABILITY_OK');"
        need(command(['sudo','-n','-u','yfn-workbench',NODE,'--input-type=module','-e',probe],cwd=candidate/'agent') == 'REPORT_REPAIR_CAPABILITY_OK', 'REPORT_REPAIR_CAPABILITY_FAILED')
    runtime = workflow_probe()
    methods = []
    if p.get('twoStage'):
        listed = agent('/assets/skills')['items']
        for sid in ['alexa-question-top5','alexa-insight-report']:
            need(sum(x['id']==sid for x in listed)==1,'WORKFLOW_SKILL_NOT_UNIQUE')
            d = agent('/assets/skills/'+sid)
            need(d['id']==sid and d['validation']['valid'] and 'SKILL.md' in d['files'] and any(n.startswith('sops/') for n in d['files']), 'WORKFLOW_SKILL_EDITOR_INCOMPLETE')
            methods.append({'id':sid,'title':d['title'],'editableFileCount':len(d['files']),'publishedVersion':d['publishedVersion'],'enabled':d['enabled']})
        need(private_summary()==p['agentPrivate'],'CATALOG_READ_ALTERED_PRIVATE_DATA')
    need(pathlib.Path('/proc/'+units[UNITS[0]]['MainPID']+'/cwd').resolve() == pathlib.Path(p['serviceCwds'][UNITS[0]]),'API_CWD_CHANGED')
    return {'readOnly':True,'publicFilesVerified':len(p['manifest']['files']),'preservedPublicFiles':len(p['preservedPublic']),'removedPublicFiles':list(p.get('removedPublic',{})),'servedFiles':len(names),'cloudFrontendPreserved':bool(p.get('agentOnly')),'reportRepairModuleChecked':bool(p.get('agentOnly')),'workspaceSkills':methods,'anonymousWorkflowStatus':anonymous_code,'workflowRuntime':runtime,'services':units,'privateDataPreserved':True,'configurationPreserved':True,'apiWebContainersPreserved':True,'workflowRetentionMigration':p.get('_retentionReceipt'),'businessQueries':0,'modelCalls':0,'collectorOperations':0}

def main(phase,p):
    try:
        if phase == 'preflight': payload = preflight(p)
        else:
            names = {'upload':'02-upload.json','install':'03-install.json','activate':'04-activate.json','verify':'05-verify.json'}
            need(phase in names, 'UNKNOWN_PHASE')
            receipt = incoming_path(p)/names[phase]
            need(not receipt.exists(), 'RECEIPT_EXISTS_DO_NOT_REPLAY')
            payload = {'upload':upload,'install':install,'activate':activate,'verify':verify}[phase](p)
        result = {'ok':True,'phase':phase,'releaseId':p['releaseId'],'observedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),**payload}
        if phase != 'preflight': save(receipt,result)
    except Exception as error:
        code = str(error) if isinstance(error,RuntimeError) and re.fullmatch('[A-Z0-9_]+',str(error)) else 'REMOTE_PHASE_FAILED_DETAILS_REDACTED'
        result = {'ok':False,'phase':phase,'releaseId':p['releaseId'],'code':code,'reconcileBeforeRetry':phase!='preflight'}
    print(json.dumps(result,ensure_ascii=False))
