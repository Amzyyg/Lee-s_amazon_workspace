'use strict';
// User-authorized correction of one model name; no provider probe, dispatch, source/runtime edits or key replacement.
const c=require('./common.cjs');
const desired='Qwen/Qwen3.5-4B';
async function main(){
 const client=await c.ql();const state=await c.paused(client);
 const before=await c.api('GET','/api/model-settings');
 const target=before.translation.find(row=>row.id===c.ids.silicon);
 if(!target||!['deepseek-ai/DeepSeek-V4-Flash',desired].includes(target.model)||new URL(target.baseUrl).hostname!=='api.siliconflow.cn')throw Error('SILICON_CONFIGURATION_CHANGED');
 if(target.model!==desired)await c.api('PUT','/api/model-settings/credentials/'+target.id,{channel:target.channel,baseUrl:target.baseUrl,model:desired,secret:null,enabled:target.enabled});
 const after=await c.api('GET','/api/model-settings');
 const expected=JSON.parse(JSON.stringify(before));expected.translation.find(row=>row.id===target.id).model=desired;
 if(JSON.stringify(expected)!==JSON.stringify(after))throw Error('UNEXPECTED_SETTINGS_CHANGE');
 const automation=await c.api('GET','/api/translations/automation');
 if(automation.sync.state!=='synced'||automation.sync.desiredRevision!==automation.sync.appliedRevision)throw Error('MODEL_SYNC_NOT_VERIFIED');
 const installed=c.read('tmp/translation-routing/four-primary-installed.json');
 const packet=Buffer.from(JSON.stringify({id:target.id,model:desired,revision:automation.sync.appliedRevision,primary:installed.routing.primary,runtimeSha:installed.runtimeSha256,sourceSha:installed.sourceSha256})).toString('base64');
 const remote=c.runtimePython(`import base64,hashlib,json,pathlib
expected=json.loads(base64.b64decode('${packet}'))
base=pathlib.Path('/ql/data/scripts/yfn_new')
runtime_bytes=(base/'translation_automation_runtime.json').read_bytes()
runtime=json.loads(runtime_bytes)
snapshot=json.loads(pathlib.Path('/ql/data/yfn-new-private/translation-keys.json').read_text(encoding='utf-8'))
rows=[row for row in snapshot['keys'] if row['id']==expected['id']]
result={'ok':len(rows)==1 and rows[0]['model']==expected['model'] and snapshot['revision']==expected['revision'],
 'revision':snapshot['revision'],'model':rows[0]['model'] if len(rows)==1 else None,
 'primary':runtime['routing']['primary'],'fallback':runtime['routing']['fallback'],
 'runtimeUnchanged':hashlib.sha256(runtime_bytes).hexdigest()==expected['runtimeSha'],
 'sourceUnchanged':hashlib.sha256((base/'translation_routing.py').read_bytes()).hexdigest()==expected['sourceSha']}
result['ok']=result['ok'] and result['primary']==expected['primary'] and result['runtimeUnchanged'] and result['sourceUnchanged']
print('QWEN_JSON='+json.dumps(result))`,'QWEN_JSON');
 const result={ok:remote.ok,previousModel:target.model,model:desired,credentialId:target.id,otherSettingsUnchanged:true,sync:automation.sync,remote,taskId:state.task.id,providerCalls:0,effects:'Only the selected SiliconFlow model restored; Key/base/order/enabled/JEV and four-primary routing preserved; cron remains paused for separate resume'};
 const receipt=c.save('qwen-restored-'+Date.now(),result);if(result.ok)c.save('qwen-restored',result);
 console.log(JSON.stringify(receipt,null,2));if(!result.ok)process.exitCode=1;
}
main().catch(error=>{console.error(JSON.stringify(c.save('qwen-restore-failed-'+Date.now(),{ok:false,code:c.safe(error),retry:false}),null,2));process.exitCode=1;});
