'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../../..'),dir=path.join(root,'tmp/translation-routing');
const h=require('../performance-goals/remote.cjs').guarded();
const ids={spark:'mc_03c7f25dd88a',laomo:'mc_425593e6daf9',tencent:'mc_3c3c721d35c0',silicon:'mc_f9a7ad052ee6'};
const policy={version:1,primary:[ids.spark,ids.laomo,ids.tencent],fallback:[ids.silicon],max_attempts_per_batch:4,max_provider_requests:120,channel_cooldown_seconds:3600};
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
function read(rel){return JSON.parse(fs.readFileSync(path.join(root,rel),'utf8').replace(/^\uFEFF/,''));}
function save(name,data){fs.mkdirSync(dir,{recursive:true});const result={observedAt:new Date().toISOString(),...data};fs.writeFileSync(path.join(dir,name+'.json'),JSON.stringify(result,null,2));return result;}
function safe(error){return /^[A-Za-z][A-Za-z0-9_]{1,90}$/.test(error.message)?error.message:'STEP_FAILED_DETAILS_REDACTED';}
async function api(method,route,body){
 const response=await fetch('http://127.0.0.1:5174'+route,{method,redirect:'error',signal:AbortSignal.timeout(90000),headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 if(!response.ok)throw Error('API_HTTP_'+response.status);
 return response.json();
}
function rows(value){const result=Array.isArray(value)?value:value.data;if(!Array.isArray(result))throw Error('QL_ROWS_INVALID');return result;}
async function ql(){
 const target=read('private/backend.local.json').Collection.Target;
 const taskId=String(target.Capabilities.translationAutomation.TaskId);
 if(taskId!=='125'||target.Capabilities.translationAutomation.ExpectedCommand!=='yfn_new/yfn_translation.py')throw Error('TASK_MAPPING_CHANGED');
 const auth=await h.call('/open/auth/token?'+new URLSearchParams({client_id:target.ClientId,client_secret:target.ClientSecret}));
 return {token:auth.token,taskId};
}
async function state(client){
 const tasks=rows(await h.call('/open/crons',client.token));
 const task=tasks.find(t=>String(t.id)===client.taskId);
 if(!task||task.command!=='yfn_new/yfn_translation.py'||task.schedule!=='*/10 * * * *'||Number(task.allow_multiple_instances)!==0)throw Error('TASK_IDENTITY_CHANGED');
 const instances=rows(await h.call('/open/crons/'+client.taskId+'/instances',client.token));
 return {task:{id:task.id,command:task.command,schedule:task.schedule,isDisabled:Number(task.isDisabled)},active:instances.filter(r=>r.finished_at==null).length,
 instances:instances.slice(0,6).map(r=>({id:r.id,status:r.status,startedAt:r.started_at,finishedAt:r.finished_at,exitCode:r.exit_code}))};
}
async function paused(client){const result=await state(client);if(result.task.isDisabled!==1||result.active!==0)throw Error('TASK_NOT_PAUSED_AND_SETTLED');return result;}
function passed(){
 const result=read('tmp/translation-routing/offline-passed.json');if(!result.ok)throw Error('OFFLINE_NOT_PASSED');
 for(const file of result.files){if(hash(fs.readFileSync(path.join(root,file.path),'utf8').replace(/^\uFEFF/,''))!==file.sha256)throw Error('SOURCE_CHANGED_AFTER_OFFLINE');}
 return result;
}
function sqlJson(sql){const output=h.sql(sql),start=output.indexOf('{'),end=output.lastIndexOf('}');if(start<0||end<start||!/^(?:BEGIN|SET|\s)*$/.test(output.slice(0,start))||!/^(?:ROLLBACK|\s)*$/.test(output.slice(end+1)))throw Error('SQL_RESULT_INVALID');return JSON.parse(output.slice(start,end+1));}
function runtimePython(source,marker){const out=h.remote("set -eu\nsudo -n docker exec -i yfn-qinglong /ql/data/yfn-new-private/venv/bin/python -B - <<'TRANSLATION_ROUTING_PY'\n"+source+"\nTRANSLATION_ROUTING_PY\n");const line=out.split(/\r?\n/).find(l=>l.startsWith(marker+'='));if(!line)throw Error('REMOTE_RESULT_MISSING');return JSON.parse(line.slice(marker.length+1));}
module.exports={root,dir,h,ids,policy,hash,read,save,safe,api,ql,state,paused,passed,sqlJson,runtimePython};
