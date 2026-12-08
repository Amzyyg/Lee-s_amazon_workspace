// Workspace Next Knowledge Base (document libraries + embedding/index). Explicit loads only; configuring never calls a
// provider; reindex and search are explicitly confirmed, potentially paid calls. Progress is polled ONLY while the server
// reports an actual indexing job, and every answer older than the latest mutation is discarded.
import { computed, ref, shallowRef } from 'vue'
import {
  cancelKnowledgeReindex,
  deleteKnowledgeLibrary,
  fetchKnowledgeBase,
  fetchKnowledgeDocument,
  retireKnowledgeDocument,
  saveEmbeddingConfig,
  saveKnowledgeDocument,
  saveKnowledgeLibrary,
  searchKnowledgeBase,
  startKnowledgeReindex,
} from '../../api/agentWorkspace'
import type { KnowledgeBaseView, KnowledgeDocumentDetail, KnowledgeSearchResult } from '../../types/agentWorkspace'
import { describeAgentError, isAborted, isConflict } from './agentModel'
import { nt } from './agentNextText'

export const KB_POLL_MS = 1500
const OFFICE_OR_BINARY = /\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp|rtf|zip|png|jpe?g|gif|webp)$/i

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? '' : name.slice(dot).toLowerCase()
}

/** Pure validation of one picked file against the SERVER's advertised extensions/limits. Returns an issue text or null. */
export function documentIssue(name: string, content: string | null, view: Pick<KnowledgeBaseView, 'supportedExtensions' | 'limits'>): string | null {
  const ext = extensionOf(name)
  const allowed = view.supportedExtensions.map((value) => value.toLowerCase())
  const list = view.supportedExtensions.join(' ')
  if (OFFICE_OR_BINARY.test(name) || !allowed.includes(ext)) return nt('kbUnsupported', { name, ext: list })
  if (content === null || content.includes('\u0000')) return nt('kbBinary', { name })
  if (content.length > view.limits.maxDocumentCharacters) return nt('kbTooLarge', { name, chars: view.limits.maxDocumentCharacters.toLocaleString('en-US') })
  return null
}

async function readUtf8(file: File): Promise<string | null> {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()) } catch { return null }
}

export function useAgentKnowledgeBase() {
  const view = shallowRef<KnowledgeBaseView | null>(null)
  const loading = ref(false)
  const busy = ref(false)
  const error = ref('')
  const notice = ref('')
  const detail = shallowRef<KnowledgeDocumentDetail | null>(null)
  const search = shallowRef<KnowledgeSearchResult | null>(null)
  const searching = ref(false)
  const searchError = ref('')
  let sequence = 0
  let controller: AbortController | null = null
  let pollTimer: ReturnType<typeof setTimeout> | null = null
  let disposed = false

  const indexing = computed(() => view.value?.index.status === 'indexing')
  const searchReady = computed(() => view.value?.index.status === 'ready' && view.value.embedding.configured && view.value.embedding.enabled)

  function accept(next: KnowledgeBaseView, seq: number): void {
    if (seq !== sequence || disposed) return
    view.value = next
    schedulePoll()
  }
  function stopPoll(): void { if (pollTimer !== null) { clearTimeout(pollTimer); pollTimer = null } }
  function schedulePoll(): void {
    stopPoll()
    if (disposed || view.value?.index.status !== 'indexing') return
    pollTimer = setTimeout(() => { pollTimer = null; void poll() }, KB_POLL_MS)
  }
  /** Side-effect-free progress read; discarded when any newer request (mutation or load) started meanwhile. */
  async function poll(): Promise<void> {
    if (busy.value || loading.value) { schedulePoll(); return }
    const seq = sequence
    const active = new AbortController()
    try {
      const next = await fetchKnowledgeBase(active.signal)
      accept(next, seq)
    } catch (caught) {
      if (!isAborted(caught) && seq === sequence) error.value = describeAgentError(caught)
    }
  }

  async function load(): Promise<void> {
    controller?.abort()
    const active = new AbortController(), seq = ++sequence
    controller = active
    loading.value = true
    try {
      const next = await fetchKnowledgeBase(active.signal)
      if (active.signal.aborted) return
      error.value = ''
      accept(next, seq)
    } catch (caught) {
      if (active.signal.aborted || isAborted(caught)) return
      error.value = describeAgentError(caught)
    } finally {
      if (controller === active) { controller = null; loading.value = false }
    }
  }

  async function mutate(run: (revision: number, signal: AbortSignal) => Promise<KnowledgeBaseView>, success = ''): Promise<boolean> {
    const current = view.value
    if (!current || busy.value) return false
    const active = new AbortController(), seq = ++sequence
    controller = active
    busy.value = true
    error.value = ''
    notice.value = ''
    try {
      const next = await run(current.revision, active.signal)
      if (active.signal.aborted) return false
      accept(next, seq)
      notice.value = success
      return true
    } catch (caught) {
      if (active.signal.aborted || isAborted(caught)) return false
      if (isConflict(caught)) {
        busy.value = false
        await load()
        // A successful refresh clears load errors, but the rejected mutation still needs explicit reconfirmation.
        // Keep an actual refresh error (or a newer request's state) instead of masking it with the conflict notice.
        if (!disposed && sequence === seq + 1 && !error.value) error.value = nt('kbConflict')
      } else error.value = describeAgentError(caught)
      return false
    } finally {
      if (controller === active) controller = null
      busy.value = false
    }
  }

  const saveLibrary = (id: string | null, input: { name: string; description: string; enabled: boolean }) =>
    mutate((revision, signal) => saveKnowledgeLibrary(id, { revision, ...input }, signal))
  const deleteLibrary = (id: string) => mutate((revision, signal) => deleteKnowledgeLibrary(id, revision, signal))
  const retireDocument = (id: string) => mutate((revision, signal) => retireKnowledgeDocument(id, revision, signal))
  const saveDocument = (id: string | null, input: { libraryId: string; name: string; content: string }) =>
    mutate((revision, signal) => saveKnowledgeDocument(id, { revision, ...input }, signal))

  /** Validates every picked file first (extension, UTF-8, size) and uploads nothing when one is rejected. */
  async function upload(files: File[], libraryId: string): Promise<void> {
    const current = view.value
    if (!current || busy.value || files.length === 0 || !libraryId) return
    const read: Array<{ name: string; content: string }> = []
    for (const file of files) {
      const typeIssue = documentIssue(file.name, '', current) // extension / Office / PDF check before reading any bytes
      if (typeIssue) { error.value = typeIssue; return }
      const content = await readUtf8(file)
      const issue = documentIssue(file.name, content, current)
      if (issue) { error.value = issue; return }
      read.push({ name: file.name, content: content! })
    }
    for (const item of read) if (!(await saveDocument(null, { libraryId, ...item }))) return
  }

  async function openDocument(id: string): Promise<void> {
    const active = new AbortController()
    error.value = ''
    try { detail.value = await fetchKnowledgeDocument(id, active.signal) } catch (caught) { if (!isAborted(caught)) error.value = describeAgentError(caught) }
  }
  function closeDocument(): void { detail.value = null }

  /** Writes the config only (never calls the provider). The typed key is cleared by the caller after success. */
  const saveEmbedding = (input: { enabled: boolean; baseUrl: string; modelId: string; dimensions: number | null; apiKey: string }) =>
    mutate((revision, signal) => saveEmbeddingConfig({ revision, enabled: input.enabled, baseUrl: input.baseUrl.trim(), modelId: input.modelId.trim(), dimensions: input.dimensions, ...(input.apiKey ? { apiKey: input.apiKey } : {}) }, signal), nt('embSaved'))
  /** Must only be called after an explicit cost confirmation. */
  const startReindex = () => mutate((revision, signal) => startKnowledgeReindex(revision, signal))
  const cancelReindex = () => mutate((_revision, signal) => cancelKnowledgeReindex(signal))

  /** Must only be called after an explicit cost confirmation. Stale answers (a newer query) are discarded. */
  let searchSeq = 0
  async function runSearch(query: string, limit = 6): Promise<void> {
    const text = query.trim()
    if (!text || !searchReady.value) return
    const seq = ++searchSeq, active = new AbortController()
    searching.value = true
    searchError.value = ''
    try {
      const result = await searchKnowledgeBase(text, limit, active.signal)
      if (seq === searchSeq) search.value = result
    } catch (caught) {
      if (seq === searchSeq && !isAborted(caught)) searchError.value = describeAgentError(caught)
    } finally {
      if (seq === searchSeq) searching.value = false
    }
  }

  function dispose(): void { disposed = true; stopPoll(); controller?.abort(); sequence += 1; searchSeq += 1 }

  return { view, loading, busy, error, notice, detail, search, searching, searchError, indexing, searchReady, load, saveLibrary, deleteLibrary, saveDocument, retireDocument, upload, openDocument, closeDocument, saveEmbedding, startReindex, cancelReindex, runSearch, dispose }
}
export type AgentKnowledgeBaseState = ReturnType<typeof useAgentKnowledgeBase>
