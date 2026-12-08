<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { artifactDownload, fetchRootRuns, fetchRunEvents, saveArtifact } from '../../api/agentFoundation'
import { fetchAgentEvidence } from '../../api/agent'
import type { AssetTask } from '../../types/agentAssets'
import type { Artifact, RootRun, RunEvent } from '../../types/agentFoundation'
import AgentMarkdown from './AgentMarkdownView'
import { assetError } from './agentAssetUi'
import AgentFinding from './AgentFinding.vue'
const props=defineProps<{sessionId:string;task:AssetTask;locked:boolean}>()
const emit=defineEmits<{resume:[runId:string]}>()
const runs=shallowRef<RootRun[]|null>(null),events=shallowRef<RunEvent[]>([]),artifact=shallowRef<Artifact|null>(null),error=ref(''),busy=ref(false),evidence=ref('')
const selected=ref(''),cursor=ref(0),more=ref(false)
let controller:AbortController|null=null,epoch=0
watch(()=>[props.sessionId,props.task.id],()=>{epoch++;controller?.abort();runs.value=null;events.value=[];selected.value='';artifact.value=null;evidence.value='';error.value='';busy.value=false})
const versions=computed(()=>props.task.resultSnapshots??[])
async function work(fn:(signal:AbortSignal)=>Promise<void>):Promise<void>{if(busy.value)return;const token=++epoch,c=new AbortController();controller=c;busy.value=true;error.value='';try{await fn(c.signal)}catch(e){if(token===epoch&&!c.signal.aborted)error.value=assetError(e)}finally{if(token===epoch){busy.value=false;controller=null}}}
async function loadRuns():Promise<void>{await work(async signal=>{const value=await fetchRootRuns(props.sessionId,signal);if(!signal.aborted)runs.value=value.filter(run=>run.taskId===props.task.id||versions.value.some(result=>result.runId===run.id))})}
async function loadEvents(runId:string,append=false):Promise<void>{await work(async signal=>{const page=await fetchRunEvents(props.sessionId,runId,append?cursor.value:0,signal);if(signal.aborted)return;selected.value=runId;events.value=append?[...events.value,...page.items.filter(item=>!events.value.some(old=>old.sequence===item.sequence))]:page.items;cursor.value=page.next;more.value=page.hasMore})}
async function report(revision:number,format:'markdown'|'html'):Promise<void>{if(props.locked)return;await work(async signal=>{const value=await saveArtifact(props.sessionId,props.task.id,revision,format,signal);if(!signal.aborted)artifact.value=value})}
async function readEvidence(id:string):Promise<void>{await work(async signal=>{const value=await fetchAgentEvidence(props.sessionId,id,signal);if(!signal.aborted)evidence.value=JSON.stringify(value,null,2)})}
const labels={accepted:'已接受',running:'运行中',completed:'运行结束',failed:'失败',timeout:'超时',cancelled:'已停止',interrupted:'服务中断'}
onBeforeUnmount(()=>{epoch++;controller?.abort()})
</script>
<template>
 <section class="card stack" data-agent="foundation-panel">
  <div class="card-h"><b>任务、运行与固定结果</b><span class="tag">{{ task.lifecycle==='closed'?'已关闭任务':'开放任务' }}</span></div>
  <p class="fine">运行结束不等于问题解决；引用定位不等于结论正确。这里只读取已存记录，不自动刷新业务或重跑模型。</p>
  <p v-if="error" class="error-text" role="alert">{{ error }}</p>
  <ul v-if="task.unresolvedQuestions?.length"><li v-for="(question,index) in task.unresolvedQuestions" :key="index">未解决：{{ question }}</li></ul>
  <div class="actions"><button class="btn sm" type="button" data-agent="foundation-load-runs" :disabled="busy" @click="loadRuns">读取根运行记录</button><span class="fine">人工变更版本 {{ task.revision ?? '未记录' }}</span></div>
  <p v-if="runs!==null&&!runs.length" class="fine">旧记录不支持过程重放，或此任务尚无根运行日志。</p>
  <article v-for="run in runs??[]" :key="run.id" class="stack" data-agent="foundation-run">
   <div class="actions"><code>{{ run.id }}</code><span class="tag">{{ labels[run.status] }}</span><span class="fine">{{ run.startedAt ?? '未记录' }} → {{ run.endedAt ?? '未记录' }}</span></div>
   <p v-if="run.error" class="error-text">{{ run.error.code }} · {{ run.error.message }}</p>
   <div class="actions"><button class="btn xs" type="button" :disabled="busy" @click="loadEvents(run.id)">查看保存事件</button><button v-if="run.status==='running'||run.status==='accepted'" class="btn xs" type="button" :disabled="busy" data-agent="foundation-resume" @click="emit('resume',run.id)">接回展示（不重跑）</button></div>
  </article>
  <details v-if="events.length" class="advanced" open><summary>持久事件 · {{ selected }} · 游标 {{ cursor }}</summary><ol class="tl"><li v-for="event in events" :key="`${event.runId}:${event.sequence}`"><b>#{{ event.sequence }} {{ event.type }}</b><span>{{ event.recordedAt }} · {{ event.producer }}</span><details><summary>已记录元数据</summary><pre class="raw-text">{{ JSON.stringify(event.payload,null,2) }}</pre></details></li></ol><button v-if="more" class="btn xs" type="button" :disabled="busy" @click="loadEvents(selected,true)">读取后续事件</button></details>
  <p v-if="!versions.length" class="fine">旧任务未记录不可变结果版本，不从当前回复补造历史。</p>
  <details v-for="result in versions" :key="result.revision" class="exec" data-agent="foundation-result">
   <summary><b>结果 v{{ result.revision }}</b><span class="tag">{{ result.status==='complete'?'运行结束结果':'部分结果' }}</span><span class="fine">{{ result.createdAt }}</span></summary>
   <div class="exec-body stack"><p class="fine">运行 {{ result.runId }} · 结构 {{ result.structuralValidation }} · verified=false</p><AgentMarkdown :source="result.text"/>
    <section v-for="key in (['facts','hypotheses','counterevidence','gaps'] as const)" :key="key"><b>{{ {facts:'事实',hypotheses:'假设',counterevidence:'反证',gaps:'缺口'}[key] }}</b><p class="preserve-text">{{ result[key].join('\n') || '未记录' }}</p></section>
    <AgentFinding v-for="finding in result.findings" :key="finding.id" :finding="finding" :busy="busy" @evidence="readEvidence"/>
    <div class="actions"><button v-for="eid in result.evidenceIds" :key="eid" class="btn xs" type="button" :disabled="busy" @click="readEvidence(eid)">证据 {{ eid.slice(0,8) }}</button></div>
    <div class="actions"><button type="button" class="btn sm" data-agent="foundation-save-markdown" :disabled="locked||busy" @click="report(result.revision,'markdown')">保存此版本 Markdown 报告</button><button type="button" class="btn sm" :disabled="locked||busy" @click="report(result.revision,'html')">保存此版本 HTML 报告</button></div>
   </div>
  </details>
  <details v-if="evidence" class="advanced" open><summary>已保存证据副本（无新业务查询）</summary><pre class="raw-text">{{ evidence }}</pre></details>
  <section v-if="artifact" class="banner" data-agent="foundation-artifact"><b>固定报告已保存 · 结果 v{{ artifact.resultRevision }}</b><p>{{ artifact.partial?'部分报告，运行未完整结束。':'报告不代表结论正确或数据完整。' }}</p><a class="btn sm" :href="artifactDownload(sessionId,task.id,artifact.id)" download>下载 {{ artifact.format }}</a></section>
 </section>
</template>
