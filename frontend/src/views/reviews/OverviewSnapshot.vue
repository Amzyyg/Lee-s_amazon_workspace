<script setup lang="ts">
// The customer voice block of the canvas: the health distribution of every matched snapshot, the reason buckets the
// source publishes as its own snapshot values, and the snapshot rows of the focused product. A snapshot is a current
// picture of one product and market, not an event: NCX rate is a source value in percentage points, order count keeps
// a window the source never states, and nothing here is averaged across snapshots or used as a rate for the reviews
// and returns blocks. The reason buckets are a second source reading for comparison only and are never added to the
// return reasons of the returns block.
import { computed } from 'vue'
import TagBadge from '../../components/value/TagBadge.vue'
import { t } from '../../i18n'
import type { ReviewsAggregateBlock, ReviewsProductKey, VocRow } from '../../types/reviews'
import { formatCount, formatDecimal } from '../../utils/format'
import OverviewBlock from './OverviewBlock.vue'
import OverviewDistribution from './OverviewDistribution.vue'
import { productKeysLabel } from './reviewsCodec'
import { formatPoints, healthTone, returnReasonLabel } from './reviewsFormat'

const props = defineProps<{
  block: ReviewsAggregateBlock | null
  /** Snapshot rows of the focused product keys; empty while the whole searched scope is shown. */
  rows: VocRow[]
  count: number | null
  /** The exact focused keys. Every snapshot of these keys is listed, up to the page size. */
  keys: readonly ReviewsProductKey[]
  loading: boolean
  failed: boolean
}>()

const emit = defineEmits<{
  health: [value: string]
  /** A snapshot has no reason filter: this opens customer voice scoped to the same product. */
  vocScope: []
}>()

const focused = computed(() => props.keys.length > 0)
const focusText = computed(() => (props.keys.length === 0 ? null : productKeysLabel(props.keys)))

const healthLabel = (value: string | null): string => (value === null ? t('reviews.overview.noValue') : value)

/** A raw reason as published: a null stays "no value", an empty string stays visibly empty. */
function reasonText(value: string | null): string {
  if (value === null) return t('reviews.overview.noValue')
  return value === '' ? t('value.emptyString') : (returnReasonLabel(value) ?? value)
}

function healthAction(): string {
  return t('reviews.overview.drill.health')
}

function reasonAction(): string {
  return t('reviews.overview.drill.vocScope')
}

function onHealth(value: string | null): void {
  if (value === null) return
  emit('health', value)
}

const bucketlessRows = computed(() =>
  props.block?.rowsWithoutReasonBuckets == null
    ? null
    : formatDecimal(props.block.rowsWithoutReasonBuckets, 'integer'),
)

const shownText = computed(() => {
  if (!focused.value || props.count === null) return null
  return t('reviews.overview.snapshotCount', {
    shown: props.rows.length,
    count: formatCount(props.count) ?? '',
  })
})

const remaining = computed(() => (props.count === null ? 0 : Math.max(0, props.count - props.rows.length)))

const notes = computed(() => {
  const lines = [t('reviews.overview.snapshotWindow'), t('reviews.overview.snapshotCurrent')]
  if (props.block?.snapshotNote != null) lines.push(props.block.snapshotNote)
  lines.push(t('reviews.overview.vocReasonsNote'))
  lines.push(t('reviews.overview.barsNote'))
  return lines
})

function pointsText(value: string | null): string {
  return formatPoints(value) ?? t('value.missing')
}
</script>

<template>
  <OverviewBlock
    :title="t('reviews.overview.panel.snapshot')"
    :block="block"
    :loading="loading"
    :failed="failed"
    :notes="notes"
  >
    <div class="rv-ovr">
      <div class="rv-ovr__col">
        <OverviewDistribution
          :title="t('reviews.overview.healths')"
          :entries="block?.healths ?? []"
          :label-of="healthLabel"
          :action-of="healthAction"
          @pick="onHealth"
        />
      </div>

      <div class="rv-ovr__col">
        <OverviewDistribution
          :title="t('reviews.overview.vocReasons')"
          :entries="block?.vocReturnReasons ?? []"
          :label-of="reasonText"
          :action-of="reasonAction"
          @pick="emit('vocScope')"
        />
        <p v-if="bucketlessRows !== null" class="rv-ovp__note">
          {{ t('reviews.overview.noReasonBuckets', { count: bucketlessRows }) }}
        </p>
      </div>

      <div class="rv-ovr__col">
        <h4 class="rv-ovr__sub">{{ t('reviews.overview.snapshotRows') }}</h4>
        <p v-if="focusText !== null" class="rv-ovp__note">{{ t('reviews.overview.snapshotForKey', { key: focusText }) }}</p>
        <p v-if="!focused" class="rv-ovp__state">{{ t('reviews.overview.snapshotSelect') }}</p>
        <template v-else>
          <p v-if="shownText !== null" class="rv-ovp__note">{{ shownText }}</p>
          <p v-if="rows.length === 0" class="rv-ovp__state">{{ t('state.empty.title') }}</p>
          <ul v-else class="rv-snaps">
            <li v-for="row in rows" :key="row.rowKey" class="rv-snap">
              <p class="rv-snap__name">{{ row.itemName ?? row.productName ?? t('reviews.inspector.noName') }}</p>
              <p class="rv-snap__meta">
                <TagBadge v-if="row.pcxHealth !== null" :label="row.pcxHealth" :tone="healthTone(row.pcxHealth)" />
                <span v-if="row.marketId !== null" class="rv-snap__market">{{ row.marketId }}</span>
              </p>
              <dl class="rv-snap__grid">
                <div>
                  <dt>{{ t('reviews.col.ncxRate') }}</dt>
                  <dd class="yfn-num" :title="t('reviews.col.ncxRateTip')">{{ pointsText(row.ncxRate) }}</dd>
                </div>
                <div>
                  <dt>{{ t('reviews.col.ncxCount') }}</dt>
                  <dd class="yfn-num">{{ row.ncxCount === null ? t('value.missing') : formatDecimal(row.ncxCount, 'integer') }}</dd>
                </div>
                <div>
                  <dt>{{ t('reviews.col.orderCount') }}</dt>
                  <dd class="yfn-num" :title="t('reviews.col.orderCountTip')">
                    {{ row.orderCount === null ? t('value.missing') : formatDecimal(row.orderCount, 'integer') }}
                  </dd>
                </div>
                <div>
                  <dt>{{ t('reviews.col.reportDate') }}</dt>
                  <dd class="yfn-num" :title="t('reviews.col.reportDateTip')">{{ row.lastUpdate ?? t('value.missing') }}</dd>
                </div>
              </dl>
            </li>
          </ul>
          <p v-if="remaining > 0" class="rv-ovp__note">{{ t('reviews.overview.snapshotMore', { count: formatCount(remaining) ?? '' }) }}</p>
        </template>
      </div>
    </div>
  </OverviewBlock>
</template>
