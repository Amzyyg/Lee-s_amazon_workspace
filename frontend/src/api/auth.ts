// Single-admin login client for the fixed same-origin contract /api/auth (docs/admin-login.md).
// Deliberately separate from the shared `request()` adapter: these bodies are {code, message}, and an auth 401 (wrong
// password) is a LOCAL form error that must never trigger the global "session expired" redirect.
// Credentials travel only in the POST body; the session is an HttpOnly cookie. Nothing is logged or stored here.
import { API_BASE } from './http'
import { bool, rec, str, ValidationError, type Rec } from './validate'
import type { AuthSession, LoginFailure } from '../types/auth'

export type AuthFailure = Exclude<LoginFailure, 'empty'>

export class AuthRequestError extends Error {
  readonly failure: AuthFailure
  readonly status: number | null
  /** True when the caller's own signal aborted the request (not a failure to show). */
  readonly aborted: boolean
  /** Backend 429 Retry-After duration in positive whole seconds, or null when absent/unparseable. */
  readonly retryAfterSeconds: number | null

  constructor(
    failure: AuthFailure,
    status: number | null = null,
    aborted = false,
    retryAfterSeconds: number | null = null,
  ) {
    super(`Auth request failed: ${failure}${status === null ? '' : ` (HTTP ${status})`}`)
    this.name = 'AuthRequestError'
    this.failure = failure
    this.status = status
    this.aborted = aborted
    this.retryAfterSeconds = retryAfterSeconds
  }
}

const AUTH_TIMEOUT_MS = 15_000

function nullableString(r: Rec, key: string): string | null {
  if (!(key in r)) throw new ValidationError(`session.${key}`, 'present field')
  return r[key] === null ? null : str(r[key], `session.${key}`)
}

/** Strict shape of the session body. An authenticated session must name its user and carry a parseable expiry or null. */
export function parseAuthSession(raw: unknown): AuthSession {
  const r = rec(raw, 'session')
  const configured = bool(r.configured, 'session.configured')
  const authenticated = bool(r.authenticated, 'session.authenticated')
  const username = nullableString(r, 'username')
  const expiresAt = nullableString(r, 'expiresAt')
  if (expiresAt !== null && Number.isNaN(Date.parse(expiresAt))) throw new ValidationError('session.expiresAt', 'ISO timestamp')
  if (authenticated && (!configured || username === null || username === '')) throw new ValidationError('session', 'authenticated session with a username')
  return { configured, authenticated, username, expiresAt }
}

function bodyCode(body: unknown): string | null {
  return body !== null && typeof body === 'object' && typeof (body as Rec).code === 'string' ? ((body as Rec).code as string) : null
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown
  } catch {
    return null
  }
}

/** Parses an HTTP Retry-After header (delta-seconds or HTTP-date) into positive whole seconds, or null. */
export function parseRetryAfterSeconds(raw: string | null, nowMs: number = Date.now()): number | null {
  if (raw === null) return null
  const trimmed = raw.trim()
  if (trimmed === '') return null
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number.parseInt(trimmed, 10)
    return Number.isSafeInteger(seconds) && seconds > 0 ? seconds : null
  }
  if (/^[+-]?\d+(\.\d+)?$/.test(trimmed)) return null
  const targetMs = Date.parse(trimmed)
  if (Number.isNaN(targetMs)) return null
  const seconds = Math.ceil((targetMs - nowMs) / 1000)
  return Number.isSafeInteger(seconds) && seconds > 0 ? seconds : null
}

interface AuthResponse {
  status: number
  body: unknown
  retryAfterSeconds: number | null
}

async function authFetch(method: 'GET' | 'POST', path: string, signal: AbortSignal, body?: unknown): Promise<AuthResponse> {
  const controller = new AbortController()
  const onAbort = (): void => controller.abort()
  if (signal.aborted) controller.abort()
  else signal.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => controller.abort(), AUTH_TIMEOUT_MS)
  try {
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    let response: Response
    try {
      response = await fetch(`${API_BASE}/auth${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
        credentials: 'same-origin',
        cache: 'no-store',
      })
    } catch {
      if (signal.aborted) throw new AuthRequestError('network', null, true)
      throw new AuthRequestError('network')
    }
    const retryAfterSeconds = response.status === 429 ? parseRetryAfterSeconds(response.headers.get('Retry-After')) : null
    return { status: response.status, body: await readJson(response), retryAfterSeconds }
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', onAbort)
  }
}

/** Maps a non-200 auth answer. 503 is "not configured" ONLY with the contract code; any other 5xx/503 is unavailable. */
function failureOf(status: number, body: unknown, retryAfterSeconds: number | null = null): AuthRequestError {
  if (status === 401) return new AuthRequestError('invalidCredentials', status)
  if (status === 429) return new AuthRequestError('throttled', status, false, retryAfterSeconds)
  if (status === 503 && bodyCode(body) === 'adminNotConfigured') return new AuthRequestError('notConfigured', status)
  return new AuthRequestError('unavailable', status)
}

function sessionOf(response: AuthResponse): AuthSession {
  try {
    return parseAuthSession(response.body)
  } catch {
    throw new AuthRequestError('invalidResponse', response.status)
  }
}

/** GET /api/auth/session. Any non-200 is a failure to verify (fail closed), never an implicit "signed in". */
export async function fetchAuthSession(signal: AbortSignal): Promise<AuthSession> {
  const response = await authFetch('GET', '/session', signal)
  if (response.status !== 200) {
    throw new AuthRequestError(
      response.status === 429 ? 'throttled' : 'unavailable',
      response.status,
      false,
      response.status === 429 ? response.retryAfterSeconds : null,
    )
  }
  return sessionOf(response)
}

/** POST /api/auth/login. Resolves only with an authenticated session; 401/429/503 map to typed failures. */
export async function loginAdmin(username: string, password: string, signal: AbortSignal): Promise<AuthSession> {
  const response = await authFetch('POST', '/login', signal, { username, password })
  if (response.status !== 200) throw failureOf(response.status, response.body, response.retryAfterSeconds)
  const session = sessionOf(response)
  if (!session.authenticated) throw new AuthRequestError('invalidResponse', response.status)
  return session
}

/** POST /api/auth/logout (idempotent). A 401 means the cookie is already gone, which is the requested end state. */
export async function logoutAdmin(signal: AbortSignal): Promise<void> {
  const response = await authFetch('POST', '/logout', signal)
  if (response.status === 401) return
  if (response.status !== 200) throw failureOf(response.status, response.body, response.retryAfterSeconds)
  const ok = response.body !== null && typeof response.body === 'object' && (response.body as Rec).ok === true
  if (!ok) throw new AuthRequestError('invalidResponse', response.status)
}
