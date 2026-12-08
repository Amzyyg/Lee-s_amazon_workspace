<script setup lang="ts">
// Skills hub summary (approved prototype stat row) from GET /workspace only: counts and this month's RECORDED executions.
// Unknown stays unknown ("—"); no backfill, no invented success rate. Technical completion is not answer correctness.
import { computed } from 'vue'
import type { AgentWorkspaceState } from './useAgentWorkspace'
import { rateText } from './agentNextModel'
import { nt } from './agentNextText'
import AgentNextIcon from './AgentNextIcon.vue'

const props = defineProps<{ state: AgentWorkspaceState }>()
const view = computed(() => props.state.view.value)
const counts = computed(() => view.value?.counts ?? null)
const metrics = computed(() => view.value?.metrics ?? null)
const enabled = computed(() => (counts.value ? counts.value.packageSkills.enabled + counts.value.textSkills.enabled : null))
const total = computed(() => (counts.value ? counts.value.packageSkills.total + counts.value.textSkills.total : null))
const rows = computed(() => [...(metrics.value?.skills ?? [])].sort((a, b) => b.calls - a.calls))
const dash = nt('countUnknown')
</script>

<template>
  <section data-agent="skill-stats" :aria-label="nt('hubSkills')">
    <div v-if="state.error.value" class="err-box" role="alert"><span>{{ nt('workspaceLoadFailed') }}{{ state.error.value }}</span><button type="button" class="btn xs" :disabled="state.loading.value" @click="state.load()">{{ nt('reload') }}</button></div>
    <div class="stat-grid">
      <div class="stat"><div class="lb">{{ nt('statEnabled') }}</div><div class="vl">{{ enabled ?? dash }}<small v-if="total!==null">/ {{ total }}</small></div><div class="ft">{{ counts ? `${nt('statPackages',{e:counts.packageSkills.enabled,t:counts.packageSkills.total})} · ${nt('statText',{e:counts.textSkills.enabled,t:counts.textSkills.total})}` : dash }}</div></div>
      <div class="stat"><div class="lb">{{ nt('statTotal') }}</div><div class="vl">{{ total ?? dash }}<small>个</small></div><div class="ft">{{ nt('statTotalFoot') }}</div></div>
      <div class="stat"><div class="lb">{{ nt('statCalls') }}</div><div class="vl">{{ metrics ? metrics.calls : dash }}<small>次</small></div><div class="ft">{{ metrics ? (metrics.firstRecordedAt ? nt('statRecorded',{month:metrics.month,zone:metrics.timeZone}) : nt('statUnrecorded')) : dash }}</div></div>
      <div class="stat"><div class="lb">{{ nt('statRate') }}</div><div class="vl">{{ metrics ? rateText(metrics.successRate) : dash }}</div><div class="ft">{{ metrics ? nt('statRateFoot',{c:metrics.completed,f:metrics.failed,o:metrics.timeout,x:metrics.cancelled,i:metrics.interrupted}) : dash }}</div></div>
    </div>
    <details class="metric-note" data-agent="skill-metrics"><summary><AgentNextIcon name="info" class="sm"/>{{ nt('metricsBySkill') }}<template v-if="metrics"> · {{ metrics.month }}</template></summary><ul><li>{{ nt('metricNote') }}</li><li v-if="!metrics">{{ state.loading.value ? nt('loading') : dash }}</li><li v-else-if="!rows.length">{{ nt('metricsNone') }}</li></ul><div v-if="rows.length" class="tbl-card" role="region" tabindex="0" :aria-label="nt('metricsBySkill')"><table class="tbl"><thead><tr><th scope="col">Skill</th><th scope="col">{{ nt('metricKind') }}</th><th scope="col" class="r">{{ nt('statCalls') }}</th><th scope="col" class="r">{{ nt('status_completed') }}</th><th scope="col" class="r">{{ nt('status_failed') }}</th><th scope="col" class="r">{{ nt('status_timeout') }}</th><th scope="col" class="r">{{ nt('status_cancelled') }}</th><th scope="col" class="r">{{ nt('status_interrupted') }}</th></tr></thead><tbody><tr v-for="row in rows" :key="`${row.kind}:${row.id}`"><td>{{ row.title }}</td><td>{{ row.kind==='package' ? nt('tabPackages') : nt('tabTextSkills') }}</td><td class="num r">{{ row.calls }}</td><td class="num r">{{ row.completed }}</td><td class="num r">{{ row.failed }}</td><td class="num r">{{ row.timeout }}</td><td class="num r">{{ row.cancelled }}</td><td class="num r">{{ row.interrupted }}</td></tr></tbody></table></div></details>
  </section>
</template>
