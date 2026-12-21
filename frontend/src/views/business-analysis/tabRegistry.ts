import { shallowReactive, type Component } from 'vue'
import type { BaProfitGrain, BaSiteId, BaTabId, BaTabResponseMap, BaWindow } from '../../api/businessAnalysis'

export const BA_SITES: ReadonlyArray<{ id: BaSiteId; label: string }> = [
  { id: 'ALL', label: '全欧洲' },
  { id: 'UK', label: 'UK' },
  { id: 'DE', label: 'DE' },
  { id: 'FR', label: 'FR' },
  { id: 'IT', label: 'IT' },
  { id: 'ES', label: 'ES' },
  { id: 'NL', label: 'NL' },
  { id: 'SE', label: 'SE' },
  { id: 'PL', label: 'PL' },
  { id: 'BE', label: 'BE' },
  { id: 'IE', label: 'IE' },
]

export const BA_TABS: ReadonlyArray<{ id: BaTabId; title: string }> = [
  { id: 'pareto', title: '二八分析' },
  { id: 'quadrant', title: '增长四象限' },
  { id: 'decomp', title: '销量变化拆解' },
  { id: 'breakeven', title: '盈亏平衡' },
  { id: 'profit', title: '利润拆解' },
  { id: 'season', title: '季节规律' },
]

export interface BaViewState {
  tab: BaTabId
  site: BaSiteId
  window: BaWindow
  grain: BaProfitGrain
  params: Record<string, string>
}

export type BaNavParams = Record<string, string | number | null | undefined>

export interface BaQueryPatch {
  site?: BaSiteId
  window?: BaWindow
  grain?: BaProfitGrain
  params?: BaNavParams
}

export interface BaTabProps<TComputed = unknown, TId extends BaTabId = BaTabId> {
  data: BaTabResponseMap[TId]
  state: BaViewState
  computed: TComputed
  isMobile: boolean
  go: (tab: BaTabId, params?: BaNavParams) => void
  setParams: (params: BaNavParams) => void
  setQuery: (patch: BaQueryPatch) => void
}

export interface BaTabDefinition<TId extends BaTabId = BaTabId, TComputed = unknown> {
  id: TId
  title: string
  compute: (data: BaTabResponseMap[TId], state: BaViewState) => TComputed
  component: Component
}

type AnyTabDef = BaTabDefinition<BaTabId, unknown>

const tabsById = shallowReactive<Partial<Record<BaTabId, AnyTabDef>>>({})
let discoveredLoaded = false

export function registerTab<TId extends BaTabId, TComputed>(
  def: BaTabDefinition<TId, TComputed>,
): BaTabDefinition<TId, TComputed> {
  tabsById[def.id] = def as unknown as AnyTabDef
  return def
}

export function ensureDiscoveredTabs(): void {
  if (discoveredLoaded) return
  discoveredLoaded = true
  const modules = import.meta.glob<{ default?: AnyTabDef }>(['./tab-*.ts', './tabs/tab-*.ts'], { eager: true })
  for (const mod of Object.values(modules)) {
    const candidate = mod?.default
    if (candidate && typeof candidate === 'object' && 'id' in candidate && !(candidate.id in tabsById)) {
      tabsById[candidate.id] = candidate
    }
  }
}

export function getRegisteredTab(id: BaTabId): AnyTabDef | undefined {
  ensureDiscoveredTabs()
  return tabsById[id]
}
