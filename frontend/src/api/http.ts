// HTTP adapter (Opus-owned). Every data access goes through here (AC-XC-04).
// - Aborts are surfaced as kind "aborted" so callers can ignore them (AC-XC-05).
// - HTTP errors, invalid JSON and invalid shapes are typed errors (AC-XC-06).
// - There is NO mock or fallback data on any path (AC-XC-02).
// - A 401 `loginRequired` (or a code-less 401) ends the shared login session (auth/authEvents); the gate routes to /login.
import { reportUnauthorized } from '../auth/authEvents'

/** ApiError.code of a protected request rejected because the shared login session has ended. */
export const LOGIN_REQUIRED = 'loginRequired'

export type ApiErrorKind = 'http' | 'network' | 'invalid' | 'aborted' | 'unavailable' | 'timeout'

export class ApiError extends Error {
  readonly kind: ApiErrorKind
  readonly status: number | null
  /** Server-provided reason (e.g. unavailableReason), never credentials. */
  readonly reason: string | null
  /** Stable server code (409 blockCode, else the 400/404/503 title), never credentials. */
  readonly code: string | null
  /** Server prose detail of a 400/404/503 body (never credentials). */
  readonly detail: string | null
  /** Server `context` object of a 409 body (e.g. months / currentRevision); null when absent. Never credentials. */
  readonly context: unknown

  constructor(
    kind: ApiErrorKind,
    message: string,
    status: number | null = null,
    reason: string | null = null,
    code: string | null = null,
    detail: string | null = null,
    context: unknown = null,
  ) {
    super(message)
    this.name = 'ApiError'
    this.kind = kind
    this.status = status
    this.reason = reason
    this.code = code
    this.detail = detail
    this.context = context
  }
}

export function toApiError(caught: unknown): ApiError {
  if (caught instanceof ApiError) return caught
  if (caught instanceof DOMException && caught.name === 'AbortError') {
    return new ApiError('aborted', 'Request aborted')
  }
  return new ApiError('invalid', caught instanceof Error ? caught.message : 'Unexpected client error')
}

const envBase = import.meta.env.VITE_API_BASE
export const API_BASE: string = typeof envBase === 'string' && envBase.length > 0 ? envBase.replace(/\/$/, '') : '/api'

export type QueryScalar = string | number | boolean
export type QueryValue = QueryScalar | null | undefined | readonly QueryScalar[]
export type QueryParams = Record<string, QueryValue>

export function buildUrl(path: string, query?: QueryParams): string {
  const params = new URLSearchParams()
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === null || value === undefined || value === '') continue
      if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
        params.append(key, String(value))
      } else {
        for (const item of value) params.append(key, String(item))
      }
    }
  }
  const qs = params.toString()
  return `${API_BASE}${path}${qs ? `?${qs}` : ''}`
}

export interface RequestOptions {
  query?: QueryParams
  body?: unknown
  signal: AbortSignal
  /** Optional client timeout. A timeout never means the server action failed (AC-COL-07). */
  timeoutMs?: number
}

function linkSignal(outer: AbortSignal, timeoutMs: number | undefined): { signal: AbortSignal; timedOut: () => boolean; dispose: () => void } {
  const controller = new AbortController()
  let didTimeout = false
  const onAbort = (): void => controller.abort()
  if (outer.aborted) controller.abort()
  else outer.addEventListener('abort', onAbort, { once: true })
  const timer =
    timeoutMs !== undefined
      ? setTimeout(() => {
          didTimeout = true
          controller.abort()
        }, timeoutMs)
      : null
  return {
    signal: controller.signal,
    timedOut: () => didTimeout,
    dispose: () => {
      outer.removeEventListener('abort', onAbort)
      if (timer !== null) clearTimeout(timer)
    },
  }
}

function readReason(raw: unknown): string | null {
  if (raw !== null && typeof raw === 'object') {
    const record = raw as Record<string, unknown>
    if (typeof record.unavailableReason === 'string') return record.unavailableReason
    if (typeof record.reason === 'string') return record.reason
    if (typeof record.message === 'string') return record.message
    if (typeof record.title === 'string') return record.title
  }
  return null
}

function readCode(raw: unknown): string | null {
  if (raw !== null && typeof raw === 'object') {
    const record = raw as Record<string, unknown>
    if (typeof record.blockCode === 'string') return record.blockCode
    if (typeof record.title === 'string') return record.title
  }
  return null
}

function readDetail(raw: unknown): string | null {
  if (raw !== null && typeof raw === 'object') {
    const record = raw as Record<string, unknown>
    if (typeof record.detail === 'string') return record.detail
  }
  return null
}

function readContext(raw: unknown): unknown {
  if (raw !== null && typeof raw === 'object') {
    const record = raw as Record<string, unknown>
    if (record.context !== undefined) return record.context
  }
  return null
}

async function safeJson(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown
  } catch {
    return null
  }
}

// ---------------------------------------------------------------- first page request gate
/**
 * Armed by the router when an authenticated shell page is entered (src/router/index.ts, before its view sets up) and
 * released by the first business request that page actually dispatches. Background work such as the shared collection
 * poll waits for it, so the page's own read starts first. Auth traffic and the status poll itself never release it, and a
 * page that sends no read of its own is never armed.
 */
let firstPageRequestPending = false
const FIRST_PAGE_REQUEST_EXEMPT = /^\/api\/(?:auth|login|logout)(?:\/|$)|^\/api\/collection\/status(?:\/|$)/

export function armFirstPageRequest(): void {
  firstPageRequestPending = true
}

export function isFirstPageRequestPending(): boolean {
  return firstPageRequestPending
}

/** Called by a page whose own read bypasses `request()` (the MCP catalog) so background work may start afterwards. */
export function noteFirstPageRequestDispatched(path: string): void {
  if (firstPageRequestPending && !FIRST_PAGE_REQUEST_EXEMPT.test(path)) firstPageRequestPending = false
}

/** Resolves once the armed page dispatched its first request; at once when the gate is not armed (bounded to ~160 ms). */
export function firstPageRequestSettled(): Promise<void> {
  if (!firstPageRequestPending) return Promise.resolve()
  return new Promise((resolve) => {
    let attempts = 0
    const check = (): void => {
      if (!firstPageRequestPending || attempts >= 10) { resolve(); return }
      attempts += 1
      setTimeout(check, 16)
    }
    setTimeout(check, 0)
  })
}

export async function request<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  options: RequestOptions,
  validate: (raw: unknown) => T,
): Promise<T> {
  const linked = linkSignal(options.signal, options.timeoutMs)
  let response: Response
  try {
    const headers: Record<string, string> = { Accept: 'application/json' }
    // A FormData body (multipart upload) is sent as is: the browser sets the multipart Content-Type with its boundary.
    // Every other body keeps the JSON behaviour unchanged.
    const multipart = typeof FormData !== 'undefined' && options.body instanceof FormData
    if (options.body !== undefined && !multipart) headers['Content-Type'] = 'application/json'
    noteFirstPageRequestDispatched(path)
    response = await fetch(buildUrl(path, options.query), {
      method,
      headers,
      body: options.body === undefined ? undefined : multipart ? (options.body as FormData) : JSON.stringify(options.body),
      signal: linked.signal,
      credentials: 'same-origin',
    })
  } catch (caught) {
    linked.dispose()
    if (linked.timedOut()) throw new ApiError('timeout', 'Request timed out')
    if (options.signal.aborted) throw new ApiError('aborted', 'Request aborted')
    throw new ApiError('network', caught instanceof Error ? caught.message : 'Network error')
  }

  try {
    if (response.status === 501 || response.status === 503) {
      const body = await safeJson(response)
      throw new ApiError('unavailable', `Capability unavailable (HTTP ${response.status})`, response.status, readReason(body), readCode(body), readDetail(body), readContext(body))
    }
    if (!response.ok) {
      const body = await safeJson(response)
      const expired = reportUnauthorized(response.status, body)
      throw new ApiError('http', `HTTP ${response.status}`, response.status, readReason(body), expired ? LOGIN_REQUIRED : readCode(body), readDetail(body), readContext(body))
    }
    let raw: unknown
    try {
      raw = (await response.json()) as unknown
    } catch {
      if (options.signal.aborted) throw new ApiError('aborted', 'Request aborted')
      if (linked.timedOut()) throw new ApiError('timeout', 'Request timed out')
      throw new ApiError('invalid', 'Response is not valid JSON', response.status)
    }
    try {
      return validate(raw)
    } catch (caught) {
      throw new ApiError('invalid', caught instanceof Error ? caught.message : 'Invalid response shape', response.status)
    }
  } finally {
    linked.dispose()
  }
}

export function getJson<T>(path: string, options: RequestOptions, validate: (raw: unknown) => T): Promise<T> {
  return request('GET', path, options, validate)
}

/** POST used for read-only queries with structured filters and for server-owned actions. */
export function postJson<T>(path: string, options: RequestOptions, validate: (raw: unknown) => T): Promise<T> {
  return request('POST', path, options, validate)
}

/** PUT for idempotent server-owned configuration writes (Top100 category configuration). */
export function putJson<T>(path: string, options: RequestOptions, validate: (raw: unknown) => T): Promise<T> {
  return request('PUT', path, options, validate)
}

/** PATCH for server-owned configuration writes (operations dashboard). */
export function patchJson<T>(path: string, options: RequestOptions, validate: (raw: unknown) => T): Promise<T> {
  return request('PATCH', path, options, validate)
}

/** DELETE for server-owned soft removals (operations dashboard). */
export function deleteJson<T>(path: string, options: RequestOptions, validate: (raw: unknown) => T): Promise<T> {
  return request('DELETE', path, options, validate)
}

export interface BlobResult {
  blob: Blob
  /** File name from Content-Disposition (RFC 5987 `filename*` preferred), or null when the server sent none. */
  filename: string | null
  contentType: string | null
}

/** Decodes the attachment file name from a Content-Disposition header value. */
export function parseContentDispositionFilename(header: string | null): string | null {
  if (header === null) return null
  const star = /filename\*\s*=\s*([^']*)'[^']*'([^;]+)/i.exec(header)
  if (star) {
    try {
      return decodeURIComponent(star[2]!.trim())
    } catch {
      // fall through to the plain parameter
    }
  }
  const quoted = /filename\s*=\s*"((?:[^"\\]|\\.)*)"/i.exec(header)
  if (quoted) return quoted[1]!.replace(/\\(.)/g, '$1')
  const plain = /filename\s*=\s*([^;]+)/i.exec(header)
  return plain ? plain[1]!.trim() : null
}

/** GET of a binary attachment. Error responses use the same typed errors as `request` (JSON problem bodies are decoded). */
export async function getBlob(path: string, options: Omit<RequestOptions, 'body'>): Promise<BlobResult> {
  const linked = linkSignal(options.signal, options.timeoutMs)
  let response: Response
  try {
    noteFirstPageRequestDispatched(path)
    response = await fetch(buildUrl(path, options.query), { method: 'GET', headers: { Accept: '*/*' }, signal: linked.signal, credentials: 'same-origin' })
  } catch (caught) {
    linked.dispose()
    if (linked.timedOut()) throw new ApiError('timeout', 'Request timed out')
    if (options.signal.aborted) throw new ApiError('aborted', 'Request aborted')
    throw new ApiError('network', caught instanceof Error ? caught.message : 'Network error')
  }
  try {
    if (response.status === 501 || response.status === 503) {
      const body = await safeJson(response)
      throw new ApiError('unavailable', `Capability unavailable (HTTP ${response.status})`, response.status, readReason(body), readCode(body), readDetail(body), readContext(body))
    }
    if (!response.ok) {
      const body = await safeJson(response)
      const expired = reportUnauthorized(response.status, body)
      throw new ApiError('http', `HTTP ${response.status}`, response.status, readReason(body), expired ? LOGIN_REQUIRED : readCode(body), readDetail(body), readContext(body))
    }
    let blob: Blob
    try {
      blob = await response.blob()
    } catch {
      if (options.signal.aborted) throw new ApiError('aborted', 'Request aborted')
      if (linked.timedOut()) throw new ApiError('timeout', 'Request timed out')
      throw new ApiError('network', 'The download was interrupted')
    }
    return { blob, filename: parseContentDispositionFilename(response.headers.get('Content-Disposition')), contentType: response.headers.get('Content-Type') }
  } finally {
    linked.dispose()
  }
}
