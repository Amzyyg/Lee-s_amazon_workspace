<script setup lang="ts">
// Market Traffic body (DESIGN.md 5/6). The parent re-keys this component per project + site, so the local chart
// selection and provider switch can never carry over to another scope.
import { computed, ref, watch } from 'vue'
import type { ApiError } from '../../../api/http'
import { cssToken } from '../../../components/metrics/chartTypes'
import DataState from '../../../components/state/DataState.vue'
import StateNotice from '../../../components/state/StateNotice.vue'
import type { RequestPhase } from '../../../composables/useRequest'
import { t } from '../../../i18n'
import type { MarketTrafficResult, MetricFamily, ProviderId, ProviderInfo, TrafficKeyword } from '../../../types/operations'
import { cellsOnPeriods, periodAxis, type ChartSeriesInput, type TrafficMetric } from '../operationsChart'
import { MAX_PLOTTED_SERIES } from '../operationsCodec'
import type { WeekTableRow } from '../viewTypes'
import MtMetricFamilies from './MtMetricFamilies.vue'
import MtTrendChart from './MtTrendChart.vue'
import MtWeekTable from './MtWeekTable.vue'

const props = defineProps<{
  families: MetricFamily[]
  keywords: TrafficKeyword[]
  totalActiveKeywords: number
  maxActiveKeywords: number
  result: MarketTrafficResult | null
  phase: RequestPhase
  error: ApiError | null
  weeks: number
  allowedWeeks: readonly number[]
  providers: ProviderInfo[]
}>()
const emit = defineEmits<{ weeks: [weeks: number]; retry: [] }>()

const families = computed(() => props.result?.metricFamilies ?? props.families)
const metric = ref<TrafficMetric>('searchVolume')
// ---- Provider separation: series of different providers are never drawn together. ----
const seriesProviders = computed<ProviderId[]>(() => {
  const ids: ProviderId[] = []
  for (const item of props.result?.series ?? []) if (!ids.includes(item.providerId)) ids.push(item.providerId)
  return ids
})
const chosenProvider = ref<ProviderId | null>(null)
const provider = computed<ProviderId | null>(() => {
  const ids = seriesProviders.value
  if (chosenProvider.value && ids.includes(chosenProvider.value)) return chosenProvider.value
  if (props.result?.providerId && ids.includes(props.result.providerId)) return props.result.providerId
  return ids[0] ?? props.result?.providerId ?? null
})
const providerInfo = computed(() => props.providers.find((item) => item.providerId === provider.value) ?? null)
const providerSeries = computed(() => (props.result?.series ?? []).filter((item) => item.providerId === provider.value))

const axis = computed(() => (props.result ? periodAxis(props.result.weeks, providerSeries.value, props.result.missingWeeks) : []))

/** Every active keyword is a row; a keyword without a stored series shows every period as missing. */
const rows = computed(() =>
  props.keywords.map((keyword) => {
    const series = providerSeries.value.find((item) => item.keywordId === keyword.keywordId)
    const points = series?.points ?? []
    return {
      keywordId: keyword.keywordId,
      keyword: series?.keywordText ?? keyword.keyword,
      cells: cellsOnPeriods(axis.value, points, metric.value),
    }
  }),
)

// ---- Chart selection: local only; default = the first MAX_PLOTTED_SERIES keywords in server order. ----
const selected = ref<string[]>([])
const touched = ref(false)
watch(
  () => props.keywords.map((keyword) => keyword.keywordId),
  (ids) => {
    const kept = selected.value.filter((id) => ids.includes(id))
    selected.value = touched.value ? kept : ids.slice(0, MAX_PLOTTED_SERIES)
  },
  { immediate: true },
)
const capReached = computed(() => selected.value.length >= MAX_PLOTTED_SERIES)


const plotted = computed<ChartSeriesInput[]>(() => {
  const ordered = rows.value.filter((row) => selected.value.includes(row.keywordId))
  return ordered.map((row, index) => ({
    id: row.keywordId,
    name: row.keyword,
    cells: row.cells,
    color: cssToken(`--od-series-${index + 1}`, 'currentColor'),
  }))
})

const tableRows = computed<WeekTableRow[]>(() => rows.value.map((row) => ({ keywordId: row.keywordId, keyword: row.keyword, cells: row.cells })))

const unavailable = computed(() => props.result?.completeness === 'unavailable')
const isEmpty = computed(() => !!props.result && !unavailable.value && axis.value.length === 0)

function onWeeks(value: string | number | boolean | undefined): void {
  if (typeof value === 'number') emit('weeks', value)
}
</script>

<template>
  <div class="mtp">
    <section class="od-panel mtp__command" :aria-label="t('ops.mt.chart.metric')">
      <div class="mtp__bar">
        <div class="mtp__group">
          <span class="mtp__label">{{ t('ops.mt.chart.metric') }}</span>
          <el-radio-group v-model="metric" class="yfn-seg" size="small" :aria-label="t('ops.mt.chart.metric')">
            <el-radio-button value="searchVolume">{{ t('ops.mt.chart.axis') }}</el-radio-button>
            <el-radio-button value="rank">{{ t('ops.mt.chart.rank') }}</el-radio-button>
          </el-radio-group>
        </div>

        <div class="mtp__group">
          <span class="mtp__label">{{ t('ops.mt.window.label') }}</span>
          <el-radio-group :model-value="weeks" class="yfn-seg" size="small" :aria-label="t('ops.mt.window.label')" @update:model-value="onWeeks">
            <el-radio-button v-for="option in allowedWeeks" :key="option" :value="option">{{ t('ops.mt.window.option', { n: option }) }}</el-radio-button>
          </el-radio-group>
        </div>

        <div v-if="seriesProviders.length > 1" class="mtp__group">
          <span class="mtp__label">{{ t('ops.mt.chart.provider') }}</span>
          <el-radio-group
            :model-value="provider ?? ''"
            class="yfn-seg"
            size="small"
            :aria-label="t('ops.mt.chart.provider')"
            @update:model-value="(value: string | number | boolean | undefined) => (chosenProvider = (value as ProviderId))"
          >
            <el-radio-button v-for="id in seriesProviders" :key="id" :value="id">{{ providers.find((item) => item.providerId === id)?.name ?? id }}</el-radio-button>
          </el-radio-group>
        </div>

        <div class="mtp__group">
          <span class="mtp__label">{{ t('ops.mt.list.title') }}</span>
          <el-select
            v-model="selected"
            class="mtp__keywords"
            size="small"
            multiple
            filterable
            collapse-tags
            collapse-tags-tooltip
            :multiple-limit="MAX_PLOTTED_SERIES"
            :placeholder="t('ops.mt.list.title')"
            :aria-label="t('ops.mt.list.title')"
            @change="touched = true"
          >
            <el-option v-for="keyword in keywords" :key="keyword.keywordId" :label="keyword.keyword" :value="keyword.keywordId" />
          </el-select>
        </div>

        <span v-if="providerInfo" class="od-pill mtp__prov">
          <span>{{ providerInfo.name }}</span>
          <span class="od-mono yfn-muted">{{ providerInfo.interfaceId }}</span>
        </span>
      </div>

      <div class="mtp__sub">
        <MtMetricFamilies :families="families" />
        <span v-if="seriesProviders.length > 1" class="od-note">{{ t('ops.mt.chart.providerNote') }}</span>
        <span v-if="totalActiveKeywords > maxActiveKeywords" class="od-pill od-pill--warn">
          {{ t('ops.mt.limit', { total: totalActiveKeywords, max: maxActiveKeywords }) }}
        </span>
      </div>
    </section>

    <DataState :phase="phase" :error="error" :has-data="result !== null" :is-empty="false" :skeleton-rows="8" @retry="emit('retry')">
      <StateNotice v-if="unavailable" kind="unavailable" :title="t('ops.mt.unavailable')" :detail="result?.unavailableReason ?? null" />
      <StateNotice v-else-if="isEmpty" kind="empty" :title="t('ops.mt.noStoredWeeks')" :detail="t('ops.mt.notCollected.detail')" />
      <div v-else class="mtp__stack">
        <section class="od-panel mtp__chart-panel">
          <div class="od-panel__head">
            <h2 class="od-panel__title">{{ t(metric === 'rank' ? 'ops.mt.chart.rankTitle' : 'ops.mt.chart.title') }}</h2>
            <div class="od-panel__meta">
              <span v-if="metric === 'rank'" class="od-pill od-pill--brand">{{ t('ops.mt.chart.rankNote') }}</span>
              <span v-if="capReached && rows.length > MAX_PLOTTED_SERIES" class="od-note">{{ t('ops.mt.chart.cap', { n: MAX_PLOTTED_SERIES }) }}</span>
              <span class="od-pill yfn-num">{{ plotted.length }} / {{ rows.length }}</span>
            </div>
          </div>
          <div class="mtp__chart">
            <MtTrendChart v-if="plotted.length > 0" :axis="axis" :series="plotted" :metric="metric" />
            <StateNotice v-else kind="idle" :title="t('ops.mt.chart.none')" />
          </div>
        </section>

        <section class="od-panel">
          <MtWeekTable :axis="axis" :rows="tableRows" :metric="metric" />
        </section>
      </div>
    </DataState>
  </div>
</template>

<style scoped>
.mtp,
.mtp__stack {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.mtp__command {
  gap: 6px;
  padding: 8px 10px;
}

.mtp__bar,
.mtp__sub {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  min-width: 0;
}

.mtp__sub {
  padding-top: 6px;
  border-top: 1px solid var(--yfn-border-subtle);
}

.mtp__group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.mtp__label {
  color: var(--yfn-text-secondary);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  white-space: nowrap;
}

.mtp__keywords {
  width: 240px;
  max-width: 100%;
}

.mtp__prov {
  margin-left: auto;
}

.mtp__chart {
  min-width: 0;
}

@media (max-width: 767px) {
  .mtp__prov {
    margin-left: 0;
  }

  .mtp__keywords {
    width: 100%;
  }
}
</style>
