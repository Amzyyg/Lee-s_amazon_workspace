import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ApiError } from '../src/api/http'
import { useRequest } from '../src/composables/useRequest'
import { sleep } from './helpers'

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void } {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('useRequest (AC-XC-05, AC-XC-06)', () => {
  it('ignores a stale response that settles after a newer request', async () => {
    const first = deferred<string>()
    const second = deferred<string>()
    const queue = [first, second]
    const request = useRequest<string, string>(() => queue.shift()!.promise)

    const a = request.run('A')
    const b = request.run('B')
    second.resolve('result-B')
    await b
    first.resolve('result-A')
    await a

    assert.equal(request.data.value, 'result-B')
    assert.equal(request.dataParams.value, 'B')
    assert.equal(request.phase.value, 'success')
  })

  it('aborts the previous request signal when a new one starts', async () => {
    const signals: AbortSignal[] = []
    const request = useRequest<number, number>((_, signal) => {
      signals.push(signal)
      return new Promise<number>(() => undefined)
    })
    void request.run(1)
    void request.run(2)
    assert.equal(signals[0]?.aborted, true)
    assert.equal(signals[1]?.aborted, false)
    request.abort()
    assert.equal(signals[1]?.aborted, true)
  })

  it('clears previous data and its params when a later request starts or fails (no substitute data)', async () => {
    let fail = false
    const request = useRequest<string, string>(async (params) => {
      if (fail) throw new ApiError('http', 'HTTP 500', 500)
      return `data-${params}`
    })
    await request.run('one')
    assert.equal(request.data.value, 'data-one')
    assert.equal(request.dataParams.value, 'one')

    fail = true
    await request.run('two')

    assert.equal(request.phase.value, 'error')
    assert.equal(request.error.value?.kind, 'http')
    assert.equal(request.data.value, null)
    assert.equal(request.dataParams.value, null)
    assert.equal(request.lastParams.value, 'two')
  })

  it('clears data and dataParams immediately on a new query or same-query refresh while pending', async () => {
    const first = deferred<string>()
    const second = deferred<string>()
    const third = deferred<string>()
    const queue = [first, second, third]
    const request = useRequest<string, string>(() => queue.shift()!.promise)

    const run1 = request.run('q1')
    first.resolve('result-1')
    await run1
    assert.equal(request.data.value, 'result-1')
    assert.equal(request.dataParams.value, 'q1')

    // Same-query refresh clears held result immediately while loading
    const run2 = request.run('q1')
    assert.equal(request.phase.value, 'loading')
    assert.equal(request.data.value, null)
    assert.equal(request.dataParams.value, null)
    assert.equal(request.lastParams.value, 'q1')
    second.resolve('result-1-refreshed')
    await run2
    assert.equal(request.data.value, 'result-1-refreshed')
    assert.equal(request.dataParams.value, 'q1')

    // New applied query clears held result immediately while loading
    const run3 = request.run('q2')
    assert.equal(request.phase.value, 'loading')
    assert.equal(request.data.value, null)
    assert.equal(request.dataParams.value, null)
    assert.equal(request.lastParams.value, 'q2')
    third.resolve('result-2')
    await run3
    assert.equal(request.data.value, 'result-2')
    assert.equal(request.dataParams.value, 'q2')
  })

  it('does not expose an aborted request as an error', async () => {
    const request = useRequest<string, string>((_, signal) => {
      return new Promise<string>((_, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
      })
    })
    const pending = request.run('x')
    request.abort()
    await pending
    assert.equal(request.error.value, null)
    assert.equal(request.phase.value, 'idle')
  })

  it('retry repeats the last parameters', async () => {
    const seen: string[] = []
    const request = useRequest<string, string>(async (params) => {
      seen.push(params)
      return params
    })
    await request.run('p')
    await request.retry()
    assert.deepEqual(seen, ['p', 'p'])
  })

  it('reset drops data, params and errors', async () => {
    const request = useRequest<string, string>(async (params) => params)
    await request.run('p')
    request.reset()
    assert.equal(request.data.value, null)
    assert.equal(request.dataParams.value, null)
    assert.equal(request.phase.value, 'idle')
  })

  it('a run that is reset while in flight never lands', async () => {
    const slow = deferred<string>()
    const request = useRequest<string, string>(() => slow.promise)
    const pending = request.run('p')
    request.reset()
    slow.resolve('late')
    await pending
    await sleep(1)
    assert.equal(request.data.value, null)
    assert.equal(request.phase.value, 'idle')
  })
})
