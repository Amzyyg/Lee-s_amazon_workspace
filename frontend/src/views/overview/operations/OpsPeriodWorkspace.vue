<script setup lang="ts">
// Operations Overview period workspace (reference layout): filter bar -> six CNY measures + daily trend -> monthly
// overall/personal progress -> site/category distribution. Two independent requests with separate keys:
//   period  = startDate|endDate|category|shop  (GET /api/operations/overview)
//   monthly = month|category|shop              (GET /api/operations/overview/monthly)
// A period-only change never re-reads monthly; explicit refresh re-reads both. A failure in one never clears the other.
// `active` (desk shown AND still on the overview route) gates all work: hiding clears the custom-input timer and aborts
// in-flight reads; showing again reads only keys that are missing (never loaded or aborted) or changed meanwhile.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { fetchOperationsMonthly, fetchOperationsPeriod } from '../../../api/operationsOverview'
import { useRequest } from '../../../composables/useRequest'
import { t } from '../../../i18n'
import type { OpsCategory, OpsMonthlyRequest, OpsPeriodRequest, OpsShop } from '../../../types/operationsOverview'
import OpsCoreMetrics from './OpsCoreMetrics.vue'
import OpsDistribution from './OpsDistribution.vue'
import OpsFilterBar from './OpsFilterBar.vue'
import OpsMonthlyProgress from './OpsMonthlyProgress.vue'
import {
  customRangeIssue,
  describeSalesDrill,
  inclusiveDays,
  monthlyKey,
  opsErrorText,
  periodKey,
  resolveMonthlyAnchor,
  resolvePresetRange,
  shanghaiToday,
  type OpsDatePreset,
  type OpsDistTab,
  type OpsMonthlyStatus,
  type OpsPeriodStatus,
  type OpsResolvedRange,
  type OpsSortState,
  type OpsTrendFocus,
} from './opsModel'
import './operations.css'

const props = defineProps<{ active: boolean }>()
const router = useRouter()

const today = ref(shanghaiToday())
const preset = ref<OpsDatePreset>('thisMonth')
const initial = resolvePresetRange('thisMonth', today.value)
const customStart = ref(initial.startDate)
const customEnd = ref(initial.endDate)
const category = ref<OpsCategory>('all')
const shop = ref<OpsShop>('all')
const owner = ref('')

// View-only choices: never a request.
const trendFocus = ref<OpsTrendFocus>('sales')
const distTab = ref<OpsDistTab>('sites')
const siteSort = ref<OpsSortState>({ metric: 'sales', direction: 'desc' })
const categorySort = ref<OpsSortState>({ metric: 'sales', direction: 'desc' })

const period = useRequest(fetchOperationsPeriod)
const monthly = useRequest(fetchOperationsMonthly)
const dist = useRequest(fetchOperationsPeriod)

/** Waiting for the short custom-input debounce; the previous result is already cleared. */
const periodPending = ref(false)
let customTimer: ReturnType<typeof setTimeout> | null = null

const customIssue = computed(() => (preset.value === 'custom' ? customRangeIssue(customStart.value, customEnd.value, today.value) : null))
const range = computed<OpsResolvedRange | null>(() => {
  if (preset.value !== 'custom') return resolvePresetRange(preset.value, today.value)
  if (customIssue.value !== null) return null
  return { startDate: customStart.value, endDate: customEnd.value, dayCount: inclusiveDays(customStart.value, customEnd.value) }
})
const anchor = computed(() => resolveMonthlyAnchor(preset.value, today.value))

const periodStatus = computed<OpsPeriodStatus>(() => {
  if (customIssue.value !== null) return 'invalid'
  if (periodPending.value || period.phase.value === 'loading') return 'loading'
  if (period.phase.value === 'error') return 'error'
  if (period.phase.value === 'success' && period.data.value !== null) return 'ok'
  return 'idle'
})
const monthlyStatus = computed<OpsMonthlyStatus>(() => {
  if (monthly.phase.value === 'loading') return 'loading'
  if (monthly.phase.value === 'error') return 'error'
  if (monthly.phase.value === 'success' && monthly.data.value !== null) return 'ok'
  return 'idle'
})
const periodData = computed(() => (periodStatus.value === 'ok' ? period.data.value : null))
const monthlyData = computed(() => (monthlyStatus.value === 'ok' ? monthly.data.value : null))
const periodErrorText = computed(() => (period.phase.value === 'error' ? opsErrorText(period.error.value) : null))
const monthlyErrorText = computed(() => (monthly.phase.value === 'error' ? opsErrorText(monthly.error.value) : null))
const anyLoading = computed(() => periodStatus.value === 'loading' || monthlyStatus.value === 'loading')
const distStatus = computed<OpsPeriodStatus>(() => {
  if (customIssue.value !== null) return 'invalid'
  if (owner.value === '') return periodStatus.value
  if (dist.phase.value === 'loading') return 'loading'
  if (dist.phase.value === 'error') return 'error'
  if (dist.phase.value === 'success' && dist.data.value !== null) return 'ok'
  return 'idle'
})
const distData = computed(() => {
  if (distStatus.value !== 'ok') return null
  return owner.value === '' ? period.data.value : dist.data.value
})
const distErrorText = computed(() => {
  if (distStatus.value !== 'error') return null
  return opsErrorText(owner.value === '' ? period.error.value : dist.error.value)
})

function clearCustomTimer(): void {
  if (customTimer !== null) clearTimeout(customTimer)
  customTimer = null
}

function currentPeriodParams(): OpsPeriodRequest | null {
  const r = range.value
  return r === null ? null : { startDate: r.startDate, endDate: r.endDate, category: category.value, shop: shop.value, owner: '' }
}

const keyOfPeriod = (p: OpsPeriodRequest): string => periodKey(p.startDate, p.endDate, p.category, p.shop)
const keyOfMonthly = (p: OpsMonthlyRequest): string => monthlyKey(p.month, p.category, p.shop)
const keyOfDist = (p: OpsPeriodRequest): string => `${periodKey(p.startDate, p.endDate, p.category, p.shop)}|${p.owner}`

/** Same key already loading or loaded: nothing to do unless forced. */
function periodHeld(params: OpsPeriodRequest): boolean {
  const last = period.lastParams.value
  return last !== null && keyOfPeriod(last) === keyOfPeriod(params) && (period.phase.value === 'loading' || period.phase.value === 'success')
}

function distParams(): OpsPeriodRequest | null {
  const params = currentPeriodParams()
  return params === null || owner.value === '' ? null : { ...params, owner: owner.value }
}

function distHeld(params: OpsPeriodRequest): boolean {
  const last = dist.lastParams.value
  return last !== null && keyOfDist(last) === keyOfDist(params) && (dist.phase.value === 'loading' || dist.phase.value === 'success')
}

/** Runs the distribution-only owner request, or clears it when all operators are selected. */
function syncDist(force: boolean): void {
  const params = distParams()
  if (params === null) {
    dist.reset()
    return
  }
  if (!props.active) return
  if (!force && distHeld(params)) return
  void dist.run(params)
}

function loadPeriod(force: boolean): void {
  clearCustomTimer()
  periodPending.value = false
  const params = currentPeriodParams()
  if (params === null) {
    period.reset()
    dist.reset()
    return
  }
  if (!props.active) return
  if (!force && periodHeld(params)) return
  void period.run(params)
  syncDist(force)
}

function monthlyParams(): OpsMonthlyRequest {
  return { month: anchor.value.month, category: category.value, shop: shop.value }
}

function loadMonthly(force: boolean): void {
  if (!props.active) return
  const params = monthlyParams()
  const last = monthly.lastParams.value
  if (!force && last !== null && keyOfMonthly(last) === keyOfMonthly(params) && (monthly.phase.value === 'loading' || monthly.phase.value === 'success')) return
  void monthly.run(params)
}

/**
 * Date handlers advance the Shanghai clock. Re-read monthly only when that moved the month key (a month rollover);
 * an ordinary date edit with the same key never re-reads, whatever the held phase.
 */
function syncMonthly(): void {
  const last = monthly.lastParams.value
  if (last !== null && keyOfMonthly(last) === keyOfMonthly(monthlyParams())) return
  loadMonthly(true)
}

function onPreset(next: OpsDatePreset): void {
  today.value = shanghaiToday()
  if (next === 'custom') {
    if (preset.value !== 'custom') {
      const current = resolvePresetRange(preset.value, today.value)
      customStart.value = current.startDate
      customEnd.value = current.endDate
      preset.value = 'custom'
      loadPeriod(false)
    }
    syncMonthly()
    return
  }
  preset.value = next
  loadPeriod(false)
  syncMonthly()
}

function onCustom(which: 'start' | 'end', value: string, commit: boolean): void {
  today.value = shanghaiToday()
  if (which === 'start') customStart.value = value
  else customEnd.value = value
  syncMonthly()
  clearCustomTimer()
  const params = currentPeriodParams()
  if (params === null) {
    periodPending.value = false
    period.reset()
    dist.reset()
    return
  }
  if (periodHeld(params)) return
  // A changed query clears the previous result at once; the request follows after a short pause or on commit.
  period.reset()
  dist.reset()
  periodPending.value = true
  if (commit) loadPeriod(true)
  else customTimer = setTimeout(() => loadPeriod(true), 240)
}

function onCategory(next: OpsCategory): void {
  if (next === category.value) return
  today.value = shanghaiToday()
  category.value = next
  loadPeriod(false)
  loadMonthly(false)
}

function onShop(next: OpsShop): void {
  if (next === shop.value) return
  today.value = shanghaiToday()
  shop.value = next
  loadPeriod(false)
  loadMonthly(false)
}

function onReset(): void {
  today.value = shanghaiToday()
  const defaults = resolvePresetRange('thisMonth', today.value)
  preset.value = 'thisMonth'
  customStart.value = defaults.startDate
  customEnd.value = defaults.endDate
  category.value = 'all'
  shop.value = 'all'
  loadPeriod(false)
  loadMonthly(false)
}

function onRefresh(): void {
  today.value = shanghaiToday()
  loadPeriod(true)
  loadMonthly(true)
}

onMounted(() => {
  loadPeriod(true)
  loadMonthly(true)
})

/** Missing = never requested, aborted while hidden, or a different key. A same-key error waits for an explicit retry. */
function missing(last: string | null, key: string, phase: string): boolean {
  return last === null || last !== key || phase === 'idle'
}

watch(
  () => props.active,
  (active) => {
    if (!active) {
      clearCustomTimer()
      periodPending.value = false
      if (period.phase.value === 'loading') period.abort()
      if (monthly.phase.value === 'loading') monthly.abort()
      if (dist.phase.value === 'loading') dist.abort()
      return
    }
    today.value = shanghaiToday()
    const params = currentPeriodParams()
    if (params === null) {
      period.reset()
      dist.reset()
    }
    else {
      const last = period.lastParams.value
      if (missing(last === null ? null : keyOfPeriod(last), keyOfPeriod(params), period.phase.value)) void period.run(params)
    }
    const lastDist = dist.lastParams.value
    const distP = distParams()
    if (distP !== null && missing(lastDist === null ? null : keyOfDist(lastDist), keyOfDist(distP), dist.phase.value)) void dist.run(distP)
    const lastMonth = monthly.lastParams.value
    const monthParams = monthlyParams()
    if (missing(lastMonth === null ? null : keyOfMonthly(lastMonth), keyOfMonthly(monthParams), monthly.phase.value)) void monthly.run(monthParams)
  },
)

function onOwner(next: string): void {
  if (next === owner.value) return
  owner.value = next
  syncDist(false)
}

function onDistributionRetry(): void {
  if (owner.value !== '') { syncDist(true); return }
  loadPeriod(true)
}

// A selected owner missing from the refreshed main owners list falls back to all operators.
watch(
  () => period.data.value,
  (data) => {
    if (data === null || owner.value === '') return
    if (!data.owners.some((item) => item.name === owner.value)) {
      owner.value = ''
      dist.reset()
    }
  },
)

function onDrillSales(payload: { kind: 'site' | 'category'; rowId: string }): void {
  const activeRange = periodData.value?.filters ?? range.value
  if (activeRange === null) return
  const plan = describeSalesDrill({
    preset: preset.value,
    startDate: activeRange.startDate,
    endDate: activeRange.endDate,
    today: today.value,
    activeCategory: periodData.value?.filters.category ?? category.value,
    activeShop: periodData.value?.filters.shop ?? shop.value,
    owner: owner.value,
    allSites: periodData.value?.sites ?? [],
    kind: payload.kind,
    rowId: payload.rowId,
    sort: payload.kind === 'site' ? siteSort.value : categorySort.value,
  })
  if (!plan.supported) return
  if (router.hasRoute('sales')) void router.push({ name: 'sales', query: plan.query })
  else void router.push({ path: '/sales', query: plan.query })
}

onBeforeUnmount(clearCustomTimer)
</script>

<template>
  <div class="ops-page">
    <OpsFilterBar
      :preset="preset" :custom-start="customStart" :custom-end="customEnd" :today="today" :range="range"
      :custom-issue="customIssue" :category="category" :shop="shop" :status="periodStatus" :error-text="periodErrorText"
      :data="periodData" :any-loading="anyLoading"
      @preset="onPreset" @custom="onCustom" @category="onCategory" @shop="onShop" @reset="onReset" @refresh="onRefresh"
      @retry="loadPeriod(true)" />

    <OpsCoreMetrics
      :status="periodStatus" :data="periodData" :error-text="periodErrorText" :monthly="monthlyData" :month="anchor.month"
      :trend-focus="trendFocus" @update:trend-focus="trendFocus = $event" @retry="loadPeriod(true)" />

    <OpsMonthlyProgress
      :anchor="anchor" :preset="preset" :status="monthlyStatus" :data="monthlyData" :error-text="monthlyErrorText"
      @retry="loadMonthly(true)" />

    <OpsDistribution
      :status="distStatus" :data="distData" :error-text="distErrorText" :dist-tab="distTab"
      :preset="preset" :today="today" :active-category="category" :active-shop="shop"
      :site-sort="siteSort" :category-sort="categorySort" :owner="owner" :owners="periodData?.owners ?? []"
      @update:dist-tab="distTab = $event" @update:site-sort="siteSort = $event" @update:category-sort="categorySort = $event" @update:owner="onOwner"
      @drill-sales="onDrillSales" @retry="onDistributionRetry" />
    <p class="ops-sr" aria-live="polite">{{ anyLoading ? t('opov.state.loading') : '' }}</p>
  </div>
</template>
