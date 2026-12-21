<script setup lang="ts">
import { computed } from 'vue'
import type { ProductRequestFailure } from '../../api/products'
import InspectorDrawer from '../../components/inspector/InspectorDrawer.vue'
import { t } from '../../i18n'
import type { ProductDetailResponse, ProductListing } from '../../types/products'
import {
  formatInchesAsCm,
  formatLocalMoney,
  formatOriginalImperial,
  formatPoundsAsKg,
  formatProductFailureMessage,
  formatRawMoneyTitle,
  type ProductsAsyncStatus,
} from './productsFormat'

const props = defineProps<{
  listing: ProductListing | null
  status: ProductsAsyncStatus
  detail: ProductDetailResponse | null
  error: ProductRequestFailure | null
}>()

const emit = defineEmits<{
  close: []
  retry: []
}>()

const isOpen = computed(() => props.listing !== null)

const matchedDetail = computed<ProductDetailResponse | null>(() => {
  if (!props.listing || props.status !== 'ok' || !props.detail) return null
  return props.detail.id === props.listing.id ? props.detail : null
})

const salePriceText = computed(() =>
  props.listing ? formatLocalMoney(props.listing.salePrice, props.listing.currency) : '—',
)
const salePriceTitle = computed(() =>
  props.listing ? formatRawMoneyTitle(props.listing.salePrice, props.listing.currency) : undefined,
)

const feeText = computed(() =>
  matchedDetail.value
    ? formatLocalMoney(matchedDetail.value.fee, matchedDetail.value.feeCurrency)
    : '—',
)
const feeTitle = computed(() =>
  matchedDetail.value
    ? formatRawMoneyTitle(matchedDetail.value.fee, matchedDetail.value.feeCurrency)
    : undefined,
)

const lengthCmText = computed(() => formatInchesAsCm(matchedDetail.value?.lengthInches))
const widthCmText = computed(() => formatInchesAsCm(matchedDetail.value?.widthInches))
const heightCmText = computed(() => formatInchesAsCm(matchedDetail.value?.heightInches))
const weightKgText = computed(() => formatPoundsAsKg(matchedDetail.value?.weightPounds))

const rawLengthText = computed(() => formatOriginalImperial(matchedDetail.value?.lengthInches, 'in'))
const rawWidthText = computed(() => formatOriginalImperial(matchedDetail.value?.widthInches, 'in'))
const rawHeightText = computed(() => formatOriginalImperial(matchedDetail.value?.heightInches, 'in'))
const rawWeightText = computed(() => formatOriginalImperial(matchedDetail.value?.weightPounds, 'lb'))

const isUnavailable = computed(() => props.status === 'error' && props.error?.kind === 'unavailable')
const isNotFound = computed(() => props.status === 'error' && props.error?.kind === 'notFound')
const errorMessage = computed(() => {
  if (props.listing && props.status === 'ok' && props.detail && props.detail.id !== props.listing.id) {
    return t('products.error.detailIdMismatch')
  }
  return formatProductFailureMessage(props.error, 'products.error.detailFailed')
})

function onDrawerChange(nextOpen: boolean): void {
  if (!nextOpen) emit('close')
}
</script>

<template>
  <InspectorDrawer
    :model-value="isOpen"
    :title="t('products.drawer.title')"
    @update:model-value="onDrawerChange"
  >
    <template v-if="listing">
      <div class="pd-drawer-subhead">
        <div v-if="listing.site || listing.store" class="pd-drawer-badges">
          <span v-if="listing.site" class="pd-badge pd-badge--slate">{{ listing.site }}</span>
          <span v-if="listing.store" class="pd-badge pd-badge--slate">{{ listing.store }}</span>
        </div>
        <h3 class="pd-drawer-title">
          {{ listing.productName || t('products.drawer.unnamed') }}
        </h3>
      </div>

      <section class="pd-meta-grid">
        <div class="pd-meta-cell">
          <span class="pd-meta-label">ASIN</span>
          <strong class="pd-meta-val pd-mono">{{ listing.asin || '—' }}</strong>
        </div>
        <div class="pd-meta-cell">
          <span class="pd-meta-label">SKU</span>
          <strong class="pd-meta-val pd-mono" :title="listing.sku || undefined">
            {{ listing.sku || '—' }}
          </strong>
        </div>
        <div class="pd-meta-cell">
          <span class="pd-meta-label">FNSKU</span>
          <strong class="pd-meta-val pd-mono">{{ listing.fnsku || '—' }}</strong>
        </div>
        <div class="pd-meta-cell">
          <span class="pd-meta-label">{{ t('products.drawer.salePrice') }}</span>
          <strong class="pd-meta-val pd-mono" :title="salePriceTitle">{{ salePriceText }}</strong>
        </div>
      </section>

      <div v-if="status === 'loading' || status === 'idle'" class="pd-detail-status" role="status">
        <div class="pd-skel" aria-hidden="true">
          <span class="pd-skel-bar" style="width: 76%" />
          <span class="pd-skel-bar" style="width: 54%" />
        </div>
        <span class="yfn-sr-only">{{ t('products.badge.loading') }}</span>
      </div>

      <div
        v-else-if="status === 'error' || !matchedDetail"
        class="pd-detail-status"
        :class="isUnavailable ? 'is-unavailable' : 'is-error'"
        role="alert"
      >
        <div class="pd-banner-left">
          <span
            class="pd-badge"
            :class="isUnavailable ? 'pd-badge--warn' : 'pd-badge--danger'"
          >
            {{
              isUnavailable
                ? t('products.badge.unavailable')
                : isNotFound
                  ? t('products.badge.notFound')
                  : t('products.badge.error')
            }}
          </span>
          <span>{{ errorMessage }}</span>
        </div>
        <button type="button" class="pd-btn pd-btn--sm" @click="emit('retry')">
          {{ t('products.action.retry') }}
        </button>
      </div>

      <template v-else>
        <div v-if="matchedDetail.warnings.length > 0" class="pd-detail-warnings">
          <div v-for="(warn, idx) in matchedDetail.warnings" :key="idx" class="pd-detail-warn-line">
            <span class="pd-badge pd-badge--warn">{{ t('products.badge.notice') }}</span>
            <span>{{ warn }}</span>
          </div>
        </div>

        <!-- Independent Fee + Fee Currency -->
        <section class="pd-detail-card is-fee">
          <div class="pd-detail-card-head">
            <span class="pd-detail-card-title">{{ t('products.drawer.feeTitle') }}</span>
            <span v-if="matchedDetail.feeCurrency" class="pd-detail-tag pd-mono">
              {{ t('products.drawer.feeCurrency', { currency: matchedDetail.feeCurrency }) }}
            </span>
          </div>
          <div
            class="pd-fee-val pd-mono"
            :class="{ 'pd-is-empty': feeText === '—' }"
            :title="feeTitle"
          >
            {{ feeText }}
          </div>
        </section>

        <!-- Dimensions (in -> cm; unsupported units stay null with original unit preserved) -->
        <section class="pd-detail-card">
          <div class="pd-detail-card-head">
            <span class="pd-detail-card-title">{{ t('products.drawer.dimensionsTitle') }}</span>
            <span class="pd-badge pd-badge--success">1 in = 2.54 cm</span>
          </div>
          <div class="pd-dim-cells">
            <div class="pd-dim-cell">
              <span class="pd-meta-label">{{ t('products.drawer.length') }}</span>
              <strong
                class="pd-dim-val pd-mono"
                :class="{ 'pd-is-empty': lengthCmText === '—' }"
                :title="matchedDetail.lengthInches ?? undefined"
              >
                {{ lengthCmText }}
              </strong>
              <span class="pd-dim-raw pd-mono" :title="matchedDetail.lengthInches ?? undefined">
                {{ t('products.drawer.rawImperial', { value: rawLengthText }) }}
              </span>
            </div>
            <div class="pd-dim-cell">
              <span class="pd-meta-label">{{ t('products.drawer.width') }}</span>
              <strong
                class="pd-dim-val pd-mono"
                :class="{ 'pd-is-empty': widthCmText === '—' }"
                :title="matchedDetail.widthInches ?? undefined"
              >
                {{ widthCmText }}
              </strong>
              <span class="pd-dim-raw pd-mono" :title="matchedDetail.widthInches ?? undefined">
                {{ t('products.drawer.rawImperial', { value: rawWidthText }) }}
              </span>
            </div>
            <div class="pd-dim-cell">
              <span class="pd-meta-label">{{ t('products.drawer.height') }}</span>
              <strong
                class="pd-dim-val pd-mono"
                :class="{ 'pd-is-empty': heightCmText === '—' }"
                :title="matchedDetail.heightInches ?? undefined"
              >
                {{ heightCmText }}
              </strong>
              <span class="pd-dim-raw pd-mono" :title="matchedDetail.heightInches ?? undefined">
                {{ t('products.drawer.rawImperial', { value: rawHeightText }) }}
              </span>
            </div>
          </div>
          <div class="pd-unit-meta pd-mono">
            <span>
              {{
                t('products.drawer.sourceUnit', {
                  unit: matchedDetail.dimensionUnit || t('products.drawer.unitUnrecorded'),
                })
              }}
            </span>
          </div>
        </section>

        <!-- Weight (lb -> kg; unsupported units stay null with original unit preserved) -->
        <section class="pd-detail-card">
          <div class="pd-detail-card-head">
            <span class="pd-detail-card-title">{{ t('products.drawer.weightTitle') }}</span>
            <span class="pd-badge pd-badge--brand">1 lb = 0.45359237 kg</span>
          </div>
          <div class="pd-weight-row">
            <strong
              class="pd-weight-val pd-mono"
              :class="{ 'pd-is-empty': weightKgText === '—' }"
              :title="matchedDetail.weightPounds ?? undefined"
            >
              {{ weightKgText }}
            </strong>
            <span class="pd-dim-raw pd-mono" :title="matchedDetail.weightPounds ?? undefined">
              {{ t('products.drawer.rawImperial', { value: rawWeightText }) }}
            </span>
          </div>
          <div class="pd-unit-meta pd-mono">
            <span>
              {{
                t('products.drawer.sourceUnit', {
                  unit: matchedDetail.weightUnit || t('products.drawer.unitUnrecorded'),
                })
              }}
            </span>
          </div>
        </section>
      </template>
    </template>

    <template #footer>
      <div class="pd-drawer-foot">
        <button type="button" class="pd-btn" @click="emit('close')">
          {{ t('products.action.close') }}
        </button>
      </div>
    </template>
  </InspectorDrawer>
</template>
