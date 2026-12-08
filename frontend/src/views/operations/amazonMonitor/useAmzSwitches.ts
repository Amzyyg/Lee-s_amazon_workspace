import { computed, getCurrentScope, onScopeDispose, ref, shallowRef } from 'vue'
import { putAmzAutomation, putAmzTargetEnabled } from '../../../api/amazonMonitor'
import { ApiError } from '../../../api/http'
import type { RequestHandle } from '../../../composables/useRequest'
import { t } from '../../../i18n'
import type { AmzOptions, AmzTarget } from '../../../types/amazonMonitor'
import { targetLabel } from './amazonMonitorModel'

interface Change { targetId: string | null; enabled: boolean; expectedRevision: string; label: string }

/** One explicit confirmation and at most one PUT. A reload never resubmits the change. */
export function useAmzSwitches(options: RequestHandle<null, AmzOptions>) {
  const pending = shallowRef<Change | null>(null)
  const busy = ref(false)
  const notice = ref('')
  const failed = ref(false)
  let controller: AbortController | null = null
  let disposed = false
  const disabledReason = computed(() => {
    if (options.phase.value !== 'success') return t('amz.switch.reloadRequired')
    if (!options.data.value?.configWritable) return t('amz.switch.notWritable')
    return ''
  })
  const globalReason = computed(() => disabledReason.value ||
    (options.data.value?.automationEnabled == null || options.data.value.automationRevision === null ? t('amz.switch.unknown') : ''))
  const locked = computed(() => busy.value || pending.value !== null)
  const confirmation = computed(() => {
    const change = pending.value
    if (!change) return ''
    if (change.targetId === null) return t(change.enabled ? 'amz.switch.confirmGlobalOn' : 'amz.switch.confirmGlobalOff')
    return t(change.enabled ? 'amz.switch.confirmTargetOn' : 'amz.switch.confirmTargetOff', { target: change.label })
  })

  function ask(target?: AmzTarget): void {
    if (locked.value || (target ? disabledReason.value : globalReason.value)) return
    const data = options.data.value
    if (!data) return
    // Always resolve the latest target in options, not a retained child/selector snapshot.
    const current = target ? data.targets.find(entry => entry.id === target.id) : null
    if (target && !current) return
    pending.value = current
      ? { targetId: current.id, enabled: !current.enabled, expectedRevision: current.revision, label: targetLabel(current) }
      : { targetId: null, enabled: !data.automationEnabled, expectedRevision: data.automationRevision!, label: '' }
  }
  function cancel(): void { if (!busy.value) pending.value = null }
  async function confirm(): Promise<void> {
    const change = pending.value
    if (!change || busy.value || disposed) return
    busy.value = true
    notice.value = ''
    failed.value = false
    const active = new AbortController()
    controller = active
    try {
      const body = { enabled: change.enabled, expectedRevision: change.expectedRevision }
      if (change.targetId === null) {
        const result = await putAmzAutomation(body, active.signal)
        if (disposed) return
        if (options.data.value) options.data.value = { ...options.data.value, ...result }
      } else {
        const result = await putAmzTargetEnabled(change.targetId, body, active.signal)
        if (disposed) return
        if (options.data.value) options.data.value = { ...options.data.value, targets: options.data.value.targets.map(entry => entry.id === result.id ? result : entry) }
      }
      notice.value = t('amz.switch.saved')
    } catch (caught) {
      if (disposed || active.signal.aborted) return
      failed.value = true
      const error = caught instanceof ApiError ? caught : null
      const unknown = error?.code === 'amazonMonitorWriteUnknown' || error?.kind === 'network' || error?.kind === 'invalid'
      if (error?.status === 409 || unknown) {
        notice.value = t(unknown ? 'amz.switch.resultUnknown' : error.code === 'amazonMonitorSettingInvalid' ? 'amz.switch.settingInvalid' : 'amz.switch.conflict')
        await options.run(null)
      } else {
        notice.value = error?.code === 'amazonMonitorConfigNotConfigured' ? t('amz.switch.notWritable') : error?.reason || t('amz.switch.failed')
      }
    } finally {
      if (!disposed) { pending.value = null; busy.value = false }
      controller = null
    }
  }
  if (getCurrentScope()) onScopeDispose(() => { disposed = true; controller?.abort() })
  return { pending, busy, notice, failed, disabledReason, globalReason, locked, confirmation, ask, cancel, confirm }
}
