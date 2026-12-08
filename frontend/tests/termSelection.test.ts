import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import {
  assessSelection,
  buildSimulationRequest,
  simulationInputKey,
  useTermSelectionStore,
  withRowScope,
} from '../src/stores/termSelection'
import type { SelectionItem, SimulationRequest, TermExclusionReason } from '../src/types/advertising'
import { toSelectionItem, termCodec, termDefaults, termScopeKey, toTermScope } from '../src/views/advertising/termCodec'
import type { TermItem } from '../src/types/advertising'
import { buildSelectionText, buildSelectionTsv } from '../src/utils/copyFormats'

const item = (overrides: Partial<SelectionItem> = {}): SelectionItem => ({
  itemKey: 'K1',
  kind: 'targets',
  text: 'synthetic target',
  targetId: 'SYN-T1',
  campaignId: 'SYN-C1',
  adGroupId: 'SYN-G1',
  groupKey: 'SYN-C1:SYN-G1',
  sourceFamily: 'keyword',
  origin: 'manual',
  ...overrides,
})

beforeEach(() => {
  setActivePinia(createPinia())
})

describe('selection across groups and pages (AC-ADV-36/38/40/48)', () => {
  it('keeps selected items while the viewed group or page changes', () => {
    const store = useTermSelectionStore()
    store.setScope('scope-1')
    store.add(item({ itemKey: 'K1', groupKey: 'G1' }))
    store.add(item({ itemKey: 'K2', groupKey: 'G2' }))
    // Changing the viewed group or the page does not call setScope with another key.
    store.setScope('scope-1')
    assert.equal(store.list('targets').length, 2)
    assert.equal(store.groupCount('targets'), 2)
  })

  it('does not add the same item twice and toggles', () => {
    const store = useTermSelectionStore()
    store.add(item())
    store.add(item())
    assert.equal(store.list('targets').length, 1)
    store.toggle(item())
    assert.equal(store.list('targets').length, 0)
    store.toggle(item())
    assert.equal(store.has('targets', 'K1'), true)
  })

  it('warns about items that belong to another group than the viewed one; All groups has no warning', () => {
    const store = useTermSelectionStore()
    store.add(item({ itemKey: 'K1', groupKey: 'G1' }))
    store.add(item({ itemKey: 'K2', groupKey: 'G2' }))
    assert.deepEqual(
      store.otherGroupItems('targets', 'G1').map((entry) => entry.itemKey),
      ['K2'],
    )
    assert.deepEqual(store.otherGroupItems('targets', null), [])
  })

  it('keeps targets and search terms separate so batch simulations are never mixed', () => {
    const store = useTermSelectionStore()
    store.add(item({ itemKey: 'K1', kind: 'targets' }))
    store.add(item({ itemKey: 'S1', kind: 'searchTerms' }))
    assert.equal(store.list('targets').length, 1)
    assert.equal(store.list('searchTerms').length, 1)
    store.clear('targets')
    assert.equal(store.list('targets').length, 0)
    assert.equal(store.list('searchTerms').length, 1)
  })

  it('removes one item and clears all', () => {
    const store = useTermSelectionStore()
    store.add(item({ itemKey: 'K1' }))
    store.add(item({ itemKey: 'K2' }))
    store.remove('targets', 'K1')
    assert.deepEqual(
      store.list('targets').map((entry) => entry.itemKey),
      ['K2'],
    )
    store.clear('targets')
    assert.equal(store.list('targets').length, 0)
  })

  it('clears the selection and flags it when the applied term scope changes', () => {
    const store = useTermSelectionStore()
    store.setScope('scope-1')
    store.add(item())
    store.setScope('scope-2')
    assert.equal(store.list('targets').length, 0)
    assert.equal(store.clearedByScope, true)
    store.dismissClearedNotice()
    assert.equal(store.clearedByScope, false)
  })

  it('does not flag a scope change when nothing was selected', () => {
    const store = useTermSelectionStore()
    store.setScope('scope-1')
    store.setScope('scope-2')
    assert.equal(store.clearedByScope, false)
  })

  it('items without a target id stay selectable and copyable; only target removal needs the id', () => {
    const store = useTermSelectionStore()
    store.setScope('scope-1', 'SYN-M1')
    const noTarget = item({ itemKey: 'K9', targetId: null, text: 'no target' })
    store.add(noTarget)
    assert.equal(store.has('targets', 'K9'), true)
    assert.equal(store.isEligible(noTarget, 'batchTargetRemoval'), false)
    // Search-term removal is identified by market + campaign + ad group + query (Addendum A), not by the id.
    assert.equal(store.isEligible(noTarget, 'batchSearchTermRemoval'), true)
    assert.equal(store.isEligible(noTarget, 'singleSearchTermRemoval'), true)
    assert.equal(store.isEligible(noTarget, 'queryCompare'), true)
    assert.equal(store.isEligible(item(), 'batchTargetRemoval'), true)
    assert.ok(buildSelectionText(store.list('targets')).includes('no target'))
    assert.ok(buildSelectionTsv(store.list('targets')).includes('no target\tK9\t\t'))
  })
})

describe('search-term removal eligibility without a target id (Addendum A)', () => {
  const searchTerm = (overrides: Partial<SelectionItem> = {}): SelectionItem =>
    item({ itemKey: 'S1', kind: 'searchTerms', text: 'synthetic query', targetId: null, marketId: 'SYN-M1', ...overrides })

  it('accepts a search term that has a market, a campaign, an ad group and a query, without a target id', () => {
    const store = useTermSelectionStore()
    const row = searchTerm()
    assert.deepEqual(store.eligibility(row, 'singleSearchTermRemoval'), { eligible: true, reasonCode: null })
    assert.deepEqual(store.eligibility(row, 'batchSearchTermRemoval'), { eligible: true, reasonCode: null })
  })

  it('never accepts such a row for target removal, which stays identified by the target id', () => {
    const store = useTermSelectionStore()
    assert.deepEqual(store.eligibility(searchTerm(), 'batchTargetRemoval'), {
      eligible: false,
      reasonCode: 'missingTargetId',
    })
    assert.deepEqual(store.eligibility(searchTerm({ campaignId: '' }), 'batchTargetRemoval'), {
      eligible: false,
      reasonCode: 'missingCampaign',
    })
  })

  it('reports one reason per missing part of the removal identity', () => {
    const store = useTermSelectionStore()
    store.setScope('scope-1', 'SYN-M1')
    const cases: Array<[Partial<SelectionItem>, TermExclusionReason]> = [
      [{ campaignId: '' }, 'missingCampaign'],
      [{ campaignId: '  ' }, 'missingCampaign'],
      [{ adGroupId: null }, 'missingAdGroup'],
      [{ adGroupId: ' ' }, 'missingAdGroup'],
      [{ text: '   ' }, 'emptyQuery'],
      [{ text: '' }, 'emptyQuery'],
    ]
    for (const [override, reason] of cases) {
      assert.deepEqual(store.eligibility(searchTerm(override), 'batchSearchTermRemoval'), { eligible: false, reasonCode: reason })
    }
  })

  it('falls back to the market of the applied scope when the row states none', () => {
    const store = useTermSelectionStore()
    const row = searchTerm({ marketId: null })
    assert.deepEqual(store.eligibility(row, 'batchSearchTermRemoval'), { eligible: false, reasonCode: 'missingMarket' })
    store.setScope('scope-1', 'SYN-M1')
    assert.deepEqual(store.eligibility(row, 'batchSearchTermRemoval'), { eligible: true, reasonCode: null })
  })

  it('never derives the market from the opaque item key or group key', () => {
    const store = useTermSelectionStore()
    store.setScope('scope-1', null)
    const opaque = searchTerm({
      itemKey: 'SYN-M1|SYN-C1|SYN-G1|synthetic',
      groupKey: 'SYN-M1:SYN-C1:SYN-G1',
      marketId: undefined,
    })
    assert.deepEqual(store.eligibility(opaque, 'batchSearchTermRemoval'), { eligible: false, reasonCode: 'missingMarket' })
  })

  it('stamps a selection item with the market the row source detail states, trimmed, and nothing else', () => {
    const row: TermItem = {
      itemKey: 'S1',
      kind: 'searchTerms',
      text: 'synthetic query',
      origin: 'automatic',
      sourceFamily: 'keyword',
      matchType: null,
      campaignId: 'SYN-C1',
      campaignName: null,
      adGroupId: 'SYN-G1',
      adGroupName: null,
      groupKey: 'SYN-M1:SYN-C1:SYN-G1',
      targetId: null,
      relationToCurrent: 'current',
      metrics: {},
      related: null,
      sourceDetail: { marketId: ' SYN-M1 ' },
    }
    const stamped = withRowScope(toSelectionItem(row), row)
    assert.equal(stamped.marketId, 'SYN-M1')
    assert.deepEqual(Object.keys(stamped).sort(), [
      'adGroupId',
      'campaignId',
      'groupKey',
      'itemKey',
      'kind',
      'marketId',
      'origin',
      'sourceFamily',
      'targetId',
      'text',
    ])
  })

  it('leaves the market unstated when the row source detail has none or a blank value', () => {
    const row: TermItem = {
      itemKey: 'S2',
      kind: 'searchTerms',
      text: 'synthetic query',
      origin: 'automatic',
      sourceFamily: 'keyword',
      matchType: null,
      campaignId: 'SYN-C1',
      campaignName: null,
      adGroupId: 'SYN-G1',
      adGroupName: null,
      groupKey: 'SYN-C1:SYN-G1',
      targetId: null,
      relationToCurrent: 'current',
      metrics: {},
      related: null,
      sourceDetail: { marketId: '   ' },
    }
    assert.equal(withRowScope(toSelectionItem(row), row).marketId, null)
  })
})

describe('target removal stays identified by campaign, ad group, family and target id', () => {
  const scope = { startDate: '2026-01-01', endDate: '2026-01-30', shopIds: ['SYN-S1'], siteIds: ['SYN-T1'] }

  it('refuses a target removal without an ad group or with an unknown source family', () => {
    const store = useTermSelectionStore()
    store.setScope('scope-1', 'SYN-M1')
    assert.deepEqual(store.eligibility(item({ adGroupId: null }), 'batchTargetRemoval'), {
      eligible: false,
      reasonCode: 'missingAdGroup',
    })
    assert.deepEqual(store.eligibility(item({ sourceFamily: 'other' as never }), 'batchTargetRemoval'), {
      eligible: false,
      reasonCode: 'unknownFamily',
    })
    assert.deepEqual(store.eligibility(item({ targetId: null }), 'batchTargetRemoval'), {
      eligible: false,
      reasonCode: 'missingTargetId',
    })
  })

  it('excludes a target row from another market instead of sending it under the applied market', () => {
    const store = useTermSelectionStore()
    store.setScope('scope-1', 'SYN-M1')
    const rows = [item({ itemKey: 'K1', marketId: 'SYN-M1' }), item({ itemKey: 'K2', marketId: 'SYN-M2' })]
    const assessment = assessSelection('SYN-M1', rows, 'batchTargetRemoval')
    assert.equal(assessment.marketId, 'SYN-M1')
    assert.equal(assessment.ambiguous, false)
    assert.deepEqual(assessment.eligible.map((row) => row.itemKey), ['K1'])
    assert.deepEqual(
      assessment.excluded.map((entry) => [entry.item.itemKey, entry.reasonCode]),
      [['K2', 'marketConflict']],
    )
    // A row with no market evidence and no applied scope is not asserted to be safe either.
    const noScope = assessSelection(null, [item({ itemKey: 'K3' })], 'batchTargetRemoval')
    assert.deepEqual(
      noScope.excluded.map((entry) => [entry.item.itemKey, entry.reasonCode]),
      [['K3', 'missingMarket']],
    )
  })

  it('blocks target removal instead of choosing when the selected rows state two markets', () => {
    const rows = [item({ itemKey: 'K1', marketId: 'SYN-M1' }), item({ itemKey: 'K2', marketId: 'SYN-M2' })]
    const assessment = assessSelection(null, rows, 'batchTargetRemoval')
    assert.equal(assessment.marketId, null)
    assert.equal(assessment.ambiguous, true)
    const body = buildSimulationRequest({ simulationType: 'batchTargetRemoval', query: null, scope, campaignId: 'SYN-C1', assessment })
    assert.equal(body.marketId, null)
  })
})

describe('one request market for a search-term removal', () => {
  const scope = { startDate: '2026-01-01', endDate: '2026-01-30', shopIds: ['SYN-S1'], siteIds: ['SYN-T1'] }
  const searchTerm = (overrides: Partial<SelectionItem> = {}): SelectionItem =>
    item({ kind: 'searchTerms', text: 'synthetic query', targetId: null, marketId: 'SYN-M1', ...overrides })

  it('uses a single market stated by the rows when the applied scope has none', () => {
    const rows = [searchTerm({ itemKey: 'S1' }), searchTerm({ itemKey: 'S2' })]
    const assessment = assessSelection(null, rows, 'batchSearchTermRemoval')
    assert.equal(assessment.marketId, 'SYN-M1')
    assert.equal(assessment.ambiguous, false)
    assert.deepEqual(assessment.eligible.map((row) => row.itemKey), ['S1', 'S2'])
    assert.deepEqual(assessment.excluded, [])
  })

  it('excludes a row whose market contradicts the applied market and keeps the agreeing row', () => {
    const rows = [searchTerm({ itemKey: 'S1', marketId: 'SYN-M1' }), searchTerm({ itemKey: 'S2', marketId: 'SYN-M2' })]
    const assessment = assessSelection('SYN-M1', rows, 'batchSearchTermRemoval')
    assert.equal(assessment.marketId, 'SYN-M1')
    assert.equal(assessment.ambiguous, false)
    assert.deepEqual(assessment.eligible.map((row) => row.itemKey), ['S1'])
    assert.deepEqual(
      assessment.excluded.map((entry) => [entry.item.itemKey, entry.reasonCode]),
      [['S2', 'marketConflict']],
    )
  })

  it('blocks instead of choosing when the rows state two markets and the scope has none', () => {
    const rows = [searchTerm({ itemKey: 'S1', marketId: 'SYN-M1' }), searchTerm({ itemKey: 'S2', marketId: 'SYN-M2' })]
    const assessment = assessSelection(null, rows, 'batchSearchTermRemoval')
    assert.equal(assessment.marketId, null)
    assert.equal(assessment.ambiguous, true)
    assert.deepEqual(assessment.eligible.map((row) => row.itemKey), ['S1', 'S2'])
    // No identity is fabricated and no first row is preferred: the payload cannot carry a market.
    const body = buildSimulationRequest({ simulationType: 'batchSearchTermRemoval', query: null, scope, campaignId: null, assessment })
    assert.equal(body.marketId, null)
  })

  it('never sends a row that states another market under the request market', () => {
    const assessment = assessSelection(
      'SYN-M1',
      [searchTerm({ itemKey: 'S1', marketId: 'SYN-M1' }), searchTerm({ itemKey: 'S2', marketId: 'SYN-M2' })],
      'batchSearchTermRemoval',
    )
    const body = buildSimulationRequest({ simulationType: 'batchSearchTermRemoval', query: null, scope, campaignId: 'SYN-C1', assessment })
    assert.equal(body.marketId, 'SYN-M1')
    assert.deepEqual(body.items.map((entry) => entry.itemKey), ['S1'])
    for (const sent of body.items) {
      const row = assessment.eligible.find((entry) => entry.itemKey === sent.itemKey)
      assert.ok(row?.marketId === null || row?.marketId === body.marketId)
    }
  })

  it('treats blank and untrimmed market ids as absent or equal, not as a second market', () => {
    const rows = [searchTerm({ itemKey: 'S1', marketId: ' SYN-M1 ' }), searchTerm({ itemKey: 'S2', marketId: '   ' })]
    const assessment = assessSelection('SYN-M1 ', rows, 'batchSearchTermRemoval')
    assert.equal(assessment.marketId, 'SYN-M1')
    assert.equal(assessment.ambiguous, false)
    // A trimmed row market equals the applied market, so it is not a conflict; a blank row market is no evidence.
    assert.deepEqual(assessment.eligible.map((row) => row.itemKey), ['S1', 'S2'])
    // Without an applied market evidence the blank row has no market of its own.
    const noScope = assessSelection(null, rows, 'batchSearchTermRemoval')
    assert.equal(noScope.marketId, 'SYN-M1')
    assert.deepEqual(
      noScope.excluded.map((entry) => [entry.item.itemKey, entry.reasonCode]),
      [['S2', 'missingMarket']],
    )
  })
})

describe('what-if request payload and stale reset key', () => {
  const scope = { startDate: '2026-01-01', endDate: '2026-01-30', shopIds: ['SYN-S1'], siteIds: ['SYN-T1'] }
  const row = (overrides: Partial<SelectionItem> = {}): SelectionItem =>
    item({ itemKey: 'S1', kind: 'searchTerms', text: 'synthetic query', targetId: null, marketId: 'SYN-M1', ...overrides })
  const keyFor = (
    rows: SelectionItem[],
    market: string | null,
    overrides: { campaignId?: string | null; simulationType?: SimulationRequest['simulationType']; query?: string | null; scope?: typeof scope } = {},
  ): string => {
    const simulationType = overrides.simulationType ?? 'batchSearchTermRemoval'
    const requestScope = overrides.scope ?? scope
    const assessment = assessSelection(market, rows, simulationType)
    return simulationInputKey({
      simulationType,
      query: overrides.query ?? null,
      scope: requestScope,
      campaignId: overrides.campaignId === undefined ? 'SYN-C1' : overrides.campaignId,
      appliedMarket: market,
      assessment,
    })
  }

  it('sends the assessed market and only the eligible rows, without inventing per-row fields', () => {
    const assessment = assessSelection(null, [row()], 'singleSearchTermRemoval')
    const body = buildSimulationRequest({ simulationType: 'singleSearchTermRemoval', query: null, scope, campaignId: ' SYN-C1 ', assessment })
    assert.deepEqual(body, {
      simulationType: 'singleSearchTermRemoval',
      scope: { startDate: '2026-01-01', endDate: '2026-01-30', shopIds: ['SYN-S1'], siteIds: ['SYN-T1'] },
      marketId: 'SYN-M1',
      campaignId: 'SYN-C1',
      query: null,
      items: [
        {
          itemKey: 'S1',
          text: 'synthetic query',
          targetId: null,
          campaignId: 'SYN-C1',
          adGroupId: 'SYN-G1',
          sourceFamily: 'keyword',
        },
      ],
    })
    // The request body has no mutation-capable field and no per-item market.
    assert.deepEqual(Object.keys(body.items[0] ?? {}).sort(), [
      'adGroupId',
      'campaignId',
      'itemKey',
      'sourceFamily',
      'targetId',
      'text',
    ])
  })

  it('resets a held estimate when the market, the campaign or a row identity changes', () => {
    const base = keyFor([row()], 'SYN-M1')
    assert.equal(base, keyFor([row()], 'SYN-M1'))
    const changed = [
      keyFor([row()], 'SYN-M2'),
      keyFor([row()], 'SYN-M1', { campaignId: 'SYN-C2' }),
      keyFor([row({ text: 'other query' })], 'SYN-M1'),
      keyFor([row({ marketId: 'SYN-M2' })], 'SYN-M1'),
      keyFor([row({ adGroupId: 'SYN-G2' })], 'SYN-M1'),
      keyFor([row({ itemKey: 'S9' })], 'SYN-M1'),
      keyFor([row()], 'SYN-M1', { scope: { ...scope, endDate: '2026-01-31' } }),
      keyFor([row()], 'SYN-M1', { simulationType: 'batchTargetRemoval' }),
    ]
    for (const key of changed) assert.notEqual(key, base)
  })

  it('does not reset a held estimate for a change that never reaches the request', () => {
    const base = keyFor([row()], 'SYN-M1')
    assert.equal(keyFor([row({ origin: 'manual' })], 'SYN-M1'), base)
    assert.equal(keyFor([row({ groupKey: 'SYN-C1:SYN-G9' })], 'SYN-M1'), base)
  })

  it('keeps the key stable while the same scope and the same rows are held', () => {
    const rows = [row({ itemKey: 'S1' }), row({ itemKey: 'S2', marketId: null })]
    assert.equal(keyFor(rows, 'SYN-M1'), keyFor([...rows], 'SYN-M1'))
  })
})

describe('selection scope carries the applied market', () => {
  it('records the market with the scope and keeps it when only the group or page changes', () => {
    const store = useTermSelectionStore()
    store.setScope('scope-1', 'SYN-M1')
    assert.equal(store.marketId, 'SYN-M1')
    store.setScope('scope-1', 'SYN-M1')
    assert.equal(store.marketId, 'SYN-M1')
  })

  it('clears the selection when the market changes, because the removal identity changes', () => {
    const store = useTermSelectionStore()
    store.setScope('scope-1', 'SYN-M1')
    store.add(item({ itemKey: 'S1', kind: 'searchTerms', targetId: null }))
    store.setScope('scope-2', 'SYN-M2')
    assert.equal(store.list('searchTerms').length, 0)
    assert.equal(store.clearedByScope, true)
    assert.equal(store.marketId, 'SYN-M2')
  })
})

describe('term scope (AC-ADV-38)', () => {
  it('the scope key ignores group, page, sort and tab but includes dates, shops, sites, market, campaign and keyword', () => {
    const base = termDefaults()
    const key = termScopeKey(base)
    assert.equal(termScopeKey({ ...base, groupKey: 'G1', page: 3, tab: 'searchTerms', sort: null }), key)
    for (const changed of [
      { startDate: '2020-01-01' },
      { endDate: '2020-01-02' },
      { shopIds: ['SYN-S1'] },
      { siteIds: ['SYN-T1'] },
      { marketId: 'SYN-M1' },
      { campaignId: 'SYN-C1' },
      { keywordText: 'syn' },
    ]) {
      assert.notEqual(termScopeKey({ ...base, ...changed }), key, JSON.stringify(changed))
    }
  })

  it('requires a current campaign or a keyword to apply', () => {
    const base = termDefaults()
    assert.ok(termCodec.validate({ ...base }).some((issue) => issue.field === 'campaign'))
    assert.equal(termCodec.validate({ ...base, campaignId: 'SYN-C1', marketId: 'SYN-M1' }).some((issue) => issue.field === 'campaign'), false)
    assert.equal(termCodec.validate({ ...base, keywordText: 'syn' }).some((issue) => issue.field === 'campaign'), false)
  })

  it('applying resets paging and the group', () => {
    const base = { ...termDefaults(), page: 4, groupKey: 'G1' }
    const applied = termCodec.onApply?.(base)
    assert.equal(applied?.page, 1)
    assert.equal(applied?.groupKey, null)
  })

  it('builds the scope sent to the API without paging, group or tab', () => {
    const scope = toTermScope({ ...termDefaults(), campaignId: 'SYN-C1', marketId: 'SYN-M1', page: 5, groupKey: 'G' })
    assert.deepEqual(Object.keys(scope).sort(), ['campaignId', 'endDate', 'keywordText', 'marketId', 'preset', 'shopIds', 'siteIds', 'startDate'])
  })

  it('converts a term row to a selection item that keeps stable ids and family', () => {
    const row: TermItem = {
      itemKey: 'K1',
      kind: 'searchTerms',
      text: 'syn term',
      origin: 'automatic',
      sourceFamily: 'productTarget',
      matchType: null,
      campaignId: 'SYN-C1',
      campaignName: 'Synthetic name',
      adGroupId: null,
      adGroupName: null,
      groupKey: 'SYN-C1:-',
      targetId: null,
      relationToCurrent: 'related',
      metrics: {},
      related: null,
      sourceDetail: {},
    }
    const selection = toSelectionItem(row)
    assert.deepEqual(selection, {
      itemKey: 'K1',
      kind: 'searchTerms',
      text: 'syn term',
      targetId: null,
      campaignId: 'SYN-C1',
      adGroupId: null,
      groupKey: 'SYN-C1:-',
      sourceFamily: 'productTarget',
      origin: 'automatic',
    })
  })
})
