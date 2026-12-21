<script setup lang="ts">
// 027 customer return orders: one row per published return order. A return is not a review, and its three text
// columns are the verified source meanings (return reason, product listing title, customer comments); the full
// text is read in the inspector, never in a clipped cell.
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { fetchReviewRows, parseReturnRow } from '../../api/reviews'
import OptionSelect from '../../components/form/OptionSelect.vue'
import DataState from '../../components/state/DataState.vue'
import TablePager from '../../components/table/TablePager.vue'
import { vTableViewport } from '../../components/table/tableViewport'
import { useBreakpoint } from '../../composables/useBreakpoint'
import { useQueryState } from '../../composables/useQueryState'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import type { OptionSet } from '../../types/common'
import type { ReturnRow, ReviewsOptions, ReviewsRow } from '../../types/reviews'
import { isResultStale } from '../../utils/stale'
import ProductReviewsField from './ProductReviewsField.vue'
import ProductReviewsFilterBar from './ProductReviewsFilterBar.vue'
import ProductReviewsInfoBar from './ProductReviewsInfoBar.vue'
import ProductScopeChips from './ProductScopeChips.vue'
import RecordInspector from './RecordInspector.vue'
import ReviewsTable from './ReviewsTable.vue'
import { chipsOf, nextSort, parseTerms, returnsBody, returnsCodec, rowKeyOf, termsText } from './reviewsCodec'
import {
  defaultGroupKeys,
  isTextualColumn,
  REVIEWS_COLUMNS,
  REVIEWS_GROUPS,
  REVIEWS_IDENTITY_GROUP,
  sortFieldOf,
  type ReviewsColumnDef,
} from './reviewsColumns'

import { returnReasonLabel } from './reviewsFormat'

const props = defineProps<{ options: ReviewsOptions }>()

const route = useRoute()
const router = useRouter()
const bp = useBreakpoint()

const sourceOptions = props.options.sources.returns
const qs = useQueryState(
  returnsCodec(props.options.paging.defaultSize, sourceOptions.sortableFields, props.options.paging.sizes),
)
const applied = computed(() => qs.applied.value)
const rows = useRequest(fetchReviewRows('returns', parseReturnRow))

const body = computed(() => returnsBody(applied.value))
const displayed = computed(() => rows.data.value)

watch(
  [() => JSON.stringify(applied.value), qs.revision],
  () => {
    void rows.run({ body: body.value })
  },
  { immediate: true },
)

const selectedGroups = ref<string[]>(defaultGroupKeys('returns'))
const groups = REVIEWS_GROUPS.returns
const serverColumns = computed<ReadonlySet<string>>(() => new Set(displayed.value?.columns ?? []))
const visibleColumns = computed<ReviewsColumnDef[]>(() =>
  REVIEWS_COLUMNS.returns.filter((column) => {
    if (!serverColumns.value.has(column.key)) return false
    return column.group === REVIEWS_IDENTITY_GROUP || selectedGroups.value.includes(column.group)
  }),
)

const allowedSort = computed<ReadonlySet<string>>(() => new Set(sourceOptions.sortableFields))
const chips = computed(() => chipsOf('returns', displayed.value?.queryEcho ?? body.value, props.options))
const provisional = computed(() => displayed.value === null)
const stale = computed(
  () => qs.isDirty.value || isResultStale(rows.phase.value, rows.dataParams.value, { body: body.value }),
)
const stateMeta = computed(() => (displayed.value?.completeness === 'unavailable' ? displayed.value : null))
const notes = computed(() => [t('reviews.note.returns'), t('reviews.note.common')])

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

const marketSet = computed(() => props.options.markets)
/** The return reason filter exists only when the server could derive the published reasons. */
const reasonSet = computed(() => {
  const source = props.options.returnReasons
  return source === undefined ? undefined : { ...source, options: source.options.map((option) => ({
    ...option, label: returnReasonLabel(option.id) ?? option.label,
  })) }
})

function reasonOf(set: OptionSet | undefined): string | null {
  return set?.state === 'unavailable' ? (set.unavailableReason ?? t('options.unavailable')) : null
}

const marketReason = computed<string | null>(() => reasonOf(marketSet.value))
const returnReasonReason = computed<string | null>(() =>
  reasonSet.value === undefined ? t('options.unavailable') : reasonOf(reasonSet.value),
)

function onSort(column: ReviewsColumnDef): void {
  const field = sortFieldOf(column)
  if (field === null || !allowedSort.value.has(field)) return
  qs.patchApplied({ sort: nextSort(applied.value.sort, field, isTextualColumn(column)), page: 1 })
}

const inspectedKey = computed<string | null>(() => {
  const value = route.query[rowKeyOf('returns')]
  const single = Array.isArray(value) ? value[0] : value
  return typeof single === 'string' && single.length > 0 ? single : null
})

const inspectedRow = computed<ReturnRow | null>(
  () => displayed.value?.rows.find((row) => row.rowKey === inspectedKey.value) ?? null,
)

function inspect(row: ReviewsRow): void {
  void router.push({ query: { ...route.query, [rowKeyOf('returns')]: row.rowKey } })
}

function closeInspector(): void {
  const query = { ...route.query }
  delete query[rowKeyOf('returns')]
  void router.push({ query })
}

function setPage(value: number): void {
  qs.patchApplied({ page: value })
}

function setPageSize(value: number): void {
  qs.patchApplied({ pageSize: value, page: 1 })
}

/** The product focus is an exact key list in the URL, so removing the chip clears the whole list. */
function clearProductScope(): void {
  qs.patchApplied({ productKeys: [], page: 1 })
}

function reload(): void {
  void rows.run({ body: body.value })
}
</script>

<template>
  <div class="rv">
    <ProductReviewsFilterBar
      :dirty="qs.isDirty.value"
      :issues="qs.issues.value"
      :loading="rows.phase.value === 'loading'"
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
            :option-set="marketSet"
            @update:model-value="(value) => (qs.draft.value.marketIds = value)"
          />
        </template>
      </ProductReviewsField>

      <ProductReviewsField :label="t('reviews.filter.returnReason')" :reason="returnReasonReason">
        <template #default="{ id }">
          <OptionSelect
            :id="id"
            :model-value="qs.draft.value.returnReasons"
            :option-set="reasonSet ?? null"
            @update:model-value="(value) => (qs.draft.value.returnReasons = value)"
          />
        </template>
      </ProductReviewsField>

      <ProductReviewsField :label="t('reviews.filter.returnDate')" :hint="t('reviews.filter.dateHint')" group-label>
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

    <ProductScopeChips :keys="applied.productKeys" @clear="clearProductScope" />

    <section v-table-viewport class="rv-sheet" :aria-label="t('reviews.tab.returns')">
      <ProductReviewsInfoBar
        v-model="selectedGroups"
        :meta="displayed"
        :count="displayed?.count ?? null"
        :chips="chips"
        :provisional="provisional"
        :notes="notes"
        :subtitle="t('reviews.subtitle.returns')"
        :loading="rows.phase.value === 'loading'"
        :groups="groups"
        @reload="reload"
      />

      <DataState
        :phase="rows.phase.value"
        :error="rows.error.value"
        :has-data="displayed !== null"
        :is-empty="(displayed?.rows.length ?? 0) === 0"
        :meta="stateMeta"
        :stale="stale"
        :empty-title="t('reviews.empty.returns')"
        :empty-detail="t('reviews.empty.detail')"
        @retry="rows.retry"
      >
        <ReviewsTable
          source="returns"
          :columns="visibleColumns"
          :rows="displayed?.rows ?? []"
          :sort="applied.sort"
          :allowed-sort="sourceOptions.sortableFields"
          :pinned="bp.atLeast('sm')"
          :selected-row-key="inspectedKey"
          :disabled="rows.phase.value === 'loading'"
          @inspect="inspect"
          @sort="onSort"
        />
      </DataState>

      <div class="rv-foot">
        <TablePager
          :page="applied.page"
          :page-size="applied.pageSize"
          :page-sizes="props.options.paging.sizes"
          :count="displayed?.count ?? null"
          :rows-on-page="displayed?.rows.length ?? 0"
          :disabled="rows.phase.value === 'loading'"
          @update:page="setPage"
          @update:page-size="setPageSize"
        />
      </div>
    </section>

    <RecordInspector
      source="returns"
      :row-key="inspectedKey"
      :from-row="inspectedRow"
      @close="closeInspector"
    />
  </div>
</template>
