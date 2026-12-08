'use strict';
// Anonymous public checks only. No credentials, cookies, business queries or provider calls.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),batch=path.join(root,'tmp/agent-foundation-cloud-20261116');
const sha=data=>crypto.createHash('sha256').update(data).digest('hex');
async function main(){
  const target=path.join(batch,'06-public.json');if(fs.existsSync(target))throw Error('RECEIPT_EXISTS_DO_NOT_REPLAY');
  const plan=JSON.parse(fs.readFileSync(path.join(batch,'plan.json'),'utf8'));
  const server=JSON.parse(fs.readFileSync(path.join(batch,'05-verify.json'),'utf8'));
  if(!server.ok||server.releaseId!==plan.releaseId)throw Error('SERVER_VERIFY_REQUIRED');
  const checks=[];
  async function check(route,status,expected){
    const response=await fetch('http://42.194.143.38:18080'+route,{method:'GET',redirect:'error',signal:AbortSignal.timeout(20000),headers:{'Cache-Control':'no-cache'}});
    const data=Buffer.from(await response.arrayBuffer()),match=!expected||(data.length===expected.bytes&&sha(data)===expected.sha256);
    checks.push({route,status:response.status,expectedStatus:status,ok:response.status===status&&match,...(expected?{sha256Matches:match}:{})});
  }
  await check('/login',200,plan.manifest.files['frontend/index.html']);
  await check('/agent',200,plan.manifest.files['frontend/index.html']);
  await check('/api/agent/workspace',401);await check('/api/agent/sessions',401);
  await check('/private/agent/models.json',404);
  const assets=Object.entries(plan.manifest.files).filter(([name])=>/^frontend\/assets\/(index-|AgentChatView-|AgentSettingsView-).+\.(css|js)$/.test(name));
  if(assets.length<4)throw Error('REQUIRED_ASSETS_MISSING');
  for(const [name,expected]of assets)await check('/'+name.slice(9),200,expected);
  const result={ok:checks.every(c=>c.ok),phase:'public-anonymous',releaseId:plan.releaseId,observedAt:new Date().toISOString(),checks,checked:checks.length,assetHashesChecked:assets.length,authenticatedRequests:0,realModelCalls:0,businessQueries:0,privateFilesUploaded:0,httpWithoutTLS:true};
  fs.writeFileSync(target,JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(result,null,2));if(!result.ok)process.exitCode=1;
}
main().catch(error=>{console.error(/^[A-Z0-9_]+$/.test(error.message)?error.message:'PUBLIC_CHECK_FAILED_DETAILS_REDACTED');process.exitCode=1;});
