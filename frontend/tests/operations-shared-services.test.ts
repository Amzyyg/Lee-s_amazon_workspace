// Shared MCP services binding check (narrow, offline). SYNTHETIC FIXTURES ONLY: every id, name, key and value below is
// a labelled test value (SYN-*), never production or demo data. No network, browser, provider or Qinglong is used.
import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { ApiError } from '../src/api/http'
import {
  addServiceCredential,
  disableServiceCredential,
  updateServiceCredential,
  deleteServiceCredential,
  fetchCentralRuns,
  fetchCentralUsage,
  parseSharedOptions,
} from '../src/api/sharedServices'
import type { SharedUsageRow } from '../src/types/sharedServices'
import { enOperations } from '../src/i18n/en.operations'
import { zhCNOperations } from '../src/i18n/zh-CN.operations'
import { activityQuery, knownInterfaces, parseActivityQuery, runsQuery, usageQuery } from '../src/views/mcpServices/mcpServicesCodec'
import { addDecimal, groupUsage } from '../src/views/mcpServices/mcpUsageSummary'
import { isOpenRun, runStateLabel, runTone } from '../src/views/operations/operationsFormat'
import { jsonResponse, stubFetch } from './helpers'

const credential = (overrides: Record<string, unknown> = {}) => ({
  credentialId: 'sc_SYN1',
  providerId: 'sellersprite',
  maskedHint: '…SYN1',
  priority: 1,
  state: 'active',
  createdAt: '2026-10-27T14:02:00+08:00',
  updatedAt: '2026-10-27T14:02:00+08:00',
  lastInvalidAt: null,
  ...overrides,
})

const sellerspriteConsumers = [
  { moduleKey: 'marketTraffic', label: 'SYN 市场流量', interfaceId: 'sellersprite:keyword_aba_trend' },
  { moduleKey: 'top100', label: 'SYN Top100', interfaceId: 'sellersprite:asin_list' },
  { moduleKey: 'competitorMonitoring', label: 'SYN 竞品监控', interfaceId: 'sellersprite:asin_detail' },
]

const provider = (
  providerId: string,
  interfaceId: string,
  unit: string,
  credentials: unknown[] = [],
  consumers: unknown[] = [{ moduleKey: 'marketTraffic', label: 'SYN 市场流量', interfaceId }],
) => ({
  providerId,
  name: `SYN ${providerId}`,
  interfaceId,
  unit,
  unitLabel: `SYN ${unit}`,
  countingRule: 'SYN rule',
  state: providerId === 'xydc' ? 'schemaUnconfirmed' : 'documented',
  unavailableReason: providerId === 'xydc' ? 'SYN unconfirmed' : null,
  credentials,
  ring: { providerId, active: credentials.length, invalid: 0, disabled: 0, total: credentials.length },
  consumers,
})

const optionsBody = () => ({
  providers: [
    provider('xydc', 'xydc:get_keyword_aba_trends', 'credits'),
    provider('sellersprite', 'sellersprite:keyword_aba_trend', 'request', [credential()], sellerspriteConsumers),
    provider('sorftime-legacy', 'sorftime-legacy:keyword_trend', 'callConsumption'),
  ],
  modules: [
    { moduleKey: 'marketTraffic', label: 'SYN 市场流量', state: 'implemented', unavailableReason: null },
    { moduleKey: 'top100', label: 'SYN Top100', state: 'implemented', unavailableReason: null },
    { moduleKey: 'competitorMonitoring', label: 'SYN 竞品监控', state: 'implemented', unavailableReason: null },
  ],
  consumers: [
    { moduleKey: 'marketTraffic', label: 'SYN 市场流量', providerId: 'xydc', interfaceId: 'xydc:get_keyword_aba_trends' },
    { moduleKey: 'marketTraffic', label: 'SYN 市场流量', providerId: 'sellersprite', interfaceId: 'sellersprite:keyword_aba_trend' },
    { moduleKey: 'top100', label: 'SYN Top100', providerId: 'sellersprite', interfaceId: 'sellersprite:asin_list' },
    { moduleKey: 'competitorMonitoring', label: 'SYN 竞品监控', providerId: 'sellersprite', interfaceId: 'sellersprite:asin_detail' },
  ],
  projects: [
    { projectId: 'SYN-PA', name: 'SYN A', active: true, sites: [{ siteCode: 'DE', label: 'SYN DE', active: true }, { siteCode: 'FR', label: 'SYN FR', active: false }] },
    { projectId: 'SYN-PB', name: 'SYN B', active: false, sites: [{ siteCode: 'DE', label: 'SYN DE', active: false }] },
  ],
  sites: [{ siteCode: 'DE', label: 'SYN DE' }],
  runStates: ['pending', 'processing', 'completed', 'failed'],
  channels: ['manual', 'schedule'],
  usageLimits: { dailyMaxDays: 92, weeklyMaxWeeks: 26 },
  businessTimeZone: 'Asia/Shanghai',
  businessDate: '2026-10-27',
  asOf: null,
})

const run = (projectId: string, siteCode: string, overrides: Record<string, unknown> = {}) => ({
  runId: `SYN-R-${projectId}-${siteCode}`,
  moduleKey: 'marketTraffic',
  projectId,
  siteCode,
  projectName: `SYN ${projectId}`,
  projectActive: projectId !== 'SYN-PB',
  siteActive: projectId !== 'SYN-PB',
  channel: 'manual',
  providerId: 'sellersprite',
  interfaceId: 'sellersprite:keyword_aba_trend',
  state: 'completed',
  requestedAt: '2026-10-27T09:00:00+08:00',
  startedAt: null,
  finishedAt: null,
  progress: null,
  requestedWeeks: 5,
  resolvedWindow: null,
  errorCode: null,
  errorMessage: null,
  notes: [],
  missingWeeks: [],
  businessTimeZone: 'Asia/Shanghai',
  ...overrides,
})

const usageRow = (overrides: Partial<SharedUsageRow> & Record<string, unknown> = {}) => ({
  periodStart: '2026-10-27',
  periodEnd: '2026-10-27',
  projectId: 'SYN-PA',
  siteCode: 'DE',
  projectName: 'SYN A',
  projectActive: true,
  siteActive: true,
  moduleKey: 'marketTraffic',
  providerId: 'sellersprite',
  interfaceId: 'sellersprite:keyword_aba_trend',
  unit: 'request',
  unitLabel: 'SYN unit',
  chargeState: 'estimated',
  quantity: '2',
  attempts: 2,
  sentRequests: 2,
  failedSends: 0,
  notSentAttempts: 0,
  notes: [],
  ...overrides,
})

let restore: (() => void) | null = null
afterEach(() => {
  restore?.()
  restore = null
})

describe('shared credentials: global ring, write-only, no project or site', () => {
  it('adds a key with providerId + secret only and accepts a masked response only', async () => {
    const stub = stubFetch(() => jsonResponse({ credential: credential({ credentialId: 'sc_SYN2', maskedHint: '…SYN2', priority: 2 }) }))
    restore = stub.restore
    const saved = await addServiceCredential({ providerId: 'sellersprite', secret: 'SYN-SECRET-VALUE', priority: null }, new AbortController().signal)
    assert.equal(stub.calls[0].url, '/api/shared-services/credentials')
    assert.deepEqual(stub.calls[0].body, { providerId: 'sellersprite', secret: 'SYN-SECRET-VALUE' })
    assert.ok(!stub.calls[0].url.includes('SYN-SECRET-VALUE'))
    assert.ok(!('secret' in saved))
    assert.equal(saved.maskedHint, '…SYN2')
    restore()
    restore = stubFetch(() => jsonResponse({ credential: credential({ secret: 'SYN-LEAK' }) })).restore
    await assert.rejects(
      () => addServiceCredential({ providerId: 'sellersprite', secret: 'SYN-SECRET-VALUE', priority: 3 }, new AbortController().signal),
      (error: unknown) => error instanceof ApiError && error.kind === 'invalid',
    )
  })

  it('surfaces 409 duplicateSecret with its server reason and accepts a disable only as disabled', async () => {
    restore = stubFetch(() => jsonResponse({ blockCode: 'duplicateSecret', title: 'duplicateSecret', unavailableReason: 'SYN duplicate' }, 409)).restore
    await assert.rejects(
      () => addServiceCredential({ providerId: 'sellersprite', secret: 'SYN-SECRET-VALUE', priority: null }, new AbortController().signal),
      (error: unknown) => error instanceof ApiError && error.status === 409 && error.code === 'duplicateSecret' && error.reason === 'SYN duplicate',
    )
    restore()
    const stub = stubFetch(() => jsonResponse({ credential: credential({ state: 'disabled' }) }))
    restore = stub.restore
    const disabled = await disableServiceCredential('sc_SYN1', new AbortController().signal)
    assert.equal(stub.calls[0].method, 'POST')
    assert.equal(stub.calls[0].url, '/api/shared-services/credentials/sc_SYN1/disable')
    assert.equal(disabled.state, 'disabled')
  })

  it('replaces a key write-only and deletes it by identity', async () => {
    const stub = stubFetch(() => jsonResponse({ credential: credential({ maskedHint: '…SYN2' }) }))
    restore = stub.restore
    const saved = await updateServiceCredential('sc_SYN1', 'SYN-NEW-SECRET-SYN2', new AbortController().signal)
    assert.equal(stub.calls[0].method, 'PATCH')
    assert.equal(stub.calls[0].url, '/api/shared-services/credentials/sc_SYN1')
    assert.deepEqual(stub.calls[0].body, { secret: 'SYN-NEW-SECRET-SYN2' })
    assert.equal(saved.maskedHint, '…SYN2')
    assert.ok(!('secret' in saved))
    restore()
    const removal = stubFetch(() => jsonResponse({ credentialId: 'sc_SYN1', deleted: true }))
    restore = removal.restore
    assert.equal(await deleteServiceCredential('sc_SYN1', new AbortController().signal), true)
    assert.equal(removal.calls[0].method, 'DELETE')
    assert.equal(removal.calls[0].url, '/api/shared-services/credentials/sc_SYN1')
  })

  it('parses rings per provider, removed projects/sites and implemented consumers only', () => {
    const options = parseSharedOptions(optionsBody())
    assert.deepEqual(options.providers.map((item) => item.ring.active), [0, 1, 0])
    assert.equal(options.projects[1].active, false)
    assert.equal(options.projects[0].sites[1].active, false)
    assert.deepEqual([...new Set(options.consumers.map((item) => item.moduleKey))], ['marketTraffic', 'top100', 'competitorMonitoring'])
    assert.deepEqual(knownInterfaces(options, 'sellersprite'), [
      'sellersprite:keyword_aba_trend',
      'sellersprite:asin_list',
      'sellersprite:asin_detail',
    ])
    assert.equal(options.providers[1].unit, 'request')
    const leaked = optionsBody()
    ;(leaked.providers[1].credentials[0] as Record<string, unknown>).secret = 'SYN-LEAK'
    assert.throws(() => parseSharedOptions(leaked))
  })
})

describe('central runs: exact attribution across projects and sites', () => {
  it('keeps A/DE, A/FR and removed B/DE runs as separate attributed rows, and sends filters as query only', async () => {
    const options = parseSharedOptions(optionsBody())
    const stub = stubFetch(() =>
      jsonResponse({
        runs: [run('SYN-PA', 'DE'), run('SYN-PA', 'FR'), run('SYN-PB', 'DE', { state: 'failed', errorCode: 'TIMEOUT' })],
        limit: 50,
        offset: 0,
        hasMore: false,
        queryEcho: {},
        businessTimeZone: 'Asia/Shanghai',
        businessDate: '2026-10-27',
        asOf: null,
      }),
    )
    restore = stub.restore
    const page = await fetchCentralRuns(runsQuery(parseActivityQuery({}, options).filters, 50), new AbortController().signal)
    assert.deepEqual(page.runs.map((item) => `${item.projectId}/${item.siteCode}`), ['SYN-PA/DE', 'SYN-PA/FR', 'SYN-PB/DE'])
    assert.equal(page.runs[2].projectActive, false)
    assert.ok(stub.calls[0].url.startsWith('/api/shared-services/runs?'))
    assert.ok(!stub.calls[0].url.includes('projectId'))
  })

  it('sends the open filter as one comma list and rejects a row outside the requested project/site/state', async () => {
    const options = parseSharedOptions(optionsBody())
    const { filters } = parseActivityQuery({ projectId: 'SYN-PA', siteCode: 'DE', state: 'open' }, options)
    const query = runsQuery(filters, 50)
    const stub = stubFetch(() =>
      jsonResponse({ runs: [run('SYN-PA', 'FR', { state: 'pending' })], limit: 50, offset: 0, hasMore: false, businessDate: '2026-10-27' }),
    )
    restore = stub.restore
    await assert.rejects(() => fetchCentralRuns(query, new AbortController().signal), (error: unknown) => error instanceof ApiError && error.kind === 'invalid')
    assert.ok(decodeURIComponent(stub.calls[0].url).includes('state=pending,processing'))
    restore()
    restore = stubFetch(() => jsonResponse({ runs: [run('SYN-PA', 'DE', { state: 'completed' })], limit: 50, offset: 0, hasMore: false, businessDate: '2026-10-27' })).restore
    await assert.rejects(() => fetchCentralRuns(query, new AbortController().signal), (error: unknown) => error instanceof ApiError && error.kind === 'invalid')
  })

  it('reports unknown link values instead of substituting them', () => {
    const options = parseSharedOptions(optionsBody())
    const { filters, invalid } = parseActivityQuery({ providerId: 'SYN-NOPE', projectId: 'SYN-PB', siteCode: 'FR', g: 'weekly' }, options)
    assert.equal(filters.providerId, null)
    assert.equal(filters.projectId, 'SYN-PB')
    assert.equal(filters.siteCode, null, 'FR never belonged to SYN-PB')
    assert.deepEqual(invalid, ['providerId=SYN-NOPE', 'siteCode=FR'])
    assert.deepEqual(activityQuery(filters), { projectId: 'SYN-PB', g: 'weekly' })
  })
})

describe('central usage: native units, charge states and unknown quantities', () => {
  it('never adds unlike units, keeps unknown quantities out of sums and keeps projects/sites as separate rows', () => {
    const rows = [
      usageRow({ quantity: '2' }),
      usageRow({ projectId: 'SYN-PA', siteCode: 'FR', siteActive: false, quantity: '1.5' }),
      usageRow({ quantity: null, chargeState: 'unknown' }),
      usageRow({ providerId: 'xydc', interfaceId: 'xydc:get_keyword_aba_trends', unit: 'credits', quantity: '3' }),
      usageRow({ providerId: 'sorftime-legacy', interfaceId: 'sorftime-legacy:keyword_trend', unit: 'callConsumption', chargeState: 'notCharged', quantity: '0', sentRequests: 0, notSentAttempts: 2 }),
    ] as SharedUsageRow[]
    const groups = groupUsage(rows, ['xydc', 'sellersprite', 'sorftime-legacy'])
    assert.deepEqual(groups.map((group) => group.unit), ['credits', 'request', 'callConsumption'])
    const request = groups[1]
    assert.equal(request.rows.length, 3, 'A/DE and A/FR stay separate rows')
    assert.deepEqual(
      request.chips.map((chip) => [chip.chargeState, chip.knownQuantity, chip.unknownRows]),
      [
        ['estimated', '3.5', 0],
        ['unknown', null, 1],
      ],
    )
    assert.equal(groups[2].chips[0].knownQuantity, '0')
    assert.equal(addDecimal('0.1', '0.2'), '0.3')
    assert.equal(addDecimal('12345678901234567', '1'), '12345678901234568')
  })

  it('keeps zero confirmed, unknown and unsent usage as separate charge states', () => {
    const rows = [
      usageRow({ chargeState: 'confirmed', quantity: '0', attempts: 1, sentRequests: 1 }),
      usageRow({ chargeState: 'unknown', quantity: null, attempts: 1, sentRequests: 1, failedSends: 1 }),
      usageRow({ chargeState: 'notCharged', quantity: '0', attempts: 2, sentRequests: 0, notSentAttempts: 2 }),
    ] as SharedUsageRow[]
    const groups = groupUsage(rows, ['xydc', 'sellersprite', 'sorftime-legacy'])
    assert.equal(groups.length, 1)
    assert.equal(groups[0].interfaceId, 'sellersprite:keyword_aba_trend')
    assert.equal(groups[0].unit, 'request')
    assert.deepEqual(
      groups[0].chips.map((chip) => [chip.chargeState, chip.knownQuantity, chip.knownRows, chip.unknownRows]),
      [
        ['confirmed', '0', 1, 0],
        ['unknown', null, 0, 1],
        ['notCharged', '0', 1, 0],
      ],
    )
    assert.deepEqual(
      groups[0].rows.map((row) => [row.chargeState, row.sentRequests, row.notSentAttempts]),
      [
        ['confirmed', 1, 0],
        ['unknown', 1, 0],
        ['notCharged', 0, 2],
      ],
    )
  })

  it('reads the default Asia/Shanghai range and rejects rows of another site', async () => {
    const options = parseSharedOptions(optionsBody())
    const { filters } = parseActivityQuery({ siteCode: 'DE' }, options)
    const query = usageQuery(filters, options.businessDate)
    assert.deepEqual([query.from, query.to], ['2026-10-14', '2026-10-27'])
    restore = stubFetch(() =>
      jsonResponse({ granularity: 'daily', rows: [usageRow({ siteCode: 'FR' })], appliedFrom: query.from, appliedTo: query.to, businessDate: '2026-10-27' }),
    ).restore
    await assert.rejects(() => fetchCentralUsage(query, new AbortController().signal), (error: unknown) => error instanceof ApiError && error.kind === 'invalid')
  })
})

// A user-stopped Top100 run is a real terminal value of ops.refresh_request.state and now appears in the central runs.
describe('central runs and usage: stopped Top100 beside marketTraffic', () => {
  const top100Run = (overrides: Record<string, unknown> = {}) =>
    run('SYN-PA', 'DE', {
      runId: 'SYN-R-T100',
      moduleKey: 'top100',
      providerId: 'sellersprite',
      interfaceId: 'sellersprite:asin_list',
      state: 'stopped',
      errorCode: 'STOPPED_BY_USER',
      ...overrides,
    })

  it('parses one stopped Top100 run beside current and historical marketTraffic runs; the page is not rejected', async () => {
    const options = parseSharedOptions(optionsBody())
    const query = runsQuery(parseActivityQuery({}, options).filters, 50)
    restore = stubFetch(() =>
      jsonResponse({
        runs: [
          run('SYN-PA', 'DE'),
          top100Run(),
          run('SYN-PA', 'FR', { state: 'failed', errorCode: 'TIMEOUT' }),
          run('SYN-PA', 'DE', { runId: 'SYN-R-HIST', interfaceId: 'sellersprite:aba_research_trend' }),
        ],
        limit: 50,
        offset: 0,
        hasMore: false,
        businessDate: '2026-10-27',
      }),
    ).restore
    const page = await fetchCentralRuns(query, new AbortController().signal)
    assert.deepEqual(page.runs.map((item) => [item.moduleKey, item.state]), [
      ['marketTraffic', 'completed'],
      ['top100', 'stopped'],
      ['marketTraffic', 'failed'],
      ['marketTraffic', 'completed'],
    ])
    assert.equal(page.runs[1].interfaceId, 'sellersprite:asin_list')
    assert.equal(page.runs[0].interfaceId, 'sellersprite:keyword_aba_trend', 'marketTraffic keeps its own interface')
    assert.equal(page.runs[3].interfaceId, 'sellersprite:aba_research_trend', 'historical record stays distinct from current activity')
  })

  it('still rejects a state outside the contract, so the whitelist did not become a wildcard', async () => {
    const options = parseSharedOptions(optionsBody())
    const query = runsQuery(parseActivityQuery({}, options).filters, 50)
    restore = stubFetch(() => jsonResponse({ runs: [top100Run({ state: 'cancelled' })], limit: 50, offset: 0, hasMore: false, businessDate: '2026-10-27' })).restore
    await assert.rejects(() => fetchCentralRuns(query, new AbortController().signal), (error: unknown) => error instanceof ApiError && error.kind === 'invalid')
  })

  it('accepts stopped in the options list and the stopped filter; the open filter excludes it', async () => {
    const withStopped = { ...optionsBody(), runStates: ['pending', 'processing', 'completed', 'failed', 'stopped'] }
    const options = parseSharedOptions(withStopped)
    assert.deepEqual(options.runStates, ['pending', 'processing', 'completed', 'failed', 'stopped'])
    // The pre-correction backend list (four states) stays accepted: contracts remain compatible.
    assert.deepEqual(parseSharedOptions(optionsBody()).runStates, ['pending', 'processing', 'completed', 'failed'])

    const { filters, invalid } = parseActivityQuery({ state: 'stopped' }, options)
    assert.equal(filters.state, 'stopped')
    assert.deepEqual(invalid, [])
    assert.deepEqual(activityQuery(filters), { state: 'stopped' })
    assert.deepEqual(runsQuery(filters, 50).states, ['stopped'])

    const stub = stubFetch(() => jsonResponse({ runs: [top100Run()], limit: 50, offset: 0, hasMore: false, businessDate: '2026-10-27' }))
    restore = stub.restore
    const page = await fetchCentralRuns(runsQuery(filters, 50), new AbortController().signal)
    assert.equal(page.runs.length, 1)
    assert.ok(decodeURIComponent(stub.calls[0].url).includes('state=stopped'))

    const open = runsQuery(parseActivityQuery({ state: 'open' }, options).filters, 50)
    assert.deepEqual(open.states, ['pending', 'processing'])
    restore()
    restore = stubFetch(() => jsonResponse({ runs: [top100Run()], limit: 50, offset: 0, hasMore: false, businessDate: '2026-10-27' })).restore
    await assert.rejects(() => fetchCentralRuns(open, new AbortController().signal), (error: unknown) => error instanceof ApiError && error.kind === 'invalid')
  })

  it('labels and tones a stopped run as terminal, in both locale tables', () => {
    assert.equal(runStateLabel('stopped'), '已停止')
    assert.equal(runTone('stopped'), 'warning')
    assert.equal(runTone('failed'), 'danger')
    assert.equal(runTone('completed'), 'success')
    assert.equal(runTone('processing'), 'info')
    assert.equal(runTone('pending'), 'neutral')
    assert.equal(enOperations['ops.runState.stopped'], 'Stopped')
    assert.equal(zhCNOperations['ops.runState.stopped'], '已停止')
    const states = (table: Record<string, string>) => Object.keys(table).filter((key) => key.startsWith('ops.runState.')).sort()
    assert.deepEqual(states(enOperations), states(zhCNOperations))
    // A stopped run is not an open run: no polling, no "in progress" banner.
    assert.equal(isOpenRun({ state: 'stopped' } as never), false)
    assert.equal(isOpenRun({ state: 'processing' } as never), true)
  })

  it('attributes the three V2 interfaces to their modules, filters runs exactly and groups usage lexically with history separate', async () => {
    const options = parseSharedOptions(optionsBody())
    assert.deepEqual(
      options.consumers
        .filter((item) => item.providerId === 'sellersprite')
        .map((item) => [item.moduleKey, item.interfaceId]),
      [
        ['marketTraffic', 'sellersprite:keyword_aba_trend'],
        ['top100', 'sellersprite:asin_list'],
        ['competitorMonitoring', 'sellersprite:asin_detail'],
      ],
    )
    assert.deepEqual(knownInterfaces(options, 'sellersprite'), [
      'sellersprite:keyword_aba_trend',
      'sellersprite:asin_list',
      'sellersprite:asin_detail',
    ])

    const { filters, invalid } = parseActivityQuery(
      { providerId: 'sellersprite', interfaceId: 'sellersprite:asin_list', moduleKey: 'top100', state: 'stopped' },
      options,
    )
    assert.deepEqual(invalid, [])
    assert.equal(filters.interfaceId, 'sellersprite:asin_list')
    const query = runsQuery(filters, 50)
    restore = stubFetch(() => jsonResponse({ runs: [top100Run()], limit: 50, offset: 0, hasMore: false, businessDate: '2026-10-27' })).restore
    assert.equal((await fetchCentralRuns(query, new AbortController().signal)).runs[0].state, 'stopped')
    restore()
    // A marketTraffic row or a historical V1 row answering an asin_list filter is still refused (exact attribution unchanged).
    restore = stubFetch(() => jsonResponse({ runs: [run('SYN-PA', 'DE', { state: 'stopped' })], limit: 50, offset: 0, hasMore: false, businessDate: '2026-10-27' })).restore
    await assert.rejects(() => fetchCentralRuns(query, new AbortController().signal), (error: unknown) => error instanceof ApiError && error.kind === 'invalid')
    restore()
    restore = stubFetch(() => jsonResponse({ runs: [top100Run({ interfaceId: 'sellersprite:product_research' })], limit: 50, offset: 0, hasMore: false, businessDate: '2026-10-27' })).restore
    await assert.rejects(() => fetchCentralRuns(query, new AbortController().signal), (error: unknown) => error instanceof ApiError && error.kind === 'invalid')
    restore()

    // Usage: current V2 interfaces stay separate groups in lexical order; a historical V1 row stays its own record.
    const usageQ = usageQuery(parseActivityQuery({}, options).filters, options.businessDate)
    restore = stubFetch(() =>
      jsonResponse({
        granularity: 'daily',
        rows: [
          usageRow(),
          usageRow({ moduleKey: 'top100', interfaceId: 'sellersprite:asin_list', quantity: '1', chargeState: 'confirmed' }),
          usageRow({ moduleKey: 'competitorMonitoring', interfaceId: 'sellersprite:asin_detail', quantity: '3', chargeState: 'confirmed' }),
          usageRow({ moduleKey: 'marketTraffic', interfaceId: 'sellersprite:aba_research_trend', quantity: '5', chargeState: 'confirmed' }),
        ],
        appliedFrom: usageQ.from,
        appliedTo: usageQ.to,
        businessDate: '2026-10-27',
      }),
    ).restore
    const usage = await fetchCentralUsage(usageQ, new AbortController().signal)
    const groups = groupUsage(usage.rows, ['xydc', 'sellersprite', 'sorftime-legacy'])
    assert.deepEqual(groups.map((group) => group.interfaceId), [
      'sellersprite:aba_research_trend',
      'sellersprite:asin_detail',
      'sellersprite:asin_list',
      'sellersprite:keyword_aba_trend',
    ])
    assert.deepEqual(
      groups.map((group) => group.chips.map((chip) => [chip.chargeState, chip.knownQuantity])),
      [
        [['confirmed', '5']],
        [['confirmed', '3']],
        [['confirmed', '1']],
        [['estimated', '2']],
      ],
    )
  })
})
