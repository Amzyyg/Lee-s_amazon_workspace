'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../../..'),dir=path.join(root,'tmp/keyword-provider-activation');
const ts=require(path.join(root,'frontend/node_modules/typescript'));
const cache=new Map();
// Execute the unchanged production parsers in memory; the only environment substitution is Vite's API base.
function loadTs(file){
  file=path.resolve(file);if(cache.has(file))return cache.get(file).exports;
  assert.ok(file.startsWith(path.join(root,'frontend/src/api')+path.sep));
  const source=fs.readFileSync(file,'utf8').replace('import.meta.env.VITE_API_BASE','undefined');
  const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const module={exports:{}};cache.set(file,module);
  vm.runInThisContext('(function(require,module,exports){'+js+'\n})',{filename:file})((name)=>{assert.ok(name.startsWith('./'));return loadTs(path.resolve(path.dirname(file),name+'.ts'));},module,module.exports);
  return module.exports;
}
const nativeFetch=globalThis.fetch,responses=[];
const saved=process.argv.includes('--resume')?JSON.parse(fs.readFileSync(path.join(dir,'local-responses.json'),'utf8')):[];
globalThis.fetch=async(input,options={})=>{
  assert.equal((options.method||'GET').toUpperCase(),'GET','READ_ONLY_REQUESTS_ONLY');
  const url=new URL(String(input),'http://127.0.0.1:5174');assert.equal(url.origin,'http://127.0.0.1:5174');
  const cached=saved.find(x=>x.path===url.pathname && x.query===url.search);
  const response=cached?new Response(JSON.stringify(cached.body),{status:cached.status,headers:{'content-type':'application/json'}}):await nativeFetch(url,{...options,signal:options.signal||AbortSignal.timeout(30000)});
  if(response.headers.get('content-type')?.includes('application/json'))responses.push({path:url.pathname,query:url.search,status:response.status,body:await response.clone().json()});
  return response;
};
async function main(){
  const baseline=JSON.parse(fs.readFileSync(path.join(dir,'preflight.json'),'utf8'));
  const api=loadTs(path.join(root,'frontend/src/api/keywordMonitoring.ts'));
  assert.deepEqual(api.RANK_POSITIONS,['or','sbv']);assert.deepEqual(api.MONITOR_PROVIDERS,['sorftime-legacy','xydc']);
  const scopes=[];let sample;
  for(const original of baseline.database.scopes){
    const scope={projectId:original.project_id,siteCode:original.site_code};
    const state=await api.fetchMonitor(scope,AbortSignal.timeout(30000)),config=state.config;
    assert.equal(config.providerId,'sorftime-legacy');assert.deepEqual(config.asins,original.asins);assert.deepEqual(config.keywords,original.keywords);
    assert.deepEqual(config.enabledPairs,original.enabled_pairs);assert.equal(config.enabled,original.enabled);
    scopes.push({site:scope.siteCode,providerId:config.providerId,asins:config.asins.length,keywords:config.keywords.length,enabledPairs:config.enabledPairs.length,parsed:true});
    if(scope.siteCode==='DE')sample={scope,keyword:config.keywords[0]};
  }
  assert.ok(sample);const ranks=[];
  for(const position of api.RANK_POSITIONS){
    const data=await api.fetchRanks(sample.scope,sample.keyword,position,null,null,AbortSignal.timeout(30000),'sorftime-legacy');
    assert.equal(data.providerId,'sorftime-legacy');assert.deepEqual(data.rows,[]);assert.deepEqual(data.dates,[]);
    ranks.push({site:sample.scope.siteCode,position,providerId:data.providerId,rowCount:data.rows.length,dateCount:data.dates.length,parsed:true});
  }
  let staleRejected=false;
  try{await api.fetchRanks(sample.scope,sample.keyword,'or',null,null,AbortSignal.timeout(30000),'xydc');}
  catch(e){assert.equal(e.status,409);assert.equal(responses.find(x=>x.status===409)?.body.code,'configurationChanged');staleRejected=true;}
  assert.equal(staleRejected,true);
  const agingResponse=await fetch('/api/inventory/aging?shop=all&region=all');assert.equal(agingResponse.status,200);
  const aging=await agingResponse.json();
  const previous=JSON.parse(fs.readFileSync(path.join(root,'tmp/inventory-aging-activation/10-local-verified.json'),'utf8')).samples[0];
  assert.equal(aging.asOf,previous.asOf);assert.equal(aging.rowCount,previous.rowCount);
  assert.equal(Number(aging.summary.inventoryValue.value),3302566.0541);
  assert.equal(aging.quality.ageBalanceMismatchRows,previous.ageBalanceMismatchRows);
  const home=await fetch('/');assert.equal(home.status,200);assert.ok((await home.text()).includes('/@vite/client'));
  const panel=await fetch('/src/views/operations/keywordMonitoring/KeywordMonitoringPanel.vue');assert.equal(panel.status,200);assert.ok((await panel.text()).includes('providerId'));
  const result={at:new Date().toISOString(),ok:true,productionParsers:true,replayedStoredResponses:saved.length,scopes,ranks,staleProviderRejected409:true,aging:{asOf:aging.asOf,rowCount:aging.rowCount,inventoryValue:aging.summary.inventoryValue.value,ageBalanceMismatchRows:aging.quality.ageBalanceMismatchRows,preserved:true},viteSourceAvailable:true,collectionDispatched:false,configurationWritten:false,browserVerified:false};
  fs.writeFileSync(path.join(dir,'local-verified.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
}
main().catch(error=>{console.error(JSON.stringify({code:'LOCAL_READONLY_VERIFICATION_FAILED',name:error.name,status:error.status??null,field:error.code??null}));process.exitCode=1;}).finally(()=>{fs.writeFileSync(path.join(dir,'local-responses.json'),JSON.stringify(responses,null,2));globalThis.fetch=nativeFetch;});
