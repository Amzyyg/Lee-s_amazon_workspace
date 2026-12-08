<script setup lang="ts">
// Ratings of the matched reviews. The five documented ratings are always listed, so a rating with no row shows a
// real 0 instead of looking like absent data: the distribution is exhaustive over the matched rows. Any other raw
// star token the source publishes is listed separately as an other source value and opens nothing, because the
// reviews tab only filters the five documented ratings. `starFinal` is a separate undocumented value and is not used.
import { computed } from 'vue'
import { t } from '../../i18n'
import type { ReviewsAggregateBlock, ReviewsAggregateCount } from '../../types/reviews'
import OverviewBlock from './OverviewBlock.vue'
import OverviewDistribution from './OverviewDistribution.vue'

const KNOWN_STARS: readonly string[] = ['5', '4', '3', '2', '1']

const props = defineProps<{ block: ReviewsAggregateBlock | null; loading: boolean; failed: boolean }>()

const emit = defineEmits<{ star: [value: string] }>()

const entries = computed<ReviewsAggregateCount[]>(() => props.block?.stars ?? [])

const known = computed<ReviewsAggregateCount[]>(() =>
  KNOWN_STARS.map((star) => ({
    value: star,
    // The distribution is exhaustive, so a rating with no row is zero matched rows.
    count: entries.value.find((entry) => entry.value === star)?.count ?? '0',
  })),
)

const other = computed<ReviewsAggregateCount[]>(() =>
  entries.value.filter((entry) => entry.value === null || !KNOWN_STARS.includes(entry.value)),
)

function starLabel(value: string | null): string {
  return value === null ? t('reviews.overview.noValue') : t('reviews.inspector.starOf', { star: value })
}

function starAction(value: string | null): string | null {
  return value !== null && KNOWN_STARS.includes(value) ? t('reviews.overview.drill.star') : null
}

function onStar(value: string | null): void {
  if (value === null || !KNOWN_STARS.includes(value)) return
  emit('star', value)
}
</script>

<template>
  <OverviewBlock
    :title="t('reviews.overview.panel.ratings')"
    :block="block"
    :loading="loading"
    :failed="failed"
    :notes="[t('reviews.overview.starRowsNote'), t('reviews.overview.ratingsNote'), t('reviews.overview.barsNote')]"
  >
    <OverviewDistribution
      :title="t('reviews.col.star')"
      :entries="known"
      :label-of="starLabel"
      :action-of="starAction"
      @pick="onStar"
    />
    <OverviewDistribution
      v-if="other.length > 0"
      :title="t('reviews.overview.otherStars')"
      :entries="other"
      :label-of="starLabel"
    />
    <p v-if="other.length > 0" class="rv-ovp__note">{{ t('reviews.overview.otherStarsNote') }}</p>
  </OverviewBlock>
</template>
