<script setup lang="ts">
// Alternate ledger layout of the shop / ASIN desks; the same accepted response as the gallery. A native table in a local
// scroll region with a sticky header and product column. Missing stays "—", a "0" stays 0, skipped detail stays visibly
// skipped, first observation stays "unknown" when absent, and only genuinely new links carry NEW!!.
import { t } from '../../../i18n'
import type { AmzProduct, AmzShopDayItem } from '../../../types/amazonMonitor'
import AmzImage from './AmzImage.vue'
import AmzOffers from './AmzOffers.vue'
import AmzStars from './AmzStars.vue'
import { hasValue, isSkippedDetail, offerChips, orDash, priceText, safeHttpUrl, shortTitle } from './amazonMonitorModel'

withDefaults(
  defineProps<{ items: AmzShopDayItem[]; selectedKey: string | null; focusAsin?: string | null; showNew?: boolean; source?: string }>(),
  { focusAsin: null, showNew: false },
)
const emit = defineEmits<{ open: [product: AmzProduct] }>()
const keyOf = (product: AmzProduct): string => `${product.runId}:${product.asin}`
/** A row click opens the drawer; clicks on the row's own button (already opening) or source link are left to them. */
function onRow(event: MouseEvent, product: AmzProduct): void {
  const origin = event.target as Element | null
  if (origin && typeof origin.closest === 'function' && origin.closest('button, a')) return
  emit('open', product)
}
</script>

<template>
  <div class="ledger" role="region" tabindex="0" :aria-label="t('amz.products.tableLabel')">
    <table class="ledger__table">
      <thead>
        <tr>
          <th scope="col" class="ledger__prod">{{ t('amz.col.product') }}</th>
          <th scope="col">{{ t('amz.col.rating') }}</th>
          <th scope="col" class="ledger__r">{{ t('amz.col.price') }}</th>
          <th scope="col">{{ t('amz.col.offers') }}</th>
          <th scope="col">{{ t('amz.col.brand') }}</th>
          <th scope="col">{{ t('amz.col.firstObserved') }}</th>
          <th scope="col">{{ t('amz.col.detail') }}</th>
          <th scope="col" class="ledger__link">{{ t('amz.col.source') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="{ product, isNew } in items"
          :key="keyOf(product)"
          class="ledger__row"
          :class="{ 'ledger__row--selected': keyOf(product) === selectedKey, 'ledger__row--focus': focusAsin !== null && product.asin === focusAsin }"
          @click="onRow($event, product)"
        >
          <th scope="row" class="ledger__prod">
            <div class="ledger__item">
              <AmzImage :src="product.imageUrl" :size="40" />
              <div class="ledger__itemtext">
                <small v-if="source" :title="source">{{ source }}</small>
                <span class="ledger__asin">
                  <span class="ledger__mono">{{ product.asin }}</span>
                  <span v-if="showNew && isNew === true" class="ledger__new">{{ t('amz.day.newBadge') }}</span>
                  <span v-if="focusAsin !== null && product.asin === focusAsin" class="ledger__target">{{ t('amz.products.targetAsin') }}</span>
                </span>
                <button
                  type="button"
                  class="ledger__title"
                  :data-amz-open="product.asin"
                  :title="product.title ?? undefined"
                  :aria-label="product.title ?? t('amz.products.open', { asin: product.asin })"
                  @click="emit('open', product)"
                >{{ product.title === null ? t('amz.products.noTitle') : shortTitle(product.title, 60) }}</button>
              </div>
            </div>
          </th>
          <td><AmzStars :value="product.ratingValue" :rating="product.rating" :reviews="product.reviewsCount" /></td>
          <td class="ledger__r">
            <span class="ledger__price">{{ priceText(product.price, product.currency) }}</span>
            <s v-if="hasValue(product.listPrice)" class="ledger__sub">{{ product.listPrice }}</s>
          </td>
          <td>
            <AmzOffers v-if="offerChips(product).length > 0" :product="product" />
          </td>
          <td class="ledger__brand">{{ orDash(product.brand) }}</td>
          <td :class="product.firstObservedDate ? 'ledger__num' : 'ledger__muted'">{{ product.firstObservedDate ?? t('amz.field.firstObservedUnknown') }}</td>
          <td>
            <span v-if="isSkippedDetail(product.detailStatus)" class="ledger__status ledger__status--skip">{{ t('amz.detail.skipped') }}</span>
            <span v-else class="ledger__status">{{ orDash(product.detailStatus) }}</span>
            <span v-if="product.detailReason" class="ledger__sub">{{ product.detailReason }}</span>
          </td>
          <td class="ledger__link">
            <a v-if="safeHttpUrl(product.url)" class="ledger__ext" :href="safeHttpUrl(product.url) ?? undefined" target="_blank" rel="noopener noreferrer nofollow" :aria-label="t('amz.products.openSourceOf', { asin: product.asin })">↗</a>
            <span v-else class="ledger__muted">—</span>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.ledger { overflow: auto; max-width: 100%; max-height: var(--yfn-table-max-h); border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); background: var(--yfn-surface-panel); }
.ledger:focus-visible { outline: none; box-shadow: var(--yfn-focus-ring); }
.ledger__table { width: 100%; min-width: 960px; border-collapse: separate; border-spacing: 0; font-family: var(--yfn-font-table); font-size: var(--yfn-fs-sm); line-height: 1.35; }
.ledger__table thead th { position: sticky; top: 0; z-index: 2; padding: 6px 8px; background: var(--yfn-table-head-bg); border-bottom: 1px solid var(--yfn-table-head-border); border-right: 1px solid var(--yfn-table-cell-divider); color: var(--yfn-table-head-fg); font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); text-align: left; white-space: nowrap; }
.ledger__table thead th:last-child { border-right: 0; }
.ledger__table td, .ledger__table tbody th { padding: 6px 8px; border-bottom: 1px solid var(--yfn-table-border); border-right: 1px solid var(--yfn-table-cell-divider); background: var(--yfn-surface-panel); color: var(--yfn-text-body); font-weight: 400; text-align: left; vertical-align: top; }
.ledger__table td:last-child { border-right: 0; }
.ledger__table tbody tr:last-child > * { border-bottom: 0; }
.ledger__table thead .ledger__prod { left: 0; z-index: 3; border-right-color: var(--yfn-table-pin-edge); }
.ledger__table tbody .ledger__prod { position: sticky; left: 0; z-index: 1; border-right-color: var(--yfn-table-pin-edge); }
.ledger__prod { width: 30%; min-width: 268px; }
.ledger__r { text-align: right !important; }
.ledger__link { width: 44px; white-space: nowrap; text-align: center !important; }
.ledger__row { cursor: pointer; }
.ledger__row:hover > * { background: var(--yfn-table-row-hover); }
.ledger__row--focus > .ledger__prod { box-shadow: inset 3px 0 0 var(--yfn-rating-star); }
.ledger__row--selected > * { background: var(--yfn-table-row-selected) !important; }
.ledger__row--selected > .ledger__prod { box-shadow: inset 3px 0 0 var(--yfn-brand-600); }
.ledger__item { display: flex; align-items: flex-start; gap: 8px; min-width: 0; }
.ledger__itemtext { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.ledger__itemtext > small { color: var(--yfn-brand-700); font-size: 11px; font-weight: var(--yfn-fw-medium); }
.ledger__title { overflow: hidden; max-width: 100%; padding: 0; border: 0; background: transparent; color: var(--yfn-text-primary); font: inherit; font-size: var(--yfn-fs-xs); text-align: left; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
.ledger__title:hover { color: var(--yfn-brand-700); text-decoration: underline; text-underline-offset: 2px; }
.ledger__title:focus-visible, .ledger__ext:focus-visible { outline: none; box-shadow: var(--yfn-focus-ring); border-radius: var(--yfn-radius-sm); }
.ledger__asin { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 5px; }
.ledger__mono { color: var(--yfn-text-primary); font-family: var(--yfn-font-table-mono); font-size: 11.5px; font-weight: var(--yfn-fw-semibold); }
.ledger__new { padding: 0 5px; border-radius: var(--yfn-radius-sm); background: var(--yfn-danger-600); color: var(--yfn-text-inverse); font-size: 10px; font-weight: 800; line-height: 15px; }
.ledger__target { padding: 0 5px; border: 1px solid var(--yfn-warning-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-warning-50); color: var(--yfn-warning-600); font-size: 10px; font-weight: var(--yfn-fw-semibold); line-height: 15px; }
.ledger__brand { max-width: 150px; overflow-wrap: anywhere; font-size: var(--yfn-fs-xs); }
.ledger__price { display: block; color: var(--yfn-text-primary); font-size: var(--yfn-fs-sm); font-weight: var(--yfn-fw-bold); font-variant-numeric: tabular-nums; white-space: nowrap; }
.ledger__num { font-size: var(--yfn-fs-xs); font-variant-numeric: tabular-nums; white-space: nowrap; }
.ledger__sub { display: block; margin-top: 1px; color: var(--yfn-text-muted); font-size: 11px; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.ledger__muted { color: var(--yfn-text-muted); font-size: var(--yfn-fs-xs); }
.ledger__status { font-size: 11px; color: var(--yfn-text-secondary); overflow-wrap: anywhere; }
.ledger__status--skip { display: inline-block; padding: 0 5px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-sunken); font-weight: var(--yfn-fw-semibold); line-height: 16px; }
.ledger__ext { color: var(--yfn-brand-600); font-size: 12.5px; font-weight: var(--yfn-fw-bold); text-decoration: none; }
@media (max-width: 767px) { .ledger__prod { min-width: 210px; } }
</style>
