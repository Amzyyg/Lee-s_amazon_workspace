<script setup lang="ts">
// Monthly overall and personal progress (GET /api/operations/overview/monthly). It always shows the response's own
// month and actual range (yesterday cutoff; null on the month's first day = not started) and is independent of the
// period selection. Targets come from the existing goals module; this view never writes goals.
// - dataStatus 'empty' means no selected fact rows, not "no goals": goal cards stay when operators exist.
// - Every returned operator (assigned, unassigned bucket, conflict bucket, numeric fallbacks) is listed once.
// - A known subtotal is labelled as a subtotal; it never replaces a full actual or a completion rate.
// - Overall numbers are the server's; no client total is built from the operator rows.
import { computed } from 'vue'
import { t } from '../../../i18n'
import { OPS_AMBIGUOUS_ID, OPS_UNASSIGNED_ID, type OpsActualState, type OpsMonthlyResponse, type OpsOperator } from '../../../types/operationsOverview'
import {
  negative,
  operatorTargetWan,
  overallTargetWan,
  percent,
  progressWidth,
  units,
  wan,
  yuanExact,
  type OpsMonthlyAnchor,
  type OpsMonthlyStatus,
} from './opsModel'

const props = defineProps<{ anchor: OpsMonthlyAnchor; status: OpsMonthlyStatus; data: OpsMonthlyResponse | null; errorText: string | null }>()
const emit = defineEmits<{ retry: [] }>()

const month = computed(() => props.data?.filters.month ?? props.anchor.month)
const rangeText = computed(() => {
  const data = props.data
  if (data === null) return null
  return data.actualRange === null ? t('opov.monthly.notStarted') : `${data.actualRange.startDate} ~ ${data.actualRange.endDate}`
})
const comparisonText = computed(() => {
  const state = props.data?.comparisonState
  if (state === 'completePeriod') return t('opov.monthly.state.complete')
  if (state === 'toDateProgress') return t('opov.monthly.state.toDate')
  if (state === 'notStarted') return t('opov.monthly.state.notStarted')
  return null
})
const missingDays = computed(() => props.data?.coverage.missingDates.length ?? 0)
const incomplete = computed(() => {
  const data = props.data
  return data !== null && (data.dataStatus === 'partial' || data.coverage.missingDates.length > 0)
})

const overall = computed(() => props.data?.overall ?? null)
const goalRows = computed(() => {
  const data = props.data
  if (data === null) return []
  return [
    { key: 'sales', label: t('opov.metric.sales'), actual: data.overall.sales, target: data.overall.salesTarget, rate: data.overall.salesCompletionRate, tone: 'brand' },
    { key: 'netProfit', label: t('opov.metric.netProfit'), actual: data.overall.netProfit, target: data.overall.netProfitTarget, rate: data.overall.netProfitCompletionRate, tone: 'profit' },
  ] as const
})

function operatorName(op: OpsOperator): string {
  if (op.name.trim() !== '') return op.name
  if (op.id === OPS_UNASSIGNED_ID || op.assignmentStatus === 'unassigned') return t('opov.monthly.unassigned')
  if (op.id === OPS_AMBIGUOUS_ID || op.assignmentStatus === 'ambiguous') return t('opov.monthly.ambiguous')
  return op.id
}
/** Hide internal opaque IDs (`pgp_...`, `op:...`) and unassigned sentinel while keeping meaningful external IDs. */
const showId = (op: OpsOperator): boolean =>
  operatorName(op) !== op.id &&
  !op.id.startsWith('pgp_') &&
  !op.id.startsWith('op:') &&
  op.assignmentStatus !== 'unassigned'
const isSynthetic = (op: OpsOperator): boolean => op.id === OPS_UNASSIGNED_ID || op.id === OPS_AMBIGUOUS_ID

const ACTUAL_STATE_KEY: Record<Exclude<OpsActualState, 'complete'>, 'opov.monthly.actual.partial' | 'opov.monthly.actual.unknown' | 'opov.monthly.actual.notParticipating' | 'opov.monthly.actual.notStarted'> = {
  partialCoverage: 'opov.monthly.actual.partial',
  unknown: 'opov.monthly.actual.unknown',
  notParticipating: 'opov.monthly.actual.notParticipating',
  notStarted: 'opov.monthly.actual.notStarted',
}
const actualStateText = (op: OpsOperator): string | null => (op.actualState === 'complete' ? null : t(ACTUAL_STATE_KEY[op.actualState]))
const showSubtotal = (full: string | null, known: string | null): boolean => full === null && known !== null
</script>

<template>
  <section class="ops-panel ops-monthly" aria-labelledby="ops-monthly-title">
    <div class="ops-panel__head">
      <div class="ops-panel__head-l">
        <h2 id="ops-monthly-title" class="ops-panel__title"><span class="ops-panel__bar" aria-hidden="true" />{{ t('opov.monthly.title') }}</h2>
        <span class="ops-badge ops-badge--info ops-mono">{{ month }}</span>
        <span v-if="rangeText" class="ops-sub ops-mono">{{ t('opov.monthly.actualRange') }} {{ rangeText }}</span>
        <span v-if="comparisonText" class="ops-badge">{{ comparisonText }}</span>
      </div>
      <div class="ops-panel__head-l">
        <span v-if="data?.personnelStatus === 'missing'" class="ops-badge ops-badge--warn">{{ t('opov.monthly.personnel.missing') }}</span>
        <span v-else-if="data?.personnelStatus === 'partial'" class="ops-badge ops-badge--warn">{{ t('opov.monthly.personnel.partial') }}</span>
        <span v-if="data?.dataStatus === 'empty'" class="ops-badge">{{ t('opov.monthly.noActualRows') }}</span>
        <span v-else-if="incomplete" class="ops-badge ops-badge--warn">
          {{ missingDays > 0 ? t('opov.monthly.incompleteDays', { count: missingDays }) : t('opov.monthly.incomplete') }}
        </span>
        <span v-if="data?.targetsStatus === 'not_applicable'" class="ops-badge">{{ t('opov.monthly.targets.notApplicable') }}</span>
        <span v-else-if="data?.targetsStatus === 'not_configured'" class="ops-badge">{{ t('opov.monthly.targets.notConfigured') }}</span>
        <span v-else-if="data?.targetsStatus === 'partial'" class="ops-badge ops-badge--warn">{{ t('opov.monthly.targets.partial') }}</span>
        <RouterLink :to="{ name: 'performance-goals' }" class="ops-link">{{ t('opov.monthly.goalsLink') }} <span aria-hidden="true">↗</span></RouterLink>
      </div>
    </div>

    <div v-if="status === 'loading' || status === 'idle'" class="ops-frame"><span class="ops-badge ops-badge--info">{{ t('opov.state.loading') }}</span></div>
    <div v-else-if="status === 'error'" class="ops-frame">
      <span class="ops-badge ops-badge--danger" role="alert">{{ errorText }}</span>
      <button type="button" class="ops-btn" @click="emit('retry')">{{ t('opov.action.retry') }}</button>
    </div>
    <template v-else-if="data && overall">
      <details v-if="data.warnings.length" class="ops-warns">
        <summary>{{ t('opov.warnings', { count: data.warnings.length }) }}</summary>
        <ul><li v-for="(warning, index) in data.warnings" :key="index">{{ warning }}</li></ul>
      </details>
      <div class="ops-monthly__grid">
        <div class="ops-card" data-monthly="overall">
          <div class="ops-card__head"><strong>{{ t('opov.monthly.overall') }}</strong><span class="ops-unit">万元</span></div>
          <div v-for="row in goalRows" :key="row.key" class="ops-goal">
            <div class="ops-goal__top">
              <span class="ops-goal__name">{{ row.label }}</span>
              <span class="ops-pill">{{ t('opov.monthly.completion') }} <strong class="ops-mono" :class="{ 'is-neg': negative(row.rate) }">{{ percent(row.rate) }}</strong></span>
            </div>
            <div class="ops-goal__kv">
              <div><span>{{ t('opov.monthly.actual') }}</span><strong class="ops-mono" :class="{ 'is-empty': row.actual === null, 'is-neg': negative(row.actual) }" :title="yuanExact(row.actual)">{{ wan(row.actual) }}</strong></div>
              <div><span>{{ t('opov.monthly.target') }}</span><strong class="ops-mono" :class="{ 'is-muted': row.target === null }" :title="yuanExact(row.target)">{{ overallTargetWan(row.target, data.targetsStatus) }}</strong></div>
            </div>
            <div class="ops-progress" aria-hidden="true"><div v-if="progressWidth(row.rate) > 0" class="ops-progress__fill" :class="`is-${row.tone}`" :style="{ width: `${progressWidth(row.rate)}%` }" /></div>
          </div>
          <dl class="ops-mini">
            <div><dt>{{ t('opov.metric.netProfitRate') }}</dt><dd class="ops-mono" :class="{ 'is-neg': negative(overall.netProfitRate) }">{{ percent(overall.netProfitRate) }}</dd></div>
            <div><dt>{{ t('opov.metric.unitsPieces') }}</dt><dd class="ops-mono">{{ units(overall.units) }}</dd></div>
            <div><dt>{{ t('opov.metric.adSpend') }}</dt><dd class="ops-mono" :title="yuanExact(overall.adSpend)">{{ wan(overall.adSpend) }}</dd></div>
            <div><dt>TACOS</dt><dd class="ops-mono">{{ percent(overall.tacos) }}</dd></div>
          </dl>
        </div>

        <div class="ops-card">
          <div class="ops-card__head"><strong>{{ t('opov.monthly.personal') }}</strong><span class="ops-unit ops-mono">{{ month }} · 万元 · {{ t('opov.monthly.count', { count: data.operators.length }) }}</span></div>
          <p v-if="data.operators.length === 0" class="ops-frame"><span class="ops-badge">{{ t('opov.monthly.noOperators') }}</span></p>
          <ul v-else class="ops-owners">
            <li v-for="op in data.operators" :key="op.id" class="ops-owner" :class="{ 'is-ambiguous': op.assignmentStatus === 'ambiguous', 'is-synthetic': isSynthetic(op) }" :data-operator-id="op.id">
              <div class="ops-owner__top">
                <div class="ops-owner__who">
                  <span class="ops-owner__name">{{ operatorName(op) }}</span>
                  <span v-if="showId(op)" class="ops-owner__id ops-mono">{{ op.id }}</span>
                </div>
                <div class="ops-owner__tags">
                  <span v-if="op.assignmentStatus === 'unassigned'" class="ops-badge ops-badge--warn">{{ t('opov.monthly.unassigned') }}</span>
                  <span v-else-if="op.assignmentStatus === 'ambiguous'" class="ops-badge ops-badge--danger">{{ t('opov.monthly.ambiguous') }}</span>
                  <span v-if="actualStateText(op)" class="ops-badge">{{ actualStateText(op) }}</span>
                  <span v-if="op.assignmentStatus === 'assigned' && !op.hasMonthlyTarget" class="ops-badge">{{ t('opov.monthly.noTarget') }}</span>
                  <span v-else-if="op.hasMonthlyTarget && !op.targetScopeMatches" class="ops-badge">{{ t('opov.monthly.scopeMismatch') }}</span>
                </div>
              </div>
              <dl class="ops-owner__metrics">
                <div><dt>{{ t('opov.metric.sales') }}</dt><dd class="ops-mono" :class="{ 'is-empty': op.metrics.sales === null }" :title="yuanExact(op.metrics.sales)">{{ wan(op.metrics.sales) }}</dd></div>
                <div><dt>{{ t('opov.metric.netProfit') }}</dt><dd class="ops-mono" :class="{ 'is-empty': op.metrics.netProfit === null, 'is-neg': negative(op.metrics.netProfit) }" :title="yuanExact(op.metrics.netProfit)">{{ wan(op.metrics.netProfit) }}</dd></div>
                <div><dt>{{ t('opov.metric.netProfitRate') }}</dt><dd class="ops-mono" :class="{ 'is-empty': op.metrics.netProfitRate === null, 'is-neg': negative(op.metrics.netProfitRate) }">{{ percent(op.metrics.netProfitRate) }}</dd></div>
                <div><dt>TACOS</dt><dd class="ops-mono" :class="{ 'is-empty': op.metrics.tacos === null }">{{ percent(op.metrics.tacos) }}</dd></div>
                <div><dt>{{ t('opov.metric.unitsPieces') }}</dt><dd class="ops-mono" :class="{ 'is-empty': op.metrics.units === null }">{{ units(op.metrics.units) }}</dd></div>
                <div><dt>{{ t('opov.metric.adSpend') }}</dt><dd class="ops-mono" :class="{ 'is-empty': op.metrics.adSpend === null }" :title="yuanExact(op.metrics.adSpend)">{{ wan(op.metrics.adSpend) }}</dd></div>
              </dl>
              <p v-if="showSubtotal(op.metrics.sales, op.knownActuals.sales) || showSubtotal(op.metrics.netProfit, op.knownActuals.netProfit)" class="ops-owner__known" data-known-subtotal>
                <span v-if="showSubtotal(op.metrics.sales, op.knownActuals.sales)">{{ t('opov.monthly.knownSales') }} <strong class="ops-mono" :title="yuanExact(op.knownActuals.sales)">{{ wan(op.knownActuals.sales) }}</strong></span>
                <span v-if="showSubtotal(op.metrics.netProfit, op.knownActuals.netProfit)">{{ t('opov.monthly.knownNetProfit') }} <strong class="ops-mono" :class="{ 'is-neg': negative(op.knownActuals.netProfit) }" :title="yuanExact(op.knownActuals.netProfit)">{{ wan(op.knownActuals.netProfit) }}</strong></span>
              </p>
              <div v-if="!isSynthetic(op)" class="ops-owner__goals">
                <div class="ops-owner__goal">
                  <div class="ops-owner__goal-head">
                    <span>{{ t('opov.monthly.salesCompletion') }} <em :class="{ 'ops-mono': op.metrics.salesTarget !== null }" :title="yuanExact(op.metrics.salesTarget)">{{ t('opov.monthly.target') }} {{ operatorTargetWan(op, op.metrics.salesTarget, data.targetsStatus) }}</em></span>
                    <strong class="ops-mono" :class="{ 'is-empty': op.metrics.salesCompletionRate === null, 'is-neg': negative(op.metrics.salesCompletionRate) }">{{ percent(op.metrics.salesCompletionRate) }}</strong>
                  </div>
                  <div class="ops-progress ops-progress--mini" aria-hidden="true"><div v-if="progressWidth(op.metrics.salesCompletionRate) > 0" class="ops-progress__fill is-brand" :style="{ width: `${progressWidth(op.metrics.salesCompletionRate)}%` }" /></div>
                </div>
                <div class="ops-owner__goal">
                  <div class="ops-owner__goal-head">
                    <span>{{ t('opov.monthly.netProfitCompletion') }} <em :class="{ 'ops-mono': op.metrics.netProfitTarget !== null }" :title="yuanExact(op.metrics.netProfitTarget)">{{ t('opov.monthly.target') }} {{ operatorTargetWan(op, op.metrics.netProfitTarget, data.targetsStatus) }}</em></span>
                    <strong class="ops-mono" :class="{ 'is-empty': op.metrics.netProfitCompletionRate === null, 'is-neg': negative(op.metrics.netProfitCompletionRate) }">{{ percent(op.metrics.netProfitCompletionRate) }}</strong>
                  </div>
                  <div class="ops-progress ops-progress--mini" aria-hidden="true"><div v-if="progressWidth(op.metrics.netProfitCompletionRate) > 0" class="ops-progress__fill is-profit" :style="{ width: `${progressWidth(op.metrics.netProfitCompletionRate)}%` }" /></div>
                </div>
              </div>
            </li>
          </ul>
        </div>
      </div>
    </template>
  </section>
</template>
