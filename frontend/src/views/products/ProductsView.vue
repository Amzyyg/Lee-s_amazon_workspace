<script setup lang="ts">
// Products Overview & Product Management workspace (/overview/products/:tab?).
// Only mounts the active tab panel and only issues requests needed by that tab; filter state persists across tab switches.
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  fetchProductFilters,
  fetchProductListings,
  fetchProductOverview,
  isProductAbortError,
  toProductFailure,
  type ProductRequestFailure,
} from '../../api/products'
import PageFrame from '../../components/layout/PageFrame.vue'
import { t } from '../../i18n'
import type {
  ProductFiltersResponse,
  ProductListingsRequest,
  ProductListingsResponse,
  ProductOverviewResponse,
  ProductPageSize,
  ProductStatusFilter,
  ProductsTabKey,
} from '../../types/products'
import ProductListingsTab, { type ProductDimensionField } from './ProductListingsTab.vue'
import ProductOverviewTab from './ProductOverviewTab.vue'
import './products.css'
import {
  buildListingsRequestKey,
  formatRawMetric,
  parseProductsTabParam,
  resolveProductsTabLoadNeeds,
  type ProductsAsyncStatus,
} from './productsFormat'

const route = useRoute()
const router = useRouter()

const overviewTabBtnRef = ref<HTMLButtonElement | null>(null)
const listingsTabBtnRef = ref<HTMLButtonElement | null>(null)

const overviewState = reactive<{
  status: ProductsAsyncStatus
  data: ProductOverviewResponse | null
  error: ProductRequestFailure | null
}>({
  status: 'idle',
  data: null,
  error: null,
})

const filtersState = reactive<{
  status: ProductsAsyncStatus
  data: ProductFiltersResponse | null
  error: ProductRequestFailure | null
}>({
  status: 'idle',
  data: null,
  error: null,
})

const listingsState = reactive<{
  status: ProductsAsyncStatus
  data: ProductListingsResponse | null
  error: ProductRequestFailure | null
}>({
  status: 'idle',
  data: null,
  error: null,
})

const statusFilter = ref<ProductStatusFilter>('all')
const site = ref<string>('')
const shop = ref<string>('')
const operator = ref<string>('')
const developer = ref<string>('')
const categoryL1 = ref<string>('')
const categoryL2 = ref<string>('')
const page = ref<number>(1)
const pageSize = ref<ProductPageSize>(50)

let overviewController: AbortController | null = null
let overviewSeq = 0

let filtersController: AbortController | null = null
let filtersSeq = 0

let listingsController: AbortController | null = null
let listingsSeq = 0
let activeListingsKey: string | null = null

const activeTab = computed<ProductsTabKey | null>(() =>
  route.name === 'products' ? parseProductsTabParam(route.params.tab) : null,
)

function currentListingsParams(): ProductListingsRequest {
  return {
    status: statusFilter.value,
    site: site.value || undefined,
    shop: shop.value || undefined,
    operator: operator.value || undefined,
    developer: developer.value || undefined,
    categoryL1: categoryL1.value || undefined,
    categoryL2: categoryL1.value && categoryL2.value ? categoryL2.value : undefined,
    page: page.value,
    pageSize: pageSize.value,
  }
}

function abortOverviewPending(): void {
  if (overviewController) {
    overviewController.abort()
    overviewController = null
    overviewSeq += 1
    if (!overviewState.data) overviewState.status = 'idle'
  }
}

function abortListingsPending(): void {
  if (filtersController) {
    filtersController.abort()
    filtersController = null
    filtersSeq += 1
    if (!filtersState.data) filtersState.status = 'idle'
  }
  if (listingsController) {
    listingsController.abort()
    listingsController = null
    listingsSeq += 1
    if (!listingsState.data) {
      listingsState.status = 'idle'
      activeListingsKey = null
    }
  }
}

function abortAllPendingRequests(): void {
  abortOverviewPending()
  abortListingsPending()
}

function abortHiddenRequests(nextTab: ProductsTabKey): void {
  if (nextTab !== 'overview') abortOverviewPending()
  if (nextTab !== 'listings') abortListingsPending()
}

async function loadOverview(force = false): Promise<void> {
  if (!force && (overviewState.status === 'loading' || overviewState.status === 'ok')) return
  if (overviewController) overviewController.abort()
  const controller = new AbortController()
  overviewController = controller
  const seq = ++overviewSeq

  overviewState.status = 'loading'
  overviewState.data = null
  overviewState.error = null

  try {
    const data = await fetchProductOverview(controller.signal)
    if (seq !== overviewSeq || controller.signal.aborted) return
    overviewState.status = 'ok'
    overviewState.data = data
    overviewState.error = null
  } catch (caught) {
    if (isProductAbortError(caught, controller.signal)) return
    if (seq === overviewSeq) {
      overviewState.status = 'error'
      overviewState.data = null
      overviewState.error = toProductFailure(caught)
    }
  } finally {
    if (seq === overviewSeq) overviewController = null
  }
}

async function loadFilters(force = false): Promise<void> {
  if (!force && (filtersState.status === 'loading' || filtersState.status === 'ok')) return
  if (filtersController) filtersController.abort()
  const controller = new AbortController()
  filtersController = controller
  const seq = ++filtersSeq

  filtersState.status = 'loading'
  filtersState.error = null

  try {
    const data = await fetchProductFilters(controller.signal)
    if (seq !== filtersSeq || controller.signal.aborted) return
    filtersState.status = 'ok'
    filtersState.data = data
    filtersState.error = null
  } catch (caught) {
    if (isProductAbortError(caught, controller.signal)) return
    if (seq === filtersSeq) {
      filtersState.status = 'error'
      filtersState.data = null
      filtersState.error = toProductFailure(caught)
    }
  } finally {
    if (seq === filtersSeq) filtersController = null
  }
}

async function loadListings(force = false): Promise<void> {
  const params = currentListingsParams()
  const nextKey = buildListingsRequestKey(params)
  if (
    !force &&
    nextKey === activeListingsKey &&
    (listingsState.status === 'loading' || listingsState.status === 'ok')
  ) {
    return
  }

  if (listingsController) listingsController.abort()
  const controller = new AbortController()
  listingsController = controller
  const seq = ++listingsSeq
  activeListingsKey = nextKey

  listingsState.status = 'loading'
  listingsState.data = null
  listingsState.error = null

  try {
    const data = await fetchProductListings(params, controller.signal)
    if (seq !== listingsSeq || controller.signal.aborted) return
    listingsState.status = 'ok'
    listingsState.data = data
    listingsState.error = null
  } catch (caught) {
    if (isProductAbortError(caught, controller.signal)) return
    if (seq === listingsSeq) {
      listingsState.status = 'error'
      listingsState.data = null
      listingsState.error = toProductFailure(caught)
    }
  } finally {
    if (seq === listingsSeq) listingsController = null
  }
}

function syncTabRequests(tab: ProductsTabKey): void {
  abortHiddenRequests(tab)
  const nextListingsKey = buildListingsRequestKey(currentListingsParams())
  const needs = resolveProductsTabLoadNeeds(
    tab,
    {
      overview: overviewState.status,
      filters: filtersState.status,
      listings: listingsState.status,
    },
    nextListingsKey !== activeListingsKey,
  )
  if (needs.loadOverview) void loadOverview(false)
  if (needs.loadFilters) void loadFilters(false)
  if (needs.loadListings) void loadListings(false)
}

watch(
  () => [route.name, route.params.tab] as const,
  ([name]) => {
    if (name !== 'products') {
      abortAllPendingRequests()
      return
    }
    const resolved = parseProductsTabParam(route.params.tab)
    if (resolved === null) {
      abortAllPendingRequests()
      void router.replace({ name: 'products', query: route.query })
      return
    }
    syncTabRequests(resolved)
  },
  { immediate: true },
)

async function selectTab(nextTab: ProductsTabKey): Promise<void> {
  if (nextTab === activeTab.value) return
  await router.push({
    name: 'products',
    params: nextTab === 'overview' ? {} : { tab: 'listings' },
    query: route.query,
  })
}

function focusTabButton(tab: ProductsTabKey): void {
  const btn = tab === 'overview' ? overviewTabBtnRef.value : listingsTabBtnRef.value
  btn?.focus?.()
}

function onTabKeydown(event: KeyboardEvent): void {
  let nextTab: ProductsTabKey | null = null
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    nextTab = activeTab.value === 'listings' ? 'overview' : 'listings'
  } else if (event.key === 'Home') {
    nextTab = 'overview'
  } else if (event.key === 'End') {
    nextTab = 'listings'
  }
  if (nextTab === null) return
  event.preventDefault()
  const target = nextTab
  void selectTab(target).then(() => nextTick(() => focusTabButton(target)))
}

function handleJumpListings(payload: { status?: ProductStatusFilter; categoryL1?: string }): void {
  if (payload.categoryL1 !== undefined) {
    statusFilter.value = payload.status ?? 'all'
    site.value = ''
    shop.value = ''
    operator.value = ''
    developer.value = ''
    categoryL1.value = payload.categoryL1
    categoryL2.value = ''
    page.value = 1
  } else if (payload.status !== undefined && payload.status !== statusFilter.value) {
    statusFilter.value = payload.status
    page.value = 1
  }
  void selectTab('listings')
}

function handleStatusChange(nextStatus: ProductStatusFilter): void {
  statusFilter.value = nextStatus
  page.value = 1
  if (activeTab.value === 'listings') void loadListings(false)
}

function handleDimensionChange(field: ProductDimensionField, value: string): void {
  if (field === 'categoryL1') {
    categoryL1.value = value
    categoryL2.value = ''
  } else if (field === 'categoryL2') {
    categoryL2.value = value
  } else if (field === 'site') {
    site.value = value
  } else if (field === 'shop') {
    shop.value = value
  } else if (field === 'operator') {
    operator.value = value
  } else if (field === 'developer') {
    developer.value = value
  }
  page.value = 1
  if (activeTab.value === 'listings') void loadListings(false)
}

function handlePageChange(nextPage: number): void {
  if (nextPage < 1 || nextPage === page.value) return
  page.value = nextPage
  if (activeTab.value === 'listings') void loadListings(false)
}

function handlePageSizeChange(nextPageSize: ProductPageSize): void {
  if (nextPageSize === pageSize.value) return
  pageSize.value = nextPageSize
  page.value = 1
  if (activeTab.value === 'listings') void loadListings(false)
}

function handleResetFilters(): void {
  statusFilter.value = 'all'
  site.value = ''
  shop.value = ''
  operator.value = ''
  developer.value = ''
  categoryL1.value = ''
  categoryL2.value = ''
  page.value = 1
  if (activeTab.value === 'listings') void loadListings(false)
}

function handleRefreshActiveView(): void {
  if (activeTab.value === 'overview') {
    void loadOverview(true)
  } else if (activeTab.value === 'listings') {
    if (filtersState.status !== 'ok') void loadFilters(true)
    void loadListings(true)
  }
}

const isActiveViewLoading = computed(() => {
  if (activeTab.value === 'overview') return overviewState.status === 'loading'
  if (activeTab.value === 'listings') {
    return listingsState.status === 'loading' || filtersState.status === 'loading'
  }
  return false
})

const listingsBadgeRaw = computed<string | null>(() => {
  if (listingsState.data) return String(listingsState.data.total)
  if (overviewState.data) return overviewState.data.listingTotal
  return null
})

const listingsBadgeText = computed<string | null>(() => {
  if (listingsBadgeRaw.value === null) return null
  return formatRawMetric(listingsBadgeRaw.value)
})

onBeforeUnmount(() => {
  abortAllPendingRequests()
})
</script>

<template>
  <el-config-provider size="small">
    <PageFrame dense layout="data" :title="t('products.title')">
      <template #tabs>
        <div
          class="pd-seg"
          role="tablist"
          :aria-label="t('products.tab.groupLabel')"
          @keydown="onTabKeydown"
        >
          <button
            id="pd-tab-overview"
            ref="overviewTabBtnRef"
            type="button"
            role="tab"
            class="pd-seg-btn"
            :class="{ 'is-active': activeTab === 'overview' }"
            :aria-selected="activeTab === 'overview'"
            aria-controls="pd-tabpanel-overview"
            :tabindex="activeTab === 'overview' ? 0 : -1"
            @click="selectTab('overview')"
          >
            <span>{{ t('products.tab.overview') }}</span>
          </button>

          <button
            id="pd-tab-listings"
            ref="listingsTabBtnRef"
            type="button"
            role="tab"
            class="pd-seg-btn"
            :class="{ 'is-active': activeTab === 'listings' }"
            :aria-selected="activeTab === 'listings'"
            aria-controls="pd-tabpanel-listings"
            :tabindex="activeTab === 'listings' ? 0 : -1"
            @click="selectTab('listings')"
          >
            <span>{{ t('products.tab.listings') }}</span>
            <span
              v-if="listingsBadgeText !== null"
              class="pd-tab-pill pd-mono"
              :title="listingsBadgeRaw ?? undefined"
            >
              {{ listingsBadgeText }}
            </span>
          </button>
        </div>
      </template>

      <template #actions>
        <button
          type="button"
          class="pd-btn pd-btn--sm"
          :disabled="isActiveViewLoading || activeTab === null"
          @click="handleRefreshActiveView"
        >
          {{ isActiveViewLoading ? t('products.action.loading') : t('products.action.refresh') }}
        </button>
      </template>

      <ProductOverviewTab
        v-if="activeTab === 'overview'"
        :status="overviewState.status"
        :data="overviewState.data"
        :error="overviewState.error"
        @retry="loadOverview(true)"
        @jump-listings="handleJumpListings"
      />

      <ProductListingsTab
        v-else-if="activeTab === 'listings'"
        :status-filter="statusFilter"
        :site="site"
        :shop="shop"
        :operator="operator"
        :developer="developer"
        :category-l1="categoryL1"
        :category-l2="categoryL2"
        :page="page"
        :page-size="pageSize"
        :filters-status="filtersState.status"
        :filters-data="filtersState.data"
        :filters-error="filtersState.error"
        :listings-status="listingsState.status"
        :listings-data="listingsState.data"
        :listings-error="listingsState.error"
        @change-status="handleStatusChange"
        @change-dimension="handleDimensionChange"
        @change-page="handlePageChange"
        @change-page-size="handlePageSizeChange"
        @reset-filters="handleResetFilters"
        @retry-filters="loadFilters(true)"
        @retry-listings="loadListings(true)"
      />
    </PageFrame>
  </el-config-provider>
</template>
