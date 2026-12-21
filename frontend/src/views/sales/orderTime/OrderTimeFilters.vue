<script lang="ts">
export type AsinFilterStatus =
  | 'blank'
  | 'searching'
  | 'partial'
  | 'no-candidates'
  | 'invalid-format'
  | 'verifying'
  | 'unknown'
  | 'error'
  | 'applied'

export interface AsinFilterState {
  status: AsinFilterStatus
  draft: string
  asin: string | null
  matchCount: number
  errorMessage: string | null
}
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId } from 'vue'
import { toApiError } from '../../../api/http'
import {
  compactDateRanges,
  describeCountryOption,
  fetchOrderTimeAsins,
  type CalendarPeriodChoice,
  type OrderTimeCategoryOption,
  type OrderTimeCompareMode,
  type OrderTimeCountryOption,
  type OrderTimeMetric,
  type OrderTimePeriodMode,
  type OrderTimePromotionOption,
  type OrderTimeTarget,
  type OrderTimeWeeks,
} from '../../../api/salesOrderTime'
import { t } from '../../../i18n'
import { categoryDisplayName } from '../../../utils/categoryLabel'
import { orderCategories } from '../salesCategories'
import './orderTimeFilters.css'

const props = defineProps<{
  selectedCountries: readonly string[]
  countries: readonly OrderTimeCountryOption[]
  target: OrderTimeTarget
  categoryId: string
  categories: readonly OrderTimeCategoryOption[]
  categoryCounts: ReadonlyMap<string, number> | null
  categoryCountsLoading: boolean
  categoryCountsError: string | null
  periodMode: OrderTimePeriodMode
  weeks: OrderTimeWeeks
  monthFrom: string
  monthTo: string
  monthChoices: readonly CalendarPeriodChoice[]
  yearFrom: string
  yearTo: string
  yearChoices: readonly CalendarPeriodChoice[]
  periodDateNote: string
  compare: OrderTimeCompareMode
  metric: OrderTimeMetric
  excludePromotions: boolean
  promotions: readonly OrderTimePromotionOption[]
  checkedPromotionIds: readonly string[]
  excludedDates: readonly string[]
  comparisonExcludedDates: readonly string[]
  activeCalendarDays: number | null
  optionsLoading: boolean
}>()

const emit = defineEmits<{
  'update:selectedCountries': [codes: string[]]
  'update:target': [target: OrderTimeTarget]
  'update:categoryId': [categoryId: string]
  retryCategoryCounts: []
  cancelCategoryCounts: []
  'update:periodMode': [mode: OrderTimePeriodMode]
  'update:weeks': [weeks: OrderTimeWeeks]
  'update:monthRange': [range: { from: string; to: string }]
  'update:yearRange': [range: { from: string; to: string }]
  'update:compare': [compare: OrderTimeCompareMode]
  'update:metric': [metric: OrderTimeMetric]
  'update:excludePromotions': [on: boolean]
  togglePromotionId: [id: string, checked: boolean]
  asinStateChange: [state: AsinFilterState]
  reset: []
}>()

const uid = useId()
const fid = (suffix: string): string => `${uid}-${suffix}`
const WEEK_OPTIONS: readonly OrderTimeWeeks[] = [4, 8, 12]

function fmtInt(n: number): string {
  return Math.round(n).toLocaleString('zh-CN')
}

interface CountryItem {
  code: string
  name: string
  display: string
  matchTerms: string[]
}

const countryItems = computed<CountryItem[]>(() => {
  const list: CountryItem[] = []
  for (const c of props.countries) {
    if (c.code === 'ALL') continue
    const desc = describeCountryOption(c.code, c.label)
    const terms = new Set<string>([desc.code.toLowerCase(), desc.primaryName.toLowerCase(), desc.display.toLowerCase()])
    if (desc.sourceLabel !== '') terms.add(desc.sourceLabel.toLowerCase())
    if (desc.zhName !== null) terms.add(desc.zhName.toLowerCase())
    list.push({ code: desc.code, name: desc.primaryName, display: desc.display, matchTerms: [...terms] })
  }
  return list
})

const siteMenuWrapEl = ref<HTMLElement | null>(null)
const catMenuWrapEl = ref<HTMLElement | null>(null)
const rulesWrapEl = ref<HTMLElement | null>(null)
const siteOpen = ref(false)
const catOpen = ref(false)
const rulesOpen = ref(false)
const siteSearch = ref('')
const catSearch = ref('')

const allSitesSelected = computed(
  () => countryItems.value.length > 0 && props.selectedCountries.length >= countryItems.value.length,
)

const filteredCountries = computed<CountryItem[]>(() => {
  const q = siteSearch.value.trim().toLowerCase()
  if (!q) return countryItems.value
  return countryItems.value.filter((item) => item.matchTerms.some((term) => term.includes(q)))
})

const siteSummary = computed<{ badge: string | null; text: string }>(() => {
  const total = countryItems.value.length
  const sel = props.selectedCountries
  if (total > 0 && sel.length >= total) {
    return { badge: t('filter.all'), text: t('orderTime.filter.allSitesCount', { count: total }) }
  }
  if (sel.length === 1) {
    const found = countryItems.value.find((c) => c.code === sel[0])
    return { badge: null, text: found?.display ?? sel[0]! }
  }
  if (sel.length === 0) {
    return { badge: t('filter.all'), text: t('orderTime.filter.allSites') }
  }
  const preview = sel.slice(0, 3).join(' + ')
  const extra = sel.length > 3 ? ` +${sel.length - 3}` : ''
  return { badge: t('orderTime.filter.sitesBadge', { count: sel.length }), text: `${preview}${extra}` }
})

function toggleSiteMenu(): void {
  siteOpen.value = !siteOpen.value
  if (siteOpen.value) {
    catOpen.value = false
    rulesOpen.value = false
  }
}

function toggleSite(code: string): void {
  const set = new Set(props.selectedCountries)
  if (set.has(code)) {
    if (set.size <= 1) return
    set.delete(code)
  } else {
    set.add(code)
  }
  const ordered = countryItems.value.map((c) => c.code).filter((c) => set.has(c))
  emit('update:selectedCountries', ordered.length > 0 ? ordered : [code])
}

function selectAllSites(): void {
  const all = countryItems.value.map((c) => c.code)
  if (all.length > 0) emit('update:selectedCountries', all)
}

function selectOnlySite(code: string): void {
  emit('update:selectedCountries', [code])
  siteOpen.value = false
}

// ---------------- Async Sorted Category Model ----------------
interface CategoryListEntry {
  id: string
  display: string
  pathText: string
  level: number
  orders: number | null
  orderIdx: number
}

const baseCategoryEntries = computed<CategoryListEntry[]>(() => {
  const rows = orderCategories(
    props.categories.map((cat) => ({
      id: cat.id,
      label: cat.label,
      source: 'orderTime',
      parentId: cat.parentId,
    })),
  )
  return rows.map((row, idx) => ({
    id: row.option.id,
    display: categoryDisplayName(row.option.label),
    pathText: row.path.map(categoryDisplayName).join(' / '),
    level: row.level,
    orders: props.categoryCounts !== null ? (props.categoryCounts.get(row.option.id) ?? 0) : null,
    orderIdx: idx,
  }))
})

const activeCategoryEntry = computed<CategoryListEntry | null>(
  () => baseCategoryEntries.value.find((e) => e.id === props.categoryId) ?? baseCategoryEntries.value[0] ?? null,
)

const filteredCategoryGroups = computed<{ active: CategoryListEntry[]; zero: CategoryListEntry[] }>(() => {
  const q = catSearch.value.trim().toLowerCase()
  const matched = baseCategoryEntries.value.filter(
    (e) => !q || e.display.toLowerCase().includes(q) || e.pathText.toLowerCase().includes(q),
  )
  if (props.categoryCounts === null) {
    return { active: matched, zero: [] }
  }
  const active = matched
    .filter((e) => (e.orders ?? 0) > 0)
    .sort((a, b) => (b.orders ?? 0) - (a.orders ?? 0) || a.orderIdx - b.orderIdx)
  const zero = matched.filter((e) => (e.orders ?? 0) <= 0)
  return { active, zero }
})

function toggleCatMenu(): void {
  if (baseCategoryEntries.value.length === 0 && !props.optionsLoading) return
  catOpen.value = !catOpen.value
  if (catOpen.value) {
    siteOpen.value = false
    rulesOpen.value = false
  }
}

function chooseCategory(id: string): void {
  catOpen.value = false
  if (id !== props.categoryId) emit('update:categoryId', id)
}

// ---------------- Searchable Paged ASIN Combobox ----------------
const ASCII_ALNUM_1_10 = /^[A-Z0-9]{1,10}$/
const knownAsins = new Set<string>()
const asinWrapEl = ref<HTMLElement | null>(null)
const asinInputEl = ref<HTMLInputElement | null>(null)
const asinText = ref('')
const asinStatus = ref<AsinFilterStatus>('blank')
const asinCommitted = ref<string | null>(null)
const lastConfirmedAsin = ref<string | null>(null)
const asinSuggestions = ref<string[]>([])
const asinNextCursor = ref<string | null>(null)
const asinLoadingMore = ref(false)
const asinPageError = ref<string | null>(null)
const asinErrorMsg = ref<string | null>(null)
const asinOpen = ref(false)
const asinActiveIdx = ref(-1)
const asinComposing = ref(false)
let asinPendingSelect = false
let asinSearchQuery = ''
let asinAbort: AbortController | null = null
let asinTimer: ReturnType<typeof setTimeout> | null = null
let asinSeq = 0

function cancelAsinPending(): void {
  if (asinTimer !== null) {
    clearTimeout(asinTimer)
    asinTimer = null
  }
  if (asinAbort !== null) {
    asinAbort.abort()
    asinAbort = null
  }
  asinLoadingMore.value = false
}

function emitAsinState(): void {
  emit('asinStateChange', {
    status: asinStatus.value,
    draft: asinText.value.trim(),
    asin: asinCommitted.value,
    matchCount: asinSuggestions.value.length,
    errorMessage: asinErrorMsg.value,
  })
}

function closeAsinDropdown(): void {
  asinOpen.value = false
  asinActiveIdx.value = -1
}

function commitKnownAsin(code: string): void {
  const upper = code.trim().toUpperCase()
  cancelAsinPending()
  asinSeq += 1
  knownAsins.add(upper)
  asinText.value = upper
  asinCommitted.value = upper
  lastConfirmedAsin.value = upper
  asinStatus.value = 'applied'
  asinErrorMsg.value = null
  asinPageError.value = null
  closeAsinDropdown()
  emitAsinState()
}

async function runExactVerify(upper: string): Promise<void> {
  cancelAsinPending()
  const ticket = ++asinSeq
  const ctrl = new AbortController()
  asinAbort = ctrl
  asinCommitted.value = null
  asinStatus.value = 'verifying'
  asinErrorMsg.value = null
  closeAsinDropdown()
  emitAsinState()
  try {
    const res = await fetchOrderTimeAsins({ q: upper, mode: 'exact' }, ctrl.signal)
    if (ticket !== asinSeq) return
    if (res.items.length > 0) commitKnownAsin(res.items[0]!)
    else {
      asinStatus.value = 'unknown'
      emitAsinState()
    }
  } catch (caught) {
    if (ticket !== asinSeq) return
    const err = toApiError(caught)
    if (err.kind === 'aborted') return
    asinStatus.value = 'error'
    asinErrorMsg.value = err.reason ?? err.message
    emitAsinState()
  } finally {
    if (ticket === asinSeq) asinAbort = null
  }
}

async function runFragmentSearch(upper: string): Promise<void> {
  const ticket = ++asinSeq
  const ctrl = new AbortController()
  asinAbort = ctrl
  try {
    const res = await fetchOrderTimeAsins({ q: upper, mode: 'search' }, ctrl.signal)
    if (ticket !== asinSeq) return
    for (const item of res.items) knownAsins.add(item)
    asinSearchQuery = upper
    asinSuggestions.value = res.items
    asinNextCursor.value = res.nextCursor
    asinPageError.value = null
    asinActiveIdx.value = res.items.length > 0 ? 0 : -1
    asinStatus.value = res.items.length > 0 ? 'partial' : 'no-candidates'
    asinOpen.value = true
    emitAsinState()
  } catch (caught) {
    if (ticket !== asinSeq) return
    const err = toApiError(caught)
    if (err.kind === 'aborted') return
    asinStatus.value = 'error'
    asinErrorMsg.value = err.reason ?? err.message
    emitAsinState()
  } finally {
    if (ticket === asinSeq) asinAbort = null
  }
}

async function loadMoreAsins(): Promise<void> {
  const cursor = asinNextCursor.value
  const q = asinSearchQuery
  if (!cursor || !q || asinLoadingMore.value) return
  if (asinAbort !== null) asinAbort.abort()
  const ticket = ++asinSeq
  const ctrl = new AbortController()
  asinAbort = ctrl
  asinLoadingMore.value = true
  asinPageError.value = null
  try {
    const res = await fetchOrderTimeAsins({ q, mode: 'search', after: cursor }, ctrl.signal)
    if (ticket !== asinSeq || q !== asinSearchQuery) return
    const merged = [...asinSuggestions.value]
    const seen = new Set(merged)
    for (const item of res.items) {
      knownAsins.add(item)
      if (!seen.has(item)) {
        seen.add(item)
        merged.push(item)
      }
    }
    asinSuggestions.value = merged
    asinNextCursor.value = res.nextCursor
    asinLoadingMore.value = false
    emitAsinState()
  } catch (caught) {
    if (ticket !== asinSeq) return
    const err = toApiError(caught)
    asinLoadingMore.value = false
    if (err.kind === 'aborted') return
    asinPageError.value = err.reason ?? err.message
  } finally {
    if (ticket === asinSeq) asinAbort = null
  }
}

function handleAsinDraft(raw: string): void {
  asinText.value = raw
  const trimmed = raw.trim()
  cancelAsinPending()
  asinSeq += 1
  asinErrorMsg.value = null
  asinPageError.value = null

  if (trimmed === '') {
    asinSearchQuery = ''
    asinSuggestions.value = []
    asinNextCursor.value = null
    asinCommitted.value = null
    asinStatus.value = 'blank'
    closeAsinDropdown()
    emitAsinState()
    return
  }

  const upper = trimmed.toUpperCase()
  if (!ASCII_ALNUM_1_10.test(upper)) {
    asinSearchQuery = ''
    asinSuggestions.value = []
    asinNextCursor.value = null
    asinCommitted.value = null
    asinStatus.value = 'invalid-format'
    closeAsinDropdown()
    emitAsinState()
    return
  }

  if (upper.length === 10) {
    asinSearchQuery = ''
    asinSuggestions.value = []
    asinNextCursor.value = null
    if (knownAsins.has(upper)) commitKnownAsin(upper)
    else void runExactVerify(upper)
    return
  }

  asinSearchQuery = upper
  asinSuggestions.value = []
  asinNextCursor.value = null
  asinCommitted.value = null
  asinStatus.value = 'searching'
  asinActiveIdx.value = -1
  asinOpen.value = true
  emitAsinState()
  asinTimer = setTimeout(() => {
    asinTimer = null
    void runFragmentSearch(upper)
  }, 120)
}

function onAsinFocus(): void {
  if (asinStatus.value === 'applied' && asinCommitted.value !== null) {
    asinInputEl.value?.select()
    asinPendingSelect = true
  } else if (asinSuggestions.value.length > 0 || asinStatus.value === 'searching') {
    asinOpen.value = true
  }
}

function onAsinMouseup(event: MouseEvent): void {
  if (!asinPendingSelect) return
  asinPendingSelect = false
  event.preventDefault()
  asinInputEl.value?.select()
}

function onAsinInput(event: Event): void {
  asinPendingSelect = false
  const val = (event.target as HTMLInputElement).value
  if (asinComposing.value) {
    asinText.value = val
    return
  }
  handleAsinDraft(val)
}

function onAsinCompEnd(event: CompositionEvent): void {
  asinComposing.value = false
  handleAsinDraft((event.target as HTMLInputElement).value)
}

function restoreLastAsin(): boolean {
  if (lastConfirmedAsin.value === null) return false
  commitKnownAsin(lastConfirmedAsin.value)
  return true
}

function onAsinKeydown(event: KeyboardEvent): void {
  asinPendingSelect = false
  if (event.isComposing || asinComposing.value) return
  const list = asinSuggestions.value
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    if (!asinOpen.value) {
      if (list.length > 0) {
        asinOpen.value = true
        asinActiveIdx.value = Math.max(0, asinActiveIdx.value)
      }
      return
    }
    if (list.length === 0) return
    if (event.key === 'ArrowDown' && asinActiveIdx.value === list.length - 1 && asinNextCursor.value !== null) {
      void loadMoreAsins()
      return
    }
    const delta = event.key === 'ArrowDown' ? 1 : list.length - 1
    asinActiveIdx.value = asinActiveIdx.value < 0 ? 0 : (asinActiveIdx.value + delta) % list.length
  } else if (event.key === 'Enter') {
    event.preventDefault()
    if (asinOpen.value && asinActiveIdx.value >= 0 && list[asinActiveIdx.value]) {
      commitKnownAsin(list[asinActiveIdx.value]!)
    } else {
      const upper = asinText.value.trim().toUpperCase()
      if (upper.length === 10 && ASCII_ALNUM_1_10.test(upper)) {
        if (knownAsins.has(upper)) commitKnownAsin(upper)
        else void runExactVerify(upper)
      }
    }
  } else if (event.key === 'Escape') {
    if (asinStatus.value !== 'applied' && restoreLastAsin()) {
      event.preventDefault()
      event.stopPropagation()
    } else if (asinOpen.value) {
      event.preventDefault()
      event.stopPropagation()
      closeAsinDropdown()
    }
  } else if (event.key === 'Tab') {
    closeAsinDropdown()
    if (asinStatus.value === 'applied' && asinCommitted.value !== null) asinText.value = asinCommitted.value
  }
}

function onAsinFocusOut(event: FocusEvent): void {
  asinPendingSelect = false
  const next = event.relatedTarget as Node | null
  if (!next || !asinWrapEl.value?.contains(next)) {
    closeAsinDropdown()
    if (asinStatus.value === 'applied' && asinCommitted.value !== null) asinText.value = asinCommitted.value
  }
}

function toggleAsinDropdown(): void {
  if (asinOpen.value) {
    closeAsinDropdown()
    return
  }
  asinInputEl.value?.focus()
  if (asinSuggestions.value.length > 0) {
    asinOpen.value = true
    asinActiveIdx.value = Math.max(0, asinActiveIdx.value)
    return
  }
  const upper = asinText.value.trim().toUpperCase()
  if (ASCII_ALNUM_1_10.test(upper)) {
    asinOpen.value = true
    void runFragmentSearch(upper.length === 10 ? upper.slice(0, 6) : upper)
  }
}

function onMonthFromChange(event: Event): void {
  const from = (event.target as HTMLSelectElement).value
  const to = props.monthTo === '' || from > props.monthTo ? from : props.monthTo
  emit('update:monthRange', { from, to })
}

function onMonthToChange(event: Event): void {
  const to = (event.target as HTMLSelectElement).value
  const from = props.monthFrom === '' || to < props.monthFrom ? to : props.monthFrom
  emit('update:monthRange', { from, to })
}

function onYearFromChange(event: Event): void {
  const from = (event.target as HTMLSelectElement).value
  const to = props.yearTo === '' || from > props.yearTo ? from : props.yearTo
  emit('update:yearRange', { from, to })
}

function onYearToChange(event: Event): void {
  const to = (event.target as HTMLSelectElement).value
  const from = props.yearFrom === '' || to < props.yearFrom ? to : props.yearFrom
  emit('update:yearRange', { from, to })
}

function formatPromoSpan(start: string, end: string): string {
  if (start === end) return start
  if (start.slice(0, 4) === end.slice(0, 4)) return `${start}~${end.slice(5)}`
  return `${start}~${end}`
}

const excludedDatesCompact = computed(() => compactDateRanges(props.excludedDates).join(', '))
const cmpExcludedDatesCompact = computed(() => compactDateRanges(props.comparisonExcludedDates).join(', '))

function retryAsinCheck(): void {
  handleAsinDraft(asinText.value)
}

function resetAsinState(): void {
  cancelAsinPending()
  asinSeq += 1
  asinSearchQuery = ''
  asinText.value = ''
  asinCommitted.value = null
  lastConfirmedAsin.value = null
  asinSuggestions.value = []
  asinNextCursor.value = null
  asinErrorMsg.value = null
  asinPageError.value = null
  asinStatus.value = 'blank'
  siteSearch.value = ''
  catSearch.value = ''
  siteOpen.value = false
  catOpen.value = false
  rulesOpen.value = false
  closeAsinDropdown()
  emitAsinState()
}

function markAsinUnknown(code: string): void {
  const upper = code.trim().toUpperCase()
  knownAsins.delete(upper)
  if (lastConfirmedAsin.value === upper) lastConfirmedAsin.value = null
  asinText.value = upper
  asinCommitted.value = null
  asinStatus.value = 'unknown'
  emitAsinState()
}

function onDocClick(event: MouseEvent): void {
  const targetNode = event.target as Node | null
  if (!targetNode) return
  if (siteOpen.value && !siteMenuWrapEl.value?.contains(targetNode)) siteOpen.value = false
  if (catOpen.value && !catMenuWrapEl.value?.contains(targetNode)) catOpen.value = false
  if (rulesOpen.value && !rulesWrapEl.value?.contains(targetNode)) rulesOpen.value = false
}

function onDocKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    siteOpen.value = false
    catOpen.value = false
    rulesOpen.value = false
  }
}

onMounted(() => {
  document.addEventListener('click', onDocClick)
  document.addEventListener('keydown', onDocKeydown)
})

onBeforeUnmount(() => {
  cancelAsinPending()
  document.removeEventListener('click', onDocClick)
  document.removeEventListener('keydown', onDocKeydown)
})

defineExpose({ retryAsinCheck, resetAsinState, markAsinUnknown })
</script>

<template>
  <div class="sfb otf" role="search" :aria-label="t('query.filters')">
    <div class="otf__row">
      <!-- 1. Multi-select Site Dropdown (all 10 sites) -->
      <div ref="siteMenuWrapEl" class="otf-field">
        <label class="otf-field__lbl" :for="fid('site')">{{ t('orderTime.filter.sites') }}</label>
        <button
          :id="fid('site')"
          type="button"
          class="otf-trigger"
          :class="{ 'is-open': siteOpen }"
          :aria-expanded="siteOpen ? 'true' : 'false'"
          @click="toggleSiteMenu"
        >
          <span v-if="siteSummary.badge" class="otf-badge">{{ siteSummary.badge }}</span>
          <span class="otf-trigger__txt">{{ siteSummary.text }}</span>
          <span class="otf-trigger__caret" aria-hidden="true">▾</span>
        </button>
        <div v-if="siteOpen" class="otf-dd" role="dialog" :aria-label="t('orderTime.filter.sites')">
          <div class="otf-dd__head">
            <input
              v-model="siteSearch"
              type="text"
              class="otf-dd__search"
              :placeholder="t('orderTime.filter.siteSearch')"
              autocomplete="off"
            />
          </div>
          <div class="otf-dd__quick">
            <span>{{ t('orderTime.filter.siteSelectedCount', { selected: allSitesSelected ? countryItems.length : selectedCountries.length, total: countryItems.length }) }}</span>
            <button type="button" class="otf-link" @click="selectAllSites">{{ t('orderTime.filter.allSites') }}</button>
          </div>
          <div class="otf-dd__list">
            <div v-if="filteredCountries.length === 0" class="otf-dd__empty">{{ t('orderTime.filter.siteNoMatch') }}</div>
            <div
              v-for="item in filteredCountries"
              :key="item.code"
              class="otf-dd__opt"
              :class="{ 'is-selected': selectedCountries.includes(item.code) }"
            >
              <label class="otf-dd__left" style="cursor: pointer">
                <input
                  type="checkbox"
                  :checked="selectedCountries.includes(item.code)"
                  :disabled="selectedCountries.includes(item.code) && selectedCountries.length <= 1"
                  @change="toggleSite(item.code)"
                />
                <span class="otf-dd__code">{{ item.code }}</span>
                <span class="otf-dd__name">{{ item.name }}</span>
              </label>
              <button type="button" class="otf-link" @click="selectOnlySite(item.code)">{{ t('orderTime.filter.siteOnly') }}</button>
            </div>
          </div>
        </div>
      </div>

      <!-- 2. Scope Target -->
      <div class="otf-field">
        <label class="otf-field__lbl" :for="fid('target')">{{ t('orderTime.filter.target') }}</label>
        <select
          :id="fid('target')"
          class="otf-ctl"
          :value="target"
          @change="emit('update:target', ($event.target as HTMLSelectElement).value as OrderTimeTarget)"
        >
          <option value="all">{{ t('orderTime.filter.targetAll') }}</option>
          <option value="category">{{ t('orderTime.filter.targetCategory') }}</option>
          <option value="asin">{{ t('orderTime.filter.targetAsin') }}</option>
        </select>
      </div>

      <!-- 3. Async Sorted Category Dropdown (zero-order grouped & disabled) -->
      <div v-if="target === 'category'" ref="catMenuWrapEl" class="otf-field">
        <label class="otf-field__lbl" :for="fid('cat')">{{ t('orderTime.filter.category') }}</label>
        <button
          :id="fid('cat')"
          type="button"
          class="otf-trigger otf-trigger--cat"
          :class="{ 'is-open': catOpen }"
          :disabled="baseCategoryEntries.length === 0 && !optionsLoading"
          :aria-expanded="catOpen ? 'true' : 'false'"
          @click="toggleCatMenu"
        >
          <span class="otf-trigger__txt">{{ activeCategoryEntry ? activeCategoryEntry.display : t('orderTime.filter.catEmpty') }}</span>
          <span v-if="categoryCountsLoading" class="otf-badge">…</span>
          <span v-else-if="activeCategoryEntry && activeCategoryEntry.orders !== null" class="otf-badge">
            {{ t('orderTime.filter.catOrdersBadge', { orders: fmtInt(activeCategoryEntry.orders) }) }}
          </span>
          <span class="otf-trigger__caret" aria-hidden="true">▾</span>
        </button>

        <div v-if="catOpen" class="otf-dd otf-dd--cat" role="dialog" :aria-label="t('orderTime.filter.category')">
          <div class="otf-dd__head">
            <input
              v-model="catSearch"
              type="text"
              class="otf-dd__search"
              :placeholder="t('orderTime.filter.catSearch')"
              autocomplete="off"
            />
          </div>

          <div v-if="categoryCountsLoading" class="otf-dd__quick">
            <span>{{ t('orderTime.filter.catLoading') }}</span>
            <button type="button" class="otf-link" @click="emit('cancelCategoryCounts')">{{ t('orderTime.banner.catCancel') }}</button>
          </div>
          <div v-else-if="categoryCountsError !== null" class="otf-dd__quick otf-dd__quick--err">
            <span :title="categoryCountsError">{{ t('orderTime.filter.catFailed') }}</span>
            <button type="button" class="otf-link" @click="emit('retryCategoryCounts')">{{ t('state.retry') }}</button>
          </div>

          <div class="otf-dd__list" role="listbox">
            <div
              v-if="filteredCategoryGroups.active.length === 0 && filteredCategoryGroups.zero.length === 0"
              class="otf-dd__empty"
            >
              {{ t('orderTime.filter.catEmpty') }}
            </div>

            <button
              v-for="entry in filteredCategoryGroups.active"
              :key="entry.id"
              type="button"
              class="otf-dd__opt"
              :class="{ 'is-selected': entry.id === categoryId }"
              role="option"
              :aria-selected="entry.id === categoryId ? 'true' : 'false'"
              :title="entry.pathText"
              @click="chooseCategory(entry.id)"
            >
              <span class="otf-dd__left" :style="categoryCounts === null && entry.level > 0 ? { paddingInlineStart: `${entry.level * 12}px` } : undefined">
                <span class="otf-dd__name">{{ entry.display }}</span>
              </span>
              <span v-if="entry.orders !== null" class="otf-dd__count">{{ fmtInt(entry.orders) }} {{ t('orderTime.unit.orders') }}</span>
            </button>

            <template v-if="filteredCategoryGroups.zero.length > 0">
              <div class="otf-dd__divider">{{ t('orderTime.filter.catZeroGroup') }}</div>
              <button
                v-for="entry in filteredCategoryGroups.zero"
                :key="entry.id"
                type="button"
                class="otf-dd__opt otf-dd__opt--zero"
                :class="{ 'is-selected': entry.id === categoryId }"
                disabled
                aria-disabled="true"
                :title="entry.pathText"
              >
                <span class="otf-dd__left">
                  <span class="otf-dd__name">{{ entry.display }}</span>
                </span>
                <span class="otf-dd__count">0 {{ t('orderTime.unit.orders') }}</span>
              </button>
            </template>
          </div>

          <div class="otf-dd__foot">
            <span>{{ t('orderTime.filter.catDefaultHint') }}</span>
          </div>
        </div>
      </div>

      <!-- 4. Exact / Fragment Searchable ASIN Combobox -->
      <div v-show="target === 'asin'" class="otf-field">
        <label class="otf-field__lbl" :for="fid('asin')">{{ t('orderTime.filter.asin') }}</label>
        <div ref="asinWrapEl" class="otf-cb" @focusout="onAsinFocusOut">
          <input
            :id="fid('asin')"
            ref="asinInputEl"
            class="otf-input otf-input--asin otf-cb__input"
            type="text"
            role="combobox"
            aria-autocomplete="list"
            :aria-expanded="asinOpen ? 'true' : 'false'"
            :aria-controls="fid('asin-list')"
            :aria-activedescendant="asinOpen && asinActiveIdx >= 0 ? fid(`asin-opt-${asinActiveIdx}`) : undefined"
            :value="asinText"
            :placeholder="t('orderTime.filter.asinPlaceholder')"
            autocomplete="off"
            spellcheck="false"
            @focus="onAsinFocus"
            @mouseup="onAsinMouseup"
            @compositionstart="asinComposing = true"
            @compositionend="onAsinCompEnd"
            @input="onAsinInput"
            @keydown="onAsinKeydown"
          />
          <button type="button" class="otf-cb__toggle" tabindex="-1" :aria-label="t('orderTime.filter.asin')" @mousedown.prevent @click="toggleAsinDropdown">▼</button>
          <ul v-show="asinOpen" :id="fid('asin-list')" class="otf-cb__list" role="listbox">
            <li v-if="asinStatus === 'searching' && asinSuggestions.length === 0" class="otf-dd__empty" role="presentation">{{ t('orderTime.filter.asinSearching') }}</li>
            <li v-else-if="asinSuggestions.length === 0" class="otf-dd__empty" role="presentation">{{ t('orderTime.filter.asinNoMatch') }}</li>
            <li
              v-for="(code, idx) in asinSuggestions"
              :id="fid(`asin-opt-${idx}`)"
              :key="code"
              class="otf-cb__opt"
              :class="{ 'is-active': idx === asinActiveIdx }"
              role="option"
              :aria-selected="asinCommitted === code ? 'true' : 'false'"
              @mouseenter="asinActiveIdx = idx"
              @mousedown.prevent="commitKnownAsin(code)"
            >
              {{ code }}
            </li>
            <li v-if="asinNextCursor !== null" class="otf-cb__more-wrap" role="presentation">
              <button type="button" class="otf-cb__more" :disabled="asinLoadingMore" @mousedown.prevent="loadMoreAsins">
                {{ asinLoadingMore ? t('orderTime.filter.asinLoadingMore') : t('orderTime.filter.asinLoadMore', { count: asinSuggestions.length }) }}
              </button>
              <span v-if="asinPageError" class="otf-cb__err">{{ asinPageError }}</span>
            </li>
          </ul>
        </div>
      </div>

      <!-- 5. Time Range (Week / Month / Year) -->
      <div class="otf-field">
        <span class="otf-field__lbl">{{ t('orderTime.filter.period') }}</span>
        <div class="otf-inline">
          <div class="otf-seg" role="radiogroup" :aria-label="t('orderTime.filter.period')">
            <button type="button" class="otf-seg__btn" role="radio" :aria-checked="periodMode === 'week' ? 'true' : 'false'" @click="emit('update:periodMode', 'week')">{{ t('orderTime.filter.modeWeek') }}</button>
            <button type="button" class="otf-seg__btn" role="radio" :aria-checked="periodMode === 'month' ? 'true' : 'false'" @click="emit('update:periodMode', 'month')">{{ t('orderTime.filter.modeMonth') }}</button>
            <button type="button" class="otf-seg__btn" role="radio" :aria-checked="periodMode === 'year' ? 'true' : 'false'" @click="emit('update:periodMode', 'year')">{{ t('orderTime.filter.modeYear') }}</button>
          </div>

          <div v-if="periodMode === 'week'" class="otf-seg" role="radiogroup">
            <button
              v-for="w in WEEK_OPTIONS"
              :key="w"
              type="button"
              class="otf-seg__btn"
              role="radio"
              :aria-checked="weeks === w ? 'true' : 'false'"
              @click="emit('update:weeks', w)"
            >
              {{ t('orderTime.filter.weeksN', { weeks: w }) }}
            </button>
          </div>

          <div v-else-if="periodMode === 'month'" class="otf-inline">
            <select class="otf-ctl otf-ctl--ym" :disabled="monthChoices.length === 0" :value="monthFrom" @change="onMonthFromChange">
              <option v-if="monthChoices.length === 0" value="">{{ t('orderTime.filter.noMonths') }}</option>
              <option v-for="mc in monthChoices" :key="mc.value" :value="mc.value">{{ mc.label }}</option>
            </select>
            <span class="otf-range-sep" aria-hidden="true">{{ t('orderTime.filter.rangeTo') }}</span>
            <select class="otf-ctl otf-ctl--ym" :disabled="monthChoices.length === 0" :value="monthTo" @change="onMonthToChange">
              <option v-if="monthChoices.length === 0" value="">{{ t('orderTime.filter.noMonths') }}</option>
              <option v-for="mc in monthChoices" :key="mc.value" :value="mc.value">{{ mc.label }}</option>
            </select>
          </div>

          <div v-else class="otf-inline">
            <select class="otf-ctl otf-ctl--yr" :disabled="yearChoices.length === 0" :value="yearFrom" @change="onYearFromChange">
              <option v-if="yearChoices.length === 0" value="">{{ t('orderTime.filter.noYears') }}</option>
              <option v-for="yc in yearChoices" :key="yc.value" :value="yc.value">{{ yc.label }}</option>
            </select>
            <span class="otf-range-sep" aria-hidden="true">{{ t('orderTime.filter.rangeTo') }}</span>
            <select class="otf-ctl otf-ctl--yr" :disabled="yearChoices.length === 0" :value="yearTo" @change="onYearToChange">
              <option v-if="yearChoices.length === 0" value="">{{ t('orderTime.filter.noYears') }}</option>
              <option v-for="yc in yearChoices" :key="yc.value" :value="yc.value">{{ yc.label }}</option>
            </select>
          </div>

          <span v-if="periodDateNote" class="otf-date-note">{{ periodDateNote }}</span>
        </div>
      </div>

      <!-- 6. Comparison Period -->
      <div class="otf-field">
        <span class="otf-field__lbl">{{ t('orderTime.filter.compare') }}</span>
        <div class="otf-seg" role="radiogroup" :aria-label="t('orderTime.filter.compare')">
          <button type="button" class="otf-seg__btn" role="radio" :aria-checked="compare === 'none' ? 'true' : 'false'" @click="emit('update:compare', 'none')">{{ t('orderTime.filter.cmpNone') }}</button>
          <button type="button" class="otf-seg__btn" role="radio" :aria-checked="compare === 'previous' ? 'true' : 'false'" @click="emit('update:compare', 'previous')">{{ t('orderTime.filter.cmpPrevious') }}</button>
          <button type="button" class="otf-seg__btn" role="radio" :aria-checked="compare === 'lastYear' ? 'true' : 'false'" @click="emit('update:compare', 'lastYear')">{{ t('orderTime.filter.cmpLastYear') }}</button>
        </div>
      </div>

      <!-- 7. Global Metric (Orders / Units — placed above KPIs so top controls govern KPIs + charts) -->
      <div class="otf-field">
        <span class="otf-field__lbl">{{ t('orderTime.filter.metric') }}</span>
        <div class="otf-seg" role="radiogroup" :aria-label="t('orderTime.filter.metric')">
          <button type="button" class="otf-seg__btn" role="radio" :aria-checked="metric === 'orders' ? 'true' : 'false'" @click="emit('update:metric', 'orders')">{{ t('orderTime.filter.metricOrders') }}</button>
          <button type="button" class="otf-seg__btn" role="radio" :aria-checked="metric === 'units' ? 'true' : 'false'" @click="emit('update:metric', 'units')">{{ t('orderTime.filter.metricUnits') }}</button>
        </div>
      </div>

      <!-- 8. Exclude Promotions Switch -->
      <div class="otf-field">
        <span class="otf-field__lbl">{{ t('orderTime.filter.promoLabel') }}</span>
        <button
          type="button"
          class="otf-switch"
          :class="{ 'is-on': excludePromotions }"
          role="switch"
          :aria-checked="excludePromotions ? 'true' : 'false'"
          @click="emit('update:excludePromotions', !excludePromotions)"
        >
          <span class="otf-switch__pill" aria-hidden="true" />
          <span class="otf-switch__txt">{{ t('orderTime.filter.promoToggle') }}</span>
        </button>
      </div>

      <!-- 9. Rules Popover & Reset -->
      <div ref="rulesWrapEl" class="otf__actions">
        <button
          type="button"
          class="otf-btn"
          :class="{ 'is-open': rulesOpen }"
          :aria-expanded="rulesOpen ? 'true' : 'false'"
          @click="rulesOpen = !rulesOpen; if (rulesOpen) { siteOpen = false; catOpen = false }"
        >
          {{ t('orderTime.rules.btn') }}
        </button>
        <button type="button" class="otf-btn" @click="emit('reset')">{{ t('orderTime.reset') }}</button>

        <div v-if="rulesOpen" class="otf-popover" role="dialog" :aria-label="t('orderTime.rules.title')">
          <div class="otf-popover__head">
            <span>{{ t('orderTime.rules.title') }}</span>
            <button type="button" class="otf-link" @click="rulesOpen = false">{{ t('common.dismiss') }}</button>
          </div>
          <ul class="otf-popover__list">
            <li>{{ t('orderTime.rules.localBucket') }}</li>
            <li>{{ t('orderTime.rules.exclusions') }}</li>
            <li>{{ t('orderTime.rules.denominator') }}</li>
            <li>{{ t('orderTime.rules.dailyAvg') }}</li>
            <li>{{ t('orderTime.rules.promoCalendar') }}</li>
            <li>{{ t('orderTime.rules.testingHint') }}</li>
          </ul>
        </div>
      </div>
    </div>

    <!-- Promotion Exclusion Event Checkboxes + Actual Excluded Dates + Europe 2025–26 Reference Note -->
    <div v-if="excludePromotions" class="otf-promo-strip">
      <div class="otf-promo-strip__events">
        <span class="otf-promo-strip__title">{{ t('orderTime.promo.eventsTitle') }}</span>
        <span v-if="promotions.length === 0" class="otf-promo-strip__ref">{{ t('orderTime.promo.noEvents') }}</span>
        <label
          v-for="p in promotions"
          :key="p.id"
          class="otf-promo-chk"
          :class="{ 'is-off': !checkedPromotionIds.includes(p.id) }"
        >
          <input
            type="checkbox"
            :checked="checkedPromotionIds.includes(p.id)"
            @change="emit('togglePromotionId', p.id, ($event.target as HTMLInputElement).checked)"
          />
          <span class="otf-promo-chk__name">{{ p.name }}</span>
          <span class="otf-promo-chk__dates">{{ formatPromoSpan(p.start, p.end) }}</span>
        </label>
      </div>
      <div class="otf-promo-strip__meta">
        <span v-if="activeCalendarDays !== null && excludedDates.length > 0" :title="excludedDates.join(', ')">
          {{ t('orderTime.promo.excludedSummary', { excluded: excludedDates.length, dates: excludedDatesCompact, remaining: activeCalendarDays }) }}
        </span>
        <span v-else-if="activeCalendarDays !== null">
          {{ t('orderTime.promo.excludedNone', { remaining: activeCalendarDays }) }}
        </span>
        <span v-if="compare !== 'none' && comparisonExcludedDates.length > 0" :title="comparisonExcludedDates.join(', ')">
          {{ t('orderTime.promo.cmpExcluded', { excluded: comparisonExcludedDates.length, dates: cmpExcludedDatesCompact }) }}
        </span>
        <span class="otf-promo-strip__ref">{{ t('orderTime.promo.refNote') }}</span>
      </div>
    </div>
  </div>
</template>
