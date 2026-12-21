<script setup lang="ts">
// 057 customer voice reading area. The snapshot summary comes first, then the four documented detail arrays.
// Everything here is snapshot content for one product and market: it is not a history of events, it is never
// summed, and none of it is linked to a row of the reviews or returns tab.
import { computed } from 'vue'
import IdText from '../../components/value/IdText.vue'
import TagBadge from '../../components/value/TagBadge.vue'
import ValueText from '../../components/value/ValueText.vue'
import { t } from '../../i18n'
import type { VocRow } from '../../types/reviews'
import { categoryDisplayName } from '../../utils/categoryLabel'
import { formatDecimal } from '../../utils/format'
import VocArraySection from './VocArraySection.vue'
import {
  bucketEntries,
  commentEntries,
  formatPoints,
  healthLabel,
  healthTone,
  reviewEntries,
  safeHttpsUrl,
  summaryEntries,
  valueStateOf,
  returnReasonLabel,
} from './reviewsFormat'

const props = defineProps<{ row: VocRow }>()

const image = computed(() => safeHttpsUrl(props.row.imageUrl))
const buckets = computed(() => bucketEntries(props.row.returnReasonBuckets))
const summaries = computed(() => summaryEntries(props.row.returnSummaries))
const comments = computed(() => commentEntries(props.row.returnComments))
const reviews = computed(() => reviewEntries(props.row.productReviews))

/** A section opens by default unless it is one of the three list sections and holds more than 20 entries. */
function openByDefault(entries: readonly unknown[] | null, longListStartsCollapsed: boolean): boolean {
  if (entries === null || entries.length === 0) return false
  return !(longListStartsCollapsed && entries.length > 20)
}
</script>

<template>
  <div class="rv-ins">
    <div class="rv-ins__head">
      <img v-if="image" :src="image" alt="" class="rv-ins__img" loading="lazy" referrerpolicy="no-referrer" />
      <div v-else class="rv-ins__noimg">{{ t('listing.noImage') }}</div>
      <div>
        <p class="rv-ins__title">{{ row.itemName ?? row.productName ?? t('reviews.inspector.noName') }}</p>
        <TagBadge :label="t('reviews.inspector.title.voc')" />
      </div>
    </div>

    <section class="rv-ins__section">
      <h3 class="yfn-section-title">{{ t('reviews.inspector.snapshot') }}</h3>
      <dl class="rv-ins__grid">
        <div>
          <dt>{{ t('reviews.col.health') }}</dt>
          <dd>
            <TagBadge v-if="row.pcxHealth !== null" :label="healthLabel(row.pcxHealth) ?? row.pcxHealth" :tone="healthTone(row.pcxHealth)" />
            <ValueText v-else state="null" />
          </dd>
        </div>
        <div>
          <dt :title="t('reviews.col.ncxRateTip')">{{ t('reviews.col.ncxRate') }}</dt>
          <dd class="yfn-num">
            <span v-if="row.ncxRate !== null">{{ formatPoints(row.ncxRate) }}</span>
            <ValueText v-else state="null" />
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.col.ncxCount') }}</dt>
          <dd class="yfn-num">
            <span v-if="row.ncxCount !== null">{{ formatDecimal(row.ncxCount, 'integer') }}</span>
            <ValueText v-else state="null" />
          </dd>
        </div>
        <div>
          <dt :title="t('reviews.col.orderCountTip')">{{ t('reviews.col.orderCount') }}</dt>
          <dd class="yfn-num">
            <span v-if="row.orderCount !== null">{{ formatDecimal(row.orderCount, 'integer') }}</span>
            <ValueText v-else state="null" />
            <p class="rv-ins__note">{{ t('reviews.field.snapshotWindow') }}</p>
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.col.topReason') }}</dt>
          <dd class="rv-ins__inline">
            <span v-if="row.mostCommonReturnReasonBucket" :title="row.mostCommonReturnReasonBucket">{{ returnReasonLabel(row.mostCommonReturnReasonBucket) }}</span>
            <ValueText v-else :state="valueStateOf(row.mostCommonReturnReasonBucket)" />
            <span class="rv-sub yfn-num">
              {{ row.mostCommonReturnReasonBucketCount === null ? t('value.missing') : formatDecimal(row.mostCommonReturnReasonBucketCount, 'integer') }}
              ·
              {{ formatPoints(row.mostCommonReturnReasonBucketPercent) ?? t('value.missing') }}
            </span>
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.field.reportDate') }}</dt>
          <dd class="yfn-num">
            <span v-if="row.lastUpdate">{{ row.lastUpdate }}</span>
            <ValueText v-else state="null" />
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.field.sourceUpdated') }}</dt>
          <dd class="yfn-num">
            <span v-if="row.updateTime">{{ row.updateTime }}</span>
            <ValueText v-else state="null" />
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.field.market') }}</dt>
          <dd class="rv-ins__inline">
            <span v-if="row.marketName">{{ row.marketName }}</span>
            <ValueText v-else state="null" />
            <IdText icon-copy :value="row.marketId" :label="t('reviews.field.market')" :max="20" />
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.field.asin') }}</dt>
          <dd><IdText icon-copy :value="row.asin" :label="t('reviews.field.asin')" :max="20" /></dd>
        </div>
        <div>
          <dt>{{ t('reviews.col.sku') }}</dt>
          <dd><IdText icon-copy :value="row.sku" :label="t('reviews.col.sku')" :max="20" /></dd>
        </div>
        <div>
          <dt>{{ t('reviews.col.msku') }}</dt>
          <dd><IdText icon-copy :value="row.msku" :label="t('reviews.col.msku')" :max="20" /></dd>
        </div>
        <div>
          <dt>{{ t('reviews.col.fnsku') }}</dt>
          <dd><IdText icon-copy :value="row.fnsku" :label="t('reviews.col.fnsku')" :max="20" /></dd>
        </div>
        <div>
          <dt>{{ t('reviews.field.category') }}</dt>
          <dd>
            <span v-if="row.categoryName" :title="row.categoryName" :aria-label="row.categoryName">{{ categoryDisplayName(row.categoryName) }}</span>
            <ValueText v-else :state="valueStateOf(row.categoryName)" />
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.col.id') }}</dt>
          <dd><IdText icon-copy :value="row.id" :label="t('reviews.col.id')" :max="20" /></dd>
        </div>
      </dl>
    </section>

    <section class="rv-ins__section">
      <h3 class="yfn-section-title">{{ t('reviews.inspector.details') }}</h3>
      <p class="rv-ins__note">{{ t('reviews.inspector.arrayOrder') }}</p>
      <VocArraySection
        title-key="reviews.inspector.arrayBuckets"
        kind="buckets"
        :entries="row.returnReasonBuckets === null ? null : buckets"
        :default-open="openByDefault(row.returnReasonBuckets, false)"
      />
      <VocArraySection
        title-key="reviews.inspector.arraySummaries"
        kind="summaries"
        :entries="row.returnSummaries === null ? null : summaries"
        :default-open="openByDefault(row.returnSummaries, true)"
        in-snapshot
      />
      <VocArraySection
        title-key="reviews.inspector.arrayComments"
        kind="comments"
        :entries="row.returnComments === null ? null : comments"
        :default-open="openByDefault(row.returnComments, true)"
        in-snapshot
      />
      <VocArraySection
        title-key="reviews.inspector.arrayReviews"
        kind="reviews"
        :entries="row.productReviews === null ? null : reviews"
        :default-open="openByDefault(row.productReviews, true)"
        in-snapshot
      />
    </section>
  </div>
</template>
