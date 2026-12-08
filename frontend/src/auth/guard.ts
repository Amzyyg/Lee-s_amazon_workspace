// Router-level auth gate for EVERY route except /login (ERP pages and the standalone Agent alike), not just menu hiding.
// - The first navigation waits for GET /api/auth/session; no business route resolves before the answer.
// - A failed check fails closed: protected routes go to /login, which shows the reason with a retry.
// - A 401 from any protected request (authEvents) signs out and replaces the current route with /login?redirect=...
// Nothing here reads a query flag or browser storage as proof of login.
import type { RouteLocationRaw, Router } from 'vue-router'
import { onSessionExpired } from './authEvents'
import { afterLoginPath, DEFAULT_AFTER_LOGIN, redirectQueryFor } from './redirect'
import { ensureSession, isAuthenticated, markSignedOut } from './session'

export const LOGIN_ROUTE = 'login'

export function loginLocation(fullPath: string): RouteLocationRaw {
  return { name: LOGIN_ROUTE, query: redirectQueryFor(fullPath) }
}

/** Safe post-login target; a path that the (case-insensitive) router still resolves to /login falls back to overview. */
export function targetAfterLogin(router: Router, raw: unknown): string {
  const path = afterLoginPath(raw)
  return router.resolve(path).name === LOGIN_ROUTE ? DEFAULT_AFTER_LOGIN : path
}

export function installAuthGuard(router: Router): () => void {
  const removeGuard = router.beforeEach(async (to) => {
    const toLogin = to.name === LOGIN_ROUTE
    try {
      await ensureSession()
    } catch {
      return toLogin ? true : loginLocation(to.fullPath)
    }
    const signedIn = isAuthenticated() // also expires a locally elapsed session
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
