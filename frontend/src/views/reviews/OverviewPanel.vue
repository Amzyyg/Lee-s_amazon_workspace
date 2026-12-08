<script setup lang="ts">
// The integrated overview is a product investigation layout: the product ledger of the searched scope is the left
// pane (persistently open where the available width allows; a collapsible selector above the canvas otherwise) and
// the analytical canvas sits on the right with its exact focus scope stated first. A focused product key narrows
// every canvas figure but never the ledger. The return reason share is the primary analysis: it answers what share
// each reason holds and how that share moved, from the aggregate endpoint over all matched rows, never from a loaded
// page. Reviews ratings and the customer voice snapshot stay visible as secondary context, each keeping its own
// source state and its own figures — the three sources are read side by side and are never summed, averaged or
// merged into a rate. The layout switch is pure CSS on the same component instances, so it never refetches.
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter, type LocationQueryRaw } from 'vue-router'
import { fetchReviewRows, fetchReviewsProducts, fetchReviewsVisualization, parseVocRow } from '../../api/reviews'
import OptionSelect from '../../components/form/OptionSelect.vue'
import { useQueryState } from '../../composables/useQueryState'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import type {
  ReviewsAggregateBlock,
  ReviewsBucketUnit,
  ReviewsOptions,
  ReviewsProductKey,
  ReviewsProductRow,
  ReviewSource,
} from '../../types/reviews'
import { formatCount } from '../../utils/format'
import { isResultStale } from '../../utils/stale'
import OverviewRail from './OverviewRail.vue'
import OverviewRatings from './OverviewRatings.vue'
import OverviewReasonShare from './OverviewReasonShare.vue'
import OverviewSnapshot from './OverviewSnapshot.vue'
import ProductReviewsField from './ProductReviewsField.vue'
import ProductReviewsFilterBar from './ProductReviewsFilterBar.vue'
import { parseTerms, productKeyId, productKeysLabel, termsText, writeProductKeys } from './reviewsCodec'
import {
  daySpanAllowed,
  overviewCodec,
  overviewScope,
  productsBody,
  unitOf,
  visualizationBody,
  vocSnapshotBody,
} from './reviewsOverview'

const props = defineProps<{ options: ReviewsOptions }>()

const route = useRoute()
const router = useRouter()

const railPageSize = props.options.paging.sizes[0] ?? props.options.paging.defaultSize
const qs = useQueryState(overviewCodec(props.options.paging.sizes, railPageSize))

const applied = computed(() => qs.applied.value)
const scope = computed(() => overviewScope(applied.value))
const focusKeys = computed(() => applied.value.productKeys)
const unit = computed(() => applied.value.unit)
const visualizationQuery = computed(() => visualizationBody(scope.value, unit.value))
const ledgerQuery = computed(() => productsBody(scope.value, applied.value.page, applied.value.pageSize))
const snapshotQuery = computed(() => vocSnapshotBody(scope.value, railPageSize))

const aggregates = useRequest(fetchReviewsVisualization)
const products = useRequest(fetchReviewsProducts)
const snapshots = useRequest(fetchReviewRows('voc', parseVocRow))

watch(
  [() => JSON.stringify(visualizationQuery.value), qs.revision],
  () => {
    void aggregates.run({ body: visualizationQuery.value })
  },
  { immediate: true },
)

// The ledger lists the searched scope, so a focused key never narrows it and selecting a row does not reload it.
watch(
  [() => JSON.stringify(ledgerQuery.value), qs.revision],
  () => {
    void products.run({ body: ledgerQuery.value })
  },
  { immediate: true },
)

// Snapshot metrics only exist per product row, so they are read only while a key is focused.
watch(
  [() => JSON.stringify(snapshotQuery.value), qs.revision],
  () => {
    if (focusKeys.value.length === 0) {
      snapshots.reset()
      return
    }
    void snapshots.run({ body: snapshotQuery.value })
  },
  { immediate: true },
)

const blocks = computed<Record<ReviewSource, ReviewsAggregateBlock | null>>(() => {
  const map: Record<ReviewSource, ReviewsAggregateBlock | null> = { reviews: null, returns: null, voc: null }
  for (const block of aggregates.data.value?.rows ?? []) map[block.source] = block
  return map
})

const loading = computed(() => aggregates.phase.value === 'loading')
const failed = computed(() => aggregates.phase.value === 'error')
const warnings = computed(() => aggregates.data.value?.warnings ?? [])
const snapshotRows = computed(() => snapshots.data.value?.rows ?? [])
const snapshotCount = computed(() => snapshots.data.value?.count ?? null)
const stale = computed(
  () =>
    qs.isDirty.value ||
    isResultStale(aggregates.phase.value, aggregates.dataParams.value, { body: visualizationQuery.value }),
)

const dayAllowed = computed(() => daySpanAllowed(applied.value.startDate, applied.value.endDate))

/**
 * The ledger's collapsed state only applies where it is a stacked selector (narrow): there it opens while nothing is
 * focused and folds once a product is. On the wide two-pane layout CSS keeps it open and hides the toggle, so a
 * desktop selection never collapses the ledger.
 */
const railOpen = ref(focusKeys.value.length === 0)
watch(focusKeys, (keys) => {
  railOpen.value = keys.length === 0
})

function toggleRail(): void {
  railOpen.value = !railOpen.value
}

/** The ledger row identity of a product row, or null when it carries no account and cannot form a key. */
function ledgerKeyId(row: ReviewsProductRow): string | null {
  if (row.sourceAccount === null || row.sourceAccount === '') return null
  return productKeyId({ sourceAccount: row.sourceAccount, marketId: row.marketId, asin: row.asin })
}

/** The first source SKU of a focused key, taken from the ledger row that carries it. Never invented when absent. */
function skuOf(key: ReviewsProductKey): string | null {
  const id = productKeyId(key)
  const row = (products.data.value?.rows ?? []).find((entry) => ledgerKeyId(entry) === id)
  return row === undefined || row.skus.length === 0 ? null : row.skus[0]
}

const focusText = computed(() => {
  const keys = focusKeys.value
  if (keys.length === 0) {
    const total = products.data.value?.count ?? null
    return total === null
      ? t('reviews.overview.focus.all')
      : t('reviews.overview.focus.allKeys', { count: formatCount(total) ?? '' })
  }
  if (keys.length > 1) return productKeysLabel(keys)
  const key = keys[0]
  const sku = skuOf(key)
  return sku === null ? productKeysLabel(keys) : `${productKeysLabel(keys)} · ${t('reviews.overview.focus.sku', { sku })}`
})

const termsField = computed({
  get: () => termsText(qs.draft.value.terms),
  set: (value: string) => {
    qs.draft.value.terms = parseTerms(value)
  },
})

const dateRange = computed<string[] | null>({
  get: () =>
    qs.draft.value.startDate !== '' && qs.draft.value.endDate !== ''
      ? [qs.draft.value.startDate, qs.draft.value.endDate]
      : null,
  set: (value: string[] | null) => {
    qs.draft.value.startDate = value?.[0] ?? ''
    qs.draft.value.endDate = value?.[1] ?? ''
  },
})

const marketReason = computed<string | null>(() =>
  props.options.markets.state === 'unavailable'
    ? (props.options.markets.unavailableReason ?? t('options.unavailable'))
    : null,
)

/** The keys the drilled tab keeps: the overview scope, so both views describe the same matched rows. */
function scopeKeys(): LocationQueryRaw {
  const current = scope.value
  return {
    q: current.terms.length > 0 ? [...current.terms] : undefined,
    mk: current.marketIds.length > 0 ? [...current.marketIds] : undefined,
    pk: writeProductKeys(current.productKeys),
  }
}

/** A row key of another tab can never resolve here, so the drilled tab starts without an open inspector. */
function baseQuery(): LocationQueryRaw {
  const query: LocationQueryRaw = { ...route.query }
  delete query['rv.row']
  delete query['rt.row']
  delete query['vc.row']
  return { ...query, ...scopeKeys() }
}

function goReviews(star: string | null, range: { start: string; end: string } | null): void {
  const query = baseQuery()
  const start = range?.start ?? (applied.value.startDate === '' ? null : applied.value.startDate)
  const end = range?.end ?? (applied.value.endDate === '' ? null : applied.value.endDate)
  query['rv.from'] = start ?? undefined
  query['rv.to'] = end ?? undefined
  query['rv.star'] = star === null ? undefined : [star]
  query['rv.page'] = undefined
  void router.push({ name: 'product-reviews', params: { source: 'reviews' }, query })
}

function goReturns(reason: string | null, range: { start: string; end: string } | null): void {
  const query = baseQuery()
  const start = range?.start ?? (applied.value.startDate === '' ? null : applied.value.startDate)
  const end = range?.end ?? (applied.value.endDate === '' ? null : applied.value.endDate)
  query['rt.from'] = start ?? undefined
  query['rt.to'] = end ?? undefined
  query['rt.reason'] = reason === null ? undefined : [reason]
  query['rt.page'] = undefined
  void router.push({ name: 'product-reviews', params: { source: 'returns' }, query })
}

function goVoc(health: string | null): void {
  const query = baseQuery()
  query['vc.health'] = health === null ? undefined : [health]
  query['vc.page'] = undefined
  void router.push({ name: 'product-reviews', params: { source: 'voc' }, query })
}

function setUnit(value: string | number | boolean): void {
  const next: ReviewsBucketUnit = unitOf(String(value))
  if (next === unit.value) return
  qs.patchApplied({ unit: next })
}

function onSelect(row: ReviewsProductRow): void {
  if (row.sourceAccount === null || row.sourceAccount === '') return
  qs.patchApplied({
    productKeys: [{ sourceAccount: row.sourceAccount, marketId: row.marketId, asin: row.asin }],
  })
  railOpen.value = false
}

function clearFocus(): void {
  if (focusKeys.value.length === 0) return
  qs.patchApplied({ productKeys: [] })
}

function setPage(value: number): void {
  qs.patchApplied({ page: value })
}

function setPageSize(value: number): void {
  qs.patchApplied({ pageSize: value, page: 1 })
}

function reload(): void {
  void aggregates.run({ body: visualizationQuery.value })
  void products.run({ body: ledgerQuery.value })
  if (focusKeys.value.length > 0) void snapshots.run({ body: snapshotQuery.value })
}
</script>

<template>
  <div class="rv">
    <ProductReviewsFilterBar
      :dirty="qs.isDirty.value"
      :issues="qs.issues.value"
      :loading="aggregates.phase.value === 'loading'"
      @apply="qs.apply"
      @discard="qs.discard"
      @reset="qs.reset"
    >
      <ProductReviewsField :label="t('reviews.filter.terms')" :hint="t('reviews.filter.termsHint')" wide>
        <template #default="{ id }">
          <el-input
            :id="id"
            v-model="termsField"
            type="textarea"
            :autosize="{ minRows: 1, maxRows: 4 }"
            :placeholder="t('reviews.filter.termsPlaceholder')"
            clearable
          />
        </template>
      </ProductReviewsField>

      <ProductReviewsField :label="t('reviews.filter.market')" :reason="marketReason">
        <template #default="{ id }">
          <OptionSelect
            :id="id"
            :model-value="qs.draft.value.marketIds"
            :option-set="props.options.markets"
            @update:model-value="(value) => (qs.draft.value.marketIds = value)"
          />
        </template>
      </ProductReviewsField>

      <ProductReviewsField :label="t('date.range')" :hint="t('reviews.filter.dateHint')" group-label>
        <template #default>
          <el-date-picker
            v-model="dateRange"
            type="daterange"
            value-format="YYYY-MM-DD"
            unlink-panels
            :start-placeholder="t('date.start')"
            :end-placeholder="t('date.end')"
          />
        </template>
      </ProductReviewsField>
    </ProductReviewsFilterBar>

    <div class="rv-ov">
      <div class="rv-inv">
        <div class="rv-inv__ledger">
          <OverviewRail
            :data="products.data.value"
            :phase="products.phase.value"
            :error="products.error.value"
            :page="applied.page"
            :page-size="applied.pageSize"
            :page-sizes="props.options.paging.sizes"
            :selected="focusKeys"
            :loading="products.phase.value === 'loading'"
            :open="railOpen"
            @select="onSelect"
            @clear="clearFocus"
            @toggle="toggleRail"
            @retry="() => products.retry()"
            @page="setPage"
            @page-size="setPageSize"
          />
        </div>

        <div class="rv-inv__canvas">
          <div class="rv-ov__strip">
            <div class="rv-ov__strip-main">
              <span class="rv-ov__focus">
                <span class="rv-ov__focusk">{{ t('reviews.overview.focus.product') }}</span>
                <strong class="rv-ov__focusv">{{ focusText }}</strong>
              </span>
              <button v-if="focusKeys.length > 0" type="button" class="rv-chip rv-chip--action" @click="clearFocus">
                {{ t('reviews.overview.focus.clear') }}
              </button>
              <span v-if="stale" class="rv-chip rv-chip--warn" role="status">{{ t('state.stale.title') }}</span>
              <span class="rv-ov__tools">
                <el-popover v-if="warnings.length > 0" trigger="click" placement="bottom-end" :width="360">
                  <template #reference>
                    <button type="button" class="rv-chip rv-chip--warn">
                      {{ t('provenance.warnings', { count: warnings.length }) }}
                    </button>
                  </template>
                  <ul class="rv-pop">
                    <li v-for="(warning, index) in warnings" :key="index">{{ warning }}</li>
                  </ul>
                </el-popover>
                <el-tooltip :content="t('reviews.overview.reloadHint')" placement="top">
                  <el-button size="small" :disabled="loading" @click="reload">{{ t('reviews.overview.reload') }}</el-button>
                </el-tooltip>
              </span>
            </div>
            <p class="rv-ov__note">{{ t('reviews.note.overview') }}</p>
          </div>

          <div class="rv-analysis">
            <OverviewReasonShare
              :block="blocks.returns"
              :unit="unit"
              :day-allowed="dayAllowed"
              :loading="loading"
              :failed="failed"
              @unit="setUnit"
              @reason="(value, range) => goReturns(value, range)"
              @period="(range) => goReturns(null, range)"
              @scope="goReturns(null, null)"
            />

            <div class="rv-ctx">
              <OverviewRatings
                :block="blocks.reviews"
                :loading="loading"
                :failed="failed"
                @star="(value) => goReviews(value, null)"
              />
              <OverviewSnapshot
                :block="blocks.voc"
                :rows="snapshotRows"
                :count="snapshotCount"
                :keys="focusKeys"
                :loading="snapshots.phase.value === 'loading'"
                :failed="snapshots.phase.value === 'error'"
                @health="(value) => goVoc(value)"
                @voc-scope="goVoc(null)"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
