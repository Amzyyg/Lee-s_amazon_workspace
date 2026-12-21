// FBA "亚马逊库存分布" tab: strict adapter (exact pool / echo / snapshot identity, decimal-or-null quantities, truncation
// rule), pure view helpers (own `b.` URL keys, pool pick, snapshot hold-back, movement split), tab + navigation wiring and
// en/zh key parity. Payloads are SYNTHETIC replies shaped like backend/Modules/FbaDistributionContracts.cs. No network,
// no backend call, no quantity rule is tested here (the server owns every number). Passing tests do NOT prove real API
// or data readiness.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { fbdDetailParams, fbdListParams, parseFbdDetail, parseFbdList, parseFbdOptions } from '../src/api/fbaDistribution'
import { NAVIGATION, isNavSubgroup } from '../src/config/navigation'
import { t } from '../src/i18n'
import { enFbaDistribution } from '../src/i18n/en.fbaDistribution'
import { zhCNFbaDistribution } from '../src/i18n/zh-CN.fbaDistribution'
import type { FbdDetailQuery, FbdListQuery, FbdMovementEvidence } from '../src/types/fbaDistribution'
import {
  FBD_FLOW_ORDER,
  acceptListReply,
  countryColumns,
  countryEntry,
  flowKeys,
  hasNewerMovements,
  isZeroText,
  listScopeKey,
  pickScope,
  readFbdUrl,
  shareText,
  shareWidth,
  splitMovements,
  writeFbdUrl,
} from '../src/views/inventory/distribution/fbdModel'

type Json = Record<string, unknown>

// Synthetic dates only (never the real example days).
const DAY = '2030-01-10'
const NEXT = '2030-01-11'

const scope = (over: Json = {}): Json => ({
  sourceAccount: 'acct-a',
  warehouseId: 'wh-eu',
  warehouseName: 'SYN EU',
  reportDate: DAY,
  latestMovementDate: NEXT,
  latestLedgerPublicationDate: DAY,
  latestMovementPublicationDate: NEXT,
  ledgerPublishedAt: '2030-01-11T02:00:00Z',
  movementPublishedAt: '2030-01-12T02:00:00Z',
  snapshotVersion: 'v-1',
  ...over,
})

const identity = (over: Json = {}): Json => ({
  sourceAccount: 'acct-a', warehouseId: 'wh-eu', sku: 'SKU-1', msku: 'MSKU-1', asin: 'B0SYN1', fnsku: 'X0SYN1', sourceMsku: null, ...over,
})

const product = (key: string, over: Json = {}): Json => ({
  key,
  identity: identity(),
  productName: 'SYN product',
  sellable: '12',
  other: '0',
  total: '12',
  countries: [
    { country: 'DE', sellable: '9', other: '0', total: '9', sellableShare: 0.75, ledgerRows: 2, hasMissingQuantities: false },
    { country: null, sellable: null, other: null, total: null, sellableShare: null, ledgerRows: 1, hasMissingQuantities: true },
  ],
  hasMissingQuantities: true,
  ...over,
})

const LIST_Q: FbdListQuery = { sourceAccount: 'acct-a', warehouseId: 'wh-eu', text: 'sku', page: 1, pageSize: 50 }

const list = (over: Json = {}): Json => ({
  scope: scope(),
  queryEcho: { sourceAccount: 'acct-a', warehouseId: 'wh-eu', text: 'sku', page: 1, pageSize: 50 },
  rows: [product('k1'), product('k2')],
  totalRows: 2,
  totals: { sellable: '24', other: null, total: '24', productCount: 2, countryCount: 1 },
  state: 'partial',
  warnings: [],
  generatedAt: '2030-01-12T03:00:00Z',
  ...over,
})

const DETAIL_Q: FbdDetailQuery = { sourceAccount: 'acct-a', warehouseId: 'wh-eu', key: 'k1', snapshotVersion: 'v-1' }

const movement = (rowKey: string, period: 'snapshotDay' | 'afterSnapshot'): Json => ({
  rowKey, reportDate: period === 'snapshotDay' ? DAY : NEXT, period, country: 'DE', disposition: 'SELLABLE', eventType: 'Shipments',
  quantity: '-1', fulfillmentCenter: 'FC1', referenceId: null, reason: null, reconciledQuantity: null, unreconciledQuantity: null,
})

const detail = (over: Json = {}): Json => ({
  scope: scope(),
  queryEcho: { sourceAccount: 'acct-a', warehouseId: 'wh-eu', key: 'k1', snapshotVersion: 'v-1' },
  identity: identity(),
  ledger: [
    {
      rowKey: 'l1', country: 'DE', disposition: 'SELLABLE', startingBalance: '10', endingBalance: '9', netChange: '-1',
      flows: { customerShipments: '-1', receipts: '0', synExtra: null }, inTransitBetweenWarehouses: '3',
    },
  ],
  movements: [movement('m1', 'snapshotDay'), movement('m2', 'afterSnapshot')],
  reconciliation: [
    { country: 'DE', disposition: 'SELLABLE', startingBalance: '10', endingBalance: '9', ledgerNetChange: '-1', movementNetChange: '-1', difference: '0', state: 'matched' },
  ],
  movementCoverage: { startDate: DAY, endDate: NEXT, expectedDays: 2, coveredDays: 2, missingDates: [] },
  totalMovementRows: 2,
  movementsTruncated: false,
  warnings: [],
  generatedAt: '2030-01-12T03:00:00Z',
  ...over,
})

describe('fba distribution adapter (strict contract parse)', () => {
  it('parses options with null dates kept null and rejects a duplicate pool', () => {
    const parsed = parseFbdOptions({ scopes: [scope({ reportDate: null, latestMovementDate: null }), scope({ warehouseId: 'wh-2' })], generatedAt: 'x', warnings: [] })
    assert.equal(parsed.scopes[0]!.reportDate, null)
    assert.equal(parsed.scopes[0]!.latestMovementDate, null)
    assert.throws(() => parseFbdOptions({ scopes: [scope(), scope()], generatedAt: 'x', warnings: [] }))
    const missingKey = scope()
    delete missingKey.warehouseName
    assert.throws(() => parseFbdOptions({ scopes: [missingKey], generatedAt: 'x', warnings: [] }), 'every contract key is required')
  })

  it('accepts a list of the exact requested pool and keeps decimal strings / nulls / ratios unchanged', () => {
    const parsed = parseFbdList(list(), LIST_Q)
    assert.equal(parsed.rows.length, 2)
    assert.equal(parsed.totals.other, null, 'unknown stays null (shown as —)')
    assert.equal(parsed.rows[0]!.other, '0', 'a real zero stays "0"')
    assert.equal(parsed.rows[0]!.countries[0]!.sellableShare, 0.75)
    assert.equal(parsed.rows[0]!.countries[1]!.country, null)
    assert.equal(parsed.rows[0]!.countries[1]!.sellableShare, null)
  })

  it('rejects another pool, another search, another page size and cross-pool products', () => {
    assert.throws(() => parseFbdList(list(), { ...LIST_Q, warehouseId: 'wh-other' }))
    assert.throws(() => parseFbdList(list(), { ...LIST_Q, sourceAccount: 'acct-b' }))
    assert.throws(() => parseFbdList(list(), { ...LIST_Q, text: 'other' }))
    assert.doesNotThrow(() => parseFbdList(list(), { ...LIST_Q, text: '  sku ' }), 'text compared after trim')
    assert.throws(() => parseFbdList(list(), { ...LIST_Q, pageSize: 25 }))
    assert.throws(() => parseFbdList(list({ scope: scope({ warehouseId: 'wh-x' }) }), LIST_Q), 'scope must be the echoed pool')
    assert.throws(() => parseFbdList(list({ rows: [product('k1', { identity: identity({ warehouseId: 'wh-x' }) })], totalRows: 1 }), LIST_Q))
  })

  it('rejects numeric quantities, numeric-string ratios, duplicate keys and impossible counts', () => {
    assert.throws(() => parseFbdList(list({ rows: [product('k1', { sellable: 12 })], totalRows: 1 }), LIST_Q))
    const badShare = product('k1')
    ;(badShare.countries as Json[])[0]!.sellableShare = '0.75'
    assert.throws(() => parseFbdList(list({ rows: [badShare], totalRows: 1 }), LIST_Q))
    assert.throws(() => parseFbdList(list({ rows: [product('k1'), product('k1')] }), LIST_Q))
    assert.throws(() => parseFbdList(list({ totalRows: 1 }), LIST_Q))
    assert.throws(() => parseFbdList(list({ rows: [product('')], totalRows: 1 }), LIST_Q))
    assert.throws(() => parseFbdList(list({ state: 'projected' }), LIST_Q))
  })

  it('accepts a detail only for the exact key and snapshotVersion and enforces the truncation rule', () => {
    const parsed = parseFbdDetail(detail(), DETAIL_Q)
    assert.equal(parsed.ledger[0]!.inTransitBetweenWarehouses, '3')
    assert.equal(parsed.ledger[0]!.flows.synExtra, null)
    assert.throws(() => parseFbdDetail(detail(), { ...DETAIL_Q, key: 'k2' }))
    assert.throws(() => parseFbdDetail(detail(), { ...DETAIL_Q, snapshotVersion: 'v-2' }))
    assert.throws(() => parseFbdDetail(detail({ scope: scope({ snapshotVersion: 'v-2' }) }), DETAIL_Q), 'scope version must match the echo')
    assert.throws(() => parseFbdDetail(detail({ identity: identity({ sourceAccount: 'acct-b' }) }), DETAIL_Q))
    assert.doesNotThrow(() => parseFbdDetail(detail({ totalMovementRows: 500, movementsTruncated: true }), DETAIL_Q))
    assert.throws(() => parseFbdDetail(detail({ totalMovementRows: 500, movementsTruncated: false }), DETAIL_Q))
    assert.throws(() => parseFbdDetail(detail({ totalMovementRows: 2, movementsTruncated: true }), DETAIL_Q))
    assert.throws(() => parseFbdDetail(detail({ totalMovementRows: 1 }), DETAIL_Q))
    const many = Array.from({ length: 201 }, (_, index) => movement(`m${index}`, 'snapshotDay'))
    assert.throws(() => parseFbdDetail(detail({ movements: many, totalMovementRows: 300, movementsTruncated: true }), DETAIL_Q), 'at most 200 rows')
    assert.throws(() => parseFbdDetail(detail({ reconciliation: [{ ...(detail().reconciliation as Json[])[0], state: 'ok' }] }), DETAIL_Q))
  })

  it('sends the opaque key and snapshot version unchanged and trims only the search text', () => {
    assert.deepEqual(fbdListParams({ ...LIST_Q, text: '  sku  ' }), { sourceAccount: 'acct-a', warehouseId: 'wh-eu', text: 'sku', page: 1, pageSize: 50 })
    const q = { ...DETAIL_Q, key: ' k|1 ', snapshotVersion: 'v/1=' }
    assert.deepEqual(fbdDetailParams(q), { sourceAccount: 'acct-a', warehouseId: 'wh-eu', key: ' k|1 ', snapshotVersion: 'v/1=' })
  })
})

describe('fba distribution view helpers', () => {
  it('round-trips its own b. URL keys, omits defaults and keeps the other tabs keys', () => {
    const current = { 'c.text': 'keep', 'd.page': '3', 'b.q': 'old' }
    const out = writeFbdUrl(current, { acct: 'acct-a', wh: 'wh-eu', text: ' abc ', page: 2, pageSize: 100, row: 'k1' })
    assert.deepEqual(out, { 'c.text': 'keep', 'd.page': '3', 'b.acct': 'acct-a', 'b.wh': 'wh-eu', 'b.q': 'abc', 'b.page': '2', 'b.size': '100', 'b.row': 'k1' })
    assert.deepEqual(readFbdUrl(out as never), { acct: 'acct-a', wh: 'wh-eu', text: 'abc', page: 2, pageSize: 100, row: 'k1' })
    const defaults = writeFbdUrl(current, { acct: '', wh: '', text: '', page: 1, pageSize: 50, row: '' })
    assert.deepEqual(defaults, { 'c.text': 'keep', 'd.page': '3' })
    assert.deepEqual(readFbdUrl({ 'b.page': '-1', 'b.size': '33' }), { acct: '', wh: '', text: '', page: 1, pageSize: 50, row: '' })
  })

  it('picks the URL pool exactly, else the first pool, and reports an unknown URL pool', () => {
    const scopes = parseFbdOptions({ scopes: [scope(), scope({ warehouseId: 'wh-2' })], generatedAt: 'x', warnings: [] }).scopes
    assert.equal(pickScope(scopes, 'acct-a', 'wh-2').scope?.warehouseId, 'wh-2')
    assert.deepEqual([pickScope(scopes, '', '').scope?.warehouseId, pickScope(scopes, '', '').missing], ['wh-eu', false])
    assert.deepEqual([pickScope(scopes, 'acct-z', 'wh-2').scope?.warehouseId, pickScope(scopes, 'acct-z', 'wh-2').missing], ['wh-eu', true])
    assert.deepEqual(pickScope([], 'acct-a', 'wh-eu'), { scope: null, missing: true })
  })

  it('holds back another page of the same search on a new snapshot unless explicitly refreshed', () => {
    const key = listScopeKey(LIST_Q)
    assert.equal(listScopeKey({ ...LIST_Q, page: 4 }), key, 'the page is not part of the snapshot key')
    assert.notEqual(listScopeKey({ ...LIST_Q, text: 'other' }), key)
    assert.equal(acceptListReply(null, { key, version: 'v-2' }, false), true)
    assert.equal(acceptListReply({ key, version: 'v-1' }, { key, version: 'v-1' }, false), true)
    assert.equal(acceptListReply({ key, version: 'v-1' }, { key, version: 'v-2' }, false), false)
    assert.equal(acceptListReply({ key, version: 'v-1' }, { key, version: 'v-2' }, true), true)
    assert.equal(acceptListReply({ key, version: 'v-1' }, { key: listScopeKey({ ...LIST_Q, text: 'x' }), version: 'v-2' }, false), true)
  })

  it('formats only server values: null shares stay hidden, zero is recognised, newer movements need both dates', () => {
    assert.equal(shareText(null), null)
    assert.equal(shareText(0.755), '75.5%')
    assert.equal(shareWidth(null), '0%')
    assert.equal(shareWidth(1.4), '100%')
    assert.equal(isZeroText('0'), true)
    assert.equal(isZeroText('0.000'), true)
    assert.equal(isZeroText('0.5'), false)
    assert.equal(hasNewerMovements({ reportDate: DAY, latestMovementDate: NEXT }), true)
    assert.equal(hasNewerMovements({ reportDate: DAY, latestMovementDate: DAY }), false)
    assert.equal(hasNewerMovements({ reportDate: null, latestMovementDate: NEXT }), false)
    assert.equal(hasNewerMovements({ reportDate: DAY, latestMovementDate: null }), false)
  })

  it('splits same-day and after-snapshot movement rows and orders flows with unknown keys last', () => {
    const rows = parseFbdDetail(detail(), DETAIL_Q).movements as FbdMovementEvidence[]
    const split = splitMovements(rows)
    assert.deepEqual(split.snapshotDay.map((row) => row.rowKey), ['m1'])
    assert.deepEqual(split.afterSnapshot.map((row) => row.rowKey), ['m2'])
    assert.deepEqual(flowKeys({ synExtra: null, customerShipments: '-1', receipts: '0' }), ['receipts', 'customerShipments', 'synExtra'])
  })

  it('lays countries out as stable columns: DE/FR/IT/ES first, other present codes next, unspecified last; absent stays absent', () => {
    const entry = (country: string | null, sellable: string | null) => ({ country, sellable, other: null, total: sellable, sellableShare: null, ledgerRows: 1, hasMissingQuantities: false })
    const rows = [{ countries: [entry('UK', '0'), entry('DE', '5'), entry(null, null)] }, { countries: [entry('PL', '2')] }]
    assert.deepEqual(countryColumns([]), ['DE', 'FR', 'IT', 'ES'])
    assert.deepEqual(countryColumns(rows), ['DE', 'FR', 'IT', 'ES', 'PL', 'UK', null])
    assert.equal(countryEntry(rows[0]!, 'DE')?.sellable, '5')
    assert.equal(countryEntry(rows[0]!, 'UK')?.sellable, '0', 'a published zero is kept')
    assert.equal(countryEntry(rows[0]!, null)?.sellable, null, 'a published null stays null')
    assert.equal(countryEntry(rows[1]!, 'DE'), null, 'no server entry -> no value is made up')
  })
})

describe('fba distribution wiring', () => {
  const src = (path: string): string => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

  it('adds the distribution tab to the existing FBA route without touching the three ledger modes', () => {
    const view = src('views/inventory/FbaInventoryView.vue')
    assert.ok(view.includes("[...FBA_MODES, 'distribution']"))
    assert.ok(view.includes("distribution: 'fbd.tab'"))
    assert.ok(view.includes('<FbaDistributionPanel v-if="mode === \'distribution\'" />'))
    assert.ok(src('router/index.ts').includes("path: '/inventory/fba/:mode?'"), '/inventory/fba/distribution resolves via the existing route')
    assert.equal(t('fbd.tab'), '亚马逊库存分布')
  })

  it('uses only the distribution endpoints and no hardcoded example dates', () => {
    const files = ['api/fbaDistribution.ts', 'views/inventory/distribution/FbaDistributionPanel.vue', 'views/inventory/distribution/FbdDetailDrawer.vue', 'views/inventory/distribution/fbdModel.ts']
    for (const file of files) {
      const text = src(file)
      assert.ok(!/\/inventory\/fba\/(rows|options|current|daily|movements)/.test(text), `${file}: no three-mode FBA endpoint`)
      assert.ok(!/\b20\d\d-\d\d-\d\d\b/.test(text), `${file}: no hardcoded date`)
      assert.ok(!/api107|107/.test(text), `${file}: no current-stock fill`)
    }
    assert.ok(src('api/fbaDistribution.ts').includes("const BASE = '/inventory/fba/distribution'"))
  })

  it('keeps goals in their own Goal management group and inventory nested under Operations', () => {
    const keys = NAVIGATION.map((group) => group.labelKey)
    assert.deepEqual(keys, ['nav.group.overview', 'nav.group.operations', 'nav.group.goals', 'nav.group.catalog', 'nav.group.tools', 'nav.group.settings'])
    const goals = NAVIGATION[2]!
    assert.deepEqual(goals.entries.map((entry) => (isNavSubgroup(entry) ? null : entry.routeName)), ['performance-goals'])
    const inventory = NAVIGATION[1]!.entries.filter(isNavSubgroup).find((group) => group.labelKey === 'nav.group.inventory')!
    assert.equal(inventory.labelKey, 'nav.group.inventory')
    assert.deepEqual(inventory.items.map((item) => item.routeName), ['domestic-inventory', 'fba-inventory', 'inventory-aging', 'fba-transit'])
    assert.ok(src('router/index.ts').includes("path: '/goals/performance'"))
    assert.equal(t('nav.group.goals'), '目标管理')
    assert.equal(t('nav.performanceGoals'), '业绩管理')
  })

  it('keeps en / zh-CN keys in parity, every flow and state labelled, and honest wording for other stock', () => {
    assert.deepEqual(Object.keys(zhCNFbaDistribution).sort(), Object.keys(enFbaDistribution).sort())
    for (const key of FBD_FLOW_ORDER) assert.ok(`fbd.flow.${key}` in enFbaDistribution, key)
    for (const key of ['complete', 'partial', 'empty', 'unavailable']) assert.ok(`fbd.state.${key}` in enFbaDistribution, key)
    for (const key of ['matched', 'difference', 'insufficient']) assert.ok(`fbd.recon.state.${key}` in enFbaDistribution, key)
    assert.ok(!Object.values(zhCNFbaDistribution).some((text) => text.includes('不可售') && !text.includes('不保证')), 'other is never called unsellable')
    assert.ok(zhCNFbaDistribution['fbd.movements.afterSnapshot'].includes('未计入确认库存'))
    assert.ok(zhCNFbaDistribution['fbd.scope.newerNotIncluded'].includes('未计入确认库存'))
  })

  it('declares every distribution message key it uses', () => {
    const used = new Set<string>()
    for (const file of ['views/inventory/distribution/FbaDistributionPanel.vue', 'views/inventory/distribution/FbdDetailDrawer.vue']) {
      for (const match of src(file).matchAll(/'(fbd\.[A-Za-z0-9_.]+)'/g)) used.add(match[1]!)
    }
    for (const key of used) assert.ok(key in enFbaDistribution, key)
    assert.ok(used.size > 50)
  })
})
