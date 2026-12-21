// Pure row shaping for the SKU view: one parent node per (source account, sku) and one child node per matched
// warehouse row. No component state and no request lives here, so the table renders exactly what this returns
// and the aggregation rules can be asserted offline.
import type { ReconciliationKey, ReconciliationRow } from '../../api/inventoryReconciliation'
import type { DomesticQuantities, DomesticQuery, DomesticRow, DomesticSkuGroup, DomesticSkuTotal } from '../../types/domesticInventory'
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

const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/
const DECIMAL_RE = /^([+-])?(\d+)(?:\.(\d+))?$/

function exactToken(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  return value.length > 0 && value.length <= 200 && value === value.trim() && !CONTROL_RE.test(value) ? value : null
}

export function reconciliationKeyOfRow(row: DomesticRow): ReconciliationKey | null {
  const sourceAccount = exactToken(row.identity.sourceAccount)
  const warehouseId = exactToken(row.identity.warehouseId)
  const sku = exactToken(row.identity.sku)
  return sourceAccount && warehouseId && sku ? { sourceAccount, warehouseId, sku } : null
}

export function reconciliationKeyOfSkuGroup(group: DomesticSkuGroup): ReconciliationKey | null {
  const sourceAccount = exactToken(group.sourceAccount)
  const sku = exactToken(group.sku)
  return sourceAccount && sku ? { sourceAccount, warehouseId: null, sku } : null
}

export function dedupeReconciliationKeys(keys: readonly (ReconciliationKey | null)[]): ReconciliationKey[] {
  const seen = new Set<string>()
  const out: ReconciliationKey[] = []
  for (const key of keys) {
    if (!key) continue
    const id = `${key.sourceAccount}\0${key.warehouseId ?? ''}\0${key.sku}`
    if (!seen.has(id)) {
      seen.add(id)
      out.push(key)
    }
  }
  return out
}

export function formatDomesticDigits(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null
  const trimmed = value.trim()
  if (!trimmed) return null
  const [whole = '', fraction = ''] = trimmed.split('.')
  const decimals = fraction.replace(/0+$/, '')
  if (!decimals && /^[-+]?0+$/.test(whole)) return '0'
  const sign = whole.startsWith('-') ? '-' : ''
  const digits = whole.replace(/^[-+]/, '').replace(/^0+(?=\d)/, '')
  const integer = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return decimals ? `${sign}${integer}.${decimals}` : `${sign}${integer}`
}

export function isPositiveDomesticDecimal(value: string | null | undefined): boolean {
  if (!value) return false
  const m = DECIMAL_RE.exec(value.trim())
  if (!m || m[1] === '-') return false
  return /[1-9]/.test(m[2]!) || (m[3] !== undefined && /[1-9]/.test(m[3]))
}

export interface DomesticDecimalSum {
  sum: string | null
  reported: number
  missing: number
}

export function sumDomesticDecimals(values: readonly (string | null | undefined)[]): DomesticDecimalSum {
  const parsed: Array<{ sign: bigint; whole: string; frac: string }> = []
  let missing = 0
  let maxScale = 0
  for (const raw of values) {
    const trimmed = raw?.trim() ?? ''
    const m = trimmed ? DECIMAL_RE.exec(trimmed) : null
    if (!m) {
      missing += 1
      continue
    }
    const frac = m[3] ?? ''
    if (frac.length > maxScale) maxScale = frac.length
    parsed.push({ sign: m[1] === '-' ? -1n : 1n, whole: m[2]!, frac })
  }
  if (parsed.length === 0) return { sum: null, reported: 0, missing }
  let acc = 0n
  for (const item of parsed) {
    acc += item.sign * BigInt(item.whole + item.frac.padEnd(maxScale, '0'))
  }
  const neg = acc < 0n
  const abs = (neg ? -acc : acc).toString().padStart(maxScale + 1, '0')
  const whole = maxScale > 0 ? abs.slice(0, -maxScale) : abs
  const frac = maxScale > 0 ? abs.slice(-maxScale).replace(/0+$/, '') : ''
  const raw = `${neg && acc !== 0n ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`
  return { sum: raw, reported: parsed.length, missing }
}

export function sameDomesticDecimal(a: string | null | undefined, b: string | null | undefined): boolean {
  const na = sumDomesticDecimals([a])
  const nb = sumDomesticDecimals([b])
  if (na.reported === 0 && nb.reported === 0) return true
  if (na.reported === 0 || nb.reported === 0) return false
  return na.sum === nb.sum
}

/**
 * DomesticInventoryQueries.cs:318 groups only matched (filtered) warehouse rows, whereas reconciliation
 * groupBy=sku covers ALL warehouses of (sourceAccount, sku). Any warehouse/owner/category/stockPresence
 * filter, or a text search not satisfied by `sku` itself, can narrow a SKU to a warehouse subset.
 */
export function isSkuQuerySubsetFiltered(query: DomesticQuery, sku?: string | null): boolean {
  if (
    query.warehouseIds.length > 0
    || query.ownerIds.length > 0
    || query.categoryIds.length > 0
    || query.stockPresence !== 'all'
  ) return true
  const text = query.text.trim()
  if (!text) return false
  if (!sku || /[%_\\]/.test(text)) return true
  return !sku.toLowerCase().includes(text.toLowerCase())
}

export function isSkuReconSameStockScope(
  group: DomesticSkuGroup,
  recon: ReconciliationRow | undefined,
  query: DomesticQuery,
): boolean {
  const unit = group.unit?.trim() || null
  if (group.unitConflict || !unit || isSkuQuerySubsetFiltered(query, group.sku)) return false
  if (!recon) return true
  return !recon.stockMissing && recon.unit === unit && sameDomesticDecimal(recon.erpQuantity, group.totals.poQuantity?.sum ?? null)
}

export function isWarehouseReconSameStockScope(row: DomesticRow, recon: ReconciliationRow | undefined): boolean {
  const unit = row.identity.unit?.trim() || null
  if (!unit) return false
  if (!recon) return true
  return !recon.stockMissing && recon.unit === unit && sameDomesticDecimal(recon.erpQuantity, row.quantities.poQuantity)
}

export interface DomesticUnitBucketSummary {
  key: string
  kind: 'unit' | 'missing' | 'mixed'
  unit: string | null
  comparable: boolean
  scopeSuppressed: boolean
  itemCount: number
  inStock: DomesticDecimalSum
  available: DomesticDecimalSum
  reserved: DomesticDecimalSum
  defective: DomesticDecimalSum
  erpPlan: DomesticDecimalSum
  erpOrder: DomesticDecimalSum
  refTotal: DomesticDecimalSum
  undelivered: DomesticDecimalSum
  awaitingReceipt: DomesticDecimalSum
  received: DomesticDecimalSum
  positiveGap: DomesticDecimalSum
  excess: DomesticDecimalSum
  matchedDocItems: number
  unmatchedDocItems: number
  missingHeaderRows: number
  unknownStatusRows: number
}

const EMPTY_SUM: DomesticDecimalSum = { sum: null, reported: 0, missing: 0 }

interface BucketEntry {
  keyId: string | null
  sameScope: boolean
  inStock: string | null
  available: string | null
  reserved: string | null
  defective: string | null
  erpPlan: string | null
  erpOrder: string | null
  refTotal: string | null
  recon: ReconciliationRow | undefined
}

export function summarizeDomesticPageByUnit(
  source: { view: 'sku'; rows: readonly DomesticSkuGroup[] } | { view: 'warehouse'; rows: readonly DomesticRow[] },
  findRecon: (key: ReconciliationKey) => ReconciliationRow | undefined,
  query: DomesticQuery,
): DomesticUnitBucketSummary[] {
  const buckets = new Map<string, { kind: 'unit' | 'missing' | 'mixed'; unit: string | null; items: BucketEntry[] }>()
  const push = (kind: 'unit' | 'missing' | 'mixed', unit: string | null, entry: BucketEntry): void => {
    const key = kind === 'unit' ? `u:${unit}` : kind
    const cur = buckets.get(key)
    if (cur) cur.items.push(entry)
    else buckets.set(key, { kind, unit, items: [entry] })
  }
  if (source.view === 'sku') {
    for (const g of source.rows) {
      const u = g.unit?.trim() || null
      const kind = g.unitConflict ? 'mixed' : u !== null ? 'unit' : 'missing'
      const rk = reconciliationKeyOfSkuGroup(g)
      const recon = rk ? findRecon(rk) : undefined
      push(kind, kind === 'unit' ? u : null, {
        keyId: rk ? `${rk.sourceAccount}\0\0${rk.sku}` : null,
        sameScope: isSkuReconSameStockScope(g, recon, query),
        inStock: g.totals.inventoryQuantity?.sum ?? null,
        available: g.totals.availableQuantity?.sum ?? null,
        reserved: g.totals.reservedQuantity?.sum ?? null,
        defective: g.totals.defectiveQuantity?.sum ?? null,
        erpPlan: g.totals.plQuantity?.sum ?? null,
        erpOrder: g.totals.poQuantity?.sum ?? null,
        refTotal: g.totals.purchaseQuantity?.sum ?? null,
        recon,
      })
    }
  } else {
    for (const r of source.rows) {
      const u = r.identity.unit?.trim() || null
      const rk = reconciliationKeyOfRow(r)
      const recon = rk ? findRecon(rk) : undefined
      push(u !== null ? 'unit' : 'missing', u, {
        keyId: rk ? `${rk.sourceAccount}\0${rk.warehouseId ?? ''}\0${rk.sku}` : null,
        sameScope: isWarehouseReconSameStockScope(r, recon),
        inStock: r.quantities.inventoryQuantity,
        available: r.quantities.availableQuantity,
        reserved: r.quantities.reservedQuantity,
        defective: r.quantities.defectiveQuantity,
        erpPlan: r.quantities.plQuantity,
        erpOrder: r.quantities.poQuantity,
        refTotal: r.quantities.purchaseQuantity,
        recon,
      })
    }
  }
  return [...buckets.entries()]
    .sort((a, b) => {
      const rank = (k: 'unit' | 'missing' | 'mixed'): number => (k === 'unit' ? 0 : k === 'missing' ? 1 : 2)
      if (rank(a[1].kind) !== rank(b[1].kind)) return rank(a[1].kind) - rank(b[1].kind)
      if (b[1].items.length !== a[1].items.length) return b[1].items.length - a[1].items.length
      return (a[1].unit ?? '').localeCompare(b[1].unit ?? '', 'en')
    })
    .map(([key, b]) => {
      const comparable = b.kind === 'unit'
      const scopeSuppressed = comparable && b.items.some((x) => !x.sameScope)
      const sum = (pick: (x: BucketEntry) => string | null | undefined): DomesticDecimalSum =>
        comparable ? sumDomesticDecimals(b.items.map(pick)) : { ...EMPTY_SUM, missing: b.items.length }
      const uniqueRecons: Array<ReconciliationRow | undefined> = []
      const seenKeys = new Set<string>()
      for (const item of b.items) {
        if (item.keyId) {
          if (seenKeys.has(item.keyId)) continue
          seenKeys.add(item.keyId)
        }
        uniqueRecons.push(item.recon)
      }
      const sumRecon = (pick: (r: ReconciliationRow | undefined) => string | null | undefined): DomesticDecimalSum =>
        comparable && !scopeSuppressed ? sumDomesticDecimals(uniqueRecons.map(pick)) : { ...EMPTY_SUM, missing: uniqueRecons.length }
      let matchedDocItems = 0
      let unmatchedDocItems = 0
      let missingHeaderRows = 0
      let unknownStatusRows = 0
      for (const recon of uniqueRecons) {
        if (recon && recon.evidenceRows > 0) matchedDocItems += 1
        else unmatchedDocItems += 1
        missingHeaderRows += recon?.missingHeaderRows ?? 0
        unknownStatusRows += recon?.unknownStatusRows ?? 0
      }
      return {
        key,
        kind: b.kind,
        unit: b.unit,
        comparable,
        scopeSuppressed,
        itemCount: b.items.length,
        inStock: sum((x) => x.inStock),
        available: sum((x) => x.available),
        reserved: sum((x) => x.reserved),
        defective: sum((x) => x.defective),
        erpPlan: sum((x) => x.erpPlan),
        erpOrder: sum((x) => x.erpOrder),
        refTotal: sum((x) => x.refTotal),
        undelivered: sumRecon((r) => r?.undeliveredQuantity),
        awaitingReceipt: sumRecon((r) => r?.deliveredNotReceivedQuantity),
        received: sumRecon((r) => r?.receivedQuantity),
        positiveGap: sumRecon((r) => r?.positiveGap),
        excess: sumRecon((r) => r?.excess),
        matchedDocItems,
        unmatchedDocItems,
        missingHeaderRows,
        unknownStatusRows,
      }
    })
}
