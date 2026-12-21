import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { SALES_METRIC_KEYS, fetchSales, parseSalesOptions, parseSalesResponse, salesSourceId } from '../src/api/sales'
import { ApiError } from '../src/api/http'
import { MAX_TERMS, matchesSalesLocalFilter, parseTerms, salesCodec, salesDefaults, salesScopeChips } from '../src/views/sales/salesCodec'
import { formatShopSite } from '../src/utils/format'
import type { SalesQuery } from '../src/types/sales'
import { jsonResponse, listBody, missing, present, stubFetch } from './helpers'
import { parseOptionSet } from '../src/api/validate'
import { SALES_METRICS, SALES_METRIC_GROUPS } from '../src/config/metrics'
import { t } from '../src/i18n'
import { orderCategories } from '../src/views/sales/salesCategories'
import { salesColumnGroups, salesMetricLabelKey } from '../src/views/sales/salesDisplay'
import { formatPoints, salesChangeLine } from '../src/views/sales/salesComparison'

const salesSources = import.meta.glob(['../src/views/sales/*.vue', '../src/views/sales/*.css'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>

let restore: (() => void) | null = null
afterEach(() => {
  restore?.()
  restore = null
})

function query(overrides: Partial<SalesQuery> = {}): SalesQuery {
  return { ...salesDefaults(), startDate: '2026-01-01', endDate: '2026-01-31', preset: 'custom', ...overrides }
}

const row = (sourceId: string, metrics: Record<string, unknown> = {}) => ({
  identity: { sourceId, shopId: 'SYN-S1', siteId: 'SYN-T1', marketId: null, asin: 'SYN-ASIN', sku: null, owner: null, currency: 'USD' },
  metrics,
  comparison: null,
})

function body(q: SalesQuery, sourceId: string, rows: unknown[], extra: Record<string, unknown> = {}): Record<string, unknown> {
  return listBody(rows, q, { source: sourceId, totals: [], ...extra })
}

describe('sales sources are never merged or relabeled (AC-SAL-13)', () => {
  it('maps source keys to the two distinct source ids', () => {
    assert.equal(salesSourceId('salesAnalysis'), 'salesAnalysis/page')
    assert.equal(salesSourceId('productAnalyzeMultiIndex'), 'productAnalyzeMultiIndex/page')
  })

  it('requests each source through its own endpoint', async () => {
    const stub = stubFetch((call) => {
      const q = (call.body ?? {}) as SalesQuery
      return jsonResponse(body(q, salesSourceId(q.source), []))
    })
    restore = stub.restore
    await fetchSales(query({ source: 'salesAnalysis' }), new AbortController().signal)
    await fetchSales(query({ source: 'productAnalyzeMultiIndex' }), new AbortController().signal)
    assert.ok(stub.calls[0]?.url.endsWith('/sales/salesAnalysis/query'))
    assert.ok(stub.calls[1]?.url.endsWith('/sales/productAnalyzeMultiIndex/query'))
  })

  it('rejects a response whose envelope names the other source', () => {
    const q = query({ source: 'salesAnalysis' })
    assert.throws(() => parseSalesResponse(body(q, 'productAnalyzeMultiIndex/page', []), q), /source/)
  })

  it('rejects a response with a row from the other source (no silent merge)', () => {
    const q = query({ source: 'salesAnalysis' })
    const mixed = body(q, 'salesAnalysis/page', [row('salesAnalysis/page'), row('productAnalyzeMultiIndex/page')])
    assert.throws(() => parseSalesResponse(mixed, q), /identity\.sourceId/)
  })

  it('rejects coverage metadata that belongs to the other source', () => {
    const q = query({ source: 'productAnalyzeMultiIndex' })
    const wrong = body(q, 'productAnalyzeMultiIndex/page', [], {
      sourceCoverage: { sourceId: 'salesAnalysis/page', fieldsAvailable: [], fieldsMissing: [], datesCovered: null, asOf: null },
    })
    assert.throws(() => parseSalesResponse(wrong, q), /sourceCoverage/)
  })

  it('carries source coverage with missing-field reasons (AC-SAL-14)', () => {
    const q = query({ source: 'productAnalyzeMultiIndex' })
    const parsed = parseSalesResponse(
      body(q, 'productAnalyzeMultiIndex/page', [], {
        sourceCoverage: {
          sourceId: 'productAnalyzeMultiIndex/page',
          fieldsAvailable: ['sales'],
          fieldsMissing: [{ field: 'returns', reason: 'not provided by this source' }],
          datesCovered: null,
          asOf: '2026-01-31T00:00:00Z',
        },
      }),
      q,
    )
    assert.deepEqual(parsed.sourceCoverage?.fieldsMissing, [{ field: 'returns', reason: 'not provided by this source' }])
  })
})

describe('sales metrics keep value states (AC-SAL-06..12)', () => {
  it('keeps negative organic orders signed and unknown returns as unknown (not zero)', () => {
    const q = query()
    const parsed = parseSalesResponse(
      body(q, 'salesAnalysis/page', [
        row('salesAnalysis/page', {
          organicOrders: present('-3'),
          returns: { value: null, state: 'unknown' },
          returnRate: { value: null, state: 'unknown' },
          netProfit: present('12.00'),
        }),
      ]),
      q,
    )
    const metrics = parsed.rows[0]?.metrics
    assert.equal(metrics?.organicOrders?.value, '-3')
    assert.equal(metrics?.returns?.state, 'unknown')
    assert.equal(metrics?.returns?.value, null)
  })

  it('keeps organic orders null when ad orders or orders are missing (server rule) as missing', () => {
    const q = query()
    const parsed = parseSalesResponse(body(q, 'salesAnalysis/page', [row('salesAnalysis/page', { organicOrders: missing() })]), q)
    assert.equal(parsed.rows[0]?.metrics.organicOrders?.state, 'missing')
  })

  it('totals per currency are kept separate from rows (AC-SAL-04)', () => {
    const q = query()
    const parsed = parseSalesResponse(
      body(q, 'salesAnalysis/page', [], {
        totals: [
          { currency: 'USD', metrics: { sales: present('100.00') }, comparison: null },
          { currency: 'EUR', metrics: { sales: present('50.00') }, comparison: null },
        ],
        count: 4095,
      }),
      q,
    )
    assert.equal(parsed.totals?.length, 2)
    assert.equal(parsed.count, 4095)
    assert.equal(parsed.rows.length, 0)
  })

  it('an unavailable sales backend is an explicit unavailable error', async () => {
    const stub = stubFetch(() => jsonResponse({ unavailableReason: 'sales views are not built yet' }, 503))
    restore = stub.restore
    try {
      await fetchSales(query(), new AbortController().signal)
      assert.fail('expected failure')
    } catch (caught) {
      assert.ok(caught instanceof ApiError)
      assert.equal(caught.kind, 'unavailable')
      assert.equal(caught.reason, 'sales views are not built yet')
    }
  })
})

describe('sales query codec (AC-SAL-01/02)', () => {
  it('splits multiline ASIN/SKU input into trimmed unique terms', () => {
    assert.deepEqual(parseTerms(' SYN-A \r\n\nSYN-B\nSYN-A\n  '), ['SYN-A', 'SYN-B'])
    assert.deepEqual(parseTerms(''), [])
  })

  it('validates term count, date order, and requires explicit include-today for ranges reaching today', () => {
    const tooMany = Array.from({ length: MAX_TERMS + 1 }, (_, index) => `T${index}`)
    assert.ok(salesCodec.validate(query({ asinSkuTerms: tooMany })).some((issue) => issue.field === 'terms'))
    assert.ok(salesCodec.validate(query({ startDate: '2026-02-01', endDate: '2026-01-01' })).length > 0)
    const today = new Date()
    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
    const reachesToday = query({ startDate: '2026-01-01', endDate: iso, includeToday: false })
    assert.ok(salesCodec.validate(reachesToday).some((issue) => issue.messageKey === 'validation.todayNotIncluded'))
    assert.equal(salesCodec.validate({ ...reachesToday, includeToday: true }).some((issue) => issue.messageKey === 'validation.todayNotIncluded'), false)
  })

  it('round-trips the applied query through the URL encoding', () => {
    const q = query({
      source: 'productAnalyzeMultiIndex',
      siteIds: ['SYN-T1'],
      shopIds: ['SYN-S1', 'SYN-S2'],
      asinSkuTerms: ['SYN-A', 'SYN-B'],
      includeToday: true,
      comparisonEnabled: true,
      page: 3,
      pageSize: 100,
      sort: { field: 'netProfit', direction: 'asc' },
    })
    const encoded = salesCodec.encode(q) as Record<string, unknown>
    const url: Record<string, string | string[]> = {}
    for (const [key, value] of Object.entries(encoded)) {
      if (value !== undefined) url[key] = value as string | string[]
    }
    const decoded = salesCodec.decode(url)
    assert.equal(decoded.source, 'productAnalyzeMultiIndex')
    assert.deepEqual(decoded.shopIds, ['SYN-S1', 'SYN-S2'])
    assert.deepEqual(decoded.asinSkuTerms, ['SYN-A', 'SYN-B'])
    assert.equal(decoded.includeToday, true)
    assert.equal(decoded.comparisonEnabled, true)
    assert.equal(decoded.page, 3)
    assert.equal(decoded.pageSize, 100)
    assert.deepEqual(decoded.sort, { field: 'netProfit', direction: 'asc' })
    assert.equal(decoded.startDate, '2026-01-01')
  })

  it('scope chips name the source and the include-today choice', () => {
    const chips = salesScopeChips(query({ source: 'salesAnalysis', includeToday: true }))
    assert.ok(chips.some((chip) => chip.value.length > 0))
    assert.equal(chips.length, 3)
  })
})

/** A server build that predates termField / categoryIds / displayCurrency: its queryEcho simply lacks them. */
function legacyEcho(q: SalesQuery): Record<string, unknown> {
  const { termField: _t, categoryIds: _c, displayCurrency: _d, ...rest } = q
  return rest
}

describe('sales ASIN|SKU, category and currency request fields', () => {
  it('defaults: ASIN match, no category, CNY display', () => {
    const d = salesDefaults()
    assert.equal(d.termField, 'asin')
    assert.deepEqual(d.categoryIds, [])
    assert.equal(d.displayCurrency, 'CNY')
  })

  it('splits terms on lines and commas', () => {
    assert.deepEqual(parseTerms('A1, B2;C3\nA1\t D4 '), ['A1', 'B2', 'C3', 'D4'])
  })

  it('sends the new fields in the request body and round-trips them through the URL', async () => {
    const q = query({ termField: 'sku', categoryIds: ['SYN-CAT1'], displayCurrency: 'EUR', asinSkuTerms: ['SYN-A'] })
    const stub = stubFetch((call) => jsonResponse(body(call.body as SalesQuery, 'salesAnalysis/page', [])))
    restore = stub.restore
    await fetchSales(q, new AbortController().signal)
    const sent = stub.calls[0]?.body as SalesQuery
    assert.equal(sent.termField, 'sku')
    assert.deepEqual(sent.categoryIds, ['SYN-CAT1'])
    assert.equal(sent.displayCurrency, 'EUR')

    const encoded = salesCodec.encode(q) as Record<string, unknown>
    const url: Record<string, string | string[]> = {}
    for (const [key, value] of Object.entries(encoded)) if (value !== undefined) url[key] = value as string | string[]
    const decoded = salesCodec.decode(url)
    assert.equal(decoded.termField, 'sku')
    assert.deepEqual(decoded.categoryIds, ['SYN-CAT1'])
    assert.equal(decoded.displayCurrency, 'EUR')
  })

  it('reports non-default fields a legacy server did not echo as unconfirmed (never as applied)', () => {
    const q = query({ termField: 'sku', categoryIds: ['SYN-CAT1'] })
    const parsed = parseSalesResponse(listBody([], legacyEcho(q), { source: 'salesAnalysis/page', totals: [] }), q)
    assert.deepEqual([...parsed.unconfirmed].sort(), ['categoryIds', 'termField'])
    const plain = parseSalesResponse(listBody([], legacyEcho(query()), { source: 'salesAnalysis/page', totals: [] }), query())
    assert.deepEqual(plain.unconfirmed, [])
  })

  it('rejects an echo that contradicts the request', () => {
    const q = query({ termField: 'sku' })
    assert.throws(() => parseSalesResponse(listBody([], { ...q, termField: 'asin' }, { source: 'salesAnalysis/page', totals: [] }), q), /termField/)
  })

  it('accepts a conversion only when every row and totals line carries the converted currency', () => {
    const q = query({ displayCurrency: 'CNY' })
    const conversion = { requested: 'CNY', applied: 'CNY', rateAsOf: null, rateSource: 'SYN', unavailableReason: null }
    const cny = { ...row('salesAnalysis/page'), identity: { ...row('salesAnalysis/page').identity, currency: 'CNY' } }
    const ok = parseSalesResponse(body(q, 'salesAnalysis/page', [cny], { conversion, totals: [{ currency: 'CNY', metrics: {}, comparison: null }] }), q)
    assert.equal(ok.conversion?.applied, 'CNY')
    // label-only conversion: claims CNY but rows are still USD
    assert.throws(() => parseSalesResponse(body(q, 'salesAnalysis/page', [row('salesAnalysis/page')], { conversion }), q), /currency/)
    // totals still in two currencies
    assert.throws(
      () => parseSalesResponse(body(q, 'salesAnalysis/page', [cny], { conversion, totals: [{ currency: 'USD', metrics: {}, comparison: null }] }), q),
      /totals/,
    )
    // a different currency than requested
    assert.throws(() => parseSalesResponse(body(q, 'salesAnalysis/page', [], { conversion: { ...conversion, applied: 'EUR' } }), q), /conversion/)
  })

  it('keeps original currencies when the server declines the conversion', () => {
    const q = query({ displayCurrency: 'CNY' })
    const declined = { requested: 'CNY', applied: 'original', rateAsOf: null, rateSource: null, unavailableReason: 'rates not loaded' }
    const parsed = parseSalesResponse(body(q, 'salesAnalysis/page', [row('salesAnalysis/page')], { conversion: declined }), q)
    assert.equal(parsed.conversion?.applied, 'original')
    assert.equal(parsed.rows[0]?.identity.currency, 'USD')
  })
})

describe('shop / site label', () => {
  it('shows AZ01EU:IT once instead of repeating the shop', () => {
    assert.equal(formatShopSite('SYN01EU', 'SYN01EU:IT'), 'SYN01EU:IT')
    assert.equal(formatShopSite('SYN01EU', 'IT'), 'SYN01EU:IT')
    assert.equal(formatShopSite('SYN01EU', null), 'SYN01EU')
    assert.equal(formatShopSite(null, 'SYN01EU:IT'), 'SYN01EU:IT')
    assert.equal(formatShopSite(null, null), null)
  })
})

// ---------------------------------------------------------------------------------------------------------------------
// Sales UI adjustments: category hierarchy metadata, thumbnail field, display configuration (offline, synthetic data).
// ---------------------------------------------------------------------------------------------------------------------
const set = (options: unknown[]) => ({ state: 'available', options, unavailableReason: null })
const cat = (id: string, label: string, parentId?: string | null) => ({ id, label, source: 'SYN', ...(parentId === undefined ? {} : { parentId }) })
const optionsBody = (categories: unknown) => ({ sites: set([]), shops: set([]), owners: set([]), categories, conversion: null, asOf: null })

describe('sales category options keep real hierarchy metadata (sales-local parser)', () => {
  it('retains parentId, keeps id/label/source, and treats a missing/blank parentId as unparented', () => {
    const parsed = parseSalesOptions(
      optionsBody(set([cat('Root', 'Root', null), cat('Child', 'Child', 'Root'), cat('Old', 'Old'), cat('Blank', 'Blank', '  ')])),
    )
    assert.deepEqual(
      parsed.categories.options.map((o) => [o.id, o.label, o.source, o.parentId]),
      [['Root', 'Root', 'SYN', null], ['Child', 'Child', 'SYN', 'Root'], ['Old', 'Old', 'SYN', null], ['Blank', 'Blank', 'SYN', null]],
    )
  })

  it('keeps an absent category set honestly unavailable and leaves the global option parser unchanged', () => {
    assert.equal(parseSalesOptions(optionsBody(undefined)).categories.state, 'unavailable')
    assert.deepEqual(parseOptionSet(set([cat('A', 'A', 'B')]), '$').options, [{ id: 'A', label: 'A', source: 'SYN' }])
  })

  it('orders first, second and deeper levels from parentId only', () => {
    const rows = orderCategories(
      parseSalesOptions(
        optionsBody(set([cat('C2', 'Shoes', 'C1'), cat('C1', 'Apparel', null), cat('C3', 'Boots', 'C2'), cat('C4', 'Toys', null), cat('C5', 'Hats', 'C1')])),
      ).categories.options,
    )
    assert.deepEqual(rows.map((r) => [r.option.id, r.level]), [['C1', 0], ['C2', 1], ['C3', 2], ['C5', 1], ['C4', 0]])
    assert.deepEqual(rows[2]?.path, ['Apparel', 'Shoes', 'Boots'])
    assert.equal(rows[0]?.hasChildren, true)
    assert.equal(rows[4]?.hasChildren, false)
  })

  it('never invents levels: unknown parent, self parent and label text stay level 0; cycles keep every option', () => {
    const flat = orderCategories(parseSalesOptions(optionsBody(set([cat('A', 'Parent > Child'), cat('B', 'B', 'Missing'), cat('C', 'C', 'C')]))).categories.options)
    assert.deepEqual(flat.map((r) => r.level), [0, 0, 0])
    const cycle = orderCategories(parseSalesOptions(optionsBody(set([cat('X', 'X', 'Y'), cat('Y', 'Y', 'X')]))).categories.options)
    assert.deepEqual(cycle.map((r) => r.option.id).sort(), ['X', 'Y'])
  })
})

describe('sales row thumbnail field', () => {
  const q = query()
  it('retains the top-level imageUrl and keeps it null when absent, blank or only inside identity', () => {
    const url = 'https://img.invalid/a.jpg'
    const parsed = parseSalesResponse(
      body(q, 'salesAnalysis/page', [
        { ...row('salesAnalysis/page'), imageUrl: url },
        row('salesAnalysis/page'),
        { ...row('salesAnalysis/page'), imageUrl: '  ' },
        { ...row('salesAnalysis/page'), identity: { ...row('salesAnalysis/page').identity, imageUrl: url } },
      ]),
      q,
    )
    assert.deepEqual(parsed.rows.map((r) => r.imageUrl), [url, null, null, null])
  })
})

describe('sales display configuration', () => {
  it('hides only the gross sales column (and keeps it in the data contract and shared metrics)', () => {
    const groups = salesColumnGroups(SALES_METRIC_GROUPS.map((group) => group.key))
    const keys = groups.flatMap((group) => group.defs.map((def) => def.key))
    assert.equal(keys.includes('sales'), false)
    assert.ok(['actualSales', 'units', 'netProfit', 'orders', 'adOrders', 'organicOrders', 'returnRate'].every((key) => keys.includes(key as never)))
    assert.equal(groups.find((group) => group.key === 'sales')?.defs.length, 2)
    assert.ok(SALES_METRICS.some((def) => def.key === 'sales'))
    assert.ok(SALES_METRIC_KEYS.includes('sales'))
  })

  it('uses concise Orders-group labels only on the sales table', () => {
    const label = (key: string) => t(salesMetricLabelKey(SALES_METRICS.find((def) => def.key === key)!))
    assert.deepEqual(['orders', 'adOrders', 'organicOrders'].map(label), ['\u603b\u8ba2\u5355', '\u5e7f\u544a', '\u81ea\u7136'])
    assert.equal(label('netProfit'), t('metric.netProfit'))
    assert.notEqual(t('metric.adOrders'), '\u5e7f\u544a')
  })

  it('has the requested sales-only captions', () => {
    assert.equal(t('sales.query'), '\u67e5\u8be2')
    assert.equal(t('sales.filter.compare'), '\u5bf9\u6bd4')
    assert.equal(t('sales.source.salesAnalysis'), '\u9500\u552e\u8868\u73b0')
    assert.equal(t('sales.source.productAnalyzeMultiIndex'), '\u4ea7\u54c1\u8868\u73b0')
    assert.notEqual(t('filter.compare'), t('sales.filter.compare'))
  })
})

describe('sales presentation sources (template / style intent)', () => {
  const view = salesSources['../src/views/sales/SalesView.vue'] ?? ''
  const table = salesSources['../src/views/sales/SalesTable.vue'] ?? ''
  const bar = salesSources['../src/views/sales/SalesFilterBar.vue'] ?? ''
  const cell = salesSources['../src/views/sales/SalesMetricCell.vue'] ?? ''
  const css = salesSources['../src/views/sales/sales.css'] ?? ''

  it('source tabs show only the localized names', () => {
    assert.ok(view.includes('{{ sourceLabels[source.key] }}'))
    assert.equal(/sourceId|sl-source/.test(view), false)
    assert.equal(/sl-source/.test(css), false)
  })

  it('filter bar uses the Query caption always, the sales Compare caption, and no forced 100% action row', () => {
    assert.ok(bar.includes("t('sales.query')") && bar.includes("t('sales.filter.compare')"))
    assert.equal(/query\.apply|query\.rerun|'filter\.compare'/.test(bar), false)
    assert.equal(/flex:\s*1 1 100%/.test(css), false)
  })

  it('table: Site heading, no currency column, no help marks, thumbnail before the ASIN from row.imageUrl only', () => {
    assert.ok(table.includes("t('filter.site')"))
    assert.equal(/campaign\.currency|sales\.col\.shopSite|sl-help|el-tooltip/.test(table), false)
    assert.ok(table.includes('const IDENTITY_COLUMNS = 4'))
    assert.ok(table.indexOf('class="sl-thumb"') > 0 && table.indexOf('class="sl-thumb"') < table.indexOf('class="sl-asin"'))
    assert.ok(table.includes('row.imageUrl'))
    assert.ok(table.includes('diagLink(row)') && table.includes('<CopyButton') && table.includes('<IdText'))
    assert.ok(/class="sl-totcap"[^]*line\.currency/.test(table))
  })

  it('all sales cells are centered (no right/left alignment left in the sales styles or metric cell)', () => {
    assert.equal(/text-align:\s*(right|left)/.test(css), false)
    assert.equal(/flex-end/.test(cell), false)
    assert.ok(/\.sl-table \.sl-num \{[^}]*text-align:\s*center/.test(css))
    assert.ok(/\.sl-thumb \{[^}]*width:\s*20px[^}]*object-fit:\s*contain/.test(css))
  })
})

describe('sales compact comparison line (one change representation)', () => {
  const cmp = (over: Record<string, unknown> = {}) => ({ current: '120', previous: '100', baselineState: 'present', absoluteChange: '20', relativeChange: '0.2', ...over }) as never

  it('ordinary metrics show the served relative change; rate metrics show percentage points of the served absolute change', () => {
    assert.deepEqual(salesChangeLine(cmp(), 'currency', 'higherIsBetter'), { kind: 'relative', value: '+20.00%', direction: 1, tone: 'good' })
    assert.deepEqual(salesChangeLine(cmp({ absoluteChange: '-3', relativeChange: '-0.03' }), 'integer', 'lowerIsBetter'), { kind: 'relative', value: '-3.00%', direction: -1, tone: 'good' })
    const rate = salesChangeLine(cmp({ current: '0.12', previous: '0.1', absoluteChange: '0.0125', relativeChange: '0.125' }), 'percent', 'lowerIsBetter')
    assert.deepEqual(rate, { kind: 'points', value: '+1.25', direction: 1, tone: 'bad' })
    assert.equal(formatPoints('-0.005'), '-0.50')
    assert.equal(formatPoints('0'), '0.00')
  })

  it('keeps notProvided / missing baseline / unavailable / zero baseline distinct, with no infinite growth and no null -> 0', () => {
    assert.equal(salesChangeLine(null, 'currency', 'higherIsBetter').kind, 'notProvided')
    assert.equal(salesChangeLine(undefined, 'currency', 'higherIsBetter').kind, 'notProvided')
    const missingBaseline = salesChangeLine(cmp({ previous: null, baselineState: 'missing', absoluteChange: null, relativeChange: null }), 'currency', 'higherIsBetter')
    assert.deepEqual(missingBaseline, { kind: 'noBaseline', value: null, direction: null, tone: 'neutral' })
    assert.equal(salesChangeLine(cmp({ absoluteChange: null, relativeChange: null }), 'currency', 'higherIsBetter').kind, 'unavailable')
    const fromZero = salesChangeLine(cmp({ previous: '0', baselineState: 'zero', absoluteChange: '120', relativeChange: null }), 'currency', 'higherIsBetter')
    assert.equal(fromZero.kind, 'fromZero')
    assert.equal(fromZero.value, null, 'a zero baseline never shows a relative figure')
    assert.equal(salesChangeLine(cmp({ relativeChange: null }), 'currency', 'neutral').kind, 'relativeNa')
    const rateFromZero = salesChangeLine(cmp({ previous: '0', baselineState: 'zero', absoluteChange: '0.05', relativeChange: null }), 'percent', 'higherIsBetter')
    assert.deepEqual(rateFromZero, { kind: 'points', value: '+5.00', direction: 1, tone: 'good' })
    assert.equal(salesChangeLine(cmp({ absoluteChange: '0', relativeChange: '0' }), 'currency', 'higherIsBetter').tone, 'neutral')
  })

  it('the cell shows one change line and keeps the previous value and the full shared delta in accessible details', () => {
    const cell = salesSources['../src/views/sales/SalesMetricCell.vue'] ?? ''
    assert.ok(cell.includes('salesChangeLine('))
    assert.ok(cell.includes('<ComparisonDelta :cmp="comparison" :format="def.format" :polarity="def.polarity" />'), 'full delta, not compact')
    assert.ok(cell.includes("t('ads.cell.previous')"))
    for (const hook of ['@mouseenter="onEnter"', '@mouseleave="onLeave"', '@click="onClick"', '@keydown.esc="onEscape"', ':aria-expanded="open"', 'virtual-triggering', "'pointerdown'"]) assert.ok(cell.includes(hook), hook)
    assert.equal(/smc__sub|smc__prev/.test(cell), false, 'no standing previous-value sub-line')
  })
})

describe('sales local refinement (ASIN / SKU / owner inputs)', () => {
  const row = (identity: Record<string, unknown>) =>
    ({
      identity: { sourceId: 's', shopId: 'S', siteId: 'T', marketId: null, asin: null, sku: null, owner: null, currency: 'USD', ...identity },
      imageUrl: null,
      metrics: {},
      comparison: null,
    }) as never

  it('keeps a row only when every non-empty input matches (case-insensitive contains)', () => {
    const rows = [row({ asin: 'B0AAA', sku: 'SK-A1', owner: 'Alice' }), row({ asin: 'B0AAB', sku: 'SK-B2', owner: 'Bob' })]
    const keep = (asin: string, sku: string, owner: string) => rows.filter((r) => matchesSalesLocalFilter(r, { asin, sku, owner })).length
    assert.equal(keep('', '', ''), 2)
    assert.equal(keep('b0aaa', '', ''), 1)
    assert.equal(keep('', 'a1', 'alice'), 1)
    assert.equal(keep('b0aaa', '', 'Bob'), 0)
    assert.equal(keep('B0AA', 'sk-a', ''), 1)
  })

  it('splits multiple terms per field: any term matches, and AND with another field still holds', () => {
    const rows = [
      row({ asin: 'B0AAA', sku: 'SK-A1', owner: 'Alice' }),
      row({ asin: 'B0BBB', sku: 'SK-B2', owner: 'Bob' }),
      row({ asin: 'B0CCC', sku: 'SK-B2', owner: 'Bob' }),
    ]
    const keep = (asin: string, sku: string, owner: string) => rows.filter((r) => matchesSalesLocalFilter(r, { asin, sku, owner })).length
    assert.equal(keep('B0AAA, B0BBB', '', ''), 2)
    assert.equal(keep('B0AAA\nB0BBB', '', ''), 2)
    assert.equal(keep('B0AAA, B0BBB', 'sk-b2', ''), 1)
    assert.equal(keep('B0AAA, B0CCC', 'SK-B1', ''), 0)
  })
})
