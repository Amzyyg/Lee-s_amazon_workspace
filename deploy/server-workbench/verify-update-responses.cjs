'use strict';
// Offline replay of the freshly captured server responses through unchanged production frontend parsers.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),batch=process.env.YFN_DEPLOY_BATCH;
if(!batch||!/^[a-z0-9-]{1,80}$/.test(batch))throw Error('DEPLOY_BATCH_REQUIRED');
const dir=path.join(root,'tmp',batch),src=path.join(root,'frontend/src');
const ts=require(path.join(root,'frontend/node_modules/typescript')),cache=new Map();
function load(file){
 file=path.resolve(file);assert.ok(file.startsWith(src+path.sep));if(cache.has(file))return cache.get(file).exports;
 const source=fs.readFileSync(file,'utf8').replace('import.meta.env.VITE_API_BASE','undefined');
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const module={exports:{}};cache.set(file,module);
 vm.runInThisContext('(function(require,module,exports){'+js+'\n})',{filename:file})(name=>{assert.ok(name.startsWith('.'));return load(path.resolve(path.dirname(file),name+'.ts'));},module,module.exports);return module.exports;
}
const saved=JSON.parse(fs.readFileSync(path.join(dir,'05-responses.json'),'utf8')),nativeFetch=globalThis.fetch;
function identity(route){const u=new URL(route,'http://offline.invalid');return u.pathname+'?'+JSON.stringify([...u.searchParams].sort(([a],[b])=>a.localeCompare(b)));}
const used=new Set();
globalThis.fetch=async(input,options={})=>{
 assert.equal((options.method||'GET').toUpperCase(),'GET');const key=identity(String(input));
 const row=saved.find(r=>identity(r.route)===key);assert.ok(row,'UNCAPTURED_REQUEST_NETWORK_FORBIDDEN');used.add(row.route);
 return new Response(JSON.stringify(row.body),{status:row.status,headers:{'content-type':'application/json'}});
};
(async()=>{
 if(process.env.YFN_DEPLOY_PROFILE==='joint-release'){
  const sp=load(path.join(src,'api/salesPersonnel.ts')),dr=load(path.join(src,'api/dailyReview.ts')),bd=load(path.join(src,'api/businessDiagnostics.ts')),goals=load(path.join(src,'api/performanceGoals.ts'));
  let parsed=0;
  for(const row of saved){
   assert.equal(row.status,200);const u=new URL(row.route,'http://offline.invalid'),q=Object.fromEntries(u.searchParams);let parse;
   if(u.pathname==='/api/sales-personnel/settings')parse=sp.parseSettings;
   else if(u.pathname==='/api/sales-personnel/months')parse=sp.parseMonths;
   else if(u.pathname==='/api/sales-personnel/rows')parse=sp.parseRows;
   else if(u.pathname==='/api/sales-personnel/imports/preview')parse=sp.parsePreview;
   else if(u.pathname==='/api/daily-review/options')parse=bd.parseDiagnosticsOptions;
   else if(u.pathname.startsWith('/api/daily-review/'))parse=raw=>dr.parseDrResponse(raw,u.pathname.split('/').at(-1),q);
   else if(u.pathname==='/api/performance-goals/options')parse=goals.parseOptions;
   else if(u.pathname==='/api/performance-goals/dashboard')parse=goals.parseDashboard;
   else throw Error('UNEXPECTED_JOINT_RESPONSE');
   parse(row.body);parsed++;
  }
  assert.equal(parsed,13);const result={observedAt:new Date().toISOString(),ok:true,profile:'joint-release',networkRequests:0,productionParserResponses:parsed,readOnlyPreviewIncluded:true,browserChecked:false};
  fs.writeFileSync(path.join(dir,'07-parser-verified.json'),JSON.stringify(result,null,2),{flag:'wx'});console.log(JSON.stringify(result));return;
 }
 if(process.env.YFN_DEPLOY_PROFILE==='fba-review'){
  const fbd=load(path.join(src,'api/fbaDistribution.ts')),dr=load(path.join(src,'api/dailyReview.ts'));
  const bd=load(path.join(src,'api/businessDiagnostics.ts')),goals=load(path.join(src,'api/performanceGoals.ts')),http=load(path.join(src,'api/http.ts'));
  let parsed=0,rejected=0;
  for(const row of saved){
   const u=new URL(row.route,'http://offline.invalid'),q=Object.fromEntries(u.searchParams);for(const k of ['page','pageSize'])if(k in q)q[k]=Number(q[k]);
   if(row.status!==200){
    await assert.rejects(()=>http.getJson(row.route.slice(4),{signal:AbortSignal.timeout(5000)},x=>x),e=>e.status===row.status);
    assert.equal(row.body.code,row.status===409?'staleSnapshot':'invalidIdentity');rejected++;continue;
   }
   let parse;
   if(u.pathname==='/api/performance-goals/options')parse=goals.parseOptions;
   else if(u.pathname==='/api/inventory/fba/distribution/options')parse=fbd.parseFbdOptions;
   else if(u.pathname==='/api/inventory/fba/distribution/query')parse=raw=>fbd.parseFbdList(raw,q);
   else if(u.pathname==='/api/inventory/fba/distribution/detail')parse=raw=>fbd.parseFbdDetail(raw,q);
   else if(u.pathname==='/api/daily-review/options')parse=bd.parseDiagnosticsOptions;
   else if(u.pathname.startsWith('/api/daily-review/'))parse=raw=>dr.parseDrResponse(raw,u.pathname.split('/').at(-1),q);
   else throw Error('UNEXPECTED_CAPTURED_ROUTE');
   await http.getJson(row.route.slice(4),{signal:AbortSignal.timeout(5000)},parse);parsed++;
  }
  assert.equal(parsed,8);assert.equal(rejected,2);assert.equal(used.size,saved.length);
  const result={observedAt:new Date().toISOString(),ok:true,profile:'fba-review',networkRequests:0,capturedResponses:saved.length,productionParserResponses:parsed,expectedHttpRejections:rejected,browserChecked:false};
  fs.writeFileSync(path.join(dir,'07-parser-verified.json'),JSON.stringify(result,null,2),{flag:'wx'});console.log(JSON.stringify(result));return;
 }
 const aging=load(path.join(src,'api/inventoryAging.ts'));
 const inventory=await aging.fetchInventoryAging({shop:'all',region:'all'},AbortSignal.timeout(5000));assert.equal(inventory.buckets.length,5);
 const api=load(path.join(src,'api/keywordMonitoring.ts'));assert.deepEqual(api.RANK_POSITIONS,['or','sbv']);
 const scopes=[];
 for(const row of saved.filter(r=>r.route.startsWith('/api/operations/keyword-monitoring/config/'))){const parts=row.route.split('/');const scope={projectId:parts.at(-2),siteCode:parts.at(-1)};const state=await api.fetchMonitor(scope,AbortSignal.timeout(5000));assert.equal(state.config.providerId,row.body.config.providerId);scopes.push(scope.siteCode);}
 let rejected=0,ranks=0;
 for(const row of saved.filter(r=>r.route.startsWith('/api/operations/keyword-monitoring/ranks?'))){const q=new URL(row.route,'http://offline.invalid').searchParams;const scope={projectId:q.get('projectId'),siteCode:q.get('siteCode')};
  try{const r=await api.fetchRanks(scope,q.get('keyword'),q.get('position'),null,null,AbortSignal.timeout(5000),q.get('providerId'));assert.equal(row.status,200);assert.equal(r.providerId,row.body.providerId);ranks++;}
  catch(e){if(row.status!==409)throw e;assert.equal(e.status,409);assert.equal(row.body.code,'configurationChanged');rejected++;}
 }
 assert.equal(ranks,2);assert.equal(rejected,1);assert.equal(used.size,saved.length);
 const result={observedAt:new Date().toISOString(),ok:true,networkRequests:0,capturedResponses:saved.length,productionParserResponses:used.size,keywordScopes:scopes,rankModes:ranks,staleProviderRejected:rejected,agingRows:inventory.rowCount,browserChecked:false};
 fs.writeFileSync(path.join(dir,'07-parser-verified.json'),JSON.stringify(result,null,2),{flag:'wx'});console.log(JSON.stringify(result));
})().catch(()=>{console.error('OFFLINE_RESPONSE_PARSER_VERIFICATION_FAILED');process.exitCode=1;}).finally(()=>{globalThis.fetch=nativeFetch;});
