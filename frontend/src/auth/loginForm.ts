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

export function useLoginForm(onSuccess: (session: AuthSession) => void) {
  const username = ref('')
  const password = ref('')
  const pending = ref(false)
  const failure = ref<LoginFailure | null>(null)
  /** The empty field of a local validation failure (focus target, aria-invalid). */
  const emptyField = ref<LoginField | null>(null)
  let controller: AbortController | null = null

  const errorKey = computed<MessageKey | null>(() => {
    const value = failure.value
    if (value === null || value === 'notConfigured') return null // shown by the page-level notice instead
    if (value === 'empty') return emptyField.value === 'password' ? 'auth.login.emptyPassword' : 'auth.login.emptyUsername'
    return FAILURE_KEYS[value]
  })

  function clearError(): void {
    failure.value = null
    emptyField.value = null
  }

  async function submit(): Promise<void> {
    if (pending.value) return // no duplicate attempts (Enter twice, double click)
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
      password.value = ''
      setSession(session)
      onSuccess(session)
    } catch (caught) {
      if (current.signal.aborted) return
      const reason: LoginFailure = caught instanceof AuthRequestError ? caught.failure : 'invalidResponse'
      if (reason === 'notConfigured') markNotConfigured()
      if (reason === 'invalidCredentials') password.value = ''
      failure.value = reason
    } finally {
      if (controller === current) {
        controller = null
        pending.value = false
      }
    }
  }

  function dispose(): void {
    controller?.abort()
    controller = null
    password.value = ''
  }

  return { username, password, pending, failure, emptyField, errorKey, submit, clearError, dispose }
}
