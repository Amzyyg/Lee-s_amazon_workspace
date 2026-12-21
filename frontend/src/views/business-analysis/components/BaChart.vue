<script setup lang="ts">
import { BarChart, HeatmapChart, LineChart, ScatterChart } from 'echarts/charts'
import {
  AriaComponent,
  AxisPointerComponent,
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  MarkPointComponent,
  TooltipComponent,
  VisualMapComponent,
} from 'echarts/components'
import { init, use, type ECElementEvent, type EChartsCoreOption, type EChartsType } from 'echarts/core'
import { LabelLayout, LegacyGridContainLabel } from 'echarts/features'
import { CanvasRenderer } from 'echarts/renderers'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useBaPalette } from '../baColors'
import type { BaChartOptionInput } from '../baUiTypes'

use([
  BarChart,
  LineChart,
  ScatterChart,
  HeatmapChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  AxisPointerComponent,
  MarkLineComponent,
  MarkAreaComponent,
  MarkPointComponent,
  VisualMapComponent,
  DataZoomComponent,
  AriaComponent,
  LabelLayout,
  LegacyGridContainLabel,
  CanvasRenderer,
])

const props = withDefaults(
  defineProps<{
    option: BaChartOptionInput
    height?: string
    label?: string
    notMerge?: boolean
  }>(),
  {
    notMerge: true,
  },
)

const emit = defineEmits<{
  chartClick: [params: ECElementEvent]
}>()

const hostEl = ref<HTMLDivElement | null>(null)
const palette = useBaPalette()
const isNarrow = ref(false)
let chart: EChartsType | null = null
let ro: ResizeObserver | null = null

function buildMergedOption(): EChartsCoreOption {
  const p = palette.value
  const raw = typeof props.option === 'function' ? props.option(p, isNarrow.value) : props.option
  const rawTooltip =
    raw.tooltip && typeof raw.tooltip === 'object' && !Array.isArray(raw.tooltip)
      ? (raw.tooltip as Record<string, unknown>)
      : {}
  return {
    color: [...p.series],
    textStyle: {
      fontFamily: p.fontSans,
      fontSize: isNarrow.value ? 10.5 : 11.5,
      color: p.text,
    },
    ...raw,
    tooltip: {
      triggerOn: 'mousemove|click',
      backgroundColor: p.surface,
      borderColor: p.border,
      borderWidth: 1,
      textStyle: { color: p.ink, fontSize: 11.5 },
      ...rawTooltip,
      confine: true,
    },
  }
}

function applyOption(): void {
  if (!chart || chart.isDisposed()) return
  chart.setOption(buildMergedOption(), props.notMerge)
}

onMounted(() => {
  const el = hostEl.value
  if (!el) return
  isNarrow.value = el.clientWidth > 0 && el.clientWidth <= 560
  chart = init(el, undefined, { renderer: 'canvas' })
  chart.on('click', (params) => {
    emit('chartClick', params as ECElementEvent)
  })
  applyOption()
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver((entries) => {
      if (!chart || chart.isDisposed()) return
      const w = entries[0]?.contentRect.width ?? el.clientWidth
      const nextNarrow = w > 0 && w <= 560
      const narrowChanged = nextNarrow !== isNarrow.value
      isNarrow.value = nextNarrow
      chart.resize()
      if (narrowChanged) applyOption()
    })
    ro.observe(el)
  }
})

watch([() => props.option, palette], () => {
  applyOption()
}, { deep: true })

onBeforeUnmount(() => {
  ro?.disconnect()
  ro = null
  if (chart && !chart.isDisposed()) chart.dispose()
  chart = null
})
</script>

<template>
  <div
    ref="hostEl"
    class="yfn-chart"
    :role="label ? 'img' : undefined"
    :aria-label="label"
    :style="height ? { height } : undefined"
  />
</template>
