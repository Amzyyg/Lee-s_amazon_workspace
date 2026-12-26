export const PACKAGES_API_BASE = '/agent/v2/packages'

export type PackageScalar = string | number | boolean
export type PackageInputType = 'string' | 'enum' | 'integer' | 'boolean' | 'date'
export type PackageBlockType = 'metric' | 'table' | 'line' | 'bar'
export type PackageManagementMode = 'login' | 'unavailable'
export type SourceAvailability = 'unknown' | 'observed' | 'delayed' | 'unavailable'
export type PackageRunMode = 'trial' | 'run'
export type PackageRunState =
  | 'queued'
  | 'running'
  | 'done'
  | 'partial'
  | 'failed'
  | 'stopped'
  | 'interrupted'
export type PackageStepState = 'pending' | 'running' | 'done' | 'failed' | 'skipped' | 'stopped'

export interface PackageInputField {
  id: string
  label: string
  type: PackageInputType
  default?: PackageScalar
  options?: PackageScalar[]
  min?: number
  max?: number
}

export interface DatasetRef {
  id: string
  version: number
}

export interface PackageParamInputRef {
  input: string
}

export type PackageParamValue =
  | PackageScalar
  | null
  | PackageParamInputRef
  | PackageParamValue[]
  | { [key: string]: PackageParamValue }

export interface PackageStepSpec {
  id: string
  title: string
  dataset: DatasetRef
  params: Record<string, PackageParamValue>
  fields: string[]
  transforms?: Record<string, unknown>[]
}

export interface PackageBlockSpec {
  type: PackageBlockType
  title: string
  stepId: string
  fields: string[]
  labels?: string[]
}

export interface PackageManifest {
  schemaVersion: 1
  id: string
  version: number
  title: string
  description?: string
  inputs: PackageInputField[]
  steps: PackageStepSpec[]
  blocks: PackageBlockSpec[]
}

export type PackageGrant = string

export interface PackageVersion {
  manifest: PackageManifest
  createdAt: string
  trialRunId: string | null
  enabledBefore: boolean
  permissions: PackageGrant[]
  added: PackageGrant[]
  removed: PackageGrant[]
  delayed: string[]
}

export interface PackageRecord {
  id: string
  title: string
  activeVersion: number | null
  versions: PackageVersion[]
}

export interface PackagesSnapshot {
  revision: number
  writable: boolean
  management: PackageManagementMode
  packages: PackageRecord[]
  examples: PackageManifest[]
}

export interface PackageValidateResult {
  revision: number
  version: PackageVersion
}

export interface SourceFieldSpec {
  id: string
  meaning: string
  unit?: string
  summable: boolean
}

export interface PackageDataSource {
  id: string
  version: number
  title: string
  description: string
  grain: string
  fields: SourceFieldSpec[]
  inputSchema: Record<string, unknown> | null
  notAdditive: string
  gaps: string[]
  asOf: string | null
  availability: SourceAvailability
}

export interface PackageSourcesSnapshot {
  sources: PackageDataSource[]
}

export type PackageInputsMap = Record<string, PackageScalar>
export type ReportCell = string | number | boolean | null

export interface PackageRunSummary {
  id: string
  packageId: string
  version: number
  mode: PackageRunMode
  title: string
  state: PackageRunState
  updatedAt: string
}

export interface PackageRunStep {
  id: string
  title: string
  dataset: DatasetRef
  state: PackageStepState
  condition: string
  rule: string
  truncated: boolean
  asOf: string | null
  fetchedAt: string | null
  error: string | null
}

export interface PackageResultBlock {
  type: PackageBlockType
  title: string
  stepId: string
  dataset: DatasetRef
  asOf: string | null
  fetchedAt: string | null
  truncated: boolean
  gaps: string[]
  columns: string[]
  rows: ReportCell[][]
  partialDays?: (number | null)[]
}

export interface PackageReport {
  title: string
  blocks: PackageResultBlock[]
  limits: string[]
}

export interface PackageRun extends PackageRunSummary {
  queuePosition: number | null
  inputs: PackageInputsMap
  steps: PackageRunStep[]
  gaps: string[]
  error: string | null
  report: PackageReport | null
}

export interface PackageRunsList {
  runs: PackageRunSummary[]
}

export interface PackageApiError {
  ok: false
  status: number | null
  code: string | null
  message: string
}

export type PackageApiResult<T> = ({ ok: true } & T) | PackageApiError

export interface PackageDraftPayload {
  revision: number
  manifest: PackageManifest
}

export interface PackageTrialPayload {
  revision: number
  version: number
  inputs: PackageInputsMap
}

export interface PackageEnablePayload {
  revision: number
  version: number
  trialRunId: string
  acceptAdded: true
}

export interface PackageDisablePayload {
  revision: number
}

export interface PackageRollbackPayload {
  revision: number
  version: number
  acceptAdded: true
}

export interface PackageStartRunPayload {
  version: number
  inputs: PackageInputsMap
}

export function isTerminalPackageRunState(state: PackageRunState): boolean {
  return state !== 'queued' && state !== 'running'
}

export function buildDefaultInputs(
  fields: readonly PackageInputField[],
): Record<string, PackageScalar | ''> {
  const out: Record<string, PackageScalar | ''> = {}
  for (const field of fields) {
    if (field.default !== undefined) {
      out[field.id] = field.default
    } else if (field.type === 'boolean') {
      out[field.id] = false
    } else if (field.type === 'enum' && field.options && field.options.length > 0) {
      out[field.id] = field.options[0]!
    } else {
      out[field.id] = ''
    }
  }
  return out
}

export function normalizeTypedInputs(
  fields: readonly PackageInputField[],
  rawValues: Record<string, unknown>,
): { ok: true; values: PackageInputsMap } | { ok: false; errors: Record<string, string> } {
  const values: PackageInputsMap = {}
  const errors: Record<string, string> = {}
  for (const field of fields) {
    const raw = rawValues[field.id]
    if (field.type === 'boolean') {
      if (typeof raw === 'boolean') values[field.id] = raw
      else if (raw === 'true') values[field.id] = true
      else if (raw === 'false') values[field.id] = false
      else errors[field.id] = `请选择“${field.label}”`
      continue
    }
    if (field.type === 'integer') {
      const parsed =
        typeof raw === 'number'
          ? raw
          : typeof raw === 'string' && /^-?\d+$/.test(raw.trim())
            ? Number(raw.trim())
            : Number.NaN
      if (!Number.isSafeInteger(parsed)) {
        errors[field.id] = `“${field.label}”需填写整数`
      } else if (field.min !== undefined && parsed < field.min) {
        errors[field.id] = `“${field.label}”不能小于 ${field.min}`
      } else if (field.max !== undefined && parsed > field.max) {
        errors[field.id] = `“${field.label}”不能大于 ${field.max}`
      } else {
        values[field.id] = parsed
      }
      continue
    }
    if (field.type === 'enum') {
      const opts = field.options ?? []
      if (raw === '' || raw === null || raw === undefined) {
        errors[field.id] = `请从可选范围内选择“${field.label}”`
        continue
      }
      const matched =
        opts.find((opt) => opt === raw) ??
        opts.find((opt) => String(opt) === String(raw))
      if (matched === undefined) {
        errors[field.id] = `请从可选范围内选择“${field.label}”`
      } else {
        values[field.id] = matched
      }
      continue
    }
    const text = typeof raw === 'string' ? raw.trim() : ''
    if (!text) {
      errors[field.id] = `请填写“${field.label}”`
    } else if (field.type === 'date') {
      const parsedMs = /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(text) : Number.NaN
      if (!Number.isFinite(parsedMs) || new Date(parsedMs).toISOString().slice(0, 10) !== text) {
        errors[field.id] = `“${field.label}”需使用有效的 YYYY-MM-DD 日期`
      } else {
        values[field.id] = text
      }
    } else if (field.min !== undefined && text.length < field.min) {
      errors[field.id] = `“${field.label}”长度不能少于 ${field.min} 个字符`
    } else if (field.max !== undefined && text.length > field.max) {
      errors[field.id] = `“${field.label}”长度不能超过 ${field.max} 个字符`
    } else {
      values[field.id] = text
    }
  }
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, values }
}

export function parseManifestJsonText(
  rawText: string,
): { ok: true; manifest: PackageManifest } | { ok: false; message: string } {
  const trimmed = rawText.trim()
  if (!trimmed) return { ok: false, message: '请先选择或粘贴功能包 JSON 内容' }
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return { ok: false, message: 'JSON 格式有误，请检查括号、引号或逗号后重试' }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, message: '功能包内容必须是完整的 JSON 对象' }
  }
  const obj = parsed as Record<string, unknown>
  if (obj.schemaVersion !== 1) {
    return { ok: false, message: '功能包 schemaVersion 必须为 1' }
  }
  if (typeof obj.id !== 'string' || !obj.id.trim()) {
    return { ok: false, message: '功能包缺少有效的标识（id）' }
  }
  if (typeof obj.version !== 'number' || !Number.isSafeInteger(obj.version) || obj.version <= 0) {
    return { ok: false, message: '功能包版本号（version）必须为正整数' }
  }
  if (typeof obj.title !== 'string' || !obj.title.trim()) {
    return { ok: false, message: '功能包缺少有效的标题（title）' }
  }
  if (!Array.isArray(obj.inputs) || !Array.isArray(obj.steps) || !Array.isArray(obj.blocks)) {
    return { ok: false, message: '功能包需包含 inputs、steps 与 blocks 数组' }
  }
  return { ok: true, manifest: parsed as PackageManifest }
}
