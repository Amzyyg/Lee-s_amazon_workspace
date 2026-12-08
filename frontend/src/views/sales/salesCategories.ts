// Sales category hierarchy (presentation only). Levels come exclusively from the server's real `parentId` metadata of the
// SAME option set; nothing is inferred from label text. A root and an option whose parent is not in the set (unknown or
// ambiguous parent, older server without the field) are shown unparented at level 0 instead of invented levels. A malformed
// parent cycle is shown once each without looping.
import type { SalesCategoryOption } from '../../types/sales'

export interface CategoryRow {
  option: SalesCategoryOption
  /** 0 = first level, 1 = second level, ... */
  level: number
  /** Labels from the top ancestor down to this option (inclusive). */
  path: string[]
  hasChildren: boolean
}

/** Depth-first display order (parent directly followed by its children), siblings in the server's order. */
export function orderCategories(options: readonly SalesCategoryOption[]): CategoryRow[] {
  const byId = new Map<string, SalesCategoryOption>()
  for (const option of options) if (!byId.has(option.id)) byId.set(option.id, option)
  const unique = [...byId.values()]

  const children = new Map<string, SalesCategoryOption[]>()
  const roots: SalesCategoryOption[] = []
  for (const option of unique) {
    const parent = option.parentId
    if (parent !== null && parent !== option.id && byId.has(parent)) {
      const siblings = children.get(parent)
      if (siblings) siblings.push(option)
      else children.set(parent, [option])
    } else {
      roots.push(option)
    }
  }

  const rows: CategoryRow[] = []
  const seen = new Set<string>()
  const visit = (option: SalesCategoryOption, level: number, path: string[]): void => {
    if (seen.has(option.id)) return
    seen.add(option.id)
    const own = [...path, option.label]
    const kids = children.get(option.id) ?? []
    rows.push({ option, level, path: own, hasChildren: kids.length > 0 })
    for (const kid of kids) visit(kid, level + 1, own)
  }
  for (const root of roots) visit(root, 0, [])
  // Members of a parent cycle are unreachable from any root: keep them selectable (each shown once).
  for (const option of unique) visit(option, 0, [])
  return rows
}
