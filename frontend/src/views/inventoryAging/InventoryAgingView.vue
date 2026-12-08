<script setup lang="ts">
// FBA inventory aging visual analytics workspace.
// One GET /api/inventory/aging per applied query (shop, region); only the applied query requests data (the draft never
// does), a newer request aborts the older one (useRequest) and an error stays visible: there is no mock or substitute
// data. Figures are shown only when complete; partial subtotals, empty scopes and errors are kept apart.
// Visual architecture:
//   1. Page header row: title + snapshot info popover + shop/region/reset/refresh filter bar on the same desktop row
//      (no persistent valuation subtitle).
//   2. Grouped KPI deck: 3 independent valuation metrics (Total, Selling, Transit) + paired >90d and >180d exposure tiles.
//   3. Three prominent doughnut chart cards (Value by age, Quantity by age, >90-day quantity by category) with center
//      totals/hover readouts, coordinated age-bucket highlighting, and honest partial/empty ring states.
//   4. Exact 5-bucket comparison ledger + full >90-day category detail drawer when categories exceed 7 segments.
import { computed, ref, watch } from 'vue'
import { fetchInventoryAging } from '../../api/inventoryAging'
import { ApiError } from '../../api/http'
import PageFrame from '../../components/layout/PageFrame.vue'
import DataState from '../../components/state/DataState.vue'
import StateNotice from '../../components/state/StateNotice.vue'
import { useQueryState } from '../../composables/useQueryState'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import { AGING_BUCKET_KEYS, type AgingQuery } from '../../types/inventoryAging'
import { isResultStale } from '../../utils/stale'
import AgingBucketTable from './AgingBucketTable.vue'
import AgingCategoryRanking from './AgingCategoryRanking.vue'
import { agingCodec } from './agingCodec'
import AgingDonutCard from './AgingDonutCard.vue'
import AgingFilterBar from './AgingFilterBar.vue'
import AgingKpiStrip from './AgingKpiStrip.vue'
import { buildAgingInfo } from './agingInfo'
import AgingInfoPopover from './AgingInfoPopover.vue'
import {
  buildBucketRows,
  buildCategoryDonut,
  buildKpis,
  buildQuantityDonut,
  buildValueDonut,
  CATEGORY_MAX_SEGMENTS,
} from './agingModel'
import './aging.css'

const qs = useQueryState(agingCodec)
const applied = computed(() => qs.applied.value)
const request = useRequest(fetchInventoryAging)

watch(
  [() => JSON.stringify(applied.value), qs.revision],
  () => {
    void request.run({ ...applied.value })
  },
  { immediate: true },
)

const data = computed(() => request.data.value)
const loading = computed(() => request.phase.value === 'loading')
const stale = computed(() => qs.isDirty.value || isResultStale(request.phase.value, request.dataParams.value, applied.value))

/**
 * The DataState detail line shows server text. A missing migration (503) and a rejected filter (400) are replaced by fixed
 * localized messages; any other failure keeps the generic state wording and stays distinct from an empty result.
 */
const shownError = computed<ApiError | null>(() => {
  const error = request.error.value
  if (error === null) return null
  if (error.status === 503 && error.code === 'FBA aging migration 0030 is not installed.')
    return new ApiError('unavailable', error.message, error.status, t('aging.error.notInstalled'), error.code)
  if (error.kind === 'http' && error.status === 400) return new ApiError('http', error.message, error.status, t('aging.error.badQuery'))
  return error
})

function patchDraft(value: Partial<AgingQuery>): void {
  qs.draft.value = { ...qs.draft.value, ...value }
}

type Body = 'content' | 'empty' | 'unavailable'

const body = computed<Body>(() => {
  const response = data.value
  if (response === null) return 'content'
  if (response.completeness === 'unavailable') return 'unavailable'
  if (response.completeness === 'empty' || response.rowCount === 0) return 'empty'
  return 'content'
})

const kpis = computed(() => (data.value === null ? [] : buildKpis(data.value.summary)))
const valueRing = computed(() => (data.value === null ? null : buildValueDonut(data.value.buckets)))
const quantityRing = computed(() => (data.value === null ? null : buildQuantityDonut(data.value.buckets)))
const categoryRing = computed(() => (data.value === null ? null : buildCategoryDonut(data.value.categories, data.value.summary.over90Quantity)))
const bucketRows = computed(() => (data.value === null ? [] : buildBucketRows(data.value.buckets)))
const hasCollapsedCategories = computed(() => (data.value?.categories.length ?? 0) > CATEGORY_MAX_SEGMENTS)

// Shared age-bucket hover/focus/pin key across Value donut, Quantity donut and the 5-bucket comparison table.
const hoveredBucketKey = ref<string | null>(null)
const pinnedBucketKey = ref<string | null>(null)
const activeBucketKey = computed<string | null>(() => hoveredBucketKey.value ?? pinnedBucketKey.value)
const BUCKET_KEY_SET: ReadonlySet<string> = new Set<string>(AGING_BUCKET_KEYS)

function onBucketHover(key: string | null): void {
  hoveredBucketKey.value = key !== null && BUCKET_KEY_SET.has(key) ? key : null
}

function onBucketPin(key: string): void {
  if (!BUCKET_KEY_SET.has(key)) return
  pinnedBucketKey.value = pinnedBucketKey.value === key ? null : key
}

// Snapshot metadata, completeness explanation, every warning and the calculation notes live behind one icon next to the
// title (no standing meta line or banners). Metric-level Incomplete/Unavailable, empty, error and stale states are unchanged.
const info = computed(() => (data.value === null ? null : buildAgingInfo(data.value)))
</script>

<template>
  <el-config-provider size="small">
    <PageFrame dense layout="analysis" :title="t('nav.inventoryAging')">
      <template v-if="info !== null" #context>
        <AgingInfoPopover :info="info" />
      </template>
      <template #actions>
        <AgingFilterBar
          :draft="qs.draft.value"
          :dirty="qs.isDirty.value"
          :loading="loading"
          @patch="patchDraft"
          @apply="qs.apply"
          @discard="qs.discard"
          @reset="qs.reset"
        />
      </template>

      <div class="ag">
        <DataState
          :phase="request.phase.value"
          :error="shownError"
          :has-data="data !== null"
          :is-empty="false"
          :meta="null"
          :stale="stale"
          @retry="request.retry"
        >
          <template v-if="data !== null">
            <div v-if="body === 'unavailable'" class="ag-state-card">
              <StateNotice
                kind="unavailable"
                :title="t('aging.unavailable.title')"
                :detail="t('aging.unavailable.detail')"
              />
            </div>
            <div v-else-if="body === 'empty'" class="ag-state-card">
              <StateNotice kind="empty" :title="t('aging.empty.title')" :detail="t('aging.empty.detail')" />
            </div>

            <div v-else class="ag-analysis">
              <section class="ag-panel ag-panel--kpi" :aria-label="t('aging.section.kpi')">
                <header class="ag-panel__head">
                  <h2 class="ag-block__title">{{ t('aging.section.kpi') }}</h2>
                </header>
                <div class="ag-panel__body">
                  <AgingKpiStrip :kpis="kpis" />
                </div>
              </section>

              <section class="ag-panel ag-panel--charts" :aria-label="t('aging.section.structure')">
                <header class="ag-panel__head">
                  <h2 class="ag-block__title">{{ t('aging.section.structure') }}</h2>
                  <div class="ag-palette-legend">
                    <button
                      v-for="row in bucketRows"
                      :key="row.key"
                      type="button"
                      class="ag-palette-chip"
                      :class="{ 'ag-palette-chip--active': activeBucketKey === row.key }"
                      :aria-pressed="pinnedBucketKey === row.key"
                      @click="onBucketPin(row.key)"
                      @mouseenter="onBucketHover(row.key)"
                      @mouseleave="onBucketHover(null)"
                      @focus="onBucketHover(row.key)"
                      @blur="onBucketHover(null)"
                    >
                      <span class="ag-swatch" :style="{ background: row.color }" aria-hidden="true" />
                      <span>{{ row.label }}</span>
                    </button>
                  </div>
                </header>

                <div class="ag-panel__body">
                  <div class="ag-rings">
                    <AgingDonutCard
                      v-if="valueRing"
                      :title="t('aging.chart.value')"
                      :model="valueRing"
                      :unit="t('aging.unit.rmbW')"
                      :active-key="activeBucketKey"
                      @hover-key="onBucketHover"
                      @pick-key="onBucketPin"
                    />
                    <AgingDonutCard
                      v-if="quantityRing"
                      :title="t('aging.chart.quantity')"
                      :model="quantityRing"
                      :unit="t('aging.unit.pcs')"
                      :active-key="activeBucketKey"
                      @hover-key="onBucketHover"
                      @pick-key="onBucketPin"
                    />
                    <AgingDonutCard
                      v-if="categoryRing"
                      :title="t('aging.chart.category')"
                      :model="categoryRing"
                      :unit="t('aging.unit.pcs')"
                      :extra-head="t('aging.category.skuHead')"
                    />
                  </div>
                </div>
              </section>

              <section class="ag-panel ag-panel--ledger" :aria-label="t('aging.table.title')">
                <header class="ag-panel__head">
                  <h2 class="ag-block__title">{{ t('aging.table.title') }}</h2>
                </header>
                <div class="ag-panel__body ag-panel__body--ledger">
                  <AgingBucketTable
                    :rows="bucketRows"
                    :active-key="activeBucketKey"
                    @hover-key="onBucketHover"
                  />

                  <details v-if="hasCollapsedCategories" class="ag-cat-drawer">
                    <summary class="ag-cat-drawer__sum">
                      <span>{{ t('aging.chart.category') }}</span>
                      <span class="ag-cat-drawer__count yfn-num">({{ data.categories.length }})</span>
                    </summary>
                    <div class="ag-cat-drawer__body">
                      <AgingCategoryRanking :categories="data.categories" :total="data.summary.over90Quantity" />
                    </div>
                  </details>
                </div>
              </section>
            </div>
          </template>
        </DataState>
      </div>
    </PageFrame>
  </el-config-provider>
</template>
