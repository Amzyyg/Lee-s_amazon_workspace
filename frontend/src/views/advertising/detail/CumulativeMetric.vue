<script setup lang="ts">
import MetricValue from '../../../components/value/MetricValue.vue'
import { CAMPAIGN_METRICS, metricDef } from '../../../config/metrics'
import { t } from '../../../i18n'
import type { CumulativeCell, CumulativeMetric } from './cumulativeComparison'

defineProps<{ cell: CumulativeCell | null; field: CumulativeMetric }>()
</script>

<template>
  <MetricValue v-if="cell?.state === 'present'" :metric="cell.metrics?.[field]" :format="metricDef(CAMPAIGN_METRICS, field).format" />
  <span v-else-if="cell?.state === 'noRecord'" class="ads-sub" :title="t('ads.window.noRecordHint')">{{ t('ads.window.noRecord') }}</span>
  <span v-else-if="cell?.state === 'uncovered'" class="ads-sub" :title="t('ads.window.uncoveredHint')">{{ t('ads.window.uncovered') }}</span>
  <span v-else class="ads-dash">&hellip;</span>
</template>
