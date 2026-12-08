// Lazy ECharts engine for the single chart host (EChart.vue). Nothing from ECharts is imported statically here, so the
// startup bundle and every route without a visible chart stay free of it; the first chart that approaches the viewport
// triggers one shared dynamic import of ./chartEngineBundle (line + bar, grid, legend, tooltip, axis pointer, aria and
// the canvas renderer: the same feature set as the former static `use([...])`).
import type { EChartsType } from 'echarts/core'

/** The chart instance surface EChart.vue relies on. */
export type ChartInstance = Pick<EChartsType, 'setOption' | 'on' | 'resize' | 'dispose'>

export interface ChartEngine {
  init: (host: HTMLElement, theme: undefined, options: { renderer: 'canvas' }) => ChartInstance
}

export type ChartEngineLoader = () => Promise<ChartEngine>

async function importEngine(): Promise<ChartEngine> {
  const bundle = await import('./chartEngineBundle')
  return { init: bundle.init as ChartEngine['init'] }
}

let loader: ChartEngineLoader = importEngine
let pending: Promise<ChartEngine> | null = null

/** One shared load for all charts. A failed load is not remembered, so a later chart may retry. */
export function loadChartEngine(): Promise<ChartEngine> {
  if (pending === null) {
    const attempt = loader()
    pending = attempt
    attempt.catch(() => {
      if (pending === attempt) pending = null
    })
  }
  return pending
}

/** Test seam: replaces the engine loader (null restores the real dynamic import) and forgets any cached engine. */
export function setChartEngineLoader(next: ChartEngineLoader | null): void {
  loader = next ?? importEngine
  pending = null
}
