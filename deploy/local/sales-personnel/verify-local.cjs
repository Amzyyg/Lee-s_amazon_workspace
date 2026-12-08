'use strict';
// Seven local proxy requests only; the sole POST is the read-only XLSX preview. No import commit or business write.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../../..'),dir=path.join(root,'tmp/sales-personnel-activation'),src=path.join(root,'frontend/src');
const ts=require(path.join(root,'frontend/node_modules/typescript')),cache=new Map();
function load(file){
 file=path.resolve(file);assert.ok(file.startsWith(src+path.sep));if(cache.has(file))return cache.get(file).exports;
 const source=fs.readFileSync(file,'utf8').replace('import.meta.env.VITE_API_BASE','undefined');
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const module={exports:{}};cache.set(file,module);
 vm.runInThisContext('(function(require,module,exports){'+js+'\n})',{filename:file})(name=>{
  assert.ok(name.startsWith('.'));return load(path.resolve(path.dirname(file),name+'.ts'));
 },module,module.exports);return module.exports;
}
const captures=[];
function save(){fs.writeFileSync(path.join(dir,'04-http-responses.json'),JSON.stringify(captures,null,2));}
async function request(route,options={},json=true){
 const response=await fetch('http://127.0.0.1:5174'+route,{...options,signal:AbortSignal.timeout(60000),redirect:'error'});
 const text=await response.text();
 const body=json?JSON.parse(text):{bytes:Buffer.byteLength(text),hasViteClient:text.includes('/@vite/client')};
 captures.push({route,method:options.method||'GET',status:response.status,body});save();
 assert.equal(response.status,200,'LOCAL_HTTP_STATUS');return body;
}
(async()=>{
 assert.ok(JSON.parse(fs.readFileSync(path.join(dir,'03-verified.json'),'utf8')).ok,'DATABASE_VERIFY_REQUIRED');
 const api=load(path.join(src,'api/salesPersonnel.ts'));
 const settings=api.parseSettings(await request('/api/sales-personnel/settings'));
 const months=api.parseMonths(await request('/api/sales-personnel/months'));
 const rows=api.parseRows(await request('/api/sales-personnel/rows?month=2026-09'));
 assert.equal(settings.targetGroup,'\u65ed\u7403\u4e09\u7ec4');assert.equal(settings.revision,'1');
 assert.deepEqual(settings.knownOperators,[]);assert.deepEqual(settings.selectedOperators,[]);assert.deepEqual(settings.pendingOperators,[]);
 assert.equal(months.revision,settings.revision);assert.equal(months.targetGroup,settings.targetGroup);assert.deepEqual(months.months,[]);
 assert.equal(rows.revision,settings.revision);assert.equal(rows.month,'2026-09');assert.equal(rows.previousMonth,'2026-08');
 assert.equal(rows.targetGroup,settings.targetGroup);assert.equal(rows.totalRows,0);assert.deepEqual(rows.rows,[]);
 const reference=path.join(root,'参考','AD运营划分-9月.xlsx');
 const form=new FormData();form.append('file',new Blob([fs.readFileSync(reference)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),path.basename(reference));
 const preview=api.parsePreview(await request('/api/sales-personnel/imports/preview',{method:'POST',body:form}));
 assert.equal(preview.revision,settings.revision);assert.equal(preview.targetGroup,settings.targetGroup);
 assert.equal(preview.totalRows,2377);assert.equal(preview.retainedRows,492);assert.equal(preview.filteredRows,1885);assert.equal(preview.columns.length,15);
 assert.equal(preview.mapping.sequence,2);assert.equal(preview.mapping.sku,3);assert.equal(preview.newOperators.length,37);
 assert.deepEqual(preview.errors,[]);assert.deepEqual(preview.missingFields,[]);
 assert.deepEqual(preview.months,[{month:'2026-09',incomingRows:492,existingRows:0}]);
 const after=api.parseSettings(await request('/api/sales-personnel/settings'));
 assert.deepEqual(after,settings,'PREVIEW_MUST_NOT_CHANGE_SETTINGS');
 await request('/sales-personnel',{},false);
 await request('/src/views/salesPersonnel/SalesPersonnelView.vue',{},false);
 const receipt={ok:true,at:new Date().toISOString(),url:'http://127.0.0.1:5174/sales-personnel',localRequests:captures.length,
  productionParserResponses:5,referencePreview:{totalRows:preview.totalRows,retainedRows:preview.retainedRows,filteredRows:preview.filteredRows,columns:preview.columns.length,newOperators:preview.newOperators.length},
  initialBusinessRows:rows.totalRows,settingsUnchangedAfterPreview:true,importCommitted:false,browserVerified:false,serverApplicationPublished:false};
 fs.writeFileSync(path.join(dir,'05-http-verified.json'),JSON.stringify(receipt,null,2));console.log(JSON.stringify(receipt));
})().catch(error=>{
 save();const code=typeof error.code==='string' && /^[A-Z0-9_]+$/.test(error.code)?error.code:'LOCAL_ACCEPTANCE_FAILED';
 const receipt={ok:false,at:new Date().toISOString(),code,capturedResponses:captures.length};
 fs.writeFileSync(path.join(dir,'05-http-failed.json'),JSON.stringify(receipt,null,2));console.error(JSON.stringify(receipt));process.exitCode=1;
});
