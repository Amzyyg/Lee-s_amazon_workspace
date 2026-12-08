<script setup lang="ts">
// Planning view of traffic adequacy (server values only): the observed ad-order share and organic orders of D7 stay the
// OBSERVED attribution; the target ad orders, required clicks / impressions and gaps are the server's planning figures
// (ceiling for required traffic). Unknown or non-computable needs show an explicit "cannot be computed" state, never a
// finite number. The gauge fill is actual / required for display only.
import { computed } from 'vue'
import { t } from '../../i18n'
import type { DrSummary } from '../../types/dailyReview'
import { fmtPct, reasonText } from '../diagnostics/diagnosticsFormat'
import { DASH, fmt, planStateText, toNum } from './drFormat'

const props = defineProps<{ summary: DrSummary; headingId: string }>()

const p = computed(() => props.summary.planning)
const y = computed(() => props.summary.yesterday.metrics)

interface Gauge { key: string; label: string; actual: string | null; required: string | null; gap: string | null; fill: number | null; over: boolean }
const gauges = computed<Gauge[]>(() => {
  const make = (key: string, label: string, actual: string | null, required: string | null, gap: string | null): Gauge => {
    const a = toNum(actual)
    const r = toNum(required)
    const fill = a !== null && r !== null && r > 0 ? Math.min(1, a / r) * 100 : null
    return { key, label, actual, required, gap, fill, over: a !== null && r !== null && r > 0 && a >= r }
  }
  return [
    make('clicks', t('dr.plan.clicks'), y.value.clicks, p.value.requiredClicks, p.value.clickGap),
    make('impressions', t('dr.plan.impressions'), y.value.impressions, p.value.requiredImpressions, p.value.impressionGap),
  ]
})
const share = computed(() => p.value.observedAdShare)
</script>

<template>
  <section class="dr-plan bd-panel" :aria-labelledby="headingId">
    <header class="bd-panel__head">
      <h3 :id="headingId" class="bd-panel__title">{{ t('dr.plan.title') }}</h3>
      <span class="bd-chip bd-chip--pending">{{ t('dr.plan.badge') }}</span>
      <span class="bd-chip bd-chip--ghost">{{ planStateText(p.state) }}</span>
    </header>
    <div class="dr-plan__cols">
      <div class="dr-plan__col">
        <h4 class="dr-detail__sub">{{ t('dr.plan.observed') }}</h4>
        <p class="dr-plan__row">
          <span>{{ t('dr.plan.adShare') }}</span>
          <span class="dr-bar">
            <span class="dr-bar__track" aria-hidden="true"><span class="dr-bar__fill" :style="{ width: share === null ? '0%' : `${Math.max(0, Math.min(1, share)) * 100}%` }" /></span>
            <span class="yfn-num">{{ fmtPct(share) }}</span>
          </span>
        </p>
        <p class="dr-plan__row"><span>{{ t('dr.plan.organic7') }}</span><span class="yfn-num">{{ fmt(p.observedOrganicOrders7, 'count') }}</span></p>
        <p class="bd-muted">{{ t('dr.plan.observedNote') }}</p>
      </div>
      <div class="dr-plan__col dr-plan__col--plan">
        <h4 class="dr-detail__sub">{{ t('dr.plan.planning') }}</h4>
        <p class="dr-plan__row"><span>{{ t('dr.plan.target') }}</span><span class="yfn-num dr-plan__big">{{ fmt(p.targetAdOrders, 'count') }}</span></p>
        <div v-for="gauge in gauges" :key="gauge.key" class="dr-gauge">
          <p class="dr-gauge__head">
            <span>{{ gauge.label }}</span>
            <span class="yfn-num">{{ t('dr.plan.actualOfRequired', { actual: fmt(gauge.actual, 'count'), required: fmt(gauge.required, 'count') }) }}</span>
          </p>
          <span v-if="gauge.fill !== null" class="dr-gauge__track" role="img" :aria-label="t('dr.plan.gaugeAria', { label: gauge.label, actual: fmt(gauge.actual, 'count'), required: fmt(gauge.required, 'count') })">
            <span class="dr-gauge__fill" :class="{ 'dr-gauge__fill--ok': gauge.over }" :style="{ width: `${gauge.fill}%` }" />
            <span class="dr-gauge__mark" aria-hidden="true" />
          </span>
          <p v-else class="bd-note bd-note--warn">{{ t('dr.plan.notComputable') }}</p>
          <p class="dr-gauge__gap"><span class="bd-muted">{{ t('dr.plan.gap') }}</span> <span class="yfn-num">{{ gauge.gap === null ? DASH : fmt(gauge.gap, 'count') }}</span></p>
        </div>
      </div>
    </div>
    <p class="dr-detail__text">{{ p.definition }}</p>
    <p v-if="p.reasonCodes.length > 0" class="bd-muted">{{ t('dr.plan.reasons', { items: p.reasonCodes.map(reasonText).join('、') }) }}</p>
  </section>
</template>
