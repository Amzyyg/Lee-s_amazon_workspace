<script setup lang="ts">
// Inline execution record of ONE reply (approved prototype "执行记录"). Saved `Message.execution` or the live stream tools only:
// host timing, never a frontend timer; older replies without a record say "not recorded" instead of 0ms.
import { computed } from 'vue'
import type { KnowledgeSource, MessageExecution, ResourceTrace } from '../../types/agentWorkspace'
import type { LiveTool } from './agentModel'
import { toolLabelKey } from './agentModel'
import { t } from '../../i18n'
import { executionStatusText, liveSteps, savedSteps, stepDone, stepStatusText, type StepRow } from './agentNextModel'
import { formatClock, formatElapsed, nt } from './agentNextText'
import AgentNextIcon from './AgentNextIcon.vue'
import AgentResourceTrace from './AgentResourceTrace.vue'

const props = defineProps<{ execution?: MessageExecution | null; liveTools?: readonly LiveTool[]; liveSources?: readonly KnowledgeSource[]; liveResources?: readonly ResourceTrace[]; live?: boolean }>()
const emit = defineEmits<{ source: [id: string] }>()

const rows = computed<StepRow[]>(() => (props.execution ? savedSteps(props.execution) : liveSteps(props.liveTools ?? [])))
const sources = computed<readonly KnowledgeSource[]>(() => props.execution?.knowledgeSources ?? props.liveSources ?? [])
const statusLabel = computed(() => (props.execution ? executionStatusText(props.execution.status) : nt('status_running')))
const open = computed(() => props.live === true || props.execution?.status === 'failed' || props.execution?.status === 'timeout')
const toolName = (name: string): string => { const key = toolLabelKey(name); return key ? t(key) : name }
</script>

<template>
  <p v-if="!execution && !live" class="fine" data-agent="exec-not-recorded">{{ nt('execNotRecorded') }}</p>
  <details v-else class="exec" data-agent="exec-record" :data-status="execution?.status ?? 'running'" :open="open">
    <summary><AgentNextIcon name="tool" class="sm"/><b>{{ nt('execTitle') }}</b><span>{{ nt('execSteps',{done:stepDone(rows),total:rows.length}) }} · {{ statusLabel }}</span><span v-if="execution" class="mono">{{ formatElapsed(execution.elapsedMs) }}</span><AgentNextIcon name="chev" class="chev sm"/></summary>
    <div class="exec-body">
      <ol v-if="rows.length" class="steps"><li v-for="row in rows" :key="row.key" class="step" :data-status="row.status"><span class="st" :class="row.status==='completed' ? 'done' : row.status==='failed' ? 'error' : row.status" aria-hidden="true"><AgentNextIcon v-if="row.status==='completed'" name="check"/><AgentNextIcon v-else-if="row.status==='failed'" name="x"/><AgentNextIcon v-else-if="row.status==='cancelled'" name="stop"/></span><span><span class="nm">{{ row.name }}</span><span class="ds">{{ toolName(row.name) }}<template v-if="row.error"> → {{ row.error }}</template></span></span><span class="dur">{{ stepStatusText(row.status) }}<template v-if="row.startedAt"> · {{ formatClock(row.startedAt) }}</template><template v-if="row.elapsedMs!==null"> · {{ formatElapsed(row.elapsedMs) }}</template></span></li></ol>
      <p v-else class="fine">{{ nt('timelineNone') }}</p>
      <div v-if="execution?.skills.length" class="exec-sum"><h4>{{ nt('execSkills') }}</h4><div class="cites"><span v-for="skill in execution.skills" :key="`${skill.kind}:${skill.id}:${skill.version}:${skill.producer}`" class="chip" :title="skill.producer"><span class="nm">{{ skill.title }}</span><span class="mono">v{{ skill.version }}</span><span class="muted">{{ skill.kind==='package' ? nt('tabPackages') : nt('tabTextSkills') }}</span></span></div></div>
      <div v-if="sources.length" class="exec-sum"><h4>{{ nt('execSources') }}</h4><div class="cites"><button v-for="source in sources" :key="source.id" type="button" class="cite" data-agent="exec-source" :aria-label="nt('sourceOpen',{title:source.title})" @click="emit('source',source.id)">{{ source.title }}<i>#{{ source.chunkIndex+1 }}</i></button></div></div>
      <div v-if="execution || liveResources?.length" class="exec-sum" data-agent="exec-resources"><h4>{{ nt('resourcesTitle') }}</h4><AgentResourceTrace :resources="execution ? execution.resources : liveResources" compact/></div>
      <p v-if="execution" class="fine">{{ nt('execModel') }}：<span class="mono">{{ execution.model.modelId }}</span> · {{ nt('thinkingLevel') }} {{ execution.model.thinkingLevel }} · {{ formatClock(execution.startedAt) }}<template v-if="execution.endedAt"> → {{ formatClock(execution.endedAt) }}</template></p><p class="fine">{{ nt('execPublic') }}</p>
    </div>
  </details>
</template>
