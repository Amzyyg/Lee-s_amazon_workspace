import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parseDomesticRow, parseDomesticSkuGroup } from '../src/api/domesticInventory'
import type { DomesticRow, DomesticSkuGroup } from '../src/types/domesticInventory'
import type { FbaColumnDef } from '../src/views/inventory/fbaColumns'
import { domesticBody, domesticCodec, domesticDefaults } from '../src/views/inventory/domesticCodec'
import { DOMESTIC_COLUMNS, DOMESTIC_OBSERVED_KEYS, DOMESTIC_SKU_COLUMNS, defaultDomesticGroupKeys, groupOfDomesticColumn, isDomesticObservedColumn } from '../src/views/inventory/domesticColumns'
import { FBA_IDENTITY_GROUP } from '../src/views/inventory/fbaColumns'
import { dedupeReconciliationKeys, reconciliationKeyOfRow, reconciliationKeyOfSkuGroup, skuOwnerNames, skuTotalOf, skuTreeRows, skuWarehouseName, summarizeDomesticPageByUnit } from '../src/views/inventory/domesticSkuRows'

type Url = Record<string, string | string[]>

function toUrl(encoded: Record<string, unknown>): Url {
  const url: Url = {}
  for (const [key, value] of Object.entries(encoded)) {
    if (value !== undefined) url[key] = value as string | string[]
  }
  return url
}

const quantityColumn = (key: string): FbaColumnDef => ({ key, labelKey: 'domestic.column.available', kind: 'quantity', source: 'quantities' })

function row(rowKey: string, warehouseId: string, warehouseName: string, available: string | null): DomesticRow {
  return {
    rowKey,
    batchId: 'SYN-B1',
    identity: {
      sourceAccount: 'SYN-A1',
      warehouseId,
      warehouseName,
      warehouseCountry: null,
      sku: 'SYN-SKU-1',
      msku: null,
      asin: null,
      fnsku: null,
      productId: null,
      productName: 'Synthetic product',
      imageUrl: null,
      brandName: null,
      categoryCode: null,
      categoryName: null,
      categoryMatched: null,
      categoryState: null,
      ownerId: null,
      ownerName: null,
      productState: null,
      unit: 'pcs',
    },
    quantities: {
      availableQuantity: available,
      inboundQuantity: '0',
      reservedQuantity: null,
      reservedFCTransfer: '0',
      erpInboundWorking: '0',
      erpInboundWaitShipped: '0',
      inventoryQuantity: '0',
      defectiveQuantity: '0',
      poQuantity: null,
      purchaseQuantity: null,
      plQuantity: null,
    },
    sourceCreatedAt: null,
    sourceUpdatedAt: null,
    snapshotPublishedAt: null,
  }
}

function group(overrides: Partial<DomesticSkuGroup> = {}): DomesticSkuGroup {
  return {
    groupKey: 'sku:SYN-A1\u001fSYN-SKU-1',
    sourceAccount: 'SYN-A1',
    sku: 'SYN-SKU-1',
    productName: 'Synthetic product',
    imageUrl: null,
    brandName: null,
    unit: 'pcs',
    unitConflict: false,
    warehouseCount: 2,
    totals: {
      availableQuantity: { sum: '7', reported: 1, missing: 1 },
      reservedQuantity: { sum: null, reported: 0, missing: 2 },
    },
    warehouses: [row('current:1:1:1', 'SYN-W1', 'Synthetic warehouse A', '7'), row('current:1:1:2', 'SYN-W2', 'Synthetic warehouse B', null)],
    ...overrides,
  }
}

describe('domestic SKU view (aggregation and filter contract)', () => {
  it('a parent sum is one balance: null when nothing was published, partial missing is reported, never zero', () => {
    const g = group()
    const available = skuTotalOf(g, quantityColumn('availableQuantity'))
    assert.deepEqual(available, { sum: '7', reported: 1, missing: 1 })
    assert.equal(skuTotalOf(g, quantityColumn('reservedQuantity'))?.sum, null)
    assert.equal(skuTotalOf(g, quantityColumn('reservedQuantity'))?.missing, 2)
    // A column that is not a balance never produces a group total.
    assert.equal(skuTotalOf(g, { key: 'sku', labelKey: 'listing.sku', kind: 'id', source: 'identity' }), null)
  })

  it('the tree rows key parents and children so a deep link resolves a child of the loaded page', () => {
    const nodes = skuTreeRows([group()])
    assert.equal(nodes.length, 1)
    assert.equal(nodes[0].rowKey, 'sku:SYN-A1\u001fSYN-SKU-1')
    assert.deepEqual(nodes[0].children.map((child) => child.rowKey), ['current:1:1:1', 'current:1:1:2'])
    assert.equal(nodes[0].children[0].row.identity.warehouseId, 'SYN-W1')
  })

  it('a group of one warehouse names it; a group of several only counts them', () => {
    assert.equal(skuWarehouseName(group()), null)
    assert.equal(skuWarehouseName(group({ warehouseCount: 1, warehouses: [row('current:1:1:1', 'SYN-W1', 'Synthetic warehouse A', '7')] })), 'Synthetic warehouse A')
  })

  it('the SKU column set differs from the warehouse columns by the unit column only', () => {
    assert.deepEqual(DOMESTIC_SKU_COLUMNS.map((column) => column.key).filter((key) => key === 'unit'), ['unit'])
  })

  it('the request body carries only the honoured filters, and the SKU codec drops a field its view cannot sort', () => {
    const codec = domesticCodec(50, ['sku', 'productName', 'warehouseCount', 'availableQuantity'])
    const applied = codec.decode({ 't.q': 'SYN', 't.wh': ['SYN-W1'], 't.stock': 'hasStock', 't.sort': 'availableQuantity', 't.dir': 'desc' })
    assert.deepEqual(applied.warehouseIds, ['SYN-W1'])
    assert.deepEqual(applied.sort, { field: 'availableQuantity', direction: 'desc' })
    // A warehouse-row field is not a group field: the same link must not send it.
    assert.equal(codec.decode({ 't.sort': 'warehouseName' }).sort, null)
    const body = domesticBody(applied)
    assert.deepEqual(Object.keys(body).sort(), [
      'categoryIds', 'exactIdentity', 'ownerIds', 'page', 'pageSize', 'sort', 'sourceAccount', 'stockPresence', 'text', 'warehouseIds',
    ])
    assert.equal(body.text, 'SYN')
    assert.deepEqual(body.sort, { field: 'availableQuantity', direction: 'desc' })
    assert.deepEqual(codec.decode(toUrl(codec.encode(applied))), applied)
  })

  it('the published group contract parses a partial balance without turning it into zero', () => {
    const parsed = parseDomesticSkuGroup(
      {
        groupKey: 'sku:SYN-A1\u001fSYN-SKU-1',
        sourceAccount: 'SYN-A1',
        sku: 'SYN-SKU-1',
        productName: null,
        imageUrl: null,
        brandName: null,
        unit: null,
        unitConflict: true,
        warehouseCount: 2,
        totals: { availableQuantity: { sum: '7', reported: 1, missing: 1 }, reservedQuantity: { sum: null, reported: 0, missing: 2 } },
        warehouses: [],
      },
      '$',
    )
    assert.equal(parsed.totals.availableQuantity?.sum, '7')
    assert.equal(parsed.totals.availableQuantity?.missing, 1)
    assert.equal(parsed.totals.reservedQuantity?.sum, null)
    assert.equal(parsed.totals.inboundQuantity, undefined)
    assert.equal(parsed.unitConflict, true)
    assert.equal(parsed.productName, null)
  })

  it('both views remove marketplace identifier columns and show owners, stock, ERP purchase and observed stage columns by default', () => {
    assert.deepEqual(defaultDomesticGroupKeys(), ['stock', 'purchase', 'observed'])
    for (const columns of [DOMESTIC_COLUMNS, DOMESTIC_SKU_COLUMNS]) {
      const keys = columns.map((column) => column.key)
      for (const removed of ['asin', 'msku', 'fnsku']) assert.equal(keys.includes(removed), false)
      for (const added of [
        'owner', 'inventoryQuantity', 'availableQuantity', 'reservedQuantity', 'defectiveQuantity',
        'plQuantity', 'poQuantity', 'purchaseQuantity', ...DOMESTIC_OBSERVED_KEYS,
      ]) {
        const column = columns.find((entry) => entry.key === added)!
        assert.ok(column, added)
        const group = groupOfDomesticColumn(column)
        assert.ok(group === FBA_IDENTITY_GROUP || defaultDomesticGroupKeys().includes(group), added)
      }
      for (const observedKey of DOMESTIC_OBSERVED_KEYS) {
        const column = columns.find((entry) => entry.key === observedKey)!
        assert.equal(isDomesticObservedColumn(column), true)
        assert.equal(column.sortField, null)
      }
      for (const extra of ['inboundQuantity', 'reservedFCTransfer', 'erpInboundWorking', 'erpInboundWaitShipped']) {
        const column = columns.find((entry) => entry.key === extra)!
        assert.equal(groupOfDomesticColumn(column), 'erpExtra')
        assert.equal(defaultDomesticGroupKeys().includes('erpExtra'), false)
      }
      assert.equal(keys.filter((key) => key === 'owner').length, 1)
    }
  })

  it('parses purchase quantities independently and preserves zero, null and absent values', () => {
    const source = row('current:1:1:1', 'SYN-W1', 'Warehouse', '0')
    source.quantities.poQuantity = '200'
    source.quantities.purchaseQuantity = '200'
    let parsed = parseDomesticRow(source, '$')
    assert.equal(parsed.quantities.poQuantity, '200')
    assert.equal(parsed.quantities.purchaseQuantity, '200')
    assert.equal(parsed.quantities.availableQuantity, '0')
    parsed = parseDomesticRow({ ...source, quantities: { poQuantity: '0', purchaseQuantity: null } }, '$')
    assert.equal(parsed.quantities.poQuantity, '0')
    assert.equal(parsed.quantities.purchaseQuantity, null)
    assert.equal(parseDomesticRow({ ...source, quantities: {} }, '$').quantities.poQuantity, null)
    assert.throws(() => parseDomesticRow({ ...source, quantities: { poQuantity: 'invalid' } }, '$'))
  })

  it('SKU purchase totals keep separate balances and their missing counts', () => {
    const parsed = parseDomesticSkuGroup(group({ totals: {
      poQuantity: { sum: '200', reported: 1, missing: 1 },
      purchaseQuantity: { sum: '200', reported: 2, missing: 0 },
    } }), '$')
    assert.deepEqual(skuTotalOf(parsed, quantityColumn('poQuantity')), { sum: '200', reported: 1, missing: 1 })
    assert.deepEqual(skuTotalOf(parsed, quantityColumn('purchaseQuantity')), { sum: '200', reported: 2, missing: 0 })
    assert.equal(skuTotalOf(parsed, quantityColumn('availableQuantity')), null)
    const missing = parseDomesticSkuGroup(group({ totals: { poQuantity: { sum: null, reported: 0, missing: 2 } } }), '$')
    assert.equal(skuTotalOf(missing, quantityColumn('poQuantity'))?.sum, null)
  })

  it('SKU owners include all matched names without hiding missing owners or duplicating names', () => {
    const g = group()
    assert.deepEqual(skuOwnerNames(g), [null])
    g.warehouses[0].identity.ownerName = 'Owner A'
    assert.deepEqual(skuOwnerNames(g), ['Owner A', null])
    g.warehouses[1].identity.ownerName = 'Owner A'
    assert.deepEqual(skuOwnerNames(g), ['Owner A'])
    g.warehouses[1].identity.ownerName = 'Owner B'
    assert.deepEqual(skuOwnerNames(g), ['Owner A', 'Owner B'])
    assert.deepEqual(skuOwnerNames(group({ warehouses: [], warehouseCount: 0 })), [null])
  })

  it('accepts purchase quantity sorts only when the server declares them', () => {
    for (const field of ['poQuantity', 'purchaseQuantity']) {
      const codec = domesticCodec(50, [field])
      const query = codec.decode({ 't.sort': field, 't.dir': 'desc' })
      assert.deepEqual(domesticBody(query).sort, { field, direction: 'desc' })
      assert.equal(domesticCodec(50, []).decode({ 't.sort': field }).sort, null)
    }
  })

  it('builds exact SKU (null warehouse) and warehouse reconciliation keys, deduplicates them, and summarizes units without cross-unit math', () => {
    const r1 = row('current:1:1:1', 'SYN-W1', 'Warehouse A', '5')
    r1.quantities.poQuantity = '10'
    const r2 = row('current:1:1:2', 'SYN-W2', 'Warehouse B', '0')
    r2.identity.unit = null
    r2.quantities.poQuantity = '0'
    assert.deepEqual(reconciliationKeyOfRow(r1), { sourceAccount: 'SYN-A1', warehouseId: 'SYN-W1', sku: 'SYN-SKU-1' })
    assert.equal(reconciliationKeyOfRow({ ...r1, identity: { ...r1.identity, warehouseId: '  ' } }), null)
    const skuGroup = group({ totals: { availableQuantity: { sum: '5', reported: 1, missing: 0 }, poQuantity: { sum: '10', reported: 1, missing: 0 } } })
    const mixedGroup = group({ groupKey: 'sku:SYN-A1\u001fSYN-SKU-2', sku: 'SYN-SKU-2', unit: null, unitConflict: true })
    assert.deepEqual(reconciliationKeyOfSkuGroup(skuGroup), { sourceAccount: 'SYN-A1', warehouseId: null, sku: 'SYN-SKU-1' })
    assert.equal(reconciliationKeyOfSkuGroup(group({ sku: null })), null)
    assert.deepEqual(
      dedupeReconciliationKeys([reconciliationKeyOfSkuGroup(skuGroup), reconciliationKeyOfSkuGroup(skuGroup), null, reconciliationKeyOfRow(r1)]),
      [{ sourceAccount: 'SYN-A1', warehouseId: null, sku: 'SYN-SKU-1' }, { sourceAccount: 'SYN-A1', warehouseId: 'SYN-W1', sku: 'SYN-SKU-1' }],
    )
    const query = domesticDefaults()
    const byUnit = summarizeDomesticPageByUnit({ view: 'sku', rows: [skuGroup, mixedGroup] }, () => undefined, query)
    assert.equal(byUnit.length, 2)
    assert.equal(byUnit[0]!.kind, 'unit')
    assert.equal(byUnit[0]!.comparable, true)
    assert.equal(byUnit[0]!.scopeSuppressed, false)
    assert.equal(byUnit[0]!.available.sum, '5')
    assert.equal(byUnit[0]!.undelivered.sum, null)
    assert.equal(byUnit[1]!.kind, 'mixed')
    assert.equal(byUnit[1]!.comparable, false)
    assert.equal(byUnit[1]!.available.sum, null)
    const filteredByUnit = summarizeDomesticPageByUnit({ view: 'sku', rows: [skuGroup] }, () => undefined, { ...query, warehouseIds: ['SYN-W1'] })
    assert.equal(filteredByUnit[0]!.scopeSuppressed, true)
    assert.equal(filteredByUnit[0]!.undelivered.sum, null)
    const whByUnit = summarizeDomesticPageByUnit({ view: 'warehouse', rows: [r1, r2] }, () => undefined, query)
    assert.equal(whByUnit.find((b) => b.kind === 'unit')?.available.sum, '5')
    const missingUnit = whByUnit.find((b) => b.kind === 'missing')!
    assert.equal(missingUnit.comparable, false)
    assert.equal(missingUnit.available.sum, null)
    assert.equal(missingUnit.itemCount, 1)
  })
})
