import { computed, reactive, ref, shallowRef } from 'vue'
import { activateAgentLibrary, createAgentLibrary, fetchAgentLibrary, fetchMemoryHistory, retireAgentLibrary, updateAgentLibrary, type LibraryCreateTarget } from '../../api/agent'
import { ApiError } from '../../api/http'
import { t, type MessageKey } from '../../i18n'
import type { BusinessScope, Conversation, LibraryCollection, LibraryEntry, LibraryList, LibraryRef, LibraryScope, LibraryStatus } from '../../types/agent'
import { isAborted } from './agentModel'
import {
  describeLibraryError, draftFromLibraryEntry, dropLibrarySelectionFor, emptyLibraryDraft, emptyMemoryFields, entriesForLibraryRefs, isLibraryDraftDirty,
  isLibrarySelectable, libraryFamily, libraryMaxSelected, libraryRefsToSend, libraryScopeOf, memoryFieldsOf, memoryWriteExtras, pruneLibrarySelection, sameLibraryScope,
  toggleLibrarySelection, upsertLibraryEntry, validateLibraryDraft, type MemoryFields,
} from './agentLibrary'

interface Dependencies {
  collection: LibraryCollection
  /** The visible saved conversation, or null for a not-yet-created draft. Only a business memory needs it (as the scope source). */
  session: () => Conversation | null
  /** The scope in force (the conversation's own, or the confirmed draft scope). Decides which memories are selectable for the next send. */
  scope: () => BusinessScope | null
  /** Panel-wide lock (sending, stopping, loading a conversation, pending attach/scope write ...). */
  locked: () => boolean
}

interface Editing {
  id: string
  version: number
}

/**
 * Workspace-level memories OR text-only skills UI state (one instance per collection). No request on construction, opening a view or
 * panel, switching conversation or changing a selection: only the explicit Load / Save / Activate / Retire actions call the API, one at a
 * time, never retried. The list is workspace-wide, so it survives conversation switches; the SELECTION belongs to one conversation/scope
 * and is reset by the owner (`resetSelection`) on an actual session or scope change.
 */
export function useAgentLibrary(deps: Dependencies) {
  const { collection } = deps
  const family = libraryFamily(collection)
  const max = libraryMaxSelected(collection)
  const list = shallowRef<LibraryList | null>(null)
  const draft = reactive(emptyLibraryDraft())
  const editing = ref<Editing | null>(null)
  const selected = ref<LibraryRef[]>([])
  const pendingEntries = shallowRef<LibraryEntry[]>([])
  const loading = ref(false)
  const mutating = ref(false)
  const error = ref('')
  const needsReload = ref(false)
  const notice = ref('')
  const issues = ref<string[]>([])
  /** Memories only (API §4): purpose / validity / explicit keep-active, kept beside the legacy draft so other collections are untouched. */
  const memory = reactive<MemoryFields>(emptyMemoryFields())
  let memoryBase: MemoryFields = emptyMemoryFields()
  /** Read-only revision history of ONE memory (GET only, explicit click). */
  const history = shallowRef<{ id: string; items: LibraryEntry[] } | null>(null)
  const historyLoading = ref(false)
  const historyError = ref('')
  let historyController: AbortController | null = null
  let epoch = 0
  let loadController: AbortController | null = null
  let mutationController: AbortController | null = null

  const busy = computed(() => loading.value || mutating.value)
  /** Where a business memory would be created: an existing, idle conversation that already carries a bound scope. Never a draft. */
  const businessTarget = computed<{ sessionId: string; scope: LibraryScope } | null>(() => {
    const current = deps.session()
    const scope = libraryScopeOf(current?.businessScope ?? null)
    return current && scope && current.state === 'idle' ? { sessionId: current.id, scope } : null
  })
  /** Active entries that are compatible with the conversation (or draft) scope: what the chat selector offers. */
  const selectable = computed<LibraryEntry[]>(() => (list.value?.items ?? []).filter((item) => isLibrarySelectable(item, deps.scope())))

  function resetForm(): void {
    Object.assign(draft, emptyLibraryDraft())
    Object.assign(memory, emptyMemoryFields())
    memoryBase = emptyMemoryFields()
    editing.value = null
    issues.value = []
  }
  /**
   * Session or scope actually changed: the selection (and any pending snapshot) no longer applies. The list and the unsaved TEXT stay.
   * A NEW memory drafted for "the open conversation's business scope" must not silently follow the user into another conversation, so that
   * scope choice is cleared (text kept) and the user is told to choose again. An edit of an existing record has an immutable scope: untouched.
   */
  function resetSelection(): void {
    selected.value = []
    pendingEntries.value = []
    if (collection === 'memories' && editing.value === null && draft.scopeMode === 'business') {
      draft.scopeMode = ''
      notice.value = t('agent.memory.scopeReselect')
    }
  }
  /** Unmount: cancel everything in flight and discard late answers. */
  function dispose(): void {
    epoch++
    loadController?.abort(); mutationController?.abort(); historyController?.abort()
    loadController = null; mutationController = null; historyController = null
    loading.value = false; mutating.value = false; historyLoading.value = false
  }
  function fail(caught: unknown, fallback: MessageKey, mutation: boolean): void {
    const described = describeLibraryError(caught, fallback, mutation)
    error.value = described.message
    needsReload.value = described.reload
  }

  /** Explicit action. Fetches the workspace list (all scopes and statuses); never creates a session and never selects anything. */
  async function load(): Promise<void> {
    if (deps.locked() || busy.value) return
    const token = epoch
    const controller = new AbortController(); loadController = controller
    loading.value = true; error.value = ''; notice.value = ''; needsReload.value = false
    try {
      const result = await fetchAgentLibrary(collection, controller.signal)
      if (controller.signal.aborted || token !== epoch) return
      list.value = result
      // Reconciliation only removes: a selection survives solely if its exact revision is still the latest and still selectable.
      const kept = pruneLibrarySelection(selected.value, result, deps.scope())
      if (kept.length !== selected.value.length) notice.value = t('agent.library.notice.pruned', { n: selected.value.length - kept.length })
      selected.value = kept
      const edit = editing.value
      if (edit && result.items.find((item) => item.id === edit.id)?.version !== edit.version) {
        needsReload.value = true
        error.value = '服务器版本已变化；本地编辑和原基准版本已保留，未覆盖也未自动重试。请先保留或放弃本地内容，再明确载入新版本。'
      }
    } catch (caught) {
      if (!controller.signal.aborted && token === epoch && !isAborted(caught)) fail(caught, 'agent.library.err.load', false)
    } finally {
      if (loadController === controller) { loadController = null; loading.value = false }
    }
  }

  /** Common single-flight mutation: validates the answer against the request and updates ONLY the matching entry of the loaded list. */
  async function mutate(
    request: (signal: AbortSignal) => Promise<LibraryEntry>,
    expect: { id: string | null; status: LibraryStatus; after: number; scope: LibraryScope | null },
    noticeKey: MessageKey,
  ): Promise<boolean> {
    if (deps.locked() || busy.value || list.value === null) return false
    const token = epoch
    const controller = new AbortController(); mutationController = controller
    mutating.value = true; error.value = ''; notice.value = ''; needsReload.value = false
    try {
      const entry = await request(controller.signal)
      if (controller.signal.aborted || token !== epoch) return false
      if ((expect.id !== null && entry.id !== expect.id) || entry.status !== expect.status || entry.version <= expect.after || !sameLibraryScope(entry.scope, expect.scope)) {
        throw new ApiError('invalid', 'Library response does not match the request')
      }
      const state = list.value
      if (state) list.value = upsertLibraryEntry(state, entry)
      // The id now has a newer revision: an earlier selection is stale and the fresh revision is never auto-selected.
      selected.value = dropLibrarySelectionFor(selected.value, entry.id)
      if (editing.value?.id === entry.id) resetForm()
      notice.value = t(noticeKey, { title: entry.title, version: entry.version })
      return true
    } catch (caught) {
      if (!controller.signal.aborted && token === epoch && !isAborted(caught)) fail(caught, 'agent.library.err.mutate', true)
      return false
    } finally {
      if (mutationController === controller) { mutationController = null; mutating.value = false }
    }
  }

  function startEdit(entry: LibraryEntry): void {
    if (deps.locked() || busy.value) return
    if (list.value?.items.find((item) => item.id === entry.id)?.version !== entry.version) return
    Object.assign(draft, draftFromLibraryEntry(entry))
    if (collection === 'memories') { memoryBase = memoryFieldsOf(entry); Object.assign(memory, memoryBase) }
    editing.value = { id: entry.id, version: entry.version }
    issues.value = []; error.value = ''; notice.value = ''; needsReload.value = false
  }
  function cancelEdit(): void {
    if (!mutating.value) resetForm()
  }

  /** Save as a DRAFT: create (explicit scope choice for a memory), or the next revision of the edited entry against its exact version. Never activates. */
  async function save(): Promise<void> {
    if (deps.locked() || busy.value || list.value === null) return
    const validation = validateLibraryDraft(draft, collection)
    const found = validation.issues.map((issue) => t(issue.key, issue.params))
    const edit = editing.value
    let target: LibraryCreateTarget = { scopeMode: 'workspace' }
    let scope: LibraryScope | null = null
    if (!edit && collection === 'memories') {
      if (draft.scopeMode === '') found.push(t('agent.library.err.scopeChoice'))
      else if (draft.scopeMode === 'business') {
        const business = businessTarget.value
        if (business === null) found.push(t('agent.library.err.businessTarget'))
        else { target = { scopeMode: 'business', sessionId: business.sessionId }; scope = business.scope }
      }
    }
    let extras: ReturnType<typeof memoryWriteExtras>['extras'] = {}
    let keepActive = false
    if (collection === 'memories') {
      const editedStatus = edit ? list.value.items.find((item) => item.id === edit.id)?.status : undefined
      // keepActive applies only to an edit of an ACTIVE memory; the host refuses it otherwise (409), so it is never sent elsewhere.
      const checked = memoryWriteExtras({ ...memory, keepActive: memory.keepActive && editedStatus === 'active' }, memoryBase)
      found.push(...checked.issues)
      extras = checked.extras
      keepActive = checked.extras.keepActive === true
    }
    issues.value = found
    const write = validation.write ? { ...validation.write, ...extras } : null
    if (!write || found.length > 0) return
    if (edit) {
      const current = list.value.items.find((item) => item.id === edit.id)
      if (!current) return
      await mutate((signal) => updateAgentLibrary(collection, edit.id, edit.version, write, signal), { id: edit.id, status: keepActive ? 'active' : 'draft', after: edit.version, scope: current.scope }, `agent.${family}.notice.updated` as MessageKey)
    } else if (await mutate((signal) => createAgentLibrary(collection, write, target, signal), { id: null, status: 'draft', after: 0, scope }, `agent.${family}.notice.created` as MessageKey)) {
      resetForm()
    }
  }
  /** Memory "Confirm" / skill "Enable". Draft only. */
  async function activate(entry: LibraryEntry): Promise<void> {
    if (entry.status !== 'draft') return
    await mutate((signal) => activateAgentLibrary(collection, entry.id, entry.version, signal), { id: entry.id, status: 'active', after: entry.version, scope: entry.scope }, `agent.${family}.notice.activated` as MessageKey)
  }
  /** Memory "Invalidate" / skill "Disable". Draft or active only. */
  async function retire(entry: LibraryEntry): Promise<void> {
    if (entry.status === 'retired') return
    await mutate((signal) => retireAgentLibrary(collection, entry.id, entry.version, signal), { id: entry.id, status: 'retired', after: entry.version, scope: entry.scope }, `agent.${family}.notice.retired` as MessageKey)
  }

  function toggle(entry: LibraryEntry): void {
    const state = list.value
    if (deps.locked() || busy.value || !state) return
    const next = toggleLibrarySelection(selected.value, entry, state, deps.scope(), max)
    selected.value = next.selected
    error.value = next.limited ? t('agent.library.err.selectionLimit', { max }) : ''
    needsReload.value = false
  }

  /** Send time (BEFORE any session is created): the exact refs plus their full records for the pending bubble. Selection stays until accepted(). */
  function capture(): LibraryRef[] {
    const refs = libraryRefsToSend(selected.value)
    pendingEntries.value = entriesForLibraryRefs(refs, list.value)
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

  const dirty = computed(() => editing.value !== null || isLibraryDraftDirty(draft) || (collection === 'memories' && (memory.purpose !== 'preference' || memory.validFrom !== '' || memory.validTo !== '')))

  /** Explicit, read-only: the stored versions of one memory. Never restores, activates or selects anything. */
  async function loadHistory(entry: LibraryEntry): Promise<void> {
    if (collection !== 'memories' || historyLoading.value) return
    historyController?.abort()
    const controller = new AbortController(); historyController = controller
    const token = epoch
    historyLoading.value = true; historyError.value = ''; history.value = { id: entry.id, items: [] }
    try {
      const items = await fetchMemoryHistory(entry.id, controller.signal)
      if (controller.signal.aborted || token !== epoch) return
      history.value = { id: entry.id, items }
    } catch (caught) {
      if (!controller.signal.aborted && token === epoch && !isAborted(caught)) historyError.value = describeLibraryError(caught, 'agent.library.err.load', false).message
    } finally {
      if (historyController === controller) { historyController = null; historyLoading.value = false }
    }
  }
  function closeHistory(): void { historyController?.abort(); historyController = null; historyLoading.value = false; history.value = null; historyError.value = '' }

  return {
    collection, family, max, list, draft, memory, editing, selected, pendingEntries, selectable, businessTarget, loading, mutating, busy, error, needsReload, notice, issues, dirty,
    history, historyLoading, historyError,
    resetSelection, dispose, load, startEdit, cancelEdit, save, activate, retire, toggle, capture, accepted, finish, rejectedBySend, loadHistory, closeHistory,
  }
}

export type AgentLibraryState = ReturnType<typeof useAgentLibrary>
