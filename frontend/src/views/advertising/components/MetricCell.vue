<script setup lang="ts">
// One metric cell: the current value, and in comparison mode the previous value with the server's change.
// Missing / unknown / zero stay distinct (MetricValue); a missing baseline is "No baseline", never 0.
import { computed } from 'vue'
import ComparisonDelta from '../../../components/value/ComparisonDelta.vue'
import MetricValue from '../../../components/value/MetricValue.vue'
import { CAMPAIGN_METRICS, metricDef } from '../../../config/metrics'
import { t } from '../../../i18n'
import type { CampaignMetricKey } from '../../../types/advertising'
import type { ComparisonValue, MetricValue as MetricValueType } from '../../../types/common'
import { formatDecimal } from '../../../utils/format'

const props = withDefaults(
  defineProps<{
    field: CampaignMetricKey
    metric: MetricValueType | undefined
    comparison?: ComparisonValue | null
    compare?: boolean
  }>(),
  { comparison: null, compare: false },
)

const def = computed(() => metricDef(CAMPAIGN_METRICS, props.field))
// ROI is a multiple (ad sales / spend): keep the legacy "x" suffix.
const suffix = computed(() => (props.field === 'roiOrRoas' ? 'x' : ''))
const previousText = computed(() => {
  const previous = props.comparison?.previous
  return previous === null || previous === undefined ? null : formatDecimal(previous, def.value.format) + suffix.value
})
</script>

<template>
  <span class="mc">
    <span class="mc__now">
      <MetricValue :metric="metric" :format="def.format" /><span v-if="suffix && metric?.value" class="mc__x">{{ suffix }}</span>
    </span>
    <span v-if="compare" class="mc__sub">
      <span class="mc__prev yfn-num"><span class="yfn-sr-only">{{ t('ads.cell.previous') }} </span>{{ previousText ?? '—' }}</span>
      <ComparisonDelta :cmp="comparison" :format="def.format" :polarity="def.polarity" compact />
    </span>
  </span>
</template>

<style scoped>
.mc {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
}

.mc__x {
  color: var(--yfn-text-secondary);
}

.mc__sub {
  display: inline-flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 2px 6px;
  font-size: var(--yfn-fs-xs);
}

.mc__prev {
  color: var(--yfn-text-muted);
}
</style>
