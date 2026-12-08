// Top100 table refinement checks (narrow, offline, SYNTHETIC data only): ordering, family folding, sales units + daily
// estimate, two-decimal price, fractional stars and the new product fields of the parser.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parseTop100Product } from '../src/api/top100'
import type { Top100Product } from '../src/types/operations'
import {
  buildDisplayRows,
  childSalesView,
  dailyEstimate,
  formatPrice,
  formatUnits,
  groupFamilies,
  parentSalesView,
  priceTitle,
  ratingFills,
  roundPrice2,
  salesDailyText,
  salesText,
  salesTitle,
  sortByMinorRank,
} from '../src/views/operations/top100/top100Format'

let seq = 0
const p = (overrides: Partial<Top100Product> = {}): Top100Product => {
  seq += 1
  return {
    position: seq,
    rank: null,
    majorCategoryRank: 100,
    minorCategoryRank: 5,
    minorCategoryName: 'SYN minor',
    imageUrl: null,
    asin: `B0SYN${String(seq).padStart(5, '0')}`,
    asinUrl: null,
    brand: null,
    price: '1.00',
    currency: 'GBP',
    rating: '4.5',
    reviewCount: 1,
    listedAt: null,
    listingDays: null,
    fulfillment: null,
    hasAPlus: null,
    hasVideo: null,
    parentAsin: 'B0PARENT01',
    parentMonthlySales: '3000',
    childSales30d: '600',
    ...overrides,
  }
}

describe('top100 table: ordering', () => {
  it('sorts by minor-category rank ascending, null last, ties by position then ASIN, without mutating the input', () => {
    const input = [
      p({ position: 4, minorCategoryRank: null, asin: 'B0SYNNULL1' }),
      p({ position: 3, minorCategoryRank: 7, asin: 'B0SYNSEVEN' }),
      p({ position: 9, minorCategoryRank: 2, asin: 'B0SYNTWOB0' }),
      p({ position: 2, minorCategoryRank: 2, asin: 'B0SYNTWOA0' }),
      p({ position: 2, minorCategoryRank: 2, asin: 'B0SYNTWO00' }),
      p({ position: 1, minorCategoryRank: 0, asin: 'B0SYNZERO0' }),
    ]
    const before = input.map((item) => item.asin)
    const sorted = sortByMinorRank(input)
    assert.deepEqual(sorted.map((item) => item.asin), ['B0SYNZERO0', 'B0SYNTWO00', 'B0SYNTWOA0', 'B0SYNTWOB0', 'B0SYNSEVEN', 'B0SYNNULL1'])
    assert.deepEqual(input.map((item) => item.asin), before, 'input array order is untouched')
    assert.notEqual(sorted, input)
  })
})

describe('top100 table: families', () => {
  it('folds only the SAME valid parent AND SAME non-null rank; the same rank under another parent stays separate', () => {
    const products = sortByMinorRank([
      p({ parentAsin: 'B0PARENT01', minorCategoryRank: 3, position: 1 }),
      p({ parentAsin: 'B0PARENT02', minorCategoryRank: 3, position: 2 }),
      p({ parentAsin: 'B0PARENT01', minorCategoryRank: 3, position: 3 }),
      p({ parentAsin: 'B0PARENT01', minorCategoryRank: 4, position: 4 }),
      p({ parentAsin: null, minorCategoryRank: 3, position: 5 }),
      p({ parentAsin: null, minorCategoryRank: 3, position: 6 }),
      p({ parentAsin: 'B0PARENT01', minorCategoryRank: null, position: 7 }),
      p({ parentAsin: 'B0PARENT01', minorCategoryRank: null, position: 8 }),
      p({ parentAsin: 'b0parent01', minorCategoryRank: 3, position: 9 }),
    ])
    const families = groupFamilies(products)
    const folded = families.filter((family) => family.products.length > 1)
    assert.equal(folded.length, 1)
    assert.equal(folded[0].key, 'B0PARENT01|3')
    assert.deepEqual(folded[0].products.map((item) => item.position), [1, 3])
    assert.equal(families.reduce((sum, family) => sum + family.products.length, 0), products.length, 'no product lost')
    assert.equal(new Set(families.map((family) => family.key)).size, families.length, 'family keys are unique')
  })

  it('collapsed shows one real child; expanded shows header plus every child exactly once', () => {
    const products = sortByMinorRank([p({ position: 2, minorCategoryRank: 3 }), p({ position: 1, minorCategoryRank: 3 }), p({ position: 3, minorCategoryRank: 3 }), p({ position: 4, minorCategoryRank: 9, parentAsin: 'B0PARENT02' })])
    const families = groupFamilies(products)
    const collapsed = buildDisplayRows(families, new Set())
    assert.deepEqual(collapsed.map((row) => row.kind), ['collapsed', 'single'])
    const representative = collapsed[0]
    assert.ok(representative.kind === 'collapsed' && representative.product.position === 1, 'representative is a real child (first in table order)')
    const open = buildDisplayRows(families, new Set(['B0PARENT01|3']))
    assert.deepEqual(open.map((row) => row.kind), ['header', 'child', 'child', 'child', 'single'])
    const shown = open.flatMap((row) => (row.kind === 'child' || row.kind === 'single' ? [row.product.position] : []))
    assert.deepEqual(shown.sort(), [1, 2, 3, 4])
    assert.equal(new Set(open.map((row) => row.key)).size, open.length, 'row keys are unique')
  })
})

describe('top100 table: sales units and daily estimate', () => {
  it('uses the parent figure once per family (never summed) and flags disagreement or gaps instead of inventing a total', () => {
    const same = parentSalesView([p({ parentMonthlySales: '3000' }), p({ parentMonthlySales: '3000' }), p({ parentMonthlySales: '3000' })])
    assert.deepEqual([same.scope, same.state, same.units], ['parent', 'value', '3000'])
    assert.equal(salesText(same), '3,000')
    const conflict = parentSalesView([p({ parentMonthlySales: '3000' }), p({ parentMonthlySales: '3100' })])
    assert.deepEqual([conflict.state, conflict.uncertainReason, conflict.units], ['uncertain', 'conflict', null])
    assert.equal(salesText(conflict), '?')
    assert.equal(salesDailyText(conflict), '?')
    const partial = parentSalesView([p({ parentMonthlySales: '3000' }), p({ parentMonthlySales: null })])
    assert.deepEqual([partial.state, partial.uncertainReason], ['uncertain', 'partial'])
    assert.notEqual(salesTitle(partial), salesTitle(conflict))
    const unknown = parentSalesView([p({ parentMonthlySales: null })])
    assert.equal(unknown.state, 'unknown')
    assert.equal(salesText(unknown), '-')
    assert.equal(salesDailyText(unknown), '-')
  })

  it('child rows use the child 30-day units only; missing stays unknown (no parent fallback); zero is real', () => {
    const child = childSalesView(p({ childSales30d: '600', parentMonthlySales: '3000' }))
    assert.deepEqual([child.scope, child.units], ['child', '600'])
    assert.equal(salesDailyText(child), '20.0')
    const missing = childSalesView(p({ childSales30d: null, parentMonthlySales: '3000' }))
    assert.deepEqual([missing.state, missing.units], ['unknown', null])
    assert.equal(salesText(missing), '-')
    const zero = childSalesView(p({ childSales30d: '0' }))
    assert.equal(salesText(zero), '0')
    assert.equal(salesDailyText(zero), '0.0')
    assert.equal(parentSalesView([p({ parentMonthlySales: '0' })]).units, '0')
  })

  it('rounds the daily estimate (units / 30) half-up to one decimal exactly, also beyond the safe integer range', () => {
    assert.equal(dailyEstimate(null), null)
    assert.equal(dailyEstimate('abc'), null)
    assert.equal(dailyEstimate('0'), '0.0')
    assert.equal(dailyEstimate('1'), '0.0')
    assert.equal(dailyEstimate('2'), '0.1')
    assert.equal(dailyEstimate('44'), '1.5')
    assert.equal(dailyEstimate('47'), '1.6')
    assert.equal(dailyEstimate('30'), '1.0')
    assert.equal(dailyEstimate('3000'), '100.0')
    assert.equal(dailyEstimate('9223372036854775808'), '307,445,734,561,825,860.3')
    assert.equal(formatUnits('123456789012345678901234567890'), '123,456,789,012,345,678,901,234,567,890')
    assert.equal(formatUnits(null), '-')
    assert.equal(formatUnits('1.5'), '-')
  })
})

describe('top100 table: price with exactly two decimals', () => {
  it('rounds half-up on the decimal text, keeps zero and unknown apart, and carries across digits', () => {
    assert.equal(roundPrice2('21.99'), '21.99')
    assert.equal(roundPrice2('21.9'), '21.90')
    assert.equal(roundPrice2('21'), '21.00')
    assert.equal(roundPrice2('21.994'), '21.99')
    assert.equal(roundPrice2('21.995'), '22.00')
    assert.equal(roundPrice2('9.999'), '10.00')
    assert.equal(roundPrice2('0'), '0.00')
    assert.equal(roundPrice2('0.004'), '0.00')
    assert.equal(roundPrice2('0.005'), '0.01')
    assert.equal(roundPrice2('12345678901234567890.125'), '12345678901234567890.13')
    assert.equal(formatPrice('21.9', 'EUR'), '€21.90')
    assert.equal(formatPrice('1234.5', 'GBP'), '£1,234.50')
    assert.equal(formatPrice('0', 'GBP'), '£0.00')
    assert.equal(formatPrice(null, 'GBP'), '-')
    assert.ok(priceTitle('21.995', 'EUR').startsWith('22.00'))
  })
})

describe('top100 table: fractional stars', () => {
  it('fills each of the five stars according to the actual 0..5 value', () => {
    assert.deepEqual(ratingFills('4.3'), [100, 100, 100, 100, 30])
    assert.deepEqual(ratingFills('4.75'), [100, 100, 100, 100, 75])
    assert.deepEqual(ratingFills('0.05'), [5, 0, 0, 0, 0])
    assert.deepEqual(ratingFills('0'), [0, 0, 0, 0, 0])
    assert.deepEqual(ratingFills('5'), [100, 100, 100, 100, 100])
    assert.deepEqual(ratingFills('7'), [100, 100, 100, 100, 100], 'drawing is clamped to five stars')
    assert.equal(ratingFills(null), null)
  })
})

describe('top100 api: new parent and sales fields', () => {
  const base = { position: 1, asin: 'B0SYNTHET1' }
  it('reads the three fields; absent (older backend) and null are unknown', () => {
    const full = parseTop100Product({ ...base, parentAsin: 'B0PARENT01', parentMonthlySales: '9223372036854775808', childSales30d: '0' }, 'SYN')
    assert.deepEqual([full.parentAsin, full.parentMonthlySales, full.childSales30d], ['B0PARENT01', '9223372036854775808', '0'])
    const absent = parseTop100Product(base, 'SYN')
    assert.deepEqual([absent.parentAsin, absent.parentMonthlySales, absent.childSales30d], [null, null, null])
    const nulls = parseTop100Product({ ...base, parentAsin: null, parentMonthlySales: null, childSales30d: null }, 'SYN')
    assert.deepEqual([nulls.parentAsin, nulls.parentMonthlySales, nulls.childSales30d], [null, null, null])
  })

  it('rejects a malformed stated value instead of turning it into a misleading one', () => {
    for (const bad of [{ parentAsin: 'b0parent01' }, { parentAsin: 'SHORT' }, { parentAsin: 7 }, { parentMonthlySales: '12.5' }, { parentMonthlySales: '-1' }, { childSales30d: 30 }, { childSales30d: 'many' }]) {
      assert.throws(() => parseTop100Product({ ...base, ...bad }, 'SYN'), /./)
    }
  })
})
