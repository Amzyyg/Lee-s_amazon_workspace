<script setup lang="ts">
// Remaining-context ring of the CURRENT conversation (docs/agent/USAGE-CONTRACT.md) with an expandable details panel.
// The ring shows REMAINING / LIMIT (never used/limit, cumulative tokens or the reserve-adjusted figure); unknown stays unknown.
// Display only: it receives the Session's own `usage` and requests nothing, polls nothing and stores nothing. The details open on click only.
import { computed, nextTick, ref } from 'vue'
import { t } from '../../i18n'
import type { SessionUsage } from '../../types/agent'
import { buildUsageView, RING_RADIUS } from './agentUsage'
import AgentNextIcon from './AgentNextIcon.vue'

const props = defineProps<{
  /** The conversation's own usage; absent for a draft or a legacy conversation. */
  usage: SessionUsage | null | undefined
  /** A saved conversation is on screen (false = a new draft). */
  hasSession: boolean
  /** Another conversation is loading: the previous numbers are hidden. */
  loading: boolean
  /** A reply is running: the numbers are the last completed measurement. */
  live: boolean
}>()

const open = ref(false)
const toggleButton = ref<HTMLButtonElement | null>(null)
const view = computed(() => buildUsageView({ usage: props.usage, hasSession: props.hasSession, loading: props.loading, live: props.live }))
const expanded = computed(() => open.value && view.value.mode !== 'loading')
const ringText = computed(() => (view.value.mode === 'loading' ? '…' : `${view.value.ring.state === 'known' ? '≈ ' : ''}${view.value.ring.text}`))
const ringLabel = computed(() => {
  if (view.value.mode === 'loading') return t('agent.usage.loading')
  const base = view.value.ring.state === 'known' ? t('agent.usage.ringKnown', { percent: view.value.ring.text }) : t('agent.usage.ringUnknownLabel')
  return view.value.live ? `${base} ${t('agent.usage.notLive')}` : base
})

function toggle(): void {
  open.value = !open.value
}

function close(): void {
  open.value = false
  void nextTick(() => toggleButton.value?.focus())
}

/** Esc closes only an open details panel (and returns focus to its button); otherwise the page's own Esc handling stays untouched. */
function onEscape(event: KeyboardEvent): void {
  if (!expanded.value) return
  event.stopPropagation()
  close()
}
</script>

<template>
  <section class="usage" data-agent="usage" :aria-label="t('agent.usage.region')" @keydown.esc="onEscape">
    <button ref="toggleButton" type="button" class="ctx-ring usage-trigger" :class="view.ring.tone" data-agent="usage-toggle" :disabled="view.mode==='loading'" aria-controls="agent-usage-details" :aria-expanded="expanded" :aria-label="ringLabel" :title="ringLabel" @click="toggle"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" data-agent="usage-ring" :data-state="view.ring.state" :data-percent="view.ring.percent ?? 'unknown'"><circle class="bg" cx="12" cy="12" :r="RING_RADIUS" fill="none" stroke-width="2.5"/><circle v-if="view.ring.state==='known'" class="fg" cx="12" cy="12" :r="RING_RADIUS" fill="none" stroke-width="2.5" stroke-linecap="round" :stroke-dasharray="`${view.ring.dash} ${view.ring.circumference}`"/></svg><span data-agent="usage-ring-text">{{ ringText }}</span></button>
    <div v-if="expanded" id="agent-usage-details" class="popover" data-agent="usage-details" role="group" :aria-label="t('agent.usage.detailsTitle')">
      <div class="pop-h"><b>{{ t('agent.usage.detailsTitle') }}</b><span class="tag" data-agent="usage-scope">{{ t('agent.usage.scope') }}</span><button type="button" class="icon-btn" data-agent="usage-close" :aria-label="t('agent.usage.hideDetails')" @click="close"><AgentNextIcon name="x"/></button></div>
      <p v-if="view.live" class="fine" data-agent="usage-live" role="status">{{ t('agent.usage.notLive') }}</p><p v-if="view.message" class="fine" data-agent="usage-message">{{ view.message }}</p><p v-if="view.partialWarning" class="banner" data-agent="usage-partial-warning" role="status">{{ view.partialWarning }}</p>
      <div data-agent="usage-summary"><div v-for="segment in view.segments" :key="segment.key" class="kv" :data-segment="segment.key"><span>{{ segment.label }}</span><b class="num" :class="{muted:!segment.value.known}">{{ segment.approx ? '≈ ' : '' }}{{ segment.value.text }}<template v-if="segment.extra"> / {{ segment.extra.label }} {{ segment.extra.value.text }}</template></b></div><span v-if="view.partial" class="tag warn" data-agent="usage-partial" :title="t('agent.usage.partialTagTitle')">{{ t('agent.usage.partialTag') }}</span></div>
      <section class="card" data-agent="usage-context"><div class="card-h"><b>{{ t('agent.usage.secContext') }}</b></div><template v-if="view.context"><div class="ctx-row"><div class="ring-lg" data-agent="usage-ring-big"><svg viewBox="0 0 58 58" aria-hidden="true"><circle cx="29" cy="29" r="24" fill="none" stroke="#e6e8ee" stroke-width="6"/><circle v-if="view.ring.state==='known'" cx="29" cy="29" r="24" fill="none" stroke="var(--accent)" stroke-width="6" stroke-linecap="round" :stroke-dasharray="`${2*Math.PI*24*(view.ring.percent ?? 0)/100} ${2*Math.PI*24}`"/></svg><span data-agent="usage-ring-percent">{{ view.ring.text }}</span></div><div class="ctx-info"><b>{{ view.ring.text }}</b><span>{{ t('agent.usage.ringCaption') }}</span></div></div><div v-for="row in view.context" :key="row.key" class="kv"><span>{{ row.label }}</span><b class="num" :class="{muted:!row.value.known}" :data-row="row.key">{{ row.value.text }}</b></div><div v-if="view.contextMeta" class="ev-detail" data-agent="usage-context-meta"><div v-for="row in view.contextMeta" :key="row.key" class="kv"><span>{{ row.label }}</span><span :data-row="row.key">{{ row.value.text }}</span></div></div></template><p v-else class="fine">{{ t('agent.usage.noContext') }}</p></section>
      <details v-if="view.cumulative" class="advanced"><summary>{{ t('agent.usage.secCumulative') }} / {{ t('agent.usage.secLast') }}</summary><div class="advanced-body"><section data-agent="usage-cumulative"><h4 class="sub-h">{{ t('agent.usage.secCumulative') }}</h4><div v-for="row in view.cumulative" :key="row.key" class="kv"><span>{{ row.label }}</span><b class="num" :class="{muted:!row.value.known}" :data-row="row.key">{{ row.value.text }}</b></div></section><section data-agent="usage-last"><h4 class="sub-h">{{ t('agent.usage.secLast') }}</h4><template v-if="view.lastTurn"><div v-for="row in view.lastTurn" :key="row.key" class="kv"><span>{{ row.label }}</span><b class="num" :class="{muted:!row.value.known}" :data-row="row.key">{{ row.value.text }}</b></div></template><p v-else class="fine">{{ t('agent.usage.noLast') }}</p></section></div></details>
      <ul class="fine" data-agent="usage-notes"><li>{{ t('agent.usage.noteRing') }}</li><li>{{ t('agent.usage.noteKinds') }}</li><li>{{ t('agent.usage.noteCache') }}</li><li>{{ t('agent.usage.noteUnknown') }}</li><li>{{ t('agent.usage.noteExcluded') }}</li><li>{{ t('agent.usage.noteEstimate') }}</li></ul>
    </div>
  </section>
</template>
