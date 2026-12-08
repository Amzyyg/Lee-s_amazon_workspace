/// <reference path="./node-runtime.d.ts" />
import { timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'

// Local-only browser gate for the Vite development server (127.0.0.1:5174). It is the one place where the browser meets
// the workbench, so every /api request passes through it BEFORE any private transport key is added:
//
//   * /api/auth/session|login|logout|verify  -> forwarded to the API with the local transport key, no session required
//     (they are the login itself); the API still enforces same-origin on login/logout.
//   * everything else, browser caller       -> requires the HttpOnly session cookie; the cookie is verified by the API
//     (GET /api/auth/verify) on every request with the local transport key. No cookie, an invalid one, a timeout or an
//     API error answers 401 {code:'loginRequired'} and nothing is proxied.
//   * everything else, Agent caller         -> requires loopback peer, the exact Agent runtime secret in
//     X-Yfn-Service-Key, and no browser-only metadata (Origin, Sec-Fetch-Site, Sec-Fetch-Dest, Sec-Fetch-User). The one
//     fetch-metadata value Node's own fetch adds server-to-server (Sec-Fetch-Mode: cors) is tolerated and nothing else.
//     Only then is the request marked as an internal service call and forwarded; /api/agent and the auth endpoints never
//     accept this bypass.
//
// Every incoming X-Yfn-*/X-Forwarded-* transport header is removed first, so a browser cannot inject a caller identity,
// a key or a forwarded scheme. Keys are compared in constant time and never leave this process. The contract and the
// trust boundaries are documented in docs/admin-login.md.

export const API_ORIGIN = 'http://127.0.0.1:5080'
export const SESSION_COOKIE = 'yfn_admin_session'
export const SERVICE_KEY_HEADER = 'x-yfn-service-key'
export const INTERNAL_SERVICE_HEADER = 'x-yfn-internal-service'
export const LOCAL_KEY_HEADER = 'x-yfn-local-key'
export const VERIFY_PATH = '/api/auth/verify'
export const PREVIEW_HOSTS = ['127.0.0.1:5174', 'localhost:5174'] as const
export const AUTH_BYPASS_PATHS = ['/api/auth/session', '/api/auth/login', '/api/auth/logout', '/api/auth/verify'] as const

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const SESSION_TOKEN = /^[0-9a-f]{64}$/i
const MAXIMUM_COOKIE_HEADER = 8192
const MAXIMUM_SECRET = 512
const AGENT_PREFIX = '/api/agent/'
// The single fetch-metadata value Node's own fetch (undici) adds to a server-to-server request. Measured on this host:
// a plain native GET arrives with no Origin, no Sec-Fetch-Site and Sec-Fetch-Mode: "cors" only.
export const NATIVE_FETCH_MODE = 'cors'
const encoder = new TextEncoder()

// The small part of the Node request/response surface this gate needs. Keeping it structural (instead of importing the
// connect/http types) means the gate can be driven by an offline fake without a server or a socket.
export interface GateRequest {
  url?: string
  headers: Record<string, string | string[] | undefined>
  socket?: { remoteAddress?: string }
}

export interface GateResponse {
  statusCode: number
  setHeader(name: string, value: string): unknown
  end(chunk?: string): unknown
}

export type NextFunction = (error?: unknown) => void

export interface AuthGateOptions {
  localKey: string
  readServiceKey: () => string | null
  verifySession: (cookie: string) => Promise<boolean>
  hosts?: readonly string[]
}

export type AuthGate = (req: GateRequest, res: GateResponse, next: NextFunction) => Promise<void>

function header(req: GateRequest, name: string): string {
  const value = req.headers[name]
  return typeof value === 'string' ? value : ''
}

function stripTransportHeaders(req: GateRequest): void {
  for (const name of Object.keys(req.headers)) {
    if (name.startsWith('x-yfn-') || name === 'x-forwarded-proto' || name === 'x-forwarded-for' ||
        name === 'x-real-ip' || name === 'forwarded') delete req.headers[name]
  }
}

function deny(res: GateResponse, status: number, code: string, message: string): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.end(JSON.stringify({ code, message }))
}

function sameSecret(expected: string, supplied: string): boolean {
  const left = encoder.encode(expected)
  const right = encoder.encode(supplied)
  return left.byteLength > 0 && left.byteLength === right.byteLength && timingSafeEqual(left, right)
}

// Reads the Agent's internal transport secret from its private runtime file on the Node side only. Anything unexpected
// reads as "no secret", which makes the internal path refuse every call instead of accepting a guessed key.
export function readAgentServiceKey(runtimePath: string): string | null {
  try {
    const runtime: unknown = JSON.parse(readFileSync(runtimePath, 'utf8'))
    if (runtime === null || typeof runtime !== 'object' || Array.isArray(runtime)) return null
    const key = (runtime as Record<string, unknown>).internalKey
    return typeof key === 'string' && key.length >= 32 && key.length <= MAXIMUM_SECRET ? key : null
  } catch {
    return null
  }
}

export function hasSessionToken(cookieHeader: string): boolean {
  if (!cookieHeader || cookieHeader.length > MAXIMUM_COOKIE_HEADER) return false
  let found = false
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim()
    if (!trimmed.startsWith(`${SESSION_COOKIE}=`)) continue
    if (found) return false
    found = SESSION_TOKEN.test(trimmed.slice(SESSION_COOKIE.length + 1).trim())
  }
  return found
}

// Default verifier: asks the API whether the forwarded cookie is a live administrator session. The browser's Origin is
// deliberately not forwarded (the API is called as the trusted local gateway, not as the page).
export function createBackendSessionVerifier(localKey: string, request: typeof fetch = fetch) {
  return async function verifySession(cookie: string): Promise<boolean> {
    const response = await request(new URL(VERIFY_PATH, API_ORIGIN), {
      method: 'GET',
      headers: { [LOCAL_KEY_HEADER]: localKey, cookie },
      redirect: 'error',
      signal: AbortSignal.timeout(5000)
    })
    await response.body?.cancel().catch(() => {})
    return response.status === 204
  }
}

export function createAuthGate(options: AuthGateOptions): AuthGate {
  const hosts = options.hosts ?? PREVIEW_HOSTS
  const bypass = AUTH_BYPASS_PATHS as readonly string[]
  return async function authGate(req, res, next) {
    const raw = req.url ?? ''
    if (!raw.startsWith('/api')) return next()
    const path = raw.split('?')[0] ?? ''
    if (path !== '/api' && !path.startsWith('/api/')) return next()

    const host = header(req, 'host')
    const origin = header(req, 'origin')
    const fetchSite = header(req, 'sec-fetch-site')

    // Same preview origin only. An unknown Host, a cross-site fetch or an Origin that is not exactly this host is refused
    // before anything is read from the request or forwarded.
    if (!hosts.includes(host)) return deny(res, 403, 'originRejected', '仅允许本机预览访问。')
    if (fetchSite === 'cross-site') return deny(res, 403, 'originRejected', '不允许跨站请求。')
    if (origin && origin !== `http://${host}`) return deny(res, 403, 'originRejected', '不允许跨站请求。')

    const serviceKey = header(req, SERVICE_KEY_HEADER)
    stripTransportHeaders(req)

    if (serviceKey) {
      // Internal Agent caller. The Agent UI path and the login endpoints are never reachable this way, the peer must be
      // loopback, and the secret must match exactly.
      if (path.startsWith(AGENT_PREFIX) || path === '/api/agent' || bypass.includes(path)) {
        return deny(res, 401, 'unauthorized', '内部服务不能访问该接口。')
      }
      // Browser-only indicators. A browser fetch always sends Sec-Fetch-Site and Sec-Fetch-Dest (and an Origin for a
      // cross-origin POST), so those three plus Sec-Fetch-User refuse the call. Sec-Fetch-Mode alone is NOT a browser
      // indicator: Node's own fetch (undici) sets exactly "cors" on a server-to-server GET and nothing else, measured on
      // this host (Origin absent, Sec-Fetch-Site absent, Sec-Fetch-Mode "cors"). That single value is therefore tolerated,
      // every other value is not, and nothing else about the requirement is relaxed: loopback peer, exact secret, and no
      // bypass for /api/agent or /api/auth stay mandatory. (Stripping the header on the Agent side is not an option:
      // undici would add it back after any Headers.delete.)
      const mode = header(req, 'sec-fetch-mode')
      if (origin || fetchSite || header(req, 'sec-fetch-dest') || header(req, 'sec-fetch-user') ||
          (mode && mode !== NATIVE_FETCH_MODE)) {
        return deny(res, 401, 'unauthorized', '内部服务调用未授权。')
      }
      if (!LOOPBACK.has(req.socket?.remoteAddress ?? '')) return deny(res, 401, 'unauthorized', '内部服务调用未授权。')
      const expected = options.readServiceKey()
      if (!expected || !sameSecret(expected, serviceKey)) return deny(res, 401, 'unauthorized', '内部服务调用未授权。')
      req.headers[INTERNAL_SERVICE_HEADER] = 'agent'
      req.headers[LOCAL_KEY_HEADER] = options.localKey
      return next()
    }

    if (bypass.includes(path)) {
      req.headers[LOCAL_KEY_HEADER] = options.localKey
      return next()
    }

    const cookie = header(req, 'cookie')
    if (!hasSessionToken(cookie)) return deny(res, 401, 'loginRequired', '请先登录')
    let authenticated = false
    try {
      authenticated = await options.verifySession(cookie)
    } catch {
      authenticated = false
    }
    if (!authenticated) return deny(res, 401, 'loginRequired', '请先登录')
    req.headers[LOCAL_KEY_HEADER] = options.localKey
    next()
  }
}
