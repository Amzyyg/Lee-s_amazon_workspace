<script setup lang="ts">
// Wide right inspector drawer showing listing-level breakdown for one operator (including "__unassigned__").
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { ElEmpty as epEmpty } from 'element-plus/es/components/empty/index'
import { toApiError, type ApiError } from '../../api/http'
import { fetchPgOperatorListings } from '../../api/performanceGoals'
import InspectorDrawer from '../../components/inspector/InspectorDrawer.vue'
import DataState from '../../components/state/DataState.vue'
import type { RequestPhase } from '../../composables/useRequest'
import { t } from '../../i18n'
import { registerLocalElementPlus } from '../../plugins/elementPlus'
import { PG_UNASSIGNED_OPERATOR, type PgListingMatchKind, type PgListingRow, type PgOperatorListings, type PgOverviewQuery } from '../../types/performanceGoals'
import { formatMoneyExact, formatPercent, formatWanSmart, groupDigits, isNegativeDecimal } from './pgDecimal'
import { describePgError, filterAndSortListings, nextSortState, type ListingSortKey, type SortState } from './pgModel'
import 'element-plus/theme-chalk/el-empty.css'

registerLocalElementPlus(epEmpty)

const PAGE_LIMIT = 200

const props = defineProps<{
  modelValue: boolean
  operator: string | null
  displayName: string
  periodQuery: PgOverviewQuery | null
}>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

const keyword = ref('')
const sort = ref<SortState<ListingSortKey>>({ key: 'sales', dir: 'desc' })

const phase = ref<RequestPhase>('idle')
const error = shallowRef<ApiError | null>(null)
const headerData = shallowRef<PgOperatorListings | null>(null)
const allRows = shallowRef<PgListingRow[]>([])
const loadingMore = ref(false)
const moreError = ref('')

let controller: AbortController | null = null
let seq = 0

function abortActive(): void {
  controller?.abort()
  controller = null
  seq += 1
}
onScopeDispose(abortActive)

const drawerTitle = computed(() => t('pg.listings.title', { name: headerData.value?.displayName ?? (props.displayName || props.operator || '') }))
const isUnassigned = computed(() => props.operator === PG_UNASSIGNED_OPERATOR || headerData.value?.operator === PG_UNASSIGNED_OPERATOR)
const periodLabel = computed(() => {
  const q = props.periodQuery
  if (!q) return ''
  if (q.mode === 'month') return t('pg.dash.periodMonth', { year: q.year, month: q.month })
  if (q.mode === 'quarter') return t('pg.dash.periodQuarter', { year: q.year, quarter: q.quarter })
  return t('pg.dash.periodYear', { year: q.year })
})
const salesPartial = computed(() => {
  const m = headerData.value?.totals.sales
  return m !== undefined && m.actual === null && m.knownActual !== null
})
const profitPartial = computed(() => {
  const m = headerData.value?.totals.profit
  return m !== undefined && m.actual === null && m.knownActual !== null
})
const totalSalesText = computed(() => {
  const m = headerData.value?.totals.sales
  if (!m) return '—'
  if (m.actual !== null) return formatWanSmart(m.actual)
  if (m.knownActual !== null) return `~${formatWanSmart(m.knownActual)}`
  return '—'
})
const totalProfitText = computed(() => {
  const m = headerData.value?.totals.profit
  if (!m) return '—'
  if (m.actual !== null) return formatWanSmart(m.actual)
  if (m.knownActual !== null) return `~${formatWanSmart(m.knownActual)}`
  return '—'
})

const visibleRows = computed(() => filterAndSortListings(allRows.value, keyword.value, sort.value))
const totalCount = computed(() => headerData.value?.total ?? 0)
const canLoadMore = computed(() => headerData.value !== null && allRows.value.length < headerData.value.total)

function toggleSort(key: ListingSortKey): void {
  sort.value = nextSortState(sort.value, key)
}

function ariaSort(key: ListingSortKey): 'ascending' | 'descending' | 'none' {
  if (sort.value.key !== key) return 'none'
  return sort.value.dir === 'asc' ? 'ascending' : 'descending'
}

function sortArrow(key: ListingSortKey): string {
  if (sort.value.key !== key) return '↕'
  return sort.value.dir === 'asc' ? '↑' : '↓'
}

const MATCH_KEYS: Record<PgListingMatchKind, 'pg.listings.match.sku' | 'pg.listings.match.asin' | 'pg.listings.match.unmatched' | 'pg.listings.match.listingOnly'> = {
  sku: 'pg.listings.match.sku',
  asin: 'pg.listings.match.asin',
  unmatched: 'pg.listings.match.unmatched',
  listingOnly: 'pg.listings.match.listingOnly',
}

function rowSalesText(row: PgListingRow): string {
  if (row.sales !== null) return formatWanSmart(row.sales)
  if (row.knownSales !== null) return `~${formatWanSmart(row.knownSales)}`
  return '—'
}

function rowProfitText(row: PgListingRow): string {
  if (row.profit !== null) return formatWanSmart(row.profit)
  if (row.knownProfit !== null) return `~${formatWanSmart(row.knownProfit)}`
  return '—'
}

function exactTip(yuan: string | null): string | undefined {
  return formatMoneyExact(yuan) || undefined
}

async function loadListings(offset: number, append: boolean): Promise<void> {
  if (!props.operator || !props.periodQuery) return
  abortActive()
  const current = new AbortController()
  controller = current
  const ticket = ++seq

  if (append) {
    loadingMore.value = true
    moreError.value = ''
  } else {
    phase.value = 'loading'
    error.value = null
    headerData.value = null
    allRows.value = []
    moreError.value = ''
  }

  try {
    const res = await fetchPgOperatorListings(
      {
        ...props.periodQuery,
        operator: props.operator,
        limit: PAGE_LIMIT,
        offset,
      },
      current.signal,
    )
    if (ticket !== seq) return
    headerData.value = res
    allRows.value = append ? [...allRows.value, ...res.rows] : res.rows
    phase.value = 'success'
  } catch (caught) {
    if (ticket !== seq) return
    const apiErr = toApiError(caught)
    if (apiErr.kind === 'aborted') return
    if (append) {
      moreError.value = describePgError(apiErr)
    } else {
      error.value = apiErr
      phase.value = 'error'
    }
  } finally {
    if (ticket === seq) {
      controller = null
      loadingMore.value = false
    }
  }
}

watch(
  () => [props.modelValue, props.operator, props.periodQuery] as const,
  ([open, operator, periodQuery]) => {
    if (open && operator && periodQuery) {
      keyword.value = ''
      void loadListings(0, false)
    } else if (!open) {
      abortActive()
    }
  },
  { immediate: true },
)
</script>

<template>
  <InspectorDrawer :model-value="modelValue" wide :title="drawerTitle" @update:model-value="emit('update:modelValue', $event)">
    <div v-if="periodLabel" class="pgld-sub pgld-mono">
      <span>{{ periodLabel }}</span>
      <span v-if="headerData">· {{ t('pg.roster.listingsCount', { count: headerData.listingCount }) }}</span>
    </div>

    <div class="pgld-toolbar">
      <input
        v-model="keyword"
        type="search"
        class="pgld-input"
        :placeholder="t('pg.listings.searchPlaceholder')"
        :aria-label="t('pg.listings.searchPlaceholder')"
      />
      <div class="pgld-toolbar__right">
        <span v-if="headerData" class="pgld-muted pgld-mono">
          {{ t('pg.listings.summaryCount', { shown: visibleRows.length, total: totalCount }) }}
        </span>
        <el-popover v-if="headerData && headerData.warnings.length > 0" placement="bottom-end" :width="340" trigger="click">
          <template #reference>
            <button type="button" class="pg-chip pg-chip--warn pg-chip--btn">
              {{ t('pg.dash.warningsPill', { count: headerData.warnings.length }) }}
            </button>
          </template>
          <ul class="pg-warn-list">
            <li v-for="(w, idx) in headerData.warnings" :key="idx">{{ w }}</li>
          </ul>
        </el-popover>
      </div>
    </div>

    <DataState
      :phase="phase"
      :error="error"
      :has-data="headerData !== null"
      :is-empty="false"
      :skeleton-rows="6"
      @retry="loadListings(0, false)"
    >
      <template v-if="headerData">
        <div class="pgld-summary">
          <div class="pgld-kv">
            <span>{{ t('pg.sales') }}</span>
            <strong
              class="pgld-mono"
              :class="{ 'pgld-warn': salesPartial }"
              :title="exactTip(headerData.totals.sales.actual ?? headerData.totals.sales.knownActual)"
            >
              {{ totalSalesText }}
            </strong>
          </div>
          <div class="pgld-kv">
            <span>{{ t('pg.profit') }}</span>
            <strong
              class="pgld-mono"
              :class="{
                'pg-neg': isNegativeDecimal(headerData.totals.profit.actual ?? headerData.totals.profit.knownActual),
                'pgld-warn': profitPartial,
              }"
              :title="exactTip(headerData.totals.profit.actual ?? headerData.totals.profit.knownActual)"
            >
              {{ totalProfitText }}
            </strong>
          </div>
          <div class="pgld-kv">
            <span>{{ t('pg.margin') }}</span>
            <strong class="pgld-mono" :class="{ 'pg-neg': isNegativeDecimal(headerData.totals.netProfitRate) }">
              {{ salesPartial || profitPartial ? t('pg.dash.actualState.partialCoverage') : formatPercent(headerData.totals.netProfitRate) }}
            </strong>
          </div>
          <div class="pgld-kv">
            <span>{{ t('pg.listings') }}</span>
            <strong class="pgld-mono">{{ groupDigits(String(headerData.listingCount)) }}</strong>
          </div>
        </div>

        <div v-if="isUnassigned" class="pgld-banner pgld-banner--warn">
          {{ t('pg.roster.effectRemovedNote') }}
        </div>

        <el-empty v-if="visibleRows.length === 0" :description="t('pg.listings.empty')" :image-size="40" />
        <div v-else class="pg-table-panel">
          <div class="pg-scroll pg-scroll--board" tabindex="0">
            <table class="pg-grid pg-grid--plain">
              <thead>
                <tr>
                  <th class="pg-sticky-left">{{ t('pg.listings.colListing') }}</th>
                  <th>{{ t('pg.listings.colStore') }}</th>
                  <th>{{ t('pg.listings.colMatch') }}</th>
                  <th class="pg-num" :aria-sort="ariaSort('units')">
                    <button type="button" class="pg-sort-btn" @click="toggleSort('units')">
                      <span>{{ t('pg.listings.colUnits') }}</span>
                      <span class="pg-sort-arrow" :class="{ 'is-active': sort.key === 'units' }">{{ sortArrow('units') }}</span>
                    </button>
                  </th>
                  <th class="pg-num" :aria-sort="ariaSort('sales')">
                    <button type="button" class="pg-sort-btn" @click="toggleSort('sales')">
                      <span>{{ t('pg.listings.colSales') }}</span>
                      <span class="pg-sort-arrow" :class="{ 'is-active': sort.key === 'sales' }">{{ sortArrow('sales') }}</span>
                    </button>
                  </th>
                  <th class="pg-num" :aria-sort="ariaSort('profit')">
                    <button type="button" class="pg-sort-btn" @click="toggleSort('profit')">
                      <span>{{ t('pg.listings.colProfit') }}</span>
                      <span class="pg-sort-arrow" :class="{ 'is-active': sort.key === 'profit' }">{{ sortArrow('profit') }}</span>
                    </button>
                  </th>
                  <th class="pg-num" :aria-sort="ariaSort('margin')">
                    <button type="button" class="pg-sort-btn" @click="toggleSort('margin')">
                      <span>{{ t('pg.listings.colMargin') }}</span>
                      <span class="pg-sort-arrow" :class="{ 'is-active': sort.key === 'margin' }">{{ sortArrow('margin') }}</span>
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(row, idx) in visibleRows" :key="`${row.sourceAccount}-${row.listingId ?? ''}-${row.sku ?? ''}-${row.asin ?? ''}-${idx}`">
                  <td class="pg-sticky-left">
                    <div class="pg-listing-ids">
                      <span v-if="row.asin">{{ row.asin }}</span>
                      <span v-if="row.sku" class="pg-muted">{{ row.sku }}</span>
                      <span v-if="!row.asin && !row.sku">{{ row.listingId ?? '—' }}</span>
                    </div>
                    <span v-if="row.title" class="pg-listing-title" :title="row.title">{{ row.title }}</span>
                  </td>
                  <td>
                    <div>{{ row.storeName ?? '—' }}</div>
                    <span v-if="row.site" class="pg-muted pg-mono">{{ row.site }}</span>
                  </td>
                  <td>
                    <span class="pg-badge" :class="{ 'pg-badge--warn': row.matchKind === 'unmatched' }">
                      {{ t(MATCH_KEYS[row.matchKind]) }}
                    </span>
                  </td>
                  <td class="pg-num">{{ row.units === null ? '—' : groupDigits(String(row.units)) }}</td>
                  <td class="pg-num" :title="exactTip(row.sales ?? row.knownSales)">{{ rowSalesText(row) }}</td>
                  <td
                    class="pg-num"
                    :class="{ 'pg-neg': isNegativeDecimal(row.profit ?? row.knownProfit) }"
                    :title="exactTip(row.profit ?? row.knownProfit)"
                  >
                    {{ rowProfitText(row) }}
                  </td>
                  <td class="pg-num" :class="{ 'pg-neg': isNegativeDecimal(row.netProfitRate) }">
                    {{ formatPercent(row.netProfitRate) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <p v-if="moreError" class="pg-banner pg-banner--danger" role="alert">{{ moreError }}</p>
        <div v-if="canLoadMore" class="pg-more-bar">
          <el-button :loading="loadingMore" @click="loadListings(allRows.length, true)">{{ t('pg.loadMore') }}</el-button>
        </div>
      </template>
    </DataState>
  </InspectorDrawer>
</template>

<style scoped>
.pgld-sub {
  font-size: var(--yfn-fs-xs, 11px);
  color: var(--yfn-text-muted);
  display: flex;
  align-items: center;
  gap: 6px;
}

.pgld-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.pgld-toolbar__right {
  display: flex;
  align-items: center;
  gap: 8px;
}

.pgld-input {
  width: 246px;
  max-width: 100%;
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--yfn-border-control);
  border-radius: var(--yfn-radius-sm, 4px);
  background: var(--yfn-surface-panel);
  color: var(--yfn-text-primary);
  font: inherit;
  font-size: var(--yfn-fs-sm, 11.5px);
}

.pgld-input:focus {
  outline: none;
  border-color: var(--yfn-brand-600);
  box-shadow: var(--yfn-brand-focus-glow);
}

.pgld-summary {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  padding: 8px 11px;
  background: var(--yfn-surface-sunken);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md, 5px);
}

.pgld-kv {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 10.5px;
  color: var(--yfn-text-muted);
}

.pgld-kv strong {
  font-size: 14px;
  color: var(--yfn-text-primary);
}

.pgld-banner {
  padding: 6px 10px;
  border-radius: var(--yfn-radius-md, 5px);
  border: 1px solid var(--yfn-border);
  font-size: var(--yfn-fs-xs, 11px);
  line-height: 1.5;
}

.pgld-banner--warn {
  background: var(--yfn-warning-50);
  border-color: var(--yfn-warning-border);
  color: var(--yfn-ochre-hi, var(--yfn-warning-600));
}

.pgld-warn {
  color: var(--yfn-ochre-hi, var(--yfn-warning-600)) !important;
}

.pgld-muted {
  font-size: var(--yfn-fs-xs, 11px);
  color: var(--yfn-text-muted);
}

.pgld-mono {
  font-family: var(--yfn-font-mono);
  font-variant-numeric: tabular-nums;
}
</style>
