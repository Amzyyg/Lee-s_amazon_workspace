<script setup lang="ts">
// One table cell. Every source value is rendered by interpolation through `ValueText`, so a missing value is
// never shown as 0 and an empty source string is never shown as a missing one. No cell renders HTML, opens a
// media viewer or links to an unverified URL.
import { computed } from 'vue'
import CopyButton from '../../components/value/CopyButton.vue'
import IdText from '../../components/value/IdText.vue'
import TagBadge from '../../components/value/TagBadge.vue'
import ValueText from '../../components/value/ValueText.vue'
import { t } from '../../i18n'
import type { ReviewsRow } from '../../types/reviews'
import { categoryDisplayName } from '../../utils/categoryLabel'
import { formatDecimal } from '../../utils/format'
import type { ReviewsColumnDef } from './reviewsColumns'
import { cellValue, productNameOf } from './reviewsColumns'
import {
  dispositionLabel,
  healthLabel,
  formatPoints,
  healthTone,
  isSourceFlag,
  returnReasonLabel,
  returnStatusLabel,
  reviewResultLabel,
  reviewStateLabel,
  safeHttpsUrl,
  sourceValueTip,
  valueStateOf,
} from './reviewsFormat'

const props = defineProps<{ column: ReviewsColumnDef; row: ReviewsRow }>()

function valueOf(key: string): string | null {
  return cellValue(props.row, key)
}

const raw = computed(() => valueOf(props.column.key))
const state = computed(() => valueStateOf(raw.value))

const productName = computed(() => productNameOf(props.row))
const productImage = computed(() =>
  safeHttpsUrl(valueOf(props.column.kind === 'productReview' ? 'productImgUrl' : 'imageUrl')),
)
const asin = computed(() => valueOf('asin'))
const sku = computed(() => valueOf('sku'))
const marketName = computed(() => valueOf(props.column.kind === 'marketReview' ? 'countryName' : 'marketName'))
const marketId = computed(() => valueOf('marketId'))

const reviewTitle = computed(() => valueOf('title'))
const reviewContent = computed(() => valueOf('content'))

const showImageFlag = computed(() => isSourceFlag(valueOf('existImage')))
const showVideoFlag = computed(() => isSourceFlag(valueOf('existVideo')))
const mediaMissing = computed(() => valueOf('existImage') === null && valueOf('existVideo') === null)

/** A documented code shows its label; `tagTitle` always keeps the raw source value reachable in the tooltip. */
const tagLabel = computed(() => {
  if (props.column.key === 'state') return reviewStateLabel(raw.value)
  if (props.column.key === 'result') return reviewResultLabel(raw.value)
  if (props.column.key === 'status') return returnStatusLabel(raw.value)
  if (props.column.key === 'disposition') return dispositionLabel(raw.value)
  return raw.value
})

const tagTitle = computed(() => {
  const mapped = props.column.key === 'status' || props.column.key === 'disposition'
  return mapped ? sourceValueTip(raw.value) : raw.value
})

const bucketCount = computed(() => valueOf('mostCommonReturnReasonBucketCount'))
const bucketPercent = computed(() => formatPoints(valueOf('mostCommonReturnReasonBucketPercent')))
</script>

<template>
  <span v-if="column.kind === 'productReview' || column.kind === 'productReturn' || column.kind === 'productVoc'" class="rv-prod">
    <img v-if="productImage" :src="productImage" alt="" class="rv-thumb" loading="lazy" referrerpolicy="no-referrer" />
    <span v-else class="rv-nothumb" :title="t('listing.noImage')" />
    <span class="rv-prod__text">
      <span v-if="productName" class="rv-clip" :title="productName">{{ productName }}</span>
      <ValueText v-else state="null" />
      <span class="rv-inline">
        <IdText :value="asin" :label="t('reviews.field.asin')" :max="12" icon-copy />
        <IdText v-if="column.kind !== 'productReview'" :value="sku" :label="t('reviews.col.sku')" :max="14" icon-copy />
      </span>
    </span>
  </span>

  <span v-else-if="column.kind === 'marketReview'" class="rv-inline">
    <span v-if="marketName" class="rv-clip" :title="marketName">{{ marketName }}</span>
    <ValueText v-else state="null" />
    <IdText :value="marketId" :label="t('reviews.col.market')" :max="14" icon-copy />
  </span>

  <span v-else-if="column.kind === 'marketVoc'" class="rv-inline">
    <span v-if="marketName" class="rv-clip" :title="marketName">{{ marketName }}</span>
    <ValueText v-else state="null" />
    <IdText :value="marketId" :label="t('reviews.col.market')" :max="14" icon-copy />
  </span>

  <span v-else-if="column.kind === 'marketReturn'">
    <IdText :value="marketId" :label="t('reviews.col.market')" :max="14" icon-copy />
  </span>

  <span v-else-if="column.kind === 'reviewText'" class="rv-review">
    <span v-if="reviewTitle" class="rv-review__title" :title="reviewTitle">{{ reviewTitle }}</span>
    <ValueText v-else state="null" />
    <span v-if="reviewContent" class="rv-review__body" :title="reviewContent">{{ reviewContent }}</span>
    <ValueText v-else :state="valueStateOf(reviewContent)" />
  </span>

  <span v-else-if="column.kind === 'comment'">
    <span v-if="raw" class="rv-clamp2" :title="raw">{{ raw }}</span>
    <ValueText v-else :state="state" />
  </span>

  <span v-else-if="column.kind === 'star'" class="rv-inline">
    <template v-if="raw !== null">
      <span class="yfn-num">{{ raw }}</span>
      <span class="rv-sub">/ 5</span>
    </template>
    <ValueText v-else state="null" />
  </span>

  <span v-else-if="column.kind === 'verified'" class="rv-inline">
    <TagBadge v-if="isSourceFlag(raw)" :label="t('reviews.verified')" tone="success" />
    <ValueText v-else-if="raw === null" state="unknown" />
    <TagBadge v-else :label="t('reviews.verifiedSource', { value: raw })" />
  </span>

  <span v-else-if="column.kind === 'media'" class="rv-inline">
    <template v-if="showImageFlag || showVideoFlag">
      <TagBadge v-if="showImageFlag" :label="t('reviews.media.image')" />
      <TagBadge v-if="showVideoFlag" :label="t('reviews.media.video')" />
    </template>
    <ValueText v-else-if="mediaMissing" state="null" />
  </span>

  <span v-else-if="column.kind === 'health'" class="rv-inline">
    <TagBadge v-if="raw !== null" :label="healthLabel(raw) ?? raw" :tone="healthTone(raw)" />
    <ValueText v-else state="null" />
  </span>

  <span v-else-if="column.kind === 'points'" class="yfn-num">
    <template v-if="raw !== null">{{ formatPoints(raw) }}</template>
    <ValueText v-else state="null" />
  </span>

  <span v-else-if="column.kind === 'bucket'" class="rv-prod__text">
    <span v-if="raw" class="rv-clip" :title="raw">{{ returnReasonLabel(raw) }}</span>
    <ValueText v-else :state="state" />
    <span v-if="bucketCount !== null || bucketPercent !== null" class="rv-sub yfn-num">
      {{ bucketCount === null ? t('value.missing') : formatDecimal(bucketCount, 'integer') }} ·
      {{ bucketPercent ?? t('value.missing') }}
    </span>
  </span>

  <span v-else-if="column.kind === 'tag'" class="rv-inline">
    <template v-if="tagLabel !== null">
      <TagBadge :label="tagLabel" :title="tagTitle" />
    </template>
    <ValueText v-else state="null" />
  </span>

  <span v-else-if="column.kind === 'id'">
    <IdText :value="raw" :label="t(column.labelKey)" :max="18" icon-copy />
  </span>

  <span v-else-if="column.kind === 'integer'" class="yfn-num">
    <template v-if="raw !== null">{{ formatDecimal(raw, 'integer') }}</template>
    <ValueText v-else state="null" />
  </span>

  <span v-else-if="column.kind === 'date' || column.kind === 'timestamp'" class="yfn-num">
    <template v-if="raw !== null">{{ raw }}</template>
    <ValueText v-else state="null" />
  </span>

  <span v-else-if="column.key === 'reason'" class="rv-inline">
    <span v-if="raw" class="rv-clip" :title="sourceValueTip(raw) ?? undefined">{{ returnReasonLabel(raw) }}</span>
    <ValueText v-else :state="state" />
    <CopyButton v-if="raw" :text="raw" :label="t(column.labelKey)" icon />
  </span>

  <span v-else-if="column.key === 'categoryName'" class="rv-inline">
    <span v-if="raw" class="rv-clip" :title="raw" :aria-label="raw">{{ categoryDisplayName(raw) }}</span>
    <ValueText v-else :state="state" />
    <CopyButton v-if="raw" :text="raw" :label="t(column.labelKey)" icon />
  </span>

  <span v-else class="rv-inline">
    <span v-if="raw" class="rv-clip" :title="raw">{{ raw }}</span>
    <ValueText v-else :state="state" />
    <CopyButton v-if="raw" :text="raw" :label="t(column.labelKey)" icon />
  </span>
</template>
