<script setup lang="ts">
// Product drawer shared by the gallery and the ledger: identity + snapshot date, key figures (fractional stars, price once,
// struck list price), cleaned offers, real nullable fields, variants (exact run + ASIN relationship) and the bounded stored
// history. The exact row's runId drives it (a removed link opens its previous-day snapshot). Missing stays missing; plain
// text only. One detail read per opened target + run + ASIN, refreshed after the same-date read.
import { computed, watch } from 'vue'
import { fetchAmzProductDetail } from '../../../api/amazonMonitor'
import { useRequest } from '../../../composables/useRequest'
import { t } from '../../../i18n'
import type { AmzProductDetail, AmzProductDetailQuery } from '../../../types/amazonMonitor'
import AmzImage from './AmzImage.vue'
import AmzOffers from './AmzOffers.vue'
import AmzRequestState from './AmzRequestState.vue'
import AmzStars from './AmzStars.vue'
import { cleanSourceText, isSkippedDetail, offerChips, orDash, priceText, safeHttpUrl } from './amazonMonitorModel'

const props = withDefaults(
  defineProps<{ targetId: string | null; runId: string | null; asin: string | null; active?: boolean; suspended?: boolean; refreshToken?: number; removed?: boolean }>(),
  { active: true, suspended: false, refreshToken: 0, removed: false },
)
const emit = defineEmits<{ close: [] }>()

const request = useRequest(fetchAmzProductDetail)
const query = computed<AmzProductDetailQuery | null>(() =>
  props.asin !== null && props.targetId !== null && props.runId !== null ? { targetId: props.targetId, runId: props.runId, asin: props.asin } : null,
)
watch(
  [() => (query.value === null ? '' : JSON.stringify(query.value)), () => props.refreshToken],
  ([key], previous) => {
    if (!props.active) { request.abort(); return }
    if (key !== previous?.[0] || query.value === null) request.reset()
    if (query.value !== null) void request.run({ ...query.value })
  },
  { immediate: true },
)
watch(() => props.active, active => { if (!active) request.abort() })
/** Late guard: only a response of exactly the opened target + run + ASIN is shown. */
const detail = computed<AmzProductDetail | null>(() => {
  const data = request.data.value
  const q = query.value
  return data !== null && q !== null && data.targetId === q.targetId && data.run.id === q.runId && data.product.asin === q.asin ? data : null
})
const open = computed(() => props.asin !== null && !props.suspended)
const deal = computed(() => {
  const product = detail.value?.product
  if (!product) return '—'
  const flags = [product.isLightningDeal ? t('amz.offer.lightning') : '', product.isLimitedTimeDeal ? t('amz.offer.limited') : '', cleanSourceText(product.dealBadge)].filter(Boolean)
  return flags.length > 0 ? [...new Set(flags)].join(' · ') : '—'
})
const clean = (value: string | null): string => (value === null ? '—' : cleanSourceText(value) || '—')
</script>

<template>
  <el-drawer :model-value="open" :title="t('amz.drawer.title')" size="min(760px, 96vw)" destroy-on-close :aria-label="t('amz.drawer.title')" @close="emit('close')">
    <AmzRequestState :phase="request.phase.value" :error="request.error.value" :has-data="detail !== null" @retry="request.retry">
      <article v-if="detail" class="dr">
        <header class="dr__hero">
          <div class="dr__media"><AmzImage :src="detail.product.imageUrl" :alt="detail.product.title ?? ''" :size="112" /></div>
          <div class="dr__id">
            <p class="dr__eyebrow">
              <span class="dr__asin">{{ detail.product.asin }}</span>
              <span class="dr__snap" :class="{ 'dr__snap--gone': removed }">{{ t(removed ? 'amz.drawer.lastSeen' : 'amz.drawer.snapshot', { date: detail.run.runDate }) }}</span>
              <a v-if="safeHttpUrl(detail.product.url)" :href="safeHttpUrl(detail.product.url) ?? undefined" target="_blank" rel="noopener noreferrer nofollow" class="dr__ext">{{ t('amz.products.openSource') }} ↗</a>
            </p>
            <h2 class="dr__title">{{ orDash(detail.product.title) }}</h2>
            <AmzStars :value="detail.product.ratingValue" :rating="detail.product.rating" :reviews="detail.product.reviewsCount" />
            <AmzOffers v-if="offerChips(detail.product).length > 0" :product="detail.product" wrap />
          </div>
        </header>

        <ul v-if="detail.warnings.length > 0" class="dr__warnings"><li v-for="(warning, index) in detail.warnings" :key="index">{{ warning }}</li></ul>

        <dl class="dr__stats">
          <div class="dr__stat dr__stat--lead"><dt>{{ t('amz.col.price') }}</dt><dd>{{ priceText(detail.product.price, detail.product.currency) }}</dd></div>
          <div class="dr__stat"><dt>{{ t('amz.col.listPrice') }}</dt><dd>{{ orDash(detail.product.listPrice) }}</dd></div>
          <div class="dr__stat"><dt>{{ t('amz.field.rating') }}</dt><dd :title="detail.product.rating ?? undefined">{{ orDash(detail.product.rating) }}</dd></div>
          <div class="dr__stat"><dt>{{ t('amz.field.reviews') }}</dt><dd>{{ orDash(detail.product.reviewsCount) }}</dd></div>
        </dl>

        <dl class="dr__facts">
          <div><dt>{{ t('amz.col.brand') }}</dt><dd>{{ orDash(detail.product.brand) }}</dd></div>
          <div><dt>{{ t('amz.field.currency') }}</dt><dd>{{ orDash(detail.product.currency) }}</dd></div>
          <div><dt>{{ t('amz.field.coupon') }}</dt><dd>{{ clean(detail.product.coupon) }}</dd></div>
          <div><dt>{{ t('amz.field.promotion') }}</dt><dd>{{ clean(detail.product.promotion) }}</dd></div>
          <div><dt>{{ t('amz.field.deal') }}</dt><dd>{{ deal }}</dd></div>
          <div><dt>{{ t('amz.field.badge') }}</dt><dd>{{ clean(detail.product.badge) }}</dd></div>
          <div><dt>{{ t('amz.col.firstObserved') }}</dt><dd>{{ detail.product.firstObservedDate ?? t('amz.field.firstObservedUnknown') }}</dd></div>
          <div>
            <dt>{{ t('amz.col.detail') }}</dt>
            <dd>
              <span v-if="isSkippedDetail(detail.product.detailStatus)" class="dr__pill">{{ t('amz.detail.skipped') }}</span>
              <span v-else>{{ orDash(detail.product.detailStatus) }}</span>
            </dd>
          </div>
          <div><dt>{{ t('amz.field.detailReason') }}</dt><dd>{{ orDash(detail.product.detailReason) }}</dd></div>
          <div><dt>{{ t('amz.field.isListing') }}</dt><dd>{{ detail.product.isListing ? t('amz.yes') : t('amz.no') }}</dd></div>
        </dl>

        <section class="dr__section" :aria-label="t('amz.drawer.variants')">
          <h3 class="dr__h">{{ t('amz.drawer.variants') }} <span class="dr__count">{{ detail.variants.length }}</span></h3>
          <p v-if="detail.variants.length === 0" class="dr__empty">{{ t('amz.drawer.variantsEmpty') }}</p>
          <div v-else class="dr__scroll dr__scroll--variants">
            <table class="dr__table">
              <thead>
                <tr>
                  <th scope="col">ASIN</th>
                  <th scope="col">{{ t('amz.drawer.sourceAsin') }}</th>
                  <th scope="col">{{ t('amz.drawer.parentAsin') }}</th>
                  <th scope="col">{{ t('amz.drawer.evidence') }}</th>
                  <th scope="col">{{ t('amz.drawer.link') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(variant, index) in detail.variants" :key="`${variant.asin}-${index}`">
                  <td class="dr__mono">{{ variant.asin }}</td>
                  <td class="dr__mono">{{ orDash(variant.sourceAsin) }}</td>
                  <td class="dr__mono">{{ orDash(variant.parentAsin) }}</td>
                  <td>{{ orDash(variant.evidence) }}</td>
                  <td>
                    <a v-if="safeHttpUrl(variant.sourceUrl)" class="dr__ext" :href="safeHttpUrl(variant.sourceUrl) ?? undefined" target="_blank" rel="noopener noreferrer nofollow">{{ t('amz.products.openSource') }} ↗</a>
                    <span v-else>—</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="dr__section" :aria-label="t('amz.drawer.history')">
          <h3 class="dr__h">{{ t('amz.drawer.history') }} <span class="dr__count">{{ detail.history.length }}</span><small class="dr__scope">{{ t('amz.drawer.historyScope') }}</small></h3>
          <p v-if="detail.historyTruncated" class="dr__note">{{ t('amz.drawer.historyTruncated') }}</p>
          <p v-if="detail.history.length === 0" class="dr__empty">{{ t('amz.drawer.historyEmpty') }}</p>
          <div v-else class="dr__scroll dr__scroll--history">
            <table class="dr__table">
              <thead>
                <tr>
                  <th scope="col">{{ t('amz.drawer.date') }}</th>
                  <th scope="col">{{ t('amz.drawer.collectedAt') }}</th>
                  <th scope="col" class="dr__r">{{ t('amz.col.price') }}</th>
                  <th scope="col" class="dr__r">{{ t('amz.field.rating') }}</th>
                  <th scope="col" class="dr__r">{{ t('amz.field.reviews') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(point, index) in detail.history" :key="`${point.runId}-${index}`" :class="{ 'dr__row--current': point.runId === detail.run.id }">
                  <td class="dr__num">{{ point.runDate }}</td>
                  <td class="dr__num">{{ point.collectedAt }}</td>
                  <td class="dr__r dr__num">{{ priceText(point.price, point.currency) }}</td>
                  <td class="dr__r dr__num">{{ orDash(point.rating) }}</td>
                  <td class="dr__r dr__num">{{ orDash(point.reviewsCount) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </article>
    </AmzRequestState>
  </el-drawer>
</template>

<style scoped>
/* Teleported product detail drawer using unified --yfn-* precision tokens. */
.dr { display: flex; flex-direction: column; gap: 12px; min-width: 0; color: var(--yfn-text-body); font-size: var(--yfn-fs-sm); }
.dr__hero { display: flex; gap: 12px; min-width: 0; padding: 10px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); background: var(--yfn-surface-subtle); }
.dr__media { display: flex; flex: 0 0 auto; align-items: center; justify-content: center; width: 116px; height: 116px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-md); background: var(--yfn-surface-panel); }
.dr__media :deep(.amz-img) { border: 0; background: transparent; }
.dr__id { display: flex; flex-direction: column; align-items: flex-start; gap: 5px; min-width: 0; }
.dr__eyebrow { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin: 0; }
.dr__asin { color: var(--yfn-text-primary); font-family: var(--yfn-font-table-mono); font-weight: var(--yfn-fw-bold); }
.dr__snap { padding: 0 6px; border: 1px solid var(--yfn-brand-200); border-radius: var(--yfn-radius-sm); background: var(--yfn-brand-50); color: var(--yfn-brand-700); font-size: 11px; font-weight: var(--yfn-fw-semibold); line-height: 17px; font-variant-numeric: tabular-nums; }
.dr__snap--gone { border-color: var(--yfn-danger-border); background: var(--yfn-danger-50); color: var(--yfn-danger-600); }
.dr__title { margin: 0; color: var(--yfn-text-primary); font-size: var(--yfn-fs-md); font-weight: var(--yfn-fw-semibold); line-height: 1.4; overflow-wrap: anywhere; }
.dr__ext { color: var(--yfn-brand-600); font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); text-decoration: none; }
.dr__ext:hover { text-decoration: underline; }
.dr__ext:focus-visible { outline: none; box-shadow: var(--yfn-focus-ring); border-radius: var(--yfn-radius-sm); }
.dr__pill { display: inline-block; padding: 0 5px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-sunken); color: var(--yfn-text-secondary); font-size: 11px; font-weight: var(--yfn-fw-semibold); line-height: 16px; }
.dr__num { font-family: var(--yfn-font-table); font-variant-numeric: tabular-nums; }
.dr__mono { font-family: var(--yfn-font-table-mono); }
.dr__warnings { margin: 0; padding: 6px 10px 6px 24px; border: 1px solid var(--yfn-warning-border); border-left: 3px solid var(--yfn-warning-600); border-radius: var(--yfn-radius-sm); background: var(--yfn-warning-50); color: var(--yfn-warning-600); font-size: var(--yfn-fs-xs); }
.dr__stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin: 0; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); background: var(--yfn-surface-panel); overflow: hidden; }
.dr__stat { display: flex; flex-direction: column; gap: 3px; min-width: 0; padding: 8px 10px; border-left: 1px solid var(--yfn-border-subtle); }
.dr__stat:first-child { border-left: 0; background: var(--yfn-surface-head); }
.dr__stat dt { color: var(--yfn-text-muted); font-size: 11px; }
.dr__stat dd { margin: 0; color: var(--yfn-text-primary); font-family: var(--yfn-font-table); font-size: var(--yfn-fs-base); font-weight: var(--yfn-fw-semibold); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.dr__stat--lead dd { font-size: 17px; font-weight: var(--yfn-fw-bold); color: var(--yfn-brand-700); }
.dr__facts { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 0; margin: 0; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); background: var(--yfn-surface-panel); overflow: hidden; }
.dr__facts > div { display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: 6px 10px; border-bottom: 1px solid var(--yfn-border-subtle); border-right: 1px solid var(--yfn-border-subtle); }
.dr__facts dt { color: var(--yfn-text-muted); font-size: 11px; }
.dr__facts dd { margin: 0; color: var(--yfn-text-body); font-size: var(--yfn-fs-xs); overflow-wrap: anywhere; }
.dr__section { display: flex; flex-direction: column; gap: 6px; min-width: 0; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); background: var(--yfn-surface-panel); overflow: hidden; }
.dr__h { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin: 0; padding: 6px 10px; background: var(--yfn-surface-head); border-bottom: 1px solid var(--yfn-border); color: var(--yfn-text-primary); font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); }
.dr__h::before { content: ''; width: 3px; height: 11px; border-radius: 2px; background: var(--yfn-brand-600); }
.dr__count { min-width: 18px; padding: 0 5px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); color: var(--yfn-text-secondary); font-size: 11px; line-height: 16px; text-align: center; font-variant-numeric: tabular-nums; }
.dr__scope { margin-left: auto; color: var(--yfn-text-muted); font-size: 11px; font-weight: 400; }
.dr__note { margin: 0 10px; color: var(--yfn-warning-600); font-size: 11px; }
.dr__empty { margin: 0 10px 8px; padding: 8px 10px; border: 1px dashed var(--yfn-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-subtle); color: var(--yfn-text-muted); font-size: var(--yfn-fs-xs); }
.dr__scroll { overflow: auto; }
.dr__scroll--variants { max-height: 260px; }
.dr__scroll--history { max-height: 340px; }
.dr__table { width: 100%; border-collapse: separate; border-spacing: 0; font-family: var(--yfn-font-table); font-size: var(--yfn-fs-xs); }
.dr__table th { position: sticky; top: 0; z-index: 1; padding: 5px 8px; background: var(--yfn-table-head-bg); border-bottom: 1px solid var(--yfn-table-head-border); border-right: 1px solid var(--yfn-table-cell-divider); color: var(--yfn-table-head-fg); font-size: 11px; font-weight: var(--yfn-fw-semibold); text-align: left; white-space: nowrap; }
.dr__table th:last-child { border-right: 0; }
.dr__table td { padding: 5px 8px; border-bottom: 1px solid var(--yfn-table-border); border-right: 1px solid var(--yfn-table-cell-divider); color: var(--yfn-text-body); overflow-wrap: anywhere; }
.dr__table td:last-child { border-right: 0; }
.dr__table tbody tr:last-child td { border-bottom: 0; }
.dr__row--current td { background: var(--yfn-brand-50); }
.dr__r { text-align: right !important; }
@media (max-width: 600px) {
  .dr__hero { flex-direction: column; }
  .dr__stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dr__stat:nth-child(3) { border-left: 0; }
  .dr__stat:nth-child(n + 3) { border-top: 1px solid var(--yfn-border-subtle); }
  .dr__scope { margin-left: 0; flex-basis: 100%; }
}
</style>
