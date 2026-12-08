// Leaf module (no imports): the shared HTTP adapter and the Agent stream report "the server says the login is gone" here,
// and the router-level auth gate listens. Keeping it import-free avoids a router <-> http <-> auth cycle.

type Listener = () => void
const listeners = new Set<Listener>()

/** Subscribes to session expiry; returns the unsubscribe function. */
export function onSessionExpired(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * Called for a 401 from a PROTECTED (non-/auth) endpoint. Only the contract code `loginRequired`, or a 401 without any
 * code (e.g. a gateway answer), ends the session; a 401 carrying a different explicit code keeps its local meaning.
 * Returns true when the session was reported as expired.
 */
export function reportUnauthorized(status: number, body: unknown): boolean {
  if (status !== 401) return false
  const code = body !== null && typeof body === 'object' ? (body as Record<string, unknown>).code : undefined
  if (typeof code === 'string' && code !== 'loginRequired') return false
  for (const listener of [...listeners]) listener()
  return true
}
