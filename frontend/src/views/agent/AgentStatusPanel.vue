<script setup lang="ts">
// Right inspector "状态" tab (approved prototype): context, tool timeline, Skills used, document sources and subtasks of the
// FOCUSED reply. Display only: everything comes from the saved conversation or the live stream; no request, no timer.
import { computed } from 'vue'
import type { Conversation, Message } from '../../types/agent'
import type { KnowledgeSource } from '../../types/agentWorkspace'
import type { AssetLiveState } from './agentAssets'
import type { StreamState } from './agentModel'
import { contextRing, exactNumber } from './agentUsage'
import { breakdownBars, executionStatusText, liveSteps, savedSteps, stepStatusText, type StepRow } from './agentNextModel'
import { formatClock, formatElapsed, nt } from './agentNextText'
import AgentNextIcon from './AgentNextIcon.vue'
import AgentResourceTrace from './AgentResourceTrace.vue'

const props = defineProps<{
  session: Conversation | null
  focus: Message | null
  ordinal: number
  live: boolean
  stream: StreamState
  assetLive: AssetLiveState
  enabledSkills: string
}>()
const emit = defineEmits<{ source: [id: string]; manage: [] }>()

const context = computed(() => props.session?.usage?.context ?? null)
const ring = computed(() => contextRing(context.value))
const RADIUS = 24
const CIRC = 2 * Math.PI * RADIUS
const bars = computed(() => breakdownBars(context.value?.breakdown))
const execution = computed(() => (props.live ? null : props.focus?.execution ?? null))
const rows = computed<StepRow[]>(() => (props.live ? liveSteps(props.stream.tools) : execution.value ? savedSteps(execution.value) : []))
const sources = computed<readonly KnowledgeSource[]>(() => (props.live ? props.stream.retrieval ?? [] : execution.value?.knowledgeSources ?? []))
/** Live: frames seen so far (none yet = empty); saved: the record's own field (undefined = older record, shown as not recorded). */
const resources = computed(() => (props.live ? props.stream.resources ?? [] : execution.value ? execution.value.resources : undefined))
const children = computed(() => Object.values(props.assetLive.children))
const childStatus = (status: string): string => nt(`child_${status}` as Parameters<typeof nt>[0])
</script>

<template>
  <div class="stack" data-agent="status-panel">
    <section class="card" data-agent="status-context" :aria-label="nt('ctxTitle')">
      <div class="card-h"><AgentNextIcon name="layers" class="sm"/><b>{{ nt('ctxTitle') }}</b><span class="tag r">{{ nt('ctxSdk') }}</span></div>
      <template v-if="context">
        <div class="ctx-row"><div class="ring-lg" role="img" :aria-label="nt('ctxRemaining',{v:ring.text})"><svg viewBox="0 0 58 58" aria-hidden="true"><circle cx="29" cy="29" :r="RADIUS" fill="none" stroke="#e6e8ee" stroke-width="6"/><circle v-if="ring.exact!==null" cx="29" cy="29" :r="RADIUS" fill="none" :stroke="ring.tone==='danger' ? '#c03a2b' : ring.tone==='warn' ? '#a86400' : '#4f5bd5'" stroke-width="6" stroke-linecap="round" :stroke-dasharray="CIRC.toFixed(2)" :stroke-dashoffset="(CIRC*(1-ring.exact/100)).toFixed(2)"/></svg><span>{{ ring.text }}</span></div><div class="ctx-info"><b>{{ context.used===null ? nt('notRecorded') : exactNumber(context.used) }} / {{ exactNumber(context.limit) }}</b><span>{{ nt('ctxRemainingHint') }} · <span class="mono">{{ context.modelId }}</span></span></div></div>
        <template v-if="bars && context.breakdown"><div class="card-h"><b>{{ nt('ctxSplit') }}</b><span class="tag r">{{ nt('ctxHostEstimate') }}</span></div><div v-for="(bar,index) in bars" :key="bar.key" class="bar-row" :data-part="bar.key"><span class="lb">{{ bar.label }}</span><span class="tr"><i :class="index ? `c${index+1}` : undefined" :style="{width:`${bar.percent.toFixed(1)}%`}"/></span><span class="vl">{{ exactNumber(bar.value) }}</span></div><p class="fine">{{ nt('ctxSplitTotal',{v:exactNumber(context.breakdown.total)}) }}</p><p v-if="!context.breakdown.complete" class="fine">{{ nt('ctxIncomplete') }}{{ context.breakdown.note }}</p><p class="fine">{{ nt('ctxNote') }}</p></template><p v-else class="fine">{{ nt('ctxNoBreakdown') }}</p>
      </template><p v-else class="fine">{{ nt('ctxNone') }}</p>
    </section>
    <section class="card" data-agent="status-timeline" :aria-label="nt('timelineTitle')"><div class="card-h"><AgentNextIcon name="clock" class="sm"/><b>{{ nt('timelineTitle') }}</b><span v-if="live" class="tag accent r">{{ nt('focusLive') }}</span><span v-else-if="focus" class="fine r">{{ nt('focusOf',{n:ordinal}) }}</span></div><template v-if="live || focus"><p v-if="!live && !execution" class="fine">{{ nt('execNotRecorded') }}</p><template v-else><p v-if="execution" class="fine">{{ executionStatusText(execution.status) }} · {{ nt('elapsed',{v:formatElapsed(execution.elapsedMs)}) }} · {{ formatClock(execution.startedAt) }}</p><ol v-if="rows.length" class="tl"><li v-for="row in rows" :key="row.key" :class="row.status==='completed' ? 'done' : row.status==='failed' ? 'error' : row.status"><b>{{ row.name }}</b><span>{{ row.startedAt ? formatClock(row.startedAt) : '--:--:--' }} · {{ row.elapsedMs!==null ? formatElapsed(row.elapsedMs) : '—' }} · {{ stepStatusText(row.status) }}<template v-if="row.error"> · {{ row.error }}</template></span></li></ol><p v-else class="fine">{{ nt('timelineNone') }}</p></template></template><div v-else class="empty">{{ nt('timelineEmpty') }}</div></section>
    <section class="card" data-agent="status-skills" :aria-label="nt('skillsUsedTitle')"><div class="card-h"><AgentNextIcon name="skill" class="sm"/><b>{{ nt('skillsUsedTitle') }}</b></div><template v-if="execution?.skills.length"><div v-for="skill in execution.skills" :key="`${skill.kind}:${skill.id}:${skill.version}:${skill.producer}`" class="side-row"><div class="tx"><b>{{ skill.title }}</b><span>v{{ skill.version }} · {{ skill.kind==='package' ? nt('tabPackages') : nt('tabTextSkills') }} · {{ skill.producer }}</span></div></div></template><div v-else class="empty">{{ live ? nt('skillsUsedLive') : execution ? nt('skillsUsedNone') : nt('notRecorded') }}</div><p class="fine">{{ nt('skillsEnabledNow',{v:enabledSkills}) }} {{ nt('skillsEnabledHint') }} <button type="button" class="link-btn" data-agent="status-manage-skills" @click="emit('manage')">{{ nt('manageSkills') }}</button></p></section>
    <section class="card" data-agent="status-sources" :aria-label="nt('sourcesTitle')"><div class="card-h"><AgentNextIcon name="evidence" class="sm"/><b>{{ nt('sourcesTitle') }}</b><span class="pill r">{{ sources.length }}</span></div><template v-if="sources.length"><div v-for="source in sources" :key="source.id" class="side-row"><div class="tx"><b>{{ source.title }}</b><span>#{{ source.chunkIndex+1 }} · v{{ source.documentVersion }} · {{ nt('searchScore',{v:source.score.toFixed(3)}) }}</span></div><button type="button" class="btn xs" data-agent="status-source-open" @click="emit('source',source.id)">{{ nt('tabEvidence') }}</button></div></template><div v-else class="empty">{{ live || execution ? nt('sourcesNone') : nt('notRecorded') }}</div></section>
    <section class="card" data-agent="status-resources" :aria-label="nt('resourcesTitle')"><div class="card-h"><AgentNextIcon name="kb" class="sm"/><b>{{ nt('resourcesTitle') }}</b><span v-if="resources" class="pill r">{{ resources.length }}</span></div><AgentResourceTrace v-if="live || focus" :resources="resources"/><div v-else class="empty">{{ nt('notRecorded') }}</div></section>
    <section class="card" data-agent="status-subtasks" :aria-label="nt('subtasksTitle')"><div class="card-h"><AgentNextIcon name="branch" class="sm"/><b>{{ nt('subtasksTitle') }}</b></div><template v-if="children.length"><details v-for="run in children" :key="run.id" class="subtask"><summary><AgentNextIcon name="role" class="sm"/><b>{{ run.roleTitle }}</b><span class="muted">v{{ run.roleVersion }} · {{ childStatus(run.status) }}</span></summary><div class="kv-list"><p class="fine preserve-text">{{ run.task }}</p><p v-if="run.text" class="fine preserve-text">{{ run.text }}</p></div></details></template><p v-else class="fine">{{ nt('subtasksNone') }}</p></section>
  </div>
</template>
