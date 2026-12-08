// Test helpers: a fetch stub (no network is ever used) and synthetic response builders.
// Every value here is synthetic and non-business (ids like SYN-1, amounts like "10.00").

export interface StubCall {
  url: string
  method: string
  body: unknown
}

export type StubHandler = (call: StubCall) => Response | Promise<Response>

/** Replaces globalThis.fetch with a stub. Honors AbortSignal like the real fetch. */
export function stubFetch(handler: StubHandler): { calls: StubCall[]; restore: () => void } {
  const original = globalThis.fetch
  const calls: StubCall[] = []
  globalThis.fetch = ((input: unknown, init?: { method?: string; body?: unknown; signal?: AbortSignal }) => {
    const call: StubCall = {
      url: String(input),
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    }
    calls.push(call)
    return new Promise<Response>((resolve, reject) => {
      const signal = init?.signal
      const abort = (): void => reject(new DOMException('Aborted', 'AbortError'))
      if (signal?.aborted) return abort()
      signal?.addEventListener('abort', abort, { once: true })
      Promise.resolve(handler(call)).then(resolve, reject)
    })
  }) as typeof fetch
  return {
    calls,
    restore: () => {
      globalThis.fetch = original
    },
  }
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

/** A fetch that never answers until aborted (for abort and timeout tests). */
export function hangingResponse(): Promise<Response> {
  return new Promise<Response>(() => undefined)
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export const metaFields = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  source: 'synthetic-source',
  asOf: '2026-01-02T03:04:05Z',
  grain: 'campaign',
  currency: 'USD',
  completeness: 'complete',
  coverage: null,
  warnings: [],
  unavailableReason: null,
  ...overrides,
})

export const present = (value: string): { value: string; state: 'present' } => ({ value, state: 'present' })
export const missing = (): { value: null; state: 'missing' } => ({ value: null, state: 'missing' })
export const zero = (): { value: string; state: 'zero' } => ({ value: '0.00', state: 'zero' })

export function listBody(rows: unknown[], queryEcho: unknown, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ...metaFields(),
    rows,
    count: rows.length,
    page: 1,
    pageSize: 50,
    totals: null,
    comparison: null,
    queryEcho,
    ...overrides,
  }
}

export function itemBody(item: unknown, queryEcho: unknown, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...metaFields(), item, comparison: null, queryEcho, ...overrides }
}

export function syntheticIdentity(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    marketId: 'SYN-M1',
    campaignId: 'SYN-C1',
    name: 'Synthetic campaign',
    portfolioId: null,
    portfolioName: null,
    adType: 'SP',
    targetingMode: 'manual',
    targetingCategory: 'exact',
    currency: 'USD',
    shopId: 'SYN-S1',
    siteId: 'SYN-T1',
    status: {
      stateCode: 'enabled',
      deliveryStatus: null,
      observedAt: null,
      source: null,
      overriddenByParent: false,
      parentStateCode: null,
      parentObservedAt: null,
    },
    ...overrides,
  }
}
