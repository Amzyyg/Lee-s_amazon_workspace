// Shared single-admin login state for the whole app (ERP shell + standalone Agent). One module-level reactive object:
// the router gate, App.vue, the login page and the logout controls all read the same state, so one login serves both.
// The browser only knows what GET /api/auth/session says; the cookie itself is HttpOnly and never stored or read here.
import { reactive, readonly } from 'vue'
import { AuthRequestError, fetchAuthSession, logoutAdmin, type AuthFailure } from '../api/auth'
import type { AuthSession } from '../types/auth'

export type AuthStatus = 'unknown' | 'checking' | 'ready' | 'error'

interface AuthState {
  status: AuthStatus
  /** Last session the server confirmed (or the signed-out state derived from a 401 / logout / local expiry). */
  session: AuthSession | null
  /** Why the last session check failed (status 'error'); the login page shows it with a retry. */
  checkFailure: AuthFailure | null
  /** Convenience flag for templates: a server-confirmed, not locally expired login. */
  authenticated: boolean
}

const state = reactive<AuthState>({ status: 'unknown', session: null, checkFailure: null, authenticated: false })

/** Read-only view for components. Mutations go through the functions below. */
export const authState = readonly(state)

let inflight: Promise<AuthSession> | null = null

function apply(session: AuthSession): void {
  state.session = session
  state.status = 'ready'
  state.checkFailure = null
  state.authenticated = session.authenticated
}

/** Session check: fetched once (first navigation) and again only on an explicit `refreshSession()`. Concurrent calls share one request. */
export function ensureSession(): Promise<AuthSession> {
  if (state.status === 'ready' && state.session) return Promise.resolve(state.session)
  if (state.status === 'error') return Promise.reject(new AuthRequestError(state.checkFailure ?? 'unavailable'))
  return refreshSession()
}

/** Explicit re-check (initial load, login-page retry). Failure leaves the app signed out (fail closed) with a visible reason. */
export function refreshSession(): Promise<AuthSession> {
  if (inflight) return inflight
  state.status = 'checking'
  const controller = new AbortController()
  inflight = fetchAuthSession(controller.signal)
    .then((session) => {
      apply(session)
      return session
    })
    .catch((caught: unknown) => {
      state.status = 'error'
      state.checkFailure = caught instanceof AuthRequestError ? caught.failure : 'invalidResponse'
      state.authenticated = false
      throw caught
    })
    .finally(() => {
      inflight = null
    })
  return inflight
}

/** Successful POST /login: the returned body is the new session. */
export function setSession(session: AuthSession): void {
  apply(session)
}

/** The server ended the login (401, logout, local expiry). Keeps `configured` so the login form stays usable. */
export function markSignedOut(): void {
  const configured = state.session?.configured ?? true
  apply({ configured, authenticated: false, username: null, expiresAt: null })
}

/** POST /login answered 503 adminNotConfigured: the form is disabled with the local-initialization notice. */
export function markNotConfigured(): void {
  apply({ configured: false, authenticated: false, username: null, expiresAt: null })
}

/** Signed in and not past the server-given `expiresAt`. A locally elapsed session is signed out here (checked on navigation). */
export function isAuthenticated(now: number = Date.now()): boolean {
  const session = state.session
  if (!state.authenticated || !session?.authenticated) return false
  if (session.expiresAt !== null && Date.parse(session.expiresAt) <= now) {
    markSignedOut()
    return false
  }
  return true
}

// ---------------------------------------------------------------- logout

/**
 * A screen with a running paid operation (the Agent stream) registers how to detect and stop it, so logout can use the
 * EXISTING stop request first instead of leaving an orphaned run. Returns the unregister function.
 */
export interface RunningWork {
  isRunning: () => boolean
  stop: () => Promise<void>
}
let runningWork: RunningWork | null = null

export function registerRunningWork(work: RunningWork): () => void {
  runningWork = work
  return () => {
    if (runningWork === work) runningWork = null
  }
}

export function hasRunningWork(): boolean {
  return runningWork?.isRunning() === true
}

export async function stopRunningWork(): Promise<void> {
  const work = runningWork
  if (work?.isRunning()) await work.stop()
}

let logoutInflight: Promise<void> | null = null

/**
 * POST /logout. On success the local state is signed out (the caller then routes to /login); on failure the login is
 * kept and the error is rethrown for the caller to show. Persisted conversations/settings are server data and untouched.
 */
export function logout(): Promise<void> {
  if (logoutInflight) return logoutInflight
  const controller = new AbortController()
  logoutInflight = logoutAdmin(controller.signal)
    .then(() => markSignedOut())
    .finally(() => {
      logoutInflight = null
    })
  return logoutInflight
}

/** Test-only reset of the module state. */
export function resetAuthStateForTests(): void {
  inflight = null
  logoutInflight = null
  runningWork = null
  state.status = 'unknown'
  state.session = null
  state.checkFailure = null
  state.authenticated = false
}
