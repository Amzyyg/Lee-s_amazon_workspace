<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref } from 'vue'
import {
  fetchProductDetail,
  isProductAbortError,
  toProductFailure,
  type ProductRequestFailure,
} from '../../api/products'
import { vTableViewport } from '../../components/table/tableViewport'
import { t } from '../../i18n'
import type {
  ProductCategoryOption,
  ProductDetailResponse,
  ProductFiltersResponse,
  ProductListing,
  ProductListingsResponse,
  ProductOption,
  ProductPageSize,
  ProductStatusFilter,
} from '../../types/products'
import ListingEnrichedDrawer from './ListingEnrichedDrawer.vue'
import { categoryDisplayName } from '../../utils/categoryLabel'
import {
  formatLocalMoney,
  formatProductFailureMessage,
  formatRatingStar,
  formatRawMetric,
  formatRawMoneyTitle,
  type ProductsAsyncStatus,
} from './productsFormat'

export type ProductDimensionField =
  | 'site'
  | 'shop'
  | 'operator'
  | 'developer'
  | 'categoryL1'
  | 'categoryL2'

const props = defineProps<{
  statusFilter: ProductStatusFilter
  site: string
  shop: string
  operator: string
  developer: string
  categoryL1: string
  categoryL2: string
  page: number
  pageSize: ProductPageSize
  filtersStatus: ProductsAsyncStatus
  filtersData: ProductFiltersResponse | null
  filtersError: ProductRequestFailure | null
  listingsStatus: ProductsAsyncStatus
  listingsData: ProductListingsResponse | null
  listingsError: ProductRequestFailure | null
}>()

const emit = defineEmits<{
  'change-status': [value: ProductStatusFilter]
  'change-dimension': [field: ProductDimensionField, value: string]
  'change-page': [page: number]
  'change-page-size': [pageSize: ProductPageSize]
  'reset-filters': []
  'retry-filters': []
  'retry-listings': []
}>()

const PAGE_SIZE_OPTIONS: readonly ProductPageSize[] = [20, 50, 100]

const statusTabs = computed<readonly { value: ProductStatusFilter; label: string }[]>(() => [
  { value: 'all', label: t('products.listings.statusAll') },
  { value: 'onsale', label: t('products.listings.statusOnsale') },
  { value: 'offsale', label: t('products.listings.statusOffsale') },
])

const isListingsLoading = computed(
  () => props.listingsStatus === 'idle' || props.listingsStatus === 'loading',
)
const isFiltersLoading = computed(
  () => props.filtersStatus === 'idle' || props.filtersStatus === 'loading',
)

const isListingsUnavailable = computed(
  () => props.listingsStatus === 'error' && props.listingsError?.kind === 'unavailable',
)
const isFiltersUnavailable = computed(
  () => props.filtersStatus === 'error' && props.filtersError?.kind === 'unavailable',
)

const filtersErrorMessage = computed(() =>
  formatProductFailureMessage(props.filtersError, 'products.error.filtersFailed'),
)
const listingsErrorMessage = computed(() =>
  formatProductFailureMessage(props.listingsError, 'products.error.listingsFailed'),
)

const statusMappingAvailable = computed(() => {
  return (
    props.listingsData?.statusMappingAvailable ??
    props.filtersData?.statusMappingAvailable ??
    false
  )
})

const siteOptions = computed(() => props.filtersData?.sites ?? [])
const shopOptions = computed(() => props.filtersData?.shops ?? [])
const operatorOptions = computed(() => props.filtersData?.operators ?? [])
const developerOptions = computed(() => props.filtersData?.developers ?? [])
const categoryL1Options = computed(() => props.filtersData?.categoryL1 ?? [])

const dependentCategoryL2Options = computed<readonly ProductCategoryOption[]>(() => {
  if (!props.categoryL1 || !props.filtersData) return []
  return props.filtersData.categoryL2.filter((opt) => opt.parentValue === props.categoryL1)
})

const isCategoryL2Disabled = computed(() => {
  if (props.filtersStatus !== 'ok' || categoryL1Options.value.length === 0) return true
  if (!props.categoryL1) return true
  return dependentCategoryL2Options.value.length === 0
})

const categoryL2Placeholder = computed(() => {
  if (isFiltersLoading.value) return t('products.listings.filtersLoading')
  if (props.filtersStatus === 'error') return filtersErrorMessage.value
  if (!props.categoryL1) return t('products.listings.selectL1First')
  if (dependentCategoryL2Options.value.length === 0) return t('products.listings.noCategoryL2')
  return t('products.listings.allCategoryL2')
})

function hasOption(options: readonly ProductOption[], value: string): boolean {
  return options.some((opt) => opt.value === value)
}

function dimensionPlaceholder(allKey: Parameters<typeof t>[0]): string {
  if (isFiltersLoading.value) return t('products.listings.filtersLoading')
  if (props.filtersStatus === 'error') return filtersErrorMessage.value
  return t(allKey)
}

const hasNonDefaultFilter = computed(() => {
  return (
    props.statusFilter !== 'all' ||
    props.site !== '' ||
    props.shop !== '' ||
    props.operator !== '' ||
    props.developer !== '' ||
    props.categoryL1 !== '' ||
    props.categoryL2 !== ''
  )
})

const totalPages = computed(() => {
  const total = props.listingsData?.total ?? 0
  return Math.max(1, Math.ceil(total / props.pageSize))
})

function onSelectStatus(nextStatus: ProductStatusFilter): void {
  if (nextStatus !== 'all' && !statusMappingAvailable.value) return
  if (nextStatus === props.statusFilter) return
  emit('change-status', nextStatus)
}

function onDimensionSelect(field: ProductDimensionField, event: Event): void {
  const nextVal = (event.target as HTMLSelectElement).value
  emit('change-dimension', field, nextVal)
}

function onPageSizeSelect(event: Event): void {
  const raw = Number((event.target as HTMLSelectElement).value)
  if (raw === 20 || raw === 50 || raw === 100) {
    emit('change-page-size', raw)
  }
}

const failedImageIds = reactive(new Set<string>())

function markImageFailed(id: string): void {
  failedImageIds.add(id)
}

/* Lazy enriched detail drawer state: cancels stale requests and isolates row identity. */
const activeDetailListing = ref<ProductListing | null>(null)
const detailState = reactive<{
  status: ProductsAsyncStatus
  data: ProductDetailResponse | null
  error: ProductRequestFailure | null
}>({
  status: 'idle',
  data: null,
  error: null,
})

let detailController: AbortController | null = null
let detailSeq = 0

async function openDetail(item: ProductListing): Promise<void> {
  if (detailController) {
    detailController.abort()
  }
  const controller = new AbortController()
  detailController = controller
  const seq = ++detailSeq
  const targetId = item.id

  activeDetailListing.value = item
  detailState.status = 'loading'
  detailState.data = null
  detailState.error = null

  try {
    const response = await fetchProductDetail(targetId, controller.signal)
    if (
      seq !== detailSeq ||
      controller.signal.aborted ||
      activeDetailListing.value?.id !== targetId
    ) {
      return
    }
    if (response.id !== targetId) {
      detailState.status = 'error'
      detailState.data = null
      detailState.error = toProductFailure(new Error(t('products.error.detailIdMismatch')))
      return
    }
    detailState.status = 'ok'
    detailState.data = response
    detailState.error = null
  } catch (caught) {
    if (isProductAbortError(caught, controller.signal)) return
    if (seq === detailSeq && activeDetailListing.value?.id === targetId) {
      detailState.status = 'error'
      detailState.data = null
      detailState.error = toProductFailure(caught)
    }
  } finally {
    if (seq === detailSeq) {
      detailController = null
    }
  }
}

function retryDetail(): void {
  if (activeDetailListing.value) {
    void openDetail(activeDetailListing.value)
  }
}

function closeDetail(): void {
  if (detailController) {
    detailController.abort()
    detailController = null
  }
  detailSeq += 1
  activeDetailListing.value = null
  detailState.status = 'idle'
  detailState.data = null
  detailState.error = null
}

onBeforeUnmount(() => {
  if (detailController) {
    detailController.abort()
    detailController = null
  }
})

function resolveStatusBadgeClass(status: ProductListing['status']): string {
  if (status === 'onsale') return 'pd-badge--success'
  if (status === 'offsale') return 'pd-badge--slate'
  return 'pd-badge--warn'
}
</script>

<template>
  <div
    id="pd-tabpanel-listings"
    role="tabpanel"
    aria-labelledby="pd-tab-listings"
    class="pd-root pd-listings-tab"
  >
    <!-- Multi-Dimension Filter Panel -->
    <section class="pd-panel pd-filter-panel" :aria-label="t('products.listings.filterLabel')">
      <div class="pd-filter-top">
        <div class="pd-filter-left">
          <span class="pd-filter-label">{{ t('products.listings.statusField') }}</span>
          <div class="pd-seg" role="group" :aria-label="t('products.listings.statusField')">
            <button
              v-for="tabItem in statusTabs"
              :key="tabItem.value"
              type="button"
              class="pd-seg-btn"
              :class="{ 'is-active': statusFilter === tabItem.value }"
              :disabled="tabItem.value !== 'all' && !statusMappingAvailable"
              @click="onSelectStatus(tabItem.value)"
            >
              {{ tabItem.label }}
            </button>
          </div>

          <span
            v-if="!isFiltersLoading && !statusMappingAvailable"
            class="pd-badge pd-badge--warn"
          >
            {{ t('products.badge.statusUnverified') }}
          </span>
          <span v-if="isFiltersLoading" class="pd-badge pd-badge--brand">
            {{ t('products.listings.filtersLoading') }}
          </span>
          <template v-else-if="filtersStatus === 'error'">
            <span
              class="pd-badge"
              :class="isFiltersUnavailable ? 'pd-badge--warn' : 'pd-badge--danger'"
            >
              {{ filtersErrorMessage }}
            </span>
            <button type="button" class="pd-btn pd-btn--sm" @click="emit('retry-filters')">
              {{ t('products.action.retryFilters') }}
            </button>
          </template>
        </div>

        <div class="pd-filter-right">
          <button
            type="button"
            class="pd-btn pd-btn--sm"
            :disabled="!hasNonDefaultFilter || isListingsLoading"
            @click="emit('reset-filters')"
          >
            {{ t('products.action.resetFilters') }}
          </button>
        </div>
      </div>

      <!-- 6 Dimension Selectors (exact opaque tokens, dependent L2 cleared on L1 change) -->
      <div class="pd-dim-grid">
        <div class="pd-dim-item">
          <label for="pd-filter-site" class="pd-dim-label">{{ t('products.listings.site') }}</label>
          <select
            id="pd-filter-site"
            :value="site"
            class="pd-select"
            :disabled="filtersStatus !== 'ok' || siteOptions.length === 0"
            @change="onDimensionSelect('site', $event)"
          >
            <option value="">{{ dimensionPlaceholder('products.listings.allSites') }}</option>
            <option v-if="site && !hasOption(siteOptions, site)" :value="site">{{ site }}</option>
            <option v-for="opt in siteOptions" :key="opt.value" :value="opt.value">
              {{ opt.label }}
            </option>
          </select>
        </div>

        <div class="pd-dim-item">
          <label for="pd-filter-shop" class="pd-dim-label">{{ t('products.listings.shop') }}</label>
          <select
            id="pd-filter-shop"
            :value="shop"
            class="pd-select"
            :disabled="filtersStatus !== 'ok' || shopOptions.length === 0"
            @change="onDimensionSelect('shop', $event)"
          >
            <option value="">{{ dimensionPlaceholder('products.listings.allShops') }}</option>
            <option v-if="shop && !hasOption(shopOptions, shop)" :value="shop">{{ shop }}</option>
            <option v-for="opt in shopOptions" :key="opt.value" :value="opt.value">
              {{ opt.label }}
            </option>
          </select>
        </div>

        <div class="pd-dim-item">
          <label for="pd-filter-operator" class="pd-dim-label">{{ t('products.listings.operator') }}</label>
          <select
            id="pd-filter-operator"
            :value="operator"
            class="pd-select"
            :disabled="filtersStatus !== 'ok' || operatorOptions.length === 0"
            @change="onDimensionSelect('operator', $event)"
          >
            <option value="">{{ dimensionPlaceholder('products.listings.allOperators') }}</option>
            <option v-if="operator && !hasOption(operatorOptions, operator)" :value="operator">
              {{ operator }}
            </option>
            <option v-for="opt in operatorOptions" :key="opt.value" :value="opt.value">
              {{ opt.label }}
            </option>
          </select>
        </div>

        <div class="pd-dim-item">
          <label for="pd-filter-developer" class="pd-dim-label">{{ t('products.listings.developer') }}</label>
          <select
            id="pd-filter-developer"
            :value="developer"
            class="pd-select"
            :disabled="filtersStatus !== 'ok' || developerOptions.length === 0"
            @change="onDimensionSelect('developer', $event)"
          >
            <option value="">{{ dimensionPlaceholder('products.listings.allDevelopers') }}</option>
            <option v-if="developer && !hasOption(developerOptions, developer)" :value="developer">
              {{ developer }}
            </option>
            <option v-for="opt in developerOptions" :key="opt.value" :value="opt.value">
              {{ opt.label }}
            </option>
          </select>
        </div>

        <div class="pd-dim-item">
          <label for="pd-filter-cat-l1" class="pd-dim-label">{{ t('products.listings.categoryL1') }}</label>
          <select
            id="pd-filter-cat-l1"
            :value="categoryL1"
            class="pd-select"
            :disabled="filtersStatus !== 'ok' || categoryL1Options.length === 0"
            @change="onDimensionSelect('categoryL1', $event)"
          >
            <option value="">{{ dimensionPlaceholder('products.listings.allCategoryL1') }}</option>
            <option
              v-if="categoryL1 && !hasOption(categoryL1Options, categoryL1)"
              :value="categoryL1"
              :title="categoryL1"
              :aria-label="categoryL1"
            >
              {{ categoryDisplayName(categoryL1) }}
            </option>
            <option
              v-for="opt in categoryL1Options"
              :key="opt.value"
              :value="opt.value"
              :title="opt.label"
              :aria-label="opt.label"
            >
              {{ categoryDisplayName(opt.label) }}
            </option>
          </select>
        </div>

        <div class="pd-dim-item">
          <label for="pd-filter-cat-l2" class="pd-dim-label">{{ t('products.listings.categoryL2') }}</label>
          <select
            id="pd-filter-cat-l2"
            :value="categoryL2"
            class="pd-select"
            :disabled="isCategoryL2Disabled"
            @change="onDimensionSelect('categoryL2', $event)"
          >
            <option value="">{{ categoryL2Placeholder }}</option>
            <option
              v-if="categoryL2 && !hasOption(dependentCategoryL2Options, categoryL2)"
              :value="categoryL2"
              :title="categoryL2"
              :aria-label="categoryL2"
            >
              {{ categoryDisplayName(categoryL2) }}
            </option>
            <option
              v-for="opt in dependentCategoryL2Options"
              :key="opt.value"
              :value="opt.value"
              :title="opt.label"
              :aria-label="opt.label"
            >
              {{ categoryDisplayName(opt.label) }}
            </option>
          </select>
        </div>
      </div>
    </section>

    <!-- Warnings Notice -->
    <section
      v-if="
        listingsStatus === 'ok' &&
        listingsData &&
        (listingsData.warnings.length > 0 || listingsData.status === 'empty')
      "
      class="pd-panel pd-banner"
      :class="listingsData.warnings.length > 0 ? 'pd-banner--notice' : 'pd-banner--empty'"
    >
      <div class="pd-banner-left">
        <span v-if="listingsData.status === 'empty'" class="pd-badge pd-badge--slate">
          {{ t('products.badge.empty') }}
        </span>
        <span
          v-for="(warn, idx) in listingsData.warnings"
          :key="idx"
          class="pd-notice-item"
        >
          <span class="pd-badge pd-badge--warn">{{ t('products.badge.notice') }}</span>
          <span>{{ warn }}</span>
        </span>
      </div>
    </section>

    <!-- Paginated Server-Filtered Product Grid -->
    <section
      v-table-viewport="'.pd-table-wrap'"
      class="pd-panel pd-table-panel"
      :aria-label="t('products.listings.tableTitle')"
    >
      <div class="pd-panel-head">
        <div class="pd-panel-title">
          <span class="pd-panel-bar" />
          <span>{{ t('products.listings.tableTitle') }}</span>
          <span v-if="isListingsLoading" class="pd-badge pd-badge--brand">
            {{ t('products.badge.loading') }}
          </span>
          <span
            v-else-if="listingsStatus === 'error'"
            class="pd-badge"
            :class="isListingsUnavailable ? 'pd-badge--warn' : 'pd-badge--danger'"
          >
            {{ isListingsUnavailable ? t('products.badge.unavailable') : t('products.badge.error') }}
          </span>
          <template v-else-if="listingsData">
            <span class="pd-badge pd-badge--brand pd-mono" :title="String(listingsData.total)">
              {{ t('products.listings.totalBadge', { count: formatRawMetric(listingsData.total) }) }}
            </span>
            <span class="pd-badge pd-badge--slate pd-mono">
              {{ t('products.listings.pageRowsBadge', { count: listingsData.rows.length }) }}
            </span>
          </template>
        </div>
      </div>

      <div class="pd-table-wrap" tabindex="0">
        <table class="pd-table">
          <thead>
            <tr>
              <th class="pd-col-thumb">{{ t('products.listings.colThumb') }}</th>
              <th class="pd-col-info">{{ t('products.listings.colInfo') }}</th>
              <th>{{ t('products.listings.colSiteStore') }}</th>
              <th class="is-num">{{ t('products.listings.colAvgUnits') }}</th>
              <th class="is-num">{{ t('products.listings.colRating') }}</th>
              <th class="is-num">{{ t('products.listings.colPrice') }}</th>
              <th class="is-num">{{ t('products.listings.colFba') }}</th>
              <th>{{ t('products.listings.colStatus') }}</th>
              <th>{{ t('products.listings.colOperator') }}</th>
              <th>{{ t('products.listings.colDeveloper') }}</th>
              <th class="pd-col-action">{{ t('products.listings.colAction') }}</th>
            </tr>
          </thead>

          <tbody>
            <tr v-if="isListingsLoading" class="pd-state-row">
              <td colspan="11" class="pd-state-cell" role="status">
                <div class="pd-skel pd-skel--table" aria-hidden="true">
                  <span class="pd-skel-bar" style="width: 96%" />
                  <span class="pd-skel-bar" style="width: 88%" />
                  <span class="pd-skel-bar" style="width: 78%" />
                </div>
                <span class="yfn-sr-only">{{ t('products.badge.loading') }}</span>
              </td>
            </tr>

            <tr v-else-if="listingsStatus === 'error'" class="pd-state-row">
              <td colspan="11" class="pd-state-cell">
                <div
                  class="pd-table-alert"
                  :class="{ 'is-unavailable': isListingsUnavailable }"
                  role="alert"
                >
                  <span
                    class="pd-badge"
                    :class="isListingsUnavailable ? 'pd-badge--warn' : 'pd-badge--danger'"
                  >
                    {{
                      isListingsUnavailable
                        ? t('products.badge.unavailable')
                        : t('products.badge.error')
                    }}
                  </span>
                  <span>{{ listingsErrorMessage }}</span>
                  <button type="button" class="pd-btn pd-btn--sm" @click="emit('retry-listings')">
                    {{ t('products.action.retryListings') }}
                  </button>
                </div>
              </td>
            </tr>

            <tr v-else-if="listingsData && listingsData.rows.length === 0" class="pd-state-row">
              <td colspan="11" class="pd-state-cell">
                <template v-if="listingsData.total > 0">
                  <span>
                    {{
                      t('products.listings.emptyOutOfRange', {
                        page: listingsData.page,
                        total: formatRawMetric(listingsData.total),
                      })
                    }}
                  </span>
                  <button
                    type="button"
                    class="pd-btn pd-btn--sm pd-inline-back"
                    @click="emit('change-page', 1)"
                  >
                    {{ t('products.action.backToFirstPage') }}
                  </button>
                </template>
                <span v-else>{{ t('products.listings.emptyFiltered') }}</span>
              </td>
            </tr>

            <tr
              v-else-if="listingsData"
              v-for="row in listingsData.rows"
              :key="row.id"
              :class="{ 'is-selected': activeDetailListing?.id === row.id }"
            >
              <td class="pd-col-thumb">
                <img
                  v-if="row.imageUrl && !failedImageIds.has(row.id)"
                  :src="row.imageUrl"
                  :alt="row.productName || row.asin || ''"
                  class="pd-thumb-img"
                  loading="lazy"
                  @error="markImageFailed(row.id)"
                />
                <div v-else class="pd-thumb-placeholder">
                  {{ t('products.listings.noImage') }}
                </div>
              </td>

              <td class="pd-col-info">
                <div class="pd-prod-title" :title="row.productName || undefined">
                  {{ row.productName || '—' }}
                </div>
                <div class="pd-prod-codes pd-mono">
                  <span>ASIN: <strong>{{ row.asin || '—' }}</strong></span>
                  <span>SKU: {{ row.sku || '—' }}</span>
                  <span>FNSKU: {{ row.fnsku || '—' }}</span>
                </div>
                <div class="pd-prod-cat">
                  <span
                    class="pd-cat-pill"
                    :title="row.categoryName || undefined"
                    :aria-label="row.categoryName || undefined"
                  >
                    {{ row.categoryName ? categoryDisplayName(row.categoryName) : '—' }}
                  </span>
                </div>
              </td>

              <td>
                <div class="pd-site-main">{{ row.site || '—' }}</div>
                <div class="pd-sub-text">{{ row.store || '—' }}</div>
              </td>

              <td class="is-num pd-mono">
                <div class="pd-triplet">
                  <span :title="row.avgUnits7d ?? undefined">{{ formatRawMetric(row.avgUnits7d) }}</span>
                  <span class="pd-triplet-sep">/</span>
                  <span :title="row.avgUnits15d ?? undefined">{{ formatRawMetric(row.avgUnits15d) }}</span>
                  <span class="pd-triplet-sep">/</span>
                  <strong :title="row.avgUnits30d ?? undefined">{{ formatRawMetric(row.avgUnits30d) }}</strong>
                </div>
                <div class="pd-sub-text">{{ t('products.listings.dailyAvgSub') }}</div>
              </td>

              <td class="is-num pd-mono">
                <div class="pd-rating-main" :title="row.ratingStar ?? undefined">
                  <template v-if="formatRatingStar(row.ratingStar) !== '—'">
                    <span class="pd-star">★</span>
                    <strong>{{ formatRatingStar(row.ratingStar) }}</strong>
                  </template>
                  <span v-else>—</span>
                </div>
                <div class="pd-sub-text" :title="row.ratingCount ?? undefined">
                  {{
                    row.ratingCount !== null
                      ? t('products.listings.reviewsCount', { count: formatRawMetric(row.ratingCount) })
                      : t('products.listings.reviewsMissing')
                  }}
                </div>
              </td>

              <td class="is-num pd-mono">
                <strong :title="formatRawMoneyTitle(row.salePrice, row.currency)">
                  {{ formatLocalMoney(row.salePrice, row.currency) }}
                </strong>
              </td>

              <td class="is-num pd-mono" :title="row.fbaQuantity ?? undefined">
                {{ formatRawMetric(row.fbaQuantity) }}
              </td>

              <td>
                <span
                  class="pd-badge"
                  :class="resolveStatusBadgeClass(row.status)"
                  :title="row.rawStatus !== null ? `raw: ${row.rawStatus}` : undefined"
                >
                  {{ row.statusLabel }}
                </span>
              </td>

              <td>{{ row.salesManager || '—' }}</td>

              <td>{{ row.productManager || '—' }}</td>

              <td class="pd-col-action">
                <button
                  type="button"
                  class="pd-btn pd-btn--sm pd-btn--accent"
                  :aria-expanded="activeDetailListing?.id === row.id"
                  @click="openDetail(row)"
                >
                  {{ t('products.action.detail') }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Server Pagination Bar -->
      <div v-if="listingsData" class="pd-pager-bar">
        <div class="pd-pager-info pd-mono" :title="String(listingsData.total)">
          {{
            t('products.listings.pagerSummary', {
              total: formatRawMetric(listingsData.total),
              page: listingsData.page,
              pages: totalPages,
              rows: listingsData.rows.length,
            })
          }}
        </div>

        <div class="pd-pager-controls">
          <label class="pd-pagesize-label">
            <span>{{ t('products.listings.perPageLabel') }}</span>
            <select
              :value="pageSize"
              class="pd-pagesize-select pd-mono"
              :disabled="isListingsLoading"
              @change="onPageSizeSelect"
            >
              <option v-for="size in PAGE_SIZE_OPTIONS" :key="size" :value="size">
                {{ t('products.listings.perPageOption', { size }) }}
              </option>
            </select>
          </label>

          <button
            type="button"
            class="pd-btn pd-btn--sm"
            :disabled="isListingsLoading || page <= 1"
            @click="emit('change-page', 1)"
          >
            {{ t('products.action.firstPage') }}
          </button>
          <button
            type="button"
            class="pd-btn pd-btn--sm"
            :disabled="isListingsLoading || page <= 1"
            @click="emit('change-page', page - 1)"
          >
            {{ t('products.action.prevPage') }}
          </button>
          <button
            type="button"
            class="pd-btn pd-btn--sm"
            :disabled="isListingsLoading || page >= totalPages"
            @click="emit('change-page', page + 1)"
          >
            {{ t('products.action.nextPage') }}
          </button>
          <button
            type="button"
            class="pd-btn pd-btn--sm"
            :disabled="isListingsLoading || page >= totalPages"
            @click="emit('change-page', totalPages)"
          >
            {{ t('products.action.lastPage') }}
          </button>
        </div>
      </div>
    </section>

    <ListingEnrichedDrawer
      :listing="activeDetailListing"
      :status="detailState.status"
      :detail="detailState.data"
      :error="detailState.error"
      @retry="retryDetail"
      @close="closeDetail"
    />
  </div>
</template>
