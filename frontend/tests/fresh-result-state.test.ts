import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { ApiError } from '../src/api/http'
import DataState from '../src/components/state/DataState.vue'
import { useRequest } from '../src/composables/useRequest'
import { t } from '../src/i18n'

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void } {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

async function renderDataState(props: Record<string, unknown>, slotText = 'BUSINESS_RESULT_SLOT'): Promise<string> {
  const app = createSSRApp({
    render: () =>
      h(DataState, props as never, {
        default: () => h('div', { class: 'test-business-slot' }, slotText),
      }),
  })
  return renderToString(app)
}

describe('fresh-result state contract (useRequest + DataState)', () => {
  it('hides default business-data slot during loading even when a legacy caller passes hasData=true', async () => {
    const html = await renderDataState({
      phase: 'loading',
      error: null,
      hasData: true,
      isEmpty: false,
    })

    assert.equal(html.includes('BUSINESS_RESULT_SLOT'), false)
    assert.equal(html.includes('ds__skeleton'), true)
    assert.equal(html.includes(t('state.loading')), true)
  })

  it('hides default business-data slot on error even when a legacy caller passes hasData=true, and renders primary error + retry', async () => {
    const html = await renderDataState({
      phase: 'error',
      error: new ApiError('http', 'Upstream gateway failed', 502),
      hasData: true,
      isEmpty: false,
    })

    assert.equal(html.includes('BUSINESS_RESULT_SLOT'), false)
    assert.equal(html.includes(t('state.error.http', { status: 502 })), true)
    assert.equal(html.includes('Upstream gateway failed'), true)
    assert.equal(html.includes(t('state.retry')), true)
  })

  it('hides default business-data slot on invalid state even when hasData=true', async () => {
    const html = await renderDataState({
      phase: 'idle',
      error: null,
      hasData: true,
      isEmpty: false,
      invalid: ['Date range exceeds limit'],
    })

    assert.equal(html.includes('BUSINESS_RESULT_SLOT'), false)
    assert.equal(html.includes(t('state.invalid.title')), true)
    assert.equal(html.includes('Date range exceeds limit'), true)
  })

  it('renders empty, unavailable, and content states without coercing absence into empty-success', async () => {
    const idleHtml = await renderDataState({
      phase: 'idle',
      error: null,
      hasData: false,
      isEmpty: false,
    })
    assert.equal(idleHtml.includes('BUSINESS_RESULT_SLOT'), false)
    assert.equal(idleHtml.includes(t('state.idle.title')), true)
    assert.equal(idleHtml.includes(t('state.empty.title')), false)

    const unavailableHtml = await renderDataState({
      phase: 'error',
      error: new ApiError('unavailable', 'Not yet synced', 503, 'Not yet synced'),
      hasData: true,
      isEmpty: false,
    })
    assert.equal(unavailableHtml.includes('BUSINESS_RESULT_SLOT'), false)
    assert.equal(unavailableHtml.includes(t('state.unavailable.title')), true)
    assert.equal(unavailableHtml.includes('Not yet synced'), true)

    const emptyHtml = await renderDataState({
      phase: 'success',
      error: null,
      hasData: true,
      isEmpty: true,
    })
    assert.equal(emptyHtml.includes('BUSINESS_RESULT_SLOT'), false)
    assert.equal(emptyHtml.includes(t('state.empty.title')), true)

    const contentHtml = await renderDataState({
      phase: 'success',
      error: null,
      hasData: true,
      isEmpty: false,
    })
    assert.equal(contentHtml.includes('BUSINESS_RESULT_SLOT'), true)
  })

  it('clears active result across success -> pending -> error -> retry while ignoring late superseded responses', async () => {
    const step1 = deferred<string>()
    const step2 = deferred<string>()
    const step3 = deferred<string>()
    const step4 = deferred<string>()
    const queue = [step1, step2, step3, step4]
    const req = useRequest<string, string>(() => queue.shift()!.promise)

    const run1 = req.run('Q1')
    step1.resolve('ROWS_Q1')
    await run1
    assert.equal(req.data.value, 'ROWS_Q1')
    assert.equal(req.dataParams.value, 'Q1')
    const firstTicket = req.settledTicket.value
    assert.equal(firstTicket > 0, true)

    // Superseded request Q2 followed by failed request Q3
    const run2 = req.run('Q2')
    assert.equal(req.data.value, null)
    assert.equal(req.dataParams.value, null)
    assert.equal(req.phase.value, 'loading')

    const run3 = req.run('Q3')
    assert.equal(req.data.value, null)
    assert.equal(req.dataParams.value, null)
    step3.reject(new ApiError('network', 'Connection reset'))
    await run3
    assert.equal(req.phase.value, 'error')
    assert.equal(req.data.value, null)
    assert.equal(req.dataParams.value, null)
    assert.equal(req.lastParams.value, 'Q3')
    assert.equal(req.settledTicket.value, firstTicket)

    // Late resolution of superseded Q2 must be ignored
    step2.resolve('LATE_ROWS_Q2')
    await run2
    assert.equal(req.phase.value, 'error')
    assert.equal(req.data.value, null)
    assert.equal(req.dataParams.value, null)

    // Retry repeats Q3 and lands fresh data
    const retryRun = req.retry()
    assert.equal(req.phase.value, 'loading')
    assert.equal(req.data.value, null)
    step4.resolve('ROWS_Q3')
    await retryRun
    assert.equal(req.phase.value, 'success')
    assert.equal(req.data.value, 'ROWS_Q3')
    assert.equal(req.dataParams.value, 'Q3')
    assert.equal(req.settledTicket.value > firstTicket, true)
  })
})
