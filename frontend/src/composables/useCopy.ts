// Clipboard copy with explicit success/failure state (DESIGN_APPROVAL 8.4).
import { getCurrentScope, onScopeDispose, ref, type Ref } from 'vue'
import { t } from '../i18n'
import { announce } from './useAnnouncer'

export type CopyStatus = 'idle' | 'copied' | 'failed'

export interface CopyHandle {
  status: Ref<CopyStatus>
  /** Text that failed to copy; shown in a manual-copy dialog. */
  manualText: Ref<string | null>
  copy: (text: string) => Promise<boolean>
  dismissManual: () => void
}

export function useCopy(): CopyHandle {
  const status = ref<CopyStatus>('idle')
  const manualText = ref<string | null>(null)
  let timer: ReturnType<typeof setTimeout> | null = null
  let disposed = false

  function clearTimer(): void {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }

  // The 2s "copied" reset must not outlive the owner (a table cell can unmount within it).
  if (getCurrentScope()) {
    onScopeDispose(() => {
      disposed = true
      clearTimer()
    })
  }

  async function copy(text: string): Promise<boolean> {
    clearTimer()
    try {
      if (!navigator.clipboard) throw new Error('Clipboard unavailable')
      await navigator.clipboard.writeText(text)
      status.value = 'copied'
      announce(t('copy.done'))
      // A write that settles after the owner was disposed still reports its result but schedules nothing.
      if (!disposed) {
        timer = setTimeout(() => {
          timer = null
          status.value = 'idle'
        }, 2000)
      }
      return true
    } catch {
      status.value = 'failed'
      manualText.value = text
      announce(t('copy.failed'))
      return false
    }
  }

  function dismissManual(): void {
    manualText.value = null
    status.value = 'idle'
  }

  return { status, manualText, copy, dismissManual }
}
