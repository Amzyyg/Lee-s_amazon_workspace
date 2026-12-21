// Login form state for LoginView (no DOM). One attempt at a time; the password lives only in this ref and is cleared on
// success, on a wrong-password answer and on unmount. Nothing is logged, stored or put in the URL.
import { computed, ref } from 'vue'
import { AuthRequestError, loginAdmin } from '../api/auth'
import type { MessageKey } from '../i18n'
import type { AuthSession, LoginFailure } from '../types/auth'
import { authState, markNotConfigured, setSession } from './session'

export type LoginField = 'username' | 'password'

const FAILURE_KEYS: Record<Exclude<LoginFailure, 'empty' | 'notConfigured'>, MessageKey> = {
  invalidCredentials: 'auth.login.invalidCredentials',
  throttled: 'auth.login.throttled',
  unavailable: 'auth.login.unavailable',
  network: 'auth.login.network',
  invalidResponse: 'auth.login.invalidResponse',
}

/** Message for a failed check of GET /session (shown with a retry); never claims anything about the credentials. */
export function checkFailureKey(failure: LoginFailure | null): MessageKey {
  if (failure === 'network') return 'auth.login.network'
  if (failure === 'throttled') return 'auth.login.throttled'
  if (failure === 'invalidResponse') return 'auth.login.invalidResponse'
  return 'auth.login.unavailable'
}

/** Formats remaining Retry-After seconds as zero-padded MM:SS. */
export function formatRetryCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds))
  const minutes = Math.floor(safe / 60)
  const seconds = safe % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export function useLoginForm(onSuccess: (session: AuthSession) => void) {
  const username = ref('')
  const password = ref('')
  const pending = ref(false)
  const failure = ref<LoginFailure | null>(null)
  /** The empty field of a local validation failure (focus target, aria-invalid). */
  const emptyField = ref<LoginField | null>(null)
  /** Active backend 429 Retry-After countdown in remaining whole seconds, or null when not throttled with Retry-After. */
  const retryAfterSeconds = ref<number | null>(null)
  let controller: AbortController | null = null
  let retryUntilMs: number | null = null
  let retryTimer: ReturnType<typeof setInterval> | null = null

  const retryLocked = computed(() => retryAfterSeconds.value !== null && retryAfterSeconds.value > 0)
  const retryCountdown = computed<string | null>(() =>
    retryAfterSeconds.value !== null && retryAfterSeconds.value > 0 ? formatRetryCountdown(retryAfterSeconds.value) : null,
  )

  const errorKey = computed<MessageKey | null>(() => {
    const value = failure.value
    if (value === null || value === 'notConfigured') return null // shown by the page-level notice instead
    if (value === 'empty') return emptyField.value === 'password' ? 'auth.login.emptyPassword' : 'auth.login.emptyUsername'
    return FAILURE_KEYS[value]
  })

  function clearRetryCountdown(): void {
    if (retryTimer !== null) {
      clearInterval(retryTimer)
      retryTimer = null
    }
    retryUntilMs = null
    retryAfterSeconds.value = null
  }

  function syncRetryCountdown(): void {
    if (retryUntilMs === null) {
      clearRetryCountdown()
      return
    }
    const remaining = Math.ceil((retryUntilMs - Date.now()) / 1000)
    if (remaining <= 0) {
      clearRetryCountdown()
      if (failure.value === 'throttled') failure.value = null
      return
    }
    retryAfterSeconds.value = remaining
  }

  function startRetryCountdown(seconds: number): void {
    clearRetryCountdown()
    const wholeSeconds = Math.ceil(seconds)
    if (!Number.isSafeInteger(wholeSeconds) || wholeSeconds <= 0) return
    retryUntilMs = Date.now() + wholeSeconds * 1000
    retryAfterSeconds.value = wholeSeconds
    retryTimer = setInterval(syncRetryCountdown, 250)
  }

  function clearError(): void {
    emptyField.value = null
    if (retryLocked.value) return
    failure.value = null
  }

  async function submit(): Promise<void> {
    if (retryUntilMs !== null) syncRetryCountdown()
    if (pending.value || retryLocked.value) return // no duplicate attempts or submissions during active Retry-After
    if (authState.session !== null && !authState.session.configured) return
    const name = username.value.trim()
    if (name === '' || password.value === '') {
      failure.value = 'empty'
      emptyField.value = name === '' ? 'username' : 'password'
      return
    }
    clearError()
    pending.value = true
    const current = new AbortController()
    controller = current
    try {
      const session = await loginAdmin(name, password.value, current.signal)
      if (current.signal.aborted) return
      clearRetryCountdown()
      password.value = ''
      setSession(session)
      onSuccess(session)
    } catch (caught) {
      if (current.signal.aborted) return
      const reason: LoginFailure = caught instanceof AuthRequestError ? caught.failure : 'invalidResponse'
      if (reason === 'notConfigured') markNotConfigured()
      if (reason === 'invalidCredentials') password.value = ''
      if (reason === 'throttled' && caught instanceof AuthRequestError && caught.retryAfterSeconds !== null) {
        startRetryCountdown(caught.retryAfterSeconds)
      }
      failure.value = reason
    } finally {
      if (controller === current) {
        controller = null
        pending.value = false
      }
    }
  }

  function dispose(): void {
    clearRetryCountdown()
    controller?.abort()
    controller = null
    password.value = ''
  }

  return {
    username,
    password,
    pending,
    failure,
    emptyField,
    errorKey,
    retryAfterSeconds,
    retryLocked,
    retryCountdown,
    submit,
    clearError,
    dispose,
  }
}
