<script setup lang="ts">
// Loss add-back arithmetic of one ASIN day, as returned by the server (DrLoss). Net profit already includes refund sales
// amount and ad spend by USER BUSINESS CONFIRMATION (not independently vendor-proven): the steps add those amounts back
// (they never deduct again). The refund / advertising split is a share of the add-back amounts (R/(R+A), A/(R+A)), not a
// unique causal allocation. Exactly break-even is its own state; a pricing state is only a candidate.
import { computed } from 'vue'
import { t } from '../../i18n'
import type { DrLoss } from '../../types/dailyReview'
import { fmtPct } from '../diagnostics/diagnosticsFormat'
import { fmt, lossStateText, toNum } from './drFormat'

const props = defineProps<{ loss: DrLoss | null; unit: string | null; headingId: string }>()

const steps = computed(() => {
  const l = props.loss
  if (l === null) return []
  return [
    { key: 'np', label: t('dr.lossp.netProfit'), op: '', value: l.netProfit },
    { key: 'refund', label: t('dr.lossp.refund'), op: '+', value: l.refundAmount },
    { key: 'after', label: t('dr.lossp.afterRefund'), op: '=', value: l.afterRefund },
    { key: 'ad', label: t('dr.lossp.adSpend'), op: '+', value: l.adSpend },
    { key: 'final', label: t('dr.lossp.afterAd'), op: '=', value: l.afterAdvertising },
  ]
})
const sign = (value: string | null): 'pos' | 'neg' | 'zero' | 'unknown' => {
  const n = toNum(value)
  if (n === null) return 'unknown'
  return n > 0 ? 'pos' : n < 0 ? 'neg' : 'zero'
}
const tone = computed(() => {
  switch (props.loss?.state) {
    case 'notLoss': return 'clear'
    case 'breakeven': return 'na'
    case 'insufficient': return 'insufficient'
    case 'pricingCandidate': return 'candidate'
    default: return 'hit'
  }
})
const hasShares = computed(() => props.loss !== null && (props.loss.refundShare !== null || props.loss.advertisingShare !== null))
</script>

<template>
  <section class="dr-loss bd-panel" :aria-labelledby="headingId">
    <header class="bd-panel__head">
      <h3 :id="headingId" class="bd-panel__title">{{ t('dr.lossp.title') }}</h3>
      <span v-if="loss" class="dr-state" :class="`dr-state--${tone}`">{{ lossStateText(loss.state) }}</span>
      <span class="bd-chip bd-chip--arith">{{ t('dr.lossp.badge') }}</span>
    </header>
    <p v-if="loss === null" class="bd-muted">{{ t('dr.lossp.none') }}</p>
    <template v-else>
      <ol class="dr-loss__steps">
        <li v-for="step in steps" :key="step.key" class="dr-loss__step" :class="[`dr-loss__step--${sign(step.value)}`, { 'dr-loss__step--sum': step.op === '=' }]">
          <span class="dr-loss__op" aria-hidden="true">{{ step.op }}</span>
          <span class="dr-loss__label">{{ step.label }}</span>
          <span class="dr-loss__value yfn-num">{{ fmt(step.value, 'money') }}<small v-if="unit && step.value !== null"> {{ unit }}</small></span>
        </li>
      </ol>
      <div v-if="hasShares" class="dr-loss__shares">
        <p class="dr-detail__sub">{{ t('dr.lossp.shares') }}</p>
        <span class="dr-split" role="img" :aria-label="t('dr.lossp.sharesAria', { refund: fmtPct(loss.refundShare), ad: fmtPct(loss.advertisingShare) })">
          <span class="dr-split__refund" :style="{ width: `${Math.max(0, Math.min(1, loss.refundShare ?? 0)) * 100}%` }" />
          <span class="dr-split__ad" :style="{ width: `${Math.max(0, Math.min(1, loss.advertisingShare ?? 0)) * 100}%` }" />
        </span>
        <p class="dr-loss__legend">
          <span><span class="dr-dot dr-dot--refund" aria-hidden="true" />{{ t('dr.lossp.refundShare') }} {{ fmtPct(loss.refundShare) }}</span>
          <span><span class="dr-dot dr-dot--ad" aria-hidden="true" />{{ t('dr.lossp.adShare') }} {{ fmtPct(loss.advertisingShare) }}</span>
        </p>
        <p class="bd-muted">{{ t('dr.lossp.sharesNote') }}</p>
      </div>
      <p v-if="loss.state === 'breakeven'" class="bd-note">{{ t('dr.lossp.breakevenNote') }}</p>
      <p v-if="loss.state === 'pricingCandidate'" class="bd-note bd-note--warn">{{ t('dr.lossp.pricingNote') }}</p>
      <p class="dr-detail__text">{{ loss.definition }}</p>
      <p class="bd-muted">{{ t('dr.lossp.confirmation') }}</p>
    </template>
  </section>
</template>
