// Explicit configuration write state (DESIGN.md 7.1). One action at a time; the server message is shown as returned
// (400/404 detail, 409 reason, 503 reason). A 503 marks configuration writes as unavailable until the drawer reopens.
import { ref, shallowRef } from 'vue'
import { ApiError, toApiError } from '../../api/http'
import { t } from '../../i18n'
import { blockLabel } from './operationsFormat'

export function writeErrorText(error: ApiError): string {
  if (error.kind === 'unavailable') return error.reason ?? t('state.unavailable.noReason')
  if (error.status === 409) return error.reason ?? blockLabel(error.code)
  if (error.kind === 'http') return error.detail ?? error.reason ?? `HTTP ${error.status ?? '?'}`
  return error.reason ?? error.message
}

export function useWriteAction(onUnavailable: (reason: string) => void) {
  const busy = ref(false)
  const error = shallowRef<string | null>(null)

  async function run<T>(action: (signal: AbortSignal) => Promise<T>): Promise<T | null> {
    if (busy.value) return null
    busy.value = true
    error.value = null
    try {
      return await action(new AbortController().signal)
    } catch (caught) {
      const apiError = toApiError(caught)
      if (apiError.kind === 'unavailable') onUnavailable(writeErrorText(apiError))
      error.value = `${t('ops.write.failed')}：${writeErrorText(apiError)}`
      return null
    } finally {
      busy.value = false
    }
  }

  return { busy, error, run }
}
