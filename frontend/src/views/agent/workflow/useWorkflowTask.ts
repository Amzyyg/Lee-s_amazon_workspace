// Workflow Task Workspace state. The server snapshot (`task`) is authoritative: every write replaces it with the returned task and
// never merges local guesses. A 409 (revision conflict / busy) reloads the snapshot by GET while local drafts (pending files, typed
// text, question-set edits) stay untouched. POSTs are never retried automatically; after an uncertain outcome the same requestKey
// is kept so an explicit repeat cannot start a second execution.
// Events (the right-panel timeline) are read with the exclusive cursor from 0 on first load — also for idle / finished tasks — and
// again after every applied snapshot; the full history is kept (no tail truncation). Paging continues in bounded batches until
// hasMore=false; while a run is active the cursor is polled every ~500 ms, and after it ends the remaining pages are drained before
// observing stops. dispose() stops observing (timers, in-flight GETs, late responses) without cancelling the backend run.
// Retention: each attachment expires 72 h after creation; at that instant an open preview body is dropped locally and the snapshot
// is re-read, so nothing expired is shown as valid. Expired metadata stays for history.
import { computed, reactive, ref, shallowRef } from 'vue'
import {
  cancelWorkflowRun,
  deleteWorkflowFile,
  fetchWorkflowEvents,
  fetchWorkflowFile,
  fetchWorkflowTask,
  fetchWorkflowTemplates,
  patchWorkflowTask,
  postWorkflowChat,
  putWorkflowInputs,
  putWorkflowQuestionSet,
  startWorkflowRun,
  uploadWorkflowFile,
} from '../../../api/agentWorkflow'
import { ApiError } from '../../../api/http'
import type {
  ModelSelection,
  WorkflowArtifact,
  WorkflowChatRequest,
  WorkflowEvent,
  WorkflowFileContent,
  WorkflowInputRole,
  WorkflowRunRequest,
  WorkflowRunStepId,
  WorkflowStepId,
  WorkflowTask,
  WorkflowTemplateList,
} from '../../../types/agentWorkflow'
import { generateUuid } from '../agentModel'
import { checkInputFile, checkJsonText, isArtifactExpired, nextExpiry, runById, usedBytes, type PendingFile } from './workflowModel'
import { describeWorkflowError, isAbort, isConflictError, isUncertain, wt } from './workflowText'

export interface WorkflowTaskOptions {
  /** Delay between event polls while a run is active. */
  pollMs?: number
}

/** Pages read per batch; a longer history continues in further batches (never dropped). */
const MAX_EVENT_PAGES = 10
/** setTimeout upper bound (~24.8 days); a later expiry is simply re-armed. */
const MAX_TIMER_MS = 2_147_000_000
const ROLES: readonly WorkflowInputRole[] = ['questions', 'market', 'own']
const emptyRoles = <T>(value: T): Record<WorkflowInputRole, T> => ({ questions: value, market: value, own: value })

interface PendingRequest<B> { fingerprint: string; body: B }

export function useWorkflowTask(taskId: string, options: WorkflowTaskOptions = {}) {
  const pollMs = options.pollMs ?? 500
  const task = shallowRef<WorkflowTask | null>(null)
  const templates = shallowRef<WorkflowTemplateList | null>(null)
  const loading = ref(false)
  const loadError = ref('')
  const templatesError = ref('')
  const notice = ref('')
  const actionError = ref('')
  /** Name of the single write in flight (single-flight for every mutation). */
  const action = ref<string | null>(null)
  const stage = ref<WorkflowStepId>('select')
  const events = shallowRef<WorkflowEvent[]>([])
  const pollError = ref('')
  const now = ref(Date.now())
  /** Clock used for the 72 h retention check; advanced exactly when the next attachment expires. */
  const expiryNow = ref(Date.now())
  /** More event pages exist beyond the cursor (history still being read in batches). */
  const historyLoading = ref(false)
  /** The cursor reached the end of the history at least once. */
  const historyComplete = ref(false)
  const runUncertain = ref(false)
  const chatUncertain = ref(false)
  const pending = reactive<Record<WorkflowInputRole, PendingFile | null>>(emptyRoles<PendingFile | null>(null))
  const fileErrors = reactive<Record<WorkflowInputRole, string>>(emptyRoles(''))
  const preview = shallowRef<WorkflowFileContent | null>(null)
  const previewId = ref<string | null>(null)
  const previewLoading = ref(false)
  const previewError = ref('')

  let disposed = false
  /** Bumped by every applied snapshot; a GET that started before a newer snapshot is discarded (no stale overwrite). */
  let epoch = 0
  let cursor = 0
  let pollToken = 0
  let pollLive = false
  /** A newer snapshot was applied while a read cycle was in flight: read once more before stopping. */
  let pollAgain = false
  let expiryTimer: ReturnType<typeof setTimeout> | null = null
  let pollTimer: ReturnType<typeof setTimeout> | null = null
  let pollController: AbortController | null = null
  let clock: ReturnType<typeof setInterval> | null = null
  let previewController: AbortController | null = null
  let pendingRun: PendingRequest<WorkflowRunRequest> | null = null
  let pendingChat: PendingRequest<WorkflowChatRequest> | null = null
  let stageChosen = false
  const controllers = new Set<AbortController>()

  const template = computed(() => {
    const current = task.value
    return current ? templates.value?.items.find((item) => item.id === current.templateId && item.version === current.templateVersion) ?? null : null
  })
  const runtime = computed(() => templates.value?.runtime ?? null)
  const activeRun = computed(() => (task.value ? runById(task.value, task.value.activeRunId) : null))
  const busy = computed(() => task.value !== null && task.value.activeRunId !== null)
  const mutating = computed(() => action.value !== null)

  function track(): AbortController {
    const controller = new AbortController()
    controllers.add(controller)
    return controller
  }

  const isExpired = (artifact: WorkflowArtifact): boolean => isArtifactExpired(artifact, expiryNow.value)

  function apply(next: WorkflowTask): void {
    if (disposed) return
    epoch += 1
    task.value = next
    if (!stageChosen) stage.value = next.phase
    syncClock()
    armExpiry()
    enforceExpiry()
    observe()
  }

  // ---------------------------------------------------------------- retention

  function armExpiry(): void {
    if (expiryTimer !== null) clearTimeout(expiryTimer)
    expiryTimer = null
    const current = task.value
    if (!current || disposed) return
    const at = Date.now()
    expiryNow.value = at
    const next = nextExpiry(current, at)
    if (next === null) return
    expiryTimer = setTimeout(() => {
      expiryTimer = null
      if (disposed) return
      const before = task.value ? task.value.artifacts.filter(isExpired).length : 0
      expiryNow.value = Date.now()
      const crossed = task.value ? task.value.artifacts.filter(isExpired).length > before : false
      enforceExpiry()
      armExpiry()
      // The backend expires on read: re-read the authoritative snapshot (GET only).
      if (crossed) void refresh()
    }, Math.min(Math.max(0, next - at) + 20, MAX_TIMER_MS))
  }

  /** An open preview of an attachment that is now expired loses its cached body; only the metadata and a notice remain. */
  function enforceExpiry(): void {
    const current = task.value
    const id = previewId.value
    if (!current || id === null) return
    const item = current.artifacts.find((artifact) => artifact.id === id)
    if (!item || !isExpired(item)) return
    previewController?.abort()
    previewController = null
    preview.value = null
    previewLoading.value = false
    previewError.value = wt('artifactExpiredBody')
  }

  // ---------------------------------------------------------------- reads

  async function load(): Promise<void> {
    loading.value = true
    loadError.value = ''
    templatesError.value = ''
    const controller = track()
    const started = epoch
    await Promise.all([
      fetchWorkflowTask(taskId, controller.signal).then((value) => { if (epoch === started) apply(value) }, (caught: unknown) => { if (!isAbort(caught) && !disposed) loadError.value = describeWorkflowError(caught) }),
      fetchWorkflowTemplates(controller.signal).then((value) => { if (!disposed) templates.value = value }, (caught: unknown) => { if (!isAbort(caught) && !disposed) templatesError.value = describeWorkflowError(caught) }),
    ])
    controllers.delete(controller)
    if (!disposed) loading.value = false
  }

  /** Authoritative GET of the current task (the only reconciliation after a conflict or an uncertain write). */
  async function refresh(): Promise<void> {
    if (disposed) return
    const controller = track()
    const started = epoch
    try {
      const value = await fetchWorkflowTask(taskId, controller.signal)
      if (!disposed && epoch === started) apply(value)
    } catch (caught) {
      if (!isAbort(caught) && !disposed) loadError.value = describeWorkflowError(caught)
    } finally {
      controllers.delete(controller)
    }
  }

  // ---------------------------------------------------------------- event history + live polling

  function startClock(): void {
    if (clock === null) clock = setInterval(() => { now.value = Date.now() }, 1000)
  }

  function stopClock(): void {
    if (clock !== null) clearInterval(clock)
    clock = null
    now.value = Date.now()
  }

  function syncClock(): void {
    if (disposed) return
    if (task.value?.activeRunId) startClock()
    else stopClock()
  }

  function stopPolling(): void {
    pollToken += 1
    pollLive = false
    pollAgain = false
    if (pollTimer !== null) clearTimeout(pollTimer)
    pollTimer = null
    pollController?.abort()
    pollController = null
  }

  function schedule(token: number, ms: number): void {
    pollTimer = setTimeout(() => { pollTimer = null; void pollOnce(token) }, ms)
  }

  /** Reads new events from the cursor (one read cycle at a time; a request during a cycle queues exactly one more). */
  function observe(): void {
    if (disposed) return
    if (pollLive) { pollAgain = true; return }
    pollLive = true
    schedule(pollToken, 0)
  }

  async function pollOnce(token: number): Promise<void> {
    pollAgain = false
    const controller = new AbortController()
    pollController = controller
    let refreshNeeded = false
    let more = false
    let failed = false
    try {
      for (let page = 0; page < MAX_EVENT_PAGES; page += 1) {
        const result = await fetchWorkflowEvents(taskId, cursor, controller.signal)
        if (token !== pollToken) return
        cursor = result.next
        if (result.events.length > 0) {
          events.value = [...events.value, ...result.events]
          // A status/output/error/message/input event changes the authoritative task (run status, artifacts, message bodies): re-read
          // it. A message event never carries the body; the snapshot holds the accumulated content under the same message id.
          if (result.events.some((event) => event.kind !== 'progress')) refreshNeeded = true
        }
        more = result.hasMore
        if (!more) break
      }
      pollError.value = ''
      historyLoading.value = more
      if (!more) historyComplete.value = true
    } catch (caught) {
      if (token !== pollToken || isAbort(caught)) return
      pollError.value = describeWorkflowError(caught)
      failed = true
      if (caught instanceof ApiError && caught.status === 404) { stopPolling(); return }
    } finally {
      if (pollController === controller) pollController = null
    }
    if (token !== pollToken) return
    if (refreshNeeded) await refresh()
    if (token !== pollToken) return
    if (task.value?.activeRunId) schedule(token, more ? 0 : pollMs)
    // Idle: keep reading only while pages remain or a snapshot arrived mid-cycle (drains the terminal pages); then stop observing.
    else if (!failed && (more || pollAgain)) schedule(token, 0)
    else { pollLive = false; pollAgain = false }
  }

  // ---------------------------------------------------------------- writes (single-flight, never retried)

  async function mutate<T>(name: string, run: (signal: AbortSignal) => Promise<T>, onOk: (value: T) => void, onUncertain?: () => void): Promise<boolean> {
    if (action.value !== null || disposed) return false
    action.value = name
    actionError.value = ''
    notice.value = ''
    const controller = track()
    try {
      const value = await run(controller.signal)
      if (disposed) return false
      onOk(value)
      return true
    } catch (caught) {
      if (isAbort(caught) || disposed) return false
      if (isConflictError(caught)) {
        notice.value = caught instanceof ApiError && caught.code === 'workflowBusy' ? wt('busyConflict') : wt('conflict')
        if (caught instanceof ApiError && caught.detail) notice.value += ` ${caught.detail}`
        void refresh()
      } else if (isUncertain(caught)) {
        onUncertain?.()
        actionError.value = `${describeWorkflowError(caught)} 结果未知，未自动重试；已重新读取任务状态。`
        void refresh()
      } else {
        actionError.value = describeWorkflowError(caught)
        // 410 workflowArtifactExpired: the referenced attachment passed its 72 h retention; re-read so it is shown as expired.
        if (caught instanceof ApiError && caught.status === 410) void refresh()
      }
      return false
    } finally {
      controllers.delete(controller)
      if (!disposed) action.value = null
    }
  }

  const revision = (): number => task.value?.revision ?? 0

  const rename = (title: string): Promise<boolean> =>
    mutate('rename', (signal) => patchWorkflowTask(taskId, { revision: revision(), title: title.trim() }, signal), apply)

  const setArchived = (archived: boolean): Promise<boolean> =>
    mutate('archive', (signal) => patchWorkflowTask(taskId, { revision: revision(), archived }, signal), apply)

  /**
   * Explicit user action only: unlinks the current (e.g. expired) question set. The pointer is cleared by the backend; artifact
   * metadata, runs and messages stay. Never called automatically and never starts a run; a 409 keeps the local view and re-reads.
   */
  const unlinkQuestionSet = (): Promise<boolean> =>
    mutate('question-set:unlink', (signal) => patchWorkflowTask(taskId, { revision: revision(), questionSetArtifactId: null }, signal), apply)

  const removeFile = (id: string): Promise<boolean> =>
    mutate('file:delete', signal => deleteWorkflowFile(taskId, id, revision(), signal), next => {
      if (previewId.value === id) closePreview()
      apply(next)
      notice.value = '附件已删除；正文不可恢复，历史记录和其他附件保留。'
    })

  /** Validates and reads one chosen file into the role's pending slot; nothing is sent yet. */
  async function chooseFile(role: WorkflowInputRole, file: File): Promise<void> {
    fileErrors[role] = ''
    const current = task.value
    const limits = runtime.value?.limits
    if (!current || !limits) { fileErrors[role] = templatesError.value || wt('loading'); return }
    // A browser gives the base name only; a path-like name is still reduced to its last segment so no local path can travel.
    const name = file.name.split(/[\\/]/).pop() ?? file.name
    const issue = checkInputFile({ name, size: file.size }, limits, usedBytes(current, Date.now()))
    if (issue) { fileErrors[role] = issue; return }
    let content: string
    try {
      content = await file.text()
    } catch {
      fileErrors[role] = wt('fileUnreadable')
      return
    }
    if (disposed) return
    const invalid = checkJsonText(content)
    if (invalid) { fileErrors[role] = invalid; return }
    pending[role] = { name, size: file.size, content }
  }

  function discardFile(role: WorkflowInputRole): void {
    pending[role] = null
    fileErrors[role] = ''
  }

  /** Uploads the pending file; on any failure the pending file stays selected. A new upload becomes a new bound artifact. */
  function upload(role: WorkflowInputRole): Promise<boolean> {
    const file = pending[role]
    if (!file) return Promise.resolve(false)
    return mutate(`upload:${role}`, (signal) => uploadWorkflowFile(taskId, { revision: revision(), role, name: file.name, content: file.content }, signal), (result) => {
      if (pending[role] === file) pending[role] = null
      apply(result.task)
    })
  }

  /** Switches a role to another task-owned artifact, or clears it (`null`, offered for optional roles only). */
  const bind = (role: WorkflowInputRole, artifactId: string | null): Promise<boolean> =>
    mutate(`bind:${role}`, (signal) => putWorkflowInputs(taskId, { revision: revision(), bindings: { [role]: artifactId } }, signal), apply)

  /** Saves the question set as a NEW artifact version (draft or explicitly frozen); returns that artifact or null. */
  async function saveQuestionSet(content: Record<string, unknown>, frozen: boolean): Promise<WorkflowArtifact | null> {
    let saved: WorkflowArtifact | null = null
    await mutate(frozen ? 'question-set:freeze' : 'question-set:save', (signal) => putWorkflowQuestionSet(taskId, { revision: revision(), content, frozen }, signal), (result) => {
      saved = result.artifact
      apply(result.task)
    })
    return saved
  }

  /**
   * The EXACT body of an unknown-outcome submit is retained and resent byte-for-byte (same requestKey AND same revision): the
   * backend deduplicates only an identical payload, and a re-read after the unknown outcome may carry a newer revision. A different
   * intent (step/model/text) builds a fresh body with a new key and the current revision.
   */
  function retained<B>(current: PendingRequest<B> | null, fingerprint: string, build: () => B): PendingRequest<B> {
    return current !== null && current.fingerprint === fingerprint ? current : { fingerprint, body: build() }
  }

  /** Starts select/report with an explicit, confirmed model selection. Same intent after an uncertain outcome resends the same body. */
  async function startRun(stepId: WorkflowRunStepId, selection: ModelSelection, instruction: string): Promise<boolean> {
    if (!task.value || action.value !== null) return false
    const text = instruction.trim()
    const request = retained(pendingRun, JSON.stringify([stepId, selection.channelId, selection.modelId, selection.thinkingLevel, text]),
      (): WorkflowRunRequest => ({ revision: revision(), requestKey: generateUuid(), stepId, selection: { ...selection }, ...(text ? { instruction: text } : {}), confirmed: true }))
    pendingRun = request
    runUncertain.value = false
    let uncertain = false
    const ok = await mutate('run', (signal) => startWorkflowRun(taskId, request.body, signal), (result) => {
      pendingRun = null
      apply(result.task)
    }, () => { uncertain = true; runUncertain.value = true })
    if (!ok && !uncertain && !disposed) pendingRun = null
    return ok
  }

  /** Explicit stop of the CURRENT run only (never called on unmount or task switch). */
  function cancelRun(): Promise<boolean> {
    const runId = task.value?.activeRunId
    if (!runId) return Promise.resolve(false)
    return mutate('cancel', (signal) => cancelWorkflowRun(taskId, runId, signal), (result) => apply(result.task))
  }

  /** Task-context chat: explain-only by contract; persisted messages come back in the task snapshot. */
  async function sendChat(message: string, selection: ModelSelection, artifactId: string | null): Promise<boolean> {
    const text = message.trim()
    if (!task.value || !text || action.value !== null) return false
    const request = retained(pendingChat, JSON.stringify([text, selection.channelId, selection.modelId, selection.thinkingLevel, artifactId]),
      (): WorkflowChatRequest => ({ revision: revision(), requestKey: generateUuid(), message: text, selection: { ...selection }, ...(artifactId ? { artifactId } : {}), confirmed: true }))
    pendingChat = request
    chatUncertain.value = false
    let uncertain = false
    const ok = await mutate('chat', (signal) => postWorkflowChat(taskId, request.body, signal), (result) => {
      pendingChat = null
      apply(result.task)
    }, () => { uncertain = true; chatUncertain.value = true })
    if (!ok && !uncertain && !disposed) pendingChat = null
    return ok
  }

  // ---------------------------------------------------------------- artifact preview (bounded text read)

  /** Reads an attachment for preview. An expired attachment is never requested (its body no longer exists). */
  async function openPreview(artifactId: string): Promise<void> {
    previewController?.abort()
    previewController = null
    previewId.value = artifactId
    preview.value = null
    previewError.value = ''
    const target = task.value?.artifacts.find((item) => item.id === artifactId)
    if (target && isExpired(target)) { previewLoading.value = false; previewError.value = wt('artifactExpiredBody'); return }
    const controller = new AbortController()
    previewController = controller
    previewLoading.value = true
    try {
      const file = await fetchWorkflowFile(taskId, artifactId, controller.signal)
      // The deadline may have passed while the body was in flight: an expired body is not shown as valid.
      if (previewController === controller) {
        if (isArtifactExpired(file.artifact, Date.now())) previewError.value = wt('artifactExpiredBody')
        else preview.value = file
      }
    } catch (caught) {
      if (!isAbort(caught) && previewController === controller) {
        previewError.value = describeWorkflowError(caught)
        if (caught instanceof ApiError && caught.status === 410) void refresh()
      }
    } finally {
      if (previewController === controller) { previewLoading.value = false; previewController = null }
    }
  }

  function closePreview(): void {
    previewController?.abort()
    previewController = null
    previewId.value = null
    preview.value = null
    previewError.value = ''
    previewLoading.value = false
  }

  function chooseStage(next: WorkflowStepId): void {
    stageChosen = true
    stage.value = next
  }

  /** Stops observing only: timers, polls and in-flight requests are dropped; the backend run is NOT cancelled. */
  function dispose(): void {
    disposed = true
    stopPolling()
    stopClock()
    if (expiryTimer !== null) clearTimeout(expiryTimer)
    expiryTimer = null
    previewController?.abort()
    for (const controller of controllers) controller.abort()
    controllers.clear()
  }

  return {
    task, templates, template, runtime, loading, loadError, templatesError, notice, actionError, action, mutating, busy, activeRun, stage, events, pollError, now,
    expiryNow, historyLoading, historyComplete, isExpired,
    runUncertain, chatUncertain, pending, fileErrors, preview, previewId, previewLoading, previewError, roles: ROLES,
    load, refresh, rename, setArchived, unlinkQuestionSet, removeFile, chooseFile, discardFile, upload, bind, saveQuestionSet, startRun, cancelRun, sendChat, openPreview, closePreview, chooseStage, dispose,
  }
}

export type WorkflowTaskState = ReturnType<typeof useWorkflowTask>
