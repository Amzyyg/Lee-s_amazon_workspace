'use strict';
const fs=require('node:fs'),path=require('node:path'),c=require('./common.cjs');
const mode=process.argv.includes('--promote')?'promote':'canary';
async function main(){
 const client=await c.ql();await c.paused(client);c.passed();
 const automation=await c.api('GET','/api/translations/automation');
 if(automation.sync.state!=='synced'||automation.sync.desiredRevision!==automation.sync.appliedRevision)throw Error('SYNC_NOT_READY');
 let prior=null;
 if(mode==='promote'){
  prior=c.read('tmp/translation-routing/published.json');
  const submitted=c.read('tmp/translation-routing/canary-submitted.json');
  const live=c.read('tmp/translation-routing/status-latest.json');
  const run=live.ledger?.run;
  if(!submitted.ok||!live.ok||live.state.active!==0||!run||run.status==='running'||run.status==='failed'||run.started_at===submitted.baselineStartedAt||
     !live.state.instances.some(row=>!submitted.baselineInstances.includes(row.id)&&row.exitCode===0))throw Error('CANARY_NOT_SETTLED_SUCCESSFULLY');
  if(!Array.isArray(run.channels)||!run.channels.some(row=>row.credentialId===c.ids.spark)||run.channels.some(row=>row.workerErrors?.length))throw Error('ROUTED_LEDGER_NOT_VERIFIED');
  if(run.failed!==0)throw Error('CANARY_HAS_EXHAUSTED_TERMS');
  if(Date.now()-Date.parse(live.observedAt)>300000)throw Error('CANARY_RECEIPT_STALE');
 }
 const files=['collectors/translation_routing.py','collectors/translation_automation.py'].map(rel=>({name:path.basename(rel),text:fs.readFileSync(path.join(c.root,rel),'utf8').replace(/^\uFEFF/,''),sha256:c.hash(fs.readFileSync(path.join(c.root,rel),'utf8').replace(/^\uFEFF/,''))}));
 const packet=Buffer.from(JSON.stringify({mode,files,policy:c.policy,revision:automation.sync.appliedRevision,prior})).toString('base64');
 const python=`import ast,base64,hashlib,importlib,json,os,pathlib,shutil,sys,tempfile
payload=json.loads(base64.b64decode('${packet}'))
base=pathlib.Path('/ql/data/scripts/yfn_new')
runtime_path=base/'translation_automation_runtime.json'
old_runtime=runtime_path.read_bytes()
runtime=json.loads(old_runtime)
result={'ok':False,'mode':payload['mode'],'rolledBack':False}
backup=None
originals={}
def sha(data):
    return hashlib.sha256(data).hexdigest()
def atomic(target,data,mode):
    staged=target.with_name(target.name+'.routing-upload-'+str(os.getpid()))
    try:
        staged.write_bytes(data)
        os.chmod(staged,mode)
        os.replace(staged,target)
    finally:
        if staged.exists():
            staged.unlink()
try:
    if runtime.get('execution_enabled') is not True:
        raise RuntimeError('EXECUTION_FLAG_CHANGED')
    snapshot=json.loads(pathlib.Path('/ql/data/yfn-new-private/translation-keys.json').read_text(encoding='utf-8'))
    if snapshot.get('revision')!=payload['revision']:
        raise RuntimeError('SNAPSHOT_REVISION_CHANGED')
    selected={key['id']:key for key in snapshot['keys'] if key.get('enabled') is True}
    if any(identifier not in selected for identifier in payload['policy']['primary']+payload['policy']['fallback']):
        raise RuntimeError('SELECTED_CHANNEL_UNAVAILABLE')
    if selected['mc_f9a7ad052ee6']['model']!='deepseek-ai/DeepSeek-V4-Flash':
        raise RuntimeError('SILICON_MODEL_NOT_CURRENT')
    if payload['mode']=='canary':
        if sha((base/'translation_automation.py').read_bytes())!='de4083400ab0bdefb395e7c52de8a235bddc5ef320cfdd3a641f9e2a2a1d013d':
            raise RuntimeError('DEPLOYED_WORKER_CHANGED')
        if (base/'translation_routing.py').exists() or 'routing' in runtime:
            raise RuntimeError('ROUTING_ALREADY_PRESENT')
        for entry in payload['files']:
            ast.parse(entry['text'],entry['name'])
            if sha(entry['text'].encode())!=entry['sha256']:
                raise RuntimeError('SOURCE_HASH_INVALID')
        originals={entry['name']:(base/entry['name']).read_bytes() if (base/entry['name']).exists() else None for entry in payload['files']}
        originals[runtime_path.name]=old_runtime
        parent=pathlib.Path('/ql/data/yfn-new-private/backups/translation-routing')
        parent.mkdir(parents=True,exist_ok=True)
        os.chmod(parent,0o700)
        backup=pathlib.Path(tempfile.mkdtemp(prefix='release-',dir=str(parent)))
        for name,data in originals.items():
            if data is not None:
                (backup/name).write_bytes(data)
                os.chmod(backup/name,0o600)
        result['productionLimits']={name:runtime.get(name,default) for name,default in [('batch_size',50),('max_batches_per_run',120),('max_run_seconds',480)]}
        runtime.update({'routing':dict(payload['policy'],max_provider_requests=12),'batch_size':3,'max_batches_per_run':3,'max_run_seconds':120})
        for entry in payload['files']:
            atomic(base/entry['name'],entry['text'].encode(),0o644)
    else:
        if sha(old_runtime)!=payload['prior']['runtimeSha256']:
            raise RuntimeError('RUNTIME_CHANGED_AFTER_CANARY')
        for entry in payload['files']:
            if sha((base/entry['name']).read_bytes())!=entry['sha256']:
                raise RuntimeError('DEPLOYED_CODE_CHANGED_AFTER_CANARY')
        originals={runtime_path.name:old_runtime}
        runtime.update(payload['prior']['productionLimits'])
        runtime['routing']=payload['policy']
    sys.path.insert(0,str(base))
    engine=importlib.import_module('translation_automation')
    engine.runtime_limits(runtime)
    policy=engine.translation_routing.policy_from_runtime(runtime)
    lanes=engine.translation_routing.selected_lanes(snapshot['keys'],policy)
    if [lane['id'] for lane in lanes] != policy['primary']+policy['fallback']:
        raise RuntimeError('ROUTING_IMPORT_VERIFY_FAILED')
    installed=json.dumps(runtime,ensure_ascii=False,indent=2).encode()
    atomic(runtime_path,installed,0o644)
    if runtime_path.read_bytes()!=installed:
        raise RuntimeError('RUNTIME_READBACK_FAILED')
    for entry in payload['files']:
        if sha((base/entry['name']).read_bytes())!=entry['sha256']:
            raise RuntimeError('FINAL_SOURCE_HASH_MISMATCH')
    result.update({'ok':True,'files':[{'name':entry['name'],'sha256':entry['sha256']} for entry in payload['files']],
        'runtimeSha256':sha(installed),'routing':runtime['routing'],
        'limits':{name:runtime[name] for name in ['batch_size','max_batches_per_run','max_run_seconds']},
        'backupDirectory':str(backup) if backup else None,'importVerified':True})
except Exception as error:
    for name,data in originals.items():
        target=base/name
        if data is None:
            if target.exists():
                target.unlink()
        else:
            atomic(target,data,0o644)
    result['rolledBack']=bool(originals)
    result['code']=str(error) if isinstance(error,RuntimeError) and str(error).replace('_','').isalnum() else type(error).__name__
print('PUBLISH_JSON='+json.dumps(result,ensure_ascii=True))
`;
 const result=c.runtimePython(python,'PUBLISH_JSON');
 const name=mode==='promote'?'promoted':'published';
 const receipt=c.save(name+'-'+Date.now(),result);if(result.ok)c.save(name,result);
 console.log(JSON.stringify(receipt,null,2));if(!result.ok)process.exitCode=1;
}
main().catch(error=>{console.error(JSON.stringify(c.save(mode+'-publish-failed-'+Date.now(),{ok:false,code:c.safe(error),retry:false}),null,2));process.exitCode=1;});
