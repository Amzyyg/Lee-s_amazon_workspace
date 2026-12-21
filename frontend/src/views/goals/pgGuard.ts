// Unsaved-edit navigation guard shared by PerformanceGoalsView and PgQuarterSheetPanel.
import { onBeforeUnmount, watch, type WatchSource } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { loadMessageBox } from '../../plugins/elementPlus'
import { t } from '../../i18n'

/** Resolves true only when the user explicitly confirms discarding unsaved edits. */
export async function confirmDiscard(): Promise<boolean> {
  try {
    const messageBox = await loadMessageBox()
    await messageBox.confirm(t('pg.guard.body'), t('pg.guard.title'), {
      confirmButtonText: t('pg.guard.discard'),
      cancelButtonText: t('pg.guard.keep'),
      type: 'warning',
    })
    return true
  } catch {
    return false
  }
}

/** Pure decision helper for route leave so guard logic can be unit-tested without a browser dialog. */
export async function decideRouteLeave(
  isDirty: boolean,
  isSaving: boolean,
  confirm: () => Promise<boolean> = confirmDiscard,
): Promise<boolean> {
  if (isSaving) return false
  if (!isDirty) return true
  return confirm()
}

/** Wires both Vue Router `onBeforeRouteLeave` and browser `beforeunload` while sheet drafts are dirty or saving. */
export function useUnsavedUnloadGuard(isDirty: WatchSource<boolean>, isSaving: WatchSource<boolean>): void {
  const getBool = (src: WatchSource<boolean>): boolean => (typeof src === 'function' ? src() : src.value)

  onBeforeRouteLeave(() => decideRouteLeave(getBool(isDirty), getBool(isSaving)))

  const handleBeforeUnload = (event: BeforeUnloadEvent): void => {
    event.preventDefault()
    event.returnValue = ''
  }

  watch(
    () => getBool(isDirty) || getBool(isSaving),
    (block) => {
      if (typeof window === 'undefined') return
      if (block) window.addEventListener('beforeunload', handleBeforeUnload)
      else window.removeEventListener('beforeunload', handleBeforeUnload)
    },
    { immediate: true },
  )

  onBeforeUnmount(() => {
    if (typeof window !== 'undefined') window.removeEventListener('beforeunload', handleBeforeUnload)
  })
}
