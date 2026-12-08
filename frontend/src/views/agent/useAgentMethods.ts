// Analysis Methods manager state (standalone left-navigation view). Everything here is explicit:
// - Opening the view, selecting a method, reading its history and editing are LOCAL agent-service GETs or purely local edits: no model call, no save.
// - A save needs its own authorization checkbox + click and carries `confirmed: true` plus the baseVersion the edit started from; a stale base (409) writes
//   nothing and keeps the draft. Nothing is rebased, retried or auto-published, and nothing selects a method for chat.
// - Every asynchronous answer is bound to a token: switching method / starting a new one / unmounting makes a late answer a no-op, so it can never
//   overwrite another method's editor.
import { computed, reactive, ref, shallowRef } from 'vue'
import { createAnalysisMethod, fetchAnalysisMethod, fetchAnalysisMethodHistory, saveAnalysisMethod } from '../../api/agent'
import { ApiError } from '../../api/http'
import { t, type MessageKey } from '../../i18n'
import type { AnalysisMethod, LayoutSide, MethodCandidate, MethodDefinition } from '../../types/agent'
import { addChildNode, addEdge, blankCandidate, candidateOf, cloneCandidate, diffCandidates, removeEdge, removeNode, setNodeParent, updateEdgeLabel, updateNode, validateCandidate } from './agentMethods'
import { describeAgentError, isAborted } from './agentModel'

/** A 409 whose code is staleRevision: the method changed since the version the caller used. */
export const isStaleRevision = (caught: unknown): boolean =>
  caught instanceof ApiError && caught.status === 409 && (caught.code === 'staleRevision' || caught.reason === 'staleRevision')

export interface PersistTarget {
  /** null = create a new method. */
  methodId: string | null
  baseVersion: number | null
}
export type PersistResult = { ok: true; definition: MethodDefinition } | { ok: false; stale: boolean; message: string }

export interface MethodsDeps {
  catalog: () => AnalysisMethod[] | null
  /** Loads the catalog when it was never loaded (a local GET). */
  loadCatalog: () => Promise<void>
  /** The catalog changed because a method was saved: re-read it without selecting anything. */
  refreshCatalog: () => Promise<void>
  /** Another save/AI/chat run is in flight elsewhere. */
  locked: () => boolean
}

const GRAPH_KEYS = {
  limit: 'agent.methods.graph.limit',
  missing: 'agent.methods.graph.missing',
  root: 'agent.methods.graph.root',
  self: 'agent.methods.graph.self',
  cycle: 'agent.methods.graph.cycle',
  last: 'agent.methods.graph.last',
  hasChildren: 'agent.methods.graph.hasChildren',
  hasEdges: 'agent.methods.graph.hasEdges',
  duplicate: 'agent.methods.graph.duplicate',
  branch: 'agent.methods.graph.branch',
} as const satisfies Record<string, MessageKey>

export function useAgentMethods(deps: MethodsDeps) {
  /** The saved method open in the editor; null for a not-yet-saved new method (or nothing open). */
  const current = shallowRef<MethodDefinition | null>(null)
  const isNew = ref(false)
  const draft = reactive<MethodCandidate>(blankCandidate())
  /** The saved content the draft started from; the AI comparison and the dirty flag are measured against it. */
  const baseline = shallowRef<MethodCandidate>(blankCandidate())
  const selectedNodeId = ref<string | null>(null)
  const detailLoading = ref(false)
  const detailError = ref('')
  const saving = ref(false)
  const saveError = ref('')
  const saveNotice = ref('')
  const stale = ref(false)
  const authorize = ref(false)
  const graphNotice = ref('')
  const history = shallowRef<MethodDefinition[] | null>(null)
  const historyLoading = ref(false)
  const historyError = ref('')
  /** A historical version being inspected (view-only: it never changes the effective method). */
  const historyView = shallowRef<MethodDefinition | null>(null)
  /** A switch waiting for the user's decision about unsaved edits. */
  const pendingSwitch = ref<string | 'new' | null>(null)
  let detailToken = 0
  let historyToken = 0
  let controller: AbortController | null = null
  let historyController: AbortController | null = null
  let saveController: AbortController | null = null
  const switchListeners = new Set<() => void>()

  const open = computed(() => isNew.value || current.value !== null)
  const baseVersion = computed(() => current.value?.version ?? null)
  const issues = computed(() => validateCandidate(draft))
  const diff = computed(() => diffCandidates(baseline.value, draft))
  const dirty = computed(() => !diff.value.identical)
  const methods = computed(() => deps.catalog() ?? [])
  const selectedNode = computed(() => draft.nodes.find((node) => node.id === selectedNodeId.value) ?? null)
  const canSave = computed(() => open.value && !saving.value && !deps.locked() && authorize.value && issues.value.length === 0 && (isNew.value || dirty.value))

  /** Called whenever the edited method changes identity (select / new / reload): the AI draft of the previous one must be dropped. */
  const onSwitch = (listener: () => void): (() => void) => { switchListeners.add(listener); return () => switchListeners.delete(listener) }

  function assignDraft(value: MethodCandidate): void {
    const next = cloneCandidate(value)
    draft.title = next.title
    draft.description = next.description
    draft.instructions = next.instructions
    draft.nodes = next.nodes
    draft.edges = next.edges
  }

  function resetEditorMessages(): void {
    detailError.value = ''
    saveError.value = ''
    saveNotice.value = ''
    graphNotice.value = ''
    stale.value = false
    authorize.value = false
  }

  function cancelReads(): void {
    detailToken += 1
    historyToken += 1
    controller?.abort()
    historyController?.abort()
    controller = null
    historyController = null
    detailLoading.value = false
    historyLoading.value = false
  }

  function enter(): void {
    cancelReads()
    resetEditorMessages()
    history.value = null
    historyView.value = null
    historyError.value = ''
    pendingSwitch.value = null
    for (const listener of switchListeners) listener()
  }

  async function loadHistory(id: string): Promise<void> {
    historyController?.abort()
    const active = new AbortController()
    historyController = active
    const token = ++historyToken
    historyLoading.value = true
    historyError.value = ''
    try {
      const result = await fetchAnalysisMethodHistory(id, active.signal)
      if (active.signal.aborted || token !== historyToken || current.value?.id !== id) return
      history.value = result
    } catch (caught) {
      if (active.signal.aborted || token !== historyToken || isAborted(caught)) return
      historyError.value = describeAgentError(caught, 'agent.methods.historyFailed')
    } finally {
      if (token === historyToken) historyLoading.value = false
    }
  }

  /** Reads the full saved definition (with instructions) and its history. A late answer for a method that is no longer open is ignored. */
  async function loadMethod(id: string): Promise<void> {
    enter()
    isNew.value = false
    current.value = null
    selectedNodeId.value = null
    const active = new AbortController()
    controller = active
    const token = detailToken
    detailLoading.value = true
    try {
      const definition = await fetchAnalysisMethod(id, active.signal)
      if (active.signal.aborted || token !== detailToken) return
      current.value = definition
      baseline.value = candidateOf(definition)
      assignDraft(baseline.value)
      selectedNodeId.value = definition.nodes.find((node) => node.parentId === null)?.id ?? definition.nodes[0]?.id ?? null
      detailLoading.value = false
      void loadHistory(id)
    } catch (caught) {
      if (active.signal.aborted || token !== detailToken || isAborted(caught)) return
      detailError.value = describeAgentError(caught, 'agent.methods.loadFailed')
    } finally {
      if (token === detailToken) detailLoading.value = false
    }
  }

  function startNew(): void {
    enter()
    isNew.value = true
    current.value = null
    baseline.value = blankCandidate()
    assignDraft(baseline.value)
    selectedNodeId.value = 'root'
  }

  /** Select a saved method or start a new one. Unsaved edits are never dropped silently: the switch waits for the user's decision. */
  function request(target: string | 'new'): void {
    if (saving.value || deps.locked()) return
    if (open.value && dirty.value) { pendingSwitch.value = target; return }
    go(target)
  }
  function go(target: string | 'new'): void {
    if (target === 'new') startNew()
    else void loadMethod(target)
  }
  function confirmSwitch(): void {
    const target = pendingSwitch.value
    pendingSwitch.value = null
    if (target !== null) go(target)
  }
  function cancelSwitch(): void { pendingSwitch.value = null }

  /** "Load latest" after a stale conflict: discards the local edits on purpose (explicit click). */
  function reloadLatest(): void {
    const id = current.value?.id
    if (id) void loadMethod(id)
  }

  /** Reverts the editor to the saved version (explicit click). */
  function revert(): void {
    if (saving.value) return
    assignDraft(baseline.value)
    saveError.value = ''
    stale.value = false
    graphNotice.value = ''
  }

  // ---- history (view-only)
  function viewVersion(version: MethodDefinition | null): void { historyView.value = version }

  // ---- graph edits: every edit applies the pure helper; a refusal is shown, nothing is removed silently
  function note(key: MessageKey | ''): void { graphNotice.value = key === '' ? '' : t(key) }
  // While a write is in flight the draft is frozen: its answer replaces the draft with the saved version, so a later edit would be lost.
  function commit(next: MethodCandidate): void { if (saving.value) return; assignDraft(next); saveNotice.value = '' }
  function selectNode(id: string | null): void { selectedNodeId.value = id; note('') }
  function patchNode(id: string, patch: { title?: string; question?: string; layoutSide?: LayoutSide | null }): void { commit(updateNode(draft, id, patch)); note('') }
  function addChild(parentId: string): void {
    if (saving.value) return
    const result = addChildNode(draft, parentId)
    if (!result.ok) return note(GRAPH_KEYS[result.reason])
    commit(result.candidate)
    selectedNodeId.value = result.id ?? selectedNodeId.value
    note('')
  }
  /** "Add node" dialog: a new child with its title, question and (optional) explicit side in ONE edit. A refusal is shown and nothing is added. */
  function addNode(parentId: string, fields: { title: string; question: string; layoutSide?: LayoutSide | null }): boolean {
    if (saving.value) return false
    const result = addChildNode(draft, parentId)
    if (!result.ok || result.id === undefined) { if (!result.ok) note(GRAPH_KEYS[result.reason]); return false }
    commit(updateNode(result.candidate, result.id, { title: fields.title, question: fields.question, ...(fields.layoutSide ? { layoutSide: fields.layoutSide } : {}) }))
    selectedNodeId.value = result.id
    note('')
    return true
  }
  function reparent(id: string, parentId: string): void {
    if (saving.value) return
    const result = setNodeParent(draft, id, parentId)
    if (!result.ok) return note(GRAPH_KEYS[result.reason])
    commit(result.candidate)
    note('')
  }
  function remove(id: string): void {
    if (saving.value) return
    const parent = draft.nodes.find((node) => node.id === id)?.parentId ?? null
    const result = removeNode(draft, id)
    if (!result.ok) return note(GRAPH_KEYS[result.reason])
    commit(result.candidate)
    selectedNodeId.value = parent
    note('')
  }
  function link(from: string, to: string, label: string): boolean {
    if (saving.value) return false
    const result = addEdge(draft, from, to, label)
    if (!result.ok) { note(GRAPH_KEYS[result.reason]); return false }
    commit(result.candidate)
    note('')
    return true
  }
  function relabel(from: string, to: string, label: string): void { commit(updateEdgeLabel(draft, from, to, label)) }
  function unlink(from: string, to: string): void { commit(removeEdge(draft, from, to)) }
  function loadIntoDraft(candidate: MethodCandidate): void {
    if (saving.value) return
    assignDraft(candidate)
    if (!draft.nodes.some((node) => node.id === selectedNodeId.value)) selectedNodeId.value = draft.nodes.find((node) => node.parentId === null)?.id ?? null
    saveError.value = ''
    saveNotice.value = ''
  }

  // ---- save (the ONLY write): create / next version, explicit authorization, original base version
  async function persist(candidate: MethodCandidate, target: PersistTarget): Promise<PersistResult> {
    if (saving.value) return { ok: false, stale: false, message: t('agent.methods.busy') }
    const active = new AbortController()
    saveController = active
    saving.value = true
    saveError.value = ''
    stale.value = false
    try {
      const body = cloneCandidate(candidate)
      const definition = target.methodId === null || target.baseVersion === null
        ? await createAnalysisMethod(body, active.signal)
        : await saveAnalysisMethod(target.methodId, target.baseVersion, body, active.signal)
      // The write happened: the effective catalog changed, so selector readers get a fresh list (nothing is auto-selected).
      void deps.refreshCatalog()
      const sameTarget = target.methodId === null ? isNew.value : current.value?.id === target.methodId
      if (sameTarget && !active.signal.aborted) {
        isNew.value = false
        current.value = definition
        baseline.value = candidateOf(definition)
        assignDraft(baseline.value)
        authorize.value = false
        saveNotice.value = t('agent.methods.saved', { version: definition.version })
        historyView.value = null
        void loadHistory(definition.id)
      }
      return { ok: true, definition }
    } catch (caught) {
      if (active.signal.aborted || isAborted(caught)) return { ok: false, stale: false, message: '' }
      const conflict = isStaleRevision(caught) || (caught instanceof ApiError && caught.status === 409)
      const message = conflict ? t('agent.methods.stale') : describeAgentError(caught, 'agent.methods.saveFailed')
      saveError.value = message
      stale.value = conflict
      return { ok: false, stale: conflict, message }
    } finally {
      saving.value = false
      if (saveController === active) saveController = null
    }
  }

  /** Manual save of the editor draft over the version it started from. */
  async function saveDraft(): Promise<PersistResult | null> {
    if (!canSave.value) return null
    return persist(cloneCandidate(draft), { methodId: current.value?.id ?? null, baseVersion: baseVersion.value })
  }

  function dispose(): void {
    cancelReads()
    saveController?.abort()
    switchListeners.clear()
  }

  async function ensureCatalog(): Promise<void> {
    if (deps.catalog() === null) await deps.loadCatalog()
  }

  return {
    current, isNew, draft, baseline, selectedNodeId, selectedNode, detailLoading, detailError, saving, saveError, saveNotice, stale, authorize, graphNotice,
    history, historyLoading, historyError, historyView, pendingSwitch, open, baseVersion, issues, diff, dirty, methods, canSave,
    onSwitch, ensureCatalog, request, confirmSwitch, cancelSwitch, reloadLatest, revert, viewVersion,
    selectNode, patchNode, addChild, addNode, reparent, remove, link, relabel, unlink, loadIntoDraft, persist, saveDraft, dispose,
  }
}
export type AgentMethodsState = ReturnType<typeof useAgentMethods>
