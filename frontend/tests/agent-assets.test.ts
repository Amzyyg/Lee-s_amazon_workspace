import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { readFileSync } from 'node:fs'
import { createSSRApp, h, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { parseConversation, parseLibraryEntry, parseStreamFrame, streamAgentMessage } from '../src/api/agent'
import { parseAssetAuthoring, parseCard, parseFiles, parseRoleAgent, parseTask } from '../src/api/agentAssetParsers'
import { invokeRole } from '../src/api/agentAssets'
import { applyAssetFrame, applyFileCandidate, cardWrite, emptyAssetLive, emptyCard, mergeAssetCandidate } from '../src/views/agent/agentAssets'
import { applyStreamFrame, emptyStream } from '../src/views/agent/agentModel'
import { useAgentAssetAuthoring } from '../src/views/agent/useAgentAssetAuthoring'
import { useAgentRoles } from '../src/views/agent/useAgentRoles'
import AgentProductCards from '../src/views/agent/AgentProductCards.vue'
import AgentSkillPackages from '../src/views/agent/AgentSkillPackages.vue'
import AgentAssetRuntime from '../src/views/agent/AgentAssetRuntime.vue'
import AgentTaskPanel from '../src/views/agent/AgentTaskPanel.vue'
import AgentRoleConfiguration from '../src/views/agent/AgentRoleConfiguration.vue'
import AgentGuideLibrary from '../src/views/agent/AgentGuideLibrary.vue'
import { enAssets, zhAssets } from '../src/i18n/agentAssets'
import type { LibraryEntry, Selection, StreamFrame } from '../src/types/agent'
import type { AssetCandidate, AssetRuntimeOptions, DelegateRun, RoleAgentConfig } from '../src/types/agentAssets'
declare const process: { env: Record<string, string | undefined> }
const selection:Selection={channelId:'offline',modelId:'model-a',thinkingLevel:'auto'}
const config:RoleAgentConfig={mode:'agent',selection:{...selection,modelId:'model-child'},skills:[{id:'main-skill',version:1}],guides:[{kind:'method',id:'guide',version:2}],delegates:[],maxDelegations:2,dataMode:'evidence'}
const role:LibraryEntry={id:'role',version:1,title:'Role',summary:'',content:'System role',source:'manual',scope:null,status:'active',createdAt:'now',updatedAt:'now',activatedAt:'now',agent:config}
const child:DelegateRun={id:'run',roleId:'role',roleVersion:1,roleTitle:'Child',selection:config.selection!,task:'Only selected evidence',evidenceIds:[],status:'running',text:'',usage:null,createdAt:'now'}
function mock(handler:(body:Record<string,unknown>,url:string)=>Response|Promise<Response>){const old=globalThis.fetch,calls:Array<{url:string;body:Record<string,unknown>}>=[];globalThis.fetch=(async(url,init)=>{const body=init?.body?JSON.parse(String(init.body)) as Record<string,unknown>:{};calls.push({url:String(url),body});return handler(body,String(url))}) as typeof fetch;return{calls,restore:()=>{globalThis.fetch=old}}}

describe('Agent asset production parsers and isolated streams',()=>{
 it('retains card provenance, exact role binding and legacy text-role compatibility',()=>{
  const card=parseCard({...emptyCard(),id:'c',version:2,title:'Fact',body:'Conditional',source:'manual',targetType:'series',targetId:'s',status:'active',createdAt:'now',updatedAt:'now',editedBy:'human'});assert.equal(card.targetId,'s');assert.equal(cardWrite(card).source,'manual')
  assert.deepEqual(parseRoleAgent(config),config);assert.deepEqual(parseLibraryEntry(role,'roles').agent,config)
  const {agent:_agent,...legacy}=role;assert.equal(parseLibraryEntry(legacy,'roles').agent,undefined);assert.throws(()=>parseRoleAgent({...config,maxDelegations:4}));assert.throws(()=>parseFiles({'../secret.txt':'bad'}));assert.throws(()=>parseAssetAuthoring({reply:'bad',candidate:{kind:'skill',files:{},remove:['SKILL.md']}}))
 })
 it('keeps child deltas, retry replacement and assets out of the main answer',()=>{
  let live=emptyAssetLive(),main=emptyStream();const frames:StreamFrame[]=[{type:'delta',text:'parent'},{type:'delegate',phase:'start',taskId:'task',run:child},{type:'delegate',phase:'delta',taskId:'task',runId:'run',text:'wrong suffix'},{type:'delegate',phase:'replace',taskId:'task',runId:'run',text:'correct'},{type:'delegate',phase:'done',taskId:'task',run:{...child,status:'complete',text:'correct'}}]
  for(const raw of frames){const frame=parseStreamFrame(raw);main=applyStreamFrame(main,frame);if(frame.type==='asset'||frame.type==='delegate')live=applyAssetFrame(live,frame)}
  assert.equal(main.text,'parent');assert.equal(live.children.run?.text,'correct');assert.throws(()=>parseStreamFrame({type:'delegate',phase:'delta',taskId:'t',runId:'r'}));assert.throws(()=>parseStreamFrame({type:'asset',phase:'result',taskId:'t',asset:{id:'s',version:1,verified:true}}))
 })
 it('merges file-level follow-ups without discarding earlier edits; null is not a reset',()=>{
  const first:AssetCandidate={kind:'skill',files:{'SKILL.md':'first','references/a.md':'A'},remove:['references/old.md']},second:AssetCandidate={kind:'skill',files:{'SKILL.md':'second'},remove:['references/a.md']},merged=mergeAssetCandidate(first,second)
  assert.equal(mergeAssetCandidate(merged,null),merged);assert.ok(merged?.kind==='skill');assert.deepEqual(applyFileCandidate({'SKILL.md':'base','references/old.md':'old','references/keep.md':'keep'},merged),{'SKILL.md':'second','references/keep.md':'keep'})
 })
 it('sends explicit runtime and confirmed direct-child parameters only via the shared NDJSON transport',async()=>{
  const stub=mock(()=>new Response('',{headers:{'content-type':'application/x-ndjson'}})),runtime:AssetRuntimeOptions={mode:'manual',skillRef:{id:'s',version:1},allowDelegation:false,newTask:true,useGuides:false}
  try{await streamAgentMessage('session','task',new AbortController().signal,()=>{},[],[],[],[],[],{id:'role',version:1},null,null,runtime);assert.deepEqual(stub.calls[0]?.body.runtime,runtime);await invokeRole('role',{sessionId:'session',version:1,task:'child',evidenceIds:['chosen'],confirmed:true},new AbortController().signal,()=>{});assert.equal(stub.calls[1]?.url,'/api/agent/roles/role/invoke');assert.deepEqual(stub.calls[1]?.body.evidenceIds,['chosen']);assert.equal(stub.calls[1]?.body.confirmed,true);assert.equal(stub.calls[1]?.body.messages,undefined)}finally{stub.restore()}
 })
 it('parses the actual SessionStore → Pi fake-model offline receipt through production parsers',()=>{
  const path=process.env.ASSET_E2E_RECEIPT;if(!path)return // Standalone runs omit the optional cross-process seam; acceptance sets it explicitly.
  const receipt=JSON.parse(readFileSync(path,'utf8')) as {session:unknown;task:unknown;frames:unknown[]},session=parseConversation(receipt.session),task=parseTask(receipt.task);let live=emptyAssetLive(),main=emptyStream()
  for(const raw of receipt.frames){const frame=parseStreamFrame(raw);main=applyStreamFrame(main,frame);if(frame.type==='asset'||frame.type==='delegate')live=applyAssetFrame(live,frame)}
  assert.equal(session.taskId,task.id);assert.equal(task.skills.length,2);assert.equal(task.results[0]?.verified,false);assert.equal(task.delegations[0]?.selection.modelId,'child');assert.equal(task.delegations[0]?.usage?.total,110);assert.equal(main.done?.messages.at(-1)?.text,'complete-result');assert.ok(task.evidenceIds?.length);assert.ok(task.candidates?.length);assert.equal(Object.values(live.children)[0]?.text,'child-result')
 })
})
describe('Agent asset real editor state and explicit authoring lifecycle',()=>{
 it('preserves configured role fields while editing and sends them without changing model settings',async()=>{
  const stub=mock((_body,url)=>url.endsWith('/roles')?Response.json({items:[role]}):Response.json({...role,version:2,status:'draft',activatedAt:null})),state=useAgentRoles(()=>false)
  try{await state.load();state.edit(state.items.value![0]!);assert.equal(state.dirty.value,false);state.draft.agent!.maxDelegations=1;assert.equal(config.maxDelegations,2);assert.equal(state.dirty.value,true);await state.save();assert.equal((stub.calls[1]?.body.agent as RoleAgentConfig).selection?.modelId,'model-child');assert.ok(stub.calls.every(x=>!x.url.includes('/settings')))}finally{state.dispose();stub.restore()}
 })
 it('requires confirmation, carries working candidate on follow-up, applies only to draft and rejects stale completion',async()=>{
  let n=0;const stub=mock(()=>Response.json({reply:'review',candidate:++n===1?{kind:'skill',files:{'SKILL.md':'candidate'},remove:[]}:null})),identity=ref('asset-a'),current=ref<Record<string,string>>({'SKILL.md':'original'});let applied:AssetCandidate|null=null
  const state=useAgentAssetAuthoring({target:()=> 'skill',identity:()=>identity.value,current:()=>current.value,context:()=>current.value,selection:()=>selection,sessionId:()=>undefined,taskIds:()=>[],locked:()=>false,onBusy:()=>{},onApply:value=>{applied=value}})
  try{state.request.value='revise';await state.generate();assert.equal(stub.calls.length,0);state.confirmed.value=true;await state.generate();state.request.value='explain';state.confirmed.value=true;await state.generate();assert.ok(String(stub.calls[1]?.body.context).includes('candidate'));assert.equal(state.candidate.value?.kind,'skill');assert.equal(current.value['SKILL.md'],'original');current.value={'SKILL.md':'manual after generation'};state.applyConfirmed.value=true;state.apply();assert.equal(applied,null);assert.equal(state.changed.value,true);identity.value='asset-b';assert.equal(state.candidate.value,null);assert.ok(stub.calls.every(x=>x.url==='/api/agent/assets/authoring'))}finally{state.dispose();stub.restore()}
 })
 it('discards a cancelled late fake-model reply without retrying or publishing',async()=>{
  let resolve!:(value:Response)=>void;const stub=mock(()=>new Promise(done=>{resolve=done}));let applied=false
  const state=useAgentAssetAuthoring({target:()=> 'card',identity:()=> 'card',current:()=>emptyCard(),context:()=>emptyCard(),selection:()=>selection,sessionId:()=>undefined,taskIds:()=>[],locked:()=>false,onBusy:()=>{},onApply:()=>{applied=true}})
  try{state.request.value='draft';state.confirmed.value=true;const pending=state.generate();state.reset();resolve(Response.json({reply:'late',candidate:{kind:'card',card:{...emptyCard(),title:'late',body:'late',source:'AI'}}}));await pending;assert.equal(state.candidate.value,null);assert.equal(applied,false);assert.equal(stub.calls.length,1)}finally{state.dispose();stub.restore()}
 })
 it('renders actual asset managers with no implicit reads or model calls and bilingual labels',async()=>{
  const stub=mock(()=>{throw new Error('No implicit network')});const runtime:AssetRuntimeOptions={mode:'auto',skillRef:null,allowDelegation:false,newTask:false,useGuides:true}
  try{const app=createSSRApp({render:()=>h('div',[h(AgentProductCards,{locked:false,scope:null,selection,model:'offline',taskIds:[]}),h(AgentSkillPackages,{locked:false,selection,model:'offline',taskIds:[]}),h(AgentAssetRuntime,{modelValue:runtime,role,roles:[role],selection,locked:false}),h(AgentTaskPanel,{session:null,live:emptyAssetLive(),locked:false,selected:[]}),h(AgentRoleConfiguration,{modelValue:config,settings:null,roles:[],locked:false}),h(AgentGuideLibrary,{})])});app.config.warnHandler=()=>{};const html=await renderToString(app);for(const name of ['product-cards','skill-packages','asset-runtime','asset-task-panel','role-agent-config','guide-library'])assert.ok(html.includes(`data-agent="${name}"`));assert.equal(stub.calls.length,0);assert.deepEqual(Object.keys(enAssets).sort(),Object.keys(zhAssets).sort())}finally{stub.restore()}
 })
})
