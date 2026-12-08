// Request state machine (Opus-owned; DESIGN_APPROVAL 8.1).
// - A new run aborts the previous one; responses from older tickets are ignored (AC-XC-05).
// - Active result and provenance are cleared when a new run starts; loading and error never retain previous data.
// - Errors never produce substitute data (AC-XC-06).
import { getCurrentScope, onScopeDispose, ref, shallowRef, type Ref, type ShallowRef } from 'vue'
import { ApiError, toApiError } from '../api/http'

export type RequestPhase = 'idle' | 'loading' | 'success' | 'error'

export interface RequestHandle<P, R> {
  phase: Ref<RequestPhase>
  data: ShallowRef<R | null>
  error: ShallowRef<ApiError | null>
  lastParams: ShallowRef<P | null>
  /** Parameters that produced the data currently held (null while idle, loading, or error). */
  dataParams: ShallowRef<P | null>
  /** Monotonic ticket of the last settled successful response. */
  settledTicket: Ref<number>
  run: (params: P) => Promise<void>
  retry: () => Promise<void>
  abort: () => void
  reset: () => void
}

export function useRequest<P, R>(fetcher: (params: P, signal: AbortSignal) => Promise<R>): RequestHandle<P, R> {
  const phase = ref<RequestPhase>('idle')
  const data = shallowRef<R | null>(null)
  const error = shallowRef<ApiError | null>(null)
  const lastParams = shallowRef<P | null>(null)
  const dataParams = shallowRef<P | null>(null)
  const settledTicket = ref(0)
  let controller: AbortController | null = null
  let sequence = 0

  async function run(params: P): Promise<void> {
    controller?.abort()
    const current = new AbortController()
    controller = current
    const ticket = ++sequence
    lastParams.value = params
    data.value = null
    dataParams.value = null
    phase.value = 'loading'
    error.value = null
    try {
      const result = await fetcher(params, current.signal)
      if (ticket !== sequence) return
      data.value = result
      dataParams.value = params
      settledTicket.value = ticket
      phase.value = 'success'
    } catch (caught) {
      if (ticket !== sequence) return
      const apiError = toApiError(caught)
      if (apiError.kind === 'aborted') {
        phase.value = data.value !== null ? 'success' : 'idle'
        return
      }
      data.value = null
      dataParams.value = null
      error.value = apiError
      phase.value = 'error'
    } finally {
      if (ticket === sequence) controller = null
    }
  }

  async function retry(): Promise<void> {
    if (lastParams.value !== null) await run(lastParams.value)
  }

  function abort(): void {
    if (controller) {
      controller.abort()
      controller = null
      sequence++
      phase.value = data.value !== null ? 'success' : 'idle'
    }
  }

  function reset(): void {
    abort()
    sequence++
    data.value = null
    dataParams.value = null
    error.value = null
    lastParams.value = null
    phase.value = 'idle'
  }

  if (getCurrentScope()) onScopeDispose(abort)

  return { phase, data, error, lastParams, dataParams, settledTicket, run, retry, abort, reset }
}
