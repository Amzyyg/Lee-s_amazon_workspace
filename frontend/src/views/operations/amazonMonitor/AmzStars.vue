<script setup lang="ts">
// Amazon-like rating line: numeric value, five star glyphs filled to the REAL fraction (3.9 -> 78 %), review count in
// parentheses. No numeric value -> no stars (the raw source text is shown as text instead). A "0" review count stays (0).
import { computed } from 'vue'
import { t } from '../../../i18n'
import { ratingNumber, starFill } from './amazonMonitorModel'

const props = withDefaults(defineProps<{ value: number | null; rating?: string | null; reviews?: string | null }>(), { rating: null, reviews: null })
const fill = computed(() => starFill(props.value))
const hasReviews = computed(() => props.reviews !== null && props.reviews.trim() !== '')
const hasRaw = computed(() => props.rating !== null && props.rating.trim() !== '')
</script>

<template>
  <span class="st" :title="rating ?? undefined">
    <template v-if="fill !== null && value !== null">
      <span class="st__num">{{ ratingNumber(value) }}</span>
      <span class="st__stars" role="img" :aria-label="t('amz.rating.aria', { value: ratingNumber(value) })">
        <span class="st__base" aria-hidden="true">★★★★★</span>
        <span class="st__fill" :style="{ width: fill }" aria-hidden="true">★★★★★</span>
      </span>
    </template>
    <span v-else-if="hasRaw" class="st__raw">{{ rating }}</span>
    <span v-if="hasReviews" class="st__count" :aria-label="t('amz.rating.reviewsAria', { count: reviews ?? '' })">({{ reviews }})</span>
    <span v-if="fill === null && !hasRaw && !hasReviews" class="st__none">{{ t('amz.rating.none') }}</span>
  </span>
</template>

<style scoped>
.st { display: inline-flex; align-items: center; gap: 3px; min-width: 0; font-size: 11px; line-height: 15px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.st__num { color: var(--yfn-text-body); font-weight: var(--yfn-fw-semibold); }
.st__stars { position: relative; display: inline-block; flex: 0 0 auto; font-size: 11.5px; letter-spacing: 0.4px; line-height: 1; }
.st__base { color: var(--yfn-rating-track); }
.st__fill { position: absolute; inset: 0 auto 0 0; overflow: hidden; color: var(--yfn-rating-star); white-space: nowrap; }
.st__count { color: var(--yfn-text-secondary); }
.st__raw { overflow: hidden; max-width: 120px; color: var(--yfn-text-body); text-overflow: ellipsis; }
.st__none { color: var(--yfn-text-muted); }
</style>
