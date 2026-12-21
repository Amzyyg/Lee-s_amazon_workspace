<script setup lang="ts">
// 059 review reading area: the review title and body are read in full, and every source value that has no
// documented vocabulary is shown as the raw source value instead of an assumed meaning.
import { computed } from 'vue'
import CopyButton from '../../components/value/CopyButton.vue'
import IdText from '../../components/value/IdText.vue'
import TagBadge from '../../components/value/TagBadge.vue'
import ValueText from '../../components/value/ValueText.vue'
import { t } from '../../i18n'
import type { ReviewRow } from '../../types/reviews'
import { categoryDisplayName } from '../../utils/categoryLabel'
import { isSourceFlag, reviewResultLabel, reviewStateLabel, safeHttpsUrl, valueStateOf } from './reviewsFormat'

const props = defineProps<{ row: ReviewRow }>()

const image = computed(() => safeHttpsUrl(props.row.productImgUrl))
const reviewUrl = computed(() => safeHttpsUrl(props.row.reviewUrl))
const asinUrl = computed(() => safeHttpsUrl(props.row.asinUrl))
const mediaMissing = computed(() => props.row.existImage === null && props.row.existVideo === null)
const stateLabel = computed(() => reviewStateLabel(props.row.state))
const resultLabel = computed(() => reviewResultLabel(props.row.result))
</script>

<template>
  <div class="rv-ins">
    <div class="rv-ins__head">
      <img v-if="image" :src="image" alt="" class="rv-ins__img" loading="lazy" referrerpolicy="no-referrer" />
      <div v-else class="rv-ins__noimg">{{ t('listing.noImage') }}</div>
      <div>
        <p class="rv-ins__title">{{ row.productName ?? t('reviews.inspector.noName') }}</p>
        <TagBadge :label="t('reviews.inspector.title.reviews')" tone="brand" />
      </div>
    </div>

    <p class="rv-ins__meta">
      <span class="yfn-num">{{ row.star === null ? t('value.missing') : t('reviews.inspector.starOf', { star: row.star }) }}</span>
      <TagBadge v-if="isSourceFlag(row.verified)" :label="t('reviews.verified')" tone="success" />
      <ValueText v-else-if="row.verified === null" state="unknown" />
      <TagBadge v-else :label="t('reviews.verifiedSource', { value: row.verified })" />
      <span>{{ row.helpfulNum === null ? t('reviews.inspector.helpfulMissing') : t('reviews.inspector.helpful', { count: row.helpfulNum }) }}</span>
      <span>{{ t('reviews.col.reviewDate') }}: <span class="yfn-num">{{ row.reviewDate ?? t('value.missing') }}</span></span>
      <span>{{ t('reviews.col.updateDate') }}: <span class="yfn-num">{{ row.updateDate ?? t('value.missing') }}</span></span>
    </p>

    <section class="rv-ins__section">
      <h3 class="yfn-section-title">{{ t('reviews.inspector.reading') }}</h3>
      <div class="rv-ins__block">
        <div class="rv-ins__blockhead">
          <h4>{{ t('reviews.field.title') }}</h4>
          <CopyButton v-if="row.title" :text="row.title" :label="t('reviews.field.title')" icon />
        </div>
        <p v-if="row.title" class="rv-ins__text">{{ row.title }}</p>
        <ValueText v-else :state="valueStateOf(row.title)" />
      </div>
      <div class="rv-ins__block">
        <div class="rv-ins__blockhead">
          <h4>{{ t('reviews.field.comment') }}</h4>
          <CopyButton v-if="row.content" :text="row.content" :label="t('reviews.col.review')" icon />
        </div>
        <p v-if="row.content" class="rv-ins__text">{{ row.content }}</p>
        <ValueText v-else :state="valueStateOf(row.content)" />
      </div>
    </section>

    <section class="rv-ins__section">
      <h3 class="yfn-section-title">{{ t('reviews.inspector.fields') }}</h3>
      <dl class="rv-ins__grid">
        <div>
          <dt>{{ t('reviews.col.productSource') }}</dt>
          <dd>
            <span v-if="row.product" class="rv-ins__text">{{ row.product }}</span>
            <ValueText v-else :state="valueStateOf(row.product)" />
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.col.listingTitle') }}</dt>
          <dd>
            <span v-if="row.listingTitle">{{ row.listingTitle }}</span>
            <ValueText v-else :state="valueStateOf(row.listingTitle)" />
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.field.productName') }}</dt>
          <dd>
            <span v-if="row.productName">{{ row.productName }}</span>
            <ValueText v-else :state="valueStateOf(row.productName)" />
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.field.category') }}</dt>
          <dd>
            <span v-if="row.categoryName" :title="row.categoryName" :aria-label="row.categoryName">{{ categoryDisplayName(row.categoryName) }}</span>
            <ValueText v-else :state="valueStateOf(row.categoryName)" />
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.field.market') }}</dt>
          <dd class="rv-ins__inline">
            <span v-if="row.countryName">{{ row.countryName }}</span>
            <ValueText v-else state="null" />
            <IdText icon-copy :value="row.marketId" :label="t('reviews.field.market')" :max="20" />
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.field.sellingManager') }}</dt>
          <dd>
            <span v-if="row.sellingManagerName">{{ row.sellingManagerName }}</span>
            <ValueText v-else :state="valueStateOf(row.sellingManagerName)" />
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.field.finalStar') }}</dt>
          <dd class="yfn-num">
            <span v-if="row.starFinal">{{ row.starFinal }}</span>
            <ValueText v-else :state="valueStateOf(row.starFinal)" />
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.field.media') }}</dt>
          <dd>
            <span class="rv-ins__inline">
              <TagBadge v-if="isSourceFlag(row.existImage)" :label="t('reviews.media.image')" />
              <TagBadge v-if="isSourceFlag(row.existVideo)" :label="t('reviews.media.video')" />
              <ValueText v-if="mediaMissing" state="null" />
            </span>
            <p class="rv-ins__note">{{ t('reviews.media.flagsOnly') }}</p>
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.col.createTime') }}</dt>
          <dd class="yfn-num">
            <span v-if="row.createTime">{{ row.createTime }}</span>
            <ValueText v-else state="null" />
          </dd>
        </div>
      </dl>
    </section>

    <section class="rv-ins__section">
      <h3 class="yfn-section-title">{{ t('reviews.inspector.statusResult') }}</h3>
      <dl class="rv-ins__grid">
        <div>
          <dt>{{ t('reviews.col.state') }}</dt>
          <dd class="rv-ins__inline">
            <span v-if="stateLabel !== null">{{ stateLabel }}</span>
            <ValueText v-else state="null" />
            <span v-if="row.state !== null" class="yfn-mono rv-sub">{{ row.state }}</span>
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.col.result') }}</dt>
          <dd class="rv-ins__inline">
            <span v-if="resultLabel !== null">{{ resultLabel }}</span>
            <ValueText v-else state="null" />
            <span v-if="row.result !== null" class="yfn-mono rv-sub">{{ row.result }}</span>
          </dd>
        </div>
      </dl>
      <p class="rv-ins__note">{{ t('reviews.inspector.readOnly') }}</p>
    </section>

    <section class="rv-ins__section">
      <h3 class="yfn-section-title">{{ t('reviews.inspector.links') }}</h3>
      <div v-if="reviewUrl || asinUrl" class="rv-ins__actions">
        <a v-if="reviewUrl" class="rv-link" :href="reviewUrl" target="_blank" rel="noopener noreferrer" :title="t('reviews.inspector.openReview')" :aria-label="t('reviews.inspector.openReview')">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
            <path d="M6 3h7v7M13 3L5.5 10.5M11 12v1H3V5h1" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </a>
        <a v-if="asinUrl" class="rv-link" :href="asinUrl" target="_blank" rel="noopener noreferrer" :title="t('reviews.inspector.openProduct')" :aria-label="t('reviews.inspector.openProduct')">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
            <path d="M6 3h7v7M13 3L5.5 10.5M11 12v1H3V5h1" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </a>
      </div>
      <p v-else class="rv-ins__note">{{ t('reviews.inspector.noLinks') }}</p>
      <dl class="rv-ins__grid">
        <div>
          <dt>{{ t('reviews.field.asin') }}</dt>
          <dd><IdText icon-copy :value="row.asin" :label="t('reviews.field.asin')" :max="20" /></dd>
        </div>
        <div>
          <dt>{{ t('reviews.col.id') }}</dt>
          <dd><IdText icon-copy :value="row.id" :label="t('reviews.col.id')" :max="20" /></dd>
        </div>
        <div>
          <dt>{{ t('reviews.col.reviewId') }}</dt>
          <dd><IdText icon-copy :value="row.reviewId" :label="t('reviews.col.reviewId')" :max="20" /></dd>
        </div>
      </dl>
    </section>
  </div>
</template>
