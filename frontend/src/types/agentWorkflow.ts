// Workflow Library + Task Workspace V1 wire types (docs/agent/WORKFLOW-WORKSPACE-API.md §3). The backend templates/runtime are the
// only source of templates, steps, limits and task state; nothing here is a local fixture or a second configuration store.
import type { Selection } from './agent'

export const WORKFLOW_INPUT_ROLES = ['questions', 'market', 'own'] as const
export type WorkflowInputRole = (typeof WORKFLOW_INPUT_ROLES)[number]

export const WORKFLOW_STEP_IDS = ['select', 'answers', 'report'] as const
export type WorkflowStepId = (typeof WORKFLOW_STEP_IDS)[number]

/** Only these steps start a model-bearing run; `answers` is an upload stage without a process. */
export const WORKFLOW_RUN_STEP_IDS = ['select', 'report'] as const
export type WorkflowRunStepId = (typeof WORKFLOW_RUN_STEP_IDS)[number]

export const WORKFLOW_RUN_KINDS = ['select', 'report', 'chat'] as const
export type WorkflowRunKind = (typeof WORKFLOW_RUN_KINDS)[number]

export const WORKFLOW_STEP_KINDS = ['analysis', 'upload'] as const
export type WorkflowStepKind = (typeof WORKFLOW_STEP_KINDS)[number]

export const WORKFLOW_TASK_STATUSES = ['active', 'waiting', 'completed', 'archived'] as const
export type WorkflowTaskStatus = (typeof WORKFLOW_TASK_STATUSES)[number]

export const WORKFLOW_STEP_STATUSES = ['pending', 'ready', 'running', 'waiting', 'completed', 'skipped', 'failed', 'cancelled', 'interrupted', 'stale'] as const
export type WorkflowStepStatus = (typeof WORKFLOW_STEP_STATUSES)[number]

export const WORKFLOW_RUN_STATUSES = ['accepted', 'running', 'completed', 'failed', 'cancelled', 'interrupted'] as const
export type WorkflowRunStatus = (typeof WORKFLOW_RUN_STATUSES)[number]

/** `expired`: the 72-hour retention removed the body; id/name/version metadata stays for history. */
export const WORKFLOW_ARTIFACT_STATUSES = ['ready', 'invalid', 'expired'] as const
export type WorkflowArtifactStatus = (typeof WORKFLOW_ARTIFACT_STATUSES)[number]

/** `input`: a non-run upload / binding / question-set action (runId null). */
export const WORKFLOW_EVENT_KINDS = ['status', 'progress', 'output', 'error', 'message', 'input'] as const
export type WorkflowEventKind = (typeof WORKFLOW_EVENT_KINDS)[number]

export const WORKFLOW_MESSAGE_STATUSES = ['streaming', 'completed', 'failed', 'cancelled', 'interrupted'] as const
export type WorkflowMessageStatus = (typeof WORKFLOW_MESSAGE_STATUSES)[number]

export type ModelSelection = Selection

export interface RuntimeLimits {
  maxInputBytes: number
  maxTaskBytes: number
  maxPreviewChars: number
}

export interface RuntimeCapability {
  available: boolean
  reason: string | null
  executionMode: string
  limits: RuntimeLimits
}

export interface WorkflowInputRoleSpec {
  role: WorkflowInputRole
  label: string
  requiredFor: WorkflowRunStepId
  optional: boolean
}

export interface WorkflowTemplateStep {
  id: WorkflowStepId
  title: string
  kind: WorkflowStepKind
  description: string
}

export interface WorkflowTemplate {
  id: string
  version: number
  title: string
  description: string
  inputRoles: WorkflowInputRoleSpec[]
  steps: WorkflowTemplateStep[]
  outputRoles: string[]
}

export interface WorkflowTemplateList {
  items: WorkflowTemplate[]
  runtime: RuntimeCapability
}

export interface WorkflowTaskSummary {
  id: string
  templateId: string
  templateVersion: number
  title: string
  revision: number
  status: WorkflowTaskStatus
  phase: WorkflowStepId
  createdAt: string
  updatedAt: string
  activeRunId: string | null
}

export interface WorkflowStep {
  id: WorkflowStepId
  title: string
  kind: WorkflowStepKind
  status: WorkflowStepStatus
  latestRunId: string | null
  note: string | null
}

export interface WorkflowArtifact {
  id: string
  role: string
  name: string
  mediaType: string
  bytes: number
  version: number
  createdAt: string
  /** Always createdAt + 72h (normalized by the backend for old records). */
  expiresAt: string
  /** Actual removal time of the body; null while not removed. */
  expiredAt: string | null
  /** Manual removal: content is gone; expired status keeps all existing availability gates consistent. */
  deletedAt?: string | null
  producerRunId: string | null
  parentIds: string[]
  status: WorkflowArtifactStatus
  frozen: boolean
}

export interface WorkflowRunError {
  code: string
  message: string
}

export interface WorkflowRunProgress {
  message: string
  completed: number | null
  total: number | null
}

export interface WorkflowStepRun {
  id: string
  stepId: WorkflowRunKind
  attempt: number
  status: WorkflowRunStatus
  phase: string
  inputArtifactIds: string[]
  outputArtifactIds: string[]
  selection: ModelSelection
  agentTaskId: string | null
  agentRunId: string | null
  startedAt: string
  endedAt: string | null
  error: WorkflowRunError | null
  progress: WorkflowRunProgress
}

export interface WorkflowMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: string
  runId: string | null
  artifactId: string | null
  /** Absent = legacy completed message. `streaming` content grows in place (same id) as the backend persists public deltas. */
  status?: WorkflowMessageStatus
}

export type WorkflowInputRefs = Record<WorkflowInputRole, string | null>

export interface WorkflowTask extends WorkflowTaskSummary {
  sessionId: string | null
  selection: ModelSelection | null
  inputRefs: WorkflowInputRefs
  questionSetArtifactId: string | null
  steps: WorkflowStep[]
  artifacts: WorkflowArtifact[]
  runs: WorkflowStepRun[]
  messages: WorkflowMessage[]
}

export interface WorkflowEvent {
  sequence: number
  /** null for non-run inputs (upload / binding / question set). */
  runId: string | null
  stepId: string
  kind: WorkflowEventKind
  phase: string
  message: string
  completed: number | null
  total: number | null
  createdAt: string
  /** Reference to one task.messages entry (a message event is a notification, never the body). */
  messageId?: string
  /** Real task artifacts this event refers to (inputs, saved question set, produced outputs). */
  artifactIds?: string[]
}

export interface WorkflowEventPage {
  events: WorkflowEvent[]
  next: number
  hasMore: boolean
}

/** Bounded text read: `content` is at most runtime.limits.maxPreviewChars; `truncated` is the backend's own flag. */
export interface WorkflowFileContent {
  artifact: WorkflowArtifact
  content: string
  truncated: boolean
  totalChars: number
}

export interface WorkflowTaskWithRun {
  task: WorkflowTask
  run: WorkflowStepRun
}

export interface WorkflowTaskWithArtifact {
  task: WorkflowTask
  artifact: WorkflowArtifact
}

/** PUT /inputs: only the roles being changed are sent; `null` clears a binding. */
export type WorkflowBindings = Partial<Record<WorkflowInputRole, string | null>>

export interface WorkflowRunRequest {
  revision: number
  requestKey: string
  stepId: WorkflowRunStepId
  selection: ModelSelection
  instruction?: string
  confirmed: true
}

export interface WorkflowChatRequest {
  revision: number
  requestKey: string
  message: string
  selection: ModelSelection
  artifactId?: string
  confirmed: true
}
