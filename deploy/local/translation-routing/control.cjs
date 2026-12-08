'use strict';
const fs=require('node:fs'),path=require('node:path'),c=require('./common.cjs');
const mode=process.argv[2];
const brief=row=>({id:row.id,channel:row.channel,model:row.model,enabled:row.enabled,priority:row.priority});
async function main(){
 if(!['pause','configure','canary','status','resume'].includes(mode))throw Error('MODE_INVALID');
 const client=await c.ql();
 let result;
 if(mode==='pause'){
  const before=await c.state(client);
  if(before.task.isDisabled===0)await c.h.call('/open/crons/disable',client.token,'PUT',[125]);
  const after=await c.state(client);
  if(after.task.isDisabled!==1)throw Error('PAUSE_UNCONFIRMED');
  result={ok:true,mode,state:after,effects:'Only cron 125 paused; existing instance not killed; no dispatch'};
 }else if(mode==='configure'){
  await c.paused(client);c.passed();
  const before=await c.api('GET','/api/model-settings');
  const selected=new Map(before.translation.map(row=>[row.id,row]));
  for(const [id,model] of [[c.ids.spark,'spark-x2.6'],[c.ids.laomo,'翻译'],[c.ids.tencent,'hy-mt2-lite']]){
   if(!selected.get(id)?.enabled||selected.get(id).model!==model)throw Error('PRIMARY_CONFIGURATION_CHANGED');
  }
  const silicon=selected.get(c.ids.silicon);
  if(!silicon?.enabled||!['Qwen/Qwen3.5-4B','deepseek-ai/DeepSeek-V4-Flash'].includes(silicon.model)||new URL(silicon.baseUrl).hostname!=='api.siliconflow.cn')throw Error('SILICON_CONFIGURATION_CHANGED');
  const proof=c.read('tmp/translation-routing/siliconflow-v4-probe.json');
  if(!proof.ok||proof.httpStatus!==200||proof.model!=='deepseek-ai/DeepSeek-V4-Flash')throw Error('SILICON_PROBE_NOT_PASSED');
  if(silicon.model!=='deepseek-ai/DeepSeek-V4-Flash'||silicon.baseUrl!=='https://api.siliconflow.cn/v1'){
   await c.api('PUT','/api/model-settings/credentials/'+silicon.id,{channel:silicon.channel,baseUrl:'https://api.siliconflow.cn/v1',model:'deepseek-ai/DeepSeek-V4-Flash',secret:null,enabled:silicon.enabled});
  }
  const first=[c.ids.spark,c.ids.laomo,c.ids.tencent,c.ids.silicon];
  const order=[...first,...before.translation.map(row=>row.id).filter(id=>!first.includes(id))];
  if(JSON.stringify(before.translation.map(row=>row.id))!==JSON.stringify(order))await c.api('PUT','/api/model-settings/order',{purpose:'translation',ids:order});
  const after=await c.api('GET','/api/model-settings');
  const automation=await c.api('GET','/api/translations/automation');
  if(c.hash(JSON.stringify(before.jev))!==c.hash(JSON.stringify(after.jev)))throw Error('JEV_CHANGED_DURING_CONFIGURATION');
  if(JSON.stringify(after.translation.map(row=>row.id))!==JSON.stringify(order)||after.translation.find(row=>row.id===c.ids.silicon)?.model!=='deepseek-ai/DeepSeek-V4-Flash')throw Error('SETTINGS_READBACK_MISMATCH');
  for(const row of before.translation){
   const next=after.translation.find(item=>item.id===row.id);
   if(!next||row.enabled!==next.enabled||row.channel!==next.channel||row.secretHint!==next.secretHint||
      (row.id!==c.ids.silicon&&(row.model!==next.model||row.baseUrl!==next.baseUrl)))throw Error('UNRELATED_SETTING_CHANGED');
  }
  if(automation.sync.state!=='synced'||automation.sync.desiredRevision!==automation.sync.appliedRevision)throw Error('KEY_SYNC_NOT_READY');
  result={ok:true,mode,translation:after.translation.map(brief),sync:automation.sync,jevUnchanged:true,effects:'One existing SiliconFlow model/base updated with Key preserved; translation order updated; other credentials and JEV untouched'};
 }else if(mode==='canary'){
  const state=await c.paused(client);c.passed();
  const published=c.read('tmp/translation-routing/published.json');
  if(!published.ok||published.mode!=='canary')throw Error('CANARY_NOT_PREPARED');
  if(fs.existsSync(path.join(c.dir,'canary-submitted.json')))throw Error('CANARY_ALREADY_SUBMITTED_READ_STATUS_NO_RETRY');
  const before=await c.api('GET','/api/translations/automation');
  if(before.sync.state!=='synced')throw Error('KEY_SYNC_NOT_READY');
  c.save('canary-submitted',{state:'submitting',baselineInstances:state.instances.map(row=>row.id),baselineStartedAt:before.lastRun?.startedAt,limits:{terms:9,providerRequests:12,seconds:120}});
  const dispatch=await c.api('POST','/api/translations/automation/run',{});
  result={ok:dispatch.accepted===true,mode,dispatch,beforeCounts:before.counts,baselineInstances:state.instances.map(row=>row.id),baselineStartedAt:before.lastRun?.startedAt,limits:{terms:9,providerRequests:12,seconds:120},effects:'One bounded canary dispatch; no retry; cron remains disabled'};
  c.save('canary-submitted',result);
  if(!result.ok)throw Error('CANARY_DISPATCH_NOT_ACCEPTED');
 }else if(mode==='resume'){
  await c.paused(client);
  if(!c.read('tmp/translation-routing/promoted.json').ok)throw Error('PRODUCTION_LIMITS_NOT_READY');
  await c.h.call('/open/crons/enable',client.token,'PUT',[125]);
  const state=await c.state(client),automation=await c.api('GET','/api/translations/automation');
  if(state.task.isDisabled!==0||automation.sync.state!=='synced')throw Error('RESUME_NOT_VERIFIED');
  result={ok:true,mode,state,automation,effects:'Cron 125 resumed at */10; no manual full-backfill dispatch'};
 }else{
  const state=await c.state(client),automation=await c.api('GET','/api/translations/automation');
  const ledger=c.sqlJson(`BEGIN READ ONLY; SET LOCAL statement_timeout='20s';
SELECT json_build_object('serverNow',clock_timestamp(),'run',(SELECT row_to_json(t) FROM
(SELECT run_id,started_at,finished_at,status,translated,failed,channels,updated_at FROM ops.translation_automation_run ORDER BY started_at DESC LIMIT 1) t))::text;
ROLLBACK;`);
  result={ok:true,mode,state,automation,ledger,effects:'Read-only state and ledger snapshot'};
 }
 const receipt=c.save(mode+'-'+Date.now(),result);c.save(mode+'-latest',result);console.log(JSON.stringify(receipt,null,2));
}
main().catch(error=>{const result=c.save(mode+'-failed-'+Date.now(),{ok:false,mode,code:c.safe(error),retry:false});console.error(JSON.stringify(result,null,2));process.exitCode=1;});
