// Fixed collection contracts (CONTENT_SCHEMA.md section 6). Opus-owned shape.
import type { DecimalString, Id, IsoTimestamp, ItemEnvelope, ListEnvelope } from './common'

export type CollectionCapabilityKey = 'recentTwoDayAdsSales' | 'todaySpSales' | 'salesYesterdayToday'

/** Fixed presentation order (DESIGN_APPROVAL 4.8). */
export const COLLECTION_CAPABILITIES: readonly CollectionCapabilityKey[] = [
  'recentTwoDayAdsSales',
  'todaySpSales',
  'salesYesterdayToday',
]

export type RunState = 'pending' | 'queued' | 'running' | 'succeeded' | 'partial' | 'failed'

export const ACTIVE_RUN_STATES: readonly RunState[] = ['pending', 'queued', 'running']

/** v1.2: server-reported cause of a blocked capability (shown next to the reason text, never decided by the client). */
export type CollectionBlockCode =
  | 'backfillActive'
  | 'sourceIncomplete'
  | 'timezoneUnverified'
  | 'schedulerUnreachable'
  | 'notConfigured'
  | 'activeRun'
  | 'other'

/** v1.2: collection phase reported with the backfill banner. */
export type BackfillPhase = 'initial60Day' | 'sixMonthBackfill'

/** v1.2: window the server resolved for a run at submit time. */
export interface RunWindow {
  start: string
  end: string
  timezone: 'Asia/Shanghai'
}

export interface CollectionCapability {
  capabilityKey: CollectionCapabilityKey
  /** Server label; the UI uses its own label key and shows this as secondary text. */
  label: string
  /** Server-owned window description. */
  windowDescription: string
  available: boolean
  unavailableReason: string | null
  activeRunId: Id | null
  /** v1.2, optional: absent means the server did not classify the block. */
  blockCode?: CollectionBlockCode | null
}

export interface CollectionRun {
  /** Server-issued. Never supplied by the client. */
  runId: Id
  capabilityKey: CollectionCapabilityKey
  state: RunState
  /** Fraction 0..1 as decimal string, or null when unknown. */
  progress: DecimalString | null
  requestedAt: IsoTimestamp | null
  startedAt: IsoTimestamp | null
  finishedAt: IsoTimestamp | null
  /** Never contains credentials. */
  errorSummary: string | null
  warnings: string[]
  /** v1.2, optional: absent or null means the server did not report the resolved window. */
  window?: RunWindow | null
}

export interface CollectionStatus {
  capabilities: CollectionCapability[]
  latestRuns: CollectionRun[]
  backfill: { active: boolean; description: string | null; phase?: BackfillPhase | null } | null
  checkedAt: IsoTimestamp | null
}

export type CollectionStatusResponse = ItemEnvelope<CollectionStatus, Record<string, never>>

/** The only thing the client sends (AC-COL-05). */
export interface StartRunRequest {
  capabilityKey: CollectionCapabilityKey
}

export type StartRunResponse = ItemEnvelope<CollectionRun, StartRunRequest>

export type RunHistoryResponse = ListEnvelope<CollectionRun, { page: number; pageSize: number }>

// ---- Read-only collection health: database metadata + Qinglong task/instance evidence. No dispatch. ----

export type HealthState = 'succeeded' | 'running' | 'partial' | 'failed' | 'stale' | 'unknown' | 'paused'

export const HEALTH_STATES: readonly HealthState[] = ['succeeded', 'running', 'partial', 'failed', 'stale', 'unknown', 'paused']

export interface CollectionHealthSummary {
  /** Actual distinct Qinglong task count; null when the scheduler is unreadable. Never interfaceCount. */
  taskCount: number | null
  interfaceCount: number
  succeeded: number
  running: number
  partial: number
  failed: number
  stale: number
  unknown: number
  paused: number
}

export interface CollectionHealthRow {
  key: string
  source: 'erp' | 'mcp'
  interfaceId: string
  label: string
  dataset: string | null
  taskCount: number | null
  state: HealthState
  lastRunAt: IsoTimestamp | null
  lastSuccessAt: IsoTimestamp | null
  dataThrough: string | null
  /** Server reason (source failure vs publication evidence kept distinct by the server). */
  reason: string | null
}

export interface CollectionSchedulerTask {
  taskId: string
  name: string | null
  command: string
  kind: string
  interfaceId: string | null
  interfaceIds: string[]
  module: string | null
  schedule: string
  scheduleKind: 'cron' | 'manual'
  disabled: boolean | null
  status: number | null
  state: HealthState
  dataState: HealthState | null
  instancePhase: string | null
  instanceSettled: boolean
  exitCode: number | null
  startedAt: IsoTimestamp | null
  finishedAt: IsoTimestamp | null
  reason: string | null
  problem: string | null
}

export interface CollectionSchedulerHealth {
  readable: boolean
  checkedAt: IsoTimestamp | null
  source: string | null
  reason: string | null
  taskCount: number | null
  unmappedInterfaces: number
  timezone: string | null
  tasks: CollectionSchedulerTask[]
  instances: Array<{ taskId: string; instanceId: number | null; state: string; startedAt: IsoTimestamp | null; finishedAt: IsoTimestamp | null; exitCode: number | null }>
}

export interface CollectionHealth {
  checkedAt: IsoTimestamp
  businessDate: string
  businessTimeZone: string
  summary: CollectionHealthSummary
  rows: CollectionHealthRow[]
  /** Null for an older backend, never treated as an empty successful scheduler snapshot. */
  scheduler: CollectionSchedulerHealth | null
}
