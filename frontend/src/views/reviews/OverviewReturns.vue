<script setup lang="ts">
// The status and disposition of the matched return orders, collapsed under the reason share panel. Both lists are
// raw source value distributions over the same scope as the shares, kept because they describe how a returned unit was
// handled, and neither is a rate: this module knows no denominator of its own. A status or a disposition has no detail
// filter in the source, so a row opens the return orders of this scope and the tooltip says exactly that, together with
// the raw value it is showing.
import { computed } from 'vue'
import { t } from '../../i18n'
import type { ReviewsAggregateBlock } from '../../types/reviews'
import OverviewDistribution from './OverviewDistribution.vue'
import { blockStateText, dispositionLabel, returnStatusLabel, sourceValueTip } from './reviewsFormat'

const props = defineProps<{
  returnsBlock: ReviewsAggregateBlock | null
  loading: boolean
  failed: boolean
}>()

const emit = defineEmits<{ scope: [] }>()

const state = computed(() => blockStateText(props.returnsBlock, props.loading, props.failed))

/** A raw value as published: an empty source string stays visibly empty instead of looking missing. */
function rawText(value: string | null): string {
  if (value === null) return t('reviews.overview.noValue')
  return value === '' ? t('value.emptyString') : value
}

function statusText(value: string | null): string {
  if (value === null) return t('reviews.overview.noValue')
  if (value === '') return t('value.emptyString')
  return returnStatusLabel(value) ?? value
}

function dispositionText(value: string | null): string {
  if (value === null) return t('reviews.overview.noValue')
  if (value === '') return t('value.emptyString')
  return dispositionLabel(value) ?? value
}

/** The click opens the whole scope: the source publishes no status or disposition filter for this list. */
function scopeAction(value: string | null): string {
  const raw = sourceValueTip(value) ?? rawText(value)
  return `${t('reviews.overview.drill.returnScope')} ${raw}`
}
</script>

<template>
  <details class="rv-rs__details">
    <summary class="rv-rs__summary">{{ t('reviews.share.statusDetails') }}</summary>
    <p v-if="state !== null" class="rv-ovp__state">{{ state }}</p>
    <template v-else>
      <div class="rv-meta">
        <section class="rv-meta__col">
          <OverviewDistribution
            :title="t('reviews.overview.statuses')"
            :entries="returnsBlock?.statuses ?? []"
            :label-of="statusText"
            :action-of="scopeAction"
            @pick="emit('scope')"
          />
        </section>
        <section class="rv-meta__col">
          <OverviewDistribution
            :title="t('reviews.overview.dispositions')"
            :entries="returnsBlock?.dispositions ?? []"
            :label-of="dispositionText"
            :action-of="scopeAction"
            @pick="emit('scope')"
          />
        </section>
      </div>
      <p class="rv-ovp__note">{{ t('reviews.overview.barsNote') }}</p>
    </template>
  </details>
</template>
