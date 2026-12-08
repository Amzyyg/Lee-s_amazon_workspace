'use strict';
// Fixed loopback read-only comparison. Credentials stay in memory; receipts contain hashes, never response bodies.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../../..'),dir=path.join(root,'tmp/performance-quality-20261116');
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const body={adType:'all',campaignState:'enabled',targetingMode:'all',preset:'custom',startDate:'2026-11-09',endDate:'2026-11-15',shopIds:[],siteIds:['49'],campaignText:'',campaignIds:['106880036415071'],portfolioIds:[],ownerIds:[],asinText:'',skuText:'',comparisonEnabled:false,displayCurrency:'CNY',sort:{field:'cost',direction:'desc'},page:1,pageSize:50};
async function main(){
 const target=path.join(dir,'05-local-http.json');if(fs.existsSync(target))throw Error('RECEIPT_EXISTS_DO_NOT_REPLAY');
 const config=JSON.parse(fs.readFileSync(path.join(root,'private/backend.local.json'),'utf8').replace(/^\uFEFF/,''));
 const key=config.LocalPreview?.Key;if(typeof key!=='string'||!key)throw Error('LOCAL_KEY_MISSING');
 const cases=[['campaigns','/api/ads/campaigns/query',body,[]],['overview','/api/ads/overview/query',body,[]],['diagnostics','/api/business-diagnostics/asin?sourceAccount=jijia-main&marketId=49&asin=B0FWR3LSTR&endDate=2026-11-15&displayCurrency=original',null,['generatedAt']]];
 const checks=[];
 for(const [name,route,payload,exclude]of cases){
   const sides=[];
   for(const port of [5080,5081]){
     const start=performance.now();
     const response=await fetch('http://127.0.0.1:'+port+route,{method:payload?'POST':'GET',headers:{'X-Yfn-Local-Key':key,'X-Yfn-Internal-Service':'agent','Content-Type':'application/json','Connection':'close'},...(payload?{body:JSON.stringify(payload)}:{}),signal:AbortSignal.timeout(90000)});
     const data=Buffer.from(await response.arrayBuffer());if(response.status!==200)throw Error('LOCAL_ENDPOINT_NOT_200_'+name.toUpperCase());
     const parsed=JSON.parse(data.toString('utf8'));for(const field of exclude)delete parsed[field];
     sides.push({port,status:response.status,wallMs:Math.round((performance.now()-start)*100)/100,bytes:data.length,sha256:sha(data),canonicalSha256:sha(JSON.stringify(canonical(parsed)))});
   }
   checks.push({name,excludedTopLevelFields:exclude,exactByteEqual:sides[0].sha256===sides[1].sha256,semanticEqual:sides[0].canonicalSha256===sides[1].canonicalSha256,sides});
 }
 const result={ok:checks.every(c=>c.semanticEqual),observedAt:new Date().toISOString(),checks,localReadOnlyRequests:6,businessWrites:0,providerCalls:0,collectorOperations:0,productionRuntimeReplaced:false,note:'One fixed request per endpoint/side; candidate includes first-request startup/JIT. Not a steady-state benchmark. Diagnostic excludes only generatedAt; all other response fields and array order are compared.'};
 fs.writeFileSync(target,JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(result,null,2));if(!result.ok)process.exitCode=1;
}
main().catch(e=>{console.error(/^[A-Z0-9_]+$/.test(e.message)?e.message:'LOCAL_HTTP_CHECK_FAILED_DETAILS_REDACTED');process.exitCode=1;});
