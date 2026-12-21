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
  elapsedPacePct,
  ledSegments,
  marginTier,
  negative,
  operatorTargetWan,
  opsLocalText,
  overallTargetWan,
  percent,
  progressWidth,
  units,
  wan,
  yuanExact,
  type OpsDatePreset,
  type OpsMonthlyAnchor,
  type OpsMonthlyStatus,
} from './opsModel'
import { compareDecimals } from '../../goals/pgDecimal'

const props = defineProps<{
  anchor: OpsMonthlyAnchor
  preset?: OpsDatePreset
  status: OpsMonthlyStatus
  data: OpsMonthlyResponse | null
  errorText: string | null
}>()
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
const pace = computed(() => elapsedPacePct(props.data?.actualRange ?? null))
const independentTag = computed(() => props.anchor.independentOfPeriod || (props.preset !== undefined && props.preset !== 'thisMonth'))
const paceText = computed(() => (pace.value === null ? null : opsLocalText(`时间进度 ${pace.value}%`, `Elapsed ${pace.value}%`)))
const lagText = computed(() => opsLocalText('▾ 落后进度', '▾ Behind pace'))
const LED_INDICES = Array.from({ length: 20 }, (_, index) => index + 1)
const goalRows = computed(() => {
  const data = props.data
  if (data === null) return []
  const salesLag =
    pace.value !== null &&
    data.overall.salesCompletionRate !== null &&
    progressWidth(data.overall.salesCompletionRate) + 2 < pace.value
  return [
    {
      key: 'sales',
      label: t('opov.metric.sales'),
      actual: data.overall.sales,
      target: data.overall.salesTarget,
      rate: data.overall.salesCompletionRate,
      tone: salesLag ? 'warn' : 'brand',
      ledClass: salesLag ? 'on-warn' : 'on-brand',
      lit: ledSegments(data.overall.salesCompletionRate, 20),
    },
    {
      key: 'netProfit',
      label: t('opov.metric.netProfit'),
      actual: data.overall.netProfit,
      target: data.overall.netProfitTarget,
      rate: data.overall.netProfitCompletionRate,
      tone: 'profit',
      ledClass: 'on-steel',
      lit: ledSegments(data.overall.netProfitCompletionRate, 20),
    },
  ] as const
})

function rateChipText(rateText: string | null): string {
  const tier = marginTier(rateText)
  const formatted = percent(rateText)
  return tier.sign ? `${tier.sign} ${formatted}` : formatted
}

function isLagging(op: OpsOperator): boolean {
  if (isSynthetic(op) || pace.value === null) return false
  const width = progressWidth(op.metrics.salesCompletionRate)
  return op.metrics.salesCompletionRate !== null && width + 2 < pace.value
}

function assignedRank(operators: readonly OpsOperator[], index: number): number | null {
  const op = operators[index]
  if (!op || isSynthetic(op)) return null
  let rank = 0
  for (let i = 0; i <= index; i++) {
    if (!isSynthetic(operators[i]!)) rank++
  }
  return rank
}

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
const positive = (text: string | null): boolean => text !== null && compareDecimals(text, '0') > 0
</script>

<template>
  <section class="ops-panel ops-monthly" aria-labelledby="ops-monthly-title">
    <div class="ops-panel__head">
      <div class="ops-panel__head-l">
        <h2 id="ops-monthly-title" class="ops-panel__title"><span class="ops-panel__bar" aria-hidden="true" />{{ t('opov.monthly.title') }}</h2>
        <span class="ops-badge ops-badge--info ops-mono">{{ month }}</span>
        <span v-if="rangeText" class="ops-sub ops-mono">{{ t('opov.monthly.actualRange') }} {{ rangeText }}</span>
        <span v-if="comparisonText" class="ops-badge">{{ comparisonText }}</span>
        <span v-if="independentTag" class="ops-badge ops-badge--info">{{ t('opov.monthly.independent') }}</span>
      </div>
      <div class="ops-panel__head-l">
        <span v-if="data?.personnelStatus === 'missing'" class="ops-badge ops-badge--warn">{{ t('opov.monthly.personnel.missing') }}</span>
        <span v-else-if="data?.personnelStatus === 'partial'" class="ops-badge ops-badge--warn">{{ t('opov.monthly.personnel.partial') }}</span>
        <span v-if="data?.dataStatus === 'empty'" class="ops-badge">{{ t('opov.monthly.noActualRows') }}</span>
        <span v-else-if="incomplete" class="ops-badge ops-badge--warn">
          {{ missingDays > 0 ? t('opov.monthly.incompleteDays', { count: missingDays }) : t('opov.monthly.incomplete') }}
        </span>
        <span v-if="data?.targetsStatus === 'not_applicable'" class="ops-badge ops-badge--warn">{{ t('opov.monthly.targets.notApplicable') }}</span>
        <span v-else-if="data?.targetsStatus === 'not_configured'" class="ops-badge">{{ t('opov.monthly.targets.notConfigured') }}</span>
        <span v-else-if="data?.targetsStatus === 'partial'" class="ops-badge ops-badge--warn">{{ t('opov.monthly.targets.partial') }}</span>
        <span v-if="paceText" class="ops-sub ops-mono">{{ paceText }} · 万元</span>
        <RouterLink :to="{ name: 'performance-goals' }" class="ops-link">{{ t('opov.monthly.goalsLink') }} <span aria-hidden="true">↗</span></RouterLink>
      </div>
    </div>

    <div v-if="status === 'loading' || status === 'idle'" class="ops-skel ops-skel--monthly" :aria-label="t('opov.state.loading')">
      <div class="ops-skel__top"><span class="ops-skel__pill">{{ t('opov.state.loading') }}</span></div>
      <div v-for="idx in 2" :key="`led-${idx}`" class="ops-skel-bar ops-skel-bar--led" />
      <div v-for="idx in 3" :key="`op-${idx}`" class="ops-skel-bar ops-skel-bar--owner" />
    </div>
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
        <div class="ops-monthly__overall" data-monthly="overall">
          <div class="ops-card__head"><strong>{{ t('opov.monthly.overall') }}</strong><span class="ops-unit">万元</span></div>
          <div v-for="row in goalRows" :key="row.key" class="ops-led-card">
            <div class="ops-led-top">
              <span class="ops-goal__name">{{ row.label }}</span>
              <span class="ops-mono ops-led-fig" :class="`is-${row.tone}`">
                <strong :class="{ 'is-empty': row.actual === null, 'is-neg': negative(row.actual), 'is-pos': positive(row.actual) }" :title="yuanExact(row.actual)">{{ wan(row.actual) }}</strong>
                /
                <span :class="{ 'is-muted': row.target === null }" :title="yuanExact(row.target)">{{ overallTargetWan(row.target, data.targetsStatus) }}</span>
                ({{ percent(row.rate) }})
              </span>
            </div>
            <div class="ops-led-segments" aria-hidden="true">
              <span v-for="seg in LED_INDICES" :key="seg" class="ops-led-seg" :class="seg <= row.lit ? row.ledClass : undefined" />
              <span v-if="pace !== null" class="ops-pace-marker" :style="{ left: `${pace}%` }" />
            </div>
            <div v-if="paceText && row.target !== null" class="ops-pace-note ops-mono"><span>0%</span><span>{{ paceText }}</span><span>100%</span></div>
          </div>
          <dl class="ops-mini">
            <div><dt>{{ t('opov.metric.netProfitRate') }}</dt><dd class="ops-mono" :class="{ 'is-neg': negative(overall.netProfitRate) }">{{ rateChipText(overall.netProfitRate) }}</dd></div>
            <div><dt>{{ t('opov.metric.unitsPieces') }}</dt><dd class="ops-mono">{{ units(overall.units) }}</dd></div>
            <div><dt>{{ t('opov.metric.adSpend') }}</dt><dd class="ops-mono" :title="yuanExact(overall.adSpend)">{{ wan(overall.adSpend) }}</dd></div>
            <div><dt>TACOS</dt><dd class="ops-mono">{{ percent(overall.tacos) }}</dd></div>
          </dl>
        </div>

        <div class="ops-monthly__team">
          <div class="ops-card__head"><strong>{{ t('opov.monthly.personal') }}</strong><span class="ops-unit ops-mono">{{ month }} · 万元 · {{ t('opov.monthly.count', { count: data.operators.length }) }}</span></div>
          <p v-if="data.operators.length === 0" class="ops-frame"><span class="ops-badge">{{ t('opov.monthly.noOperators') }}</span></p>
          <ul v-else class="ops-owners">
            <li v-for="(op, idx) in data.operators" :key="op.id" class="ops-owner"
              :class="{ 'is-ambiguous': op.assignmentStatus === 'ambiguous', 'is-synthetic': isSynthetic(op), 'is-lag': isLagging(op) }"
              :data-operator-id="op.id">
              <template v-if="isSynthetic(op)">
                <div class="ops-owner__strip">
                  <div class="ops-owner__who-row">
                    <span class="ops-owner__name" :title="operatorName(op)">{{ operatorName(op) }}</span>
                    <span v-if="showId(op)" class="ops-owner__id ops-mono" :title="op.id">{{ op.id }}</span>
                    <span v-if="op.assignmentStatus === 'unassigned'" class="ops-badge ops-badge--warn">{{ t('opov.monthly.unassigned') }}</span>
                    <span v-else-if="op.assignmentStatus === 'ambiguous'" class="ops-badge ops-badge--danger">{{ t('opov.monthly.ambiguous') }}</span>
                    <span v-if="actualStateText(op)" class="ops-badge">{{ actualStateText(op) }}</span>
                    <span v-if="op.hasMonthlyTarget && !op.targetScopeMatches" class="ops-badge">{{ t('opov.monthly.scopeMismatch') }}</span>
                  </div>
                  <div class="ops-owner__strip-nums ops-mono">
                    <span>{{ t('opov.monthly.shortSales') }} <strong :class="{ 'is-empty': op.metrics.sales === null }" :title="yuanExact(op.metrics.sales)">{{ wan(op.metrics.sales) }}</strong></span>
                    <span>{{ t('opov.monthly.shortProfit') }} <strong class="is-profit" :class="{ 'is-empty': op.metrics.netProfit === null, 'is-neg': negative(op.metrics.netProfit), 'is-pos': positive(op.metrics.netProfit) }" :title="yuanExact(op.metrics.netProfit)">{{ wan(op.metrics.netProfit) }}</strong></span>
                    <span>{{ t('opov.metric.netProfitRate') }} <strong :class="{ 'is-empty': op.metrics.netProfitRate === null, 'is-neg': negative(op.metrics.netProfitRate) }">{{ rateChipText(op.metrics.netProfitRate) }}</strong></span>
                    <span :class="{ 'is-empty': op.metrics.tacos === null }">TACOS {{ percent(op.metrics.tacos) }}</span>
                    <span :class="{ 'is-empty': op.metrics.units === null }">{{ units(op.metrics.units) }}{{ op.metrics.units === null ? '' : t('opov.unit.pieces') }}</span>
                    <span :class="{ 'is-empty': op.metrics.adSpend === null }" :title="yuanExact(op.metrics.adSpend)">{{ t('opov.monthly.shortAd') }} {{ wan(op.metrics.adSpend) }}</span>
                  </div>
                </div>
                <p v-if="showSubtotal(op.metrics.sales, op.knownActuals.sales) || showSubtotal(op.metrics.netProfit, op.knownActuals.netProfit)" class="ops-owner__known" data-known-subtotal>
                  <span v-if="showSubtotal(op.metrics.sales, op.knownActuals.sales)">{{ t('opov.monthly.knownSales') }} <strong class="ops-mono" :title="yuanExact(op.knownActuals.sales)">{{ wan(op.knownActuals.sales) }}</strong></span>
                  <span v-if="showSubtotal(op.metrics.netProfit, op.knownActuals.netProfit)">{{ t('opov.monthly.knownNetProfit') }} <strong class="ops-mono" :class="{ 'is-neg': negative(op.knownActuals.netProfit) }" :title="yuanExact(op.knownActuals.netProfit)">{{ wan(op.knownActuals.netProfit) }}</strong></span>
                </p>
              </template>
              <template v-else>
                <div class="ops-owner__top">
                  <div class="ops-owner__who-row">
                    <span v-if="assignedRank(data.operators, idx) !== null" class="ops-owner__rank ops-mono">#{{ assignedRank(data.operators, idx) }}</span>
                    <span class="ops-owner__name" :title="operatorName(op)">{{ operatorName(op) }}</span>
                    <span v-if="showId(op)" class="ops-owner__id ops-mono" :title="op.id">{{ op.id }}</span>
                    <span v-if="isLagging(op)" class="ops-owner__lag">{{ lagText }}</span>
                  </div>
                  <span class="ops-owner__margin ops-mono" :class="[`is-${marginTier(op.metrics.netProfitRate).tier}`, { 'is-empty': op.metrics.netProfitRate === null, 'is-neg': negative(op.metrics.netProfitRate) }]">
                    {{ t('opov.metric.netProfitRate') }} {{ rateChipText(op.metrics.netProfitRate) }}
                  </span>
                </div>
                <div v-if="op.assignmentStatus === 'unassigned' || op.assignmentStatus === 'ambiguous' || actualStateText(op) || (op.assignmentStatus === 'assigned' && !op.hasMonthlyTarget) || (op.hasMonthlyTarget && !op.targetScopeMatches)" class="ops-owner__tags">
                  <span v-if="op.assignmentStatus === 'unassigned'" class="ops-badge ops-badge--warn">{{ t('opov.monthly.unassigned') }}</span>
                  <span v-else-if="op.assignmentStatus === 'ambiguous'" class="ops-badge ops-badge--danger">{{ t('opov.monthly.ambiguous') }}</span>
                  <span v-if="actualStateText(op)" class="ops-badge">{{ actualStateText(op) }}</span>
                  <span v-if="op.assignmentStatus === 'assigned' && !op.hasMonthlyTarget" class="ops-badge">{{ t('opov.monthly.noTarget') }}</span>
                  <span v-else-if="op.hasMonthlyTarget && !op.targetScopeMatches" class="ops-badge">{{ t('opov.monthly.scopeMismatch') }}</span>
                </div>
                <div class="ops-owner__bar-row">
                  <span class="ops-owner__lbl">{{ t('opov.monthly.shortSales') }}</span>
                  <div class="ops-owner__meter">
                    <div class="ops-owner__nums ops-mono">
                      <strong :class="{ 'is-empty': op.metrics.sales === null }" :title="yuanExact(op.metrics.sales)">{{ wan(op.metrics.sales) }}</strong>/<span :class="{ 'is-muted': op.metrics.salesTarget === null }" :title="yuanExact(op.metrics.salesTarget)">{{ operatorTargetWan(op, op.metrics.salesTarget, data.targetsStatus) }}</span>
                    </div>
                    <div class="ops-progress ops-progress--mini" aria-hidden="true">
                      <div class="ops-progress__clip">
                        <div v-if="progressWidth(op.metrics.salesCompletionRate) > 0" class="ops-progress__fill" :class="isLagging(op) ? 'is-warn' : 'is-brand'" :style="{ width: `${progressWidth(op.metrics.salesCompletionRate)}%` }" />
                      </div>
                      <span v-if="pace !== null" class="ops-progress__tick" :style="{ left: `${pace}%` }" />
                    </div>
                  </div>
                  <strong class="ops-owner__pct ops-mono" :class="{ 'is-empty': op.metrics.salesCompletionRate === null, 'is-neg': negative(op.metrics.salesCompletionRate), 'is-warn': isLagging(op) }">{{ percent(op.metrics.salesCompletionRate) }}</strong>
                </div>
                <div class="ops-owner__bar-row">
                  <span class="ops-owner__lbl">{{ t('opov.monthly.shortProfit') }}</span>
                  <div class="ops-owner__meter">
                    <div class="ops-owner__nums ops-mono">
                      <strong class="is-profit" :class="{ 'is-empty': op.metrics.netProfit === null, 'is-neg': negative(op.metrics.netProfit), 'is-pos': positive(op.metrics.netProfit) }" :title="yuanExact(op.metrics.netProfit)">{{ wan(op.metrics.netProfit) }}</strong>/<span :class="{ 'is-muted': op.metrics.netProfitTarget === null }" :title="yuanExact(op.metrics.netProfitTarget)">{{ operatorTargetWan(op, op.metrics.netProfitTarget, data.targetsStatus) }}</span>
                    </div>
                    <div class="ops-progress ops-progress--mini" aria-hidden="true">
                      <div class="ops-progress__clip">
                        <div v-if="progressWidth(op.metrics.netProfitCompletionRate) > 0" class="ops-progress__fill is-profit" :style="{ width: `${progressWidth(op.metrics.netProfitCompletionRate)}%` }" />
                      </div>
                      <span v-if="pace !== null" class="ops-progress__tick" :style="{ left: `${pace}%` }" />
                    </div>
                  </div>
                  <strong class="ops-owner__pct ops-mono" :class="{ 'is-empty': op.metrics.netProfitCompletionRate === null, 'is-neg': negative(op.metrics.netProfitCompletionRate) }">{{ percent(op.metrics.netProfitCompletionRate) }}</strong>
                </div>
                <p v-if="showSubtotal(op.metrics.sales, op.knownActuals.sales) || showSubtotal(op.metrics.netProfit, op.knownActuals.netProfit)" class="ops-owner__known" data-known-subtotal>
                  <span v-if="showSubtotal(op.metrics.sales, op.knownActuals.sales)">{{ t('opov.monthly.knownSales') }} <strong class="ops-mono" :title="yuanExact(op.knownActuals.sales)">{{ wan(op.knownActuals.sales) }}</strong></span>
                  <span v-if="showSubtotal(op.metrics.netProfit, op.knownActuals.netProfit)">{{ t('opov.monthly.knownNetProfit') }} <strong class="ops-mono" :class="{ 'is-neg': negative(op.knownActuals.netProfit) }" :title="yuanExact(op.knownActuals.netProfit)">{{ wan(op.knownActuals.netProfit) }}</strong></span>
                </p>
                <div class="ops-owner__foot ops-mono">
                  <span :class="{ 'is-empty': op.metrics.tacos === null }">TACOS {{ percent(op.metrics.tacos) }}</span>
                  <span :class="{ 'is-empty': op.metrics.units === null }">{{ units(op.metrics.units) }}{{ op.metrics.units === null ? '' : t('opov.unit.pieces') }}</span>
                  <span :class="{ 'is-empty': op.metrics.adSpend === null }" :title="yuanExact(op.metrics.adSpend)">{{ t('opov.monthly.shortAd') }} {{ wan(op.metrics.adSpend) }}</span>
                </div>
              </template>
            </li>
          </ul>
        </div>
      </div>
    </template>
  </section>
</template>
