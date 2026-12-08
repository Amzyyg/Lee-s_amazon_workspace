'use strict';
// Offline acceptance of captured server policy/coverage responses; never sends a request.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),dir=path.join(root,'tmp/keyword-natural-server-20261105'),src=path.join(root,'frontend/src');
const read=name=>JSON.parse(fs.readFileSync(path.join(dir,name+'.json'),'utf8'));
const nativeFetch=globalThis.fetch;globalThis.fetch=()=>{throw Error('NETWORK_FORBIDDEN')};
try{
 assert.ok(read('05-verified').ok && read('07-parser-verified').ok);
 const data=read('data-verify');assert.ok(data.ok);assert.equal(data.opsRows,0);assert.equal(data.readerRows,0);
 const ts=require(path.join(root,'frontend/node_modules/typescript')),cache=new Map();
 function load(file){
  file=path.resolve(file);assert.ok(file.startsWith(src+path.sep));if(cache.has(file))return cache.get(file).exports;
  const text=fs.readFileSync(file,'utf8').replace('import.meta.env.VITE_API_BASE','undefined');
  const js=ts.transpileModule(text,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const module={exports:{}};cache.set(file,module);
  vm.runInThisContext('(function(require,module,exports){'+js+'\n})',{filename:file})(name=>{assert.ok(name.startsWith('.'));return load(path.resolve(path.dirname(file),name+'.ts'));},module,module.exports);return module.exports;
 }
 const api=load(path.join(src,'api/keywordMonitoring.ts')),model=load(path.join(src,'views/operations/keywordMonitoring/rankMatrix.ts'));
 const responses=read('05-responses'),scopes=[];
 for(const row of responses.filter(x=>x.route.includes('/keyword-monitoring/config/'))){assert.equal(row.body.collectionPolicy,api.NATURAL_GAP_POLICY);scopes.push({site:row.body.config.siteCode,primary:row.body.config.providerId,policy:row.body.collectionPolicy});}
 assert.equal(scopes.length,data.snapshot.database.scopes.length);
 const ranks=[];
 for(const row of responses.filter(x=>x.route.includes('/keyword-monitoring/ranks?') && x.status===200)){
  assert.ok(Array.isArray(row.body.naturalFailures));assert.equal(row.body.naturalFailures.length,0,'NO_FAKE_HISTORICAL_CHECKS');
  const cells=model.matrixRows(row.body).flatMap(x=>x.cells),colored=cells.filter(x=>x.trend);
  ranks.push({position:row.body.position,rows:row.body.rows.length,recordedFailures:0,coloredCells:colored.length,coloredWithoutTotal:colored.filter(x=>x.point.totalRank===null).length});
 }
 assert.equal(ranks.length,2);assert.ok(ranks.some(x=>x.coloredWithoutTotal>0));
 const result={observedAt:new Date().toISOString(),ok:true,policy:api.NATURAL_GAP_POLICY,scopes,ranks,initialCheckRows:0,networkRequests:0,collectionDispatched:false,browserVerified:false};
 fs.writeFileSync(path.join(dir,'08-policy-verified.json'),JSON.stringify(result,null,2),{flag:'wx'});console.log(JSON.stringify(result));
}catch(error){console.error('NATURAL_POLICY_ACCEPTANCE_FAILED');process.exitCode=1;}finally{globalThis.fetch=nativeFetch;}
