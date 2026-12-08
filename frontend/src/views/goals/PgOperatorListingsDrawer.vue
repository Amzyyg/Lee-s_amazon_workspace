<script setup lang="ts">
// Wide right inspector drawer showing listing-level breakdown for one operator (including "__unassigned__").
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { toApiError, type ApiError } from '../../api/http'
import { fetchPgOperatorListings } from '../../api/performanceGoals'
import InspectorDrawer from '../../components/inspector/InspectorDrawer.vue'
import DataState from '../../components/state/DataState.vue'
import type { RequestPhase } from '../../composables/useRequest'
import { t } from '../../i18n'
import type { PgListingMatchKind, PgListingRow, PgOperatorListings, PgOverviewQuery } from '../../types/performanceGoals'
import { formatMoneyExact, formatPercent, formatWanSmart, groupDigits, isNegativeDecimal } from './pgDecimal'
import { describePgError, filterAndSortListings, nextSortState, type ListingSortKey, type SortState } from './pgModel'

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
    <DataState
      :phase="phase"
      :error="error"
      :has-data="headerData !== null"
      :is-empty="false"
      :skeleton-rows="6"
      @retry="loadListings(0, false)"
    >
      <template v-if="headerData">
        <div class="pg-drawer-strip">
          <div class="pg-drawer-kv">
            <span>{{ t('pg.sales') }}</span>
            <strong :title="exactTip(headerData.totals.sales.actual ?? headerData.totals.sales.knownActual)">
              {{ formatWanSmart(headerData.totals.sales.actual ?? headerData.totals.sales.knownActual) }}
            </strong>
          </div>
          <div class="pg-drawer-kv">
            <span>{{ t('pg.profit') }}</span>
            <strong
              :class="{ 'pg-neg': isNegativeDecimal(headerData.totals.profit.actual ?? headerData.totals.profit.knownActual) }"
              :title="exactTip(headerData.totals.profit.actual ?? headerData.totals.profit.knownActual)"
            >
              {{ formatWanSmart(headerData.totals.profit.actual ?? headerData.totals.profit.knownActual) }}
            </strong>
          </div>
          <div class="pg-drawer-kv">
            <span>{{ t('pg.margin') }}</span>
            <strong :class="{ 'pg-neg': isNegativeDecimal(headerData.totals.netProfitRate) }">
              {{ formatPercent(headerData.totals.netProfitRate) }}
            </strong>
          </div>
          <div class="pg-drawer-kv">
            <span>{{ t('pg.listings') }}</span>
            <strong>{{ groupDigits(String(headerData.listingCount)) }}</strong>
          </div>
        </div>

        <div class="pg-bar">
          <div class="pg-bar__left">
            <el-input
              v-model="keyword"
              clearable
              class="pg-search-input"
              :placeholder="t('pg.listings.searchPlaceholder')"
              :aria-label="t('pg.listings.searchPlaceholder')"
            />
          </div>
          <div class="pg-bar__right">
            <span class="pg-muted pg-mono">{{ t('pg.listings.summaryCount', { shown: visibleRows.length, total: totalCount }) }}</span>
            <el-popover v-if="headerData.warnings.length > 0" placement="bottom-end" :width="340" trigger="click">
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

        <el-empty v-if="visibleRows.length === 0" :description="t('pg.listings.empty')" :image-size="40" />
        <div v-else class="pg-table-panel">
          <div class="pg-scroll">
            <table class="pg-grid pg-grid--plain">
              <thead>
                <tr>
                  <th>{{ t('pg.listings.colListing') }}</th>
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
                  <td>
                    <div class="pg-listing-ids">
                      <span v-if="row.asin">{{ row.asin }}</span>
                      <span v-if="row.sku" class="pg-muted">{{ row.sku }}</span>
                      <span v-if="!row.asin && !row.sku">{{ row.listingId ?? '—' }}</span>
                    </div>
                    <span v-if="row.title" class="pg-listing-title" :title="row.title">{{ row.title }}</span>
                  </td>
                  <td>
                    <div>{{ row.storeName ?? row.sourceAccount }}</div>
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
