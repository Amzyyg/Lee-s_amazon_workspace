// New foundation seams only: real temporary backend receipts, production parsers and real Vue components. No browser/network.
import assert from 'node:assert/strict'
import { it } from 'node:test'
import { readFileSync } from 'node:fs'
import { createRenderer, h, nextTick, type Component } from 'vue'
import { parseArtifact, parseAdviceReview, parseAdviceRecord, parseRootRun, parseRunPage, parseResultSnapshot, parseFinding, followRootRun } from '../src/api/agentFoundation'
import { parseTask } from '../src/api/agentAssetParsers'
import AgentFoundationPanel from '../src/views/agent/AgentFoundationPanel.vue'
import AgentAdviceReview from '../src/views/agent/AgentAdviceReview.vue'
import AgentFinding from '../src/views/agent/AgentFinding.vue'
import AgentAdviceCards from '../src/views/agent/AgentAdviceCards.vue'
import { parseAdvertisingAdvice, parseConversation } from '../src/api/agent'
import type { StreamFrame } from '../src/types/agent'
const receipt=JSON.parse(readFileSync('tests/fixtures/agent-foundation-receipt.json','utf8')) as Record<string,unknown>
const run=parseRootRun(receipt.run),task=parseTask(receipt.task),result=parseResultSnapshot(receipt.result),artifact=parseArtifact(receipt.artifact)
const reviewEnvelope=receipt.review as Record<string,unknown>,review=parseAdviceReview(reviewEnvelope.review),advice=parseAdviceRecord(reviewEnvelope.advice)
it('production parsers consume actual temporary backend run/result/review/artifact and preserve namespaces',()=>{
 const page=parseRunPage(receipt.events);assert.equal(page.run.id,run.id);assert.equal(task.resultSnapshots?.[0]?.runId,result.runId);assert.equal(review.adviceId,advice.id);assert.equal(artifact.resultRevision,result.revision);assert.equal(result.verified,false)
 assert.throws(()=>parseRootRun({...receipt.run as object,status:'unknown'}));assert.throws(()=>parseResultSnapshot({...receipt.result as object,verified:true}));assert.throws(()=>parseRunPage({...receipt.events as object,next:999}));assert.throws(()=>parseAdviceReview({...reviewEnvelope.review as object,actor:'inventedEmployee'}))
})
class HostDocument { activeElement = null }
interface Node {tag:string;props:Record<string,unknown>;text:string;parent:Node|null;children:Node[];value:unknown;checked:boolean;selected:boolean;options:Node[];tagName:string;type:string;addEventListener:()=>void;removeEventListener:()=>void;getRootNode:()=>HostDocument}
const make=(tag:string,text=''):Node=>{const n={tag,text,props:{},parent:null,children:[],value:'',checked:false,selected:false,addEventListener(){},removeEventListener(){},getRootNode:()=>new HostDocument()} as unknown as Node;Object.defineProperties(n,{tagName:{get:()=>tag.toUpperCase()},type:{get:()=>n.props.type??''},options:{get:()=>all(n).filter(row=>row.tag==='option')}});return n}
const all=(n:Node):Node[]=>[n,...n.children.flatMap(all)],text=(n:Node):string=>n.text+n.children.map(text).join('')
const insert=(n:Node,p:Node,a?:Node|null):void=>{if(n.parent)n.parent.children.splice(n.parent.children.indexOf(n),1);n.parent=p;const at=a?p.children.indexOf(a):-1;p.children.splice(at<0?p.children.length:at,0,n)}
const renderer=createRenderer<Node,Node>({createElement:tag=>make(tag),createText:v=>make('#text',v),createComment:v=>make('#comment',v),setText:(n,v)=>{n.text=v},setElementText:(n,v)=>{n.children=v?[{...make('#text',v),parent:n}]:[]},patchProp:(n,k,_old,v)=>{n.props[k]=v},parentNode:n=>n.parent,nextSibling:n=>n.parent?.children[n.parent.children.indexOf(n)+1]??null,insert,remove:n=>{if(n.parent)n.parent.children.splice(n.parent.children.indexOf(n),1);n.parent=null},insertStaticContent:(v,p,a)=>{const n=make('#static',v);insert(n,p,a);return[n,n]},setScopeId:()=>{}})
const by=(n:Node,id:string)=>all(n).find(row=>row.props['data-agent']===id)
function click(n:Node|undefined,event='onClick',value:unknown={preventDefault(){}}):unknown{assert.ok(n,'control exists');const fn=n.props[event];assert.ok(fn,'handler exists');return (fn as (v:unknown)=>unknown)(value)}
async function until(fn:()=>boolean):Promise<void>{for(let n=0;n<100;n++){await nextTick();if(fn())return;await new Promise(r=>setTimeout(r,0))}assert.fail('component state not reached')}
interface Call {url:string;method:string;body:Record<string,unknown>|null}
function mount(component:Component,props:Record<string,unknown>,handler:(call:Call)=>Response){const root=make('root'),calls:Call[]=[],errors:unknown[]=[],old=globalThis.fetch,doc=Object.getOwnPropertyDescriptor(globalThis,'Document');Object.defineProperty(globalThis,'Document',{value:HostDocument,configurable:true});globalThis.fetch=(async(url:RequestInfo|URL,init?:RequestInit)=>{const call={url:String(url),method:init?.method??'GET',body:typeof init?.body==='string'?JSON.parse(init.body) as Record<string,unknown>:null};calls.push(call);return handler(call)}) as typeof fetch;const app=renderer.createApp({render:()=>h(component,props)});app.config.errorHandler=e=>errors.push(e);app.mount(root);return {root,calls,cleanup(){app.unmount();globalThis.fetch=old;if(doc)Object.defineProperty(globalThis,'Document',doc);else Reflect.deleteProperty(globalThis,'Document');assert.deepEqual(errors,[],'render and lifecycle errors cannot be swallowed')}}}
it('actual result component reads saved run log and saves only the selected fixed report',async()=>{
 const f=mount(AgentFoundationPanel,{sessionId:run.sessionId,task,locked:false},call=>{if(call.url.endsWith('/runs'))return Response.json({items:[run]});if(call.url.includes('/events?after='))return Response.json(receipt.events);if(call.url.endsWith('/artifacts'))return Response.json({...artifact,format:'markdown',mediaType:'text/markdown; charset=utf-8'});throw Error('Unexpected request '+call.url)})
 try{assert.ok(text(f.root).includes('结果 v1'));assert.equal(f.calls.length,0);await click(by(f.root,'foundation-load-runs'));await until(()=>!!by(f.root,'foundation-run'));const eventButton=all(f.root).find(n=>n.tag==='button'&&text(n)==='查看保存事件');await click(eventButton);await until(()=>text(f.root).includes('持久事件'))
 await click(by(f.root,'foundation-save-markdown'));await until(()=>!!by(f.root,'foundation-artifact'));const writes=f.calls.filter(call=>call.method!=='GET');assert.equal(writes.length,1);assert.deepEqual(writes[0]!.body,{confirmed:true,resultRevision:1,templateVersion:1,format:'markdown'});assert.ok(!f.calls.some(call=>/messages|query|search/.test(call.url)))}finally{f.cleanup()}
})
it('actual advice editor preserves typed draft and expected version on 409 and never executes or retries',async()=>{
 const f=mount(AgentAdviceReview,{sessionId:run.sessionId,taskId:task.id,adviceId:advice.id,locked:false},call=>call.method==='GET'?Response.json({advice,review}):Response.json({title:'adviceReviewConflict',detail:'Changed'},{status:409}))
 try{await click(by(f.root,'advice-review-load'));await until(()=>!!by(f.root,'advice-review-note'));click(by(f.root,'advice-review-note'),'onUpdate:modelValue','LOCAL_REVIEW_DRAFT');await nextTick();const form=all(f.root).find(n=>n.tag==='form');await click(form,'onSubmit');await until(()=>text(f.root).includes('本地草稿及原版本保留'));assert.equal(by(f.root,'advice-review-note')!.value,'LOCAL_REVIEW_DRAFT');const writes=f.calls.filter(call=>call.method==='PUT');assert.equal(writes.length,1);assert.equal(writes[0]!.body!.expectedRevision,review.revision);assert.ok(!f.calls.some(call=>/execute|advertising|query|messages/.test(call.url)))}finally{f.cleanup()}
})
it('reattach replays ordered deltas and rollback once, then reads transcript without POST',async()=>{
 const old=globalThis.fetch,calls:Call[]=[],frames:StreamFrame[]=[],stamp='2026-11-14T00:00:00.000Z'
 const transcript={id:run.sessionId,title:'Offline',selection:run.effectiveContext.selection,businessScope:null,dataAccess:'none',state:'idle',createdAt:stamp,updatedAt:stamp,lastError:null,messages:[],evidence:[],compaction:{count:0,lastAt:null,tokensBefore:null}}
 const payloads=[{type:'start',sessionId:run.sessionId,runId:run.id,startedAt:stamp},{type:'delta',text:'keep bad'},{type:'retry',attempt:1,maxRetries:2,delayMs:2,reason:'requestTimeout',message:'retry',rollbackTextChars:3,rollbackThinkingChars:0},{type:'delta',text:'good'},{type:'terminal',status:'completed',error:null}]
 globalThis.fetch=(async(url:RequestInfo|URL,init?:RequestInit)=>{const call={url:String(url),method:init?.method??'GET',body:null};calls.push(call);if(call.url.includes('/events?after='))return Response.json({run:{...run,lastSequence:5},items:payloads.map((payload,index)=>({runId:run.id,sequence:index+1,recordedAt:stamp,type:payload.type,producer:'main',payload})),next:5,hasMore:false});return Response.json(transcript)}) as typeof fetch
 try{await followRootRun(run.sessionId,run.id,new AbortController().signal,frame=>frames.push(frame));let answer='';for(const frame of frames){if(frame.type==='delta')answer+=frame.text;if(frame.type==='retry')answer=answer.slice(0,answer.length-frame.rollbackTextChars)}assert.equal(answer,'keep good');assert.equal(frames.at(-1)?.type,'done');assert.ok(calls.every(call=>call.method==='GET'));assert.equal(calls.length,2)}finally{globalThis.fetch=old}
})
it('actual result component has honest legacy state and does not invent version history',()=>{
 const f=mount(AgentFoundationPanel,{sessionId:run.sessionId,task:{...task,resultSnapshots:undefined},locked:false},()=>{throw Error('No automatic request')});try{assert.ok(text(f.root).includes('不从当前回复补造历史'));assert.equal(f.calls.length,0)}finally{f.cleanup()}
})

const evidenceReceipt=JSON.parse(readFileSync('tests/fixtures/agent-foundation-evidence-receipt.json','utf8')) as Record<string,unknown>
it('parses real host workbench advice and checked result without converting locator success into conclusion verification',()=>{
 const session=parseConversation(evidenceReceipt.session),snapshot=parseResultSnapshot(evidenceReceipt.result),card=parseAdvertisingAdvice(evidenceReceipt.advice),calculation=parseFinding(evidenceReceipt.calculation)
 assert.equal(session.businessScope,null);assert.equal(card.sourceRef?.operation,'diagnostic_advertising');assert.equal(snapshot.findings[0]!.citations[0]!.checks!.attribution.status,'invalid');assert.equal(snapshot.verified,false);assert.equal(calculation.derivation?.computed,'0.2');assert.equal(calculation.derivation?.validation.status,'valid')
 const raw=evidenceReceipt.advice as Record<string,unknown>;assert.throws(()=>parseAdvertisingAdvice({...raw,sourceRef:{...raw.sourceRef as object,tableId:'cross-campaign'}}));const f=evidenceReceipt.calculation as Record<string,unknown>;assert.throws(()=>parseFinding({...f,derivation:{...f.derivation as object,inputs:[0,9]}}))
})
it('actual finding component displays independent identity/period/currency checks and fixed decimal calculation',()=>{
 const finding=parseFinding(evidenceReceipt.calculation),f=mount(AgentFinding,{finding,busy:false},()=>{throw Error('No automatic request')})
 try{assert.ok(text(f.root).includes('实际币种'));assert.ok(text(f.root).includes('固定差值核对'));assert.ok(text(f.root).includes('0.2'));assert.ok(text(f.root).includes('verified=false'));assert.equal(f.calls.length,0)}finally{f.cleanup()}
})
it('actual workbench advice card displays exact saved operation and scope without querying business',()=>{
 const card=parseAdvertisingAdvice(evidenceReceipt.advice),f=mount(AgentAdviceCards,{advice:[card],evidence:[],evidenceOpen:{},scopeOptions:null},()=>{throw Error('No automatic query')})
 try{assert.ok(text(f.root).includes('diagnostic_advertising'));assert.ok(text(f.root).includes(card.sourceRef!.scope.asin));assert.ok(text(f.root).includes('不是当前会话权限升级'));assert.equal(f.calls.length,0)}finally{f.cleanup()}
})
it('human follow-up save keeps original advice evidence as baseline without automatic run',async()=>{
 const existing={...review,followUp:{reviewOn:'2026-11-20',windowStart:'2026-11-13',windowEnd:'2026-11-19',metricKeys:['clicks'],baselineEvidenceIds:[advice.evidenceId]}}
 const f=mount(AgentAdviceReview,{sessionId:run.sessionId,taskId:task.id,adviceId:advice.id,locked:false},call=>call.method==='GET'?Response.json({advice,review:existing}):Response.json({advice,review:{...existing,revision:2}}))
 try{await click(by(f.root,'advice-review-load'));await until(()=>!!by(f.root,'advice-review-save'));await click(all(f.root).find(n=>n.tag==='form'),'onSubmit');await until(()=>f.calls.some(c=>c.method==='PUT'));const body=f.calls.find(c=>c.method==='PUT')!.body!;assert.deepEqual((body.followUp as Record<string,unknown>).baselineEvidenceIds,[advice.evidenceId,...advice.contextEvidenceIds]);assert.equal(f.calls.length,2)}finally{f.cleanup()}
})
