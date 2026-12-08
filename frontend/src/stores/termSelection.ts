// Cross-group term selection (AC-ADV-36/38/40/48). Opus-owned behavior.
// Selection is kept per kind so batch simulations never mix targets and search terms.
// It persists across group/page changes and is cleared only when the applied term scope changes.
import { defineStore } from 'pinia'
import { ref } from 'vue'
import type {
  SelectionEligibility,
  SelectionItem,
  SimulationRequest,
  SimulationType,
  TermExclusionReason,
  TermItem,
  TermKind,
} from '../types/advertising'
import type { Id } from '../types/common'

/** Trims an id and treats an empty or whitespace-only value as absent. Never invents a value. */
export function normalizeId(value: Id | null | undefined): Id | null {
  if (value === null || value === undefined) return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

/**
 * Adds the scope evidence the row itself states to a selection item, so a removal request never has to guess.
 * The market is read from the row's flat source detail (a server-stated field, trimmed), never parsed out of the
 * opaque itemKey/groupKey. A row that states no market keeps `null`; the applied scope is not copied onto it.
 */
export function withRowScope(selection: SelectionItem, row: TermItem): SelectionItem {
  return { ...selection, marketId: normalizeId(row.sourceDetail.marketId) }
}

/** Structural identity check for one row. Market consistency is decided across the whole selection. */
function identityReason(item: SelectionItem, simulationType: SimulationType): TermExclusionReason | null {
  if (simulationType === 'queryCompare') return null
  if (normalizeId(item.campaignId) === null) return 'missingCampaign'
  if (normalizeId(item.adGroupId) === null) return 'missingAdGroup'
  if (simulationType === 'batchTargetRemoval') {
    // Target removal is identified by (campaign, ad group, source family, target id).
    if (item.sourceFamily !== 'keyword' && item.sourceFamily !== 'productTarget') return 'unknownFamily'
    return normalizeId(item.targetId) === null ? 'missingTargetId' : null
  }
  return item.text.trim() === '' ? 'emptyQuery' : null
}

/**
 * One assessment for a selection and a simulation type.
 * - `marketId` is the single market a removal may be attributed to: the applied market when there is one, otherwise
 *   the one market every included row states. It is null when none can be established.
 * - `ambiguous` is true when the rows state more than one market and no applied market decides between them; the
 *   caller must block the action rather than pick a row (no silent first selection).
 * - `excluded` explains every row that cannot join; `eligible` is exactly what may be sent.
 */
export interface SelectionAssessment {
  marketId: Id | null
  ambiguous: boolean
  eligible: SelectionItem[]
  excluded: Array<{ item: SelectionItem; reasonCode: TermExclusionReason }>
}

/**
 * Removal simulations are identified by:
 * - search-term removal: (market, campaign, ad group, normalized query) — a target ID is NOT required
 *   (LEGACY_PARITY_ADDENDUM A, which amends AC-ADV-40 for this simulation type only);
 * - target removal: (campaign, ad group, source family, target ID) — the target ID stays required.
 * The server filters facts by the top-level market BEFORE it matches campaign/ad group/family/target or query, so
 * every removal type needs one agreed market: otherwise a row read in market B could be sent under market A and
 * remove the same IDs there.
 * Copying and selecting carry no eligibility requirement. Normalization and deduplication belong to the server,
 * so the client only trims and checks for an empty query. The server's excludedItems stays authoritative.
 */
export function assessSelection(
  appliedMarket: Id | null,
  items: SelectionItem[],
  simulationType: SimulationType,
): SelectionAssessment {
  const applied = normalizeId(appliedMarket)
  const structural = items.map((item) => ({ item, reasonCode: identityReason(item, simulationType) }))
  const result: SelectionAssessment = { marketId: null, ambiguous: false, eligible: [], excluded: [] }

  if (simulationType === 'queryCompare') {
    // Query comparison has no removal identity and therefore no market requirement.
    result.marketId = applied
    result.eligible = structural.map((entry) => entry.item)
    return result
  }

  // Every removal type: the included rows must agree with one request market.
  const stated = new Set<Id>()
  for (const { item, reasonCode } of structural) {
    if (reasonCode !== null) continue
    const own = normalizeId(item.marketId)
    if (own !== null) stated.add(own)
  }
  let marketId: Id | null = applied
  if (marketId === null) {
    if (stated.size === 1) marketId = [...stated][0] ?? null
    else if (stated.size > 1) result.ambiguous = true
  }
  for (const { item, reasonCode } of structural) {
    if (reasonCode !== null) {
      result.excluded.push({ item, reasonCode })
      continue
    }
    const own = normalizeId(item.marketId)
    if (result.ambiguous) {
      // Whole action is blocked; no row is preferred over another.
      result.eligible.push(item)
    } else if (marketId === null || (own === null && applied === null)) {
      // No market evidence for this row and none from the applied scope: the client cannot assert the identity is
      // safe, so the row is left out with the reported reason instead of inventing a mapping.
      result.excluded.push({ item, reasonCode: 'missingMarket' })
    } else if (own !== null && own !== marketId) {
      result.excluded.push({ item, reasonCode: 'marketConflict' })
    } else {
      result.eligible.push(item)
    }
  }
  result.marketId = marketId
  return result
}

export interface SimulationInputParams {
  simulationType: SimulationType
  query: string | null
  scope: SimulationRequest['scope']
  campaignId: Id | null
  assessment: SelectionAssessment
}

/**
 * The request body for the assessed selection. The top-level market is the assessed request market, so the
 * payload can never carry one market while the included rows state another.
 */
export function buildSimulationRequest(params: SimulationInputParams): SimulationRequest {
  return {
    simulationType: params.simulationType,
    scope: {
      startDate: params.scope.startDate,
      endDate: params.scope.endDate,
      shopIds: [...params.scope.shopIds],
      siteIds: [...params.scope.siteIds],
    },
    marketId: params.assessment.marketId,
    campaignId: normalizeId(params.campaignId),
    query: params.query,
    items: params.assessment.eligible.map((item) => ({
      itemKey: item.itemKey,
      text: item.text,
      targetId: normalizeId(item.targetId),
      campaignId: item.campaignId.trim(),
      adGroupId: normalizeId(item.adGroupId),
      sourceFamily: item.sourceFamily,
    })),
  }
}

/**
 * Identity of a what-if request. It is derived from the payload itself (so every change that would change the
 * request resets a held estimate) plus the market/ambiguity inputs that decide whether the payload may be sent.
 * Fields that are not sent (origin, campaign name, related metrics) never invalidate an estimate.
 */
export function simulationInputKey(params: SimulationInputParams & { appliedMarket: Id | null }): string {
  return JSON.stringify([
    normalizeId(params.appliedMarket),
    params.assessment.marketId,
    params.assessment.ambiguous,
    buildSimulationRequest(params),
  ])
}

export const useTermSelectionStore = defineStore('termSelection', () => {
  const items = ref<Record<TermKind, SelectionItem[]>>({ targets: [], searchTerms: [] })
  const scopeKey = ref<string | null>(null)
  /** Market of the applied term scope (Addendum A identity part); stamped explicitly by the view. */
  const marketId = ref<Id | null>(null)
  const clearedByScope = ref(false)

  function setScope(key: string, market: Id | null = null): void {
    const hasItems = items.value.targets.length > 0 || items.value.searchTerms.length > 0
    if (scopeKey.value !== null && scopeKey.value !== key && hasItems) {
      items.value = { targets: [], searchTerms: [] }
      clearedByScope.value = true
    }
    scopeKey.value = key
    marketId.value = normalizeId(market)
  }

  function dismissClearedNotice(): void {
    clearedByScope.value = false
  }

  function list(kind: TermKind): SelectionItem[] {
    return items.value[kind]
  }

  function has(kind: TermKind, itemKey: string): boolean {
    return items.value[kind].some((item) => item.itemKey === itemKey)
  }

  function add(item: SelectionItem): void {
    if (has(item.kind, item.itemKey)) return
    items.value[item.kind] = [...items.value[item.kind], item]
  }

  function remove(kind: TermKind, itemKey: string): void {
    items.value[kind] = items.value[kind].filter((item) => item.itemKey !== itemKey)
  }

  function toggle(item: SelectionItem): void {
    if (has(item.kind, item.itemKey)) remove(item.kind, item.itemKey)
    else add(item)
  }

  function clear(kind: TermKind): void {
    items.value[kind] = []
  }

  function groupCount(kind: TermKind): number {
    return new Set(items.value[kind].map((item) => item.groupKey)).size
  }

  /** Items outside the group currently viewed. null = "All groups" view (no warning). */
  function otherGroupItems(kind: TermKind, viewedGroupKey: string | null): SelectionItem[] {
    if (viewedGroupKey === null) return []
    return items.value[kind].filter((item) => item.groupKey !== viewedGroupKey)
  }

  /** Assessment of the given rows against the market of the applied scope. */
  function assess(selection: SelectionItem[], simulationType: SimulationType): SelectionAssessment {
    return assessSelection(marketId.value, selection, simulationType)
  }

  /** Per-item pre-check against the applied scope market (single row, no cross-row ambiguity). */
  function eligibility(item: SelectionItem, simulationType: SimulationType): SelectionEligibility {
    const reasonCode = assessSelection(marketId.value, [item], simulationType).excluded[0]?.reasonCode ?? null
    return { eligible: reasonCode === null, reasonCode }
  }

  function isEligible(item: SelectionItem, simulationType: SimulationType): boolean {
    return eligibility(item, simulationType).eligible
  }

  return {
    items,
    scopeKey,
    marketId,
    clearedByScope,
    setScope,
    dismissClearedNotice,
    list,
    has,
    add,
    remove,
    toggle,
    clear,
    groupCount,
    otherGroupItems,
    assess,
    eligibility,
    isEligible,
  }
})
