// Router-level auth gate for EVERY route except /login (ERP pages and the standalone Agent alike), not just menu hiding.
// - The first navigation waits for GET /api/auth/session; no business route resolves before the answer.
// - A failed check fails closed: protected routes go to /login, which shows the reason with a retry.
// - A 401 from any protected request (authEvents) signs out and replaces the current route with /login?redirect=...
// Nothing here reads a query flag or browser storage as proof of login.
import type { Component } from 'vue'
import type { RouteLocationNormalized, RouteLocationRaw, Router } from 'vue-router'
import { onSessionExpired } from './authEvents'
import { afterLoginPath, DEFAULT_AFTER_LOGIN, redirectQueryFor } from './redirect'
import { authState, ensureSession, isAuthenticated, markSignedOut } from './session'

export const LOGIN_ROUTE = 'login'

export function loginLocation(fullPath: string): RouteLocationRaw {
  return { name: LOGIN_ROUTE, query: redirectQueryFor(fullPath) }
}

/** Safe post-login target; a path that the (case-insensitive) router still resolves to /login falls back to overview. */
export function targetAfterLogin(router: Router, raw: unknown): string {
  const path = afterLoginPath(raw)
  return router.resolve(path).name === LOGIN_ROUTE ? DEFAULT_AFTER_LOGIN : path
}

/**
 * Wraps a lazy route component so its chunk is requested once: the auth gate may start it as soon as the visit is known
 * to be signed in, and the router reuses that same promise when it resolves the route. A rejected start is forgotten, so a
 * real navigation retries and still reports its own failure; no error is swallowed or turned into a navigation result.
 */
export function routeComponent(load: () => Promise<Component>): () => Promise<Component> {
  const started = new WeakMap<() => Promise<Component>, Promise<Component>>()
  return () => {
    const existing = started.get(load)
    if (existing !== undefined) return existing
    const request = load()
    started.set(load, request)
    request.catch(() => started.delete(load))
    return request
  }
}

let routePrefetcher: (name: string) => void = () => {}

/**
 * Registered by src/router/index.ts, so the nav rail can warm a page chunk on hover/focus without importing the router
 * module (which builds its history at import time). Before that registration, prefetching is a no-op.
 */
export function setRoutePrefetcher(handler: (name: string) => void): void {
  routePrefetcher = handler
}

/** Warms the page chunk of one route without navigating: same deduplicated loader, no guard, no API request. */
export function prefetchRoute(name: string): void {
  routePrefetcher(name)
}

/** The lazy component of the deepest matched record, if that record has not been resolved yet. */
function pendingComponent(to: RouteLocationNormalized): (() => Promise<Component>) | null {
  const component = to.matched.at(-1)?.components?.default as unknown
  return typeof component === 'function' ? (component as () => Promise<Component>) : null
}

export function installAuthGuard(router: Router): () => void {
  const removeGuard = router.beforeEach(async (to) => {
    const toLogin = to.name === LOGIN_ROUTE
    // Page code may start before this guard settles, but only for a session that is still authenticated right now: an
    // unknown session, a cached signed-out one, a locally expired one and markSignedOut() must never download a protected
    // page (a logged-out deep link would fetch and discard it). Mounting always waits for a positive answer, a start
    // happens at most once, and a failed start never becomes the navigation's result.
    const speculative = toLogin ? null : pendingComponent(to)
    let pageCodeStarted = false
    const startPageCode = (): void => {
      if (pageCodeStarted || speculative === null) return
      pageCodeStarted = true
      speculative().catch(() => {})
    }
    // Typical in-app navigation: the answer is already known and still authenticated. Both halves are required — `apply()`
    // marks a signed-out or locally expired session ready as well, and `refreshSession()` keeps the previous session and its
    // `authenticated` flag while it re-checks, so neither `status` nor `isAuthenticated()` alone proves a current login.
    if (authState.status === 'ready' && isAuthenticated()) startPageCode()
    try {
      await ensureSession()
    } catch {
      return toLogin ? true : loginLocation(to.fullPath)
    }
    const signedIn = isAuthenticated() // also expires a locally elapsed session
    // First navigation of a signed-in visit: the chunk now overlaps the page's dictionary slice instead of the session check.
    if (signedIn) startPageCode()
    if (toLogin) return signedIn ? targetAfterLogin(router, to.query.redirect) : true
    return signedIn ? true : loginLocation(to.fullPath)
  })

  let redirecting = false
  const stopListening = onSessionExpired(() => {
    // Signing out first makes App.vue unmount the shell / Agent at once (their unmount aborts in-flight requests and
    // streams); nothing is retried. Several parallel 401s lead to one redirect.
    markSignedOut()
    const current = router.currentRoute.value
    if (redirecting || current.name === LOGIN_ROUTE) return
    redirecting = true
    void router.replace(loginLocation(current.fullPath)).finally(() => {
      redirecting = false
    })
  })

  return () => {
    removeGuard()
    stopListening()
  }
}
