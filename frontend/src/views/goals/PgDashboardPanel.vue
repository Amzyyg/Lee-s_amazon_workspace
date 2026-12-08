<script setup lang="ts">
// Performance Dashboard tab (业绩看板): period [本月 | 本季度 | 全年] + stepper, time-pace strip,
// 3 KPI cards in 万 with exact ¥ tooltips, 220px ECharts + table monthly breakdown, and sortable operator leaderboard.
import { computed, ref, watch } from 'vue'
import { fetchPgOverview } from '../../api/performanceGoals'
import EChart from '../../components/metrics/EChart.vue'
import DataState from '../../components/state/DataState.vue'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import type {
  PgContext,
  PgMetric,
  PgOperatorRow,
  PgOverviewQuery,
  PgPaceState,
  PgPeriodMode,
  PgQuarter,
} from '../../types/performanceGoals'
import PgOperatorListingsDrawer from './PgOperatorListingsDrawer.vue'
import { monthBreakdownChartOption } from './pgCharts'
import { barWidth, formatMoneyExact, formatPercent, formatWanSmart, groupDigits, isNegativeDecimal } from './pgDecimal'
import {
  ALL_MONTHS,
  QUARTERS,
  monthsOfQuarter,
  nextSortState,
  quarterOfMonth,
  sortLeaderboardRows,
  splitOverviewOperators,
  stepPeriod,
  yearOptions,
  type LeaderboardSortKey,
  type SortState,
} from './pgModel'

const props = defineProps<{ context: PgContext; version: number }>()
const emit = defineEmits<{ goSheet: [] }>()

const mode = ref<PgPeriodMode>('quarter')
const year = ref<number>(props.context.defaultYear)
const quarter = ref<PgQuarter>(props.context.defaultQuarter)
const month = ref<number>(props.context.defaultMonth)
const metric = ref<'sales' | 'profit'>('sales')
const sort = ref<SortState<LeaderboardSortKey>>({ key: 'salesActual', dir: 'desc' })

const drawerOpen = ref(false)
const selectedOperator = ref<string | null>(null)
const selectedDisplayName = ref('')

const years = computed(() => yearOptions(props.context, year.value))

const periodQuery = computed<PgOverviewQuery>(() => {
  if (mode.value === 'month') {
    return { mode: 'month', year: year.value, month: month.value }
  }
  if (mode.value === 'quarter') {
    return { mode: 'quarter', year: year.value, quarter: quarter.value }
  }
  return { mode: 'year', year: year.value }
})

const req = useRequest(fetchPgOverview)
const overview = computed(() => req.data.value)

watch(
  periodQuery,
  (q) => {
    void req.run(q)
  },
  { immediate: true },
)

watch(
  () => props.version,
  () => {
    void req.run(periodQuery.value)
  },
)

function onModeChange(next: unknown): void {
  if (next !== 'month' && next !== 'quarter' && next !== 'year') return
  if (next === mode.value) return
  if (next === 'quarter' && mode.value === 'month') {
    quarter.value = quarterOfMonth(month.value)
  } else if (next === 'month' && mode.value === 'quarter') {
    if (quarterOfMonth(month.value) !== quarter.value) {
      month.value =
        year.value === props.context.defaultYear && quarter.value === props.context.defaultQuarter
          ? props.context.defaultMonth
          : monthsOfQuarter(quarter.value)[0]
    }
  }
  mode.value = next
}

const prevStep = computed(() =>
  stepPeriod(
    { mode: mode.value, year: year.value, quarter: quarter.value, month: month.value },
    -1,
    props.context.minYear,
    props.context.maxYear,
  ),
)

const nextStep = computed(() =>
  stepPeriod(
    { mode: mode.value, year: year.value, quarter: quarter.value, month: month.value },
    1,
    props.context.minYear,
    props.context.maxYear,
  ),
)

function applyStep(delta: -1 | 1): void {
  const target = delta < 0 ? prevStep.value : nextStep.value
  if (!target) return
  year.value = target.year
  quarter.value = target.quarter
  month.value = target.month
}

const periodLabel = computed(() => {
  if (mode.value === 'month') return t('pg.dash.periodMonth', { year: year.value, month: month.value })
  if (mode.value === 'quarter') return t('pg.dash.periodQuarter', { year: year.value, quarter: quarter.value })
  return t('pg.dash.periodYear', { year: year.value })
})

const PACE_KEYS: Record<
  PgPaceState,
  | 'pg.dash.pace.ahead'
  | 'pg.dash.pace.onTrack'
  | 'pg.dash.pace.completed'
  | 'pg.dash.pace.behind'
  | 'pg.dash.pace.notStarted'
  | 'pg.dash.pace.noTarget'
> = {
  ahead: 'pg.dash.pace.ahead',
  onTrack: 'pg.dash.pace.onTrack',
  completed: 'pg.dash.pace.completed',
  behind: 'pg.dash.pace.behind',
  notStarted: 'pg.dash.pace.notStarted',
  noTarget: 'pg.dash.pace.noTarget',
}

function paceLabel(state: PgPaceState): string {
  return t(PACE_KEYS[state])
}

function exactTip(yuan: string | null): string | undefined {
  return formatMoneyExact(yuan) || undefined
}

function metricActualText(m: PgMetric): string {
  if (m.actual !== null) return formatWanSmart(m.actual)
  if (m.actualState === 'notStarted') return t('pg.dash.actualState.notStarted')
  if (m.actualState === 'partialCoverage') return t('pg.dash.actualState.partialCoverage')
  return t('pg.dash.actualState.unknown')
}

function metricTargetText(m: PgMetric): string {
  if (m.targetState === 'conflict') return t('pg.dash.targetState.conflict')
  if (m.target === null) return t('pg.dash.targetState.unset')
  return formatWanSmart(m.target)
}

function metricDailyReq(m: PgMetric, fallback: string | null): string | null {
  return m.dailyRequired ?? fallback
}

const chartOption = computed(() => monthBreakdownChartOption(overview.value?.months ?? [], metric.value))

const splitOps = computed(() => splitOverviewOperators(overview.value?.operators ?? []))
const sortedRegularRows = computed(() => sortLeaderboardRows(splitOps.value.regular, sort.value))
const unassignedRow = computed(() => splitOps.value.unassigned)
const totalListings = computed(() => (overview.value?.operators ?? []).reduce((sum, r) => sum + r.listingCount, 0))
const isLeaderboardEmpty = computed(
  () => sortedRegularRows.value.length === 0 && unassignedRow.value === null,
)

function toggleSort(key: LeaderboardSortKey): void {
  sort.value = nextSortState(sort.value, key)
}

function ariaSort(key: LeaderboardSortKey): 'ascending' | 'descending' | 'none' {
  if (sort.value.key !== key) return 'none'
  return sort.value.dir === 'asc' ? 'ascending' : 'descending'
}

function sortArrow(key: LeaderboardSortKey): string {
  if (sort.value.key !== key) return '↕'
  return sort.value.dir === 'asc' ? '↑' : '↓'
}

function openDrawer(row: PgOperatorRow): void {
  selectedOperator.value = row.operator
  selectedDisplayName.value = row.isUnassigned ? row.displayName || t('pg.dash.unassigned') : row.displayName
  drawerOpen.value = true
}
</script>

<template>
  <div class="pg-panel">
    <div class="pg-bar">
      <div class="pg-bar__left">
        <el-radio-group :model-value="mode" :aria-label="t('pg.title')" @update:model-value="onModeChange">
          <el-radio-button value="month">{{ t('pg.dash.mode.month') }}</el-radio-button>
          <el-radio-button value="quarter">{{ t('pg.dash.mode.quarter') }}</el-radio-button>
          <el-radio-button value="year">{{ t('pg.dash.mode.year') }}</el-radio-button>
        </el-radio-group>

        <div class="pg-stepper">
          <button
            type="button"
            class="pg-step-btn"
            :disabled="!prevStep"
            :aria-label="t('pg.prevPeriod')"
            :title="t('pg.prevPeriod')"
            @click="applyStep(-1)"
          >
            ‹
          </button>
          <span class="pg-step-label">{{ periodLabel }}</span>
          <button
            type="button"
            class="pg-step-btn"
            :disabled="!nextStep"
            :aria-label="t('pg.nextPeriod')"
            :title="t('pg.nextPeriod')"
            @click="applyStep(1)"
          >
            ›
          </button>
        </div>

        <el-select v-model="year" class="pg-select-yr" :aria-label="t('pg.year')">
          <el-option v-for="y in years" :key="y" :value="y" :label="String(y)" />
        </el-select>

        <el-select v-if="mode === 'quarter'" v-model="quarter" class="pg-select-sub" :aria-label="t('pg.quarter')">
          <el-option v-for="q in QUARTERS" :key="q" :value="q" :label="`Q${q}`" />
        </el-select>

        <el-select v-else-if="mode === 'month'" v-model="month" class="pg-select-sub" :aria-label="t('pg.month')">
          <el-option v-for="m in ALL_MONTHS" :key="m" :value="m" :label="t('pg.monthN', { month: m })" />
        </el-select>
      </div>

      <div class="pg-bar__right">
        <el-popover
          v-if="overview && overview.warnings.length > 0"
          placement="bottom-end"
          :width="360"
          trigger="click"
        >
          <template #reference>
            <button type="button" class="pg-chip pg-chip--warn pg-chip--btn">
              {{ t('pg.dash.warningsPill', { count: overview.warnings.length }) }}
            </button>
          </template>
          <ul class="pg-warn-list">
            <li v-for="(w, idx) in overview.warnings" :key="idx">{{ w }}</li>
          </ul>
        </el-popover>

        <el-radio-group v-if="mode !== 'month'" v-model="metric" :aria-label="t('pg.dash.monthSection')">
          <el-radio-button value="sales">{{ t('pg.sales') }}</el-radio-button>
          <el-radio-button value="profit">{{ t('pg.profit') }}</el-radio-button>
        </el-radio-group>

        <span class="pg-chip">{{ t('pg.unitWan') }}</span>
      </div>
    </div>

    <DataState
      :phase="req.phase.value"
      :error="req.error.value"
      :has-data="overview !== null"
      :is-empty="false"
      :skeleton-rows="6"
      @retry="req.retry"
    >
      <template v-if="overview">
        <div class="pg-pace-strip">
          <div class="pg-pace-strip__left">
            <span>{{ t('pg.dash.timeProgress') }}</span>
            <strong class="pg-mono">{{ formatPercent(overview.period.timeProgressRate) }}</strong>
            <span class="pg-time-meter" aria-hidden="true">
              <span
                class="pg-time-meter__fill"
                :style="{ width: `${barWidth(overview.period.timeProgressRate)}%` }"
              />
            </span>
            <span class="pg-muted pg-mono">
              {{ t('pg.dash.daysElapsed', { elapsed: overview.period.elapsedDays, total: overview.period.totalDays }) }}
            </span>
            <span class="pg-muted pg-mono">
              · {{ t('pg.dash.daysRemaining', { days: overview.period.remainingDays }) }}
            </span>
            <span v-if="overview.period.actualTo ?? overview.period.lastElapsedDay" class="pg-muted pg-mono">
              · {{ t('pg.dash.cutoff', { date: overview.period.actualTo ?? overview.period.lastElapsedDay }) }}
            </span>
          </div>

          <div class="pg-pace-strip__right">
            <span
              v-if="overview.team.sales.paceState"
              class="pg-chip"
              :class="`pg-pace--${overview.team.sales.paceState}`"
            >
              {{ t('pg.dash.paceSales') }} · {{ paceLabel(overview.team.sales.paceState) }}
            </span>
            <span
              v-if="overview.team.profit.paceState"
              class="pg-chip"
              :class="`pg-pace--${overview.team.profit.paceState}`"
            >
              {{ t('pg.dash.paceProfit') }} · {{ paceLabel(overview.team.profit.paceState) }}
            </span>
          </div>
        </div>

        <div class="pg-kpi-grid">
          <!-- Sales KPI -->
          <div class="pg-kpi-card">
            <div class="pg-kpi-card__top">
              <span class="pg-kpi-card__title">{{ t('pg.sales') }}</span>
              <span
                v-if="overview.team.sales.targetState === 'partial'"
                class="pg-badge pg-badge--warn"
              >
                {{ t('pg.dash.targetState.partial') }}
              </span>
              <span
                v-else-if="overview.team.sales.targetState === 'conflict'"
                class="pg-badge pg-badge--danger"
              >
                {{ t('pg.dash.targetState.conflict') }}
              </span>
            </div>

            <div class="pg-kpi-card__main">
              <span
                class="pg-kpi-card__actual"
                :class="{ 'pg-neg': isNegativeDecimal(overview.team.sales.actual) }"
                :title="exactTip(overview.team.sales.actual)"
              >
                {{ metricActualText(overview.team.sales) }}
              </span>
              <span class="pg-kpi-card__rate">{{ formatPercent(overview.team.sales.completionRate) }}</span>
            </div>

            <div class="pg-prog" aria-hidden="true">
              <div class="pg-prog__clip">
                <div
                  class="pg-prog__fill"
                  :class="{
                    'is-complete': overview.team.sales.paceState === 'completed',
                    'is-behind': overview.team.sales.paceState === 'behind',
                  }"
                  :style="{ width: `${barWidth(overview.team.sales.completionRate)}%` }"
                />
              </div>
              <span
                v-if="overview.period.timeProgressRate !== null"
                class="pg-prog__tick"
                :style="{ left: `${barWidth(overview.period.timeProgressRate)}%` }"
              />
            </div>

            <div class="pg-kpi-card__meta">
              <span :title="exactTip(overview.team.sales.target)">
                {{ t('pg.target') }} {{ metricTargetText(overview.team.sales) }}
              </span>
              <span
                v-if="metricDailyReq(overview.team.sales, overview.team.dailyRequiredSales) !== null"
                :title="exactTip(metricDailyReq(overview.team.sales, overview.team.dailyRequiredSales))"
              >
                {{
                  t('pg.dash.dailyRequired', {
                    amount: formatWanSmart(metricDailyReq(overview.team.sales, overview.team.dailyRequiredSales)),
                  })
                }}
              </span>
              <span
                v-else-if="overview.team.sales.actual === null && overview.team.sales.knownActual !== null"
                :title="exactTip(overview.team.sales.knownActual)"
              >
                {{ t('pg.dash.knownSubtotal', { amount: formatWanSmart(overview.team.sales.knownActual) }) }}
              </span>
            </div>
          </div>

          <!-- Net Profit KPI -->
          <div class="pg-kpi-card">
            <div class="pg-kpi-card__top">
              <span class="pg-kpi-card__title">{{ t('pg.profit') }}</span>
              <span
                v-if="overview.team.profit.targetState === 'partial'"
                class="pg-badge pg-badge--warn"
              >
                {{ t('pg.dash.targetState.partial') }}
              </span>
              <span
                v-else-if="overview.team.profit.targetState === 'conflict'"
                class="pg-badge pg-badge--danger"
              >
                {{ t('pg.dash.targetState.conflict') }}
              </span>
            </div>

            <div class="pg-kpi-card__main">
              <span
                class="pg-kpi-card__actual"
                :class="{ 'pg-neg': isNegativeDecimal(overview.team.profit.actual) }"
                :title="exactTip(overview.team.profit.actual)"
              >
                {{ metricActualText(overview.team.profit) }}
              </span>
              <span class="pg-kpi-card__rate">{{ formatPercent(overview.team.profit.completionRate) }}</span>
            </div>

            <div class="pg-prog" aria-hidden="true">
              <div class="pg-prog__clip">
                <div
                  class="pg-prog__fill"
                  :class="{
                    'is-complete': overview.team.profit.paceState === 'completed',
                    'is-behind': overview.team.profit.paceState === 'behind',
                  }"
                  :style="{ width: `${barWidth(overview.team.profit.completionRate)}%` }"
                />
              </div>
              <span
                v-if="overview.period.timeProgressRate !== null"
                class="pg-prog__tick"
                :style="{ left: `${barWidth(overview.period.timeProgressRate)}%` }"
              />
            </div>

            <div class="pg-kpi-card__meta">
              <span :title="exactTip(overview.team.profit.target)">
                {{ t('pg.target') }} {{ metricTargetText(overview.team.profit) }}
              </span>
              <span
                v-if="metricDailyReq(overview.team.profit, overview.team.dailyRequiredProfit) !== null"
                :title="exactTip(metricDailyReq(overview.team.profit, overview.team.dailyRequiredProfit))"
              >
                {{
                  t('pg.dash.dailyRequired', {
                    amount: formatWanSmart(metricDailyReq(overview.team.profit, overview.team.dailyRequiredProfit)),
                  })
                }}
              </span>
              <span
                v-else-if="overview.team.profit.actual === null && overview.team.profit.knownActual !== null"
                :title="exactTip(overview.team.profit.knownActual)"
              >
                {{ t('pg.dash.knownSubtotal', { amount: formatWanSmart(overview.team.profit.knownActual) }) }}
              </span>
            </div>
          </div>

          <!-- Net Profit Margin KPI -->
          <div class="pg-kpi-card">
            <div class="pg-kpi-card__top">
              <span class="pg-kpi-card__title">{{ t('pg.margin') }}</span>
            </div>

            <div class="pg-kpi-card__main">
              <span
                class="pg-kpi-card__actual"
                :class="{ 'pg-neg': isNegativeDecimal(overview.team.netProfitRate) }"
              >
                {{ formatPercent(overview.team.netProfitRate) }}
              </span>
            </div>

            <div class="pg-prog" aria-hidden="true">
              <div class="pg-prog__clip">
                <div
                  class="pg-prog__fill"
                  :style="{ width: `${barWidth(overview.team.netProfitRate)}%` }"
                />
              </div>
            </div>

            <div class="pg-kpi-card__meta">
              <span>
                {{
                  overview.team.targetProfitRate !== null
                    ? t('pg.dash.targetMargin', { rate: formatPercent(overview.team.targetProfitRate) })
                    : t('pg.dash.targetState.unset')
                }}
              </span>
            </div>
          </div>
        </div>

        <!-- Monthly Breakdown (Quarter & Year modes) -->
        <section
          v-if="overview.period.mode !== 'month' && overview.months.length > 0"
          class="pg-card"
        >
          <div class="pg-section-head">
            <h2 class="pg-h2">
              {{ t('pg.dash.monthSection') }} · {{ metric === 'sales' ? t('pg.sales') : t('pg.profit') }}
            </h2>
          </div>

          <div class="pg-breakdown">
            <EChart :option="chartOption" height="220px" :label="t('pg.dash.chartLabel')" />

            <div class="pg-scroll">
              <table class="pg-grid pg-grid--plain">
                <thead>
                  <tr>
                    <th>{{ t('pg.month') }}</th>
                    <th class="pg-num">{{ t('pg.dash.monthTargetWan') }}</th>
                    <th class="pg-num">{{ t('pg.dash.monthActualWan') }}</th>
                    <th class="pg-num">{{ t('pg.completion') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="mRow in overview.months" :key="mRow.month">
                    <td>{{ t('pg.monthN', { month: mRow.month }) }}</td>
                    <td
                      class="pg-num"
                      :title="exactTip((metric === 'sales' ? mRow.sales : mRow.profit).target)"
                    >
                      {{ metricTargetText(metric === 'sales' ? mRow.sales : mRow.profit) }}
                    </td>
                    <td
                      class="pg-num"
                      :class="{ 'pg-neg': isNegativeDecimal((metric === 'sales' ? mRow.sales : mRow.profit).actual) }"
                      :title="exactTip((metric === 'sales' ? mRow.sales : mRow.profit).actual)"
                    >
                      {{ metricActualText(metric === 'sales' ? mRow.sales : mRow.profit) }}
                    </td>
                    <td class="pg-num">
                      {{ formatPercent((metric === 'sales' ? mRow.sales : mRow.profit).completionRate) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <!-- Operator Leaderboard -->
        <section class="pg-table-panel">
          <div class="pg-table-panel__head">
            <h2 class="pg-h2">{{ t('pg.dash.leaderboardTitle') }}</h2>
            <span class="pg-muted">{{ t('pg.dash.drillHint') }}</span>
          </div>

          <el-empty v-if="isLeaderboardEmpty" :description="t('pg.dash.emptyTitle')" :image-size="44">
            <el-button type="primary" @click="emit('goSheet')">{{ t('pg.dash.goSheet') }}</el-button>
          </el-empty>

          <div v-else class="pg-scroll">
            <table class="pg-grid pg-grid--plain">
              <thead>
                <tr>
                  <th class="pg-sticky-left">{{ t('pg.operator') }}</th>
                  <th class="pg-num" :aria-sort="ariaSort('salesActual')">
                    <button type="button" class="pg-sort-btn" @click="toggleSort('salesActual')">
                      <span>{{ t('pg.sales') }}·{{ t('pg.dash.monthActualWan') }}</span>
                      <span class="pg-sort-arrow" :class="{ 'is-active': sort.key === 'salesActual' }">{{ sortArrow('salesActual') }}</span>
                    </button>
                  </th>
                  <th class="pg-num" :aria-sort="ariaSort('salesTarget')">
                    <button type="button" class="pg-sort-btn" @click="toggleSort('salesTarget')">
                      <span>{{ t('pg.sales') }}·{{ t('pg.dash.monthTargetWan') }}</span>
                      <span class="pg-sort-arrow" :class="{ 'is-active': sort.key === 'salesTarget' }">{{ sortArrow('salesTarget') }}</span>
                    </button>
                  </th>
                  <th class="pg-num" :aria-sort="ariaSort('salesCompletion')">
                    <button type="button" class="pg-sort-btn" @click="toggleSort('salesCompletion')">
                      <span>{{ t('pg.sales') }}{{ t('pg.completion') }}</span>
                      <span class="pg-sort-arrow" :class="{ 'is-active': sort.key === 'salesCompletion' }">{{ sortArrow('salesCompletion') }}</span>
                    </button>
                  </th>
                  <th class="pg-num" :aria-sort="ariaSort('profitActual')">
                    <button type="button" class="pg-sort-btn" @click="toggleSort('profitActual')">
                      <span>{{ t('pg.profit') }}·{{ t('pg.dash.monthActualWan') }}</span>
                      <span class="pg-sort-arrow" :class="{ 'is-active': sort.key === 'profitActual' }">{{ sortArrow('profitActual') }}</span>
                    </button>
                  </th>
                  <th class="pg-num" :aria-sort="ariaSort('profitTarget')">
                    <button type="button" class="pg-sort-btn" @click="toggleSort('profitTarget')">
                      <span>{{ t('pg.profit') }}·{{ t('pg.dash.monthTargetWan') }}</span>
                      <span class="pg-sort-arrow" :class="{ 'is-active': sort.key === 'profitTarget' }">{{ sortArrow('profitTarget') }}</span>
                    </button>
                  </th>
                  <th class="pg-num" :aria-sort="ariaSort('profitCompletion')">
                    <button type="button" class="pg-sort-btn" @click="toggleSort('profitCompletion')">
                      <span>{{ t('pg.profit') }}{{ t('pg.completion') }}</span>
                      <span class="pg-sort-arrow" :class="{ 'is-active': sort.key === 'profitCompletion' }">{{ sortArrow('profitCompletion') }}</span>
                    </button>
                  </th>
                  <th class="pg-num" :aria-sort="ariaSort('margin')">
                    <button type="button" class="pg-sort-btn" @click="toggleSort('margin')">
                      <span>{{ t('pg.margin') }}</span>
                      <span class="pg-sort-arrow" :class="{ 'is-active': sort.key === 'margin' }">{{ sortArrow('margin') }}</span>
                    </button>
                  </th>
                  <th class="pg-num" :aria-sort="ariaSort('listings')">
                    <button type="button" class="pg-sort-btn" @click="toggleSort('listings')">
                      <span>{{ t('pg.listings') }}</span>
                      <span class="pg-sort-arrow" :class="{ 'is-active': sort.key === 'listings' }">{{ sortArrow('listings') }}</span>
                    </button>
                  </th>
                </tr>
              </thead>

              <tbody>
                <tr
                  v-for="row in sortedRegularRows"
                  :key="row.operator"
                  class="pg-click-row"
                  tabindex="0"
                  role="button"
                  @click="openDrawer(row)"
                  @keydown.enter.prevent="openDrawer(row)"
                  @keydown.space.prevent="openDrawer(row)"
                >
                  <th scope="row" class="pg-sticky-left">
                    <span class="pg-op-name">
                      <span>{{ row.displayName }}</span>
                      <span class="pg-row-chevron" aria-hidden="true">›</span>
                    </span>
                  </th>
                  <td class="pg-num" :title="exactTip(row.totals.sales.actual)">
                    {{ metricActualText(row.totals.sales) }}
                  </td>
                  <td class="pg-num" :title="exactTip(row.totals.sales.target)">
                    <span>{{ metricTargetText(row.totals.sales) }}</span>
                    <span
                      v-if="row.totals.sales.targetState === 'partial'"
                      class="pg-badge pg-badge--warn"
                    >
                      {{ t('pg.sheet.partialBadge') }}
                    </span>
                  </td>
                  <td class="pg-num">
                    <span>{{ formatPercent(row.totals.sales.completionRate) }}</span>
                    <span v-if="row.totals.sales.completionRate !== null" class="pg-prog pg-prog--sm" aria-hidden="true">
                      <span class="pg-prog__clip">
                        <span
                          class="pg-prog__fill"
                          :class="{
                            'is-complete': row.totals.sales.paceState === 'completed',
                            'is-behind': row.totals.sales.paceState === 'behind',
                          }"
                          :style="{ width: `${barWidth(row.totals.sales.completionRate)}%` }"
                        />
                      </span>
                    </span>
                  </td>
                  <td
                    class="pg-num"
                    :class="{ 'pg-neg': isNegativeDecimal(row.totals.profit.actual) }"
                    :title="exactTip(row.totals.profit.actual)"
                  >
                    {{ metricActualText(row.totals.profit) }}
                  </td>
                  <td class="pg-num" :title="exactTip(row.totals.profit.target)">
                    <span>{{ metricTargetText(row.totals.profit) }}</span>
                    <span
                      v-if="row.totals.profit.targetState === 'partial'"
                      class="pg-badge pg-badge--warn"
                    >
                      {{ t('pg.sheet.partialBadge') }}
                    </span>
                  </td>
                  <td class="pg-num">
                    <span>{{ formatPercent(row.totals.profit.completionRate) }}</span>
                    <span v-if="row.totals.profit.completionRate !== null" class="pg-prog pg-prog--sm" aria-hidden="true">
                      <span class="pg-prog__clip">
                        <span
                          class="pg-prog__fill"
                          :class="{
                            'is-complete': row.totals.profit.paceState === 'completed',
                            'is-behind': row.totals.profit.paceState === 'behind',
                          }"
                          :style="{ width: `${barWidth(row.totals.profit.completionRate)}%` }"
                        />
                      </span>
                    </span>
                  </td>
                  <td class="pg-num" :class="{ 'pg-neg': isNegativeDecimal(row.totals.netProfitRate) }">
                    {{ formatPercent(row.totals.netProfitRate) }}
                  </td>
                  <td class="pg-num">{{ groupDigits(String(row.listingCount)) }}</td>
                </tr>
              </tbody>

              <tfoot>
                <tr>
                  <th scope="row" class="pg-sticky-left">{{ t('pg.dash.teamTotal') }}</th>
                  <td class="pg-num" :title="exactTip(overview.team.sales.actual)">
                    {{ metricActualText(overview.team.sales) }}
                  </td>
                  <td class="pg-num" :title="exactTip(overview.team.sales.target)">
                    {{ metricTargetText(overview.team.sales) }}
                  </td>
                  <td class="pg-num">{{ formatPercent(overview.team.sales.completionRate) }}</td>
                  <td
                    class="pg-num"
                    :class="{ 'pg-neg': isNegativeDecimal(overview.team.profit.actual) }"
                    :title="exactTip(overview.team.profit.actual)"
                  >
                    {{ metricActualText(overview.team.profit) }}
                  </td>
                  <td class="pg-num" :title="exactTip(overview.team.profit.target)">
                    {{ metricTargetText(overview.team.profit) }}
                  </td>
                  <td class="pg-num">{{ formatPercent(overview.team.profit.completionRate) }}</td>
                  <td class="pg-num" :class="{ 'pg-neg': isNegativeDecimal(overview.team.netProfitRate) }">
                    {{ formatPercent(overview.team.netProfitRate) }}
                  </td>
                  <td class="pg-num">{{ groupDigits(String(totalListings)) }}</td>
                </tr>

                <tr
                  v-if="unassignedRow"
                  class="pg-tfoot-unassigned pg-click-row"
                  tabindex="0"
                  role="button"
                  @click="openDrawer(unassignedRow)"
                  @keydown.enter.prevent="openDrawer(unassignedRow)"
                  @keydown.space.prevent="openDrawer(unassignedRow)"
                >
                  <th scope="row" class="pg-sticky-left">
                    <span class="pg-op-name">
                      <span>{{ unassignedRow.displayName || t('pg.dash.unassigned') }}</span>
                      <span class="pg-row-chevron" aria-hidden="true">›</span>
                    </span>
                  </th>
                  <td class="pg-num" :title="exactTip(unassignedRow.totals.sales.actual)">
                    {{ metricActualText(unassignedRow.totals.sales) }}
                  </td>
                  <td class="pg-num">—</td>
                  <td class="pg-num">—</td>
                  <td
                    class="pg-num"
                    :class="{ 'pg-neg': isNegativeDecimal(unassignedRow.totals.profit.actual) }"
                    :title="exactTip(unassignedRow.totals.profit.actual)"
                  >
                    {{ metricActualText(unassignedRow.totals.profit) }}
                  </td>
                  <td class="pg-num">—</td>
                  <td class="pg-num">—</td>
                  <td class="pg-num" :class="{ 'pg-neg': isNegativeDecimal(unassignedRow.totals.netProfitRate) }">
                    {{ formatPercent(unassignedRow.totals.netProfitRate) }}
                  </td>
                  <td class="pg-num">{{ groupDigits(String(unassignedRow.listingCount)) }}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      </template>
    </DataState>

    <PgOperatorListingsDrawer
      v-model="drawerOpen"
      :operator="selectedOperator"
      :display-name="selectedDisplayName"
      :period-query="periodQuery"
    />
  </div>
</template>
