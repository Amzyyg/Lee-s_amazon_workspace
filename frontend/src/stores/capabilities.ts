// Server-owned capability flags for simulation actions (AC-ADV-49).
import { defineStore } from 'pinia'
import { fetchCapabilities } from '../api/capabilities'
import type { CapabilityKey } from '../api/endpoints'
import { useRequest } from '../composables/useRequest'
import { t } from '../i18n'

export interface GateState {
  disabled: boolean
  /** Always shown as visible text under the control when disabled. */
  reason: string | null
}

export const useCapabilityStore = defineStore('capabilities', () => {
  const request = useRequest(fetchCapabilities)

  function ensureLoaded(): void {
    if (request.phase.value === 'idle') void request.run(null)
  }

  function gate(key: CapabilityKey): GateState {
    const list = request.data.value
    if (list === null) {
      if (request.phase.value === 'error') return { disabled: true, reason: t('capability.loadFailed') }
      return { disabled: true, reason: t('capability.checking') }
    }
    const capability = list.find((entry) => entry.key === key)
    if (!capability) return { disabled: true, reason: t('capability.notDeclared') }
    if (!capability.available) {
      return { disabled: true, reason: capability.unavailableReason ?? t('capability.unavailableNoReason') }
    }
    return { disabled: false, reason: null }
  }

  return { phase: request.phase, error: request.error, ensureLoaded, retry: request.retry, gate }
})
