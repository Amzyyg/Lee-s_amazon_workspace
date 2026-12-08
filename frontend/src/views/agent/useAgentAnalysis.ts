// Analysis methods: explicit selector state for the chat composer (docs/agent/ANALYSIS-METHODS-CONTRACT.md).
// - Opening the selector (explicit click) is the ONLY thing that loads the catalog: a local agent-service GET, never a business request.
// - Choosing a method only remembers its id for the NEXT message. It sends nothing and grants no tool, scope or data access.
// - The selection is captured per request, consumed when the service accepts the send (stream `start`), kept when the send is
//   refused before the run started, and dropped on a conversation switch / new draft / unmount, so it can never leak across sessions.
import { computed, ref, shallowRef } from 'vue'
import { fetchAnalysisMethods } from '../../api/agent'
import type { AnalysisMethod, AnalysisMethodRef } from '../../types/agent'
import { describeAgentError, isAborted } from './agentModel'

export function useAgentAnalysis(locked: () => boolean) {
  const open = ref(false)
  /** null = never loaded. The catalog is workspace-level (not conversation data), so it survives a conversation switch. */
  const methods = shallowRef<AnalysisMethod[] | null>(null)
  const loading = ref(false)
  const error = ref('')
  /** The method chosen for the next message (null = ordinary chat). */
  const selectedId = ref<string | null>(null)
  /** The method whose blueprint is shown in the selector (browsing never selects). */
  const previewId = ref<string | null>(null)
  /** Label of the method captured for the request in flight; shown in the pending user bubble. */
  const pendingMethod = shallowRef<AnalysisMethodRef | null>(null)
  let controller: AbortController | null = null
  let epoch = 0

  const selected = computed(() => methods.value?.find((method) => method.id === selectedId.value) ?? null)
  const previewed = computed(() => methods.value?.find((method) => method.id === (previewId.value ?? selectedId.value)) ?? null)

  async function load(): Promise<void> {
    if (loading.value) return
    const active = new AbortController()
    controller = active
    const token = ++epoch
    loading.value = true
    error.value = ''
    try {
      const result = await fetchAnalysisMethods(active.signal)
      if (active.signal.aborted || token !== epoch) return
      methods.value = result
      // A catalog that no longer lists the chosen / previewed id must not leave a dangling selection behind.
      if (selectedId.value !== null && !result.some((method) => method.id === selectedId.value)) selectedId.value = null
      if (previewId.value !== null && !result.some((method) => method.id === previewId.value)) previewId.value = null
    } catch (caught) {
      if (active.signal.aborted || token !== epoch || isAborted(caught)) return
      error.value = describeAgentError(caught, 'agent.analysis.loadFailed')
    } finally {
      if (token === epoch) {
        loading.value = false
        if (controller === active) controller = null
      }
    }
  }

  /** Explicit click on the "Analysis method" entry. The first opening loads the catalog; closing never cancels a selection. */
  function toggle(): void {
    open.value = !open.value
    if (open.value && methods.value === null && !loading.value) void load()
  }

  function close(): void {
    open.value = false
  }

  /** Browse a blueprint without selecting it. */
  function preview(id: string): void {
    if (methods.value?.some((method) => method.id === id)) previewId.value = id
  }

  /** Select a method for the next message, or null for ordinary chat. Frozen while a reply runs. */
  function choose(id: string | null): void {
    if (locked()) return
    if (id !== null && !methods.value?.some((method) => method.id === id)) return
    selectedId.value = id
    previewId.value = id ?? previewId.value
  }

  /** At send time: the id to put into the request (null = ordinary chat), and the label to show in the pending bubble. */
  function capture(): string | null {
    const method = selected.value
    // The ACTUAL version shown in the catalog is the one that is sent (and kept in the stored message ref); never a hardcoded 1.
    pendingMethod.value = method ? { id: method.id, version: method.version, title: method.title } : null
    return method ? method.id : null
  }

  /**
   * The catalog changed (a method was saved): read it again. It never selects anything: an existing selection stays, a vanished one is dropped by
   * load(). Without a loaded catalog there is nothing to refresh (the next explicit open loads it).
   */
  async function refresh(): Promise<void> {
    if (methods.value === null && !open.value) return
    if (loading.value) {
      controller?.abort()
      loading.value = false
    }
    await load()
  }

  /** The service accepted the send (stream `start`): the method now lives in the stored user message, so the composer selection ends. */
  function accepted(): void {
    selectedId.value = null
    previewId.value = null
    open.value = false
  }

  /** The request ended or was cancelled: the pending label goes away; an UNACCEPTED selection is kept so a refused send can be repeated. */
  function finish(): void {
    pendingMethod.value = null
  }

  /** A different conversation / a new draft: drop selection, pending label and any in-flight catalog read. The loaded catalog stays. */
  function reset(): void {
    epoch += 1
    controller?.abort()
    controller = null
    loading.value = false
    error.value = ''
    open.value = false
    selectedId.value = null
    previewId.value = null
    pendingMethod.value = null
  }

  function dispose(): void {
    reset()
  }

  return { open, methods, loading, error, selectedId, previewId, pendingMethod, selected, previewed, load, refresh, toggle, close, preview, choose, capture, accepted, finish, reset, dispose }
}
export type AgentAnalysisState = ReturnType<typeof useAgentAnalysis>
