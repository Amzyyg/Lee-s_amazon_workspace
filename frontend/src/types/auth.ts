// Single-admin login (fixed same-origin contract /api/auth, backend doc docs/admin-login.md).
// The session lives in an HttpOnly cookie; the browser never stores a password or token.

/** GET /api/auth/session and POST /api/auth/login (200) body. */
export interface AuthSession {
  /** False until the admin account is initialized on the host (local CLI); the login form stays disabled. */
  configured: boolean
  authenticated: boolean
  username: string | null
  /** ISO timestamp of the 12h session end; null when not authenticated. */
  expiresAt: string | null
}

/** Why a login attempt failed. `invalidResponse` covers a 200 that does not prove an authenticated session. */
export type LoginFailure = 'empty' | 'invalidCredentials' | 'notConfigured' | 'throttled' | 'unavailable' | 'network' | 'invalidResponse'
