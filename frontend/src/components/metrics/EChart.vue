<script setup lang="ts">
// The only ECharts host (AC-XC-13). Handles lazy init, option updates, resize and disposal.
// Bar marks and the linked axis pointer live here because the integrated Product Reviews timeline needs them; the
// click event is exposed as an optional `pick` emit, so existing consumers that only read a chart are unaffected.
//
// Cost control (the page can hold many charts, most of them below the fold):
//  - the ECharts engine is a lazy dynamic import (./chartEngine) shared by all charts;
//  - a chart is only built once its host is within NEAR_VIEWPORT_MARGIN of the viewport (native fallback: at mount when
//    IntersectionObserver is missing). The host keeps its height/role/aria-label from the first render, so there is no
//    layout shift. Once built a chart is never torn down by scrolling, so it cannot disappear after scroll/tab changes;
//  - option updates and resizes are coalesced into at most one animation-frame flush; unchanged sizes are ignored.
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { loadChartEngine, type ChartInstance } from './chartEngine'
import type { ChartPick, TrendChartOption } from './chartTypes'

const props = defineProps<{ option: TrendChartOption; height: string; label: string }>()

const emit = defineEmits<{ pick: [value: ChartPick] }>()

/** How far outside the viewport (all sides) a chart starts loading, so it is ready by the time it scrolls in. */
const NEAR_VIEWPORT_MARGIN = '240px'

const host = ref<HTMLDivElement | null>(null)
let chart: ChartInstance | null = null
let resizeObserver: ResizeObserver | null = null
let visibilityObserver: IntersectionObserver | null = null
let frame: number | null = null
let optionDirty = false
let resizeDirty = false
let wanted = false // host is (or was) near the viewport
let started = false // engine load / chart creation is in flight or done
let disposed = false
let lastSize = ''

/**
 * ECharts hands the click handler an event object whose fields are all optional and version-specific, so it is read
 * defensively: a mark without a series identity or without a category name cannot be mapped to data and is ignored.
 */
function pickOf(event: unknown): ChartPick | null {
  if (event === null || typeof event !== 'object') return null
  const record = event as Record<string, unknown>
  const seriesId =
    typeof record.seriesId === 'string' && record.seriesId !== ''
      ? record.seriesId
      : typeof record.seriesName === 'string'
        ? record.seriesName
        : ''
  const name = typeof record.name === 'string' ? record.name : ''
  if (seriesId === '' || name === '') return null
  return { seriesId, name }
}

const sizeOf = (el: HTMLElement): string => `${el.clientWidth}x${el.clientHeight}`

/** One frame flush: latest option first, then a single resize if the host size really changed meanwhile. */
function flush(): void {
  frame = null
  if (chart === null || disposed) return
  if (optionDirty) {
    optionDirty = false
    chart.setOption(props.option, true)
  }
  if (resizeDirty) {
    resizeDirty = false
    chart.resize()
  }
}

function schedule(): void {
  if (frame === null && !disposed) frame = requestAnimationFrame(flush)
}

function onHostResize(): void {
  const el = host.value
  if (el === null || disposed) return
  const size = sizeOf(el)
  if (size === lastSize) return // includes the observer's redundant initial callback
  lastSize = size
  if (chart === null) return
  resizeDirty = true
  schedule()
}

function build(el: HTMLDivElement, init: (host: HTMLElement, theme: undefined, options: { renderer: 'canvas' }) => ChartInstance): void {
  const instance = init(el, undefined, { renderer: 'canvas' })
  chart = instance
  instance.setOption(props.option, true) // always the latest option, including updates that arrived while loading
  optionDirty = false
  instance.on('click', (event: unknown) => {
    const pick = pickOf(event)
    if (pick !== null) emit('pick', pick)
  })
  lastSize = sizeOf(el)
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(onHostResize)
    resizeObserver.observe(el)
  }
}

function ensureChart(): void {
  if (!wanted || started || disposed) return
  started = true
  loadChartEngine()
    .then((engine) => {
      // The component may have been unmounted while the engine was loading: nothing to attach to or to clean up.
      const el = host.value
      if (disposed || el === null) return
      build(el, engine.init)
    })
    .catch((error: unknown) => {
      // Not hidden: reported, and the next option update (or visibility) may retry the load.
      started = false
      console.error('Chart could not be created', error)
    })
}

function onNearViewport(): void {
  wanted = true
  visibilityObserver?.disconnect()
  visibilityObserver = null
  ensureChart()
}

onMounted(() => {
  const el = host.value
  if (el === null) return
  if (typeof IntersectionObserver === 'undefined') {
    onNearViewport()
    return
  }
  visibilityObserver = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) onNearViewport()
    },
    { rootMargin: NEAR_VIEWPORT_MARGIN },
  )
  visibilityObserver.observe(el)
})

// Kept deep: every current producer passes a fresh object from a computed, but a deep watch also keeps working for an
// in-place mutation of a reactive option. Before the chart exists nothing is scheduled (build() reads the latest option).
watch(
  () => props.option,
  () => {
    if (chart === null) {
      ensureChart()
      return
    }
    optionDirty = true
    schedule()
  },
  { deep: true },
)

onBeforeUnmount(() => {
  disposed = true
  visibilityObserver?.disconnect()
  visibilityObserver = null
  resizeObserver?.disconnect()
  resizeObserver = null
  if (frame !== null) cancelAnimationFrame(frame)
  frame = null
  chart?.dispose()
  chart = null
})
</script>

<template>
  <div ref="host" class="echart" role="img" :aria-label="label" :style="{ height }" />
</template>

<style scoped>
.echart {
  width: 100%;
  min-width: 0;
}
</style>
