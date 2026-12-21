<script setup lang="ts">
// Performance Dashboard tab (业绩看板): 4-zone telemetry ribbon, chronological monthly breakdown cards,
// sortable dual-group bullet leaderboard, read-only quarter roster drawer and top-deck teleport targets.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElEmpty as epEmpty } from 'element-plus/es/components/empty/index'
import { fetchPgOverview } from '../../api/performanceGoals'
import DataState from '../../components/state/DataState.vue'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import { registerLocalElementPlus } from '../../plugins/elementPlus'
import type {
  PgContext,
  PgMetric,
  PgOperatorRow,
  PgOverviewQuery,
  PgPaceState,
  PgPeriodMode,
  PgQuarter,
  PgQuarterRoster,
} from '../../types/performanceGoals'
import PgOperatorListingsDrawer from './PgOperatorListingsDrawer.vue'
import PgQuarterRosterDrawer from './PgQuarterRosterDrawer.vue'
import {
  addDecimals,
  barWidth,
  compareDecimals,
  formatMoneyExact,
  formatPercent,
  formatWanSmart,
  groupDigits,
  isNegativeDecimal,
  subtractDecimals,
} from './pgDecimal'
import {
  ALL_MONTHS,
  QUARTERS,
  leaderboardSalesGap,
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
import 'element-plus/theme-chalk/el-empty.css'

registerLocalElementPlus(epEmpty)

const props = withDefaults(
  defineProps<{ context: PgContext; version: number; active?: boolean }>(),
  { active: true },
)
const emit = defineEmits<{ goSheet: [year?: number, quarter?: PgQuarter] }>()

const mode = ref<PgPeriodMode>('quarter')
const year = ref<number>(props.context.defaultYear)
const quarter = ref<PgQuarter>(props.context.defaultQuarter)
const month = ref<number>(props.context.defaultMonth)
const metric = ref<'sales' | 'profit'>('sales')
const sort = ref<SortState<LeaderboardSortKey>>({ key: 'salesActual', dir: 'desc' })
const onlyLagging = ref(false)
const warnOpen = ref(false)
const rosterDrawerOpen = ref(false)
const rosterQuarter = ref<PgQuarter>(props.context.defaultQuarter)

const drawerOpen = ref(false)
const selectedOperator = ref<string | null>(null)
const selectedDisplayName = ref('')

const panelEl = ref<HTMLElement | null>(null)
const periodTargetReady = ref(false)
const actionsTargetReady = ref(false)
const panelVisible = ref(true)
let visibilityObserver: MutationObserver | null = null

function syncVisibility(): void {
  if (!panelEl.value) return
  panelVisible.value = panelEl.value.style.display !== 'none'
}

onMounted(async () => {
  await nextTick()
  if (typeof document !== 'undefined') {
    periodTargetReady.value = document.getElementById('pg-period-controls') !== null
    actionsTargetReady.value = document.getElementById('pg-dashboard-actions') !== null
  }
  syncVisibility()
  if (panelEl.value && typeof MutationObserver !== 'undefined') {
    visibilityObserver = new MutationObserver(syncVisibility)
    visibilityObserver.observe(panelEl.value, { attributes: true, attributeFilter: ['style'] })
  }
})

onBeforeUnmount(() => {
  visibilityObserver?.disconnect()
  visibilityObserver = null
})

const showTeleportedControls = computed(() => props.active && panelVisible.value)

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
    warnOpen.value = false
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

watch(year, (nextYear) => {
  rosterQuarter.value = nextYear === props.context.defaultYear ? props.context.defaultQuarter : 1
})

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

const PACE_MARKS: Record<PgPaceState, string> = {
  ahead: '▲',
  completed: '▲',
  onTrack: '●',
  behind: '⚠',
  notStarted: '—',
  noTarget: '—',
}

function paceMark(state: PgPaceState): string {
  return PACE_MARKS[state]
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

function hasKnownSubtotal(m: PgMetric): boolean {
  return m.actual === null && m.knownActual !== null
}

function metricDisplayAmount(m: PgMetric): string {
  if (m.actual !== null) return formatWanSmart(m.actual)
  if (m.knownActual !== null) return `~${formatWanSmart(m.knownActual)}`
  return metricActualText(m)
}

function metricGap(m: PgMetric): string | null {
  if (m.targetState !== 'complete' || m.actualState !== 'complete') return null
  if (m.target === null || m.actual === null) return null
  return subtractDecimals(m.actual, m.target)
}

function formatSignedWan(yuan: string | null): string {
  if (yuan === null) return '—'
  const text = formatWanSmart(yuan)
  if (text === '—' || text.startsWith('-') || text === '0 万') return text
  return `+${text}`
}

function formatSignedWanNum(yuan: string | null): string {
  const signed = formatSignedWan(yuan)
  return signed.endsWith(' 万') ? signed.slice(0, -2) : signed
}

const LED_INDICES = Array.from({ length: 20 }, (_, i) => i + 1)

function litSegments(rate: string | null): number {
  return Math.min(20, Math.max(0, Math.round((barWidth(rate) / 100) * 20)))
}

function monthElapsedPace(monthNum: number): number | null {
  const period = overview.value?.period
  if (!period) return null
  if (period.year !== props.context.defaultYear || monthNum !== props.context.defaultMonth) return null
  const cutoff = period.actualTo ?? period.lastElapsedDay
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cutoff)
  if (!match) return null
  const y = Number(match[1])
  const m = Number(match[2])
  const d = Number(match[3])
  if (y !== period.year || m !== monthNum) return null
  const totalDays = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return totalDays > 0 ? Math.min(100, Math.max(0, Number(((d / totalDays) * 100).toFixed(1)))) : null
}

function isCurrentMonth(monthNum: number): boolean {
  const period = overview.value?.period
  return period !== undefined && period.year === props.context.defaultYear && monthNum === props.context.defaultMonth
}

/** Sales-only 仅看落后 filter: behind only when sales completion trails elapsed time by MORE than 1.5 percentage points. */
function isSalesBehindFilter(row: PgOperatorRow): boolean {
  const timeRate = overview.value?.period.timeProgressRate
  const rate = row.totals.sales.completionRate
  if (!timeRate || rate === null) return false
  return compareDecimals(addDecimals([rate, '0.015']), timeRate) < 0
}

const splitOps = computed(() => splitOverviewOperators(overview.value?.operators ?? []))
const unassignedRow = computed(() => splitOps.value.unassigned)
const laggingCount = computed(() => splitOps.value.regular.filter(isSalesBehindFilter).length)
const visibleRegularRows = computed(() => {
  const base = onlyLagging.value ? splitOps.value.regular.filter(isSalesBehindFilter) : splitOps.value.regular
  return sortLeaderboardRows(base, sort.value)
})
const isLeaderboardEmpty = computed(
  () => splitOps.value.regular.length === 0 && unassignedRow.value === null,
)
const assignedListingsCount = computed(() => {
  const total = overview.value?.listingCount ?? 0
  const unassigned = unassignedRow.value?.listingCount ?? 0
  return Math.max(0, total - unassigned)
})

const selectedRosterQuarter = computed<PgQuarter>(() => {
  if (mode.value === 'quarter') return quarter.value
  if (mode.value === 'month') return quarterOfMonth(month.value)
  return rosterQuarter.value
})

const activeRoster = computed<PgQuarterRoster | null>(() => {
  const list = overview.value?.rosters ?? []
  if (list.length === 0) return null
  return list.find((r) => r.quarter === selectedRosterQuarter.value) ?? list[0] ?? null
})

const rosterActiveCount = computed(() => activeRoster.value?.active.length ?? splitOps.value.regular.length)
const rosterPendingCount = computed(() => activeRoster.value?.candidates.length ?? 0)
const rosterRemovedNames = computed(() => (activeRoster.value?.removed ?? []).map((r) => r.operator))

const teamSalesGap = computed(() => (overview.value ? metricGap(overview.value.team.sales) : null))
const teamProfitGap = computed(() => (overview.value ? metricGap(overview.value.team.profit) : null))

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

function onRosterEdit(editYear: number, editQuarter: PgQuarter): void {
  rosterDrawerOpen.value = false
  emit('goSheet', editYear, editQuarter)
}
</script>

<template>
  <div ref="panelEl" class="pg-panel">
    <div v-show="!periodTargetReady || !actionsTargetReady" class="pg-bar">
      <div class="pg-bar__left">
        <Teleport to="#pg-period-controls" :disabled="!periodTargetReady">
          <div v-show="!periodTargetReady || showTeleportedControls" class="pgd-ctrl-group">
            <div class="pgd-seg" role="group" :aria-label="t('pg.title')">
              <button type="button" class="pgd-seg__btn" :class="{ 'is-on': mode === 'month' }" @click="onModeChange('month')">
                {{ t('pg.dash.mode.month') }}
              </button>
              <button type="button" class="pgd-seg__btn" :class="{ 'is-on': mode === 'quarter' }" @click="onModeChange('quarter')">
                {{ t('pg.dash.mode.quarter') }}
              </button>
              <button type="button" class="pgd-seg__btn" :class="{ 'is-on': mode === 'year' }" @click="onModeChange('year')">
                {{ t('pg.dash.mode.year') }}
              </button>
            </div>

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

            <select v-model.number="year" class="pgd-sel" :aria-label="t('pg.year')">
              <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
            </select>
            <select v-if="mode === 'quarter'" v-model.number="quarter" class="pgd-sel" :aria-label="t('pg.quarter')">
              <option v-for="q in QUARTERS" :key="q" :value="q">Q{{ q }}</option>
            </select>
            <select v-else-if="mode === 'month'" v-model.number="month" class="pgd-sel" :aria-label="t('pg.month')">
              <option v-for="m in ALL_MONTHS" :key="m" :value="m">{{ t('pg.monthN', { month: m }) }}</option>
            </select>
          </div>
        </Teleport>
      </div>

      <div class="pg-bar__right">
        <Teleport to="#pg-dashboard-actions" :disabled="!actionsTargetReady">
          <div v-show="!actionsTargetReady || showTeleportedControls" class="pgd-ctrl-group">
            <div v-if="mode !== 'month'" class="pgd-seg" role="group" :aria-label="t('pg.dash.monthSection')">
              <button type="button" class="pgd-seg__btn" :class="{ 'is-on': metric === 'sales' }" @click="metric = 'sales'">
                {{ t('pg.dashboard.metricSales') }}
              </button>
              <button type="button" class="pgd-seg__btn" :class="{ 'is-on': metric === 'profit' }" @click="metric = 'profit'">
                {{ t('pg.dashboard.metricProfit') }}
              </button>
            </div>

            <select
              v-if="mode === 'year'"
              v-model.number="rosterQuarter"
              class="pgd-sel"
              :aria-label="t('pg.roster.quarterSelect')"
              :title="t('pg.roster.quarterSelect')"
            >
              <option v-for="q in QUARTERS" :key="q" :value="q">{{ year }} Q{{ q }}</option>
            </select>

            <button
              type="button"
              class="pgd-btn pgd-btn--sage"
              :disabled="!activeRoster"
              @click="rosterDrawerOpen = true"
            >
              <span v-if="mode === 'year'" class="pg-mono">Q{{ selectedRosterQuarter }} ·</span>
              <span>{{ t('pg.roster.button', { count: rosterActiveCount }) }}</span>
              <span v-if="rosterPendingCount > 0" class="pg-badge pg-badge--warn">
                {{ t('pg.roster.candidatesShortBadge', { count: rosterPendingCount }) }}
              </span>
            </button>

            <span class="pg-chip">{{ t('pg.unitWan') }}</span>
          </div>
        </Teleport>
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
        <!-- 4-Zone Telemetry Ribbon -->
        <section class="pgd-ribbon" :aria-label="t('pg.dash.timeProgress')">
          <!-- Zone 1: Time Progress -->
          <div class="pgd-zone">
            <div class="pgd-zone__top">
              <span>{{ t('pg.dash.timeProgress') }}</span>
              <span v-if="overview.period.actualTo ?? overview.period.lastElapsedDay" class="pg-badge pg-mono">
                {{ t('pg.dash.cutoff', { date: overview.period.actualTo ?? overview.period.lastElapsedDay }) }}
              </span>
            </div>
            <div class="pgd-zone__mid">
              <span class="pgd-zone__val pg-mono">{{ formatPercent(overview.period.timeProgressRate) }}</span>
              <span class="pg-muted pg-mono">
                {{ t('pg.dash.daysElapsed', { elapsed: overview.period.elapsedDays, total: overview.period.totalDays }) }}
                · {{ t('pg.dash.daysRemaining', { days: overview.period.remainingDays }) }}
              </span>
            </div>
            <div class="pgd-led-20" aria-hidden="true">
              <span v-for="i in LED_INDICES" :key="i" :class="{ 'on-sky': i <= litSegments(overview.period.timeProgressRate) }" />
            </div>
            <div class="pgd-zone__foot pg-mono">
              <span>{{ overview.period.startDate }} ~ {{ overview.period.endDate }}</span>
              <span v-if="overview.team.sales.paceState" class="pg-badge" :class="`pg-pace--${overview.team.sales.paceState}`">
                {{ paceMark(overview.team.sales.paceState) }} {{ paceLabel(overview.team.sales.paceState) }}
              </span>
            </div>
          </div>

          <!-- Zone 2: Team Sales -->
          <div class="pgd-zone">
            <div class="pgd-zone__top">
              <span class="pgd-zone__label">
                <span>{{ t('pg.sales') }}</span>
                <span v-if="overview.team.sales.targetState === 'partial'" class="pg-badge pg-badge--warn">
                  {{ t('pg.dash.targetState.partial') }}
                </span>
                <span v-else-if="overview.team.sales.targetState === 'conflict'" class="pg-badge pg-badge--danger">
                  {{ t('pg.dash.targetState.conflict') }}
                </span>
              </span>
              <span
                class="pg-badge pg-mono"
                :class="overview.team.sales.paceState ? `pg-pace--${overview.team.sales.paceState}` : undefined"
              >
                {{ t('pg.completion') }} {{ formatPercent(overview.team.sales.completionRate) }}
              </span>
            </div>
            <div class="pgd-zone__mid">
              <span
                class="pgd-zone__val pg-mono"
                :class="{
                  'pgd-sky': overview.team.sales.actual !== null && !isNegativeDecimal(overview.team.sales.actual),
                  'pgd-warn-fg': hasKnownSubtotal(overview.team.sales),
                  'pg-neg': isNegativeDecimal(overview.team.sales.actual),
                  'pgd-unavail': overview.team.sales.actual === null && overview.team.sales.knownActual === null,
                }"
                :title="exactTip(overview.team.sales.actual ?? overview.team.sales.knownActual)"
              >
                {{ metricDisplayAmount(overview.team.sales) }}
              </span>
              <span class="pg-muted pg-mono" :title="exactTip(overview.team.sales.target)">
                / {{ t('pg.target') }} {{ metricTargetText(overview.team.sales) }}
              </span>
            </div>
            <div class="pgd-led-20" aria-hidden="true">
              <span
                v-for="i in LED_INDICES"
                :key="i"
                :class="{
                  'on-sky': i <= litSegments(overview.team.sales.completionRate) && overview.team.sales.paceState !== 'behind',
                  'on-warn': i <= litSegments(overview.team.sales.completionRate) && overview.team.sales.paceState === 'behind',
                }"
              />
              <i class="pgd-pace-pin" :style="{ left: `${barWidth(overview.period.timeProgressRate)}%` }" />
            </div>
            <div class="pgd-zone__foot pg-mono">
              <span v-if="hasKnownSubtotal(overview.team.sales)" class="pgd-warn-fg" :title="exactTip(overview.team.sales.knownActual)">
                {{ t('pg.dash.knownSubtotal', { amount: formatWanSmart(overview.team.sales.knownActual) }) }}
              </span>
              <span v-else-if="teamSalesGap !== null" :title="exactTip(teamSalesGap)">
                {{ t('pg.dashboard.gapLabel', { amount: formatSignedWanNum(teamSalesGap) }) }}
              </span>
              <span v-else>{{ t('pg.dashboard.gapPending') }}</span>
              <span
                v-if="metricDailyReq(overview.team.sales, overview.team.dailyRequiredSales) !== null"
                :title="exactTip(metricDailyReq(overview.team.sales, overview.team.dailyRequiredSales))"
              >
                {{ t('pg.dash.dailyRequired', { amount: formatWanSmart(metricDailyReq(overview.team.sales, overview.team.dailyRequiredSales)) }) }}
              </span>
              <span v-else-if="overview.team.sales.paceState === 'completed'" class="pg-pos">
                {{ t('pg.dashboard.exceededTarget') }}
              </span>
            </div>
          </div>

          <!-- Zone 3: Team Net Profit -->
          <div class="pgd-zone">
            <div class="pgd-zone__top">
              <span class="pgd-zone__label">
                <span>{{ t('pg.profit') }}</span>
                <span v-if="overview.team.profit.targetState === 'partial'" class="pg-badge pg-badge--warn">
                  {{ t('pg.dash.targetState.partial') }}
                </span>
                <span v-else-if="overview.team.profit.targetState === 'conflict'" class="pg-badge pg-badge--danger">
                  {{ t('pg.dash.targetState.conflict') }}
                </span>
              </span>
              <span
                class="pg-badge pg-mono"
                :class="overview.team.profit.paceState ? `pg-pace--${overview.team.profit.paceState}` : undefined"
              >
                {{ t('pg.completion') }} {{ formatPercent(overview.team.profit.completionRate) }}
              </span>
            </div>
            <div class="pgd-zone__mid">
              <span
                class="pgd-zone__val pg-mono"
                :class="{
                  'pg-pos': overview.team.profit.actual !== null && !isNegativeDecimal(overview.team.profit.actual),
                  'pgd-warn-fg': hasKnownSubtotal(overview.team.profit),
                  'pg-neg': isNegativeDecimal(overview.team.profit.actual),
                  'pgd-unavail': overview.team.profit.actual === null && overview.team.profit.knownActual === null,
                }"
                :title="exactTip(overview.team.profit.actual ?? overview.team.profit.knownActual)"
              >
                {{ metricDisplayAmount(overview.team.profit) }}
              </span>
              <span class="pg-muted pg-mono" :title="exactTip(overview.team.profit.target)">
                / {{ t('pg.target') }} {{ metricTargetText(overview.team.profit) }}
              </span>
            </div>
            <div class="pgd-led-20" aria-hidden="true">
              <span
                v-for="i in LED_INDICES"
                :key="i"
                :class="{
                  'on-sage': i <= litSegments(overview.team.profit.completionRate) && overview.team.profit.paceState !== 'behind',
                  'on-warn': i <= litSegments(overview.team.profit.completionRate) && overview.team.profit.paceState === 'behind',
                }"
              />
              <i class="pgd-pace-pin" :style="{ left: `${barWidth(overview.period.timeProgressRate)}%` }" />
            </div>
            <div class="pgd-zone__foot pg-mono">
              <span v-if="hasKnownSubtotal(overview.team.profit)" class="pgd-warn-fg" :title="exactTip(overview.team.profit.knownActual)">
                {{ t('pg.dash.knownSubtotal', { amount: formatWanSmart(overview.team.profit.knownActual) }) }}
              </span>
              <span v-else-if="teamProfitGap !== null" :title="exactTip(teamProfitGap)">
                {{ t('pg.dashboard.gapLabel', { amount: formatSignedWanNum(teamProfitGap) }) }}
              </span>
              <span v-else>{{ t('pg.dashboard.gapPending') }}</span>
              <span
                v-if="metricDailyReq(overview.team.profit, overview.team.dailyRequiredProfit) !== null"
                :title="exactTip(metricDailyReq(overview.team.profit, overview.team.dailyRequiredProfit))"
              >
                {{ t('pg.dash.dailyRequired', { amount: formatWanSmart(metricDailyReq(overview.team.profit, overview.team.dailyRequiredProfit)) }) }}
              </span>
              <span v-else-if="overview.team.profit.paceState === 'completed'" class="pg-pos">
                {{ t('pg.dashboard.exceededTarget') }}
              </span>
            </div>
          </div>

          <!-- Zone 4: Comprehensive Net Margin & Coverage Popover -->
          <div class="pgd-zone pgd-zone--subtle">
            <div class="pgd-zone__top">
              <span>{{ t('pg.dashboard.coverageTitle') }}</span>
              <button
                v-if="overview.warnings.length > 0"
                type="button"
                class="pg-badge pg-badge--warn pgd-warn-btn"
                :aria-expanded="warnOpen"
                @click="warnOpen = !warnOpen"
              >
                ⚠ {{ t('pg.dashboard.coverageWarningsBtn', { count: overview.warnings.length }) }} ▾
              </button>
            </div>

            <div v-if="warnOpen && overview.warnings.length > 0" class="pgd-warn-popover" role="dialog" :aria-label="t('pg.dashboard.coveragePopoverTitle', { count: overview.warnings.length })">
              <div class="pgd-warn-popover__head">
                <strong>{{ t('pg.dashboard.coveragePopoverTitle', { count: overview.warnings.length }) }}</strong>
                <button type="button" class="pgd-btn pgd-btn--xs" @click="warnOpen = false">
                  {{ t('pg.dashboard.coverageCollapse') }}
                </button>
              </div>
              <ul class="pg-warn-list">
                <li v-for="(w, idx) in overview.warnings" :key="idx">{{ w }}</li>
              </ul>
            </div>

            <div class="pgd-zone__mid">
              <span class="pgd-zone__val pg-mono" :class="{ 'pg-neg': isNegativeDecimal(overview.team.netProfitRate) }">
                {{ formatPercent(overview.team.netProfitRate) }}
              </span>
              <span class="pg-muted pg-mono">
                {{
                  overview.team.targetProfitRate !== null
                    ? t('pg.dash.targetMargin', { rate: formatPercent(overview.team.targetProfitRate) })
                    : t('pg.dash.targetState.unset')
                }}
              </span>
            </div>
            <div class="pgd-zone__foot pgd-zone__foot--divided pg-mono">
              <span>{{ t('pg.dashboard.rosterSummary', { members: splitOps.regular.length, listings: assignedListingsCount }) }}</span>
              <span class="pgd-warn-fg">{{ t('pg.dashboard.unassignedSummary', { listings: unassignedRow?.listingCount ?? 0 }) }}</span>
            </div>
          </div>
        </section>

        <!-- Monthly Breakdown Cards (Quarter & Year modes) -->
        <section
          v-if="overview.period.mode !== 'month' && overview.months.length > 0"
          class="pgd-month-strip"
          :class="{ 'is-year': overview.months.length > 3 }"
          :aria-label="t('pg.dash.monthSection')"
        >
          <div
            v-for="mRow in overview.months"
            :key="mRow.month"
            class="pgd-m-tile"
            :class="{ 'is-current': isCurrentMonth(mRow.month) }"
          >
            <div class="pgd-m-tile__top">
              <span class="pgd-m-tile__title">
                <span>{{ t('pg.monthN', { month: mRow.month }) }} · {{ metric === 'sales' ? t('pg.sales') : t('pg.profit') }}</span>
                <span
                  v-if="(metric === 'sales' ? mRow.sales : mRow.profit).targetState === 'partial'"
                  class="pg-badge pg-badge--warn"
                >
                  {{ t('pg.sheet.partialBadge') }}
                </span>
                <span
                  v-else-if="(metric === 'sales' ? mRow.sales : mRow.profit).targetState === 'conflict'"
                  class="pg-badge pg-badge--danger"
                >
                  {{ t('pg.dash.targetState.conflict') }}
                </span>
              </span>
              <span class="pg-muted pg-mono">
                <template v-if="monthElapsedPace(mRow.month) !== null">
                  {{ t('pg.dash.timeProgress') }} {{ monthElapsedPace(mRow.month) }}%
                </template>
                <template v-else-if="(metric === 'sales' ? mRow.sales : mRow.profit).paceState">
                  {{ paceLabel((metric === 'sales' ? mRow.sales : mRow.profit).paceState!) }}
                </template>
              </span>
            </div>

            <div class="pgd-m-tile__nums pg-mono">
              <span class="pgd-m-tile__amt">
                <strong
                  :class="{
                    'pgd-warn-fg': hasKnownSubtotal(metric === 'sales' ? mRow.sales : mRow.profit),
                    'pg-neg': isNegativeDecimal((metric === 'sales' ? mRow.sales : mRow.profit).actual),
                    'pgd-unavail': (metric === 'sales' ? mRow.sales : mRow.profit).actual === null && (metric === 'sales' ? mRow.sales : mRow.profit).knownActual === null,
                  }"
                  :title="exactTip((metric === 'sales' ? mRow.sales : mRow.profit).actual ?? (metric === 'sales' ? mRow.sales : mRow.profit).knownActual)"
                >
                  {{ metricDisplayAmount(metric === 'sales' ? mRow.sales : mRow.profit) }}
                </strong>
                <small class="pg-muted" :title="exactTip((metric === 'sales' ? mRow.sales : mRow.profit).target)">
                  / {{ metricTargetText(metric === 'sales' ? mRow.sales : mRow.profit) }}
                </small>
              </span>
              <strong
                class="pgd-m-tile__rate"
                :class="{
                  'pg-pos': (metric === 'sales' ? mRow.sales : mRow.profit).paceState === 'completed',
                  'pgd-warn-fg': (metric === 'sales' ? mRow.sales : mRow.profit).paceState === 'behind',
                }"
              >
                {{ formatPercent((metric === 'sales' ? mRow.sales : mRow.profit).completionRate) }}
              </strong>
            </div>

            <div class="pgd-m-bar" aria-hidden="true">
              <div class="pgd-m-bar__clip">
                <div
                  class="pgd-m-bar__fill"
                  :class="{
                    'is-profit': metric === 'profit',
                    'is-behind': (metric === 'sales' ? mRow.sales : mRow.profit).paceState === 'behind',
                  }"
                  :style="{ width: `${barWidth((metric === 'sales' ? mRow.sales : mRow.profit).completionRate)}%` }"
                />
              </div>
              <span
                v-if="monthElapsedPace(mRow.month) !== null"
                class="pgd-pace-pin"
                :style="{ left: `${monthElapsedPace(mRow.month)}%` }"
              />
            </div>
          </div>
        </section>

        <!-- Operator Leaderboard -->
        <section class="pg-table-panel">
          <div class="pg-table-panel__head">
            <div class="pgd-ctrl-group">
              <h2 class="pg-h2">{{ t('pg.dash.leaderboardTitle') }}</h2>
              <div class="pgd-seg" role="group" :aria-label="t('pg.dashboard.filterBehind', { count: laggingCount })">
                <button type="button" class="pgd-seg__btn pgd-seg__btn--sm" :class="{ 'is-on': !onlyLagging }" @click="onlyLagging = false">
                  {{ t('pg.dashboard.filterAll', { count: splitOps.regular.length }) }}
                </button>
                <button type="button" class="pgd-seg__btn pgd-seg__btn--sm" :class="{ 'is-on': onlyLagging }" @click="onlyLagging = true">
                  {{ t('pg.dashboard.filterBehind', { count: laggingCount }) }}
                </button>
              </div>
              <span class="pg-muted">{{ t('pg.dash.drillHint') }}</span>
            </div>
            <div v-if="rosterRemovedNames.length > 0" class="pgd-ctrl-group">
              <span class="pg-badge pg-badge--warn">
                {{ t('pg.roster.effectRemovedNote') }}（{{ rosterRemovedNames.join('、') }}）
              </span>
            </div>
          </div>

          <el-empty v-if="isLeaderboardEmpty" :description="t('pg.dash.emptyTitle')" :image-size="44">
            <el-button type="primary" @click="emit('goSheet')">{{ t('pg.dash.goSheet') }}</el-button>
          </el-empty>

          <div v-else class="pg-scroll pg-scroll--board" tabindex="0">
            <table class="pg-grid pg-grid--plain pg-grid--board pgd-matrix">
              <thead>
                <tr>
                  <th class="pg-sticky-left">{{ t('pg.operator') }}</th>
                  <th class="pg-num pg-col-sep" :aria-sort="ariaSort('salesActual')">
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
                  <th class="pg-num" :aria-sort="ariaSort('salesGap')">
                    <button type="button" class="pg-sort-btn" @click="toggleSort('salesGap')">
                      <span>{{ t('pg.dashboard.gapCol') }}</span>
                      <span class="pg-sort-arrow" :class="{ 'is-active': sort.key === 'salesGap' }">{{ sortArrow('salesGap') }}</span>
                    </button>
                  </th>
                  <th class="pg-num" :aria-sort="ariaSort('salesCompletion')">
                    <button type="button" class="pg-sort-btn" @click="toggleSort('salesCompletion')">
                      <span>{{ t('pg.sales') }}{{ t('pg.completion') }}</span>
                      <span class="pg-sort-arrow" :class="{ 'is-active': sort.key === 'salesCompletion' }">{{ sortArrow('salesCompletion') }}</span>
                    </button>
                  </th>
                  <th class="pg-num pg-col-sep" :aria-sort="ariaSort('profitActual')">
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
                  <th class="pg-num pg-col-sep" :aria-sort="ariaSort('margin')">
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
                  v-for="(row, idx) in visibleRegularRows"
                  :key="row.operator"
                  class="pg-click-row"
                  :class="{ 'is-selected': drawerOpen && selectedOperator === row.operator }"
                  tabindex="0"
                  role="button"
                  @click="openDrawer(row)"
                  @keydown.enter.prevent="openDrawer(row)"
                  @keydown.space.prevent="openDrawer(row)"
                >
                  <th scope="row" class="pg-sticky-left">
                    <span class="pgd-op-row">
                      <span class="pgd-op-who">
                        <span class="pgd-rank" :class="{ 'is-top': idx < 3 && !onlyLagging }">{{ idx + 1 }}</span>
                        <span>{{ row.displayName }}</span>
                        <span v-if="isSalesBehindFilter(row)" class="pg-badge pg-badge--warn">
                          ⚠ {{ t('pg.dash.pace.behind') }}
                        </span>
                        <span v-if="row.totals.sales.actualState === 'partialCoverage'" class="pg-badge pg-badge--warn">
                          {{ t('pg.dash.actualState.partialCoverage') }}
                        </span>
                      </span>
                      <span class="pg-row-chevron" aria-hidden="true">›</span>
                    </span>
                  </th>
                  <td
                    class="pg-num pg-col-sep"
                    :class="{
                      'pgd-warn-fg': hasKnownSubtotal(row.totals.sales),
                      'pg-neg': isNegativeDecimal(row.totals.sales.actual),
                      'pgd-unavail': row.totals.sales.actual === null && row.totals.sales.knownActual === null,
                    }"
                    :title="exactTip(row.totals.sales.actual ?? row.totals.sales.knownActual)"
                  >
                    <strong>{{ metricDisplayAmount(row.totals.sales) }}</strong>
                  </td>
                  <td class="pg-num" :title="exactTip(row.totals.sales.target)">
                    <span>{{ metricTargetText(row.totals.sales) }}</span>
                    <span v-if="row.totals.sales.targetState === 'partial'" class="pg-badge pg-badge--warn">
                      {{ t('pg.sheet.partialBadge') }}
                    </span>
                    <span v-else-if="row.totals.sales.targetState === 'conflict'" class="pg-badge pg-badge--danger">
                      {{ t('pg.dash.targetState.conflict') }}
                    </span>
                  </td>
                  <td
                    class="pg-num"
                    :class="{
                      'pg-pos': leaderboardSalesGap(row) !== null && !isNegativeDecimal(leaderboardSalesGap(row)),
                      'pg-muted': leaderboardSalesGap(row) === null || isNegativeDecimal(leaderboardSalesGap(row)),
                    }"
                    :title="exactTip(leaderboardSalesGap(row))"
                  >
                    <template v-if="leaderboardSalesGap(row) !== null">{{ formatSignedWan(leaderboardSalesGap(row)) }}</template>
                    <template v-else-if="row.totals.sales.target !== null">{{ t('pg.dashboard.gapPending') }}</template>
                    <template v-else>—</template>
                  </td>
                  <td class="pg-num">
                    <strong :class="{ 'pgd-warn-fg': isSalesBehindFilter(row) }">{{ formatPercent(row.totals.sales.completionRate) }}</strong>
                    <span v-if="row.totals.sales.completionRate !== null" class="pgd-bullet" aria-hidden="true">
                      <span class="pgd-bullet__clip">
                        <span
                          class="pgd-bullet__fill"
                          :class="{ 'is-behind': isSalesBehindFilter(row) }"
                          :style="{ width: `${barWidth(row.totals.sales.completionRate)}%` }"
                        />
                      </span>
                      <span class="pgd-bullet__pace" :style="{ left: `${barWidth(overview.period.timeProgressRate)}%` }" />
                    </span>
                  </td>
                  <td
                    class="pg-num pg-col-sep"
                    :class="{
                      'pg-pos': row.totals.profit.actual !== null && !isNegativeDecimal(row.totals.profit.actual),
                      'pgd-warn-fg': hasKnownSubtotal(row.totals.profit),
                      'pg-neg': isNegativeDecimal(row.totals.profit.actual),
                      'pgd-unavail': row.totals.profit.actual === null && row.totals.profit.knownActual === null,
                    }"
                    :title="exactTip(row.totals.profit.actual ?? row.totals.profit.knownActual)"
                  >
                    <strong>{{ metricDisplayAmount(row.totals.profit) }}</strong>
                  </td>
                  <td class="pg-num" :title="exactTip(row.totals.profit.target)">
                    <span>{{ metricTargetText(row.totals.profit) }}</span>
                    <span v-if="row.totals.profit.targetState === 'partial'" class="pg-badge pg-badge--warn">
                      {{ t('pg.sheet.partialBadge') }}
                    </span>
                    <span v-else-if="row.totals.profit.targetState === 'conflict'" class="pg-badge pg-badge--danger">
                      {{ t('pg.dash.targetState.conflict') }}
                    </span>
                  </td>
                  <td class="pg-num">
                    <strong>{{ formatPercent(row.totals.profit.completionRate) }}</strong>
                    <span v-if="row.totals.profit.completionRate !== null" class="pgd-bullet" aria-hidden="true">
                      <span class="pgd-bullet__clip">
                        <span
                          class="pgd-bullet__fill is-profit"
                          :class="{ 'is-behind': row.totals.profit.paceState === 'behind' }"
                          :style="{ width: `${barWidth(row.totals.profit.completionRate)}%` }"
                        />
                      </span>
                      <span class="pgd-bullet__pace" :style="{ left: `${barWidth(overview.period.timeProgressRate)}%` }" />
                    </span>
                  </td>
                  <td class="pg-num pg-col-sep" :class="{ 'pg-neg': isNegativeDecimal(row.totals.netProfitRate) }">
                    {{ formatPercent(row.totals.netProfitRate) }}
                  </td>
                  <td class="pg-num">{{ groupDigits(String(row.listingCount)) }}</td>
                </tr>
              </tbody>

              <tfoot>
                <tr>
                  <th scope="row" class="pg-sticky-left">{{ t('pg.dash.teamTotal') }}</th>
                  <td
                    class="pg-num pg-col-sep"
                    :class="{ 'pgd-warn-fg': hasKnownSubtotal(overview.team.sales), 'pg-neg': isNegativeDecimal(overview.team.sales.actual) }"
                    :title="exactTip(overview.team.sales.actual ?? overview.team.sales.knownActual)"
                  >
                    {{ metricDisplayAmount(overview.team.sales) }}
                  </td>
                  <td class="pg-num" :title="exactTip(overview.team.sales.target)">
                    <span>{{ metricTargetText(overview.team.sales) }}</span>
                    <span v-if="overview.team.sales.targetState === 'partial'" class="pg-badge pg-badge--warn">
                      {{ t('pg.sheet.partialBadge') }}
                    </span>
                  </td>
                  <td class="pg-num" :title="exactTip(teamSalesGap)">
                    {{ teamSalesGap !== null ? formatSignedWan(teamSalesGap) : '—' }}
                  </td>
                  <td class="pg-num">{{ formatPercent(overview.team.sales.completionRate) }}</td>
                  <td
                    class="pg-num pg-col-sep"
                    :class="{
                      'pg-pos': overview.team.profit.actual !== null && !isNegativeDecimal(overview.team.profit.actual),
                      'pgd-warn-fg': hasKnownSubtotal(overview.team.profit),
                      'pg-neg': isNegativeDecimal(overview.team.profit.actual),
                    }"
                    :title="exactTip(overview.team.profit.actual ?? overview.team.profit.knownActual)"
                  >
                    {{ metricDisplayAmount(overview.team.profit) }}
                  </td>
                  <td class="pg-num" :title="exactTip(overview.team.profit.target)">
                    <span>{{ metricTargetText(overview.team.profit) }}</span>
                    <span v-if="overview.team.profit.targetState === 'partial'" class="pg-badge pg-badge--warn">
                      {{ t('pg.sheet.partialBadge') }}
                    </span>
                  </td>
                  <td class="pg-num">{{ formatPercent(overview.team.profit.completionRate) }}</td>
                  <td class="pg-num pg-col-sep" :class="{ 'pg-neg': isNegativeDecimal(overview.team.netProfitRate) }">
                    {{ formatPercent(overview.team.netProfitRate) }}
                  </td>
                  <td class="pg-num">{{ groupDigits(String(overview.listingCount)) }}</td>
                </tr>

                <tr
                  v-if="unassignedRow"
                  class="pg-tfoot-unassigned pg-click-row"
                  :class="{ 'is-selected': drawerOpen && selectedOperator === unassignedRow.operator }"
                  tabindex="0"
                  role="button"
                  @click="openDrawer(unassignedRow)"
                  @keydown.enter.prevent="openDrawer(unassignedRow)"
                  @keydown.space.prevent="openDrawer(unassignedRow)"
                >
                  <th scope="row" class="pg-sticky-left">
                    <span class="pgd-op-row">
                      <span class="pgd-op-who">
                        <span>{{ unassignedRow.displayName || t('pg.dash.unassigned') }}</span>
                      </span>
                      <span class="pg-row-chevron" aria-hidden="true">›</span>
                    </span>
                  </th>
                  <td
                    class="pg-num pg-col-sep"
                    :class="{ 'pgd-warn-fg': hasKnownSubtotal(unassignedRow.totals.sales) }"
                    :title="exactTip(unassignedRow.totals.sales.actual ?? unassignedRow.totals.sales.knownActual)"
                  >
                    {{ metricDisplayAmount(unassignedRow.totals.sales) }}
                  </td>
                  <td class="pg-num">—</td>
                  <td class="pg-num">—</td>
                  <td class="pg-num pg-muted">{{ t('pg.dashboard.noPersonalTarget') }}</td>
                  <td
                    class="pg-num pg-col-sep"
                    :class="{ 'pgd-warn-fg': hasKnownSubtotal(unassignedRow.totals.profit), 'pg-neg': isNegativeDecimal(unassignedRow.totals.profit.actual) }"
                    :title="exactTip(unassignedRow.totals.profit.actual ?? unassignedRow.totals.profit.knownActual)"
                  >
                    {{ metricDisplayAmount(unassignedRow.totals.profit) }}
                  </td>
                  <td class="pg-num">—</td>
                  <td class="pg-num">—</td>
                  <td class="pg-num pg-col-sep" :class="{ 'pg-neg': isNegativeDecimal(unassignedRow.totals.netProfitRate) }">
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

    <PgQuarterRosterDrawer
      v-model="rosterDrawerOpen"
      :roster="activeRoster"
      :read-only="true"
      @edit="onRosterEdit"
    />
  </div>
</template>

<style scoped>
.pgd-ctrl-group { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 6px; min-width: 0; }
.pgd-seg { display: inline-flex; gap: 2px; padding: 2px; background: var(--yfn-surface-sunken); border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-md); }
.pgd-seg__btn { height: 23px; padding: 0 9px; border: 0; border-radius: 3px; background: transparent; color: var(--yfn-text-secondary); font: inherit; font-size: var(--yfn-fs-sm); font-weight: var(--yfn-fw-semibold); cursor: pointer; white-space: nowrap; }
.pgd-seg__btn--sm { height: 21px; padding: 0 8px; font-size: var(--yfn-fs-xs); }
.pgd-seg__btn:hover { color: var(--yfn-text-primary); }
.pgd-seg__btn.is-on { background: var(--yfn-surface-panel); color: var(--yfn-brand-700); box-shadow: 0 0 0 1px var(--yfn-border-strong); font-weight: var(--yfn-fw-bold); }
.pgd-sel { height: 26px; padding: 0 8px; border: 1px solid var(--yfn-border-control); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); color: var(--yfn-text-primary); font: inherit; font-size: var(--yfn-fs-sm); }
.pgd-sel:focus { outline: none; border-color: var(--yfn-brand-600); box-shadow: var(--yfn-brand-focus-glow); }
.pgd-btn { height: 26px; padding: 0 10px; border: 1px solid var(--yfn-border-control); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-head); color: var(--yfn-text-body); font: inherit; font-size: var(--yfn-fs-sm); font-weight: var(--yfn-fw-semibold); cursor: pointer; display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.pgd-btn:hover:not(:disabled) { border-color: var(--yfn-brand-500); color: var(--yfn-text-primary); }
.pgd-btn:disabled { background: var(--yfn-disabled-bg); border-color: var(--yfn-disabled-border); color: var(--yfn-text-disabled); cursor: not-allowed; }
.pgd-btn--sage { background: var(--yfn-brand-50); border-color: var(--yfn-brand-200); color: var(--yfn-brand-700); font-weight: var(--yfn-fw-bold); }
.pgd-btn--sage:hover:not(:disabled) { background: var(--yfn-brand-100); }
.pgd-btn--xs { height: 22px; padding: 0 7px; font-size: var(--yfn-fs-xs); }

/* 4-Zone Telemetry Ribbon */
.pgd-ribbon { display: grid; grid-template-columns: 1.05fr 1.25fr 1.25fr 0.98fr; background: var(--yfn-surface-panel); border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); box-shadow: var(--yfn-shadow-panel); overflow: visible; position: relative; }
.pgd-zone { padding: 9px 13px; border-right: 1px solid var(--yfn-border-subtle); display: flex; flex-direction: column; justify-content: space-between; gap: 5px; min-width: 0; position: relative; }
.pgd-zone:first-child { border-radius: var(--yfn-radius-panel) 0 0 var(--yfn-radius-panel); }
.pgd-zone--subtle { border-right: 0; background: var(--yfn-surface-subtle); border-radius: 0 var(--yfn-radius-panel) var(--yfn-radius-panel) 0; }
.pgd-zone__top { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: var(--yfn-fs-xs); color: var(--yfn-text-secondary); font-weight: var(--yfn-fw-semibold); flex-wrap: wrap; }
.pgd-zone__label { display: inline-flex; align-items: center; gap: 5px; }
.pgd-zone__mid { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; flex-wrap: wrap; }
.pgd-zone__val { font-size: 19px; font-weight: var(--yfn-fw-bold); line-height: 1.15; color: var(--yfn-text-primary); }
.pgd-zone__foot { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; font-size: var(--yfn-fs-xs); color: var(--yfn-text-muted); }
.pgd-zone__foot--divided { border-top: 1px solid var(--yfn-border-subtle); padding-top: 4px; }
.pgd-sky { color: var(--yfn-sky-hi, var(--yfn-info-600)); }
.pgd-warn-fg { color: var(--yfn-ochre-hi, var(--yfn-warning-600)); }
.pgd-unavail { color: var(--yfn-text-disabled); }

.pgd-warn-btn { border: 1px solid var(--yfn-warning-border); cursor: pointer; font: inherit; font-weight: var(--yfn-fw-bold); }
.pgd-warn-popover { position: absolute; right: 8px; top: 32px; z-index: 90; width: 348px; max-width: calc(100vw - 32px); padding: 9px 11px; background: var(--yfn-surface-overlay); border: 1px solid var(--yfn-warning-border); border-radius: var(--yfn-radius-md); box-shadow: var(--yfn-shadow-2); color: var(--yfn-text-body); font-size: var(--yfn-fs-xs); line-height: 1.55; }
.pgd-warn-popover__head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 6px; color: var(--yfn-ochre-hi, var(--yfn-warning-600)); }

.pgd-led-20 { position: relative; display: grid; grid-template-columns: repeat(20, 1fr); gap: 2px; height: 7px; }
.pgd-led-20 span { background: var(--yfn-led-off); border-radius: 1px; }
.pgd-led-20 span.on-sky { background: var(--yfn-info-600); }
.pgd-led-20 span.on-sage { background: var(--yfn-brand-600); }
.pgd-led-20 span.on-warn { background: var(--yfn-warning-600); }
.pgd-pace-pin { position: absolute; top: -2.5px; bottom: -2.5px; width: 2px; background: var(--yfn-text-primary); z-index: 2; pointer-events: none; }

/* Chronological Monthly Breakdown Cards */
.pgd-month-strip { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.pgd-month-strip.is-year { grid-template-columns: repeat(6, minmax(0, 1fr)); }
.pgd-m-tile { padding: 8px 11px; background: var(--yfn-surface-panel); border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.pgd-m-tile.is-current { border-color: var(--yfn-brand-200); box-shadow: inset 0 2px 0 var(--yfn-brand-600); }
.pgd-m-tile__top { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: var(--yfn-fs-sm); font-weight: var(--yfn-fw-bold); }
.pgd-m-tile__title { display: inline-flex; align-items: center; gap: 4px; min-width: 0; }
.pgd-m-tile__nums { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; }
.pgd-m-tile__amt { font-size: 13.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pgd-m-tile__amt small { font-weight: var(--yfn-fw-regular); font-size: var(--yfn-fs-xs); margin-left: 2px; }
.pgd-m-tile__rate { font-size: var(--yfn-fs-base); color: var(--yfn-sky-hi, var(--yfn-info-600)); white-space: nowrap; }
.pgd-m-bar { position: relative; height: 6px; background: var(--yfn-led-off); border-radius: 3px; overflow: visible; }
.pgd-m-bar__clip { width: 100%; height: 100%; border-radius: 3px; overflow: hidden; }
.pgd-m-bar__fill { height: 100%; border-radius: 3px; background: var(--yfn-info-600); }
.pgd-m-bar__fill.is-profit { background: var(--yfn-brand-600); }
.pgd-m-bar__fill.is-behind { background: var(--yfn-warning-600); }

/* Leaderboard Bullet & Rank */
.pgd-op-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.pgd-op-who { display: inline-flex; align-items: center; gap: 6px; font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-primary); min-width: 0; }
.pgd-rank { display: inline-flex; align-items: center; justify-content: center; width: 19px; height: 17px; border-radius: 3px; background: var(--yfn-surface-sunken); border: 1px solid var(--yfn-border); font-family: var(--yfn-font-mono); font-size: 10px; font-weight: var(--yfn-fw-bold); color: var(--yfn-text-secondary); flex: none; }
.pgd-rank.is-top { background: var(--yfn-brand-50); border-color: var(--yfn-brand-200); color: var(--yfn-brand-700); }
.pgd-bullet { position: relative; width: 76px; height: 7px; background: var(--yfn-led-off); border-radius: 2px; display: inline-block; vertical-align: middle; margin-left: 6px; }
.pgd-bullet__clip { width: 100%; height: 100%; border-radius: 2px; overflow: hidden; display: block; }
.pgd-bullet__fill { display: block; height: 100%; background: var(--yfn-info-600); }
.pgd-bullet__fill.is-profit { background: var(--yfn-brand-600); }
.pgd-bullet__fill.is-behind { background: var(--yfn-warning-600); }
.pgd-bullet__pace { position: absolute; top: -2.5px; bottom: -2.5px; width: 2px; background: var(--yfn-text-primary); pointer-events: none; }

@media (max-width: 1240px) {
  .pgd-ribbon { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .pgd-zone { border-bottom: 1px solid var(--yfn-border-subtle); }
  .pgd-month-strip.is-year { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (max-width: 720px) {
  .pgd-ribbon { grid-template-columns: minmax(0, 1fr); }
  .pgd-month-strip, .pgd-month-strip.is-year { grid-template-columns: minmax(0, 1fr); }
}
</style>
