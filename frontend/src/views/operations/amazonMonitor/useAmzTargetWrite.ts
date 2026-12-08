import { computed, onBeforeUnmount, ref } from 'vue'
import { ApiError } from '../../../api/http'
import { t } from '../../../i18n'

// One confirmed write at a time. A conflict or unknown outcome can trigger a read, never a replay.
export function useAmzTargetWrite(reconcile: () => void) {
  const busy = ref(false), uncertain = ref(false), error = ref('')
  const locked = computed(() => busy.value || uncertain.value)
  let flight: AbortController | null = null
  onBeforeUnmount(() => flight?.abort())
  async function run<T>(submit: (signal: AbortSignal) => Promise<T>, done: (result: T) => void) {
    if (locked.value) return
    busy.value = true; error.value = ''
    const request = new AbortController(); flight = request
    try {
      const result = await submit(request.signal)
      if (!request.signal.aborted) done(result)
    } catch (cause) {
      if (request.signal.aborted) return
      const e = cause instanceof ApiError ? cause : null
      if (e?.code === 'amazonMonitorTargetExists') {
        error.value = t('amz.add.duplicate'); reconcile()
      } else if (e?.code === 'amazonMonitorRevisionConflict' || e?.status === 404) {
        uncertain.value = true; error.value = e.reason || t('amz.switch.conflict'); reconcile()
      } else if (!e || e.kind === 'network' || e.kind === 'invalid' || e.code === 'amazonMonitorWriteUnknown' || ((e.status ?? 0) >= 500 && e.code !== 'amazonMonitorUnavailable' && e.code !== 'amazonMonitorConfigNotConfigured')) {
        uncertain.value = true; error.value = t('amz.add.unknown'); reconcile()
      } else error.value = e.reason || t('amz.switch.failed')
    } finally { busy.value = false; flight = null }
  }
  return { run, busy, locked, error, uncertain }
}
