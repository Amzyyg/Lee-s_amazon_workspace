import { computed, ref, shallowRef, watch } from 'vue'
import { generateAssetCandidate } from '../../api/agentAssets'
import type { AuthoringMessage, Selection } from '../../types/agent'
import type { AssetCandidate, ProductCardWrite } from '../../types/agentAssets'
import { mergeAssetCandidate } from './agentAssets'
import { assetText as a, assetError } from './agentAssetUi'
type Draft = ProductCardWrite | Record<string, string>
/** API §5: at most 6 explicitly selected messages of ONE session may be sent as bounded excerpts (never the whole session). */
export const AUTHORING_MESSAGE_MAX = 6
export function useAgentAssetAuthoring(options: { target: () => 'card'|'skill'; identity: () => string; current: () => Draft; context: () => Draft; selection: () => Selection|null; sessionId: () => string|undefined; taskIds: () => string[]; messageIds?: () => string[]; locked: () => boolean; onBusy: (value:boolean)=>void; onApply: (value:AssetCandidate)=>void }) {
  const turns=shallowRef<AuthoringMessage[]>([]),candidate=shallowRef<AssetCandidate|null>(null),busy=ref(false),confirmed=ref(false),applyConfirmed=ref(false),request=ref(''),error=ref(''),baseline=ref('')
  const serialized=computed(()=>JSON.stringify(options.current())),changed=computed(()=>Boolean(candidate.value&&baseline.value!==serialized.value))
  const messageIds=():string[]=>(options.messageIds?.()??[]).slice(0,AUTHORING_MESSAGE_MAX)
  let controller:AbortController|null=null,epoch=0
  function reset():void{epoch++;controller?.abort();controller=null;turns.value=[];candidate.value=null;confirmed.value=false;applyConfirmed.value=false;error.value='';busy.value=false;options.onBusy(false)}
  // Any change of the selection, tasks or selected messages withdraws the cost confirmation (it was given for the old material).
  const stopIdentity=watch(options.identity,reset,{flush:'sync'}),stopSelection=watch(()=>JSON.stringify([options.selection(),options.taskIds(),messageIds()]),()=>{confirmed.value=false},{flush:'sync'})
  async function generate():Promise<void>{
    const selection=options.selection();if(options.locked()||busy.value||!confirmed.value||!selection||!request.value.trim())return
    const context=JSON.stringify({currentDraft:options.context(),workingCandidate:candidate.value}),messages:AuthoringMessage[]=[...turns.value,{role:'user',content:request.value.trim()}]
    if(context.length>48000||messages.length>11){error.value=a('contextLimit');return}
    const sessionId=options.sessionId(),ids=sessionId?messageIds():[]
    const c=new AbortController(),token=++epoch,captured=serialized.value;controller=c;busy.value=true;options.onBusy(true);error.value='';applyConfirmed.value=false
    try{const result=await generateAssetCandidate({target:options.target(),selection:{...selection},context,messages,sessionId,taskIds:[...options.taskIds()],...(ids.length?{messageIds:ids,intent:options.target()}:{}),confirmed:true},c.signal)
      if(token!==epoch||c.signal.aborted)return
      if(result.candidate&&result.candidate.kind!==options.target())throw new Error('Candidate target mismatch')
      turns.value=[...messages,{role:'assistant',content:result.reply}];candidate.value=mergeAssetCandidate(candidate.value,result.candidate);baseline.value=captured;request.value='';confirmed.value=false
    }catch(e){if(token===epoch&&!c.signal.aborted)error.value=assetError(e)}finally{if(token===epoch){busy.value=false;controller=null;options.onBusy(false)}}
  }
  function apply():void{if(candidate.value&&!changed.value&&applyConfirmed.value&&!options.locked()&&!busy.value){options.onApply(candidate.value);reset()}}
  function dispose():void{stopIdentity();stopSelection();reset()}
  return{turns,candidate,busy,confirmed,applyConfirmed,request,error,changed,generate,apply,reset,dispose}
}
