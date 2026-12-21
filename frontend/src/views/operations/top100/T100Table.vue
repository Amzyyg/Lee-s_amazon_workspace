<script setup lang="ts">
// Product table of one Top100 snapshot, compact. Column order: 小类排名 | 变化 | 大类排名 | 图片 | ASIN | 品牌 | 售价 | 星级 |
// 评论数 | 销量 | 日均(估) | 上架时间 | 上架天数 | 配送方式 | A+ | 视频.
// Rows are sorted by the actual minor-category rank (null last). Variants of ONE family (same valid parent ASIN AND same
// non-null minor rank) fold into one real child as representative; expanding shows every child once. Rank alone is never a
// family identity. Sales are units: parent monthly units on a collapsed/standalone row (never summed across children), child
// last-30-day units on an expanded child row; the daily figure is an estimate (units / 30). Unknown is a dash, zero is kept.
// The 变化 column is the small-category rank movement of THAT row's own ASIN against the previous business day's complete
// snapshot: ⬆️n / ⬇️n / "-" (unchanged) / 新增, and 待对比 or 未知 when no comparison is possible (never a bare dash).
import { computed, ref, watch } from 'vue'
import { t } from '../../../i18n'
import type { Top100Product } from '../../../types/operations'
import { rankMovementCell, type RankMovement, type RankMovementCell } from './top100Compare'
import {
  DASH,
  buildDisplayRows,
  childSalesView,
  flagView,
  formatCount,
  formatDay,
  formatListingDays,
  formatPrice,
  formatRating,
  groupFamilies,
  parentSalesView,
  priceTitle,
  ratingFills,
  ratingLabel,
  rankTitle,
  rankView,
  salesDailyText,
  salesDailyTitle,
  salesText,
  salesTitle,
  sortByMinorRank,
  type SalesView,
  type Top100DisplayRow,
} from './top100Format'

const props = withDefaults(
  defineProps<{
    products: Top100Product[]
    snapshotCurrency: string
    /** Movement per ASIN of this snapshot against the previous business day's complete snapshot; empty = nothing to show. */
    movements?: ReadonlyMap<string, RankMovement>
    /** Why the column cannot be compared (loading / no complete previous day / read failure); null when it can. */
    movementNote?: string | null
  }>(),
  { movements: () => new Map<string, RankMovement>(), movementNote: null },
)

const expanded = ref<ReadonlySet<string>>(new Set())

// A new product list (another snapshot, scope or re-read) must not inherit the open families of the previous one.
watch(
  () => props.products,
  () => {
    expanded.value = new Set()
  },
)

const rows = computed<Top100DisplayRow[]>(() => buildDisplayRows(groupFamilies(sortByMinorRank(props.products)), expanded.value))

function toggle(key: string): void {
  const next = new Set(expanded.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  expanded.value = next
}

function salesOf(row: Top100DisplayRow): SalesView {
  return row.kind === 'child' ? childSalesView(row.product) : parentSalesView(row.family.products)
}

function scopeTag(view: SalesView): string {
  return t(view.scope === 'parent' ? 'ops.t100.sales.tagParent' : 'ops.t100.sales.tagChild')
}

/** 变化 cell of one row: the movement of ITS OWN ASIN; a family header has none and shows nothing. */
function movementOf(row: Top100DisplayRow): RankMovementCell | null {
  if (row.kind === 'header') return null
  const asin = row.product.asin
  return rankMovementCell(props.movements.get(asin ?? ''), props.movementNote, asin !== null)
}

function toggleLabel(row: Top100DisplayRow, open: boolean): string {
  const params = { parent: row.family.parentAsin ?? DASH, n: row.family.products.length }
  return t(open ? 'ops.t100.family.collapseAria' : 'ops.t100.family.expandAria', params)
}
</script>

<template>
  <div class="od-table-wrap t100t">
    <table class="od-table t100t__table" :aria-label="t('ops.t100.table.aria')">
      <thead>
        <tr>
          <th scope="col" class="od-num">{{ t('ops.t100.col.minorRank') }}</th>
          <th scope="col" class="od-num t100t__change" :title="t('ops.t100.col.changeHint')">{{ t('ops.t100.col.change') }}</th>
          <th scope="col" class="od-num">{{ t('ops.t100.col.majorRank') }}</th>
          <th scope="col">{{ t('ops.t100.col.image') }}</th>
          <th scope="col">{{ t('ops.t100.col.asin') }}</th>
          <th scope="col">{{ t('ops.t100.col.brand') }}</th>
          <th scope="col" class="od-num">{{ t('ops.t100.col.price') }}</th>
          <th scope="col">{{ t('ops.t100.col.rating') }}</th>
          <th scope="col" class="od-num">{{ t('ops.t100.col.reviews') }}</th>
          <th scope="col" class="od-num" :title="t('ops.t100.col.salesHint')">{{ t('ops.t100.col.sales') }}</th>
          <th scope="col" class="od-num" :title="t('ops.t100.col.dailyHint')">{{ t('ops.t100.col.daily') }}</th>
          <th scope="col">{{ t('ops.t100.col.listedAt') }}</th>
          <th scope="col" class="od-num">{{ t('ops.t100.col.listingDays') }}</th>
          <th scope="col">{{ t('ops.t100.col.fulfillment') }}</th>
          <th scope="col" class="t100t__flag">{{ t('ops.t100.col.aplus') }}</th>
          <th scope="col" class="t100t__flag">{{ t('ops.t100.col.video') }}</th>
        </tr>
      </thead>
      <tbody>
        <template v-for="row in rows" :key="row.key">
          <!-- Expanded family header: shared rank, parent context, parent monthly units. -->
          <tr v-if="row.kind === 'header'" class="t100t__family">
            <td class="od-num yfn-num">
              <strong v-if="row.family.minorCategoryRank !== null">{{ formatCount(row.family.minorCategoryRank) }}</strong>
            </td>
            <td class="od-num t100t__change"></td>
            <td colspan="7">
              <button
                type="button"
                class="t100t__toggle"
                aria-expanded="true"
                :aria-label="toggleLabel(row, true)"
                @click="toggle(row.family.key)"
              >
                <span aria-hidden="true">▾</span>
                {{ t('ops.t100.family.header', { parent: row.family.parentAsin ?? DASH, n: row.family.products.length }) }}
              </button>
            </td>
            <td class="od-num t100t__sales" :title="salesTitle(salesOf(row))">
              <span :aria-label="salesTitle(salesOf(row))">{{ salesText(salesOf(row)) }}</span>
              <span class="t100t__scope">{{ scopeTag(salesOf(row)) }}</span>
            </td>
            <td class="od-num t100t__sales" :title="salesDailyTitle(salesOf(row))">
              <span :aria-label="salesDailyTitle(salesOf(row))">{{ salesDailyText(salesOf(row)) }}</span>
            </td>
            <td colspan="5"></td>
          </tr>

          <tr v-else :class="{ 't100t__child': row.kind === 'child' }">
            <td class="od-num t100t__rank" :title="rankTitle(rankView(row.product))">
              <strong v-if="row.product.minorCategoryRank !== null" class="yfn-num">{{ formatCount(row.product.minorCategoryRank) }}</strong>
              <span v-else class="od-missing" :aria-label="t('ops.t100.rank.unknown')">{{ DASH }}</span>
            </td>
            <td class="od-num t100t__change" :title="movementOf(row)?.label" :aria-label="movementOf(row)?.label">
              <span :class="['t100t__movement', `t100t__movement--${movementOf(row)?.kind}`]">{{ movementOf(row)?.text }}</span>
            </td>
            <td
              class="od-num"
              :title="row.product.majorCategoryRank !== null ? t('ops.t100.rank.major', { n: formatCount(row.product.majorCategoryRank) }) : t('ops.t100.rank.unknown')"
            >
              <span v-if="row.product.majorCategoryRank !== null" class="yfn-num">{{ formatCount(row.product.majorCategoryRank) }}</span>
              <span v-else class="od-missing" :aria-label="t('ops.t100.rank.unknown')">{{ DASH }}</span>
            </td>
            <td class="t100t__image">
              <img
                v-if="row.product.imageUrl"
                class="t100t__img"
                :src="row.product.imageUrl"
                :alt="t('ops.t100.imageAlt', { asin: row.product.asin ?? DASH })"
                loading="lazy"
                decoding="async"
                referrerpolicy="no-referrer"
                width="36"
                height="36"
              />
              <span v-else class="od-missing" :aria-label="t('ops.t100.table.noImage')" :title="t('ops.t100.table.noImage')">{{ DASH }}</span>
            </td>
            <td class="t100t__asin">
              <a
                v-if="row.product.asin && row.product.asinUrl"
                class="od-mono"
                :href="row.product.asinUrl"
                target="_blank"
                rel="noopener noreferrer nofollow"
                :aria-label="t('ops.t100.asinOpen', { asin: row.product.asin })"
              >
                {{ row.product.asin }}
              </a>
              <span v-else-if="row.product.asin" class="od-mono">{{ row.product.asin }}</span>
              <span v-else class="od-missing" :aria-label="t('ops.t100.unknownValue')">{{ DASH }}</span>
              <button
                v-if="row.kind === 'collapsed'"
                type="button"
                class="t100t__toggle"
                aria-expanded="false"
                :aria-label="toggleLabel(row, false)"
                :title="t('ops.t100.family.parent', { parent: row.family.parentAsin ?? DASH })"
                @click="toggle(row.family.key)"
              >
                <span aria-hidden="true">▸</span>
                {{ t('ops.t100.family.count', { n: row.family.products.length }) }}
              </button>
            </td>
            <td class="t100t__brand">
              <span v-if="row.product.brand" :title="row.product.brand">{{ row.product.brand }}</span>
              <span v-else class="od-missing" :aria-label="t('ops.t100.unknownValue')">{{ DASH }}</span>
            </td>
            <td class="od-num" :title="priceTitle(row.product.price, row.product.currency ?? snapshotCurrency)">
              <span v-if="row.product.price !== null">{{ formatPrice(row.product.price, row.product.currency ?? snapshotCurrency) }}</span>
              <span v-else class="od-missing" :aria-label="t('ops.t100.unknownValue')">{{ DASH }}</span>
            </td>
            <td class="t100t__ratingcell">
              <span v-if="row.product.rating !== null && ratingFills(row.product.rating) !== null" class="t100t__rating" role="img" :aria-label="ratingLabel(row.product.rating)" :title="ratingLabel(row.product.rating)">
                <span class="t100t__stars" aria-hidden="true">
                  <span v-for="(fill, index) in ratingFills(row.product.rating)" :key="index" class="t100t__star">
                    <span class="t100t__star-fill" :style="{ width: `${fill}%` }">★</span>
                  </span>
                </span>
                <span class="yfn-num t100t__ratingnum" aria-hidden="true">{{ formatRating(row.product.rating) }}</span>
              </span>
              <span v-else-if="row.product.rating !== null">{{ formatRating(row.product.rating) }}</span>
              <span v-else class="od-missing" :aria-label="t('ops.t100.unknownValue')">{{ DASH }}</span>
            </td>
            <td class="od-num">
              <span v-if="row.product.reviewCount !== null">{{ formatCount(row.product.reviewCount) }}</span>
              <span v-else class="od-missing" :aria-label="t('ops.t100.unknownValue')">{{ DASH }}</span>
            </td>
            <td class="od-num t100t__sales" :title="salesTitle(salesOf(row))">
              <span :class="{ 'od-missing': salesOf(row).state === 'unknown' }" :aria-label="salesTitle(salesOf(row))">{{ salesText(salesOf(row)) }}</span>
              <span v-if="salesOf(row).state !== 'unknown'" class="t100t__scope">{{ scopeTag(salesOf(row)) }}</span>
            </td>
            <td class="od-num t100t__sales" :title="salesDailyTitle(salesOf(row))">
              <span :class="{ 'od-missing': salesOf(row).state === 'unknown' }" :aria-label="salesDailyTitle(salesOf(row))">{{ salesDailyText(salesOf(row)) }}</span>
            </td>
            <td class="yfn-num">
              <span v-if="row.product.listedAt !== null">{{ formatDay(row.product.listedAt) }}</span>
              <span v-else class="od-missing" :aria-label="t('ops.t100.unknownValue')">{{ DASH }}</span>
            </td>
            <td class="od-num">
              <span v-if="row.product.listingDays !== null">{{ formatListingDays(row.product.listingDays) }}</span>
              <span v-else class="od-missing" :aria-label="t('ops.t100.unknownValue')">{{ DASH }}</span>
            </td>
            <td>
              <span v-if="row.product.fulfillment">{{ row.product.fulfillment }}</span>
              <span v-else class="od-missing" :aria-label="t('ops.t100.unknownValue')">{{ DASH }}</span>
            </td>
            <td class="t100t__flag">
              <span
                :class="['t100t__mark', `t100t__mark--${flagView(row.product.hasAPlus, 'ops.t100.col.aplus').kind}`]"
                role="img"
                :aria-label="flagView(row.product.hasAPlus, 'ops.t100.col.aplus').label"
                :title="flagView(row.product.hasAPlus, 'ops.t100.col.aplus').label"
              >
                {{ flagView(row.product.hasAPlus, 'ops.t100.col.aplus').text }}
              </span>
            </td>
            <td class="t100t__flag">
              <span
                :class="['t100t__mark', `t100t__mark--${flagView(row.product.hasVideo, 'ops.t100.col.video').kind}`]"
                role="img"
                :aria-label="flagView(row.product.hasVideo, 'ops.t100.col.video').label"
                :title="flagView(row.product.hasVideo, 'ops.t100.col.video').label"
              >
                {{ flagView(row.product.hasVideo, 'ops.t100.col.video').text }}
              </span>
            </td>
          </tr>
        </template>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.t100t__table th,
.t100t__table td {
  padding: 4px 8px;
  vertical-align: middle;
  white-space: nowrap;
}

.t100t__table :is(th, td):first-child {
  position: sticky;
  left: 0;
  z-index: 1;
  background: inherit;
  box-shadow: var(--yfn-table-pin-edge), var(--yfn-table-pin-shadow);
}

.t100t__table thead th:first-child {
  z-index: 2;
  background: var(--yfn-table-head-bg);
}

.t100t__rank strong {
  color: var(--yfn-text-primary);
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-bold);
}

.t100t__change {
  min-width: 56px;
}

.t100t__movement {
  display: inline-block;
  padding: 0 4px;
  border-radius: var(--yfn-radius-sm);
  font-size: var(--yfn-fs-xs);
  font-variant-numeric: tabular-nums;
}

.t100t__movement--up {
  background: var(--yfn-success-50);
  color: var(--yfn-success-600);
  font-weight: var(--yfn-fw-semibold);
}

.t100t__movement--down {
  background: var(--yfn-danger-50);
  color: var(--yfn-danger-600);
  font-weight: var(--yfn-fw-semibold);
}

.t100t__movement--new {
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-600);
  font-weight: var(--yfn-fw-semibold);
}

.t100t__movement--same {
  color: var(--yfn-text-muted);
}

.t100t__movement--pending,
.t100t__movement--unknown {
  color: var(--od-missing-fg);
}

.t100t__image {
  width: 38px;
}

.t100t__img {
  display: block;
  width: 28px;
  height: 28px;
  object-fit: contain;
  background: var(--yfn-surface-panel);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
}

.t100t__asin {
  min-width: 108px;
}

.t100t__table td.t100t__brand {
  white-space: normal;
}

.t100t__brand > span[title] {
  display: inline-block;
  max-width: 136px;
  overflow-wrap: anywhere;
  vertical-align: middle;
}

.t100t__flag {
  text-align: center !important;
  width: 40px;
}

.t100t__mark {
  display: inline-block;
  min-width: 1em;
  font-weight: var(--yfn-fw-semibold);
}

.t100t__mark--yes {
  color: var(--yfn-success-600);
}

.t100t__mark--no,
.t100t__mark--unknown {
  color: var(--od-missing-fg);
  font-weight: var(--yfn-fw-regular);
}

.t100t__toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin: 2px 0 0;
  padding: 0 5px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  color: var(--yfn-text-secondary);
  font: inherit;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  line-height: 1.5;
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.t100t__asin .t100t__toggle {
  display: flex;
  width: fit-content;
}

.t100t__toggle:hover {
  color: var(--yfn-brand-600);
  border-color: var(--yfn-brand-500);
  background: var(--yfn-brand-50);
}

.t100t__toggle:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring);
}

.t100t__toggle[aria-expanded='true'] {
  color: var(--yfn-brand-600);
  border-color: var(--yfn-brand-200);
  background: var(--yfn-brand-50);
}

.t100t__family,
.t100t__family:hover {
  background: var(--yfn-table-row-group);
}

.t100t__family td {
  font-size: var(--yfn-fs-sm);
  border-top: 1px solid var(--yfn-table-border);
}

.t100t__family td:first-child {
  box-shadow: var(--yfn-table-pin-edge), var(--yfn-table-pin-shadow), inset 3px 0 0 var(--yfn-table-row-accent);
}

.t100t__child {
  background: var(--yfn-table-row-expanded);
}

.t100t__child td:first-child {
  box-shadow: var(--yfn-table-pin-edge), var(--yfn-table-pin-shadow), inset 3px 0 0 var(--yfn-brand-200);
}

.t100t__sales {
  min-width: 60px;
}

.t100t__scope {
  display: block;
  color: var(--yfn-text-muted);
  font-size: var(--yfn-fs-xs);
  line-height: 1.2;
}

.t100t__rating {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.t100t__stars {
  display: inline-flex;
}

.t100t__star {
  position: relative;
  display: inline-block;
  width: 1em;
  line-height: 1;
  color: var(--yfn-rating-track);
}

.t100t__star::before {
  content: '★';
}

.t100t__star-fill {
  position: absolute;
  top: 0;
  left: 0;
  overflow: hidden;
  white-space: nowrap;
  color: var(--yfn-rating-star);
}
</style>
