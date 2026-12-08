<script setup lang="ts">
// Primary FBA transit ECharts visualization: grouped horizontal bars comparing trailing 30-day and 60-day average
// transit days per returned region and mode, with sample counts on the category axis and bar labels.
// Emits non-query lane picks so the host can highlight matching summary cards, matrix rows and current-page detail rows.
import { computed } from 'vue'
import type { ChartPick } from '../../components/metrics/chartTypes'
import EChart from '../../components/metrics/EChart.vue'
import { t } from '../../i18n'
import type { TransitSummaryRow, TransitWindow } from '../../types/fbaTransit'
import { buildTransitChart, groupLabel, laneKey, orderTransitSummary } from './transitChart'
import './fbaTransit.css'

const props = withDefaults(
  defineProps<{
    summary: TransitSummaryRow[]
    activeWindow?: TransitWindow
    focusedLane?: string | null
  }>(),
  { activeWindow: 30, focusedLane: null },
)

const emit = defineEmits<{
  pickLane: [key: string]
}>()

const ordered = computed(() => orderTransitSummary(props.summary))
const model = computed(() => buildTransitChart(props.summary, props.activeWindow, props.focusedLane))

function onPick(pick: ChartPick): void {
  const match = ordered.value.find((row) => groupLabel(row) === pick.name)
  if (match !== undefined) {
    emit('pickLane', laneKey(match))
  }
}
</script>

<template>
  <div class="ft-chart-card">
    <div v-if="model.hasBars" class="ft-chart-scroll">
      <div class="ft-chart-inner">
        <EChart
          :option="model.option"
          :height="model.height"
          :label="t('fbaTransit.chart.label')"
          @pick="onPick"
        />
      </div>
    </div>
    <p v-else class="ft-chart-empty" role="status">{{ t('fbaTransit.chart.noBars') }}</p>
  </div>
</template>
