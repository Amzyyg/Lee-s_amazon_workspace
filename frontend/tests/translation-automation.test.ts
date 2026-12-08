import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { toApiError } from '../src/api/http'
import { syncModelSettings } from '../src/api/modelSettings'
import {
  fetchTranslationAutomation,
  isAsinOnlyTerm,
  isTranslationAutomationUnavailable,
  parseTranslationAutomation,
  parseTranslationAutomationRunResult,
  runTranslationAutomation,
  translatableTermTexts,
} from '../src/api/translations'
import type { TargetReportRow } from '../src/types/adsWorkflow'
import ReportTable from '../src/views/advertising/detail/ReportTable.vue'
import { jsonResponse, stubFetch } from './helpers'

let cleanup: (() => void) | null = null
afterEach(() => { cleanup?.(); cleanup = null })
const signal = () => new AbortController().signal

const channel = () => ({ channel: 'Synthetic', model: 'synthetic-model', translated: 3, failed: 0, errorCode: null })
const run = (overrides: Record<string, unknown> = {}) => ({
  startedAt: '2026-01-02T03:04:05Z', finishedAt: '2026-01-02T03:09:05Z', status: 'completed',
  translated: 3, failed: 0, channels: [channel()], ...overrides,
})
const automation = (overrides: Record<string, unknown> = {}) => ({
  enabled: true,
  intervalMinutes: 10,
  sync: { state: 'synced', desiredRevision: 'rev-2', appliedRevision: 'rev-2', lastSyncedAt: '2026-01-02T03:00:00Z', errorCode: null },
  counts: { total: 25040, cached: 41, pending: 24999, failed: 0, excluded: 3292 },
  lastRun: run(),
  schedule: { configured: true, enabled: true, cron: '*/10 * * * *', reason: null },
  ...overrides,
})

describe('translation automation contract', () => {
  it('parses the status shape and never retains unexpected secret fields', () => {
    const parsed = parseTranslationAutomation({
      ...automation(),
      secret: 'SYN-SECRET',
      sync: { ...automation().sync, apiKey: 'SYN-SECRET' },
      counts: { ...automation().counts, key: 'SYN-SECRET' },
      lastRun: run({ channels: [{ ...channel(), token: 'SYN-SECRET' }] }),
    }, 'automation')
    assert.deepEqual(parsed.counts, { total: 25040, cached: 41, pending: 24999, failed: 0, excluded: 3292 })
    assert.equal(parsed.sync.state, 'synced')
    assert.equal(parsed.lastRun?.channels.length, 1)
    assert.equal(parsed.schedule.cron, '*/10 * * * *')
    assert.equal(JSON.stringify(parsed).includes('SYN-SECRET'), false)
  })

  it('reports running vs completed truthfully and rejects impossible counters', () => {
    const running = parseTranslationAutomation(automation({ lastRun: run({ status: 'running', finishedAt: null }) }), 'automation')
    assert.equal(running.lastRun?.status, 'running')
    assert.equal(running.lastRun?.finishedAt, null)
    assert.throws(() => parseTranslationAutomation(automation({ lastRun: run({ status: 'running' }) }), 'automation'))
    assert.throws(() => parseTranslationAutomation(automation({ lastRun: run({ status: 'paused' }) }), 'automation'))
    assert.throws(() => parseTranslationAutomation(automation({ counts: { ...automation().counts, pending: -1 } }), 'automation'))
    assert.throws(() => parseTranslationAutomation(automation({ sync: { ...automation().sync, state: 'unknown' } }), 'automation'))
    assert.throws(() => parseTranslationAutomation(automation({ intervalMinutes: 0 }), 'automation'))
    assert.equal(parseTranslationAutomation(automation({ lastRun: null }), 'automation').lastRun, null)
  })

  it('treats a missing endpoint (404) or missing storage (503) as unavailable, never as zero counts', async () => {
    for (const [status, kind] of [[404, 'http'], [503, 'unavailable']] as const) {
      const stub = stubFetch(() => jsonResponse({ code: 'SYN_UNAVAILABLE', reason: 'synthetic storage missing' }, status))
      cleanup = stub.restore
      const error = await fetchTranslationAutomation(signal()).then(() => null, caught => toApiError(caught))
      assert.notEqual(error, null)
      assert.equal(error?.status, status)
      assert.equal(error?.kind, kind)
      assert.equal(isTranslationAutomationUnavailable(error!), true)
      assert.equal(stub.calls[0]?.url, '/api/translations/automation')
      assert.equal(stub.calls[0]?.method, 'GET')
      stub.restore()
      cleanup = null
    }
  })

  it('syncs keys only through the dedicated endpoint and rejects a false 200', async () => {
    const stub = stubFetch(() => jsonResponse({ synced: true, sync: automation().sync, accessToken: 'SYN-SECRET' }))
    cleanup = stub.restore
    const result = await syncModelSettings(signal())
    assert.equal(stub.calls[0]?.url, '/api/model-settings/sync')
    assert.equal(stub.calls[0]?.method, 'POST')
    assert.deepEqual(stub.calls[0]?.body, {})
    assert.equal(result.synced, true)
    assert.equal(JSON.stringify(result).includes('SYN-SECRET'), false)
    stub.restore()
    const falseStub = stubFetch(() => jsonResponse({ synced: false, sync: automation().sync }))
    cleanup = falseStub.restore
    const rejection = await syncModelSettings(signal()).then(() => null, caught => toApiError(caught))
    assert.equal(rejection?.kind, 'invalid')
  })

  it('accepts a manual run dispatch once and never treats accepted as fully translated', async () => {
    const stub = stubFetch(() => jsonResponse({ accepted: true, alreadyRunning: false, requestId: 'req-1' }))
    cleanup = stub.restore
    const result = await runTranslationAutomation(signal())
    assert.equal(stub.calls[0]?.url, '/api/translations/automation/run')
    assert.deepEqual(stub.calls[0]?.body, {})
    assert.equal(result.accepted, true)
    assert.equal(result.alreadyRunning, false)
    assert.equal(stub.calls.length, 1)
    stub.restore()
    const busyStub = stubFetch(() => jsonResponse({ accepted: false, alreadyRunning: true, requestId: null }))
    cleanup = busyStub.restore
    const busy = await runTranslationAutomation(signal())
    assert.equal(busy.accepted, false)
    assert.equal(busy.alreadyRunning, true)
    assert.throws(() => parseTranslationAutomationRunResult({ accepted: false, alreadyRunning: false, requestId: null }, 'run'))
    busyStub.restore()
    const lostStub = stubFetch(() => { throw new TypeError('synthetic lost response') })
    cleanup = lostStub.restore
    const lost = await runTranslationAutomation(signal()).then(() => null, caught => toApiError(caught))
    assert.equal(lost?.kind, 'network')
    assert.equal(lostStub.calls.length, 1, 'an unknown dispatch outcome is not resent automatically')
  })
})

describe('keyword translation stays cache-only and skips ASIN-only text', () => {
  it('trims exact identities, drops blanks and ASIN-only terms without normalization', () => {
    assert.deepEqual(translatableTermTexts([' B012345678 ', 'b0abcdefgh', 'Wireless earbuds', 'B0 ring', null, '', 'wireless earbuds']),
      ['Wireless earbuds', 'B0 ring', 'wireless earbuds'])
    assert.equal(isAsinOnlyTerm('B0ABCDEFGH'), true)
    assert.equal(isAsinOnlyTerm('B0ABCDEFGHI'), false)
    assert.equal(isAsinOnlyTerm('B0 ring'), false)
  })

  it('looks up keyword texts only, skips product targets and ASIN-only text, and keeps selection markup', async () => {
    const stub = stubFetch(call => {
      const texts = (call.body as { texts: string[] }).texts
      return jsonResponse({
        targetLanguage: 'zh-CN',
        items: texts.map(text => ({ text, translation: `译文:${text}`, status: 'cached', errorCode: null })),
      })
    })
    cleanup = stub.restore
    const html = await render(true)
    assert.equal(stub.calls.length, 1)
    assert.equal(stub.calls[0]?.url, '/api/translations/lookup')
    assert.deepEqual(stub.calls[0]?.body, { texts: ['Wireless earbuds'] })
    // The held rows (originals and selection) are only displayed, never rewritten.
    assert.ok(html.includes('Wireless earbuds'))
    assert.ok(html.includes('is-picked'))
    assert.equal(html.includes('译文:'), false, 'an open page never shows an uncached translation as if it were cached')
  })

  it('requests nothing while the held result is stale, without dropping the rows or the selection', async () => {
    const stub = stubFetch(() => jsonResponse({ targetLanguage: 'zh-CN', items: [] }))
    cleanup = stub.restore
    const html = await render(false)
    assert.equal(stub.calls.length, 0)
    assert.ok(html.includes('Wireless earbuds'))
    assert.ok(html.includes('is-picked'))
  })
})

const targetRow = (overrides: Partial<TargetReportRow>): TargetReportRow => ({
  rowId: 'SYN-R1',
  targetFamily: 'keyword',
  targetId: 'SYN-T1',
  text: 'Wireless earbuds',
  matchKind: 'exact',
  matchType: 'EXACT',
  matchLabel: 'Exact',
  adGroupId: 'SYN-G1',
  adGroupName: 'Synthetic ad group',
  bid: '0.50',
  delivery: { state: 'enabled', reason: null, evidence: [] },
  metrics: {},
  ...overrides,
})

/** Rendering with translation enabled proves cache-only lookups; disabled simulates a stale held result. */
function render(enabled: boolean): Promise<string> {
  const rows = [
    targetRow({}),
    targetRow({ rowId: 'SYN-R2', targetId: 'SYN-T2', targetFamily: 'productTarget', text: 'asin="B0ABCDEFGH"', matchKind: 'product' }),
    targetRow({ rowId: 'SYN-R3', targetId: 'SYN-T3', text: 'B012345678' }),
  ]
  const app = createSSRApp({
    render: () => h(ReportTable, {
      kind: 'targets',
      rows,
      totals: null,
      sort: null,
      scope: null,
      selectedKeys: new Set([JSON.stringify(['id', 'SYN-G1', 'keyword', 'SYN-T1'])]),
      translationDisabled: !enabled,
    }),
  })
  return renderToString(app)
}
