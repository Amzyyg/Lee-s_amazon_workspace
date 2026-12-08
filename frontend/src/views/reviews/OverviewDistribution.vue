<script setup lang="ts">
// One raw-value distribution of a source block. The value and its count are shown exactly as the server aggregated
// them; a null value is "no value reported" and is never read as a zero. The bar is a reading aid scaled to the
// largest value of this list only, so it is never a share of a total that this module does not compute. A row opens
// a detail list only when `actionOf` names an action: the tooltip then says what the click does.
import { computed } from 'vue'
import { t } from '../../i18n'
import type { ReviewsAggregateCount } from '../../types/reviews'
import { formatDecimal } from '../../utils/format'

const props = defineProps<{
  title: string
  entries: ReviewsAggregateCount[]
  /** Display text of a raw value. The raw value itself stays in the cell tooltip. */
  labelOf: (value: string | null) => string
  /** Tooltip of the drill action, or null when this list opens nothing. */
  actionOf?: (value: string | null) => string | null
}>()

const emit = defineEmits<{ pick: [value: string | null] }>()

const largest = computed(() => {
  let size = 0
  for (const entry of props.entries) {
    const value = entry.count === null ? Number.NaN : Number(entry.count)
    if (Number.isFinite(value) && value > size) size = value
  }
  return size
})

function countText(entry: ReviewsAggregateCount): string | null {
  return entry.count === null ? null : formatDecimal(entry.count, 'integer')
}

function widthOf(entry: ReviewsAggregateCount): string {
  const value = entry.count === null ? Number.NaN : Number(entry.count)
  if (!Number.isFinite(value) || largest.value <= 0) return '0%'
  return `${Math.max(1, Math.round((value / largest.value) * 100))}%`
}

function actionOf(value: string | null): string | null {
  return props.actionOf === undefined ? null : props.actionOf(value)
}

function onPick(value: string | null): void {
  if (actionOf(value) === null) return
  emit('pick', value)
}
</script>

<template>
  <div class="rv-dist">
    <h4 class="rv-dist__title">{{ title }}</h4>
    <p v-if="entries.length === 0" class="rv-dist__empty">{{ t('reviews.overview.noValue') }}</p>
    <ul v-else class="rv-dist__list">
      <li v-for="(entry, index) in entries" :key="`${index}-${entry.value ?? ''}`" class="rv-dist__item">
        <button
          type="button"
          class="rv-dist__row"
          :disabled="actionOf(entry.value) === null"
          :title="actionOf(entry.value) ?? undefined"
          @click="onPick(entry.value)"
        >
          <span class="rv-dist__label" :title="labelOf(entry.value)">{{ labelOf(entry.value) }}</span>
          <span class="rv-dist__bar" aria-hidden="true"><span class="rv-dist__fill" :style="{ width: widthOf(entry) }" /></span>
          <span class="rv-dist__count yfn-num">{{ countText(entry) ?? t('value.missing') }}</span>
        </button>
      </li>
    </ul>
  </div>
</template>
