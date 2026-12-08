// Campaign-detail selection + held removal-simulation results (frontend design owner).
// - Selections persist across paging, sorting, page size, aggregation, comparison, tab and drilldown changes.
// - A different market/campaign/dates scope key clears selections AND held results (they belong to the old dates).
// - Bulk changes go through selection.ts (atomic, all-or-nothing). Nothing here writes to any system.
import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { runCampaignSimulation } from '../api/adsWorkflow'
import { toApiError } from '../api/http'
import { t } from '../i18n'
import type {
  CampaignAddress,
  CampaignSimulationItem,
  CampaignSimulationRequest,
  CampaignSimulationResponse,
  CampaignSimulationType,
  SelectionNotice,
  TargetCandidate,
  TermCandidate,
} from '../types/adsWorkflow'
import { addMany, removeMany, selectionKey } from '../views/advertising/selection'

export type SimState =
  | { status: 'idle' }
  | { status: 'loading'; selectionKey: string }
  | { status: 'error'; selectionKey: string; message: string }
  | { status: 'ready'; selectionKey: string; response: CampaignSimulationResponse }

export type SimKind = 'terms' | 'targets'

export const useAdsSelectionStore = defineStore('adsSelection', () => {
  const scopeKey = ref<string | null>(null)
  const terms = shallowRef<readonly TermCandidate[]>([])
  const targets = shallowRef<readonly TargetCandidate[]>([])
  const termNotice = ref<SelectionNotice | null>(null)
  const targetNotice = ref<SelectionNotice | null>(null)
  const termSim = shallowRef<SimState>({ status: 'idle' })
  const targetSim = shallowRef<SimState>({ status: 'idle' })
  const clearedByScope = ref(false)
  const controllers: Record<SimKind, AbortController | null> = { terms: null, targets: null }

  const termKeys = computed(() => new Set(terms.value.map((c) => c.key)))
  const targetKeys = computed(() => new Set(targets.value.map((c) => c.key)))
  const simulatableTargets = computed(() => targets.value.filter((c) => c.simulatable))

  function abortAll(): void {
    for (const kind of ['terms', 'targets'] as const) {
      controllers[kind]?.abort()
      controllers[kind] = null
    }
  }

  function clearAll(): void {
    abortAll()
    terms.value = []
    targets.value = []
    termNotice.value = null
    targetNotice.value = null
    termSim.value = { status: 'idle' }
    targetSim.value = { status: 'idle' }
  }

  /** Called by the detail view with the current scope key; a different key invalidates everything held. */
  function setScope(key: string): void {
    if (scopeKey.value !== null && scopeKey.value !== key) {
      const hadAny = terms.value.length > 0 || targets.value.length > 0 || termSim.value.status !== 'idle' || targetSim.value.status !== 'idle'
      clearAll()
      clearedByScope.value = hadAny
    }
    scopeKey.value = key
  }

  function reset(): void {
    clearAll()
    scopeKey.value = null
    clearedByScope.value = false
  }

  function dismissClearedNotice(): void {
    clearedByScope.value = false
  }

  function addTerms(candidates: readonly TermCandidate[]): void {
    const result = addMany(terms.value, candidates)
    if (result.notice) termNotice.value = result.notice
    else if (result.changed) {
      termNotice.value = null
      terms.value = result.next
    }
  }
  function removeTerms(keys: readonly string[]): void {
    terms.value = removeMany(terms.value, keys)
  }
  function clearTerms(): void {
    terms.value = []
    termNotice.value = null
    controllers.terms?.abort()
    termSim.value = { status: 'idle' }
  }

  function addTargets(candidates: readonly TargetCandidate[]): void {
    const result = addMany(targets.value, candidates)
    if (result.notice) targetNotice.value = result.notice
    else if (result.changed) {
      targetNotice.value = null
      targets.value = result.next
    }
  }
  function removeTargets(keys: readonly string[]): void {
    targets.value = removeMany(targets.value, keys)
  }
  function clearTargets(): void {
    targets.value = []
    targetNotice.value = null
    controllers.targets?.abort()
    targetSim.value = { status: 'idle' }
  }

  function dismissNotice(kind: SimKind): void {
    if (kind === 'terms') termNotice.value = null
    else targetNotice.value = null
  }

  /** One read-only calculation for the whole selection of one kind. Only eligible candidates are sent. */
  async function calculate(kind: SimKind, address: CampaignAddress): Promise<void> {
    const items: CampaignSimulationItem[] =
      kind === 'terms'
        ? terms.value.map((c) => ({
            itemKey: c.key,
            text: c.query,
            targetId: null,
            campaignId: address.campaignId,
            adGroupId: c.adGroupId,
            sourceFamily: null,
          }))
        : simulatableTargets.value.flatMap((c) =>
            c.adGroupId !== null && c.targetId !== null && c.family !== null
              ? [{ itemKey: c.key, text: c.text ?? '', targetId: c.targetId, campaignId: address.campaignId, adGroupId: c.adGroupId, sourceFamily: c.family }]
              : [],
          )
    if (items.length === 0) return
    const simulationType: CampaignSimulationType = kind === 'terms' ? 'batchSearchTermRemoval' : 'batchTargetRemoval'
    const key = selectionKey(kind === 'terms' ? terms.value : simulatableTargets.value)
    const body: CampaignSimulationRequest = {
      simulationType,
      scope: { startDate: address.startDate, endDate: address.endDate, shopIds: [], siteIds: [] },
      marketId: address.marketId,
      campaignId: address.campaignId,
      query: null,
      items,
    }
    controllers[kind]?.abort()
    const controller = new AbortController()
    controllers[kind] = controller
    const set = (state: SimState): void => {
      if (kind === 'terms') termSim.value = state
      else targetSim.value = state
    }
    set({ status: 'loading', selectionKey: key })
    try {
      const response = await runCampaignSimulation(body, controller.signal)
      if (controller.signal.aborted) return
      set({ status: 'ready', selectionKey: key, response })
    } catch (caught) {
      if (controller.signal.aborted) return
      const error = toApiError(caught)
      if (error.kind === 'aborted') return
      set({ status: 'error', selectionKey: key, message: error.reason ?? error.message ?? t('ads.sim.failed') })
    } finally {
      if (controllers[kind] === controller) controllers[kind] = null
    }
  }

  return {
    scopeKey,
    terms,
    targets,
    termKeys,
    targetKeys,
    termNotice,
    targetNotice,
    termSim,
    targetSim,
    clearedByScope,
    simulatableTargets,
    setScope,
    reset,
    dismissClearedNotice,
    addTerms,
    removeTerms,
    clearTerms,
    addTargets,
    removeTargets,
    clearTargets,
    dismissNotice,
    calculate,
  }
})
