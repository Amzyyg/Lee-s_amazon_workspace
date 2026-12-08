import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { ApiError, buildUrl, getJson, postJson, toApiError } from '../src/api/http'
import { hangingResponse, jsonResponse, stubFetch } from './helpers'

let restore: (() => void) | null = null
afterEach(() => {
  restore?.()
  restore = null
})

const identity = (raw: unknown): unknown => raw

async function kindOf(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise
  } catch (caught) {
    assert.ok(caught instanceof ApiError, 'expected an ApiError')
    return caught
  }
  throw new Error('expected the request to fail')
}

describe('buildUrl', () => {
  it('omits null, undefined and empty values and repeats list values', () => {
    const url = buildUrl('/x', { a: 'one', b: null, c: undefined, d: '', e: ['p', 'q'], f: 0, g: false })
    assert.equal(url, '/api/x?a=one&e=p&e=q&f=0&g=false')
  })
  it('has no query string when there are no values', () => {
    assert.equal(buildUrl('/x'), '/api/x')
  })
})

describe('http adapter error handling (AC-XC-06): never a mock fallback', () => {
  it('returns the parsed body on success', async () => {
    const stub = stubFetch(() => jsonResponse({ ok: true }))
    restore = stub.restore
    const result = await getJson('/p', { signal: new AbortController().signal }, identity)
    assert.deepEqual(result, { ok: true })
    assert.equal(stub.calls[0]?.method, 'GET')
  })

  it('maps HTTP 503 and 501 to "unavailable" with the server reason', async () => {
    for (const status of [503, 501]) {
      const stub = stubFetch(() => jsonResponse({ unavailableReason: 'backfill running' }, status))
      const error = await kindOf(getJson('/p', { signal: new AbortController().signal }, identity))
      stub.restore()
      assert.equal(error.kind, 'unavailable')
      assert.equal(error.status, status)
      assert.equal(error.reason, 'backfill running')
    }
  })

  it('maps other HTTP errors to "http" and keeps the status', async () => {
    const stub = stubFetch(() => jsonResponse({ title: 'Bad request' }, 400))
    restore = stub.restore
    const error = await kindOf(getJson('/p', { signal: new AbortController().signal }, identity))
    assert.equal(error.kind, 'http')
    assert.equal(error.status, 400)
    assert.equal(error.reason, 'Bad request')
  })

  it('maps a non-JSON body to "invalid"', async () => {
    const stub = stubFetch(() => new Response('<html>', { status: 200 }))
    restore = stub.restore
    const error = await kindOf(getJson('/p', { signal: new AbortController().signal }, identity))
    assert.equal(error.kind, 'invalid')
  })

  it('maps a failed shape validation to "invalid"', async () => {
    const stub = stubFetch(() => jsonResponse({ nope: 1 }))
    restore = stub.restore
    const error = await kindOf(
      getJson('/p', { signal: new AbortController().signal }, () => {
        throw new Error('bad shape')
      }),
    )
    assert.equal(error.kind, 'invalid')
    assert.equal(error.message, 'bad shape')
  })

  it('maps a network failure to "network"', async () => {
    const stub = stubFetch(() => {
      throw new TypeError('connection refused')
    })
    restore = stub.restore
    const error = await kindOf(getJson('/p', { signal: new AbortController().signal }, identity))
    assert.equal(error.kind, 'network')
  })

  it('maps an aborted request to "aborted"', async () => {
    const stub = stubFetch(() => hangingResponse())
    restore = stub.restore
    const controller = new AbortController()
    const pending = kindOf(getJson('/p', { signal: controller.signal }, identity))
    controller.abort()
    const error = await pending
    assert.equal(error.kind, 'aborted')
  })

  it('maps a client timeout to "timeout" (not an HTTP failure)', async () => {
    const stub = stubFetch(() => hangingResponse())
    restore = stub.restore
    const error = await kindOf(postJson('/p', { signal: new AbortController().signal, body: { a: 1 }, timeoutMs: 20 }, identity))
    assert.equal(error.kind, 'timeout')
    assert.deepEqual(stub.calls[0]?.body, { a: 1 })
    assert.equal(stub.calls[0]?.method, 'POST')
  })

  it('toApiError normalizes abort and unknown errors', () => {
    assert.equal(toApiError(new DOMException('x', 'AbortError')).kind, 'aborted')
    assert.equal(toApiError(new Error('boom')).kind, 'invalid')
  })
})
