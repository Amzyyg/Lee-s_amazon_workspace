<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { fetchDelegateRun, fetchTask, fetchTasks, sendTaskFeedback, stopDelegateRun } from '../../api/agentAssets'
import type { BusinessScope, Conversation, Selection, UsageTotals } from '../../types/agent'
import type { AssetTask, AssetTaskSummary, DelegateRun, TaskFeedbackWrite } from '../../types/agentAssets'
import type { AssetLiveState } from './agentAssets'
import { assetError, assetText as a, splitTags } from './agentAssetUi'
import AgentMarkdown from './AgentMarkdownView'
import AgentNextIcon from './AgentNextIcon.vue'
import AgentAssetDialog from './AgentAssetDialog.vue'
import AgentFormField from './AgentFormField.vue'
import AgentFoundationPanel from './AgentFoundationPanel.vue'
import './agentPrototype.css'
const props=defineProps<{session:Conversation|null;live:AssetLiveState;locked:boolean;selected:string[]}>()
const emit=defineEmits<{select:[ids:string[]];busy:[value:boolean];resume:[runId:string]}>()
const items=shallowRef<AssetTaskSummary[]>([]),detail=shallowRef<AssetTask|null>(null),busy=ref(false),error=ref(''),ids=ref<string[]>([]),refs=ref(''),confirmed=ref(false)
const feedback=reactive<TaskFeedbackWrite>({kind:'correction',note:'',action:'',outcome:'unknown',confounders:'',citedRefs:[]})
const childOverrides=shallowRef<Record<string,DelegateRun>>({})
/** Closing the prototype dialog retains loaded results and unsubmitted feedback. */
const panelOpen=ref(false), loaded=ref(false)
const feedbackRevision=ref<number|null>(null),feedbackConflict=ref(false)
let controller:AbortController|null=null,epoch=0
const children=computed(()=>Object.values({...Object.fromEntries((detail.value?.delegations??[]).map(x=>[x.id,x])),...props.live.children,...childOverrides.value}))
const taskId=computed(()=>props.live.taskId??props.session?.taskId??null)
watch(()=>props.session?.id,()=>{epoch++;controller?.abort();busy.value=false;items.value=[];detail.value=null;ids.value=[];childOverrides.value={};error.value='';emit('select',[]);emit('busy',false);confirmed.value=false;loaded.value=false;feedbackRevision.value=null;feedbackConflict.value=false})
watch(()=>props.live,()=>{childOverrides.value={}})
watch(busy,value=>emit('busy',value))
watch(ids,value=>{if(value.length>5){ids.value=value.slice(0,5);return}emit('select',[...value])},{deep:true})
async function work(fn:(sid:string,signal:AbortSignal)=>Promise<void>,allowRunning=false):Promise<void>{const sid=props.session?.id;if(!sid||busy.value||(!allowRunning&&props.locked))return;const c=new AbortController(),token=++epoch;controller=c;busy.value=true;error.value='';try{await fn(sid,c.signal)}catch(e){if(token===epoch&&!c.signal.aborted){error.value=assetError(e);if(e&&typeof e==='object'&&'code'in e&&e.code==='taskFeedbackConflict')feedbackConflict.value=true}}finally{if(token===epoch){busy.value=false;controller=null}}}
async function load():Promise<void>{await work(async(sid,signal)=>{const rows=await fetchTasks(sid,signal);if(signal.aborted)return;items.value=rows;loaded.value=true;const tid=props.live.taskId??props.session?.taskId;if(tid&&rows.some(x=>x.id===tid)){const item=await fetchTask(sid,tid,signal);if(!signal.aborted){detail.value=item;if(feedbackRevision.value===null)feedbackRevision.value=item.revision??0}}},true)}
async function view(key:string):Promise<void>{await work(async(sid,signal)=>{const value=await fetchTask(sid,key,signal);if(!signal.aborted){detail.value=value;feedbackRevision.value=value.revision??0;feedbackConflict.value=false;confirmed.value=false;Object.assign(feedback,{kind:'correction',note:'',action:'',outcome:'unknown',confounders:'',citedRefs:[],resultRevision:null});refs.value=''}},true)}
async function submit():Promise<void>{const tid=detail.value?.id;if(!tid||!confirmed.value||!feedback.note.trim()||feedbackConflict.value)return;const expectedRevision=feedbackRevision.value??detail.value?.revision??0;await work(async(sid,signal)=>{const value=await sendTaskFeedback(sid,tid,{...feedback,expectedRevision,resultRevision:feedback.resultRevision??null,citedRefs:splitTags(refs.value)},signal);if(!signal.aborted){detail.value=value;feedbackRevision.value=value.revision??0;items.value=items.value.map(x=>x.id===tid?value:x);confirmed.value=false;feedback.note=''}})}
async function refreshRun(key:string):Promise<void>{await work(async(sid,signal)=>{const value=await fetchDelegateRun(sid,key,signal);if(!signal.aborted)childOverrides.value={...childOverrides.value,[key]:value}},true)}
async function cancelRun(key:string):Promise<void>{await work(async(sid,signal)=>{await stopDelegateRun(sid,key,signal)},true)}
function usage(value:UsageTotals|null|undefined):string{if(!value)return a('unknown');return `${value.total??a('unknown')} tokens · ${value.recordedCalls} / ${value.recordedCalls+value.unavailableCalls} calls`}
const scopeText=(scope:BusinessScope|null|undefined):string=>scope?`${scope.sourceAccount} · ${scope.marketId} · ${scope.asin} · ${scope.endDate} · ${scope.displayCurrency}`:'—'
const selectionText=(value:Selection|null|undefined):string=>value?`${value.channelId} / ${value.modelId} / ${value.thinkingLevel}`:'—'
const budgetText=(value:unknown):string=>value===null?'null':typeof value==='object'?JSON.stringify(value):String(value)
const statusClass=(status:string):string=>status==='complete'||status==='reviewable'||status==='closed'?'ok':status==='running'||status==='inProgress'?'accent':status==='incomplete'||status==='interrupted'?'warn':''
const RESULT_KEYS=['facts','hypotheses','counterevidence','gaps'] as const
function close():void{panelOpen.value=false}
onBeforeUnmount(()=>{epoch++;controller?.abort();emit('busy',false)})
</script>
<template>
  <div data-agent="asset-task-panel">
    <button type="button" class="btn sm" :aria-label="a('tasks')" :aria-expanded="panelOpen" @click="panelOpen=true"><AgentNextIcon name="layers"/>{{ a('tasks') }}<span v-if="taskId" class="fine">#{{ taskId.slice(0,8) }}</span><span v-if="selected.length" class="tag accent">{{ selected.length }}/5</span><span v-if="Object.keys(live.children).length" class="tag">{{ Object.keys(live.children).length }}</span></button>
    <AgentAssetDialog :open="panelOpen" :title="a('tasks')" wide @close="close">
      <div class="stack">
        <div class="actions"><p class="fine">{{ a('intro') }}</p><button type="button" class="btn sm" :disabled="!session || busy" :aria-busy="busy" @click="load"><AgentNextIcon name="refresh"/>{{ a('loadTasks') }}</button></div>
        <p v-if="!session" class="empty">{{ a('noSession') }}</p>
        <p v-if="error" class="error-text" role="alert">{{ error }}</p>
        <section v-if="live.activities.length" class="card" data-agent="task-live">
          <div class="card-h"><AgentNextIcon name="clock"/><b>{{ a('liveActivity') }}</b></div>
          <ol class="tl"><li v-for="(item,index) in live.activities" :key="index" :class="item.phase==='result'?'done':item.phase==='use'?'running':''"><b>{{ item.phase }} · {{ item.asset.id }} @ v{{ item.asset.version }}</b><span>{{ item.asset.producer }}</span><span v-if="item.phase==='read'">{{ a('segment') }} {{ item.asset.offset }} + {{ item.asset.count }}<template v-if="item.asset.more"> · {{ a('moreLeft') }}</template></span></li></ol>
        </section>
        <section v-if="session && loaded" class="card" data-agent="task-list">
          <div class="card-h"><AgentNextIcon name="layers"/><b>{{ a('selectTasks') }}</b><span class="tag accent r">{{ selected.length }} / 5</span></div>
          <p v-if="!items.length" class="empty">{{ a('noTasks') }}</p>
          <div v-else class="tbl-card table-scroll"><table class="tbl"><thead><tr><th>{{ a('selectedForAi') }}</th><th>{{ a('taskLabel') }}</th><th>{{ a('updated') }}</th></tr></thead><tbody><tr v-for="item in items" :key="item.id" :aria-selected="detail?.id===item.id"><td><label class="check-row"><input v-model="ids" type="checkbox" :value="item.id" :disabled="locked || (!ids.includes(item.id)&&ids.length>=5)" :aria-label="`${a('selectedForAi')} · ${item.objective}`"/></label></td><td><button type="button" class="link-btn" :disabled="busy" @click="view(item.id)">{{ item.objective }}</button><div class="fine">#{{ item.id.slice(0,8) }} <span class="tag" :class="statusClass(item.status)">{{ a(item.status) }}</span></div></td><td>{{ item.updatedAt }}</td></tr></tbody></table></div>
        </section>
        <article v-if="detail" class="stack" data-agent="task-detail">
          <section class="card">
            <div class="card-h"><AgentNextIcon name="file"/><b>{{ a('mainRun') }}</b><span class="tag r" :class="statusClass(detail.status)">{{ a(detail.status) }}</span></div>
            <p class="preserve-text">{{ detail.objective }}</p>
            <div class="kv"><span>{{ a('taskLabel') }}</span><b>{{ detail.id }}</b></div>
            <div class="kv"><span>{{ a('scope') }}</span><b>{{ scopeText(detail.scope) }}</b></div>
            <div class="kv"><span>{{ a('dataAccess') }}</span><b>{{ detail.dataAccess }}</b></div>
            <div class="kv"><span>{{ a('role') }}</span><b>{{ detail.role ? `${detail.role.id} @ v${detail.role.version}` : '—' }}</b></div>
            <div class="kv"><span>{{ a('model') }}</span><b>{{ selectionText(detail.selection) }}</b></div>
            <div class="kv"><span>{{ a('usage') }}</span><b>{{ usage(detail.mainUsage) }}</b></div>
            <div class="kv"><span>{{ a('created') }}</span><b>{{ detail.createdAt }} · {{ a('updated') }} {{ detail.updatedAt }}</b></div>
            <details v-if="detail.budget" class="advanced"><summary>{{ a('budget') }}</summary><div class="advanced-body"><div v-for="(value,key) in detail.budget" :key="key" class="kv"><span>{{ key }}</span><b>{{ budgetText(value) }}</b></div></div></details>
          </section>
          <AgentFoundationPanel v-if="session" :session-id="session.id" :task="detail" :locked="locked" @resume="panelOpen=false;emit('resume',$event)"/>
          <section class="card">
            <div class="card-h"><AgentNextIcon name="skill"/><b>{{ a('mounts') }}</b></div>
            <div v-for="pin in detail.skills" :key="`${pin.id}@${pin.version}`" class="stack"><div class="actions"><b>{{ pin.title }}</b><span class="tag">{{ pin.id }} @ v{{ pin.version }}</span><span v-if="pin.parentId" class="tag">← {{ pin.parentId }}</span></div><p class="fine">{{ pin.producer }} · {{ pin.createdAt }}</p><p v-if="pin.question" class="fine">{{ pin.question }}</p><div v-if="pin.evidenceIds.length" class="actions"><code v-for="id in pin.evidenceIds" :key="id" class="inline-code">{{ id }}</code></div></div>
            <p v-if="!detail.skills.length" class="fine">{{ a('none') }}</p>
          </section>
          <details class="exec"><summary><AgentNextIcon name="layers"/><b>{{ a('supplied') }}</b><span class="tag">{{ detail.runs.length }}</span><span class="tag">{{ detail.candidates?.length ?? 0 }}</span><AgentNextIcon name="chev" class="chev"/></summary><div class="exec-body"><ol class="tl"><li v-for="(run,index) in detail.runs" :key="index"><b>{{ run.producer }}</b><span>{{ run.createdAt }}</span><span v-for="ref in run.supplied" :key="`${ref.id}@${ref.version}`">{{ ref.id }} @ v{{ ref.version }}</span></li></ol><div v-for="(item,index) in detail.candidates??[]" :key="index" class="actions"><span class="tag">{{ item.kind }}</span><code class="inline-code">{{ item.id }} @ v{{ item.version }}</code><span class="fine">{{ item.producer }} · {{ item.providedAt }}</span></div></div></details>
          <details class="exec"><summary><AgentNextIcon name="file"/><b>{{ a('loaded') }}</b><span class="tag">{{ detail.loaded.length }}</span><AgentNextIcon name="chev" class="chev"/></summary><div class="exec-body"><details v-for="(resource,index) in detail.loaded" :key="index" class="advanced"><summary><span class="tag">{{ resource.kind }}</span> {{ resource.id }} @ v{{ resource.version }} / {{ resource.resourceId }} · {{ resource.offset }} + {{ resource.count }} / {{ resource.total }} <span v-if="resource.more" class="tag warn">{{ a('moreLeft') }}</span></summary><div class="advanced-body"><p class="fine">{{ resource.producer }} · {{ resource.loadedAt }}</p><pre class="raw-text">{{ resource.content }}</pre></div></details></div></details>
          <section class="card">
            <div class="card-h"><AgentNextIcon name="evidence"/><b>{{ a('results') }}</b><span class="tag warn r">verified = false</span></div>
            <p v-if="!detail.results.length" class="fine">{{ a('none') }}</p>
            <div v-for="(result,index) in detail.results" :key="index" class="stack" data-agent="task-result"><div class="actions"><code class="inline-code">{{ result.id }} @ v{{ result.version }}</code><span class="fine">{{ result.producer }} · {{ result.createdAt }}</span></div><div v-for="key in RESULT_KEYS" :key="key" class="exec-sum"><h4>{{ a(key) }}</h4><p class="preserve-text">{{ result[key] || '—' }}</p></div><div class="kv"><span>{{ a('evidence') }}</span><b>{{ result.evidenceIds.join(' · ') || '—' }}</b></div><div class="kv"><span>{{ a('refs') }}</span><b>{{ result.citedAssets.join(' · ') || '—' }}</b></div></div>
          </section>
          <details v-if="detail.latestResult" class="exec"><summary><AgentNextIcon name="chat"/><b>{{ a('after') }}</b><span class="tag">{{ detail.latestResult.status }}</span><span class="fine">{{ detail.latestResult.createdAt }}</span><AgentNextIcon name="chev" class="chev"/></summary><div class="exec-body"><AgentMarkdown :source="detail.latestResult.text"/></div></details>
          <div v-if="detail.evidenceIds?.length" class="kv"><span>{{ a('evidence') }}</span><b>{{ detail.evidenceIds.join(' · ') }}</b></div>
          <section class="card">
            <div class="card-h"><AgentNextIcon name="edit"/><b>{{ a('feedback') }}</b><span class="tag r">{{ detail.feedback.length }}</span></div>
            <p v-if="feedbackConflict" class="banner">任务反馈版本冲突，本地草稿和原版本保留。<button type="button" class="btn xs" :disabled="busy" @click="view(detail.id)">放弃本地反馈草稿并重载</button></p>
            <ol v-if="detail.feedback.length" class="tl"><li v-for="item in detail.feedback" :key="item.id" :class="item.kind==='helpful'||item.kind==='accepted'?'done':item.kind==='rejected'||item.kind==='correction'?'cancelled':''"><b>{{ a(item.kind) }}</b><span>{{ item.createdAt }}</span><p class="preserve-text">{{ item.note }}</p><div v-if="item.action" class="kv"><span>{{ a('action') }}</span><b>{{ item.action }}</b></div><div class="kv"><span>{{ a('observed') }}</span><b>{{ item.outcome || '—' }}</b></div><div v-if="item.confounders" class="kv"><span>{{ a('confounders') }}</span><b>{{ item.confounders }}</b></div><div v-if="item.citedRefs.length" class="kv"><span>{{ a('refs') }}</span><b>{{ item.citedRefs.join(' · ') }}</b></div></li></ol>
            <form data-agent="task-feedback" @submit.prevent="submit"><fieldset class="form-fields" :disabled="locked || busy || feedbackConflict">
              <div class="row2"><AgentFormField v-slot="{id}" :label="a('kind')"><select :id="id" v-model="feedback.kind" class="select"><option v-for="key in (['helpful','correction','accepted','rejected','outcome','close'] as const)" :key="key" :value="key">{{ a(key) }}</option></select></AgentFormField><AgentFormField v-slot="{id}" :label="a('observed')"><input :id="id" v-model="feedback.outcome" class="input" maxlength="200"/></AgentFormField></div>
              <AgentFormField v-slot="{id}" label="关联结果版本（可不选）"><select :id="id" v-model="feedback.resultRevision" class="select"><option :value="null">不关联特定结果</option><option v-for="result in detail.resultSnapshots??[]" :key="result.revision" :value="result.revision">结果 v{{ result.revision }}</option></select></AgentFormField>
              <AgentFormField v-slot="{id}" :label="a('note')"><textarea :id="id" v-model="feedback.note" class="textarea" rows="3" maxlength="4000" required/></AgentFormField>
              <div class="row2"><AgentFormField v-slot="{id}" :label="a('action')"><textarea :id="id" v-model="feedback.action" class="textarea" rows="2" maxlength="2000"/></AgentFormField><AgentFormField v-slot="{id}" :label="a('confounders')"><textarea :id="id" v-model="feedback.confounders" class="textarea" rows="2" maxlength="2000"/></AgentFormField></div>
              <AgentFormField v-slot="{id}" :label="a('refs')"><input :id="id" v-model="refs" class="input"/></AgentFormField>
              <div class="actions"><label class="check-row"><input v-model="confirmed" type="checkbox"/>{{ a('submit') }}</label><button type="submit" class="btn primary" :disabled="!confirmed || !feedback.note.trim()">{{ a('submit') }}</button></div>
            </fieldset></form>
          </section>
        </article>
        <section v-if="children.length" class="stack" data-agent="task-children">
          <div class="sec-h"><h2>{{ a('childRuns') }}</h2><span class="tag">{{ children.length }}</span></div><p class="fine">{{ a('childHint') }}</p>
          <details v-for="child in children" :key="child.id" class="subtask" data-agent="child-run"><summary><AgentNextIcon name="branch"/><b>{{ child.roleTitle }}</b><span class="tag" :class="statusClass(child.status)">{{ a(child.status) }}</span><span v-if="live.tools[child.id]" class="tag accent">{{ live.tools[child.id] }}</span></summary><div class="kv-list">
            <div class="kv"><span>{{ a('role') }}</span><b>{{ child.roleId }} @ v{{ child.roleVersion }}</b></div>
            <div class="kv"><span>{{ a('model') }}</span><b>{{ child.selection.channelId }} / {{ child.selection.modelId }} / {{ child.selection.thinkingLevel }}</b></div><div class="kv"><span>{{ a('usage') }}</span><b>{{ usage(child.usage) }}</b></div><div class="kv"><span>{{ a('childTask') }}</span><b>{{ child.task }}</b></div><div class="kv"><span>{{ a('evidence') }}</span><b>{{ child.evidenceIds.join(' · ') || '—' }}</b></div><div class="kv"><span>{{ a('produced') }}</span><b>{{ child.producedEvidenceIds?.join(' · ') || '—' }}</b></div>
            <p v-if="child.status==='incomplete'||child.status==='interrupted'" class="banner">{{ a('partial') }}</p><p v-if="child.error" class="error-text">{{ child.error.code }} {{ child.error.message }}</p><AgentMarkdown v-if="child.text" :source="child.text"/>
            <div class="actions"><button type="button" class="btn sm" :disabled="busy" @click="refreshRun(child.id)"><AgentNextIcon name="refresh"/>{{ a('refresh') }}</button><button v-if="child.status==='running'" type="button" class="btn danger sm" :disabled="busy" @click="cancelRun(child.id)"><AgentNextIcon name="stop"/>{{ a('stop') }}</button></div>
          </div></details>
        </section>
      </div>
      <template #footer><button type="button" class="btn" @click="close">{{ a('closePanel') }}</button></template>
    </AgentAssetDialog>
  </div>
</template>