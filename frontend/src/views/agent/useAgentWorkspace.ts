// Workspace Next: authoritative summary (counts, metrics) and the two PERSISTENT master switches.
// The server is the only source of truth (nothing in browser storage); a stale revision (409) reloads and asks the user to repeat.
import { ref, shallowRef } from 'vue'
import { fetchWorkspace, saveWorkspacePreferences } from '../../api/agentWorkspace'
import type { WorkspacePreferences, WorkspaceView } from '../../types/agentWorkspace'
import { describeAgentError, isAborted, isConflict } from './agentModel'
import { nt } from './agentNextText'

export type WorkspaceSwitch = 'skillsEnabled' | 'knowledgeEnabled'

export function useAgentWorkspace() {
  const view = shallowRef<WorkspaceView | null>(null)
  const loading = ref(false)
  const error = ref('')
  const saving = ref<WorkspaceSwitch | null>(null)
  const switchError = ref('')
  let loadController: AbortController | null = null
  let saveController: AbortController | null = null

  async function load(): Promise<void> {
    loadController?.abort()
    const active = new AbortController()
    loadController = active
    loading.value = true
    try {
      const result = await fetchWorkspace(active.signal)
      if (active.signal.aborted) return
      view.value = result
      error.value = ''
    } catch (caught) {
      if (active.signal.aborted || isAborted(caught)) return
      error.value = describeAgentError(caught)
    } finally {
      if (loadController === active) { loadController = null; loading.value = false }
    }
  }

  /** Explicit click only. Never optimistic: the switch shows the saved server value until the PUT answers. */
  async function toggle(key: WorkspaceSwitch): Promise<void> {
    const current = view.value?.preferences
    if (!current || saving.value !== null) return
    const next: WorkspacePreferences = { ...current, [key]: !current[key] }
    const active = new AbortController()
    saveController = active
    saving.value = key
    switchError.value = ''
    try {
      const saved = await saveWorkspacePreferences(next, active.signal)
      if (active.signal.aborted || !view.value) return
      view.value = { ...view.value, preferences: saved }
    } catch (caught) {
      if (active.signal.aborted || isAborted(caught)) return
      if (isConflict(caught)) { switchError.value = nt('switchConflict'); await load() }
      else switchError.value = `${nt('switchFailed')}${describeAgentError(caught)}`
    } finally {
      if (saveController === active) { saveController = null; saving.value = null }
    }
  }

  function dispose(): void { loadController?.abort(); saveController?.abort() }

  return { view, loading, error, saving, switchError, load, toggle, dispose }
}
export type AgentWorkspaceState = ReturnType<typeof useAgentWorkspace>
