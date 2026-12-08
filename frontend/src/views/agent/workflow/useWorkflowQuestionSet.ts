// Question-set editing: a readable table for the known v1 shape plus an advanced raw-JSON editor. Saving or freezing always creates a
// new artifact version through the task state; a failed/conflicting save keeps the local draft. A newer server version never
// overwrites unsaved local edits silently: the user explicitly reloads.
// Retention: an expired question-set attachment is never read; when the loaded one expires its cached body (table, raw text and
// draft) is dropped, editing and copying stop, and only its id/name/version stay visible.
// "复制Top5问题" copies the current editor value (unsaved edits included) and never saves or freezes anything.
import { computed, ref, shallowRef, watch } from 'vue'
import { fetchWorkflowFile } from '../../../api/agentWorkflow'
import { ApiError } from '../../../api/http'
import type { WorkflowArtifact } from '../../../types/agentWorkflow'
// The existing HTTP-safe copy helper (Clipboard API, else one synchronous execCommand fallback; resolves true/false, never throws).
import { copyTextLocally } from '../../tools/useWordRepeater'
import { artifactById, isArtifactExpired, parseRawQuestionSet, questionSetContent, questionSetDraft, top5Questions, type QuestionSetDraft } from './workflowModel'
import { describeWorkflowError, isAbort } from './workflowText'
import type { WorkflowTaskState } from './useWorkflowTask'

export type QuestionSetCopyStatus = 'idle' | 'success' | 'error'

export interface WorkflowQuestionSetOptions {
  /** Clipboard writer; defaults to the shared HTTP-safe helper. */
  copyText?: (text: string) => Promise<boolean>
}

export function useWorkflowQuestionSet(taskId: string, state: Pick<WorkflowTaskState, 'task' | 'saveQuestionSet' | 'isExpired' | 'refresh'>, options: WorkflowQuestionSetOptions = {}) {
  const copyText = options.copyText ?? copyTextLocally
  /** Artifact the local draft was loaded from. */
  const loadedId = ref<string | null>(null)
  const loading = ref(false)
  const error = ref('')
  const draft = ref<QuestionSetDraft | null>(null)
  const base = shallowRef<Record<string, unknown> | null>(null)
  const rawText = ref('')
  const rawError = ref('')
  const rawEdited = ref(false)
  const dirty = ref(false)
  const copyStatus = ref<QuestionSetCopyStatus>('idle')
  const copiedCount = ref(0)
  let controller: AbortController | null = null
  let copyToken = 0
  let disposed = false

  const current = computed<WorkflowArtifact | null>(() => (state.task.value ? artifactById(state.task.value, state.task.value.questionSetArtifactId) : null))
  const loadedArtifact = computed(() => (state.task.value && loadedId.value ? artifactById(state.task.value, loadedId.value) : null))
  /** The server points to a different (newer) question set than the one being edited. */
  const newer = computed(() => loadedId.value !== null && current.value !== null && current.value.id !== loadedId.value)
  /** The attachment whose body is gone: the loaded one, else the current pointer when nothing valid is loaded. */
  const expiredArtifact = computed<WorkflowArtifact | null>(() => {
    if (loadedArtifact.value && state.isExpired(loadedArtifact.value)) return loadedArtifact.value
    if (!draft.value && !base.value && current.value && state.isExpired(current.value)) return current.value
    return null
  })

  /** Current editor lines for "复制Top5问题": unapplied raw edits win (they are what the user typed last), else the table. */
  const top5Lines = computed<string[]>(() => {
    if (expiredArtifact.value) return []
    if (rawEdited.value) {
      const parsed = parseRawQuestionSet(rawText.value)
      const rows = parsed.content ? questionSetDraft(parsed.content)?.rows : null
      return rows ? top5Questions(rows) : []
    }
    return draft.value ? top5Questions(draft.value.rows) : []
  })

  /**
   * Any editor/body change invalidates an in-flight copy: its late result must not report success for text the editor no longer holds.
   */
  function resetCopy(): void {
    copyToken += 1
    copyStatus.value = 'idle'
  }

  function clearBody(): void {
    controller?.abort()
    controller = null
    loading.value = false
    draft.value = null
    base.value = null
    rawText.value = ''
    rawError.value = ''
    rawEdited.value = false
    dirty.value = false
    resetCopy()
  }

  // The loaded attachment reached its 72 h deadline: its cached body must not stay on screen as if valid.
  const stopExpiryWatch = watch(() => (loadedArtifact.value ? state.isExpired(loadedArtifact.value) : false), (expired) => { if (expired) clearBody() })

  async function load(): Promise<void> {
    const target = current.value
    if (!target) return
    if (state.isExpired(target)) { clearBody(); loadedId.value = target.id; error.value = ''; return }
    controller?.abort()
    const own = new AbortController()
    controller = own
    loading.value = true
    error.value = ''
    try {
      const file = await fetchWorkflowFile(taskId, target.id, own.signal)
      if (controller !== own) return
      if (isArtifactExpired(file.artifact, Date.now())) { clearBody(); loadedId.value = target.id; return }
      const parsed = parseRawQuestionSet(file.content)
      loadedId.value = target.id
      base.value = parsed.content
      draft.value = parsed.content ? questionSetDraft(parsed.content) : null
      rawText.value = parsed.content ? JSON.stringify(parsed.content, null, 2) : file.content
      rawError.value = parsed.error ?? ''
      rawEdited.value = false
      dirty.value = false
      resetCopy()
    } catch (caught) {
      if (!isAbort(caught) && controller === own) {
        error.value = describeWorkflowError(caught)
        if (caught instanceof ApiError && caught.status === 410) void state.refresh()
      }
    } finally {
      if (controller === own) { loading.value = false; controller = null }
    }
  }

  // An edit after a copy makes the previous copy feedback stale (the clipboard no longer equals the editor).
  const markDirty = (): void => { dirty.value = true; resetCopy() }
  function editRaw(text: string): void {
    rawText.value = text
    rawEdited.value = true
    resetCopy()
    rawError.value = ''
    dirty.value = true
  }

  /** Replaces the table with the raw editor's object (explicit; nothing is saved). */
  function applyRaw(): boolean {
    const parsed = parseRawQuestionSet(rawText.value)
    if (!parsed.content) { rawError.value = parsed.error ?? ''; return false }
    base.value = parsed.content
    draft.value = questionSetDraft(parsed.content)
    rawEdited.value = false
    dirty.value = true
    resetCopy()
    return true
  }

  /** The object to send: unapplied raw edits win (they are what the user last typed), else the table. */
  function content(): Record<string, unknown> | null {
    if (expiredArtifact.value) return null
    if (rawEdited.value || !draft.value) {
      const parsed = parseRawQuestionSet(rawText.value)
      if (!parsed.content) rawError.value = parsed.error ?? ''
      return parsed.content
    }
    return questionSetContent(draft.value)
  }

  async function save(frozen: boolean): Promise<boolean> {
    const value = content()
    if (!value) return false
    const saved = await state.saveQuestionSet(value, frozen)
    if (!saved) return false
    dirty.value = false
    await load()
    return true
  }

  /**
   * Copies the current Top5 collection questions (one per line). Feedback is set only from the real helper result; a completion
   * superseded by a newer copy or arriving after dispose is ignored.
   */
  async function copyTop5(): Promise<boolean> {
    const lines = top5Lines.value
    if (lines.length === 0) return false
    const token = ++copyToken
    const ok = await copyText(lines.join('\n'))
    if (disposed || token !== copyToken) return ok
    copiedCount.value = lines.length
    copyStatus.value = ok ? 'success' : 'error'
    return ok
  }

  const dispose = (): void => { disposed = true; copyToken += 1; stopExpiryWatch(); controller?.abort(); controller = null }

  return {
    loadedId, loadedArtifact, current, newer, expiredArtifact, loading, error, draft, base, rawText, rawError, rawEdited, dirty, top5Lines, copyStatus, copiedCount,
    load, markDirty, editRaw, applyRaw, save, copyTop5, dispose,
  }
}

export type WorkflowQuestionSetState = ReturnType<typeof useWorkflowQuestionSet>
