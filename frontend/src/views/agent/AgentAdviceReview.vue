<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { getJson } from '../../api/http'
import { rec, nullable } from '../../api/validate'
import { parseAdviceRecord, parseAdviceReview, saveAdviceReview } from '../../api/agentFoundation'
import type { AdviceReview, AdviceReviewWrite } from '../../types/agentFoundation'
import { assetError } from './agentAssetUi'
const props=defineProps<{sessionId:string;taskId:string;adviceId:string;locked:boolean}>()
const emit=defineEmits<{followUp:[request:string]}>()
const loaded=ref(false),busy=ref(false),error=ref(''),conflict=ref(false),revision=ref(0),saved=ref<AdviceReview|null>(null)
const baselineEvidenceIds=ref<string[]>([])
const form=reactive({disposition:'pending' as AdviceReviewWrite['disposition'],note:'',handled:false,handledAt:'',description:'',beforeValue:'',afterValue:'',reviewOn:'',windowStart:'',windowEnd:'',metricKeys:''})
let controller:AbortController|null=null,epoch=0
const due=computed(()=>saved.value?.followUp?.reviewOn??null)
watch(()=>[props.sessionId,props.taskId,props.adviceId],()=>{epoch++;controller?.abort();loaded.value=false;busy.value=false;error.value='';conflict.value=false;saved.value=null;revision.value=0;Object.assign(form,{disposition:'pending',note:'',handled:false,handledAt:'',description:'',beforeValue:'',afterValue:'',reviewOn:'',windowStart:'',windowEnd:'',metricKeys:''})})
async function work(fn:(signal:AbortSignal)=>Promise<void>):Promise<void>{if(busy.value)return;const c=new AbortController(),token=++epoch;controller=c;busy.value=true;error.value='';try{await fn(c.signal)}catch(e){if(token===epoch&&!c.signal.aborted){error.value=assetError(e);if(e&&typeof e==='object'&&'status'in e&&e.status===409)conflict.value=true}}finally{if(token===epoch){busy.value=false;controller=null}}}
async function load():Promise<void>{await work(async signal=>{const sid=props.sessionId,tid=props.taskId,aid=props.adviceId;const response=await getJson(`/agent/assets/sessions/${encodeURIComponent(sid)}/tasks/${encodeURIComponent(tid)}/advice/${encodeURIComponent(aid)}/review`,{signal},raw=>{const value=rec(raw,'review');return {review:nullable(value.review,'review.review',parseAdviceReview),advice:parseAdviceRecord(value.advice)}});if(signal.aborted)return;const value=response.review;baselineEvidenceIds.value=[response.advice.evidenceId,...response.advice.contextEvidenceIds];saved.value=value;loaded.value=true;if(conflict.value)return;revision.value=value?.revision??0;Object.assign(form,{disposition:value?.disposition??'pending',note:value?.note??'',handled:!!value?.reportedHandling,handledAt:value?.reportedHandling?.handledAt??'',description:value?.reportedHandling?.description??'',beforeValue:value?.reportedHandling?.beforeValue??'',afterValue:value?.reportedHandling?.afterValue??'',reviewOn:value?.followUp?.reviewOn??'',windowStart:value?.followUp?.windowStart??'',windowEnd:value?.followUp?.windowEnd??'',metricKeys:value?.followUp?.metricKeys.join(', ')??''})})}
function discardConflict():void{conflict.value=false;void load()}
async function submit():Promise<void>{if(props.locked||conflict.value)return;const body:AdviceReviewWrite={expectedRevision:revision.value,disposition:form.disposition,note:form.note,reportedHandling:form.handled?{kind:'userReported',handledAt:form.handledAt||null,description:form.description,beforeValue:form.beforeValue||null,afterValue:form.afterValue||null}:null,followUp:form.reviewOn||form.windowStart||form.windowEnd||form.metricKeys?{reviewOn:form.reviewOn||null,windowStart:form.windowStart||null,windowEnd:form.windowEnd||null,metricKeys:form.metricKeys.split(/[,，\n]/).map(x=>x.trim()).filter(Boolean),baselineEvidenceIds:[...baselineEvidenceIds.value]}:null};await work(async signal=>{const value=await saveAdviceReview(props.sessionId,props.taskId,props.adviceId,body,signal);if(signal.aborted)return;saved.value=value.review;revision.value=value.review.revision})
}
function followUp():void{const window=saved.value?.followUp;if(!window?.windowStart||!window.windowEnd)return;emit('followUp',`请只读复查建议 ${props.adviceId} 的同一精确业务对象。观察窗 ${window.windowStart} 至 ${window.windowEnd}，指标 ${window.metricKeys.join('、')||'按原建议核对'}。先从此建议原始对象与证据确认身份、日期、币种及归因成熟度；不得混用其他活动或ASIN。缺数说明未知，不执行任何业务操作。`)}
onBeforeUnmount(()=>{epoch++;controller?.abort()})
</script>
<template>
 <details class="advanced" data-agent="advice-review"><summary>人工审阅与复查 · 仅建议，不执行</summary><div class="advanced-body stack">
  <p class="fine">认可候选不表示已处理。外部处理只能标为“用户自报已处理”，不是业务系统回执。这里不发起任何经营操作。</p>
  <button class="btn sm" type="button" :disabled="busy" data-agent="advice-review-load" @click="load">读取人工审阅记录</button>
  <p v-if="error" class="error-text" role="alert">{{ error }}</p><p v-if="conflict" class="banner">版本已变化，本地草稿及原版本保留。<button class="btn xs" type="button" :disabled="busy" @click="discardConflict">放弃本地审阅草稿并重载</button></p>
  <template v-if="loaded"><p v-if="saved" class="fine">审阅 v{{ saved.revision }} · {{ saved.disposition }} · 当前单管理员 · {{ saved.updatedAt }}<template v-if="saved.reportedHandling"> · 用户自报已处理</template><template v-if="due"> · 复查日 {{ due }}（不自动运行）</template></p>
   <form @submit.prevent="submit"><fieldset class="form-fields" :disabled="locked||busy||conflict">
    <label class="field">人工状态<select v-model="form.disposition" class="select"><option value="pending">待审阅</option><option value="accepted">认可候选（不执行）</option><option value="rejected">不采纳</option><option value="observing">继续观察</option><option value="closed">关闭建议</option></select></label>
    <label class="field">说明<textarea v-model="form.note" class="textarea" maxlength="4000" data-agent="advice-review-note"/></label>
    <label class="check-row"><input v-model="form.handled" type="checkbox"/>记录用户自报已处理</label>
    <template v-if="form.handled"><label class="field">处理日（未知可留空）<input v-model="form.handledAt" type="date" class="input"/></label><label class="field">用户自报处理内容<textarea v-model="form.description" required maxlength="2000" class="textarea"/></label><div class="row2"><label class="field">改前值（可未知）<input v-model="form.beforeValue" maxlength="500" class="input"/></label><label class="field">改后值（可未知）<input v-model="form.afterValue" maxlength="500" class="input"/></label></div></template>
    <div class="row2"><label class="field">复查日<input v-model="form.reviewOn" type="date" class="input"/></label><label class="field">指标（逗号分隔）<input v-model="form.metricKeys" class="input"/></label></div><div class="row2"><label class="field">观察起日<input v-model="form.windowStart" type="date" class="input"/></label><label class="field">观察止日<input v-model="form.windowEnd" type="date" class="input"/></label></div>
    <button class="btn primary sm" type="submit" data-agent="advice-review-save">保存人工审阅（不执行）</button>
   </fieldset></form>
   <button v-if="saved?.followUp?.windowStart&&saved.followUp.windowEnd" class="btn sm" type="button" :disabled="locked||busy" data-agent="advice-followup" @click="followUp">将同对象复查要求填入输入框</button><p class="fine">填入不查询；检查后由你明确发送，才会产生新的只读运行。</p>
  </template>
 </div></details>
</template>
