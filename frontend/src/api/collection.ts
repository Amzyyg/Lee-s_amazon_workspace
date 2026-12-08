// Fixed collection adapter. The client sends only a capabilityKey (AC-COL-05).
import { endpoints } from './endpoints'
import { getJson, postJson } from './http'
import {
  ValidationError,
  arr,
  bool,
  decOrNull,
  echoMatching,
  echoNone,
  int,
  intOrNull,
  nullable,
  oneOf,
  parseItemEnvelope,
  parseListEnvelope,
  rec,
  str,
  strArr,
  strOrNull,
  type Parser,
} from './validate'
import type {
  BackfillPhase,
  CollectionBlockCode,
  CollectionCapability,
  CollectionHealth,
  CollectionHealthRow,
  CollectionHealthSummary,
  CollectionSchedulerHealth,
  CollectionSchedulerTask,
  CollectionRun,
  CollectionStatus,
  CollectionStatusResponse,
  RunHistoryResponse,
  RunState,
  RunWindow,
  StartRunRequest,
  StartRunResponse,
} from '../types/collection'
import { HEALTH_STATES } from '../types/collection'

const KEYS = ['recentTwoDayAdsSales', 'todaySpSales', 'salesYesterdayToday'] as const
const RUN_STATES: readonly RunState[] = ['pending', 'queued', 'running', 'succeeded', 'partial', 'failed']
// v1.2 optional fields (DESIGN_APPROVAL_V1_2 4.5). An unknown value is a contract drift, never a silent guess.
const BLOCK_CODES: readonly CollectionBlockCode[] = [
  'backfillActive',
  'sourceIncomplete',
  'timezoneUnverified',
  'schedulerUnreachable',
  'notConfigured',
  'activeRun',
  'other',
]
const BACKFILL_PHASES: readonly BackfillPhase[] = ['initial60Day', 'sixMonthBackfill']

/** The window the server resolved for a run; the client never computes it. */
export const parseRunWindow: Parser<RunWindow> = (raw, path) => {
  const r = rec(raw, path)
  return {
    start: str(r.start, `${path}.start`),
    end: str(r.end, `${path}.end`),
    timezone: oneOf(r.timezone, `${path}.timezone`, ['Asia/Shanghai'] as const),
  }
}

/** Client timeout for the start request. A timeout triggers a status re-check, never "failed". */
export const START_TIMEOUT_MS = 15000

const parseCapability: Parser<CollectionCapability> = (raw, path) => {
  const r = rec(raw, path)
  return {
    capabilityKey: oneOf(r.capabilityKey, `${path}.capabilityKey`, KEYS),
    label: str(r.label, `${path}.label`),
    windowDescription: str(r.windowDescription, `${path}.windowDescription`),
    available: bool(r.available, `${path}.available`),
    unavailableReason: strOrNull(r.unavailableReason, `${path}.unavailableReason`),
    activeRunId: strOrNull(r.activeRunId, `${path}.activeRunId`),
    // Absent means the server did not classify the block; it is never derived on the client.
    blockCode: r.blockCode === undefined ? null : nullable(r.blockCode, `${path}.blockCode`, (v, p) => oneOf(v, p, BLOCK_CODES)),
  }
}

export const parseRun: Parser<CollectionRun> = (raw, path) => {
  const r = rec(raw, path)
  return {
    runId: str(r.runId, `${path}.runId`),
    capabilityKey: oneOf(r.capabilityKey, `${path}.capabilityKey`, KEYS),
    state: oneOf(r.state, `${path}.state`, RUN_STATES),
    progress: decOrNull(r.progress, `${path}.progress`),
    requestedAt: strOrNull(r.requestedAt, `${path}.requestedAt`),
    startedAt: strOrNull(r.startedAt, `${path}.startedAt`),
    finishedAt: strOrNull(r.finishedAt, `${path}.finishedAt`),
    errorSummary: strOrNull(r.errorSummary, `${path}.errorSummary`),
    warnings: r.warnings === undefined ? [] : strArr(r.warnings, `${path}.warnings`),
    // Absent/null means the server did not report the resolved window.
    window: r.window === undefined ? null : nullable(r.window, `${path}.window`, parseRunWindow),
  }
}

const parseStatus: Parser<CollectionStatus> = (raw, path) => {
  const r = rec(raw, path)
  return {
    capabilities: arr(r.capabilities, `${path}.capabilities`, parseCapability),
    latestRuns: r.latestRuns === undefined ? [] : arr(r.latestRuns, `${path}.latestRuns`, parseRun),
    backfill: nullable(r.backfill, `${path}.backfill`, (v, p) => {
      const b = rec(v, p)
      return {
        active: bool(b.active, `${p}.active`),
        description: strOrNull(b.description, `${p}.description`),
        phase: b.phase === undefined ? null : nullable(b.phase, `${p}.phase`, (v2, p2) => oneOf(v2, p2, BACKFILL_PHASES)),
      }
    }),
    checkedAt: strOrNull(r.checkedAt, `${path}.checkedAt`),
  }
}

export function fetchCollectionStatus(_params: null, signal: AbortSignal): Promise<CollectionStatusResponse> {
  return getJson(endpoints.collection.status, { signal }, (raw) =>
    parseItemEnvelope(raw, parseStatus, echoNone()),
  )
}

export function startCollectionRun(req: StartRunRequest, signal: AbortSignal): Promise<StartRunResponse> {
  return postJson(
    endpoints.collection.runs,
    { body: { capabilityKey: req.capabilityKey }, signal, timeoutMs: START_TIMEOUT_MS },
    (raw) => parseItemEnvelope(raw, parseRun, echoMatching(req)),
  )
}

export function fetchRunHistory(req: { page: number; pageSize: number }, signal: AbortSignal): Promise<RunHistoryResponse> {
  return getJson(endpoints.collection.runs, { query: { page: req.page, pageSize: req.pageSize }, signal }, (raw) =>
    parseListEnvelope(raw, parseRun, echoMatching(req)),
  )
}

// ---- Read-only health: published/attempt metadata and scheduler instances, never dispatches tasks. ----

const parseHealthSummary: Parser<CollectionHealthSummary> = (raw, path) => {
  const r = rec(raw, path)
  return {
    taskCount: intOrNull(r.taskCount, `${path}.taskCount`),
    interfaceCount: int(r.interfaceCount, `${path}.interfaceCount`),
    succeeded: int(r.succeeded, `${path}.succeeded`),
    running: int(r.running, `${path}.running`),
    partial: int(r.partial, `${path}.partial`),
    failed: int(r.failed, `${path}.failed`),
    stale: int(r.stale, `${path}.stale`),
    unknown: int(r.unknown, `${path}.unknown`),
    paused: int(r.paused, `${path}.paused`),
  }
}

const parseHealthRow: Parser<CollectionHealthRow> = (raw, path) => {
  const r = rec(raw, path)
  return {
    key: str(r.key, `${path}.key`),
    source: oneOf(r.source, `${path}.source`, ['erp', 'mcp'] as const),
    interfaceId: str(r.interfaceId, `${path}.interfaceId`),
    label: str(r.label, `${path}.label`),
    dataset: strOrNull(r.dataset, `${path}.dataset`),
    taskCount: intOrNull(r.taskCount, `${path}.taskCount`),
    // An unknown state is a contract drift, never shown as a guess (and never as green).
    state: oneOf(r.state, `${path}.state`, HEALTH_STATES),
    lastRunAt: strOrNull(r.lastRunAt, `${path}.lastRunAt`),
    lastSuccessAt: strOrNull(r.lastSuccessAt, `${path}.lastSuccessAt`),
    dataThrough: strOrNull(r.dataThrough, `${path}.dataThrough`),
    reason: strOrNull(r.reason, `${path}.reason`),
  }
}

const parseSchedulerTask: Parser<CollectionSchedulerTask> = (raw, path) => {
  const r = rec(raw, path)
  return {
    taskId: str(r.taskId, `${path}.taskId`), name: strOrNull(r.name, `${path}.name`),
    command: str(r.command, `${path}.command`), kind: str(r.kind, `${path}.kind`),
    interfaceId: strOrNull(r.interfaceId, `${path}.interfaceId`), interfaceIds: strArr(r.interfaceIds, `${path}.interfaceIds`),
    module: strOrNull(r.module, `${path}.module`), schedule: str(r.schedule, `${path}.schedule`),
    scheduleKind: oneOf(r.scheduleKind, `${path}.scheduleKind`, ['cron', 'manual'] as const),
    disabled: nullable(r.disabled, `${path}.disabled`, bool), status: intOrNull(r.status, `${path}.status`),
    state: oneOf(r.state, `${path}.state`, HEALTH_STATES),
    dataState: nullable(r.dataState, `${path}.dataState`, (value, p) => oneOf(value, p, HEALTH_STATES)),
    instancePhase: strOrNull(r.instancePhase, `${path}.instancePhase`), instanceSettled: bool(r.instanceSettled, `${path}.instanceSettled`),
    exitCode: intOrNull(r.exitCode, `${path}.exitCode`), startedAt: strOrNull(r.startedAt, `${path}.startedAt`),
    finishedAt: strOrNull(r.finishedAt, `${path}.finishedAt`), reason: strOrNull(r.reason, `${path}.reason`),
    problem: strOrNull(r.problem, `${path}.problem`),
  }
}

const parseSchedulerHealth: Parser<CollectionSchedulerHealth> = (raw, path) => {
  const r = rec(raw, path)
  const tasks = arr(r.tasks, `${path}.tasks`, parseSchedulerTask)
  if (new Set(tasks.map(task => task.taskId)).size !== tasks.length) throw new ValidationError(`${path}.tasks`, 'unique task ids')
  return {
    readable: bool(r.readable, `${path}.readable`), checkedAt: strOrNull(r.checkedAt, `${path}.checkedAt`),
    source: strOrNull(r.source, `${path}.source`), reason: strOrNull(r.reason, `${path}.reason`),
    taskCount: intOrNull(r.taskCount, `${path}.taskCount`), unmappedInterfaces: int(r.unmappedInterfaces, `${path}.unmappedInterfaces`),
    timezone: strOrNull(r.timezone, `${path}.timezone`), tasks,
    instances: arr(r.instances, `${path}.instances`, (value, p) => {
      const row = rec(value, p)
      return { taskId: str(row.taskId, `${p}.taskId`), instanceId: intOrNull(row.instanceId, `${p}.instanceId`),
        state: str(row.state, `${p}.state`), startedAt: strOrNull(row.startedAt, `${p}.startedAt`),
        finishedAt: strOrNull(row.finishedAt, `${p}.finishedAt`), exitCode: intOrNull(row.exitCode, `${p}.exitCode`) }
    }),
  }
}

export function parseCollectionHealth(raw: unknown): CollectionHealth {
  const r = rec(raw, 'health')
  const rows = arr(r.rows, 'health.rows', parseHealthRow)
  const keys = new Set<string>()
  rows.forEach((row, index) => {
    if (keys.has(row.key)) throw new ValidationError(`health.rows[${index}].key`, 'unique key')
    keys.add(row.key)
  })
  return {
    checkedAt: str(r.checkedAt, 'health.checkedAt'),
    businessDate: str(r.businessDate, 'health.businessDate'),
    businessTimeZone: str(r.businessTimeZone, 'health.businessTimeZone'),
    summary: parseHealthSummary(r.summary, 'health.summary'),
    rows,
    scheduler: r.scheduler === undefined || r.scheduler === null ? null : parseSchedulerHealth(r.scheduler, 'health.scheduler'),
  }
}

export function fetchCollectionHealth(_params: null, signal: AbortSignal): Promise<CollectionHealth> {
  return getJson(endpoints.collection.health, { signal }, parseCollectionHealth)
}
