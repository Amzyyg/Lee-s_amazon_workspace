<script setup lang="ts">
// Merchandise gallery (default layout of the shop / ASIN desks). Compact Amazon-like cards in a fixed reading order:
// image (86 px in a 100 px band, NEW!! top-right for genuinely new links), one metadata row with ASIN + fractional stars +
// (reviews) (wraps on narrow cards), the first 30 characters of the title (wrapping, full title in tooltip / accessible
// name / drawer), current price + explicit currency code with the source list price struck through only when supplied,
// and offer chips only when the source has evidence. A missing price / offer renders nothing. Presentational only.
import { t } from '../../../i18n'
import type { AmzProduct, AmzShopDayItem } from '../../../types/amazonMonitor'
import AmzImage from './AmzImage.vue'
import AmzOffers from './AmzOffers.vue'
import AmzStars from './AmzStars.vue'
import { hasValue, isSkippedDetail, priceText, safeHttpUrl, shortTitle } from './amazonMonitorModel'

withDefaults(
  defineProps<{ items: AmzShopDayItem[]; selectedKey: string | null; focusAsin?: string | null; showNew?: boolean; removed?: boolean; source?: string }>(),
  { focusAsin: null, showNew: false, removed: false },
)
const emit = defineEmits<{ open: [product: AmzProduct] }>()
const keyOf = (product: AmzProduct): string => `${product.runId}:${product.asin}`
/** A card click opens the drawer; its own title button and source link handle their clicks themselves. */
function onCard(event: MouseEvent, product: AmzProduct): void {
  const origin = event.target as Element | null
  if (origin && typeof origin.closest === 'function' && origin.closest('button, a')) return
  emit('open', product)
}
</script>

<template>
  <ul class="gal" :aria-label="t('amz.products.cardsLabel')">
    <li
      v-for="{ product, isNew } in items"
      :key="keyOf(product)"
      class="pc"
      :class="{ 'pc--selected': keyOf(product) === selectedKey, 'pc--focus': focusAsin !== null && product.asin === focusAsin, 'pc--removed': removed }"
      @click="onCard($event, product)"
    >
      <div class="pc__media">
        <AmzImage :src="product.imageUrl" :size="86" />
        <span v-if="showNew && isNew === true" class="pc__new" :aria-label="t('amz.day.newAria')">{{ t('amz.day.newBadge') }}</span>
        <span v-if="focusAsin !== null && product.asin === focusAsin" class="pc__tag pc__tag--target">{{ t('amz.products.targetAsin') }}</span>
        <span v-if="isSkippedDetail(product.detailStatus)" class="pc__tag pc__tag--skip">{{ t('amz.detail.skipped') }}</span>
      </div>
      <div class="pc__body">
        <small v-if="source" class="pc__source" :title="source">{{ source }}</small>
        <p class="pc__line">
          <span class="pc__asin">{{ product.asin }}</span>
          <AmzStars class="pc__stars" :value="product.ratingValue" :rating="product.rating" :reviews="product.reviewsCount" />
          <a
            v-if="safeHttpUrl(product.url)"
            class="pc__src"
            :href="safeHttpUrl(product.url) ?? undefined"
            target="_blank"
            rel="noopener noreferrer nofollow"
            :aria-label="t('amz.products.openSourceOf', { asin: product.asin })"
            :title="t('amz.products.openSource')"
          >↗</a>
        </p>
        <button
          type="button"
          class="pc__title"
          :data-amz-open="product.asin"
          :title="product.title ?? undefined"
          :aria-label="product.title ?? t('amz.products.open', { asin: product.asin })"
          @click="emit('open', product)"
        >{{ product.title === null ? t('amz.products.noTitle') : shortTitle(product.title) }}</button>
        <p v-if="hasValue(product.price) || hasValue(product.listPrice)" class="pc__price">
          <strong v-if="hasValue(product.price)" class="pc__figure">{{ priceText(product.price, product.currency) }}</strong>
          <s v-if="hasValue(product.listPrice)" class="pc__list" :aria-label="t('amz.price.listAria', { price: product.listPrice })">{{ product.listPrice }}</s>
        </p>
        <AmzOffers :product="product" />
      </div>
    </li>
  </ul>
</template>

<style scoped>
.gal { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 168px), 1fr)); gap: 8px; margin: 0; padding: 0; list-style: none; }
.pc { position: relative; display: flex; flex-direction: column; min-width: 0; overflow: hidden; background: var(--yfn-surface-panel); border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); cursor: pointer; transition: border-color 0.15s ease, box-shadow 0.15s ease; }
.pc:hover { border-color: var(--yfn-border-strong); box-shadow: var(--yfn-shadow-panel); }
.pc--focus { box-shadow: inset 0 3px 0 var(--yfn-rating-star); }
.pc--selected { border-color: var(--yfn-brand-600); box-shadow: 0 0 0 1px var(--yfn-brand-600); }
.pc--removed .pc__media :deep(img) { filter: grayscale(0.85); opacity: 0.72; }
.pc__media { position: relative; display: flex; align-items: center; justify-content: center; height: 96px; background: var(--yfn-surface-subtle); }
.pc__media :deep(.amz-img) { border: 0; background: transparent; }
.pc__new { position: absolute; top: 5px; right: 5px; padding: 0 5px; border-radius: var(--yfn-radius-sm); background: var(--yfn-danger-600); color: var(--yfn-text-inverse); font-size: 10px; font-weight: 800; letter-spacing: 0.02em; line-height: 16px; box-shadow: var(--yfn-shadow-xs); }
.pc__tag { position: absolute; left: 5px; padding: 0 5px; border-radius: var(--yfn-radius-sm); font-size: 10px; font-weight: var(--yfn-fw-semibold); line-height: 16px; }
.pc__tag--target { top: 5px; border: 1px solid var(--yfn-warning-border); background: var(--yfn-warning-50); color: var(--yfn-warning-600); }
.pc__tag--skip { bottom: 5px; border: 1px solid var(--yfn-border); background: var(--yfn-surface-sunken); color: var(--yfn-text-secondary); }
.pc__body { display: flex; flex: 1 1 auto; flex-direction: column; gap: 3px; min-width: 0; padding: 7px 8px 8px; border-top: 1px solid var(--yfn-border-subtle); }
.pc__body p { margin: 0; }
.pc__line { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 5px; min-width: 0; }
.pc__asin { color: var(--yfn-text-primary); font-family: var(--yfn-font-table-mono); font-size: 11px; font-weight: var(--yfn-fw-semibold); letter-spacing: 0.01em; }
.pc__src { margin-left: auto; padding: 0 4px; border-radius: var(--yfn-radius-sm); color: var(--yfn-brand-600); font-size: 11.5px; font-weight: var(--yfn-fw-semibold); line-height: 16px; text-decoration: none; }
.pc__src:hover { background: var(--yfn-brand-50); }
.pc__stars { min-width: 0; max-width: 100%; }
/* The visible title is already capped at 30 characters: let it wrap so it is readable without hovering. */
.pc__title { padding: 0; border: 0; background: transparent; color: var(--yfn-text-body); font: inherit; font-size: 11.5px; line-height: 1.35; text-align: left; white-space: normal; overflow-wrap: anywhere; cursor: pointer; }
.pc__title:hover { color: var(--yfn-brand-700); text-decoration: underline; text-underline-offset: 2px; }
.pc__title:focus-visible, .pc__src:focus-visible { outline: none; box-shadow: var(--yfn-focus-ring); border-radius: var(--yfn-radius-sm); }
.pc__price { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 6px; }
.pc__figure { color: var(--yfn-text-primary); font-family: var(--yfn-font-table); font-size: 14px; font-weight: var(--yfn-fw-bold); font-variant-numeric: tabular-nums; letter-spacing: -0.01em; }
.pc__list { color: var(--yfn-text-muted); font-size: 11px; font-variant-numeric: tabular-nums; }
.pc__source { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--yfn-brand-700); font-size: 11px; font-weight: var(--yfn-fw-medium); }
@media (prefers-reduced-motion: reduce) { .pc { transition: none; } }
@media (max-width: 560px) { .gal { grid-template-columns: repeat(auto-fill, minmax(min(100%, 146px), 1fr)); gap: 6px; } }
</style>
