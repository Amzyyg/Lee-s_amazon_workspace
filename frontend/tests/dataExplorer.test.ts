import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { fetchCatalog, fetchDataset, fetchPreview, parseCell } from '../src/api/dataExplorer'
import { ApiError } from '../src/api/http'
import { itemBody, jsonResponse, listBody, stubFetch } from './helpers'

let restore: (() => void) | null = null
afterEach(() => {
  restore?.()
  restore = null
})

const signal = (): AbortSignal => new AbortController().signal

const dataset = (overrides: Record<string, unknown> = {}) => ({
  datasetId: 'raw.synthetic_table',
  displayName: 'Synthetic table',
  layer: 'raw',
  description: null,
  isProtected: true,
  protectionReason: 'synthetic reason',
  rowCountEstimate: null,
  recordOrderingRule: 'ordered by synthetic id',
  freshnessAsOf: null,
  allowlisted: true,
  ...overrides,
})

async function fails(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise
  } catch (caught) {
    assert.ok(caught instanceof ApiError)
    return caught
  }
  throw new Error('expected failure')
}

describe('preview cells keep value states and full values (AC-DAT-07/08/11)', () => {
  const cell = (overrides: Record<string, unknown>) => ({ valueState: 'present', display: 'x', fullValue: 'x', isJson: false, length: 1, ...overrides })

  it('accepts the six states with consistent full values', () => {
    assert.equal(parseCell(cell({}), '$').valueState, 'present')
    assert.equal(parseCell(cell({ valueState: 'zero', display: '0', fullValue: '0' }), '$').valueState, 'zero')
    assert.equal(parseCell(cell({ valueState: 'null', display: 'null', fullValue: null, length: null }), '$').fullValue, null)
    assert.equal(parseCell(cell({ valueState: 'emptyString', display: '', fullValue: '', length: 0 }), '$').fullValue, '')
    assert.equal(parseCell(cell({ valueState: 'unknown', display: '?', fullValue: null, length: null }), '$').valueState, 'unknown')
    assert.equal(parseCell(cell({ valueState: 'redacted', display: '***', fullValue: null, length: null }), '$').fullValue, null)
  })

  it('keeps null distinct from the empty string', () => {
    assert.throws(() => parseCell(cell({ valueState: 'emptyString', display: '', fullValue: null, length: null }), '$'), /emptyString/)
    assert.throws(() => parseCell(cell({ valueState: 'null', display: '', fullValue: '', length: 0 }), '$'), /null/)
  })

  it('never lets a redacted value reach the client', () => {
    assert.throws(() => parseCell(cell({ valueState: 'redacted', display: '***', fullValue: 'secret', length: 6 }), '$'), /redacted/)
  })

  it('rejects a full value that is shorter than its declared length (truncation)', () => {
    const long = 'a'.repeat(5000)
    assert.equal(parseCell(cell({ display: 'aaa...', fullValue: long, length: 5000 }), '$').fullValue, long)
    assert.throws(() => parseCell(cell({ display: 'aaa...', fullValue: long.slice(0, 4096), length: 5000 }), '$'), /truncated/)
  })

  it('requires a full value for present cells', () => {
    assert.throws(() => parseCell(cell({ fullValue: null, length: null }), '$'), /fullValue/)
  })

  it('keeps long JSON text intact', () => {
    const json = JSON.stringify({ items: Array.from({ length: 200 }, (_, index) => ({ id: `SYN-${index}`, note: 'x'.repeat(20) })) })
    const parsed = parseCell(cell({ display: 'json...', fullValue: json, isJson: true, length: json.length }), '$')
    assert.equal(parsed.fullValue, json)
    assert.equal(parsed.isJson, true)
  })
})

describe('catalog and dataset lookup (AC-DAT-01/06/09/10)', () => {
  it('sends only the text and layer, never SQL or free-form input', async () => {
    const req = { text: 'syn', layer: 'raw' as const }
    const stub = stubFetch(() => jsonResponse(listBody([dataset()], req)))
    restore = stub.restore
    const result = await fetchCatalog(req, signal())
    const url = stub.calls[0]?.url ?? ''
    assert.ok(url.includes('text=syn'))
    assert.ok(url.includes('layer=raw'))
    assert.equal(result.rows[0]?.isProtected, true)
    assert.equal(result.rows[0]?.protectionReason, 'synthetic reason')
  })

  it('omits the layer parameter for "all"', async () => {
    const req = { text: '', layer: 'all' as const }
    const stub = stubFetch(() => jsonResponse(listBody([], req)))
    restore = stub.restore
    await fetchCatalog(req, signal())
    assert.equal(stub.calls[0]?.url.includes('layer='), false)
  })

  it('rejects a catalog that contains a non-allowlisted dataset', async () => {
    const req = { text: '', layer: 'all' as const }
    const stub = stubFetch(() => jsonResponse(listBody([dataset(), dataset({ datasetId: 'x', allowlisted: false })], req)))
    restore = stub.restore
    const error = await fails(fetchCatalog(req, signal()))
    assert.equal(error.kind, 'invalid')
    assert.ok(error.message.includes('allowlisted'))
  })

  it('rejects an unknown layer (legacy schema names are not accepted)', async () => {
    const req = { text: '', layer: 'all' as const }
    const stub = stubFetch(() => jsonResponse(listBody([dataset({ layer: 'legacy' })], req)))
    restore = stub.restore
    assert.equal((await fails(fetchCatalog(req, signal()))).kind, 'invalid')
  })

  it('reads one dataset by id so protection is known even when the catalog search hides it', async () => {
    const stub = stubFetch(() => jsonResponse(itemBody(dataset(), { datasetId: 'raw.synthetic_table' })))
    restore = stub.restore
    const result = await fetchDataset('raw.synthetic_table', signal())
    assert.ok(stub.calls[0]?.url.endsWith('/data/datasets/raw.synthetic_table'))
    assert.equal(result.item?.isProtected, true)
  })

  it('encodes dataset ids in the path', async () => {
    const stub = stubFetch(() => jsonResponse(itemBody(dataset({ datasetId: 'a/b c' }), { datasetId: 'a/b c' })))
    restore = stub.restore
    await fetchDataset('a/b c', signal())
    assert.ok(stub.calls[0]?.url.endsWith('/data/datasets/a%2Fb%20c'))
  })
})

describe('preview (AC-DAT-03/04)', () => {
  it('returns fields, cells, ordering rule and as-of', async () => {
    const req = { datasetId: 'raw.synthetic_table', page: 1, pageSize: 50 }
    const row = { id: { valueState: 'present', display: '1', fullValue: '1', isJson: false, length: 1 } }
    const stub = stubFetch(() => jsonResponse({ ...listBody([row], req), fields: ['id'], recordOrderingRule: 'ordered by id' }))
    restore = stub.restore
    const result = await fetchPreview(req, signal())
    assert.deepEqual(result.fields, ['id'])
    assert.equal(result.recordOrderingRule, 'ordered by id')
    assert.equal(result.asOf, '2026-01-02T03:04:05Z')
    assert.equal(result.rows[0]?.id?.fullValue, '1')
  })

  it('requires the field order', async () => {
    const req = { datasetId: 'raw.synthetic_table', page: 1, pageSize: 50 }
    const stub = stubFetch(() => jsonResponse(listBody([], req)))
    restore = stub.restore
    assert.equal((await fails(fetchPreview(req, signal()))).kind, 'invalid')
  })
})
