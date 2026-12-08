// Post-login return target (pure, no DOM). Only a same-app relative path is accepted; anything else falls back to the
// default (overview). Rejects protocol-relative (`//x`), backslash tricks (`/\x`), schemes, encoded external targets
// (`/%2F%2Fx`, `%5C`), control characters and the login page itself (no redirect loop).

export const LOGIN_PATH = '/login'
export const DEFAULT_AFTER_LOGIN = '/overview'
const MAX_LENGTH = 2048
const ORIGIN = 'http://app.invalid'

/** `//host`, any backslash, control characters, or a scheme-looking first segment (`/javascript:`, decoded `https:`). */
function unsafeText(text: string): boolean {
  return text.startsWith('//') || text.includes('\\') || /[\u0000-\u001f\u007f]/.test(text) || /^\/*[a-z][a-z0-9+.-]*:/i.test(text)
}

function isLoginPath(path: string): boolean {
  return /^\/login(?:[/?#]|$)/i.test(path)
}

/** The safe in-app path for `raw` (a `redirect` query value), or null when it must not be used. */
export function safeRedirectPath(raw: unknown): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_LENGTH) return null
  if (!value.startsWith('/') || unsafeText(value)) return null
  // Decode up to three layers: an encoded `//`, `\` or scheme must not survive into a later decode by anyone.
  let decoded = value
  for (let i = 0; i < 3; i += 1) {
    let next: string
    try {
      next = decodeURIComponent(decoded)
    } catch {
      return null
    }
    if (next === decoded) break
    decoded = next
    if (unsafeText(decoded)) return null
  }
  let url: URL
  try {
    url = new URL(value, ORIGIN)
  } catch {
    return null
  }
  if (url.origin !== ORIGIN) return null
  if (isLoginPath(url.pathname) || isLoginPath(decoded)) return null
  return `${url.pathname}${url.search}${url.hash}`
}

/** Where to go after a successful login (or when an authenticated user opens /login). */
export function afterLoginPath(raw: unknown): string {
  return safeRedirectPath(raw) ?? DEFAULT_AFTER_LOGIN
}

/** The `redirect` query to carry to /login for an intended route; the default landing is not worth carrying. */
export function redirectQueryFor(fullPath: string): Record<string, string> {
  const safe = safeRedirectPath(fullPath)
  return safe === null || safe === '/' ? {} : { redirect: safe }
}
