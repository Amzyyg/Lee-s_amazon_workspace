// Focused contract / model checks of the sales personnel allocation module (docs/sales-personnel-contract.md).
// Synthetic values only; no network (fetch is stubbed) and no browser. Passing proves the adapter, the pure model and the
// navigation entry follow the contract, not that the real backend answers that way.
import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { ApiError, parseContentDispositionFilename, postJson, putJson } from '../src/api/http'
import {
  assignSpOperator,
  buildImportForm,
  commitSpImport,
  deleteSpMonth,
  deleteSpRows,
  exportSpMonths,
  mappingToJson,
  parseMonths,
  parsePreview,
  parseRowDetail,
  parseRows,
  parseSettings,
  previewSpImport,
  submitSpRowSnapshot,
} from '../src/api/salesPersonnel'
import { NAVIGATION } from '../src/config/navigation'
import { t } from '../src/i18n'
import type { SpPreview, SpRow } from '../src/types/salesPersonnel'
import {
  UNASSIGNED,
  buildGroups,
  columnLetter,
  compareRevision,
  describeSpError,
  duplicateMappedColumns,
  exportFileName,
  fileIssue,
  hiddenSelectedCount,
  importGate,
  importModeFor,
  newerRevision,
  pageGroups,
  rowAnomaly,
  pruneSelection,
  selectionState,
  setIds,
  siteRowIds,
  unmappedRequired,
  validateCells,
  viewGroups,
  visibleRowIds,
  type SpFilter,
} from '../src/views/salesPersonnel/spModel'

interface Call {
  url: string
  method: string
  headers: Record<string, string>
  body: unknown
}

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

function stub(handler: (call: Call) => Response): Call[] {
  const calls: Call[] = []
  globalThis.fetch = ((input: unknown, init?: { method?: string; headers?: Record<string, string>; body?: unknown }) => {
    const call: Call = { url: String(input), method: init?.method ?? 'GET', headers: init?.headers ?? {}, body: init?.body }
    calls.push(call)
    return Promise.resolve(handler(call))
  }) as typeof fetch
  return calls
}

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const signal = (): AbortSignal => new AbortController().signal

function row(over: Partial<SpRow> & { rowId: string }): SpRow {
  return {
    importId: 'I1',
    sourceRow: 2,
    month: '2026-10',
    sequence: '1',
    sku: 'SYN-SKU-1',
    asin: 'SYN-ASIN-1',
    parentAsin: '',
    shop: 'SYN-SHOP',
    site: 'US',
    operatorName: '',
    operatorGroup: 'SYN-G',
    previousOperator: null,
    previousStatus: 'missing',
    previousCandidates: [],
    skuConflict: false,
    asinConflict: false,
    ...over,
  }
}

const rowJson = (r: SpRow): Record<string, unknown> => ({ ...r })

describe('http adapter extension', () => {
  it('sends FormData as multipart without a JSON Content-Type and keeps JSON bodies unchanged', async () => {
    const calls = stub(() => json({ ok: true }))
    const form = new FormData()
    form.append('a', 'b')
    await postJson('/x', { body: form, signal: signal() }, (raw) => raw)
    await putJson('/y', { body: { k: 1 }, signal: signal() }, (raw) => raw)
    assert.ok(calls[0]!.body instanceof FormData)
    assert.equal(calls[0]!.headers['Content-Type'], undefined)
    assert.equal(calls[1]!.headers['Content-Type'], 'application/json')
    assert.equal(calls[1]!.body, JSON.stringify({ k: 1 }))
  })

  it('parses Content-Disposition file names (RFC 5987 first, then quoted, then plain)', () => {
    assert.equal(parseContentDispositionFilename(null), null)
    assert.equal(parseContentDispositionFilename("attachment; filename=\"a.xlsx\"; filename*=UTF-8''%E9%94%80.xlsx"), '\u9500.xlsx')
    assert.equal(parseContentDispositionFilename('attachment; filename="a b.zip"'), 'a b.zip')
    assert.equal(parseContentDispositionFilename('attachment; filename=plain.xlsx'), 'plain.xlsx')
  })
})

describe('api requests follow the contract', () => {
  it('builds the preview / import multipart fields (mapping JSON, 1-based, revision and mode only on commit)', async () => {
    const file = new File([new Uint8Array([1, 2, 3])], 'SYN.xlsx')
    const preview = buildImportForm({ file })
    assert.deepEqual([...preview.keys()], ['file'])
    const full = buildImportForm({ file, sheetName: 'S1', headerRow: 3, mapping: { sku: 3, date: 1 } }, { revision: '12', mode: 'replace' })
    assert.deepEqual([...full.keys()].sort(), ['file', 'headerRow', 'mapping', 'mode', 'revision', 'sheetName'])
    assert.equal(full.get('mapping'), '{"date":1,"sku":3}')
    assert.equal(full.get('revision'), '12')
    assert.equal(mappingToJson({}), '{}')

    const calls = stub(() => json({}, 500))
    await previewSpImport({ file }, signal()).catch(() => undefined)
    await commitSpImport({ file }, { revision: '5', mode: 'reject' }, signal()).catch(() => undefined)
    assert.equal(calls[0]!.url, '/api/sales-personnel/imports/preview')
    assert.equal(calls[1]!.url, '/api/sales-personnel/imports')
    assert.equal(calls[0]!.method, 'POST')
  })

  it('sends the exact row ids and the revision string for mutations and deletes', async () => {
    const calls = stub((call) => (call.url.includes('/operators') ? json({ revision: '8', changedRows: 2 }) : json({ revision: '9', deletedRows: 2 })))
    const assigned = await assignSpOperator({ revision: '7', month: '2026-10', rowIds: ['a', 'b'], operatorName: 'SYN-OP' }, signal())
    await deleteSpRows({ revision: '8', month: '2026-10', rowIds: ['a', 'b'] }, signal())
    await deleteSpMonth('2026-10', '9', signal())
    assert.equal(assigned.changedRows, 2)
    assert.equal(calls[0]!.method, 'PATCH')
    assert.deepEqual(JSON.parse(calls[0]!.body as string), { revision: '7', month: '2026-10', rowIds: ['a', 'b'], operatorName: 'SYN-OP' })
    assert.equal(calls[1]!.method, 'DELETE')
    assert.deepEqual(JSON.parse(calls[1]!.body as string), { revision: '8', month: '2026-10', rowIds: ['a', 'b'] })
    assert.equal(calls[2]!.url, '/api/sales-personnel/months/2026-10?revision=9')
  })

  it('exports with one comma separated months parameter and returns the binary with its server file name', async () => {
    const calls = stub(() => new Response(new Uint8Array([80, 75]), { status: 200, headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="out.zip"' } }))
    const file = await exportSpMonths(['2026-09', '2026-10'], '4', signal())
    assert.equal(decodeURIComponent(calls[0]!.url), '/api/sales-personnel/export?months=2026-09,2026-10&revision=4')
    assert.equal(file.filename, 'out.zip')
    assert.equal(file.blob.size, 2)
    assert.equal(exportFileName(file.filename, file.contentType, ['2026-09']), 'out.zip')
    assert.equal(exportFileName(null, 'application/zip', ['2026-09', '2026-10']), 'sales-personnel-2026-09_2026-10.zip')
  })

  it('surfaces export failures as typed errors with the problem body', async () => {
    stub(() => json({ blockCode: 'staleRevision', detail: 'old', context: { currentRevision: '10' } }, 409))
    const error = await exportSpMonths(['2026-10'], '1', signal()).catch((e: unknown) => e)
    assert.ok(error instanceof ApiError)
    const view = describeSpError(error)
    assert.equal(view.kind, 'stale')
    assert.equal(view.currentRevision, '10')
  })

  it('binds edit / add payloads to the loaded detail revision, not to the latest revision the page hands to the writer', async () => {
    const detail = parseRowDetail({ revision: '3', row: rowJson(row({ rowId: 'r1' })), columns: [{ index: 1, name: 'A' }, { index: 2, name: 'B' }], mapping: {}, cells: ['x', 'y'] })
    const calls = stub(() => json({ revision: '4', rowId: 'r1', month: '2026-10' }))
    const cells = ['x2', 'y']
    // This is exactly how SpRowDialog submits: the page's latest revision ('9') is the callback argument and is ignored.
    const submit = (mode: 'edit' | 'add') => (latest: string, s: AbortSignal) => {
      assert.equal(latest, '9')
      return submitSpRowSnapshot({ mode, detail, templateImportId: 'I1', cells }, s)
    }
    await submit('edit')('9', signal())
    await submit('add')('9', signal())
    assert.deepEqual([calls[0]!.method, calls[0]!.url], ['PUT', '/api/sales-personnel/rows/r1'])
    assert.deepEqual(JSON.parse(calls[0]!.body as string), { revision: '3', cells: ['x2', 'y'] })
    assert.deepEqual([calls[1]!.method, calls[1]!.url], ['POST', '/api/sales-personnel/rows'])
    assert.deepEqual(JSON.parse(calls[1]!.body as string), { revision: '3', templateImportId: 'I1', cells: ['x2', 'y'] })
  })
})

describe('response parsing is strict', () => {
  it('requires the global revision to be a decimal string', () => {
    assert.equal(parseSettings({ revision: '3', targetGroup: 'G', knownOperators: ['A'], selectedOperators: [], pendingOperators: ['A'] }).revision, '3')
    assert.throws(() => parseSettings({ revision: 3, targetGroup: 'G', knownOperators: [], selectedOperators: [], pendingOperators: [] }))
    assert.throws(() => parseMonths({ revision: 'x1', targetGroup: 'G', months: [] }))
    assert.deepEqual(parseMonths({ revision: '1', targetGroup: 'G', months: [{ month: '2026-10', rowCount: 4 }] }).months, [{ month: '2026-10', rowCount: 4 }])
  })

  it('parses rows and rejects an unknown previous status', () => {
    const r = row({ rowId: 'r1', previousStatus: 'conflict', previousCandidates: ['A', 'B'] })
    const parsed = parseRows({ revision: '2', targetGroup: 'G', month: '2026-10', previousMonth: '2026-09', rows: [rowJson(r)], imports: [{ importId: 'I1', fileName: 'f.xlsx', rowCount: 1 }], totalRows: 1 })
    assert.equal(parsed.rows[0]!.previousStatus, 'conflict')
    assert.throws(() => parseRows({ revision: '2', targetGroup: 'G', month: '2026-10', previousMonth: null, rows: [{ ...rowJson(r), previousStatus: 'other' }], imports: [], totalRows: 1 }))
  })

  it('keeps the 1-based mapping and checks one cell per column in a row detail', () => {
    const detail = parseRowDetail({ revision: '1', row: rowJson(row({ rowId: 'r1' })), columns: [{ index: 1, name: 'A' }, { index: 2, name: 'B' }], mapping: { date: 1, operatorName: 2 }, cells: ['x', 'y'] })
    assert.deepEqual(detail.mapping, { date: 1, operatorName: 2 })
    assert.throws(() => parseRowDetail({ revision: '1', row: rowJson(row({ rowId: 'r1' })), columns: [{ index: 1, name: 'A' }], mapping: {}, cells: [] }))
  })

  it('parses a preview', () => {
    const preview = parsePreview(previewJson())
    assert.equal(preview.months[0]!.existingRows, 2)
    assert.equal(preview.mapping.sku, 3)
  })
})

function previewJson(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    revision: '5',
    targetGroup: 'SYN-G',
    fileName: 'SYN.xlsx',
    sheets: ['S1'],
    sheetName: 'S1',
    headerRow: 1,
    columns: [{ index: 1, name: 'Date' }, { index: 2, name: 'Seq' }, { index: 3, name: 'SKU' }],
    mapping: { date: 1, sequence: 2, sku: 3, asin: 4, shop: 5, site: 6, operatorName: 7, operatorGroup: 8 },
    missingFields: [],
    totalRows: 10,
    retainedRows: 8,
    filteredRows: 2,
    months: [{ month: '2026-10', incomingRows: 8, existingRows: 2 }],
    discoveredOperators: ['A'],
    newOperators: ['A'],
    sampleRows: [],
    errors: [],
    ...over,
  }
}

describe('revision and error handling', () => {
  it('orders decimal revisions without losing precision and never lowers the held one', () => {
    assert.equal(compareRevision('9', '10'), -1)
    assert.equal(compareRevision('0010', '10'), 0)
    assert.equal(compareRevision('9007199254740993', '9007199254740992'), 1)
    assert.equal(newerRevision('12', '9'), '12')
    assert.equal(newerRevision(null, '9'), '9')
  })

  it('classifies stale revision, duplicate months, timeouts and unavailable service honestly', () => {
    const stale = describeSpError(new ApiError('http', 'HTTP 409', 409, null, 'staleRevision', 'x', { currentRevision: '77' }), { write: true })
    assert.equal(stale.kind, 'stale')
    assert.equal(stale.currentRevision, '77')
    assert.equal(stale.outcomeUnknown, false)
    const dup = describeSpError(new ApiError('http', 'HTTP 409', 409, null, 'duplicateMonths', 'x', { months: ['2026-10', '2026-09'] }), { write: true })
    assert.deepEqual([dup.kind, dup.months], ['duplicateMonths', ['2026-10', '2026-09']])
    const timeoutWrite = describeSpError(new ApiError('timeout', 'Request timed out'), { write: true })
    assert.equal(timeoutWrite.outcomeUnknown, true)
    assert.equal(describeSpError(new ApiError('timeout', 'Request timed out')).outcomeUnknown, false)
    assert.equal(describeSpError(new ApiError('network', 'down'), { write: true }).outcomeUnknown, true)
    assert.equal(describeSpError(new ApiError('invalid', 'bad json', 200), { write: true }).outcomeUnknown, true)
    const unavailable = describeSpError(new ApiError('unavailable', 'x', 503, null, 'Service Unavailable', 'migration 0033 missing'))
    assert.equal(unavailable.kind, 'unavailable')
    assert.equal(unavailable.detail, 'migration 0033 missing')
    assert.equal(describeSpError(new ApiError('http', 'HTTP 400', 400, null, 'Bad Request', 'nope')).kind, 'rejected')
    // 503 databaseUnavailable on a write = uncertain database outcome (reload before more writes); other 503 stays plain unavailable.
    const dbDown = new ApiError('unavailable', 'x', 503, null, 'databaseUnavailable', 'db down')
    assert.equal(describeSpError(dbDown, { write: true }).outcomeUnknown, true)
    assert.equal(describeSpError(dbDown, { write: true }).kind, 'unavailable')
    assert.equal(describeSpError(dbDown).outcomeUnknown, false)
    assert.equal(describeSpError(new ApiError('unavailable', 'x', 503, null, 'moduleUnavailable', 'migration missing'), { write: true }).outcomeUnknown, false)
  })
})

describe('grouping, anomalies and exact selection', () => {
  const rows: SpRow[] = [
    row({ rowId: 'a1', sequence: '1', sku: 'S1', asin: 'A1', site: 'US', operatorName: 'Ann' }),
    row({ rowId: 'a2', sequence: '1', sku: 'S1', asin: 'A1', site: 'DE', operatorName: 'Bob', skuConflict: true }),
    row({ rowId: 'a3', sequence: '2', sku: 'S1', asin: 'A2', site: 'US', operatorName: 'Ann' }),
    row({ rowId: 'b1', sequence: '3', sku: '', asin: '', site: 'US', operatorName: '' }),
    row({ rowId: 'b2', sequence: '4', sku: '', asin: '', site: 'US', operatorName: 'Cy', asinConflict: true }),
  ]

  it('groups by sequence / SKU / ASIN from the complete month, never grouping blank SKU or ASIN', () => {
    const bySeq = buildGroups(rows, 'sequence')
    assert.deepEqual(bySeq.map((g) => g.key), ['1', '2', '3', '4'])
    assert.deepEqual(bySeq[0]!.rowIds, ['a1', 'a2'])
    const bySku = buildGroups(rows, 'sku')
    assert.deepEqual(bySku.map((g) => g.rowIds), [['a1', 'a2', 'a3'], ['b1'], ['b2']])
    assert.equal(bySku[1]!.multi, false)
    assert.equal(buildGroups(rows, 'asin').length, 4)
  })

  it('applies the anomaly flag that belongs to the mode and lists the distinct non-empty operators', () => {
    const bySku = buildGroups(rows, 'sku')
    assert.deepEqual(bySku[0]!.operators, ['Ann', 'Bob'])
    assert.equal(bySku[0]!.anomaly, true)
    // ASIN mode: only asinConflict counts, so the SKU-conflict row no longer makes group A1 an anomaly.
    const byAsin = buildGroups(rows, 'asin')
    assert.equal(byAsin.find((g) => g.key === 'A1')!.anomaly, false)
    // Sequence mode: either flag.
    const bySeq = buildGroups(rows, 'sequence')
    assert.deepEqual(bySeq.filter((g) => g.anomaly).map((g) => g.key), ['1', '4'])
  })

  it('derives anomalies only from backend flags: single-row sequence conflicts and blank-name members count, differing names alone do not', () => {
    const data = [
      row({ rowId: 's1', sequence: '9', operatorName: 'Ann', skuConflict: true }),
      row({ rowId: 'g1', sequence: '10', operatorName: 'Ann' }),
      row({ rowId: 'g2', sequence: '10', operatorName: '', asinConflict: true }),
      row({ rowId: 'n1', sequence: '11', operatorName: 'Ann' }),
      row({ rowId: 'n2', sequence: '11', operatorName: 'Bob' }),
    ]
    const groups = buildGroups(data, 'sequence')
    const byKey = (key: string) => groups.find((g) => g.key === key)!
    // A single-row sequence group whose SKU conflict comes from other sequences is still an anomaly (and keeps its own selection).
    assert.equal(byKey('9').multi, false)
    assert.equal(byKey('9').anomaly, true)
    assert.equal(rowAnomaly(data[0]!, 'sequence'), true)
    // A group with a blank-name member and a flagged row is an anomaly; the blank row itself is highlighted via its flag.
    assert.equal(byKey('10').anomaly, true)
    assert.equal(byKey('10').unassigned, 1)
    assert.equal(rowAnomaly(data[2]!, 'sequence'), true)
    assert.deepEqual(byKey('10').rowIds, ['g1', 'g2'])
    // Two different non-empty names without a backend flag are NOT an anomaly (no second local rule).
    assert.equal(byKey('11').anomaly, false)
    assert.equal(rowAnomaly(data[3]!, 'sequence') || rowAnomaly(data[4]!, 'sequence'), false)
    assert.equal('operatorConflict' in byKey('11'), false)
  })

  it('selects whole groups and single sites from the full group, even when filters hide rows', () => {
    const groups = buildGroups(rows, 'sku')
    const filter: SpFilter = { operator: '', shop: '', site: 'US', previous: '', text: '' }
    const view = viewGroups(groups, filter, false)
    assert.deepEqual(view[0]!.rows.map((r) => r.rowId), ['a1', 'a3'])
    // Whole-group ids come from the complete group, not from the filtered rows.
    assert.deepEqual(view[0]!.group.rowIds, ['a1', 'a2', 'a3'])
    assert.deepEqual(siteRowIds(view[0]!.group.rows, 'DE'), ['a2'])
    let selection = setIds(new Set<string>(), view[0]!.group.rowIds, true)
    assert.equal(selectionState(selection, view[0]!.group.rowIds), 'all')
    assert.equal(hiddenSelectedCount(selection, view), 1)
    selection = setIds(selection, ['a2'], false)
    assert.equal(selectionState(selection, view[0]!.group.rowIds), 'some')
    assert.deepEqual([...pruneSelection(selection, [rows[0]!, rows[3]!])], ['a1'])
  })

  it('filters by operator (including unassigned), anomalies and text', () => {
    const groups = buildGroups(rows, 'sequence')
    const none: SpFilter = { operator: UNASSIGNED, shop: '', site: '', previous: '', text: '' }
    assert.deepEqual(visibleRowIds(viewGroups(groups, none, false)), ['b1'])
    const clear: SpFilter = { operator: '', shop: '', site: '', previous: '', text: '' }
    assert.deepEqual(viewGroups(groups, clear, true).map((e) => e.group.key), ['1', '4'])
    assert.deepEqual(visibleRowIds(viewGroups(groups, { ...clear, text: 'a2' }, false)), ['a3'])
  })

  it('paginates by whole groups so a group is never split', () => {
    const many = Array.from({ length: 7 }, (_, i) => row({ rowId: `m${i}`, sequence: i < 5 ? '1' : String(i), sku: `K${i}` }))
    const pages = pageGroups(viewGroups(buildGroups(many, 'sequence'), { operator: '', shop: '', site: '', previous: '', text: '' }, false), 3)
    assert.deepEqual(pages.map((p) => p.map((e) => e.rows.length)), [[5], [1, 1]])
    assert.equal(columnLetter(1), 'A')
    assert.equal(columnLetter(27), 'AA')
  })
})

describe('import gating and explicit duplicate policy', () => {
  const preview = (over: Record<string, unknown> = {}): SpPreview => parsePreview(previewJson(over))

  it('requires a fresh preview, no errors, all required fields and an explicit choice for existing months', () => {
    const p = preview()
    assert.equal(importGate({ preview: null, previewStale: true, revision: '5', choice: null }), 'noPreview')
    assert.equal(importGate({ preview: p, previewStale: true, revision: '5', choice: null }), 'stale')
    assert.equal(importGate({ preview: p, previewStale: false, revision: '6', choice: null }), 'outdated')
    assert.equal(importGate({ preview: p, previewStale: false, revision: '5', choice: null }), 'chooseMode')
    assert.equal(importGate({ preview: p, previewStale: false, revision: '5', choice: 'replace' }), 'ready')
    assert.equal(importGate({ preview: preview({ errors: ['bad date'] }), previewStale: false, revision: '5', choice: 'replace' }), 'errors')
    assert.equal(importGate({ preview: preview({ missingFields: ['sku'] }), previewStale: false, revision: '5', choice: 'replace' }), 'missingFields')
    assert.equal(importGate({ preview: preview({ mapping: { date: 1 } }), previewStale: false, revision: '5', choice: 'replace' }), 'missingFields')
    const fresh = preview({ months: [{ month: '2026-11', incomingRows: 3, existingRows: 0 }] })
    assert.equal(importGate({ preview: fresh, previewStale: false, revision: '5', choice: null }), 'ready')
  })

  it('sends reject by default and replace / append only after an explicit choice', () => {
    assert.equal(importModeFor(preview({ months: [{ month: '2026-11', incomingRows: 3, existingRows: 0 }] }), 'replace'), 'reject')
    assert.equal(importModeFor(preview(), null), 'reject')
    assert.equal(importModeFor(preview(), 'append'), 'append')
    assert.equal(importModeFor(preview(), 'replace'), 'replace')
  })

  it('checks files and mappings locally without guessing columns', () => {
    assert.equal(fileIssue({ name: 'a.csv', size: 5 }), 'extension')
    assert.equal(fileIssue({ name: 'a.XLSX', size: 0 }), 'empty')
    assert.equal(fileIssue({ name: 'a.xlsx', size: 21 * 1024 * 1024 }), 'tooLarge')
    assert.equal(fileIssue({ name: 'a.xlsx', size: 100 }), null)
    assert.deepEqual(unmappedRequired({ date: 1 }).includes('parentAsin' as never), false)
    assert.ok(unmappedRequired({ date: 1 }).includes('sku'))
    assert.deepEqual(duplicateMappedColumns({ sku: 3, asin: 3, shop: 4 }), [3])
  })
})

describe('row form validation', () => {
  const columns = [{ index: 1, name: 'Date' }, { index: 2, name: 'Op' }]
  const mapping = { date: 1, operatorName: 2 }
  it('needs a date and a selected operator, but lets an edit keep the operator text it already had', () => {
    assert.deepEqual(validateCells({ cells: ['', ''], columns, mapping, selectedOperators: ['A'], original: null }), ['dateRequired', 'operatorRequired'])
    assert.deepEqual(validateCells({ cells: ['2026-10-01', 'Z'], columns, mapping, selectedOperators: ['A'], original: null }), ['operatorNotSelected'])
    assert.deepEqual(validateCells({ cells: ['2026-10-01', 'Z'], columns, mapping, selectedOperators: ['A'], original: ['2026-09-01', 'Z'] }), [])
    assert.deepEqual(validateCells({ cells: ['2026-10-01', 'A'], columns, mapping, selectedOperators: ['A'], original: null }), [])
  })
})

describe('navigation and bilingual labels', () => {
  it('keeps /sales-personnel in the original Basic data group without changing its route or labels', () => {
    const catalog = NAVIGATION.find((group) => group.labelKey === 'nav.group.catalog')!
    const routes = catalog.entries.map((entry) => ('routeName' in entry ? entry.routeName : 'subgroup'))
    assert.deepEqual(routes, ['listings', 'shops', 'sales-personnel'])
    const entry = catalog.entries.find((e) => 'routeName' in e && e.routeName === 'sales-personnel')!
    assert.equal(t(entry.labelKey), '\u9500\u552e\u4eba\u5458')
    assert.equal(t('sp.title'), '\u9500\u552e\u4eba\u5458\u5206\u914d')
  })
})
