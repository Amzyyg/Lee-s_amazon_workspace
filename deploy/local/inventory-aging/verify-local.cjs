'use strict';
// Bounded acceptance of the authorized local activation; no writes or supplier calls.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'../../..'), dir=path.join(root,'tmp/inventory-aging-activation');
const scratch=process.env.PI_SCRATCH_DIR;
const normalize=value=>value===null?null:String(value).includes('.')?String(value).replace(/0+$/,'').replace(/\.$/,''):String(value);
async function request(route,body){
 const response=await fetch('http://127.0.0.1:5174'+route,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(60000)});
 assert.equal(response.status,200,route+' status');return response.json();
}
async function main(){
 const db=JSON.parse(fs.readFileSync(path.join(dir,'03-db-verified.json'),'utf8'));
 const parser=await import(pathToFileURL(path.join(scratch,'aging-integration-build/module0.mjs')).href);
 const model=await import(pathToFileURL(path.join(scratch,'aging-integration-build/module1.mjs')).href);
 const responses=[], samples=[];
 for(const expected of db.results.slice(1)){
  const [shop,region]=expected.scope.split('/');
  const raw=await request(`/api/inventory/aging?shop=${shop}&region=${region}`);
  const actual=parser.parseAgingResponse(raw,{shop,region});
  assert.equal(actual.rowCount,expected.rowCount);
  for(const key of ['inventoryValue','sellingValue','transitValue','sellingQuantity','over90Quantity','over180Quantity']) assert.equal(normalize(actual.summary[key].value),normalize(expected[key]),expected.scope+'/'+key);
  for(const key of ['over90SkuCount','over180SkuCount']) assert.equal(actual.summary[key],expected[key]);
  assert.deepEqual(actual.buckets.map(x=>normalize(x.quantity.value)),expected.buckets.map(normalize));
  assert.equal(actual.quality.ageBalanceMismatchRows,expected.ageBalanceMismatchRows);
  const kpis=model.buildKpis(actual.summary);assert.equal(kpis.length,7);
  assert.equal(kpis[3].text,(Number(expected.over90Quantity)/Number(expected.sellingQuantity)*100).toFixed(1)+'%');
  assert.equal(kpis[5].text,(Number(expected.over180Quantity)/Number(expected.sellingQuantity)*100).toFixed(1)+'%');
  responses.push({scope:expected.scope,response:raw});
  samples.push({scope:expected.scope,rowCount:actual.rowCount,asOf:actual.asOf,completeness:actual.completeness,warnings:actual.warnings,kpis:kpis.map(k=>({label:k.label,text:k.text,unit:k.unit})),ageBalanceMismatchRows:actual.quality.ageBalanceMismatchRows});
 }
 const ageKeys=['age0To30','age31To60','age61To90','age91To180','ageOver180'];
 const options=await request('/api/inventory/fba/options');
 for(const key of ageKeys) assert.ok(options.modes.current.columns.includes(key)&&options.modes.current.sortableFields.includes(key),'current options '+key);
 const rows=await request('/api/inventory/fba/current/query',{page:1,pageSize:25,sort:{field:'age91To180',direction:'desc'}});
 assert.equal(rows.total,db.results[1].rowCount);assert.equal(rows.rows.length,25);
 for(const row of rows.rows)for(const key of ageKeys) assert.ok(Object.hasOwn(row.quantities,key),'current row '+key);
 for(let i=1;i<rows.rows.length;i++)assert.ok(Number(rows.rows[i-1].quantities.age91To180)>=Number(rows.rows[i].quantities.age91To180),'age sort descending');
 const source=await fetch('http://127.0.0.1:5174/src/views/inventoryAging/InventoryAgingView.vue',{signal:AbortSignal.timeout(15000)});
 assert.equal(source.status,200);assert.ok((await source.text()).includes('fetchInventoryAging'));
 fs.writeFileSync(path.join(scratch,'aging-live-responses.json'),JSON.stringify(responses,null,2));
 const receipt={at:new Date().toISOString(),ok:true,samples,currentTable:{total:rows.total,checkedRows:25,ageColumns:ageKeys,sort:'age91To180 desc'},frontendModuleServed:true,realParserPassed:true,browserChecked:false,collectionCalls:0,businessWrites:0};
 fs.writeFileSync(path.join(dir,'10-local-verified.json'),JSON.stringify(receipt,null,2));console.log(JSON.stringify(receipt));
}
main().catch(error=>{console.error(error instanceof assert.AssertionError?error.message:'LOCAL_AGING_VERIFICATION_FAILED_DETAILS_REDACTED');process.exitCode=1;});
