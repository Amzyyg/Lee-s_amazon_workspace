<script setup lang="ts">
// Campaign-grain desk. It has its own request, query echo, conversion statement, coverage and retry.
// The display switches do not change adType; only the ad-type control invokes that query change.
import { computed, ref, watch } from 'vue'
import type { ApiError } from '../../api/http'
import EChart from '../../components/metrics/EChart.vue'
import DataState from '../../components/state/DataState.vue'
import ConversionNote from '../../components/value/ConversionNote.vue'
import MetricValue from '../../components/value/MetricValue.vue'
import ProvenanceBar from '../../components/layout/ProvenanceBar.vue'
import type { MetricFormat } from '../../config/metrics'
import type { RequestPhase } from '../../composables/useRequest'
import { t, type MessageKey } from '../../i18n'
import type { AdTypeFilter, AdsOverviewResponse, AdsScope, CampaignMetricKey } from '../../types/advertising'
import type { DateRange } from '../../types/common'
import type { DisplayCurrency } from '../../types/currency'
import { buildAxis } from '../../utils/trend'
import { campaignCodec } from '../advertising/campaignCodec'
import OvSegment from './OvSegment.vue'
import { adsOption, gapCount, metricsOnAxis } from './overviewCharts'
import { coverageNotice } from './overviewMetrics'

const props = defineProps<{
  headingId: string
  phase: RequestPhase
  error: ApiError | null
  data: AdsOverviewResponse | null
  stale: boolean
  invalid: string[]
  requestedCurrency: DisplayCurrency
  adType: AdTypeFilter
  scope: AdsScope
}>()

const emit = defineEmits<{ retry: []; 'update:adType': [value: AdTypeFilter] }>()

interface Stat {
  key: CampaignMetricKey
  labelKey: MessageKey
  format: MetricFormat
  money: boolean
}

const STATS: readonly Stat[] = [
  { key: 'cost', labelKey: 'metric.adSpend', format: 'currency', money: true },
  { key: 'adSales', labelKey: 'metric.adSales', format: 'currency', money: true },
  { key: 'adOrders', labelKey: 'metric.adOrders', format: 'integer', money: false },
  { key: 'acos', labelKey: 'metric.acos', format: 'percent', money: false },
]

const AD_TYPES: readonly AdTypeFilter[] = ['all', 'SP', 'SB', 'SD']
const adTypeOptions = computed(() =>
  AD_TYPES.map((value) => ({ value, label: value === 'all' ? t('options.all') : value })),
)

const item = computed(() => props.data?.item ?? null)
const lineIndex = ref('0')
const lines = computed(() => item.value?.totals ?? [])
const currencies = computed(() => [...new Set([
  ...lines.value.map((entry) => entry.currency), ...(item.value?.trend ?? []).map((entry) => entry.currency),
])])
const lineOptions = computed(() => currencies.value.map((currency, index) => ({ value: String(index), label: currency ?? t('kpi.noCurrency') })))
watch(() => lineOptions.value.length, (length) => { if (Number(lineIndex.value) >= length) lineIndex.value = '0' })
const currency = computed(() => currencies.value[Number(lineIndex.value)] ?? null)
const line = computed(() => lines.value.find((entry) => entry.currency === currency.value) ?? null)
const series = computed(() => item.value?.trend.find((entry) => entry.currency === currency.value) ?? null)

const period = computed<DateRange | null>(() => {
  const expected = item.value?.coverage?.expected ?? null
  if (expected !== null) return expected
  return props.data === null ? null : { start: props.data.queryEcho.startDate, end: props.data.queryEcho.endDate }
})
const dates = computed(() => (series.value === null ? [] : buildAxis(series.value.points.map((point) => point.date), period.value)))
const cost = computed(() => (series.value === null ? [] : metricsOnAxis(dates.value, series.value.points, 'cost')))
const adSales = computed(() => (series.value === null ? [] : metricsOnAxis(dates.value, series.value.points, 'adSales')))
const acos = computed(() => (series.value === null ? [] : metricsOnAxis(dates.value, series.value.points, 'acos')))
const option = computed(() => adsOption({ dates: dates.value, cost: cost.value, adSales: adSales.value, acos: acos.value, currency: currency.value }))
const missing = computed(() => ({ spend: gapCount(cost.value), sales: gapCount(adSales.value), acos: gapCount(acos.value) }))
// Every plotted metric unknown on every day: an empty plot would look like a rendering fault, so say what it is (not zero).
const allUnknown = computed(
  () =>
    series.value !== null &&
    dates.value.length > 0 &&
    [cost.value, adSales.value, acos.value].every((list) => gapCount(list) === list.length),
)

// The shared DataState would print "covered N of N, missing: not listed" for a partial period; hand it the completeness
// without the coverage sentence and state date coverage and other completeness separately here.
const dsMeta = computed(() => (props.data !== null && props.data.completeness === 'partial' ? { ...props.data, coverage: null } : props.data))
const partialLines = computed(() =>
  props.data !== null && props.data.completeness === 'partial' ? coverageNotice(props.data.item?.coverage ?? props.data.coverage, 'partial').lines : [],
)
const ariaLabel = computed(() => t('overview.ads.aria', { currency: currency.value ?? '' }))

const isEmpty = computed(() => {
  if (props.data === null) return false
  const current = props.data.item
  return current === null || (current.totals.length === 0 && current.trend.every((entry) => entry.points.length === 0))
})

const campaignLink = computed(() => ({
  name: 'adv-campaigns',
  query: campaignCodec.encode({ ...campaignCodec.defaults(), ...props.scope }),
}))
</script>

<template>
  <section id="ov-ads" class="ov-ads" :aria-labelledby="headingId">
    <div class="ov-sourcebar">
      <strong>{{ t('overview.ads.source') }}</strong>
      <OvSegment :model-value="adType" :options="adTypeOptions" :label="t('overview.ads.adType')" @update:model-value="(value) => emit('update:adType', value)" />
      <RouterLink :to="campaignLink" class="ov-link">{{ t('overview.ads.open') }} <span aria-hidden="true">→</span></RouterLink>
    </div>
    <div v-if="data" class="ov-line-note ov-line-meta">
      <ConversionNote :conversion="data.conversion" :requested="requestedCurrency" />
      <OvSegment v-if="lineOptions.length > 1" v-model="lineIndex" :options="lineOptions" :label="t('overview.currency.line')" />
      <span v-if="lineOptions.length > 1">{{ t('overview.currency.separate', { count: lineOptions.length }) }}</span>
      <span v-else-if="lineOptions.length">{{ t('overview.currency.line') }} · {{ currency ?? t('kpi.noCurrency') }}</span>
    </div>

    <DataState
      :phase="phase"
      :error="error"
      :has-data="data !== null"
      :is-empty="isEmpty"
      :meta="dsMeta"
      :stale="stale"
      :invalid="invalid"
      :empty-title="t('overview.ads.empty.title')"
      :empty-detail="t('overview.ads.empty.detail')"
      @retry="emit('retry')"
    >
      <div class="ov-adsgrid">
        <section class="ov-plot" aria-labelledby="ov-campaign-plot">
          <header class="ov-plot__head"><h3 id="ov-campaign-plot">{{ t('overview.ws.adsTrend') }}</h3></header>
          <EChart v-if="series !== null && dates.length > 0 && !allUnknown" :option="option" height="var(--ov-chart-h-panel)" :label="ariaLabel" />
          <p v-else-if="allUnknown" class="ov-note ov-note--warn">{{ t('overview.ads.trend.allUnknown', { count: dates.length }) }}</p>
          <p v-else class="ov-note">{{ t('overview.trend.none') }}</p>
          <p v-if="!allUnknown && (missing.spend || missing.sales || missing.acos)" class="ov-note ov-note--warn">{{ t('overview.ws.adsGaps', missing) }}</p>
        </section>
        <section class="ov-ads-facts" aria-labelledby="ov-campaign-figures">
          <h3 id="ov-campaign-figures">{{ t('overview.ws.adsAccount') }}</h3>
          <dl class="ov-stats">
            <div v-for="stat in STATS" :key="stat.key" class="ov-stat">
              <dt>{{ t(stat.labelKey) }}</dt>
              <dd><MetricValue :metric="line?.metrics[stat.key]" :format="stat.format" /> <small v-if="stat.money && currency">{{ currency }}</small></dd>
            </div>
          </dl>
          <p class="ov-note">{{ t('overview.ads.note') }}</p>
        </section>
      </div>
    </DataState>
    <!-- DataState replaces its slot on empty/unavailable; coverage and provenance still belong to that response. -->
    <div v-if="data" class="ov-ads-meta">
      <p v-for="detail in partialLines" :key="detail" class="ov-note ov-note--warn">{{ detail }}</p>
      <ProvenanceBar :meta="data" />
    </div>
    <el-button v-if="data?.completeness === 'unavailable' || error?.kind === 'unavailable'" class="ov-retry" @click="emit('retry')">{{ t('state.retry') }}</el-button>
  </section>
</template>
