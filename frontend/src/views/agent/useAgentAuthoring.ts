import { computed, ref, shallowRef, watch } from 'vue'
import { generateAgentDraft } from '../../api/agent'
import { t } from '../../i18n'
import type { AuthoringMessage, AuthoringResult, AuthoringTarget, Selection } from '../../types/agent'
import { describeLibraryError } from './agentLibrary'
import { isAborted } from './agentModel'
export function useAgentAuthoring(deps: { selection: () => Selection; identity: () => string; locked: () => boolean }) {
  const target = ref<AuthoringTarget>('roles'), context = ref(''), prompt = ref(''), confirmed = ref(false), overwrite = ref(false)
  const messages = shallowRef<AuthoringMessage[]>([]), result = shallowRef<AuthoringResult | null>(null)
  const busy = ref(false), error = ref(''), notice = ref('')
  let epoch=0, controller:AbortController|null=null, candidateIdentity=''
  const fixed=computed(()=>busy.value||messages.value.length>0)
  const readyCandidate=computed(()=>result.value?.candidate&&candidateIdentity===deps.identity()?result.value.candidate:null)
  function cancel():void {epoch++;controller?.abort();controller=null;busy.value=false;confirmed.value=false}
  function reset():void {cancel();messages.value=[];result.value=null;prompt.value='';overwrite.value=false;error.value='';notice.value='';candidateIdentity=''}
  const unwatch=watch(deps.identity,()=>{if(messages.value.length||busy.value||result.value){reset();notice.value=t('agent.author.sessionChanged')}},{flush:'sync'})
  const untarget=watch(target,()=>reset(),{flush:'sync'})
  const uncontext=watch(context,()=>{if(messages.value.length||busy.value||result.value)reset()},{flush:'sync'})
  async function generate():Promise<void>{
    if(busy.value||deps.locked()||!confirmed.value)return
    const content=prompt.value.trim(), next:AuthoringMessage[]=[...messages.value,{role:'user',content}]
    if(!content||context.value.length>8000||next.length>12||next.some(m=>m.content.length>6000)||next.reduce((n,m)=>n+m.content.length,context.value.length)>24000){error.value=t('agent.author.limitError');return}
    const c=new AbortController(),token=++epoch,id=deps.identity(),chosen=target.value;controller=c;busy.value=true;error.value='';notice.value=''
    try{
      const answer=await generateAgentDraft({target:chosen,selection:{...deps.selection()},messages:next,context:context.value,confirmed:true},c.signal)
      if(c.signal.aborted||token!==epoch||id!==deps.identity())return
      result.value=answer;candidateIdentity=id
      // Full candidate is retained in the dialogue, never just its explanatory reply; oversized followups are explicitly rejected.
      messages.value=[...next,{role:'assistant',content:JSON.stringify(answer)}];prompt.value='';overwrite.value=false
    }catch(e){if(token===epoch&&!isAborted(e))error.value=describeLibraryError(e,'agent.author.failed').message}
    finally{if(token===epoch){busy.value=false;controller=null;confirmed.value=false}}
  }
  function dispose():void{cancel();unwatch();untarget();uncontext()}
  return {target,context,prompt,confirmed,overwrite,messages,result,busy,error,notice,fixed,readyCandidate,generate,cancel,reset,dispose}
}
export type AgentAuthoringState=ReturnType<typeof useAgentAuthoring>
