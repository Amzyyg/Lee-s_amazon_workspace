// Pure helpers of the Workflow Task Workspace: input-file checks against the runtime-reported limits, task lookups, run progress
// and the readable question-set table model. No DOM, no network, no storage (unit-testable under node).
import type {
  RuntimeLimits,
  WorkflowArtifact,
  WorkflowEvent,
  WorkflowMessage,
  WorkflowInputRole,
  WorkflowRunStepId,
  WorkflowStepId,
  WorkflowStepRun,
  WorkflowTask,
  WorkflowTemplate,
} from '../../../types/agentWorkflow'
import { formatBytes, wt } from './workflowText'

// ---------------------------------------------------------------- input files

export interface PendingFile {
  name: string
  size: number
  content: string
}

/** Size/type checks BEFORE reading: only the runtime-reported limits are used (no locally invented quota). */
export function checkInputFile(file: { name: string; size: number }, limits: RuntimeLimits, usedTaskBytes: number): string | null {
  if (!/\.json$/i.test(file.name)) return wt('fileNotJson')
  if (file.size === 0) return wt('fileEmpty')
  if (file.size > limits.maxInputBytes) return wt('fileTooLarge', { size: formatBytes(file.size), limit: formatBytes(limits.maxInputBytes) })
  if (usedTaskBytes + file.size > limits.maxTaskBytes) return wt('fileTaskFull', { limit: formatBytes(limits.maxTaskBytes), used: formatBytes(usedTaskBytes) })
  return null
}

/** JSON validity of the read text. The parser message is NOT shown: engines quote a slice of the input, which may hold secrets. */
export function checkJsonText(text: string): string | null {
  if (text.trim() === '') return wt('fileEmpty')
  try {
    JSON.parse(text)
    return null
  } catch {
    return wt('fileInvalid')
  }
}

// ---------------------------------------------------------------- retention (72 h per attachment, docs §3/§7)

/**
 * The backend's own `expired` status, or the attachment's fixed `expiresAt` already passed on this clock. The second check keeps an
 * open page from treating a body as valid between the deadline and the next authoritative snapshot; it never un-expires anything.
 */
export function isArtifactExpired(artifact: Pick<WorkflowArtifact, 'status' | 'expiresAt'>, now: number): boolean {
  if (artifact.status === 'expired') return true
  const at = Date.parse(artifact.expiresAt)
  return Number.isFinite(at) && at <= now
}

/** Used task quota: expired attachments no longer hold a body and are not counted (same rule as the backend). */
export const usedBytes = (task: WorkflowTask, now: number = Date.now()): number =>
  task.artifacts.reduce((sum, item) => sum + (isArtifactExpired(item, now) ? 0 : item.bytes), 0)

/** Earliest future expiry among still-valid attachments (ms epoch) or null. */
export function nextExpiry(task: WorkflowTask, now: number): number | null {
  let next: number | null = null
  for (const item of task.artifacts) {
    if (isArtifactExpired(item, now)) continue
    const at = Date.parse(item.expiresAt)
    if (Number.isFinite(at) && (next === null || at < next)) next = at
  }
  return next
}

// ---------------------------------------------------------------- task lookups

export const artifactById = (task: WorkflowTask, id: string | null): WorkflowArtifact | null => (id === null ? null : task.artifacts.find((item) => item.id === id) ?? null)
export const runById = (task: WorkflowTask, id: string | null): WorkflowStepRun | null => (id === null ? null : task.runs.find((item) => item.id === id) ?? null)

/** Task-owned artifacts of one role, newest version first. */
export const artifactsOfRole = (task: WorkflowTask, role: string): WorkflowArtifact[] =>
  task.artifacts.filter((item) => item.role === role).sort((a, b) => b.version - a.version || b.createdAt.localeCompare(a.createdAt))

/** Runs of one step, newest attempt first. */
export const runsOfStep = (task: WorkflowTask, stepId: WorkflowStepRun['stepId']): WorkflowStepRun[] =>
  task.runs.filter((run) => run.stepId === stepId).sort((a, b) => b.attempt - a.attempt)

/** Display name of a run's step: the backend step title, or the chat label for task-chat runs. */
export const runStepTitle = (task: WorkflowTask, run: WorkflowStepRun): string =>
  run.stepId === 'chat' ? wt('chat') : task.steps.find((step) => step.id === run.stepId)?.title ?? run.stepId

/** Where an artifact came from: the producing run (step + attempt) or a user upload, plus the artifacts it was derived from. */
export function artifactSource(task: WorkflowTask, artifact: WorkflowArtifact): string {
  const run = runById(task, artifact.producerRunId)
  const parts = [run ? wt('artifactProducer', { step: runStepTitle(task, run), n: run.attempt }) : wt('artifactUploaded')]
  const parents = artifact.parentIds.map((id) => artifactById(task, id)).filter((item): item is WorkflowArtifact => item !== null)
  if (parents.length > 0) parts.push(wt('artifactParents', { names: parents.map((item) => `${item.name} v${item.version}`).join('、') }))
  return parts.join(' · ')
}

export const runOutputs = (task: WorkflowTask, run: WorkflowStepRun): WorkflowArtifact[] =>
  run.outputArtifactIds.map((id) => artifactById(task, id)).filter((item): item is WorkflowArtifact => item !== null)

/** Input roles shown on a stage: select needs the roles required for select; answers/report the roles required for report. */
export function stageRoles(template: WorkflowTemplate, stage: WorkflowStepId): WorkflowTemplate['inputRoles'] {
  const step: WorkflowRunStepId = stage === 'select' ? 'select' : 'report'
  return template.inputRoles.filter((spec) => spec.requiredFor === step)
}

/** Labels of required (non-optional) roles of a run step that are not bound yet; the backend still validates. */
export function missingRequired(template: WorkflowTemplate, task: WorkflowTask, step: WorkflowRunStepId): string[] {
  return template.inputRoles.filter((spec) => spec.requiredFor === step && !spec.optional && task.inputRefs[spec.role] === null).map((spec) => spec.label)
}

export const isOptionalRole = (template: WorkflowTemplate, role: WorkflowInputRole): boolean => template.inputRoles.some((spec) => spec.role === role && spec.optional)

// ---------------------------------------------------------------- progress

export interface ProgressView {
  phase: string
  message: string
  count: string | null
  elapsedMs: number
}

/** Real phase / counts only: the latest event of the run when present, else the run's own snapshot. Never a percentage. */
export function progressOf(run: WorkflowStepRun, events: readonly WorkflowEvent[], now: number): ProgressView {
  // A `message` event only points at an updated public message; it carries no phase/count of the run.
  const latest = [...events].reverse().find((event) => event.runId === run.id && event.kind !== 'message')
  const phase = latest?.phase || run.phase
  const message = latest?.message || run.progress.message
  const completed = latest ? latest.completed : run.progress.completed
  const total = latest ? latest.total : run.progress.total
  const count = completed !== null && total !== null ? wt('progressCount', { done: completed, total }) : completed !== null ? String(completed) : null
  const started = Date.parse(run.startedAt)
  const ended = run.endedAt === null ? now : Date.parse(run.endedAt)
  return { phase, message, count, elapsedMs: Number.isFinite(started) && Number.isFinite(ended) ? Math.max(0, ended - started) : 0 }
}

// ---------------------------------------------------------------- artifact preview

export type PreviewKind = 'markdown' | 'html' | 'json' | 'text'

export function previewKind(artifact: Pick<WorkflowArtifact, 'role' | 'mediaType' | 'name'>): PreviewKind {
  const media = artifact.mediaType.toLowerCase()
  if (artifact.role === 'report_html' || media.startsWith('text/html')) return 'html'
  if (artifact.role === 'report_md' || media.startsWith('text/markdown') || /\.md$/i.test(artifact.name)) return 'markdown'
  if (media.includes('json') || /\.json$/i.test(artifact.name)) return 'json'
  return 'text'
}

export function prettyJson(text: string): { text: string; parsed: boolean } {
  try {
    return { text: JSON.stringify(JSON.parse(text), null, 2), parsed: true }
  } catch {
    return { text, parsed: false }
  }
}

// ---------------------------------------------------------------- question set (handoff protocol v1, agent/skill-sources/.../handoff.md)

type Json = Record<string, unknown>

export interface QuestionRow {
  /** Local list key only. */
  key: number
  /** The stored question object; unknown keys and `source_question` are carried over untouched. */
  raw: Json
  questionId: string
  kind: string
  origin: string
  sourceQuestion: string | null
  collectionQuestion: string
  conditions: string
  rewriteNote: string
}

export interface QuestionSetDraft {
  base: Json
  rows: QuestionRow[]
}

let nextKey = 1
const isObject = (value: unknown): value is Json => value !== null && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown): string => (typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value))

/** A readable table model when the content has the known `questions[]` shape; null means "raw JSON editing only". */
export function questionSetDraft(content: unknown): QuestionSetDraft | null {
  if (!isObject(content) || !Array.isArray(content.questions) || !content.questions.every(isObject)) return null
  const rows = (content.questions as Json[]).map((raw): QuestionRow => ({
    key: nextKey++,
    raw,
    questionId: text(raw.question_id),
    kind: text(raw.question_kind),
    origin: text(raw.origin),
    sourceQuestion: typeof raw.source_question === 'string' ? raw.source_question : null,
    collectionQuestion: text(raw.collection_question),
    conditions: text(raw.conditions),
    rewriteNote: text(raw.rewrite_note),
  }))
  return { base: content, rows }
}

/** Appends a new supplementary question (no source question: it is newly written, never a fabricated original). */
export function addSupplementary(draft: QuestionSetDraft): void {
  const used = new Set(draft.rows.map((row) => row.questionId))
  let n = 1
  while (used.has(`supplementary-${String(n).padStart(2, '0')}`)) n += 1
  draft.rows.push({ key: nextKey++, raw: {}, questionId: `supplementary-${String(n).padStart(2, '0')}`, kind: 'supplementary', origin: 'additional', sourceQuestion: null, collectionQuestion: '', conditions: '', rewriteNote: '' })
}

/** The content to save. `source_question` is never written from the table: an existing original stays exactly as stored. */
export function questionSetContent(draft: QuestionSetDraft): Json {
  return {
    ...draft.base,
    questions: draft.rows.map((row) => ({
      ...row.raw,
      question_id: row.questionId,
      question_kind: row.kind,
      origin: row.origin,
      ...('source_question' in row.raw ? {} : { source_question: null }),
      collection_question: row.collectionQuestion,
      conditions: row.conditions,
      rewrite_note: row.rewriteNote,
    })),
  }
}

/** A changed collection question without a rewrite note (the protocol requires the note). */
export const needsRewriteNote = (row: QuestionRow): boolean => row.sourceQuestion !== null && row.collectionQuestion.trim() !== row.sourceQuestion.trim() && row.rewriteNote.trim() === ''

export function questionSetMeta(content: Json): { id: string; version: string; status: string } {
  return { id: text(content.question_set_id) || '—', version: text(content.question_set_version) || '—', status: text(content.status) || '—' }
}

/** Raw advanced editor: must be a JSON object. */
export function parseRawQuestionSet(raw: string): { content: Json | null; error: string | null } {
  try {
    const value = JSON.parse(raw) as unknown
    return isObject(value) ? { content: value, error: null } : { content: null, error: wt('qsRawMustObject') }
  } catch (caught) {
    return { content: null, error: wt('qsRawInvalid', { reason: caught instanceof Error ? caught.message.slice(0, 160) : 'JSON.parse' }) }
  }
}

/**
 * "复制Top5问题": the CURRENT editor value of each origin=top5 collection question, in displayed order, one per line. Source/original
 * text, conditions, rewrite notes and core/additional questions are never included; an inner line break would split one question
 * into two lines, so it is folded to a space. Empty questions are skipped.
 */
export function top5Questions(rows: readonly Pick<QuestionRow, 'origin' | 'collectionQuestion'>[]): string[] {
  return rows.filter((row) => row.origin === 'top5').map((row) => row.collectionQuestion.replace(/\s*[\r\n]+\s*/g, ' ').trim()).filter((line) => line !== '')
}

// ---------------------------------------------------------------- task timeline (right panel)

export type TimelineItem =
  | { type: 'message'; key: string; at: string; message: WorkflowMessage; artifactIds: string[] }
  | { type: 'event'; key: string; at: string; event: WorkflowEvent }

/**
 * The user-visible task history in event-sequence order. A `message` event is only a reference: each message is shown ONCE, at the
 * first event that references it, with the snapshot's current (possibly still growing) content; the notification text itself is
 * never shown and never appended as a body. Messages that no event references (legacy records) are placed by their own createdAt
 * among the event items; nothing else is invented.
 */
export function buildTimeline(task: Pick<WorkflowTask, 'messages'>, events: readonly WorkflowEvent[]): TimelineItem[] {
  const byId = new Map(task.messages.map((message) => [message.id, message]))
  const placed = new Set<string>()
  const items: TimelineItem[] = []
  for (const event of events) {
    if (event.kind === 'message') {
      const message = event.messageId ? byId.get(event.messageId) : undefined
      if (!message || placed.has(message.id)) continue
      placed.add(message.id)
      items.push({ type: 'message', key: `m:${message.id}`, at: event.createdAt, message, artifactIds: event.artifactIds ?? [] })
    } else {
      items.push({ type: 'event', key: `e:${event.sequence}`, at: event.createdAt, event })
    }
  }
  for (const message of task.messages) {
    if (placed.has(message.id)) continue
    const time = Date.parse(message.createdAt)
    const index = Number.isFinite(time) ? items.findIndex((item) => Date.parse(item.at) > time) : -1
    items.splice(index < 0 ? items.length : index, 0, { type: 'message', key: `m:${message.id}`, at: message.createdAt, message, artifactIds: [] })
  }
  return items
}

// ---------------------------------------------------------------- compact process display (right panel)

/** A contiguous span of one run's status/progress events (model requests, tool steps, script phases), shown collapsed. */
export interface ProcessSpan {
  type: 'process'
  /** Stable across polls and replaced snapshots: the span only ever grows at its end, so run + first sequence never changes. */
  key: string
  at: string
  runId: string | null
  events: WorkflowEvent[]
}
export type ChatEntry = TimelineItem | ProcessSpan

const TERMINAL_PHASES = new Set(['completed', 'failed', 'cancelled', 'interrupted'])

/**
 * Events that always stay on their own visible line instead of being folded into process detail: uploads/bindings (input),
 * result files (output, or any event carrying attachment links), errors and a run's terminal status.
 */
export function isOutcomeEvent(event: WorkflowEvent): boolean {
  if (event.kind === 'input' || event.kind === 'output' || event.kind === 'error') return true
  if ((event.artifactIds?.length ?? 0) > 0) return true
  return event.kind === 'status' && TERMINAL_PHASES.has(event.phase)
}

/**
 * Folds contiguous non-outcome events of the same run into one ProcessSpan, in place. Order is untouched: public messages and
 * outcome events stay exactly where buildTimeline placed them, and every event is kept (nothing truncated or dropped).
 */
export function groupTimeline(items: readonly TimelineItem[]): ChatEntry[] {
  const entries: ChatEntry[] = []
  let open: ProcessSpan | null = null
  for (const item of items) {
    if (item.type === 'event' && !isOutcomeEvent(item.event)) {
      if (open && open.runId === item.event.runId) { open.events.push(item.event); continue }
      open = { type: 'process', key: `p:${item.event.runId ?? '-'}:${item.event.sequence}`, at: item.at, runId: item.event.runId, events: [item.event] }
      entries.push(open)
      continue
    }
    open = null
    entries.push(item)
  }
  return entries
}

export interface ProcessSummary {
  /** The span's latest real event (its message is the live one-line summary, e.g. "模型请求 7，等待分析。"). */
  latest: WorkflowEvent
  records: number
  /** Real model-request events in the span (backend phase `model`); 0 when none. */
  modelRequests: number
  /** Real count carried by the latest event itself (never an older one, never a percentage); null when it has none. */
  count: string | null
}

export function processSummary(span: Pick<ProcessSpan, 'events'>): ProcessSummary {
  const latest = span.events[span.events.length - 1]!
  const count = latest.completed === null ? null : latest.total !== null ? wt('progressCount', { done: latest.completed, total: latest.total }) : String(latest.completed)
  return { latest, records: span.events.length, modelRequests: span.events.filter((event) => event.phase === 'model').length, count }
}
