<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { toApiError, type ApiError } from '../../../api/http'
import {
  UNCLASSIFIED_CATEGORY_ID,
  buildMonthChoices,
  buildUnavailablePeriodCopy,
  buildYearChoices,
  describeCountryOption,
  fetchOrderTimeCategoryCounts,
  fetchOrderTimeCell,
  fetchOrderTimeOptions,
  fetchOrderTimeQuery,
  formatOpenFreshnessSuffix,
  formatPeriodDateNote,
  formatPeriodFact,
  formatPublicationTimestamp,
  isEffectiveOpenPeriod,
  type CalendarPeriodChoice,
  type OrderTimeCategoryCountsRequest,
  type OrderTimeCategoryOption,
  type OrderTimeCellRequest,
  type OrderTimeCellResponse,
  type OrderTimeCompareMode,
  type OrderTimeCountryOption,
  type OrderTimeDisplay,
  type OrderTimeHeatView,
  type OrderTimeMetric,
  type OrderTimeMultiMode,
  type OrderTimePeriodMode,
  type OrderTimePromotionOption,
  type OrderTimeQueryRequest,
  type OrderTimeQueryResponse,
  type OrderTimeTarget,
  type OrderTimeWeeks,
} from '../../../api/salesOrderTime'
import PageFrame from '../../../components/layout/PageFrame.vue'
import StateNotice from '../../../components/state/StateNotice.vue'
import { t, type MessageKey } from '../../../i18n'
import { categoryDisplayName } from '../../../utils/categoryLabel'
import OrderTimeChart from './OrderTimeChart.vue'
import OrderTimeCurveChart from './OrderTimeCurveChart.vue'
import OrderTimeDrawer from './OrderTimeDrawer.vue'
import OrderTimeFilters, { type AsinFilterState } from './OrderTimeFilters.vue'
import OrderTimeKpis from './OrderTimeKpis.vue'

interface ScopedBounds {
  scopeKey: string
  observedStart: string | null
  observedEnd: string | null
  lastFinishedDate: string | null
  hasLastFinishedDate: boolean
  verifiedThrough: string | null
  timeZones: string[]
}

const filtersRef = ref<InstanceType<typeof OrderTimeFilters> | null>(null)

const bootstrapped = ref(false)
const countries = shallowRef<OrderTimeCountryOption[]>([])
const categories = shallowRef<OrderTimeCategoryOption[]>([])
const promotions = shallowRef<OrderTimePromotionOption[]>([])
const scopeBounds = shallowRef<ScopedBounds | null>(null)
const optionsLoading = ref(false)
const optionsError = shallowRef<ApiError | null>(null)

const selectedCountries = ref<string[]>([])
const multiMode = ref<OrderTimeMultiMode>('merged')
const target = ref<OrderTimeTarget>('all')
const categoryId = ref('')
const categoryUserPicked = ref(false)
const asinState = ref<AsinFilterState>({
  status: 'blank',
  draft: '',
  asin: null,
  matchCount: 0,
  errorMessage: null,
})

const periodMode = ref<OrderTimePeriodMode>('week')
const weeks = ref<OrderTimeWeeks>(12)
const monthFrom = ref('')
const monthTo = ref('')
const yearFrom = ref('')
const yearTo = ref('')

const compare = ref<OrderTimeCompareMode>('none')
const heatView = ref<OrderTimeHeatView>('dist')
const excludePromotions = ref(false)
const uncheckedPromotionIds = ref<Set<string>>(new Set())
const metric = ref<OrderTimeMetric>('orders')
const display = ref<OrderTimeDisplay>('share')

const queryPhase = ref<'idle' | 'loading' | 'success' | 'error'>('idle')
const queryData = shallowRef<OrderTimeQueryResponse | null>(null)
const queryApplied = shallowRef<OrderTimeQueryRequest | null>(null)
const queryError = shallowRef<ApiError | null>(null)

const categoryCountsMap = shallowRef<Map<string, number> | null>(null)
const categoryCountsLoading = ref(false)
const categoryCountsError = shallowRef<ApiError | null>(null)
const categoryCountsAppliedKey = ref('')

const drawerTarget = ref<{ weekday: number; hour: number; siteCode: string | null } | null>(null)
const cellLoading = ref(false)
const cellError = shallowRef<ApiError | null>(null)
const cellData = shallowRef<OrderTimeCellResponse | null>(null)

let optionsAbort: AbortController | null = null
let optionsSeq = 0
let queryAbort: AbortController | null = null
let querySeq = 0
let catCountsAbort: AbortController | null = null
let catCountsSeq = 0
let cellAbort: AbortController | null = null
let cellSeq = 0

function dayName(d: number): string {
  return t(`orderTime.day.${d}` as MessageKey)
}

function pickDefaultCountries(list: readonly OrderTimeCountryOption[]): string[] {
  const real = list.filter((c) => c.code !== 'ALL')
  if (real.some((c) => c.code === 'DE')) return ['DE']
  return real[0] ? [real[0].code] : []
}

function pickFallbackCategory(list: readonly OrderTimeCategoryOption[]): string {
  const nonUncat = list.find((c) => c.id !== UNCLASSIFIED_CATEGORY_ID)
  return nonUncat?.id ?? list[0]?.id ?? ''
}

function pickHighestOrderCategory(
  list: readonly OrderTimeCategoryOption[],
  counts: ReadonlyMap<string, number>,
): string {
  let bestId = ''
  let bestOrders = -1
  for (const c of list) {
    const ord = counts.get(c.id) ?? 0
    if (ord > bestOrders) {
      bestOrders = ord
      bestId = c.id
    }
  }
  return bestOrders > 0 ? bestId : (bestId || pickFallbackCategory(list))
}

const realCountries = computed<OrderTimeCountryOption[]>(() => countries.value.filter((c) => c.code !== 'ALL'))

const apiCountryCodes = computed<string[]>(() => {
  const all = realCountries.value
  if (all.length > 0 && selectedCountries.value.length >= all.length) return []
  return [...selectedCountries.value]
})

function makeScopeKey(codes: readonly string[]): string {
  if (codes.length === 0) return 'ALL'
  return [...codes].sort().join(',')
}

const currentScopeKey = computed<string>(() => makeScopeKey(apiCountryCodes.value))

const activeBounds = computed<ScopedBounds | null>(() =>
  scopeBounds.value !== null && scopeBounds.value.scopeKey === currentScopeKey.value ? scopeBounds.value : null,
)

const monthChoices = computed<CalendarPeriodChoice[]>(() => {
  const b = activeBounds.value
  return b ? buildMonthChoices(b.observedStart, b.observedEnd, b.lastFinishedDate) : []
})

const yearChoices = computed<CalendarPeriodChoice[]>(() => {
  const b = activeBounds.value
  return b ? buildYearChoices(b.observedStart, b.observedEnd, b.lastFinishedDate) : []
})

function syncCalendarSelections(): void {
  const mList = monthChoices.value
  if (mList.length === 0) {
    monthFrom.value = ''
    monthTo.value = ''
  } else {
    const allowed = new Set(mList.map((c) => c.value))
    const first = mList[0]!.value
    const last = mList[mList.length - 1]!.value
    let mf = monthFrom.value
    let mt = monthTo.value
    if (!mf || !mt) {
      mf = last
      mt = last
    } else {
      if (!allowed.has(mf)) mf = mf < first ? first : last
      if (!allowed.has(mt)) mt = mt < first ? first : last
      if (mf > mt) mt = mf
    }
    monthFrom.value = mf
    monthTo.value = mt
  }

  const yList = yearChoices.value
  if (yList.length === 0) {
    yearFrom.value = ''
    yearTo.value = ''
  } else {
    const allowed = new Set(yList.map((c) => c.value))
    const first = yList[0]!.value
    const last = yList[yList.length - 1]!.value
    let yf = yearFrom.value
    let yt = yearTo.value
    if (!yf || !yt) {
      yf = last
      yt = last
    } else {
      if (!allowed.has(yf)) yf = yf < first ? first : last
      if (!allowed.has(yt)) yt = yt < first ? first : last
      if (yf > yt) yt = yf
    }
    yearFrom.value = yf
    yearTo.value = yt
  }
}

async function loadOptionsForCountries(requestedCodes: readonly string[], isBootstrap = false): Promise<void> {
  if (optionsAbort !== null) optionsAbort.abort()
  const ticket = ++optionsSeq
  const ctrl = new AbortController()
  optionsAbort = ctrl
  optionsLoading.value = true
  optionsError.value = null
  try {
    const res = await fetchOrderTimeOptions(requestedCodes, ctrl.signal)
    if (ticket !== optionsSeq) return
    countries.value = res.countries
    categories.value = res.categories
    promotions.value = res.promotions
    if (!categoryId.value || !res.categories.some((c) => c.id === categoryId.value)) {
      categoryId.value = pickFallbackCategory(res.categories)
      categoryUserPicked.value = false
    }

    if (isBootstrap) {
      const defCodes = pickDefaultCountries(res.countries)
      selectedCountries.value = defCodes
      bootstrapped.value = true
      const nextApiCodes = res.countries.filter((c) => c.code !== 'ALL').length === defCodes.length ? [] : defCodes
      if (makeScopeKey(nextApiCodes) !== makeScopeKey(requestedCodes)) {
        optionsLoading.value = false
        void loadOptionsForCountries(nextApiCodes, false)
        return
      }
    }

    scopeBounds.value = {
      scopeKey: makeScopeKey(requestedCodes),
      observedStart: res.observedStart,
      observedEnd: res.observedEnd,
      lastFinishedDate: res.lastFinishedDate,
      hasLastFinishedDate: res.hasLastFinishedDate,
      verifiedThrough: res.verifiedThrough,
      timeZones: res.timeZones,
    }
    syncCalendarSelections()
    optionsLoading.value = false
  } catch (caught) {
    if (ticket !== optionsSeq) return
    const err = toApiError(caught)
    optionsLoading.value = false
    if (err.kind === 'aborted') return
    optionsError.value = err
  } finally {
    if (ticket === optionsSeq) optionsAbort = null
  }
}

const applicablePromotions = computed<OrderTimePromotionOption[]>(() => {
  if (promotions.value.length === 0) return []
  if (apiCountryCodes.value.length === 0) return promotions.value
  const sel = new Set(selectedCountries.value)
  return promotions.value.filter((p) => p.countryCodes.length === 0 || p.countryCodes.some((c) => sel.has(c)))
})

const checkedPromotionIds = computed<string[]>(() =>
  applicablePromotions.value.filter((p) => !uncheckedPromotionIds.value.has(p.id)).map((p) => p.id),
)

const apiPromotionIds = computed<string[] | undefined>(() => {
  if (!excludePromotions.value) return undefined
  const app = applicablePromotions.value
  if (app.length > 0 && checkedPromotionIds.value.length === app.length && uncheckedPromotionIds.value.size === 0) {
    return undefined
  }
  return checkedPromotionIds.value
})

function togglePromotionId(id: string, checked: boolean): void {
  const next = new Set(uncheckedPromotionIds.value)
  if (checked) next.delete(id)
  else next.add(id)
  uncheckedPromotionIds.value = next
}

type PeriodFilterPlan =
  | { ready: true; base: Omit<OrderTimeCategoryCountsRequest, never> }
  | { ready: false; reason: 'bootstrapping' | 'options-loading' | 'no-calendar-bounds' }

const periodFilterPlan = computed<PeriodFilterPlan>(() => {
  if (!bootstrapped.value) return { ready: false, reason: 'bootstrapping' }
  const cCodes = apiCountryCodes.value
  const excl = excludePromotions.value
  const pIds = apiPromotionIds.value
  const promoPart = pIds !== undefined ? { excludePromotions: excl, promotionIds: pIds } : { excludePromotions: excl }
  const pMode = periodMode.value

  if (pMode === 'week') {
    return { ready: true, base: { countryCodes: cCodes, periodMode: 'week', weeks: weeks.value, ...promoPart } }
  }
  if (activeBounds.value === null) {
    if (optionsLoading.value) return { ready: false, reason: 'options-loading' }
    return { ready: false, reason: 'no-calendar-bounds' }
  }
  if (pMode === 'month') {
    if (monthChoices.value.length === 0 || !monthFrom.value || !monthTo.value) {
      return { ready: false, reason: 'no-calendar-bounds' }
    }
    return { ready: true, base: { countryCodes: cCodes, periodMode: 'month', from: monthFrom.value, to: monthTo.value, ...promoPart } }
  }
  if (yearChoices.value.length === 0 || !yearFrom.value || !yearTo.value) {
    return { ready: false, reason: 'no-calendar-bounds' }
  }
  return { ready: true, base: { countryCodes: cCodes, periodMode: 'year', from: yearFrom.value, to: yearTo.value, ...promoPart } }
})

type CommittedPlan =
  | { ready: true; key: string; request: OrderTimeQueryRequest }
  | { ready: false; reason: 'bootstrapping' | 'options-loading' | 'no-calendar-bounds' | 'no-category' | 'asin-unapplied' }

const committedPlan = computed<CommittedPlan>(() => {
  const pf = periodFilterPlan.value
  if (!pf.ready) return pf
  const tgt = target.value
  let val: string | null = null
  if (tgt === 'asin') {
    if (asinState.value.status !== 'applied' || !asinState.value.asin) return { ready: false, reason: 'asin-unapplied' }
    val = asinState.value.asin
  } else if (tgt === 'category') {
    if (!categoryUserPicked.value && !categoryCountsError.value && categoryCountsAppliedKey.value !== JSON.stringify(pf.base)) return { ready: false, reason: 'options-loading' }
    if (!categoryId.value) return { ready: false, reason: 'no-category' }
    val = categoryId.value
  }
  const req: OrderTimeQueryRequest = { ...pf.base, target: tgt, value: val, compare: compare.value }
  return { ready: true, key: JSON.stringify(req), request: req }
})

function cancelQuery(): void {
  if (queryAbort !== null) {
    queryAbort.abort()
    queryAbort = null
  }
}

function cancelCategoryCounts(): void {
  if (catCountsAbort !== null) {
    if (target.value === 'category' && periodFilterPlan.value.ready) categoryCountsAppliedKey.value = JSON.stringify(periodFilterPlan.value.base)
    catCountsAbort.abort()
    catCountsAbort = null
  }
  catCountsSeq += 1
  categoryCountsLoading.value = false
}

function cancelCellQuery(): void {
  if (cellAbort !== null) {
    cellAbort.abort()
    cellAbort = null
  }
  cellSeq += 1
  cellLoading.value = false
}

function closeDrawer(): void {
  cancelCellQuery()
  drawerTarget.value = null
  cellData.value = null
  cellError.value = null
}

async function executeCellQuery(tgt: { weekday: number; hour: number; siteCode: string | null }): Promise<void> {
  const applied = queryApplied.value
  if (!applied) return
  if (cellAbort !== null) cellAbort.abort()
  const ticket = ++cellSeq
  const ctrl = new AbortController()
  cellAbort = ctrl
  cellLoading.value = true
  cellError.value = null
  cellData.value = null

  const { compare: _cmp, ...commonFilter } = applied
  const req: OrderTimeCellRequest = {
    ...commonFilter,
    weekday: tgt.weekday,
    hour: tgt.hour,
    ...(tgt.siteCode !== null ? { siteCode: tgt.siteCode } : {}),
  }
  try {
    const res = await fetchOrderTimeCell(req, ctrl.signal)
    if (ticket !== cellSeq) return
    cellData.value = res
    cellLoading.value = false
  } catch (caught) {
    if (ticket !== cellSeq) return
    const err = toApiError(caught)
    cellLoading.value = false
    if (err.kind === 'aborted') return
    cellError.value = err
  } finally {
    if (ticket === cellSeq) cellAbort = null
  }
}

function openDrawer(payload: { weekday: number; hour: number; siteCode: string | null }): void {
  drawerTarget.value = payload
  void executeCellQuery(payload)
}

function changeDrawerSiteScope(nextSiteCode: string | null): void {
  if (!drawerTarget.value) return
  const next = { ...drawerTarget.value, siteCode: nextSiteCode }
  drawerTarget.value = next
  void executeCellQuery(next)
}

function retryDrawerCell(): void {
  if (drawerTarget.value) void executeCellQuery(drawerTarget.value)
}

async function executeQuery(req: OrderTimeQueryRequest): Promise<void> {
  cancelQuery()
  const ticket = ++querySeq
  const ctrl = new AbortController()
  queryAbort = ctrl
  queryData.value = null
  queryApplied.value = null
  queryError.value = null
  queryPhase.value = 'loading'
  try {
    const res = await fetchOrderTimeQuery(req, ctrl.signal)
    if (ticket !== querySeq) return
    queryData.value = res
    queryApplied.value = req
    queryPhase.value = 'success'

    if (drawerTarget.value !== null) {
      const p = res.current.period
      if (p.start === null || p.end === null || p.calendarDays <= 0 || res.current.total.orders === 0) {
        closeDrawer()
      } else {
        const validSite =
          drawerTarget.value.siteCode !== null && res.sites.some((s) => s.code === drawerTarget.value!.siteCode)
            ? drawerTarget.value.siteCode
            : null
        drawerTarget.value = { ...drawerTarget.value, siteCode: validSite }
        void executeCellQuery(drawerTarget.value)
      }
    }
  } catch (caught) {
    if (ticket !== querySeq) return
    const err = toApiError(caught)
    if (err.kind === 'aborted') return
    if (req.target === 'asin' && req.value && err.kind === 'http' && err.status === 404 && bootstrapped.value) {
      queryPhase.value = 'idle'
      closeDrawer()
      filtersRef.value?.markAsinUnknown(req.value)
      return
    }
    queryError.value = err
    queryPhase.value = 'error'
  } finally {
    if (ticket === querySeq) queryAbort = null
  }
}

async function executeCategoryCounts(req: OrderTimeCategoryCountsRequest, reqKey: string): Promise<void> {
  if (catCountsAbort !== null) catCountsAbort.abort()
  const ticket = ++catCountsSeq
  const ctrl = new AbortController()
  catCountsAbort = ctrl
  categoryCountsLoading.value = true
  categoryCountsError.value = null
  try {
    const res = await fetchOrderTimeCategoryCounts(req, ctrl.signal)
    if (ticket !== catCountsSeq) return
    const map = new Map<string, number>()
    for (const it of res.items) map.set(it.id, it.orders)
    categoryCountsMap.value = map
    categoryCountsAppliedKey.value = reqKey
    categoryCountsLoading.value = false
    if (!categoryUserPicked.value && categories.value.length > 0) {
      const topId = pickHighestOrderCategory(categories.value, map)
      if (topId && topId !== categoryId.value) categoryId.value = topId
    }
  } catch (caught) {
    if (ticket !== catCountsSeq) return
    const err = toApiError(caught)
    categoryCountsLoading.value = false
    if (err.kind === 'aborted') return
    categoryCountsError.value = err
  } finally {
    if (ticket === catCountsSeq) catCountsAbort = null
  }
}

function retryCategoryCounts(): void {
  const pf = periodFilterPlan.value
  if (target.value === 'category' && pf.ready) {
    void executeCategoryCounts(pf.base, JSON.stringify(pf.base))
  }
}

watch(
  () => (committedPlan.value.ready ? committedPlan.value.key : `not-ready:${committedPlan.value.reason}`),
  () => {
    const plan = committedPlan.value
    if (!plan.ready) {
      cancelQuery()
      querySeq += 1
      queryData.value = null
      queryApplied.value = null
      queryError.value = null
      queryPhase.value = 'idle'
      closeDrawer()
      return
    }
    void executeQuery(plan.request)
  },
)

watch(
  () => {
    if (target.value !== 'category') return `off:${periodFilterPlan.value.ready ? JSON.stringify(periodFilterPlan.value.base) : 'nr'}`
    return periodFilterPlan.value.ready ? `on:${JSON.stringify(periodFilterPlan.value.base)}` : 'on-nr'
  },
  () => {
    const pf = periodFilterPlan.value
    const nextKey = pf.ready ? JSON.stringify(pf.base) : ''
    if (nextKey !== categoryCountsAppliedKey.value) {
      categoryCountsMap.value = null
      categoryCountsAppliedKey.value = ''
      categoryCountsError.value = null
    }
    if (target.value !== 'category' || !pf.ready) {
      cancelCategoryCounts()
      return
    }
    if (categoryCountsMap.value !== null && categoryCountsAppliedKey.value === nextKey) {
      if (!categoryUserPicked.value && categories.value.length > 0) {
        const topId = pickHighestOrderCategory(categories.value, categoryCountsMap.value)
        if (topId && topId !== categoryId.value) categoryId.value = topId
      }
      return
    }
    void executeCategoryCounts(pf.base, nextKey)
  },
)

function onSelectedCountriesChange(nextCodes: string[]): void {
  selectedCountries.value = nextCodes
  if (nextCodes.length < 2) multiMode.value = 'merged'
  const nextApiCodes = realCountries.value.length > 0 && nextCodes.length >= realCountries.value.length ? [] : nextCodes
  void loadOptionsForCountries(nextApiCodes, false)
}

function onTargetChange(nextTarget: OrderTimeTarget): void {
  target.value = nextTarget
  if (nextTarget === 'category') {
    categoryUserPicked.value = false
    if (categoryCountsMap.value !== null) {
      categoryId.value = pickHighestOrderCategory(categories.value, categoryCountsMap.value)
    } else if (!categoryId.value) {
      categoryId.value = pickFallbackCategory(categories.value)
    }
  }
}

function onCategoryManualPick(nextId: string): void {
  categoryUserPicked.value = true
  categoryId.value = nextId
}

function onPeriodModeChange(nextMode: OrderTimePeriodMode): void {
  periodMode.value = nextMode
  if (nextMode !== 'week') syncCalendarSelections()
}

function onCompareChange(nextCompare: OrderTimeCompareMode): void {
  compare.value = nextCompare
  if (nextCompare === 'none') heatView.value = 'dist'
}

function setDisplay(nextDisplay: OrderTimeDisplay): void {
  display.value = nextDisplay
  if (heatView.value === 'diff') heatView.value = 'dist'
}

function resetAllFilters(): void {
  const defCodes = bootstrapped.value ? pickDefaultCountries(countries.value) : []
  const prevScope = currentScopeKey.value
  selectedCountries.value = defCodes
  multiMode.value = 'merged'
  target.value = 'all'
  categoryId.value = pickFallbackCategory(categories.value)
  categoryUserPicked.value = false
  periodMode.value = 'week'
  weeks.value = 12
  monthFrom.value = ''
  monthTo.value = ''
  yearFrom.value = ''
  yearTo.value = ''
  compare.value = 'none'
  heatView.value = 'dist'
  excludePromotions.value = false
  uncheckedPromotionIds.value = new Set()
  metric.value = 'orders'
  display.value = 'share'
  closeDrawer()
  filtersRef.value?.resetAsinState()
  if (!bootstrapped.value) {
    void loadOptionsForCountries([], true)
  } else if (currentScopeKey.value !== prevScope || activeBounds.value === null) {
    void loadOptionsForCountries(apiCountryCodes.value, false)
  } else {
    syncCalendarSelections()
  }
}

function retryCurrent(): void {
  if (!bootstrapped.value) {
    void loadOptionsForCountries([], true)
    return
  }
  if (target.value === 'asin' && asinState.value.status === 'error') {
    filtersRef.value?.retryAsinCheck()
    return
  }
  if (optionsError.value !== null && activeBounds.value === null) {
    void loadOptionsForCountries(apiCountryCodes.value, false)
  }
  if (committedPlan.value.ready) void executeQuery(committedPlan.value.request)
}

function fmtInt(n: number): string {
  return Math.round(n).toLocaleString('zh-CN')
}

function fmtShare(part: number, whole: number): string {
  if (whole <= 0) return '—'
  if (part <= 0) return '0.0%'
  const pct = (part / whole) * 100
  if (pct >= 99.95) return '100%'
  if (pct < 0.05) return '<0.1%'
  return `${pct.toFixed(1)}%`
}

function countryLabel(code: string): string {
  const found = countries.value.find((c) => c.code === code)
  return describeCountryOption(code, found?.label).display
}

const effectiveSiteCount = computed<number>(() => {
  if (queryData.value) return queryData.value.sites.length
  return apiCountryCodes.value.length === 0 ? realCountries.value.length : selectedCountries.value.length
})

const shownTimeZones = computed<string[]>(() => queryData.value?.timeZones ?? activeBounds.value?.timeZones ?? [])

const timezoneFact = computed<string>(() => {
  const tz = shownTimeZones.value
  const codes = queryApplied.value?.countryCodes ?? apiCountryCodes.value
  if (codes.length !== 1) {
    return tz.length > 0 ? t('orderTime.tz.multi', { count: tz.length }) : t('orderTime.tz.multiUnknown')
  }
  const cLbl = countryLabel(codes[0]!)
  if (tz.length >= 1) return t('orderTime.tz.single', { site: cLbl, zones: tz.join(' / ') })
  return t('orderTime.tz.missing', { site: cLbl })
})

const hasUsablePeriod = computed<boolean>(() => {
  const p = queryData.value?.current.period
  return Boolean(p && p.start !== null && p.end !== null && p.calendarDays > 0)
})

const isEffectiveOpen = computed<boolean>(() =>
  Boolean(queryData.value && isEffectiveOpenPeriod(queryData.value.current.period)),
)

const unavailablePeriod = computed(() => {
  const data = queryData.value
  if (!data || hasUsablePeriod.value) return null
  return buildUnavailablePeriodCopy({
    period: data.current.period,
    timeZones: data.timeZones,
    lastFinishedDate: activeBounds.value?.lastFinishedDate ?? null,
    hasLastFinishedDate: activeBounds.value?.hasLastFinishedDate ?? false,
  })
})

const periodDateNote = computed<string>(() =>
  formatPeriodDateNote(queryData.value, unavailablePeriod.value?.reason ?? null),
)

const periodFact = computed<string>(() =>
  formatPeriodFact(
    queryData.value,
    queryApplied.value,
    periodMode.value,
    weeks.value,
    unavailablePeriod.value?.reason ?? null,
  ),
)

const scopeChip = computed<string>(() => {
  const codes = queryApplied.value?.countryCodes ?? apiCountryCodes.value
  const sitePart =
    codes.length === 0
      ? t('orderTime.filter.allSites')
      : codes.length === 1
        ? countryLabel(codes[0]!)
        : `${codes.slice(0, 3).join('+')} (${codes.length})`
  const tgt = queryApplied.value?.target ?? target.value
  const val = queryApplied.value?.value ?? (tgt === 'category' ? categoryId.value : asinState.value.asin)
  let prod = t('orderTime.filter.targetAll')
  if (tgt === 'category') {
    const found = categories.value.find((c) => c.id === val)
    prod = `${t('orderTime.filter.targetCategory')}: ${found ? categoryDisplayName(found.label) : (val || '—')}`
  } else if (tgt === 'asin') {
    prod = `ASIN: ${val || asinState.value.draft || '—'}`
  }
  return `${sitePart} · ${prod}`
})

const calendarOccurrenceNote = computed<string | null>(() => {
  const data = queryData.value
  if (!data || !hasUsablePeriod.value) return null
  const p = data.current.period
  const counts = p.weekdayCounts
  let minC = counts[0] ?? 0
  let maxC = counts[0] ?? 0
  const missing: string[] = []
  for (let d = 0; d < 7; d++) {
    const c = counts[d] ?? 0
    if (c < minC) minC = c
    if (c > maxC) maxC = c
    if (c === 0) missing.push(dayName(d))
  }
  if (missing.length > 0) {
    return t('orderTime.calNote.missing', { days: p.calendarDays, min: minC, max: maxC, missing: missing.join('、') })
  }
  if (minC !== maxC) {
    return t('orderTime.calNote.unequal', { days: p.calendarDays, min: minC, max: maxC })
  }
  if (p.mode !== 'week' || p.excludedDates.length > 0) {
    return t('orderTime.calNote.equal', { days: p.calendarDays, count: minC })
  }
  return null
})

const orderCoverageChip = computed<{ text: string; tone: 'ok' | 'warn' | 'muted' } | null>(() => {
  const cov = queryData.value?.coverage
  if (!cov) return null
  if (cov.state === 'complete') {
    return {
      text: cov.verifiedThrough ? t('orderTime.cov.completeThrough', { date: cov.verifiedThrough }) : t('orderTime.cov.complete'),
      tone: 'ok',
    }
  }
  if (cov.state === 'partial') {
    const preview = cov.gapDates.slice(0, 3).join('、') + (cov.gapDates.length > 3 ? '…' : '')
    return {
      text: cov.gapDates.length > 0 ? t('orderTime.cov.partialGaps', { count: cov.gapDates.length, dates: preview }) : t('orderTime.cov.partial'),
      tone: 'warn',
    }
  }
  return { text: t('orderTime.cov.unknown'), tone: 'muted' }
})

const categoryCoverageChip = computed<{ text: string; tone: 'ok' | 'warn' | 'muted' } | null>(() => {
  const cov = queryData.value?.coverage
  if (!cov || cov.categoryState === 'notApplicable') return null
  if (cov.categoryState === 'complete') return { text: t('orderTime.catCov.complete'), tone: 'ok' }
  if (cov.categoryState === 'partial') return { text: t('orderTime.catCov.partial'), tone: 'warn' }
  return { text: t('orderTime.catCov.unknown'), tone: 'muted' }
})

const publicationInfo = computed(() => (queryData.value ? formatPublicationTimestamp(queryData.value.asOf) : null))

const missingHourNotice = computed<string | null>(() => {
  const data = queryData.value
  if (!data || !hasUsablePeriod.value) return null
  const mo = data.current.missingHour.orders
  const mu = data.current.missingHour.units
  if (mo <= 0 && mu <= 0) return null
  return t('orderTime.notice.missingHour', {
    orders: fmtInt(mo),
    orderShare: fmtShare(mo, data.current.total.orders),
    units: fmtInt(mu),
    unitShare: fmtShare(mu, data.current.total.units),
  })
})

const smallSampleNotice = computed<string | null>(() => {
  const data = queryData.value
  if (!data || !hasUsablePeriod.value) return null
  if (data.current.total.orders > 0 && data.current.total.orders < 50) {
    return t('orderTime.notice.smallSample', {
      orders: fmtInt(data.current.total.orders),
      units: fmtInt(data.current.total.units),
    })
  }
  return null
})

type BodyState =
  | 'error'
  | 'loading'
  | 'asin-guide'
  | 'asin-unknown'
  | 'no-bounds'
  | 'no-period'
  | 'empty-orders'
  | 'chart'

const bodyState = computed<BodyState>(() => {
  if (!bootstrapped.value) return optionsError.value !== null ? 'error' : 'loading'
  if (target.value === 'asin') {
    const st = asinState.value.status
    if (st === 'error') return 'error'
    if (st === 'verifying') return 'loading'
    if (st === 'unknown') return 'asin-unknown'
    if (st !== 'applied') return 'asin-guide'
  }
  if (!committedPlan.value.ready) {
    if (committedPlan.value.reason === 'options-loading') return 'loading'
    if (optionsError.value !== null && activeBounds.value === null) return 'error'
    return 'no-bounds'
  }
  if (queryPhase.value === 'error') return 'error'
  if (queryPhase.value === 'loading' || queryData.value === null) return 'loading'
  if (!hasUsablePeriod.value) return 'no-period'
  if (queryData.value.current.total.orders === 0) return 'empty-orders'
  return 'chart'
})

const activeErrorTitle = computed<string>(() => {
  if (target.value === 'asin' && asinState.value.status === 'error') return 'ASIN 检索请求失败'
  const err = queryError.value ?? optionsError.value
  if (!err) return t('state.error.generic')
  if (err.kind === 'network') return t('state.error.network')
  if (err.kind === 'timeout') return t('state.error.timeout')
  if (err.kind === 'unavailable') return t('state.unavailable.title')
  if (err.kind === 'http') return t('state.error.http', { status: err.status ?? '?' })
  return t('state.error.invalid')
})

const activeErrorDetail = computed<string | null>(() => {
  if (target.value === 'asin' && asinState.value.status === 'error') {
    return asinState.value.errorMessage ?? '无法读取 ASIN 目录，请重试。'
  }
  const err = queryError.value ?? optionsError.value
  return err?.detail ?? err?.reason ?? err?.message ?? null
})

const asinGuideCopy = computed<{ title: string; detail: string }>(() => {
  const st = asinState.value
  if (st.status === 'searching') {
    return { title: '正在检索候选 ASIN…', detail: `正在匹配片段「${st.draft}」的可见子 ASIN 列表。` }
  }
  if (st.status === 'partial') {
    return {
      title: '请从候选列表选择完整 ASIN',
      detail: `片段「${st.draft}」已匹配到候选子 ASIN，请在上方下拉列表点选或按方向键 + 回车确认完整 10 位编号（未确认前不统计订单）。`,
    }
  }
  if (st.status === 'no-candidates') {
    return {
      title: '未找到匹配的候选 ASIN',
      detail: `片段「${st.draft}」未匹配到任何已登记商品或历史订单 ASIN，请调整检索词或直接粘贴完整 10 位 ASIN。`,
    }
  }
  if (st.status === 'invalid-format') {
    return {
      title: 'ASIN 输入格式无效',
      detail: `输入「${st.draft}」包含非字母/数字字符或超过 10 位；请输入 1–10 位英文字母或数字。`,
    }
  }
  return {
    title: '请输入或搜索精确子 ASIN',
    detail: '在上方输入框粘贴完整 10 位子 ASIN，或输入字母/数字片段从分页候选列表选择。',
  }
})

const noPeriodCopy = computed<{ title: string; detail: string }>(
  () =>
    unavailablePeriod.value ?? {
      title: '当前条件暂无法确定当地统计区间',
      detail: '请调整时间范围或切换站点查看。',
    },
)

const emptyOrdersCopy = computed<{ title: string; detail: string }>(() => {
  const data = queryData.value!
  const p = data.current.period
  const tgt = queryApplied.value?.target ?? target.value
  const open = isEffectiveOpenPeriod(p)
  const covComplete =
    !open && data.coverage.state === 'complete' && (tgt !== 'category' || data.coverage.categoryState === 'complete')
  const openTail = open ? ` · ${formatOpenFreshnessSuffix(data.asOf)}` : ''
  const span = p.start && p.end ? `${p.start} ~ ${p.end}（有效 ${p.calendarDays} 天${openTail}）` : ''
  if (covComplete) {
    return {
      title: tgt === 'asin' ? '该 ASIN 在所选区间内无有效订单' : '当前筛选范围内无有效订单',
      detail: `范围「${scopeChip.value} · ${span}」内未发生符合口径的有效订单。`,
    }
  }
  return {
    title: tgt === 'asin' ? '该 ASIN 在所选区间内未观测到有效订单' : '当前范围内未观测到有效订单',
    detail: open
      ? `范围「${scopeChip.value} · ${span}」内暂未观测到符合口径的有效订单。`
      : `范围「${scopeChip.value} · ${span}」内未观测到符合口径的有效订单（当前覆盖未核验，不代表无漏单）。`,
  }
})

function selectDefaultWeeks(): void {
  periodMode.value = 'week'
  weeks.value = 12
}

onMounted(() => {
  void loadOptionsForCountries([], true)
})

onBeforeUnmount(() => {
  if (optionsAbort !== null) optionsAbort.abort()
  cancelQuery()
  cancelCategoryCounts()
  cancelCellQuery()
})
</script>

<template>
  <el-config-provider size="small">
    <div class="ot-theme">
      <PageFrame dense layout="data" :title="t('orderTime.title')">
        <template #query>
          <OrderTimeFilters
            ref="filtersRef"
            :selected-countries="selectedCountries"
            :countries="countries"
            :target="target"
            :category-id="categoryId"
            :categories="categories"
            :category-counts="categoryCountsMap"
            :category-counts-loading="categoryCountsLoading"
            :category-counts-error="categoryCountsError ? (categoryCountsError.reason ?? categoryCountsError.message) : null"
            :period-mode="periodMode"
            :weeks="weeks"
            :month-from="monthFrom"
            :month-to="monthTo"
            :month-choices="monthChoices"
            :year-from="yearFrom"
            :year-to="yearTo"
            :year-choices="yearChoices"
            :period-date-note="periodDateNote"
            :compare="compare"
            :metric="metric"
            :exclude-promotions="excludePromotions"
            :promotions="applicablePromotions"
            :checked-promotion-ids="checkedPromotionIds"
            :excluded-dates="queryData?.current.period.excludedDates ?? []"
            :comparison-excluded-dates="queryData?.comparison?.period.excludedDates ?? []"
            :active-calendar-days="hasUsablePeriod && queryData ? queryData.current.period.calendarDays : null"
            :options-loading="optionsLoading"
            @update:selected-countries="onSelectedCountriesChange"
            @update:target="onTargetChange"
            @update:category-id="onCategoryManualPick"
            @retry-category-counts="retryCategoryCounts"
            @cancel-category-counts="cancelCategoryCounts"
            @update:period-mode="onPeriodModeChange"
            @update:weeks="weeks = $event"
            @update:month-range="monthFrom = $event.from; monthTo = $event.to"
            @update:year-range="yearFrom = $event.from; yearTo = $event.to"
            @update:compare="onCompareChange"
            @update:metric="metric = $event"
            @update:exclude-promotions="excludePromotions = $event"
            @toggle-promotion-id="togglePromotionId"
            @asin-state-change="asinState = $event"
            @reset="resetAllFilters"
          />
        </template>

        <!-- 5 Conclusion Cards (shown only when valid non-empty board data exists; no empty recommendations) -->
        <OrderTimeKpis
          v-if="bodyState === 'chart' && queryData !== null"
          :current="queryData.current"
          :comparison="queryData.comparison"
          :compare="compare"
          :metric="metric"
          @select-slot="openDrawer({ weekday: $event.weekday, hour: $event.hour, siteCode: null })"
        />

        <!-- Main Distribution Sheet -->
        <section class="ot-sheet" :aria-label="t('orderTime.sheet.title')">
          <header class="ot-head">
            <div class="ot-head__main">
              <h2 class="ot-head__title">{{ t('orderTime.sheet.title') }}</h2>
              <span class="ot-head__fact" :title="shownTimeZones.join(', ')">{{ timezoneFact }}</span>
              <span class="ot-head__fact">{{ periodFact }}</span>
              <span v-if="queryData !== null && hasUsablePeriod" class="ot-head__fact">
                {{ t('orderTime.sheet.totalFact', { orders: fmtInt(queryData.current.total.orders), units: fmtInt(queryData.current.total.units) }) }}
              </span>
              <span v-if="effectiveSiteCount >= 2 && multiMode === 'merged'" class="ot-head__fact ot-head__fact--muted">
                {{ t('orderTime.sheet.mergedNote') }}
              </span>
            </div>

            <div class="ot-head__tools">
              <div v-if="effectiveSiteCount >= 2" class="ot-seg" role="radiogroup">
                <button type="button" class="ot-seg__btn" role="radio" :aria-checked="multiMode === 'merged' ? 'true' : 'false'" @click="multiMode = 'merged'">
                  {{ t('orderTime.multi.merged') }}
                </button>
                <button type="button" class="ot-seg__btn" role="radio" :aria-checked="multiMode === 'split' ? 'true' : 'false'" @click="multiMode = 'split'">
                  {{ t('orderTime.multi.split') }}
                </button>
              </div>

              <div v-if="compare !== 'none'" class="ot-seg" role="radiogroup">
                <button type="button" class="ot-seg__btn" role="radio" :aria-checked="heatView === 'dist' ? 'true' : 'false'" @click="heatView = 'dist'">
                  {{ t('orderTime.heatView.dist') }}
                </button>
                <button type="button" class="ot-seg__btn" role="radio" :aria-checked="heatView === 'diff' ? 'true' : 'false'" @click="heatView = 'diff'">
                  {{ t('orderTime.heatView.diff') }}
                </button>
              </div>

              <div class="ot-seg" role="radiogroup">
                <button type="button" class="ot-seg__btn" role="radio" :aria-checked="heatView === 'dist' && display === 'share' ? 'true' : 'false'" @click="setDisplay('share')">
                  {{ t('orderTime.display.share') }}
                </button>
                <button type="button" class="ot-seg__btn" role="radio" :aria-checked="heatView === 'dist' && display === 'count' ? 'true' : 'false'" @click="setDisplay('count')">
                  {{ t('orderTime.display.count') }}
                </button>
                <button type="button" class="ot-seg__btn" role="radio" :aria-checked="heatView === 'dist' && display === 'daily' ? 'true' : 'false'" @click="setDisplay('daily')">
                  {{ metric === 'units' ? t('orderTime.display.dailyUnits') : t('orderTime.display.dailyOrders') }}
                </button>
              </div>
            </div>
          </header>

          <!-- Coverage & Provenance Bar (preserved) -->
          <div class="ot-info">
            <div class="ot-info__row">
              <span class="ot-chip ot-chip--brand">{{ scopeChip }}</span>
              <span v-if="orderCoverageChip" class="ot-chip" :class="`ot-chip--${orderCoverageChip.tone}`">{{ orderCoverageChip.text }}</span>
              <span v-if="categoryCoverageChip" class="ot-chip" :class="`ot-chip--${categoryCoverageChip.tone}`">{{ categoryCoverageChip.text }}</span>
              <span v-if="publicationInfo && !isEffectiveOpen" class="ot-chip">{{ publicationInfo.freshnessText }}</span>
              <span class="ot-info__crumb">{{ t('orderTime.crumb') }}</span>
            </div>
            <div v-if="calendarOccurrenceNote" class="ot-cal-note">{{ calendarOccurrenceNote }}</div>
          </div>

          <!-- Non-blocking Category Counts Loading / Error Banner -->
          <div v-if="target === 'category' && categoryCountsLoading" class="ot-banner ot-banner--load" role="status">
            <span class="ot-banner__load-left">
              <span class="ot-load-bar"><span class="ot-load-bar__fill" /></span>
              <span>{{ t('orderTime.banner.catLoading') }}</span>
            </span>
            <button type="button" class="ot-act-btn" @click="cancelCategoryCounts">{{ t('orderTime.banner.catCancel') }}</button>
          </div>
          <div v-else-if="target === 'category' && categoryCountsError !== null" class="ot-banner ot-banner--warn" role="status">
            <span>{{ t('orderTime.banner.catError', { reason: categoryCountsError.reason ?? categoryCountsError.message }) }}</span>
            <button type="button" class="ot-act-btn" @click="retryCategoryCounts">{{ t('state.retry') }}</button>
          </div>

          <div v-if="bootstrapped && optionsError !== null && bodyState !== 'error'" class="ot-banner ot-banner--warn" role="status">
            <span>{{ t('orderTime.notice.optionsFailed', { reason: optionsError.reason ?? optionsError.message }) }}</span>
            <button type="button" class="ot-act-btn" @click="loadOptionsForCountries(apiCountryCodes, false)">{{ t('state.retry') }}</button>
          </div>

          <div v-if="missingHourNotice" class="ot-banner ot-banner--info" role="status">
            <span>{{ missingHourNotice }}</span>
          </div>

          <div v-if="smallSampleNotice" class="ot-banner ot-banner--warn" role="status">
            <span>{{ smallSampleNotice }}</span>
          </div>

          <div v-if="bodyState === 'error'" class="ot-state-pad">
            <StateNotice kind="error" :title="activeErrorTitle" :detail="activeErrorDetail">
              <template #actions>
                <button type="button" class="ot-act-btn" @click="retryCurrent">{{ t('state.retry') }}</button>
              </template>
            </StateNotice>
          </div>

          <div v-else-if="bodyState === 'loading'" class="ot-skel" aria-busy="true">
            <div class="ot-skel__head">{{ t('orderTime.state.loadingBoard') }}</div>
            <div class="ot-skel__bars" />
            <div v-for="r in 7" :key="r" class="ot-skel__row" />
          </div>

          <div v-else-if="bodyState === 'asin-guide'" class="ot-state-pad">
            <StateNotice kind="idle" :title="asinGuideCopy.title" :detail="asinGuideCopy.detail" />
          </div>

          <div v-else-if="bodyState === 'asin-unknown'" class="ot-state-pad">
            <StateNotice
              kind="empty"
              title="未找到该精确子 ASIN"
              :detail="`编号「${asinState.draft}」不在当前可见店铺的商品（listings）或历史订单明细目录中（非观测零单）。请核对 10 位编号或通过片段检索重新选择。`"
            >
              <template #actions>
                <button type="button" class="ot-act-btn" @click="resetAllFilters">{{ t('orderTime.reset') }}</button>
              </template>
            </StateNotice>
          </div>

          <div v-else-if="bodyState === 'no-bounds'" class="ot-state-pad">
            <StateNotice
              kind="unavailable"
              :title="target === 'category' && !categoryId ? '当前暂无可筛选品类' : '当前站点暂无可用自然月/年范围'"
              :detail="
                target === 'category' && !categoryId
                  ? '未获取到可选品类，请切换为全部商品或按精确 ASIN 查看。'
                  : '当前站点缺少已观测订单日期与可用当地时区，暂无法生成自然月/年选项；可切换站点或改看完整自然周。'
              "
            >
              <template #actions>
                <button v-if="periodMode !== 'week'" type="button" class="ot-act-btn" @click="selectDefaultWeeks">{{ t('orderTime.state.switchWeeks') }}</button>
              </template>
            </StateNotice>
          </div>

          <div v-else-if="bodyState === 'no-period'" class="ot-state-pad">
            <StateNotice kind="unavailable" :title="noPeriodCopy.title" :detail="noPeriodCopy.detail">
              <template #actions>
                <button
                  v-if="(queryApplied?.periodMode ?? periodMode) !== 'week' && unavailablePeriod?.reason !== 'unknown-timezone'"
                  type="button"
                  class="ot-act-btn"
                  @click="selectDefaultWeeks"
                >
                  {{ t('orderTime.state.switchWeeks') }}
                </button>
              </template>
            </StateNotice>
          </div>

          <div v-else-if="bodyState === 'empty-orders'" class="ot-state-pad">
            <StateNotice kind="empty" :title="emptyOrdersCopy.title" :detail="emptyOrdersCopy.detail">
              <template #actions>
                <button type="button" class="ot-act-btn" @click="resetAllFilters">{{ t('orderTime.reset') }}</button>
              </template>
            </StateNotice>
          </div>

          <OrderTimeChart
            v-else-if="queryData !== null"
            :current="queryData.current"
            :comparison="queryData.comparison"
            :sites="queryData.sites"
            :metric="metric"
            :display="display"
            :multi-mode="multiMode"
            :heat-view="heatView"
            :selected-cell="drawerTarget"
            @select-cell="openDrawer"
          />
        </section>

        <!-- 24-Hour Rhythm Curve Chart -->
        <OrderTimeCurveChart
          v-if="bodyState === 'chart' && queryData !== null"
          :current="queryData.current"
          :comparison="queryData.comparison"
          :sites="queryData.sites"
          :compare="compare"
          :metric="metric"
          :display="display"
          :multi-mode="multiMode"
          :heat-view="heatView"
        />

        <!-- Right Details Drawer -->
        <OrderTimeDrawer
          :target="drawerTarget"
          :current="queryData?.current ?? null"
          :comparison="queryData?.comparison ?? null"
          :sites="queryData?.sites ?? []"
          :metric="metric"
          :loading="cellLoading"
          :error="cellError"
          :data="cellData"
          @close="closeDrawer"
          @retry="retryDrawerCell"
          @change-site-scope="changeDrawerSiteScope"
        />
      </PageFrame>
    </div>
  </el-config-provider>
</template>

<style scoped>
.ot-sheet {
  display: flex;
  flex-direction: column;
  background: var(--yfn-surface-panel);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  box-shadow: var(--yfn-shadow-panel);
  min-width: 0;
}
.ot-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  min-height: var(--yfn-bar-h);
  padding: 6px var(--yfn-bar-px);
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-panel) var(--yfn-radius-panel) 0 0;
}
.ot-head__main { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; min-width: 0; }
.ot-head__title {
  display: inline-flex; align-items: center; gap: 7px; margin: 0;
  font-size: var(--yfn-fs-md); font-weight: var(--yfn-fw-bold); line-height: 20px; color: var(--yfn-text-primary);
}
.ot-head__title::before { content: ''; width: 3px; height: 13px; border-radius: 2px; background: var(--ot-blue-600); }
.ot-head__fact {
  font-size: var(--yfn-fs-sm); color: var(--yfn-text-body); font-variant-numeric: tabular-nums;
  padding-left: 10px; border-left: 1px solid var(--yfn-border);
}
.ot-head__fact--muted { color: var(--yfn-text-muted); font-size: var(--yfn-fs-xs); }
.ot-head__tools { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; }
.ot-seg {
  display: inline-flex; align-items: stretch; height: 24px;
  border: 1px solid var(--yfn-border-control); border-radius: var(--yfn-radius-md); background: var(--yfn-surface-panel); overflow: hidden;
}
.ot-seg__btn {
  padding: 0 9px; border: 0; border-right: 1px solid var(--yfn-border); background: transparent; color: var(--yfn-text-secondary);
  font: inherit; font-size: var(--yfn-fs-sm); font-weight: var(--yfn-fw-medium); cursor: pointer; white-space: nowrap;
}
.ot-seg__btn:last-child { border-right: 0; }
.ot-seg__btn:hover { background: var(--ot-blue-50); color: var(--ot-blue-700); }
.ot-seg__btn[aria-checked='true'] { background: var(--ot-blue-600); color: var(--yfn-text-inverse); font-weight: var(--yfn-fw-semibold); }
.ot-info {
  display: flex; flex-direction: column; gap: 4px; padding: 6px var(--yfn-bar-px);
  border-bottom: 1px solid var(--yfn-border); background: var(--yfn-surface-panel); font-size: var(--yfn-fs-sm);
}
.ot-info__row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
.ot-info__crumb { color: var(--yfn-text-muted); font-size: var(--yfn-fs-xs); margin-left: auto; }
.ot-chip {
  display: inline-flex; align-items: center; padding: 0 7px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle); color: var(--yfn-text-secondary); font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); line-height: 18px;
}
.ot-chip--brand, .ot-chip--ok { border-color: var(--ot-blue-200); background: var(--ot-blue-50); color: var(--ot-blue-700); }
.ot-chip--warn { border-color: var(--yfn-warning-border); background: var(--yfn-warning-50); color: var(--yfn-warning-600); }
.ot-cal-note { font-size: var(--yfn-fs-xs); color: var(--ot-blue-700); }
.ot-banner { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 10px; padding: 6px var(--yfn-bar-px); font-size: var(--yfn-fs-sm); font-weight: var(--yfn-fw-medium); }
.ot-banner--warn { background: var(--yfn-warning-50); border-bottom: 1px solid var(--yfn-warning-border); color: var(--yfn-warning-600); }
.ot-banner--info, .ot-banner--load { background: var(--ot-blue-50); border-bottom: 1px solid var(--ot-blue-200); color: var(--ot-blue-800); }
.ot-banner__load-left { display: inline-flex; align-items: center; gap: 10px; }
.ot-load-bar { width: 120px; height: 5px; border-radius: 3px; background: var(--ot-blue-100); overflow: hidden; display: inline-block; }
.ot-load-bar__fill { display: block; height: 100%; width: 42%; background: var(--ot-blue-600); animation: ot-slide 1.2s ease-in-out infinite; }
@keyframes ot-slide { 0% { transform: translateX(-100%); } 100% { transform: translateX(260%); } }
.ot-act-btn {
  height: 24px; padding: 0 10px; border: 1px solid var(--yfn-border-control); border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-panel); color: var(--yfn-text-primary); font: inherit; font-size: var(--yfn-fs-sm); cursor: pointer;
}
.ot-act-btn:hover { border-color: var(--ot-blue-600); color: var(--ot-blue-700); background: var(--ot-blue-50); }
.ot-state-pad { padding: 14px var(--yfn-bar-px); }
.ot-skel { display: flex; flex-direction: column; gap: 6px; padding: 12px var(--yfn-bar-px) 16px; }
.ot-skel__head { font-size: var(--yfn-fs-xs); color: var(--yfn-text-muted); font-weight: var(--yfn-fw-semibold); }
.ot-skel__bars, .ot-skel__row { border-radius: var(--yfn-radius-sm); background: var(--yfn-skel-base); }
.ot-skel__bars { height: 82px; }
.ot-skel__row { height: 34px; }
</style>
