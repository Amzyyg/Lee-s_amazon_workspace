import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { campaignCodec, campaignDefaults, scopeKey, toListRequest, toScope } from '../src/views/advertising/campaignCodec'

type Url = Record<string, string | string[]>

function toUrl(encoded: Record<string, unknown>): Url {
  const url: Url = {}
  for (const [key, value] of Object.entries(encoded)) {
    if (value !== undefined) url[key] = value as string | string[]
  }
  return url
}

describe('campaign query codec (AC-ADV-02/03/05, DESIGN_APPROVAL 1.2)', () => {
  const custom = () => ({
    ...campaignDefaults(),
    preset: 'custom' as const,
    startDate: '2026-01-01',
    endDate: '2026-01-31',
  })

  it('round-trips every applied filter through the URL', () => {
    const q = {
      ...custom(),
      adType: 'SP' as const,
      campaignState: 'paused' as const,
      targetingMode: 'automatic' as const,
      shopIds: ['SYN-S1'],
      siteIds: ['SYN-T1', 'SYN-T2'],
      campaignText: 'syn text',
      portfolioIds: ['SYN-P1'],
      asinText: 'SYN-ASIN',
      skuText: 'SYN-SKU',
      displayCurrency: 'CNY' as const,
      comparisonEnabled: true,
      sort: { field: 'acos' as const, direction: 'asc' as const },
      page: 2,
      pageSize: 100,
      view: 'classified' as const,
    }
    const decoded = campaignCodec.decode(toUrl(campaignCodec.encode(q) as Record<string, unknown>))
    assert.deepEqual(decoded, q)
  })

  it('always writes the dates so a shared URL pins the exact scope', () => {
    const url = toUrl(campaignCodec.encode(custom()) as Record<string, unknown>)
    assert.equal(url.from, '2026-01-01')
    assert.equal(url.to, '2026-01-31')
  })

  it('falls back to defaults for unknown enum values and invalid page sizes', () => {
    const decoded = campaignCodec.decode({ type: 'XX', state: 'zzz', targeting: 'q', size: '7', page: '-1', view: 'grid', sort: 'nope' })
    assert.equal(decoded.adType, 'all')
    assert.equal(decoded.campaignState, 'enabled')
    assert.equal(decoded.targetingMode, 'all')
    assert.equal(decoded.pageSize, 50)
    assert.equal(decoded.page, 1)
    assert.equal(decoded.view, 'flat')
  })

  it('keeps graph-local metric selection and retired IDs out of the data query', () => {
    const decoded = campaignCodec.decode({ metrics: ['cost', 'cost', 'bogus', 'clicks,adSales'], campaigns: ['old'], owners: ['old'] })
    assert.equal('metrics' in decoded, false)
    assert.deepEqual(decoded.campaignIds, [])
    assert.deepEqual(decoded.ownerIds, [])
    assert.equal('metrics' in toScope(decoded), false)
  })

  it('validates the date range before apply', () => {
    assert.ok(campaignCodec.validate({ ...custom(), startDate: '2026-02-01', endDate: '2026-01-01' }).length > 0)
    assert.ok(campaignCodec.validate({ ...custom(), startDate: '', endDate: '' }).length > 0)
    assert.equal(campaignCodec.validate(custom()).length, 0)
  })

  it('apply resets to page 1', () => {
    assert.equal(campaignCodec.onApply?.({ ...custom(), page: 9 }).page, 1)
  })

  it('the list request equals the scope plus sort and paging, and the scope key ignores view, sort and paging', () => {
    const q = custom()
    const request = toListRequest(q)
    assert.deepEqual({ ...request, sort: undefined, page: undefined, pageSize: undefined }, { ...toScope(q), sort: undefined, page: undefined, pageSize: undefined })
    assert.equal(scopeKey({ ...q, page: 5, view: 'classified', sort: null }), scopeKey(q))
    assert.notEqual(scopeKey({ ...q, comparisonEnabled: true }), scopeKey(q))
  })

  it('preserves exact applied filters and multiple selections in the request scope', () => {
    const scope = toScope({ ...custom(), shopIds: ['A', 'B'], siteIds: ['DE', 'FR'], campaignText: 'syn' })
    assert.equal(scope.startDate, '2026-01-01')
    assert.equal(scope.endDate, '2026-01-31')
    assert.equal(scope.campaignText, 'syn')
    assert.deepEqual(scope.shopIds, ['A', 'B'])
    assert.deepEqual(scope.siteIds, ['DE', 'FR'])
  })
})
