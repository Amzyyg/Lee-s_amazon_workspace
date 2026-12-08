<script setup lang="ts">
// M4: read-only advertising advice cards under a COMPLETED assistant message. Everything shown comes from the host-accepted
// `message.advice` (identity and labels copied by the host from saved evidence). The status is always pendingReview and the cards
// carry no action control other than opening a saved evidence copy. Opening evidence reuses the parent's saved-copy read flow
// (no new business request, no model call). All text is rendered as text nodes.
import { computed } from 'vue'
import { t } from '../../i18n'
import type { AdvertisingAdvice, BusinessOptions, EvidenceRef } from '../../types/agent'
import { adviceIdentityRows, adviceKindKey, adviceLevelKey, adviceObjectLabels, formatAdviceTime } from './agentAdvice'
import { describeScope, EVIDENCE_DISPLAY_LIMIT, safeDiagnosticLink, toolLabelKey } from './agentModel'
import AgentNextIcon from './AgentNextIcon.vue'
import './agentPrototype.css'
import AgentAdviceReview from './AgentAdviceReview.vue'

interface EvidenceView {
  status: 'loading' | 'ready' | 'error'
  text: string
  cut: boolean
}

const props = defineProps<{
  advice: AdvertisingAdvice[]
  evidence: EvidenceRef[]
  evidenceOpen: Record<string, EvidenceView | undefined>
  scopeOptions: BusinessOptions | null
  sessionId?: string
  taskId?: string
  locked?: boolean
}>()
const emit = defineEmits<{ toggleEvidence: [reference: EvidenceRef]; followUp: [request: string] }>()

const byId = computed(() => new Map(props.evidence.map((item) => [item.id, item])))

interface EvidenceRow {
  id: string
  primary: boolean
  reference: EvidenceRef | null
}

function rowsOf(card: AdvertisingAdvice): EvidenceRow[] {
  return [
    { id: card.evidenceId, primary: true, reference: byId.value.get(card.evidenceId) ?? null },
    ...card.contextEvidenceIds.map((id) => ({ id, primary: false, reference: byId.value.get(id) ?? null })),
  ]
}

const toolLabel = (name: string): string => (toolLabelKey(name) ? t(toolLabelKey(name)!) : name)
</script>

<template>
  <details class="exec" data-agent="advice" open>
    <summary><AgentNextIcon name="evidence"/><b>{{ t('agent.advice.title',{n:advice.length}) }}</b><span class="tag warn">{{ t('agent.advice.status.pendingReview') }}</span><AgentNextIcon name="chev" class="chev"/></summary>
    <div class="exec-body">
      <p class="fine" data-agent="advice-readonly">{{ t('agent.advice.readOnly') }}</p>
      <article v-for="card in advice" :key="card.id" class="card stack" data-agent="advice-card" :data-kind="card.kind" :data-status="card.status">
        <div class="card-h"><AgentNextIcon name="file"/><b>{{ card.title }}</b><span class="tag warn r" data-agent="advice-status">{{ t('agent.advice.status.pendingReview') }}</span></div>
        <p v-if="card.sourceRef" class="fine" data-agent="advice-workbench-source">工作台来源：{{ card.sourceRef.operation }} / {{ card.sourceRef.tableId }} · {{ describeScope(card.sourceRef.scope,scopeOptions) }}。这是原建议范围，不是当前会话权限升级。</p>
        <div class="actions" data-agent="advice-object"><span class="tag accent">{{ t(adviceKindKey(card.kind)) }}</span><span class="tag">{{ t(adviceLevelKey(card.identity.level)) }}</span><template v-if="adviceObjectLabels(card.labels,card.identity).length>0"><span v-for="(label,index) in adviceObjectLabels(card.labels,card.identity)" :key="index" class="fine">{{ label }}</span></template><code v-else class="inline-code">{{ card.objectKey }}</code><span class="tag">{{ card.identity.adType }}</span></div>
        <section class="exec-sum"><h4>{{ t('agent.advice.reason') }}</h4><p class="preserve-text">{{ card.reason }}</p></section>
        <section class="exec-sum"><h4>{{ t('agent.advice.risks') }}</h4><ul><li v-for="(item,index) in card.risks" :key="index">{{ item }}</li></ul></section>
        <section class="exec-sum"><h4>{{ t('agent.advice.recheck') }}</h4><ul><li v-for="(item,index) in card.recheck" :key="index">{{ item }}</li></ul></section>
        <section v-if="card.cautions.length>0" class="banner" data-agent="advice-cautions"><AgentNextIcon name="alert"/><div class="exec-sum"><h4>{{ t('agent.advice.cautions') }}</h4><ul><li v-for="(item,index) in card.cautions" :key="index">{{ item }}</li></ul></div></section>
        <section class="stack" data-agent="advice-evidence">
          <h4 class="sub-h">{{ t('agent.advice.evidence') }}</h4>
          <div v-for="(row,rowIndex) in rowsOf(card)" :key="rowIndex" class="ev-item">
            <div class="actions"><span class="tag" :class="row.primary?'accent':''">{{ row.primary ? t('agent.advice.evPrimary') : t('agent.advice.evContext') }}</span><b v-if="row.reference">{{ toolLabel(row.reference.toolName) }}</b><code class="inline-code">{{ row.id }}</code></div>
            <template v-if="row.reference"><p class="fine">{{ row.reference.scope ? describeScope(row.reference.scope,scopeOptions) : t('agent.workbench.title') }} · {{ t('agent.evidence.retrieved',{time:formatAdviceTime(row.reference.retrievedAt)}) }}</p>
              <div class="actions"><router-link v-if="safeDiagnosticLink(row.reference.link)" class="btn xs" :to="safeDiagnosticLink(row.reference.link)!" target="_blank" rel="noopener noreferrer">{{ t('agent.evidence.link') }}</router-link><button type="button" class="btn xs" :aria-expanded="evidenceOpen[row.id]!==undefined" @click="emit('toggleEvidence',row.reference)">{{ evidenceOpen[row.id] ? t('agent.evidence.hide') : t('agent.evidence.read') }}</button></div>
              <div v-if="evidenceOpen[row.id]" role="status"><p v-if="evidenceOpen[row.id]!.status==='loading'" class="fine">{{ t('agent.evidence.reading') }}</p><p v-else-if="evidenceOpen[row.id]!.status==='error'" class="error-text">{{ t('agent.evidence.readFailed') }}</p><template v-else><p class="fine">{{ t('agent.evidence.raw') }}<template v-if="evidenceOpen[row.id]!.cut"> · {{ t('agent.evidence.cut',{n:EVIDENCE_DISPLAY_LIMIT.toLocaleString('en-US')}) }}</template></p><pre class="raw-text" tabindex="0">{{ evidenceOpen[row.id]!.text }}</pre></template></div>
            </template><p v-else class="error-text">{{ t('agent.advice.evMissing') }}</p>
          </div>
        </section>
        <details class="advanced" data-agent="advice-identity"><summary>{{ t('agent.advice.identity') }}</summary><div class="advanced-body"><p class="fine">{{ t('agent.advice.identityHint') }}</p><div v-for="row in adviceIdentityRows(card.identity)" :key="row.key" class="kv"><span>{{ t(row.key) }}</span><b>{{ row.value!==null ? row.value : t('agent.advice.none') }}</b></div></div></details>
        <AgentAdviceReview v-if="sessionId&&taskId" :session-id="sessionId" :task-id="taskId" :advice-id="card.id" :locked="locked??false" @follow-up="emit('followUp',$event+'\n精确业务对象：'+JSON.stringify(card.identity)+'\n原主证据：'+card.evidenceId+'；上下文证据：'+card.contextEvidenceIds.join('、')+(card.sourceRef?'\n原工作台来源与范围：'+JSON.stringify(card.sourceRef):''))"/>
        <p v-else class="fine">旧建议没有结果版本关联，原待人工复核记录保持，不补造审阅历史。</p>
      </article>
    </div>
  </details>
</template>
