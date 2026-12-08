<script setup lang="ts">
// Aligned total cells of a population (whole filter, an ad-type section or a category). Ratios come from the server's
// summed totals. In comparison mode each cell shows the previous population and the server's change.
import { computed } from 'vue'
import { t } from '../../../i18n'
import type { CampaignMetricKey, CampaignTotals } from '../../../types/advertising'
import type { ShareKey } from '../../../types/adsWorkflow'
import type { MetricMap } from '../../../types/common'
import MetricCell from '../components/MetricCell.vue'
import ShareBar from '../components/ShareBar.vue'
import { LEDGER_METRICS, LEDGER_SHARES } from './ledgerColumns'

const props = withDefaults(
  defineProps<{
    line: CampaignTotals[number] | null
    share?: MetricMap<ShareKey> | null
    compare: boolean
    /** Show the 100% base marker (only for the population that IS the whole filter). */
    base?: boolean
  }>(),
  { share: null, base: false },
)

const baseOf = (field: ShareKey): boolean => {
  if (!props.base || !props.line) return false
  const source: CampaignMetricKey = field === 'costShare' ? 'cost' : field === 'clicksShare' ? 'clicks' : 'adOrders'
  const metric = props.line.metrics[source]
  return metric?.value != null && Number(metric.value) > 0
}
const display = computed(() => props.line)
</script>

<template>
  <td v-for="field in LEDGER_METRICS" :key="field" class="ads-num">
    <MetricCell v-if="display" :field="field" :metric="display.metrics[field]" :comparison="display.comparison?.[field]" :compare="compare" />
    <span v-else class="ads-dash">&mdash;</span>
  </td>
  <td v-for="item in LEDGER_SHARES" :key="item.field" class="ads-num">
    <ShareBar v-if="share" :metric="share[item.field]" :tone="item.tone" />
    <span v-else-if="baseOf(item.field)" class="yfn-num" :title="t('ads.share.baseHint')">100%</span>
    <span v-else class="ads-dash">&mdash;</span>
  </td>
</template>
