// Workflow Library + Task Workspace adapters (docs/agent/WORKFLOW-WORKSPACE-API.md §3). Base <API_BASE>/agent/workflows under the
// existing Agent authentication. Strict parsers: a malformed payload is a visible protocol error, never a partially drawn task.
// No mock data, no fallback and no automatic retry of any POST/PUT/PATCH (an uncertain write is reconciled by an explicit GET).
import { buildUrl, deleteJson, getJson, patchJson, postJson, putJson } from './http'
import { parseSelection } from './agent'
import { arr, bool, int, nullable, oneOf, rec, str, strArr, ValidationError, type Rec } from './validate'
import {
  WORKFLOW_ARTIFACT_STATUSES,
  WORKFLOW_EVENT_KINDS,
  WORKFLOW_MESSAGE_STATUSES,
  WORKFLOW_INPUT_ROLES,
  WORKFLOW_RUN_KINDS,
  WORKFLOW_RUN_STATUSES,
  WORKFLOW_RUN_STEP_IDS,
  WORKFLOW_STEP_IDS,
  WORKFLOW_STEP_KINDS,
  WORKFLOW_STEP_STATUSES,
  WORKFLOW_TASK_STATUSES,
  type RuntimeCapability,
  type WorkflowArtifact,
  type WorkflowBindings,
  type WorkflowChatRequest,
  type WorkflowEvent,
  type WorkflowEventPage,
  type WorkflowFileContent,
  type WorkflowInputRole,
  type WorkflowMessage,
  type WorkflowRunRequest,
  type WorkflowStep,
  type WorkflowStepRun,
  type WorkflowTask,
  type WorkflowTaskSummary,
  type WorkflowTaskWithArtifact,
  type WorkflowTaskWithRun,
  type WorkflowTemplate,
  type WorkflowTemplateList,
} from '../types/agentWorkflow'

// ---------------------------------------------------------------- parsers

function nonNeg(value: unknown, path: string): number {
  const n = int(value, path)
  if (n < 0) throw new ValidationError(path, 'non-negative integer')
  return n
}

function positive(value: unknown, path: string): number {
  const n = int(value, path)
  if (n < 1) throw new ValidationError(path, 'positive integer')
  return n
}

function id(value: unknown, path: string): string {
  const text = str(value, path)
  if (text === '') throw new ValidationError(path, 'non-empty id')
  return text
}

/** A nullable field that must be present (`null` is an explicit "none", never a forgotten key). */
function present<T>(r: Rec, key: string, path: string, parse: (value: unknown, p: string) => T): T | null {
  if (!(key in r)) throw new ValidationError(`${path}.${key}`, 'present (value or null)')
  return nullable(r[key], `${path}.${key}`, parse)
}

const countOrNull = (value: unknown, path: string): number | null => (value === null ? null : nonNeg(value, path))

export function parseRuntime(raw: unknown, path = 'runtime'): RuntimeCapability {
  const r = rec(raw, path)
  const limits = rec(r.limits, `${path}.limits`)
  return {
    available: bool(r.available, `${path}.available`),
    reason: present(r, 'reason', path, str),
    executionMode: str(r.executionMode, `${path}.executionMode`),
    limits: {
      maxInputBytes: positive(limits.maxInputBytes, `${path}.limits.maxInputBytes`),
      maxTaskBytes: positive(limits.maxTaskBytes, `${path}.limits.maxTaskBytes`),
      maxPreviewChars: positive(limits.maxPreviewChars, `${path}.limits.maxPreviewChars`),
    },
  }
}

export function parseTemplate(raw: unknown, path = 'template'): WorkflowTemplate {
  const r = rec(raw, path)
  const steps = arr(r.steps, `${path}.steps`, (value, p) => {
    const s = rec(value, p)
    return { id: oneOf(s.id, `${p}.id`, WORKFLOW_STEP_IDS), title: str(s.title, `${p}.title`), kind: oneOf(s.kind, `${p}.kind`, WORKFLOW_STEP_KINDS), description: str(s.description, `${p}.description`) }
  })
  if (new Set(steps.map((step) => step.id)).size !== steps.length) throw new ValidationError(`${path}.steps`, 'unique step ids')
  const inputRoles = arr(r.inputRoles, `${path}.inputRoles`, (value, p) => {
    const s = rec(value, p)
    return { role: oneOf(s.role, `${p}.role`, WORKFLOW_INPUT_ROLES), label: str(s.label, `${p}.label`), requiredFor: oneOf(s.requiredFor, `${p}.requiredFor`, WORKFLOW_RUN_STEP_IDS), optional: bool(s.optional, `${p}.optional`) }
  })
  if (new Set(inputRoles.map((item) => item.role)).size !== inputRoles.length) throw new ValidationError(`${path}.inputRoles`, 'unique roles')
  return { id: id(r.id, `${path}.id`), version: positive(r.version, `${path}.version`), title: str(r.title, `${path}.title`), description: str(r.description, `${path}.description`), inputRoles, steps, outputRoles: strArr(r.outputRoles, `${path}.outputRoles`) }
}

export function parseTemplateList(raw: unknown): WorkflowTemplateList {
  const r = rec(raw, 'templates')
  return { items: arr(r.items, 'templates.items', parseTemplate), runtime: parseRuntime(r.runtime, 'templates.runtime') }
}

function summaryFields(r: Rec, path: string): WorkflowTaskSummary {
  return {
    id: id(r.id, `${path}.id`),
    templateId: id(r.templateId, `${path}.templateId`),
    templateVersion: positive(r.templateVersion, `${path}.templateVersion`),
    title: str(r.title, `${path}.title`),
    revision: nonNeg(r.revision, `${path}.revision`),
    status: oneOf(r.status, `${path}.status`, WORKFLOW_TASK_STATUSES),
    phase: oneOf(r.phase, `${path}.phase`, WORKFLOW_STEP_IDS),
    createdAt: str(r.createdAt, `${path}.createdAt`),
    updatedAt: str(r.updatedAt, `${path}.updatedAt`),
    activeRunId: present(r, 'activeRunId', path, id),
  }
}

export const parseTaskSummary = (raw: unknown, path = 'task'): WorkflowTaskSummary => summaryFields(rec(raw, path), path)

export function parseTaskList(raw: unknown): WorkflowTaskSummary[] {
  return arr(rec(raw, 'tasks').items, 'tasks.items', parseTaskSummary)
}

export function parseArtifact(raw: unknown, path = 'artifact'): WorkflowArtifact {
  const r = rec(raw, path)
  return {
    id: id(r.id, `${path}.id`),
    role: id(r.role, `${path}.role`),
    name: str(r.name, `${path}.name`),
    mediaType: str(r.mediaType, `${path}.mediaType`),
    bytes: nonNeg(r.bytes, `${path}.bytes`),
    version: positive(r.version, `${path}.version`),
    createdAt: str(r.createdAt, `${path}.createdAt`),
    expiresAt: str(r.expiresAt, `${path}.expiresAt`),
    expiredAt: present(r, 'expiredAt', path, str),
    ...(r.deletedAt !== undefined ? { deletedAt: nullable(r.deletedAt, `${path}.deletedAt`, str) } : {}),
    producerRunId: present(r, 'producerRunId', path, id),
    parentIds: strArr(r.parentIds, `${path}.parentIds`),
    status: oneOf(r.status, `${path}.status`, WORKFLOW_ARTIFACT_STATUSES),
    frozen: bool(r.frozen, `${path}.frozen`),
  }
}

function parseStep(raw: unknown, path: string): WorkflowStep {
  const r = rec(raw, path)
  return {
    id: oneOf(r.id, `${path}.id`, WORKFLOW_STEP_IDS),
    title: str(r.title, `${path}.title`),
    kind: oneOf(r.kind, `${path}.kind`, WORKFLOW_STEP_KINDS),
    status: oneOf(r.status, `${path}.status`, WORKFLOW_STEP_STATUSES),
    latestRunId: present(r, 'latestRunId', path, id),
    note: present(r, 'note', path, str),
  }
}

export function parseRun(raw: unknown, path = 'run'): WorkflowStepRun {
  const r = rec(raw, path)
  const progress = rec(r.progress, `${path}.progress`)
  return {
    id: id(r.id, `${path}.id`),
    stepId: oneOf(r.stepId, `${path}.stepId`, WORKFLOW_RUN_KINDS),
    attempt: positive(r.attempt, `${path}.attempt`),
    status: oneOf(r.status, `${path}.status`, WORKFLOW_RUN_STATUSES),
    phase: str(r.phase, `${path}.phase`),
    inputArtifactIds: strArr(r.inputArtifactIds, `${path}.inputArtifactIds`),
    outputArtifactIds: strArr(r.outputArtifactIds, `${path}.outputArtifactIds`),
    selection: parseSelection(r.selection, `${path}.selection`),
    agentTaskId: present(r, 'agentTaskId', path, str),
    agentRunId: present(r, 'agentRunId', path, str),
    startedAt: str(r.startedAt, `${path}.startedAt`),
    endedAt: present(r, 'endedAt', path, str),
    error: present(r, 'error', path, (value, p) => {
      const e = rec(value, p)
      return { code: str(e.code, `${p}.code`), message: str(e.message, `${p}.message`) }
    }),
    progress: {
      message: str(progress.message, `${path}.progress.message`),
      completed: countOrNull(progress.completed, `${path}.progress.completed`),
      total: countOrNull(progress.total, `${path}.progress.total`),
    },
  }
}

function parseMessage(raw: unknown, path: string): WorkflowMessage {
  const r = rec(raw, path)
  return {
    id: id(r.id, `${path}.id`),
    role: oneOf(r.role, `${path}.role`, ['user', 'assistant'] as const),
    content: str(r.content, `${path}.content`),
    createdAt: str(r.createdAt, `${path}.createdAt`),
    runId: present(r, 'runId', path, id),
    artifactId: present(r, 'artifactId', path, id),
    // Optional: absent means a legacy completed message.
    ...(r.status === undefined ? {} : { status: oneOf(r.status, `${path}.status`, WORKFLOW_MESSAGE_STATUSES) }),
  }
}

export function parseTask(raw: unknown, path = 'task'): WorkflowTask {
  const r = rec(raw, path)
  const refs = rec(r.inputRefs, `${path}.inputRefs`)
  const inputRefs = Object.fromEntries(WORKFLOW_INPUT_ROLES.map((role) => [role, present(refs, role, `${path}.inputRefs`, id)])) as Record<WorkflowInputRole, string | null>
  const artifacts = arr(r.artifacts, `${path}.artifacts`, parseArtifact)
  if (new Set(artifacts.map((item) => item.id)).size !== artifacts.length) throw new ValidationError(`${path}.artifacts`, 'unique artifact ids')
  const runs = arr(r.runs, `${path}.runs`, parseRun)
  const task: WorkflowTask = {
    ...summaryFields(r, path),
    sessionId: present(r, 'sessionId', path, str),
    selection: present(r, 'selection', path, parseSelection),
    inputRefs,
    questionSetArtifactId: present(r, 'questionSetArtifactId', path, id),
    steps: arr(r.steps, `${path}.steps`, parseStep),
    artifacts,
    runs,
    messages: arr(r.messages, `${path}.messages`, parseMessage),
  }
  if (task.activeRunId !== null && !runs.some((run) => run.id === task.activeRunId)) throw new ValidationError(`${path}.activeRunId`, 'a run of this task')
  return task
}

const taskEnvelope = (raw: unknown): WorkflowTask => parseTask(rec(raw, 'response').task, 'response.task')

function taskWithRun(raw: unknown): WorkflowTaskWithRun {
  const r = rec(raw, 'response')
  return { task: parseTask(r.task, 'response.task'), run: parseRun(r.run, 'response.run') }
}

function taskWithArtifact(raw: unknown): WorkflowTaskWithArtifact {
  const r = rec(raw, 'response')
  return { task: parseTask(r.task, 'response.task'), artifact: parseArtifact(r.artifact, 'response.artifact') }
}

export function parseEvent(raw: unknown, path = 'event'): WorkflowEvent {
  const r = rec(raw, path)
  return {
    sequence: nonNeg(r.sequence, `${path}.sequence`),
    runId: present(r, 'runId', path, id),
    stepId: str(r.stepId, `${path}.stepId`),
    kind: oneOf(r.kind, `${path}.kind`, WORKFLOW_EVENT_KINDS),
    phase: str(r.phase, `${path}.phase`),
    message: str(r.message, `${path}.message`),
    completed: countOrNull(r.completed, `${path}.completed`),
    total: countOrNull(r.total, `${path}.total`),
    createdAt: str(r.createdAt, `${path}.createdAt`),
    ...(r.messageId === undefined ? {} : { messageId: id(r.messageId, `${path}.messageId`) }),
    ...(r.artifactIds === undefined ? {} : { artifactIds: strArr(r.artifactIds, `${path}.artifactIds`) }),
  }
}

export function parseEventPage(raw: unknown, after: number): WorkflowEventPage {
  const r = rec(raw, 'events')
  const events = arr(r.events, 'events.events', parseEvent)
  const next = nonNeg(r.next, 'events.next')
  // 1-based sequences, `after` exclusive, next = last returned sequence (or `after` when none returned).
  if (events.some((event, index) => event.sequence < 1 || event.sequence <= (index > 0 ? events[index - 1]!.sequence : after))) throw new ValidationError('events.events', `ascending sequences after ${after}`)
  if (next !== (events.length ? events[events.length - 1]!.sequence : after)) throw new ValidationError('events.next', 'last returned sequence or the cursor')
  return { events, next, hasMore: bool(r.hasMore, 'events.hasMore') }
}

export function parseFileContent(raw: unknown): WorkflowFileContent {
  const r = rec(raw, 'file')
  const content = str(r.content, 'file.content')
  const truncated = bool(r.truncated, 'file.truncated')
  const totalChars = nonNeg(r.totalChars, 'file.totalChars')
  if (truncated ? totalChars <= content.length : totalChars !== content.length) throw new ValidationError('file.totalChars', 'consistent with content and truncated')
  return { artifact: parseArtifact(r.artifact, 'file.artifact'), content, truncated, totalChars }
}

// ---------------------------------------------------------------- endpoints

const BASE = '/agent/workflows'
const READ_TIMEOUT_MS = 30_000
const WRITE_TIMEOUT_MS = 30_000
// An 8 MiB JSON text upload is bounded by the server's own 12 MiB request limit; the browser waits long enough for that body.
const UPLOAD_TIMEOUT_MS = 120_000

const taskPath = (taskId: string): string => `${BASE}/tasks/${encodeURIComponent(taskId)}`
const filePath = (taskId: string, artifactId: string): string => `${taskPath(taskId)}/files/${encodeURIComponent(artifactId)}`

export const fetchWorkflowTemplates = (signal: AbortSignal): Promise<WorkflowTemplateList> =>
  getJson(`${BASE}/templates`, { signal, timeoutMs: READ_TIMEOUT_MS }, parseTemplateList)

export const fetchWorkflowTasks = (signal: AbortSignal): Promise<WorkflowTaskSummary[]> =>
  getJson(`${BASE}/tasks`, { signal, timeoutMs: READ_TIMEOUT_MS }, parseTaskList)

export const createWorkflowTask = (body: { templateId: string; templateVersion: number; title: string }, signal: AbortSignal): Promise<WorkflowTask> =>
  postJson(`${BASE}/tasks`, { body, signal, timeoutMs: WRITE_TIMEOUT_MS }, taskEnvelope)

export const fetchWorkflowTask = (taskId: string, signal: AbortSignal): Promise<WorkflowTask> =>
  getJson(taskPath(taskId), { signal, timeoutMs: READ_TIMEOUT_MS }, taskEnvelope)

/** `questionSetArtifactId: null` only explicitly unlinks the current question set (non-null is rejected by the backend). */
export const patchWorkflowTask = (taskId: string, body: { revision: number; title?: string; archived?: boolean; questionSetArtifactId?: null }, signal: AbortSignal): Promise<WorkflowTask> =>
  patchJson(taskPath(taskId), { body, signal, timeoutMs: WRITE_TIMEOUT_MS }, taskEnvelope)

/** `content` is the UTF-8 text of the chosen file; only its display name travels, never a local path. */
export const uploadWorkflowFile = (taskId: string, body: { revision: number; role: WorkflowInputRole; name: string; content: string }, signal: AbortSignal): Promise<WorkflowTaskWithArtifact> =>
  postJson(`${taskPath(taskId)}/files`, { body, signal, timeoutMs: UPLOAD_TIMEOUT_MS }, taskWithArtifact)

export const putWorkflowInputs = (taskId: string, body: { revision: number; bindings: WorkflowBindings }, signal: AbortSignal): Promise<WorkflowTask> =>
  putJson(`${taskPath(taskId)}/inputs`, { body, signal, timeoutMs: WRITE_TIMEOUT_MS }, taskEnvelope)

export const putWorkflowQuestionSet = (taskId: string, body: { revision: number; content: Record<string, unknown>; frozen: boolean }, signal: AbortSignal): Promise<WorkflowTaskWithArtifact> =>
  putJson(`${taskPath(taskId)}/question-set`, { body, signal, timeoutMs: WRITE_TIMEOUT_MS }, taskWithArtifact)

export const startWorkflowRun = (taskId: string, body: WorkflowRunRequest, signal: AbortSignal): Promise<WorkflowTaskWithRun> =>
  postJson(`${taskPath(taskId)}/runs`, { body, signal, timeoutMs: WRITE_TIMEOUT_MS }, taskWithRun)

export const fetchWorkflowEvents = (taskId: string, after: number, signal: AbortSignal): Promise<WorkflowEventPage> =>
  getJson(`${taskPath(taskId)}/events`, { query: { after }, signal, timeoutMs: READ_TIMEOUT_MS }, (raw) => parseEventPage(raw, after))

export const cancelWorkflowRun = (taskId: string, runId: string, signal: AbortSignal): Promise<WorkflowTaskWithRun> =>
  postJson(`${taskPath(taskId)}/runs/${encodeURIComponent(runId)}/cancel`, { body: { confirmed: true }, signal, timeoutMs: WRITE_TIMEOUT_MS }, taskWithRun)

export const postWorkflowChat = (taskId: string, body: WorkflowChatRequest, signal: AbortSignal): Promise<WorkflowTaskWithRun> =>
  postJson(`${taskPath(taskId)}/chat`, { body, signal, timeoutMs: WRITE_TIMEOUT_MS }, taskWithRun)

export const fetchWorkflowFile = (taskId: string, artifactId: string, signal: AbortSignal): Promise<WorkflowFileContent> =>
  getJson(filePath(taskId, artifactId), { signal, timeoutMs: READ_TIMEOUT_MS }, parseFileContent)

/** The authenticated attachment route (same-origin cookie); the server sets the exact Content-Type / Content-Disposition. */
export const workflowDownloadUrl = (taskId: string, artifactId: string): string => buildUrl(`${filePath(taskId, artifactId)}/download`)

export const deleteWorkflowFile = (taskId: string, artifactId: string, revision: number, signal: AbortSignal): Promise<WorkflowTask> =>
  deleteJson(filePath(taskId, artifactId), { body: { revision, confirmed: true }, signal, timeoutMs: WRITE_TIMEOUT_MS }, taskEnvelope)
