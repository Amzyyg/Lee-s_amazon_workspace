// State of the "execution limits" section of /agent/settings. The draft is only ever sent by the explicit `save()`;
// it is never part of a channel/default write, and reading or saving never calls a model.
import { computed, reactive, ref, type Ref, type ShallowRef } from 'vue'
import { DEFAULT_RUN_LIMITS, type RunLimitKey, type Settings, type SettingsWrite } from '../../types/agent'
import {
  buildRunLimitsWrite,
  draftFromRunLimits,
  runLimitsDraftDirty,
  validateRunLimitsDraft,
} from './agentRunLimits'

/** Same contract as the page's `persist`: resolves true only when the service accepted and returned the new settings. */
export type PersistSettings = (body: SettingsWrite, onError: (message: string) => void) => Promise<boolean>

export function useAgentRunLimits(settings: Readonly<ShallowRef<Settings | null>>, busy: Readonly<Ref<boolean>>, persist: PersistSettings) {
  const draft = reactive(draftFromRunLimits(DEFAULT_RUN_LIMITS))
  const error = ref('')
  const saved = ref(false)
  const saving = ref(false)

  const issues = computed(() => validateRunLimitsDraft(draft))
  const dirty = computed(() => settings.value !== null && runLimitsDraftDirty(draft, settings.value.runLimits))
  const canSave = computed(() => settings.value !== null && !busy.value && dirty.value && issues.value.length === 0)

  /** Replaces the draft with the stored values (page load, reload, conflict reload, or after the limits were saved). */
  function sync(): void {
    const current = settings.value
    Object.assign(draft, draftFromRunLimits(current?.runLimits ?? DEFAULT_RUN_LIMITS))
    saved.value = false
  }

  function clearMessages(): void {
    error.value = ''
    saved.value = false
  }

  function setValue(key: RunLimitKey, value: string): void {
    draft[key].value = value
    clearMessages()
  }

  function setUnlimited(key: RunLimitKey, unlimited: boolean): void {
    draft[key].unlimited = unlimited
    clearMessages()
  }

  function restoreDefaults(): void {
    Object.assign(draft, draftFromRunLimits(DEFAULT_RUN_LIMITS))
    clearMessages()
  }

  /** Explicit save of the three limits together with the saved channels/default (unchanged). Returns true when accepted. */
  async function save(): Promise<boolean> {
    const current = settings.value
    if (!current || busy.value) return false
    const body = buildRunLimitsWrite(current, draft)
    if (!body) return false
    clearMessages()
    saving.value = true
    try {
      const ok = await persist(body, (message) => (error.value = message))
      if (ok) saved.value = true
      return ok
    } finally {
      saving.value = false
    }
  }

  return { draft, error, saved, saving, issues, dirty, canSave, sync, clearMessages, setValue, setUnlimited, restoreDefaults, save }
}
