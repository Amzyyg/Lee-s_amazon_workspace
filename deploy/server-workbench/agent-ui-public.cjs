'use strict';
// Anonymous public HTTP only: never reads credentials, sends cookies, or invokes models/business APIs.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),batch=path.join(root,'tmp/agent-ui-cloud-20261113');
const origin='http://42.194.143.38:18080';
const sha=data=>crypto.createHash('sha256').update(data).digest('hex');
async function main(){
  const receipt=path.join(batch,'06-public.json');if(fs.existsSync(receipt))throw Error('RECEIPT_EXISTS_DO_NOT_REPLAY');
  const p=JSON.parse(fs.readFileSync(path.join(batch,'plan.json'),'utf8'));
  const server=JSON.parse(fs.readFileSync(path.join(batch,'05a-verify.json'),'utf8'));
  if(!server.ok||server.releaseId!==p.releaseId)throw Error('SERVER_VERIFICATION_NOT_PASSED');
  const checks=[];
  async function check(route,wanted,expected){
    const response=await fetch(origin+route,{method:'GET',redirect:'error',signal:AbortSignal.timeout(20000),headers:{'Cache-Control':'no-cache'}});
    const data=Buffer.from(await response.arrayBuffer());
    const exact=!expected||(data.length===expected.bytes&&sha(data)===expected.sha256);
    const item={route,status:response.status,wanted,ok:response.status===wanted&&exact};
    if(expected)item.sha256Matches=exact;checks.push(item);
  }
  await check('/login',200,p.manifest.files['frontend/index.html']);
  await check('/agent',200,p.manifest.files['frontend/index.html']);
  await check('/api/agent/workspace',401);
  await check('/private/agent/models.json',404);
  const assets=Object.entries(p.manifest.files).filter(([name])=>/^frontend\/assets\/(index-|AgentChatView-|AgentSettingsView-).+\.(css|js)$/.test(name));
  if(assets.length<4)throw Error('REQUIRED_PUBLIC_ASSET_SELECTION_EMPTY');
  for(const [name,expected]of assets)await check('/'+name.slice(9),200,expected);
  const result={ok:checks.every(row=>row.ok),phase:'public-anonymous',releaseId:p.releaseId,observedAt:new Date().toISOString(),checks,checked:checks.length,assetHashesChecked:assets.length,authenticatedRequests:0,realModelCalls:0,businessQueries:0,privateFilesUploaded:0,httpWithoutTLS:true};
  fs.writeFileSync(receipt,JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(result,null,2));if(!result.ok)process.exitCode=1;
}
main().catch(error=>{console.error(/^[A-Z0-9_]+$/.test(error.message)?error.message:'PUBLIC_CHECK_FAILED_DETAILS_REDACTED');process.exitCode=1;});
