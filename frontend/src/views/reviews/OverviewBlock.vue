<script setup lang="ts">
// One canvas panel of the integrated view. The block states its own source state before any content: an unavailable
// or an empty source says so instead of drawing an empty axis, and every block keeps its own publication and
// processing times visible. Nothing here is summed with another block.
import { computed } from 'vue'
import TagBadge from '../../components/value/TagBadge.vue'
import { t } from '../../i18n'
import type { ReviewsAggregateBlock } from '../../types/reviews'
import { formatDecimal, formatTimestamp } from '../../utils/format'
import { blockStateText } from './reviewsFormat'

const props = defineProps<{
  title: string
  block: ReviewsAggregateBlock | null
  loading: boolean
  failed: boolean
}>()

const rowsText = computed(() =>
  props.block?.matchedRows == null ? null : formatDecimal(props.block.matchedRows, 'integer'),
)

const asOfText = computed(() => formatTimestamp(props.block?.asOf ?? null) ?? t('provenance.asOfUnknown'))
const processedText = computed(() => formatTimestamp(props.block?.processedAt ?? null) ?? t('provenance.asOfUnknown'))

const stateText = computed<string | null>(() => blockStateText(props.block, props.loading, props.failed))
</script>

<template>
  <section class="yfn-panel rv-ovp">
    <header class="rv-ovp__head">
      <h3 class="rv-ovp__title">{{ title }}</h3>
      <span v-if="block" class="rv-ovp__meta">
        <TagBadge v-if="block.state === 'available' && rowsText !== null" :label="rowsText" :title="t('reviews.overview.rows')" />
        <span class="rv-ovp__time" :title="t('reviews.overview.asOfTip')">{{ t('reviews.overview.asOf') }} {{ asOfText }}</span>
        <span class="rv-ovp__time" :title="t('reviews.overview.processedAtTip')">
          {{ t('reviews.overview.processedAt') }} {{ processedText }}
        </span>
        <el-tooltip v-if="block.filtersIgnored.length > 0" :content="t('reviews.overview.ignoredTip')" placement="top">
          <span class="rv-chip rv-chip--warn" tabindex="0">{{ t('reviews.overview.ignored', { keys: block.filtersIgnored.join(', ') }) }}</span>
        </el-tooltip>
      </span>
    </header>

    <div class="rv-ovp__body">
      <div v-if="loading && stateText !== null" class="rv-skel" role="status">
        <span class="rv-skel__bar" style="width: 88%" />
        <span class="rv-skel__bar" style="width: 72%" />
        <span class="rv-skel__bar" style="width: 58%" />
        <span class="yfn-sr-only">{{ stateText }}</span>
      </div>
      <p v-else-if="stateText !== null" class="rv-ovp__state">{{ stateText }}</p>
      <slot v-else />
    </div>

  </section>
</template>
