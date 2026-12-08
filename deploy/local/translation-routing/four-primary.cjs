'use strict';
// Narrow follow-up release: promote SiliconFlow into the same first tier, never replay the original canary.
const fs=require('node:fs'),path=require('node:path'),c=require('./common.cjs');
const mode=process.argv[2],primary=[c.ids.silicon,c.ids.spark,c.ids.laomo,c.ids.tencent];
async function inspect(){
 const expected=c.read('tmp/translation-routing/four-primary-installed.json');
 return c.runtimePython(`import hashlib,json,pathlib
base=pathlib.Path('/ql/data/scripts/yfn_new')
runtime=(base/'translation_automation_runtime.json').read_bytes()
source=(base/'translation_routing.py').read_bytes()
policy=json.loads(runtime)['routing']
result={'ok':hashlib.sha256(runtime).hexdigest()=='${expected.runtimeSha256}' and hashlib.sha256(source).hexdigest()=='${expected.sourceSha256}', 'routing':policy,'sourceSha256':hashlib.sha256(source).hexdigest()}
print('FOUR_JSON='+json.dumps(result))`,'FOUR_JSON');
}
async function main(){
 if(!['order','install','resume'].includes(mode))throw Error('MODE_INVALID');
 const client=await c.ql();await c.paused(client);c.passed();
 let result;
 if(mode==='order'){
  const before=await c.api('GET','/api/model-settings');
  const models=['deepseek-ai/DeepSeek-V4-Flash','spark-x2.6','翻译','hy-mt2-lite'];
  for(let i=0;i<primary.length;i++){
   const row=before.translation.find(item=>item.id===primary[i]);
   if(!row?.enabled||row.model!==models[i])throw Error('FIRST_TIER_CONFIG_CHANGED');
  }
  const order=[...primary,...before.translation.map(row=>row.id).filter(id=>!primary.includes(id))];
  if(JSON.stringify(before.translation.map(row=>row.id))!==JSON.stringify(order))await c.api('PUT','/api/model-settings/order',{purpose:'translation',ids:order});
  const after=await c.api('GET','/api/model-settings'),automation=await c.api('GET','/api/translations/automation');
  if(JSON.stringify(after.translation.map(row=>row.id))!==JSON.stringify(order)||c.hash(JSON.stringify(before.jev))!==c.hash(JSON.stringify(after.jev)))throw Error('ORDER_OR_JEV_MISMATCH');
  for(const row of before.translation){const {priority,...a}=row;const next=after.translation.find(item=>item.id===row.id);if(!next)throw Error('CREDENTIAL_REMOVED');const {priority:ignored,...b}=next;if(JSON.stringify(a)!==JSON.stringify(b))throw Error('NON_ORDER_FIELD_CHANGED');}
  if(automation.sync.state!=='synced'||automation.sync.appliedRevision!==automation.sync.desiredRevision)throw Error('SYNC_NOT_READY');
  result={ok:true,primary:after.translation.slice(0,4).map(({id,channel,model,priority})=>({id,channel,model,priority})),sync:automation.sync,credentialsPreserved:true,jevUnchanged:true};
 }else if(mode==='install'){
  const prior=c.read('tmp/translation-routing/promoted.json');
  const automation=await c.api('GET','/api/translations/automation');
  if(automation.sync.state!=='synced')throw Error('SYNC_NOT_READY');
  const text=fs.readFileSync(path.join(c.root,'collectors/translation_routing.py'),'utf8');
  const data={primary,revision:automation.sync.appliedRevision,text,sourceSha256:c.hash(text),oldSourceSha256:prior.files.find(f=>f.name==='translation_routing.py').sha256,oldRuntimeSha256:prior.runtimeSha256};
  const packet=Buffer.from(JSON.stringify(data)).toString('base64');
  result=c.runtimePython(`import ast,base64,hashlib,importlib,json,os,pathlib,sys,tempfile
p=json.loads(base64.b64decode('${packet}'))
base=pathlib.Path('/ql/data/scripts/yfn_new')
source_path=base/'translation_routing.py'
runtime_path=base/'translation_automation_runtime.json'
old_source,old_runtime=source_path.read_bytes(),runtime_path.read_bytes()
result={'ok':False,'rolledBack':False}
changed=False
def sha(value): return hashlib.sha256(value).hexdigest()
def atomic(target,value):
    staged=target.with_name(target.name+'.four-upload-'+str(os.getpid()))
    staged.write_bytes(value)
    os.chmod(staged,0o644)
    os.replace(staged,target)
try:
    if sha(old_source)!=p['oldSourceSha256'] or sha(old_runtime)!=p['oldRuntimeSha256']:
        raise RuntimeError('DEPLOYED_STATE_CHANGED')
    ast.parse(p['text'],'translation_routing.py')
    if sha(p['text'].encode())!=p['sourceSha256']:
        raise RuntimeError('SOURCE_HASH_INVALID')
    runtime=json.loads(old_runtime)
    snapshot=json.loads(pathlib.Path('/ql/data/yfn-new-private/translation-keys.json').read_text())
    if snapshot['revision']!=p['revision']:
        raise RuntimeError('REVISION_CHANGED')
    runtime['routing']=dict(runtime['routing'],primary=p['primary'],fallback=[])
    parent=pathlib.Path('/ql/data/yfn-new-private/backups/translation-routing')
    backup=pathlib.Path(tempfile.mkdtemp(prefix='four-primary-',dir=str(parent)))
    for name,value in [(source_path.name,old_source),(runtime_path.name,old_runtime)]:
        (backup/name).write_bytes(value)
        os.chmod(backup/name,0o600)
    changed=True
    atomic(source_path,p['text'].encode())
    sys.path.insert(0,str(base))
    engine=importlib.import_module('translation_automation')
    routing=engine.translation_routing
    policy=routing.policy_from_runtime(runtime)
    lanes=routing.selected_lanes(snapshot['keys'],policy)
    if [lane['id'] for lane in lanes]!=p['primary'] or any(lane['role']!='primary' for lane in lanes):
        raise RuntimeError('FIRST_TIER_IMPORT_MISMATCH')
    shares={identifier:0 for identifier in p['primary']}
    for lane,words in routing.balanced_tasks(engine,['offline-word-%04d'%i for i in range(1000)],lanes,engine.runtime_limits(runtime)):
        shares[lane['id']]+=len(words)
    if any(value!=250 for value in shares.values()):
        raise RuntimeError('FOUR_WAY_DISTRIBUTION_FAILED')
    installed=json.dumps(runtime,ensure_ascii=False,indent=2).encode()
    atomic(runtime_path,installed)
    if runtime_path.read_bytes()!=installed or sha(source_path.read_bytes())!=p['sourceSha256']:
        raise RuntimeError('READBACK_FAILED')
    result={'ok':True,'sourceSha256':p['sourceSha256'],'runtimeSha256':sha(installed),'routing':policy,'sharesFor1000':shares,'backupDirectory':str(backup),'importVerified':True,'providerCalls':0}
except Exception as error:
    if changed:
        atomic(source_path,old_source)
        atomic(runtime_path,old_runtime)
        result['rolledBack']=True
    result['code']=str(error) if isinstance(error,RuntimeError) and str(error).replace('_','').isalnum() else type(error).__name__
print('FOUR_JSON='+json.dumps(result))`,'FOUR_JSON');
  if(result.ok)c.save('four-primary-installed',result);
 }else{
  const installed=await inspect();if(!installed.ok||JSON.stringify(installed.routing.primary)!==JSON.stringify(primary)||installed.routing.fallback.length!==0)throw Error('FOUR_PRIMARY_NOT_VERIFIED');
  await c.h.call('/open/crons/enable',client.token,'PUT',[125]);
  const state=await c.state(client),automation=await c.api('GET','/api/translations/automation');
  result={ok:state.task.isDisabled===0&&automation.sync.state==='synced',routing:installed.routing,sourceSha256:installed.sourceSha256,state,automation};
 }
 const receipt=c.save('four-primary-'+mode+'-'+Date.now(),{mode,...result});c.save('four-primary-'+mode+'-latest',{mode,...result});console.log(JSON.stringify(receipt,null,2));if(!result.ok)process.exitCode=1;
}
main().catch(error=>{console.error(JSON.stringify(c.save('four-primary-'+mode+'-failed-'+Date.now(),{ok:false,code:c.safe(error),retry:false}),null,2));process.exitCode=1;});
