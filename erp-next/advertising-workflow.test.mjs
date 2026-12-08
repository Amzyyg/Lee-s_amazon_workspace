import assert from 'node:assert/strict'
import { createTermPanel,parseTermResponse,simulationRequest } from './advertising-terms.js'
import { parseTranslationResults,parseJevResult } from './advertising-models.js'
import { createModelPanel } from './advertising-models.js'
import { createGlobalPanel } from './advertising-global.js'
import { encodeAdvertising,decodeAdvertising } from './advertising-query.js'
import { campaignDefaults } from './advertising-contract.js'
import { parseCampaignList } from './advertising-contract.js'
const address={marketId:'49',campaignId:'c1',startDate:'2026-03-01',endDate:'2026-03-07',displayCurrency:'CNY'}
const row={itemKey:'k1',kind:'searchTerms',text:'Exact Original',campaignId:'c1',adGroupId:'g1',groupKey:'c1:g1',targetId:'t1',sourceFamily:'keyword',origin:'manual',metrics:{cost:{state:'zero',value:'0'}},sourceDetail:{source:'synthetic'}}
assert.equal(simulationRequest('singleSearchTermRemoval',address,[row]).items[0].text,'Exact Original')
assert.throws(()=>simulationRequest('batchTargetRemoval',address,[{...row,targetId:null}]),/身份/)
assert.throws(()=>simulationRequest('singleSearchTermRemoval',address,[{...row,identityMode:'merged'}]),/身份/)
assert.throws(()=>parseTermResponse({queryEcho:{page:2},rows:[row]},{page:1}),/回显/)
assert.throws(()=>parseTranslationResults({targetLanguage:'zh-CN',items:[{text:'other',status:'cached',translation:'错'}]},[row.text]),/身份/)
const missing={status:'missing',label:null,confidence:null,probabilities:null}
const q={...address,asin:'B000000001',credentialId:'m1'}
const jev={scope:address,asin:{selected:q.asin},model:{credentialId:'m1'},terms:[{term:row.text,semantic:missing,data:missing}]}
assert.equal(parseJevResult(jev,q,[row.text]).terms[0].semantic.label,null)
assert.throws(()=>parseJevResult({...jev,model:{credentialId:'other'}},q,[row.text]),/模型/)
const view={tab:'searchTerms',adGroupId:'g1',targetId:'t1',targetFamily:'keyword',page:3,pageSize:20,sort:{field:'cost',direction:'desc'}}
assert.deepEqual(decodeAdvertising(encodeAdvertising('',campaignDefaults(),'all',{...address,view})).detail.view,view)
const reportQuery={address,adGroupId:null,targetId:null,sort:{field:'cost',direction:'desc'},page:1,pageSize:50}
assert.equal(parseCampaignList({completeness:'complete',queryEcho:{...address,report:'targets',page:1,pageSize:50},rows:[{rowId:'r1',targetFamily:'keyword',text:'exact',metrics:{}}],page:1,pageSize:50,count:1,totals:[]},reportQuery,'targets').rows[0].text,'exact')
class N{constructor(tag){this.tagName=tag;this.children=[];this.listeners={};this.value='';this.textContent='';this.style={}}append(...n){this.children.push(...n)}replaceChildren(...n){this.children=n}addEventListener(k,f){(this.listeners[k]||=[]).push(f)}remove(){}emit(k){for(const f of this.listeners[k]||[])f({preventDefault(){},target:this})}}
const oldDocument=globalThis.document,oldNode=globalThis.Node
const walk=n=>[n,...n.children.flatMap(c=>c instanceof N?walk(c):[])],flush=()=>new Promise(r=>setImmediate(r))
globalThis.Node=N;globalThis.document={createElement:t=>new N(t)}
try{
 const root=new N('section'),calls=[]
 const read=async(path,payload)=>{calls.push({path,payload});if(path.endsWith('/groups/query'))return{queryEcho:payload,rows:[]};if(path.endsWith('/items/query'))return{queryEcho:payload,rows:[row],count:1};if(path.includes('/simulations/'))return{queryEcho:payload,item:{mode:'what-if',simulationType:payload.simulationType,groups:[],combined:{before:row.metrics,removed:null,after:null}}};if(path==='/api/translations/lookup')return{targetLanguage:'zh-CN',items:[{text:row.text,status:'cached',translation:'原词译文',errorCode:null}]};throw Error('Unexpected request '+path)}
 const panel=createTermPanel(root,read,address)
 assert.equal(calls.length,0)
 const toolbar=root.children[0];toolbar.children[1].value='searchTerms';toolbar.children[2].value='separate';toolbar.emit('submit');await flush()
 assert.equal(calls.length,2)
 assert.ok(!('windows'in calls[0].payload));assert.deepEqual(calls[1].payload.windows,['d7','d14','d30'])
 const check=walk(root).find(n=>n.type==='checkbox');check.checked=true;check.emit('change')
 walk(root).find(n=>n.textContent==='单搜索词移除模拟').emit('click');await flush()
 assert.equal(calls.at(-1).payload.items[0].itemKey,'k1')
 walk(root).find(n=>n.textContent==='读取选中词翻译缓存').emit('click');await flush()
 assert.equal(calls.at(-1).path,'/api/translations/lookup')
 walk(root).find(n=>n.textContent===row.text&&n.tagName==='button').emit('click')
 assert.ok(walk(root).some(n=>n.tagName==='pre'&&n.textContent.includes('sourceDetail')))
 const oldWindow=globalThis.window;globalThis.window={confirm:()=>false}
 try{const modelRoot=new N('section'),modelCalls=[];const model=createModelPanel(modelRoot,async(path,payload)=>{modelCalls.push({path,payload});if(path.includes('/options?'))return{scope:{...address,adGroupId:null,targetFamily:null,targetId:null},available:true,maxTermsPerRequest:10,asin:{choices:['B000000001']},models:[{credentialId:'m1',channel:'synthetic',model:'synthetic'}]};if(path.includes('/lookup?'))return jev;return{targetLanguage:'zh-CN',items:[{text:row.text,status:'missing',translation:null,errorCode:null}]}},address,()=>[row]);walk(modelRoot).find(n=>n.textContent==='读取JEV选项').emit('click');await flush();const controls=modelRoot.children[0];controls.children[4].value='B000000001';controls.children[5].value='m1';walk(modelRoot).find(n=>n.textContent==='执行JEV判断（可能收费）').emit('click');await flush();assert.equal(modelCalls.length,1);walk(modelRoot).find(n=>n.textContent==='翻译缺失词（可能收费）').emit('click');await flush();assert.equal(modelCalls.length,2);assert.equal(modelCalls[1].path,'/api/translations/lookup');model.stop()}finally{globalThis.window=oldWindow}
 const globalRoot=new N('section'),globalCalls=[];const globalPanel=createGlobalPanel(globalRoot,async(path)=>{globalCalls.push(path);return{item:{mode:'campaignTerms',campaign:{campaignId:'c1'},searchTerms:[],keywords:[],hasMore:false}}},address);assert.equal(globalCalls.length,0);globalRoot.children[0].children[0].value='campaignTerms';globalRoot.children[0].emit('submit');await flush();assert.ok(globalCalls[0].includes('/49/c1/global?'));globalPanel.stop()
 panel.stop();assert.equal(calls.some(c=>c.path.includes('/judge')||c.path.includes('/translate')),false)
 console.log('advertising workflow: term drill, exact selection/simulation, cache-only translation, JEV identity and detail URL checks passed (offline)')
}finally{globalThis.document=oldDocument;globalThis.Node=oldNode}
