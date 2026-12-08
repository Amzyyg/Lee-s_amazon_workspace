// Shared lookups for the rail and top bar. A route may have shortcuts in more than one group.
import { isNavSubgroup, NAVIGATION, type NavGroup, type NavItem } from '../../config/navigation'

/** Every routable item of a group, in config order (subgroup items flattened in place). */
export function groupItems(group: NavGroup): NavItem[] {
  return group.entries.flatMap((entry) => (isNavSubgroup(entry) ? entry.items : [entry]))
}

/** The nav route a route highlights: its own name, or `meta.navRoute` for detail routes (same rule as the rail). */
export function navRouteOf(routeName: string | null, navRoute: string | undefined): string | null {
  return navRoute ?? routeName
}

/** Prefer the clicked group for shared shortcuts; direct URLs use the first matching group. */
export function groupOfNavRoute(navRoute: string | null, groups: readonly NavGroup[] = NAVIGATION, preferredGroupKey?: string | null): NavGroup | null {
  if (navRoute === null) return null
  const matches = groups.filter((group) => groupItems(group).some((item) => item.routeName === navRoute))
  return matches.find((group) => group.labelKey === preferredGroupKey) ?? matches[0] ?? null
}

/** The item the route highlights, or null. */
export function itemOfNavRoute(navRoute: string | null, groups: readonly NavGroup[] = NAVIGATION): NavItem | null {
  if (navRoute === null) return null
  for (const group of groups) {
    const found = groupItems(group).find((item) => item.routeName === navRoute)
    if (found) return found
  }
  return null
}
