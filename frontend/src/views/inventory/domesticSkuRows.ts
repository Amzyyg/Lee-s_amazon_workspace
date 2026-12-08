// Pure row shaping for the SKU view: one parent node per (source account, sku) and one child node per matched
// warehouse row. No component state and no request lives here, so the table renders exactly what this returns
// and the aggregation rules can be asserted offline.
import type { DomesticQuantities, DomesticRow, DomesticSkuGroup, DomesticSkuTotal } from '../../types/domesticInventory'
import type { FbaColumnDef } from './fbaColumns'

export interface DomesticSkuGroupNode {
  kind: 'group'
  rowKey: string
  group: DomesticSkuGroup
  children: DomesticSkuWarehouseNode[]
}

export interface DomesticSkuWarehouseNode {
  kind: 'warehouse'
  rowKey: string
  row: DomesticRow
}

export type DomesticSkuNode = DomesticSkuGroupNode | DomesticSkuWarehouseNode

/** The tree rows of one page: parents in the server's order, children in the server's warehouse order. */
export function skuTreeRows(groups: readonly DomesticSkuGroup[]): DomesticSkuGroupNode[] {
  return groups.map((group) => ({
    kind: 'group',
    rowKey: group.groupKey,
    group,
    children: group.warehouses.map((row) => ({ kind: 'warehouse', rowKey: row.rowKey, row })),
  }))
}

/**
 * The balance a parent row shows for this column, or null when this column is not a balance or the server
 * published no such balance for the group. A group whose reported count is 0 keeps a null sum, so an absent
 * value is never rendered as a zero.
 */
export function skuTotalOf(group: DomesticSkuGroup, column: FbaColumnDef): DomesticSkuTotal | null {
  if (column.kind !== 'quantity') return null
  return group.totals[column.key as keyof DomesticQuantities] ?? null
}

/**
 * A group of one warehouse shows that warehouse's name. Several warehouses are reported as a count by the
 * caller: a group never displays one warehouse's name as if it described the whole group.
 */
export function skuWarehouseName(group: DomesticSkuGroup): string | null {
  if (group.warehouseCount !== 1) return null
  return group.warehouses[0]?.identity.warehouseName ?? null
}

/** All distinct owners of the matched warehouses; keep missing owners visible instead of borrowing one. */
export function skuOwnerNames(group: DomesticSkuGroup): (string | null)[] {
  const owners = [...new Set(group.warehouses.map((row) => row.identity.ownerName || null))]
  return owners.length > 0 ? owners : [null]
}
