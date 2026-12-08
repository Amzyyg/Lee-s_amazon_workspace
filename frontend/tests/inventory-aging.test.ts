import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parseCurrentRow } from '../src/api/inventory'
import { parseAgingResponse } from '../src/api/inventoryAging'
import { t } from '../src/i18n'
import { AGING_BUCKET_KEYS, type AgingBucket, type AgingCategory, type AgingMetric, type AgingSummary } from '../src/types/inventoryAging'
import {
  buildBucketRows,
  buildCategoryDonut,
  buildKpis,
  buildQuantityDonut,
  buildValueDonut,
  formatPercent,
  formatWan,
  scaleDecimal,
} from '../src/views/inventoryAging/agingModel'
import { defaultGroupKeys, FBA_COLUMNS, FBA_GROUPS, groupOfColumn, sortFieldOf } from '../src/views/inventory/fbaColumns'

// Synthetic fixtures only: these tests check parsing, exact arithmetic and the complete/partial rules, not real data.
const metric = (value: string | null, missingRows = 0, knownValue = value ?? '0'): AgingMetric => ({ value, knownValue, missingRows })

function bucket(key: AgingBucket['key'], quantity: AgingMetric, value: AgingMetric): AgingBucket {
  return { key, minDays: 0, maxDays: null, quantity, value }
}

function fiveBuckets(overrides: Partial<Record<AgingBucket['key'], { quantity?: AgingMetric; value?: AgingMetric }>> = {}): AgingBucket[] {
  return AGING_BUCKET_KEYS.map((key, index) =>
    bucket(key, overrides[key]?.quantity ?? metric(String((index + 1) * 10)), overrides[key]?.value ?? metric(String((index + 1) * 10000))),
  )
}

const summary = (patch: Partial<AgingSummary> = {}): AgingSummary => ({
  inventoryValue: metric('250000'),
  sellingValue: metric('100000'),
  transitValue: metric('150000'),
  sellingQuantity: metric('200'),
  over90Quantity: metric('90'),
  over180Quantity: metric('50'),
  over90Ratio: '0.45',
  over180Ratio: '0.25',
  over90SkuCount: 4,
  over180SkuCount: 0,
  ...patch,
})

function rawMetric(m: AgingMetric): unknown {
  return { value: m.value, knownValue: m.knownValue, missingRows: m.missingRows }
}

function rawResponse(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const s = summary()
  return {
    queryEcho: { shop: 'AZ01', region: 'UK' },
    currency: 'CNY',
    unit: 'yuan',
    asOf: '2026-11-03T08:00:00Z',
    completeness: 'complete',
    rowCount: 12,
    warnings: [],
    quality: { ageBalanceMismatchRows: 0, missingSkuRows: 0 },
    summary: {
      inventoryValue: rawMetric(s.inventoryValue),
      sellingValue: rawMetric(s.sellingValue),
      transitValue: rawMetric(s.transitValue),
      sellingQuantity: rawMetric(s.sellingQuantity),
      over90Quantity: rawMetric(s.over90Quantity),
      over180Quantity: rawMetric(s.over180Quantity),
      over90Ratio: s.over90Ratio,
      over180Ratio: s.over180Ratio,
      over90SkuCount: s.over90SkuCount,
      over180SkuCount: s.over180SkuCount,
    },
    buckets: fiveBuckets().map((b) => ({ key: b.key, minDays: b.minDays, maxDays: b.maxDays, quantity: rawMetric(b.quantity), value: rawMetric(b.value) })),
    categories: [{ categoryCode: 'C1', categoryName: 'Cat 1', quantity: rawMetric(metric('90')), skuCount: 4 }],
    ...overrides,
  }
}

describe('exact decimal display (RMB W, percent)', () => {
  it('divides yuan by 10,000 with exact half-up rounding and grouping', () => {
    assert.equal(formatWan('123456789.5'), '12,345.68')
    assert.equal(formatWan('0'), '0.00')
    assert.equal(formatWan('99'), '0.01')
    assert.equal(formatWan('-5000'), '-0.50')
    assert.equal(formatWan('10000'), '1.00')
    assert.equal(formatWan('not a number'), null)
  })

  it('shows ratios as unclipped percentages', () => {
    assert.equal(formatPercent('0.123'), '12.3%')
    assert.equal(formatPercent('1.2'), '120.0%')
    assert.equal(formatPercent('0'), '0.0%')
    assert.equal(scaleDecimal('0.005', 0, 2), '0.01')
  })
})

describe('aging response parser', () => {
  const request = { shop: 'AZ01', region: 'UK' } as const

  it('parses the contract shape and keeps partial subtotals apart from totals', () => {
    const raw = rawResponse()
    ;(raw.summary as Record<string, unknown>).inventoryValue = { value: null, knownValue: '1000', missingRows: 2 }
    const parsed = parseAgingResponse(raw, request)
    assert.equal(parsed.summary.inventoryValue.value, null)
    assert.equal(parsed.summary.inventoryValue.knownValue, '1000')
    assert.equal(parsed.summary.inventoryValue.missingRows, 2)
    assert.equal(parsed.buckets.length, 5)
    assert.equal(parsed.categories[0]?.skuCount, 4)
  })

  it('rejects a queryEcho that does not mirror the request, a wrong currency and duplicate buckets', () => {
    assert.throws(() => parseAgingResponse(rawResponse({ queryEcho: { shop: 'all', region: 'UK' } }), request), /queryEcho/)
    assert.throws(() => parseAgingResponse(rawResponse({ currency: 'USD' }), request), /CNY/)
    const dup = rawResponse()
    const buckets = dup.buckets as unknown[]
    dup.buckets = [...buckets, buckets[0]]
    assert.throws(() => parseAgingResponse(dup, request), /unique bucket keys/)
  })
})

describe('FBA current row age quantities', () => {
  const base = (quantities: Record<string, unknown>) => ({ rowKey: 'r1', batchId: 'b1', identity: {}, quantities })

  it('reads the five age quantities and leaves them null for an API without them', () => {
    const withAge = parseCurrentRow(base({ available: '5', age0To30: '1', age31To60: '0', age61To90: '2', age91To180: null, ageOver180: '7' }), '$')
    assert.equal(withAge.quantities.age0To30, '1')
    assert.equal(withAge.quantities.age31To60, '0')
    assert.equal(withAge.quantities.age91To180, null)
    assert.equal(withAge.quantities.ageOver180, '7')
    const old = parseCurrentRow(base({ available: '5' }), '$')
    for (const key of ['age0To30', 'age31To60', 'age61To90', 'age91To180', 'ageOver180'] as const) assert.equal(old.quantities[key], null)
  })

  it('declares the age columns as an Aging group that is on by default, in the current tab only', () => {
    const aging = FBA_COLUMNS.current.filter((column) => groupOfColumn('current', column) === 'aging')
    assert.deepEqual(aging.map((column) => column.key), ['age0To30', 'age31To60', 'age61To90', 'age91To180', 'ageOver180'])
    assert.ok(aging.every((column) => column.kind === 'quantity' && column.source === 'quantities' && sortFieldOf(column) === column.key))
    assert.equal(FBA_GROUPS.current.find((group) => group.key === 'aging')?.defaultOn, true)
    assert.ok(defaultGroupKeys('current').includes('aging'))
    assert.equal(FBA_COLUMNS.daily.some((column) => column.key === 'age0To30'), false)
    assert.equal(FBA_COLUMNS.movements.some((column) => column.key === 'age0To30'), false)
  })
})

describe('KPIs never present a partial subtotal or a missing value as a figure', () => {
  it('shows complete money as RMB W and a real zero count as 0', () => {
    const kpis = buildKpis(summary())
    assert.equal(kpis.length, 7)
    assert.equal(kpis[0]?.text, '25.00')
    assert.equal(kpis[0]?.unit, t('aging.unit.rmbW'))
    assert.equal(kpis[3]?.text, '45.0%')
    assert.equal(kpis[6]?.state, 'ok')
    assert.equal(kpis[6]?.text, '0')
  })

  it('marks an incomplete money figure incomplete with an explicit known-only disclosure', () => {
    const kpis = buildKpis(summary({ inventoryValue: metric(null, 3, '1000000'), over90Ratio: null, over180SkuCount: null }))
    assert.equal(kpis[0]?.state, 'incomplete')
    assert.equal(kpis[0]?.text, null)
    assert.ok(kpis[0]?.detail?.includes('100.00'))
    assert.ok(kpis[0]?.detail?.includes('3'))
    assert.equal(kpis[3]?.state, 'unavailable')
    assert.equal(kpis[3]?.text, null)
    assert.equal(kpis[6]?.state, 'unavailable')
  })

  it('treats a value with missing operand rows as incomplete as well', () => {
    const kpis = buildKpis(summary({ sellingValue: metric('100000', 1, '90000') }))
    assert.equal(kpis[1]?.state, 'incomplete')
  })
})

describe('rings are drawn only for complete distributions', () => {
  it('draws value and quantity rings when all five buckets are known', () => {
    const value = buildValueDonut(fiveBuckets())
    const quantity = buildQuantityDonut(fiveBuckets())
    assert.equal(value.state, 'ok')
    assert.ok(value.option !== null)
    assert.equal(value.totalText, '15.00')
    assert.equal(quantity.state, 'ok')
    assert.equal(quantity.entries.length, 5)
    assert.equal(quantity.entries[4]?.share, '33.3%')
  })

  it('draws no ring and no share for an incomplete bucket', () => {
    const buckets = fiveBuckets({ age91To180: { quantity: metric(null, 2, '30') } })
    const ring = buildQuantityDonut(buckets)
    assert.equal(ring.state, 'partial')
    assert.equal(ring.option, null)
    assert.equal(ring.missing, 1)
    assert.equal(ring.entries[3]?.text, null)
    assert.ok(ring.entries.every((entry) => entry.share === null))
    const rows = buildBucketRows(buckets)
    assert.equal(rows[3]?.quantity.text, null)
    assert.ok(rows.every((row) => row.quantity.share === null))
    assert.equal(rows[0]?.value.share !== null, true)
  })

  it('does not turn a bucket the server did not return into zero', () => {
    const ring = buildQuantityDonut(fiveBuckets().slice(0, 4))
    assert.equal(ring.state, 'partial')
    assert.equal(ring.option, null)
    assert.equal(buildBucketRows(fiveBuckets().slice(0, 4))[4]?.present, false)
  })

  it('needs the >90 total for the category ring and keeps unknown categories separate', () => {
    const categories: AgingCategory[] = [
      { categoryCode: 'A', categoryName: 'Alpha', quantity: metric('60'), skuCount: 3 },
      { categoryCode: null, categoryName: null, quantity: metric('30'), skuCount: null },
    ]
    const ok = buildCategoryDonut(categories, metric('90'))
    assert.equal(ok.state, 'ok')
    assert.equal(ok.entries.length, 2)
    assert.equal(ok.entries[1]?.label, t('aging.category.unknown'))
    assert.equal(buildCategoryDonut(categories, metric(null, 1, '90')).state, 'partial')
    assert.equal(buildCategoryDonut(categories, metric(null, 1, '90')).option, null)
    assert.equal(buildCategoryDonut([], metric('0')).state, 'empty')
    assert.equal(buildCategoryDonut([], metric('5')).state, 'unavailable')
    assert.equal(buildCategoryDonut([], metric(null, 1)).state, 'unavailable')
  })

  it('collapses the smallest categories into one Others segment that keeps the total', () => {
    const categories: AgingCategory[] = Array.from({ length: 9 }, (_, index) => ({
      categoryCode: `C${index}`,
      categoryName: `Category ${index}`,
      quantity: metric(String(10 * (index + 1))),
      skuCount: 1,
    }))
    const ring = buildCategoryDonut(categories, metric('450'))
    assert.equal(ring.state, 'ok')
    assert.equal(ring.entries.length, 8)
    assert.equal(ring.entries[7]?.key, '__others')
    assert.equal(ring.entries[7]?.text, '30')
  })
})
