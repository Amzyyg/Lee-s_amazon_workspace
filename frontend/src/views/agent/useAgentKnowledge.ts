import { computed, reactive, ref, shallowRef } from 'vue'
import {
  confirmAgentKnowledge,
  createAgentKnowledge,
  fetchAgentKnowledge,
  retireAgentKnowledge,
  updateAgentKnowledge,
} from '../../api/agent'
import { ApiError } from '../../api/http'
import { t, type MessageKey } from '../../i18n'
import type { BusinessScope, Conversation, KnowledgeEntry, KnowledgeList, KnowledgeSelection, KnowledgeStatus } from '../../types/agent'
import { isAborted } from './agentModel'
import {
  describeKnowledgeError, draftFromEntry, dropSelectionFor, emptyKnowledgeDraft, entriesForRefs, entryMatchesScope,
  knowledgeContextKey, knowledgeListMatchesScope, knowledgeRefsToSend, pruneKnowledgeSelection, toggleKnowledgeSelection,
  upsertKnowledgeEntry, validateKnowledgeDraft,
} from './agentKnowledge'

interface Dependencies {
  session: () => Conversation | null
  /** The scope in force: the conversation's own, or the confirmed draft scope a not-yet-created conversation will be created with. */
  scope: () => BusinessScope | null
  locked: () => boolean
  /** Returns the current conversation or creates an EMPTY one from the already confirmed bound draft. Only called from an explicit Load. */
  ensureSession: (signal: AbortSignal) => Promise<Conversation>
}

interface Loaded {
  sessionId: string
  /** Identity + cutoff the list was loaded for. A different key (scope edited on an empty session) makes the list inert. */
  contextKey: string
  list: KnowledgeList
}

interface Editing {
  id: string
  version: number
}

/**
 * Conversation-local goals/constraints UI state. No request on construction, opening the panel, switching project/session or
 * changing a selection: only the explicit Load / Save / Confirm / Retire actions call the API, one at a time, never retried.
 */
export function useAgentKnowledge(deps: Dependencies) {
  const loaded = shallowRef<Loaded | null>(null)
  const draft = reactive(emptyKnowledgeDraft())
  const editing = ref<Editing | null>(null)
  const selected = ref<KnowledgeSelection[]>([])
  const pendingEntries = shallowRef<KnowledgeEntry[]>([])
  const loading = ref(false)
  const mutating = ref(false)
  const error = ref('')
  const needsReload = ref(false)
  const notice = ref('')
  const issues = ref<string[]>([])
  let epoch = 0
  let loadController: AbortController | null = null
  let mutationController: AbortController | null = null

  const busy = computed(() => loading.value || mutating.value)
  /** The loaded list, but only while it still belongs to the visible conversation and its exact identity + cutoff. */
  const list = computed<KnowledgeList | null>(() => {
    const current = deps.session()
    const state = loaded.value
    if (!state || !current || state.sessionId !== current.id) return null
    return state.contextKey === knowledgeContextKey(current.businessScope) ? state.list : null
  })

  function resetForm(): void {
    Object.assign(draft, emptyKnowledgeDraft())
    editing.value = null
    issues.value = []
  }
  /** The conversation or its identity/cutoff actually changed: list, selection and form belong to the old context. An unsaved form is discarded VISIBLY. */
  function reset(): void {
    const discarded = editing.value !== null || draft.title !== '' || draft.content !== '' || draft.source !== '' || draft.validFrom !== '' || draft.validTo !== ''
    epoch++
    loadController?.abort(); mutationController?.abort()
    loadController = null; mutationController = null
    loaded.value = null
    selected.value = []; pendingEntries.value = []
    resetForm()
    loading.value = false; mutating.value = false
    error.value = ''; needsReload.value = false; notice.value = discarded ? t('agent.knowledge.notice.discarded') : ''
  }
  function fail(caught: unknown, fallback: MessageKey, mutation: boolean): void {
    const described = describeKnowledgeError(caught, fallback, mutation)
    error.value = described.message
    needsReload.value = described.reload
  }

  /** Explicit action. Without a session it creates an EMPTY conversation from the confirmed bound draft first; ordinary chats never get here. */
  async function load(): Promise<void> {
    if (deps.locked() || busy.value) return
    if (deps.scope() === null) { error.value = t('agent.knowledge.err.scopeRequired'); needsReload.value = false; return }
    const token = epoch
    const controller = new AbortController(); loadController = controller
    loading.value = true; error.value = ''; notice.value = ''; needsReload.value = false
    try {
      const current = await deps.ensureSession(controller.signal)
      if (controller.signal.aborted || token !== epoch || deps.session()?.id !== current.id) return
      const bound = current.businessScope
      if (bound === null) throw new ApiError('http', 'HTTP 409', 409, 'knowledgeScopeRequired', 'knowledgeScopeRequired')
      const result = await fetchAgentKnowledge(current.id, controller.signal)
      if (controller.signal.aborted || token !== epoch || deps.session()?.id !== current.id) return
      // A list for another identity/cutoff is a protocol error: it is never displayed or made selectable.
      if (!knowledgeListMatchesScope(result, bound)) throw new ApiError('invalid', 'Knowledge list does not match the conversation scope')
      loaded.value = { sessionId: current.id, contextKey: knowledgeContextKey(bound)!, list: result }
      // Reconciliation only removes: a selection survives solely if its exact version is still the latest and still applicable.
      selected.value = pruneKnowledgeSelection(selected.value, result)
      const edit = editing.value
      if (edit && result.items.find((item) => item.id === edit.id)?.version !== edit.version) {
        resetForm()
        error.value = t('agent.knowledge.err.editStale')
      }
    } catch (caught) {
      if (!controller.signal.aborted && token === epoch && !isAborted(caught)) fail(caught, 'agent.knowledge.err.load', false)
    } finally {
      if (loadController === controller) { loadController = null; loading.value = false }
    }
  }

  /** Common single-flight mutation: validates the answer against the request and updates ONLY the matching entry of the loaded list. */
  async function mutate(
    request: (sessionId: string, signal: AbortSignal) => Promise<KnowledgeEntry>,
    expect: { id: string | null; status: KnowledgeStatus; after: number },
    noticeKey: MessageKey,
  ): Promise<boolean> {
    if (deps.locked() || busy.value) return false
    const current = deps.session()
    const scope = current?.businessScope ?? null
    if (!current || scope === null || list.value === null) return false
    const token = epoch
    const controller = new AbortController(); mutationController = controller
    mutating.value = true; error.value = ''; notice.value = ''; needsReload.value = false
    try {
      const entry = await request(current.id, controller.signal)
      if (controller.signal.aborted || token !== epoch || deps.session()?.id !== current.id) return false
      if (!entryMatchesScope(entry, scope) || (expect.id !== null && entry.id !== expect.id) || entry.status !== expect.status || entry.version <= expect.after) {
        throw new ApiError('invalid', 'Knowledge response does not match the request')
      }
      const state = loaded.value
      if (state && state.sessionId === current.id) loaded.value = { ...state, list: upsertKnowledgeEntry(state.list, entry) }
      // The id now has a newer version: an earlier selection is stale and the fresh version is never auto-selected.
      selected.value = dropSelectionFor(selected.value, entry.id)
      if (editing.value?.id === entry.id) resetForm()
      notice.value = t(noticeKey, { title: entry.title, version: entry.version })
      return true
    } catch (caught) {
      if (!controller.signal.aborted && token === epoch && !isAborted(caught)) fail(caught, 'agent.knowledge.err.mutate', true)
      return false
    } finally {
      if (mutationController === controller) { mutationController = null; mutating.value = false }
    }
  }

  function startEdit(entry: KnowledgeEntry): void {
    if (deps.locked() || busy.value) return
    const state = list.value
    if (!state || state.items.find((item) => item.id === entry.id)?.version !== entry.version) return
    Object.assign(draft, draftFromEntry(entry))
    editing.value = { id: entry.id, version: entry.version }
    issues.value = []; error.value = ''; notice.value = ''; needsReload.value = false
  }
  function cancelEdit(): void {
    if (!mutating.value) resetForm()
  }

  /** Save as a DRAFT: create, or the next version of the edited entry against its exact original version. Never confirms. */
  async function save(): Promise<void> {
    if (deps.locked() || busy.value || list.value === null) return
    const validation = validateKnowledgeDraft(draft)
    issues.value = validation.issues.map((issue) => t(issue.key, issue.params))
    const write = validation.write
    if (!write) return
    const edit = editing.value
    if (edit) {
      await mutate((id, signal) => updateAgentKnowledge(id, edit.id, edit.version, write, signal), { id: edit.id, status: 'draft', after: edit.version }, 'agent.knowledge.notice.updated')
    } else {
      if (await mutate((id, signal) => createAgentKnowledge(id, write, signal), { id: null, status: 'draft', after: 0 }, 'agent.knowledge.notice.created')) resetForm()
    }
  }
  async function confirm(entry: KnowledgeEntry): Promise<void> {
    if (entry.status !== 'draft') return
    await mutate((id, signal) => confirmAgentKnowledge(id, entry.id, entry.version, signal), { id: entry.id, status: 'confirmed', after: entry.version }, 'agent.knowledge.notice.confirmed')
  }
  async function retire(entry: KnowledgeEntry): Promise<void> {
    if (entry.status === 'retired') return
    await mutate((id, signal) => retireAgentKnowledge(id, entry.id, entry.version, signal), { id: entry.id, status: 'retired', after: entry.version }, 'agent.knowledge.notice.retired')
  }

  function toggle(entry: KnowledgeEntry): void {
    const state = list.value
    if (deps.locked() || busy.value || !state) return
    const next = toggleKnowledgeSelection(selected.value, entry, state)
    selected.value = next.selected
    error.value = next.limited ? t('agent.knowledge.err.selectionLimit') : ''
    needsReload.value = false
  }

  /** Send time: the exact refs (latest selectable versions only) plus their full records for the pending bubble. Selection stays until accepted(). */
  function capture(): KnowledgeSelection[] {
    const refs = knowledgeRefsToSend(selected.value, list.value)
    pendingEntries.value = entriesForRefs(refs, list.value)
    return refs
  }
  /** The service started the run (stream `start`): the snapshots now live in the persisted message, so the selection is consumed. */
  function accepted(): void { selected.value = [] }
  function finish(): void { pendingEntries.value = [] }
  /** The host refused the send because of the selection: keep it, say why, and ask for an explicit reload (no silent drop/refresh). */
  function rejectedBySend(message: string): void {
    error.value = message
    needsReload.value = true
  }

  return { loaded, list, draft, editing, selected, pendingEntries, loading, mutating, busy, error, needsReload, notice, issues, reset, load, startEdit, cancelEdit, save, confirm, retire, toggle, capture, accepted, finish, rejectedBySend }
}
