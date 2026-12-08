// Linked Shop / Site filters over the published option sets (shops: id = market_id, label = store name; sites: the SAME
// market_id as id). Shops are grouped by their exact published label; choosing a group expands to that group's EXISTING
// ids in the draft, so URL/apply/reset/discard keep working on plain id lists. Nothing is parsed from labels or prefixes.
import type { OptionSet } from '../../types/common'

export interface ShopGroup {
  /** UI-only value of the group option (never sent anywhere). */
  key: string
  label: string
  /** The published option ids sharing this exact label, in published order. */
  ids: string[]
}

export function shopGroups(set: OptionSet | null | undefined): ShopGroup[] {
  const groups = new Map<string, ShopGroup>()
  for (const option of set?.options ?? []) {
    const held = groups.get(option.label)
    if (held === undefined) groups.set(option.label, { key: `g:${option.label}`, label: option.label, ids: [option.id] })
    else if (!held.ids.includes(option.id)) held.ids.push(option.id)
  }
  return [...groups.values()]
}

/** The shop option set as one option per group (state / reason unchanged), or null while the set is not loaded. */
export function groupedShopSet(set: OptionSet | null | undefined): OptionSet | null {
  if (set == null) return null
  return { ...set, options: shopGroups(set).map((group) => ({ id: group.key, label: group.label, source: 'shop-group' })) }
}

/** Groups shown as chosen: every group that owns at least one id of the draft (a subset still shows its shop). */
export function chosenGroupKeys(groups: readonly ShopGroup[], shopIds: readonly string[]): string[] {
  const chosen = new Set(shopIds)
  return groups.filter((group) => group.ids.some((id) => chosen.has(id))).map((group) => group.key)
}

/**
 * Draft ids after the USER changed the chosen groups. A newly chosen group expands to all of its existing ids; a group
 * that stays chosen keeps exactly the ids it already had (a bookmarked subset is never silently broadened). Ids that
 * belong to no published group are dropped.
 */
export function shopIdsAfterChange(groups: readonly ShopGroup[], previousIds: readonly string[], chosenKeys: readonly string[]): string[] {
  const previous = new Set(previousIds)
  const out: string[] = []
  for (const group of groups) {
    if (!chosenKeys.includes(group.key)) continue
    const kept = group.ids.filter((id) => previous.has(id))
    out.push(...(kept.length > 0 ? kept : group.ids))
  }
  return out
}

/**
 * Site choices for the chosen shops: only sites whose id is one of the draft shop ids (all sites when no shop is chosen).
 * A site already in the draft stays listed so an inherited out-of-scope value is visible and removable.
 */
export function scopedSiteSet(sites: OptionSet | null | undefined, shopIds: readonly string[], selectedSiteIds: readonly string[]): OptionSet | null {
  if (sites == null) return null
  if (shopIds.length === 0) return sites
  const allowed = new Set(shopIds)
  const kept = new Set(selectedSiteIds)
  const options = sites.options.filter((option) => allowed.has(option.id) || kept.has(option.id))
  return { ...sites, state: sites.state === 'available' && options.length === 0 ? 'empty' : sites.state, options }
}

/** Site ids that remain after the USER changed the shops: cross-shop values are cleared; no shop chosen keeps all. */
export function sitesAfterShopChange(shopIds: readonly string[], siteIds: readonly string[]): string[] {
  if (shopIds.length === 0) return [...siteIds]
  const allowed = new Set(shopIds)
  return siteIds.filter((id) => allowed.has(id))
}
