<script setup lang="ts">
// The product ledger of the searched scope: one row per source account, market and ASIN, paged by the server, with an
// independent matched row count per source and the return quantity of that key. The figures are read side by side and
// are never summed, and a source with no row for the key shows a muted 0 instead of hiding the cell. Each row stacks the
// exact key (ASIN, account, market, SKU) above four labeled figures, so it fits a narrow left pane. Selecting a row
// focuses the whole overview on that exact key: two accounts that share a market and an ASIN stay two rows and two
// focuses. The body is always mounted; `open` only collapses it where the ledger is not a persistent pane (CSS decides:
// on a wide investigation layout the ledger stays open and the toggle is hidden), so toggling never remounts or refetches.
import type { ApiError } from '../../api/http'
import DataState from '../../components/state/DataState.vue'
import TablePager from '../../components/table/TablePager.vue'
import type { RequestPhase } from '../../composables/useRequest'
import { t } from '../../i18n'
import type { ReviewsProductKey, ReviewsProductRow, ReviewsProductsResponse, ReviewSource } from '../../types/reviews'
import { REVIEW_SOURCES } from '../../types/reviews'
import { formatCount, formatDecimal } from '../../utils/format'
import { SOURCE_LABEL, productKeyId, productKeyLabel } from './reviewsCodec'

const props = defineProps<{
  data: ReviewsProductsResponse | null
  phase: RequestPhase
  error: ApiError | null
  page: number
  pageSize: number
  pageSizes: readonly number[]
  selected: readonly ReviewsProductKey[]
  loading: boolean
  /** Open while nothing is focused; the header toggle and a row selection both control it. */
  open: boolean
}>()

const emit = defineEmits<{
  select: [row: ReviewsProductRow]
  clear: []
  toggle: []
  retry: []
  page: [value: number]
  pageSize: [value: number]
}>()

/** The exact key of a ledger row, or null when the stored rows carry no account and no key can be formed. */
function keyOf(row: ReviewsProductRow): ReviewsProductKey | null {
  if (row.sourceAccount === null || row.sourceAccount === '') return null
  return { sourceAccount: row.sourceAccount, marketId: row.marketId, asin: row.asin }
}

function isSelected(row: ReviewsProductRow): boolean {
  const key = keyOf(row)
  if (key === null) return false
  const id = productKeyId(key)
  return props.selected.some((entry) => productKeyId(entry) === id)
}

function onSelect(row: ReviewsProductRow): void {
  if (props.loading || keyOf(row) === null) return
  emit('select', row)
}

function countText(row: ReviewsProductRow, source: ReviewSource): string | null {
  const value = row.counts[source]
  return value === null ? null : formatDecimal(value, 'integer')
}

/** A source without a matched row for this key is a real 0, and it is rendered muted as the contract states. */
function isZero(row: ReviewsProductRow, source: ReviewSource): boolean {
  return row.counts[source] === '0'
}

function countsTitle(row: ReviewsProductRow, source: ReviewSource): string {
  const count = countText(row, source)
  return t('reviews.overview.ledger.countTip', {
    source: t(SOURCE_LABEL[source]),
    count: count ?? t('value.missing'),
  })
}

const quantityText = (row: ReviewsProductRow): string | null =>
  row.returnQuantity === null ? null : formatDecimal(row.returnQuantity, 'integer')

function skuText(row: ReviewsProductRow): string | null {
  if (row.skus.length === 0) return null
  if (row.skus.length === 1) return row.skus[0]
  return `${row.skus[0]} ${t('reviews.product.moreSkus', { count: row.skus.length - 1 })}`
}

/** The accessible name of a ledger row: the exact key, every SKU, the three counts and the return quantity. */
function rowLabel(row: ReviewsProductRow): string {
  const key = keyOf(row)
  const parts: string[] = [key === null ? row.asin : productKeyLabel(key)]
  if (row.skus.length > 0) parts.push(`${t('reviews.col.sku')} ${row.skus.join(', ')}`)
  for (const source of REVIEW_SOURCES) parts.push(countsTitle(row, source))
  const quantity = quantityText(row)
  if (quantity !== null) parts.push(t('reviews.overview.ledger.returnQty', { count: quantity }))
  return parts.join(', ')
}

const count = () => props.data?.count ?? null
const rows = () => props.data?.rows ?? []
/** The list key of a ledger row: the exact product key, or the identity it does have when no key can be formed. */
function keyId(row: ReviewsProductRow): string {
  const key = keyOf(row)
  return key === null ? `${row.asin}-${row.marketId ?? ''}` : productKeyId(key)
}
</script>

<template>
  <section class="yfn-panel rv-rail" :class="{ 'rv-rail--collapsed': !open }" :aria-label="t('reviews.overview.rail')">
    <header class="rv-rail__head">
      <h3 class="rv-ovp__title">{{ t('reviews.overview.rail') }}</h3>
      <span class="rv-rail__count yfn-num">{{ formatCount(count()) ?? t('provenance.countUnavailable') }}</span>
      <button
        type="button"
        class="rv-chip rv-rail__all"
        :class="{ 'rv-rail__all--on': selected.length === 0 }"
        :aria-pressed="selected.length === 0"
        :title="t('reviews.overview.railAllTip')"
        @click="emit('clear')"
      >
        {{ t('reviews.overview.railAll') }}
      </button>
      <button
        type="button"
        class="rv-chip rv-rail__toggle"
        :aria-expanded="open"
        :title="open ? t('reviews.overview.railHide') : t('reviews.overview.railShow')"
        @click="emit('toggle')"
      >
        {{ open ? '▾' : '▸' }}
        <span class="yfn-sr-only">{{ open ? t('reviews.overview.railHide') : t('reviews.overview.railShow') }}</span>
      </button>
    </header>

    <div class="rv-rail__body">
      <p class="rv-rail__note">{{ t('reviews.overview.railNote') }}</p>

      <DataState
        :phase="phase"
        :error="error"
        :has-data="data !== null"
        :is-empty="rows().length === 0"
        :meta="data"
        :empty-title="t('reviews.overview.railEmpty')"
        :empty-detail="t('reviews.overview.railEmptyDetail')"
        @retry="emit('retry')"
      >
        <ul class="rv-rail__list">
          <li v-for="row in rows()" :key="keyId(row)">
            <button
              type="button"
              class="rv-rail__row"
              :class="{ 'rv-rail__row--on': isSelected(row) }"
              :aria-pressed="isSelected(row)"
              :aria-label="rowLabel(row)"
              :title="keyOf(row) === null ? t('reviews.overview.ledger.noKey') : t('reviews.overview.ledger.select')"
              :disabled="loading || keyOf(row) === null"
              @click="onSelect(row)"
            >
              <span class="rv-rail__main">
                <span class="rv-rail__idline">
                  <span class="rv-rail__id yfn-mono">{{ row.asin }}</span>
                  <span class="rv-rail__market">{{ row.marketId ?? t('value.missing') }}</span>
                </span>
                <span class="rv-rail__meta">
                  <span class="rv-rail__account" :title="row.sourceAccount ?? undefined">{{ row.sourceAccount ?? t('value.missing') }}</span>
                  <span v-if="skuText(row) !== null" class="rv-rail__sku" :title="row.skus.join(', ')">{{ skuText(row) }}</span>
                </span>
              </span>
              <span class="rv-rail__stats">
                <span class="rv-rail__stat" :title="countsTitle(row, 'reviews')">
                  <span class="rv-rail__statk">{{ t(SOURCE_LABEL.reviews) }}</span>
                  <span class="rv-rail__num yfn-num" :class="{ 'rv-rail__num--zero': isZero(row, 'reviews') }">
                    {{ countText(row, 'reviews') ?? t('value.missing') }}
                  </span>
                </span>
                <span class="rv-rail__stat" :title="countsTitle(row, 'returns')">
                  <span class="rv-rail__statk">{{ t(SOURCE_LABEL.returns) }}</span>
                  <span class="rv-rail__num yfn-num" :class="{ 'rv-rail__num--zero': isZero(row, 'returns') }">
                    {{ countText(row, 'returns') ?? t('value.missing') }}
                  </span>
                </span>
                <span class="rv-rail__stat" :title="t('reviews.overview.railQty')">
                  <span class="rv-rail__statk">{{ t('reviews.overview.railQty') }}</span>
                  <span class="rv-rail__num yfn-num rv-rail__qty">{{ quantityText(row) ?? t('value.missing') }}</span>
                </span>
                <span class="rv-rail__stat" :title="countsTitle(row, 'voc')">
                  <span class="rv-rail__statk">{{ t(SOURCE_LABEL.voc) }}</span>
                  <span class="rv-rail__num yfn-num" :class="{ 'rv-rail__num--zero': isZero(row, 'voc') }">
                    {{ countText(row, 'voc') ?? t('value.missing') }}
                  </span>
                </span>
              </span>
            </button>
          </li>
        </ul>
      </DataState>

      <div class="rv-rail__foot">
        <TablePager
          :page="page"
          :page-size="pageSize"
          :page-sizes="pageSizes"
          :count="count()"
          :rows-on-page="rows().length"
          :disabled="loading"
          @update:page="emit('page', $event)"
          @update:page-size="emit('pageSize', $event)"
        />
      </div>
    </div>
  </section>
</template>
