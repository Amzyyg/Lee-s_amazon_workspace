import { computed, onBeforeUnmount, reactive, ref, shallowRef } from 'vue'
import { buildUrl, noteFirstPageRequestDispatched } from '../../../api/http'
import { reportUnauthorized } from '../../../auth/authEvents'

export const INTERNAL_DATA_API_BASE = '/agent/v2/internal-data'
export const JIJIA_SETTINGS_API_PATH = '/agent/v2/jijia/settings'

export type JijiaSettingsSource = 'page' | 'server' | 'none'
export type JijiaLastCheckStatus = 'ok' | 'partial' | 'failed'
export type JijiaToolStatus =
  | 'enabled'
  | 'unchecked'
  | 'notFound'
  | 'schemaMismatch'
  | 'notReadOnly'
  | 'changed'
  | 'error'

export interface JijiaLastCheck {
  at: string
  status: JijiaLastCheckStatus
  code: string | null
  message: string | null
}

export interface JijiaSettingsTool {
  id: string
  label: string
  status: JijiaToolStatus
  module: string | null
  detail: string | null
}

export interface JijiaSettingsView {
  revision: number
  writable: boolean
  hasCredentials: boolean
  source: JijiaSettingsSource
  state: JijiaState
  lastCheck: JijiaLastCheck | null
  tools: JijiaSettingsTool[]
}

export type JijiaSettingsMutation =
  | { op: 'save'; revision: number; appId: string; appKey: string }
  | { op: 'check'; revision: number }
  | { op: 'clear'; revision: number }

export type InternalDataSource = 'internal' | 'jijia'
export type InternalQueryMode = 'internal' | 'jijia' | 'combo'
export type InternalInputType =
  | 'string'
  | 'integer'
  | 'number'
  | 'date'
  | 'boolean'
  | 'enum'
  | 'string[]'
  | 'integer[]'

export type JijiaState = 'unconfigured' | 'pendingApproval' | 'ready' | 'unavailable'
export type InternalQueryState = 'ok' | 'empty' | 'incomplete'
export type InternalCellValue = string | number | boolean | null

export interface InternalInputSpec {
  id: string
  label: string
  type: InternalInputType
  required: boolean
  options?: Array<string | number>
  default?: unknown
  help?: string
}

export interface InternalCapability {
  id: string
  label: string
  revision: string
  inputs: InternalInputSpec[]
  description?: string
}

export interface JijiaModuleOption {
  id: string
  label: string
}

export interface JijiaOptionsState {
  state: JijiaState
  capabilities: InternalCapability[]
  modules: JijiaModuleOption[]
  preview?: boolean
}

export interface InternalDataOptions {
  internal: InternalCapability[]
  jijia: JijiaOptionsState
}

export interface DiscoveredJijiaTool {
  name: string
  description: string
  approved: boolean
  revision?: string
  inputs?: InternalInputSpec[]
}

export interface InternalDataDiscoverResult {
  tools: DiscoveredJijiaTool[]
  truncated: boolean
}

export interface InternalQueryColumn {
  id: string
  label: string
}

export interface InternalQueryResult {
  source: InternalDataSource
  state: InternalQueryState
  scope: string
  fetchedAt: string
  asOf: string | null
  columns: InternalQueryColumn[]
  rows: Record<string, InternalCellValue>[]
  truncated: boolean
  gaps: string[]
}

export interface InternalDataApiError {
  ok: false
  status: number | null
  code: string | null
  message: string
}

export type InternalDataApiResult<T> = ({ ok: true } & T) | InternalDataApiError

export interface SourceQuerySlot {
  loading: boolean
  error: string
  errorCode: string | null
  result: InternalQueryResult | null
  signature: string | null
  capabilityId: string | null
  capabilityRevision: string | null
  capabilityLabel: string | null
  reused: boolean
}

export interface ZeroRowsNotice {
  text: string
  isWarning: boolean
}

export interface OutboundParamItem {
  id: string
  label: string
  valueText: string
}

export interface FormattedCell {
  text: string
  isEmpty: boolean
  isNumeric: boolean
}

export interface QueryExecutionTarget {
  capability: InternalCapability
  params: Record<string, unknown>
}

const VALID_INPUT_TYPES = new Set<InternalInputType>([
  'string',
  'integer',
  'number',
  'date',
  'boolean',
  'enum',
  'string[]',
  'integer[]',
])

const VALID_JIJIA_STATES = new Set<JijiaState>([
  'unconfigured',
  'pendingApproval',
  'ready',
  'unavailable',
])

const VALID_JIJIA_SOURCES = new Set<JijiaSettingsSource>(['page', 'server', 'none'])
const VALID_JIJIA_CHECK_STATUSES = new Set<JijiaLastCheckStatus>(['ok', 'partial', 'failed'])
const VALID_JIJIA_TOOL_STATUSES = new Set<JijiaToolStatus>([
  'enabled',
  'unchecked',
  'notFound',
  'schemaMismatch',
  'notReadOnly',
  'changed',
  'error',
])

function asNullableStr(v: unknown): { ok: true; value: string | null } | { ok: false } {
  if (v === null || v === undefined) return { ok: true, value: null }
  if (typeof v === 'string') return { ok: true, value: v }
  return { ok: false }
}

export function parseJijiaSettings(raw: unknown): JijiaSettingsView | null {
  const root = asObj(raw)
  if (!root) return null
  if (
    typeof root.revision !== 'number' ||
    !Number.isSafeInteger(root.revision) ||
    root.revision < 0 ||
    typeof root.writable !== 'boolean' ||
    typeof root.hasCredentials !== 'boolean'
  ) {
    return null
  }
  const source =
    typeof root.source === 'string' && VALID_JIJIA_SOURCES.has(root.source as JijiaSettingsSource)
      ? (root.source as JijiaSettingsSource)
      : null
  const state =
    typeof root.state === 'string' && VALID_JIJIA_STATES.has(root.state as JijiaState)
      ? (root.state as JijiaState)
      : null
  if (!source || !state || !Array.isArray(root.tools)) return null

  let lastCheck: JijiaLastCheck | null = null
  if (root.lastCheck !== null) {
    const lc = asObj(root.lastCheck)
    if (!lc || typeof lc.at !== 'string' || lc.at.trim() === '') return null
    const status =
      typeof lc.status === 'string' && VALID_JIJIA_CHECK_STATUSES.has(lc.status as JijiaLastCheckStatus)
        ? (lc.status as JijiaLastCheckStatus)
        : null
    const code = asNullableStr(lc.code)
    const message = asNullableStr(lc.message)
    if (!status || !code.ok || !message.ok) return null
    lastCheck = {
      at: lc.at,
      status,
      code: code.value,
      message: message.value,
    }
  }

  const tools: JijiaSettingsTool[] = []
  for (const item of root.tools) {
    const o = asObj(item)
    if (!o || typeof o.id !== 'string' || o.id.trim() === '' || typeof o.label !== 'string') {
      return null
    }
    const status =
      typeof o.status === 'string' && VALID_JIJIA_TOOL_STATUSES.has(o.status as JijiaToolStatus)
        ? (o.status as JijiaToolStatus)
        : null
    const moduleVal = asNullableStr(o.module)
    const detailVal = asNullableStr(o.detail)
    if (!status || !moduleVal.ok || !detailVal.ok) return null
    tools.push({
      id: o.id,
      label: o.label,
      status,
      module: moduleVal.value,
      detail: detailVal.value,
    })
  }

  return {
    revision: root.revision,
    writable: root.writable,
    hasCredentials: root.hasCredentials,
    source,
    state,
    lastCheck,
    tools,
  }
}

export function describeJijiaToolStatus(status: JijiaToolStatus): { label: string; cls: string } {
  switch (status) {
    case 'enabled':
      return { label: '已启用', cls: 'tag-brand' }
    case 'unchecked':
      return { label: '未检查', cls: '' }
    case 'notFound':
      return { label: '未找到工具', cls: 'tag-danger' }
    case 'schemaMismatch':
      return { label: '参数结构不匹配', cls: 'tag-danger' }
    case 'notReadOnly':
      return { label: '非只读已拦截', cls: 'tag-danger' }
    case 'changed':
      return { label: '工具定义已变更', cls: 'tag-warn' }
    case 'error':
      return { label: '检查失败', cls: 'tag-danger' }
  }
}

export function describeJijiaSettingsState(state: JijiaState): { label: string; cls: string } {
  switch (state) {
    case 'ready':
      return { label: '已就绪', cls: 'tag-brand' }
    case 'pendingApproval':
      return { label: '待检查开通', cls: 'tag-warn' }
    case 'unconfigured':
      return { label: '未配置', cls: 'tag-warn' }
    case 'unavailable':
      return { label: '暂不可用', cls: 'tag-danger' }
  }
}

export function describeJijiaLastCheckStatus(status: JijiaLastCheckStatus): { label: string; cls: string } {
  switch (status) {
    case 'ok':
      return { label: '检查通过', cls: 'tag-brand' }
    case 'partial':
      return { label: '部分工具可用', cls: 'tag-warn' }
    case 'failed':
      return { label: '检查失败', cls: 'tag-danger' }
  }
}

export function describeJijiaSettingsError(
  status: number | null,
  code: string | null,
  message: string,
  fallback: string,
): string {
  if (status === 401 || code === 'loginRequired') {
    return '当前登录已过期或已被撤销，正在返回登录页'
  }
  if (status === 403 && code === 'originRejected') {
    return '请求来源校验未通过，请通过站点同源地址访问'
  }
  if (status === 409 || code === 'settingsConflict') {
    return message || '积加配置已被其他窗口更新，请先刷新最新配置后再重试'
  }
  if (status === 422 || code === 'invalidCredentials') {
    return message || '积加 X-App-Id 或 X-App-Key 无效，请核对后重试'
  }
  if (status === 400 || code === 'invalidRequest') {
    return message || '请求参数无效，请核对已填写内容后重试'
  }
  if (status === 429 || code === 'turnLimit' || code === 'rateLimited') {
    if (message) return message
    if (code === 'turnLimit') return '当前已有积加连接或检查任务正在执行，请稍后再试'
    return '操作过于频繁（积加全 ERP 共 60 次/分），请稍后再试'
  }
  if (status === 503 || code === 'authUnavailable' || code === 'settingsUnavailable') {
    if (message) return message
    if (code === 'authUnavailable') return '登录校验服务暂时不可用，请稍后重试'
    if (code === 'settingsUnavailable') return '服务端未配置持久化目录，当前无法保存积加账号'
    return '积加配置服务暂不可用，请稍后重试'
  }
  if (status === null) {
    return '无法连接服务端，请检查网络后重试'
  }
  return message || fallback
}

function asObj(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
}

function asStr(v: unknown): string | null {
  return typeof v === 'string' ? v : null
}

function parseInputType(v: unknown): InternalInputType | null {
  return typeof v === 'string' && VALID_INPUT_TYPES.has(v as InternalInputType)
    ? (v as InternalInputType)
    : null
}

function parseInputSpec(v: unknown): InternalInputSpec | null {
  const o = asObj(v)
  const type = parseInputType(o?.type)
  if (!o || typeof o.id !== 'string' || o.id.trim() === '' || typeof o.label !== 'string' || !type) {
    return null
  }
  const spec: InternalInputSpec = {
    id: o.id,
    label: o.label,
    type,
    required: Boolean(o.required),
  }
  if (Array.isArray(o.options)) {
    spec.options = o.options.filter(
      (opt): opt is string | number =>
        typeof opt === 'string' || (typeof opt === 'number' && Number.isFinite(opt)),
    )
  }
  if (Object.hasOwn(o, 'default') && o.default !== undefined) {
    spec.default = o.default
  }
  if (typeof o.help === 'string' && o.help.trim() !== '') {
    spec.help = o.help
  }
  return spec
}

function parseCapability(v: unknown): InternalCapability | null {
  const o = asObj(v)
  if (
    !o ||
    typeof o.id !== 'string' ||
    o.id.trim() === '' ||
    typeof o.label !== 'string' ||
    typeof o.revision !== 'string'
  ) {
    return null
  }
  const inputs = Array.isArray(o.inputs)
    ? o.inputs.map(parseInputSpec).filter((item): item is InternalInputSpec => item !== null)
    : []
  const cap: InternalCapability = {
    id: o.id,
    label: o.label,
    revision: o.revision,
    inputs,
  }
  if (typeof o.description === 'string' && o.description.trim() !== '') {
    cap.description = o.description
  }
  return cap
}

function parseModuleOption(v: unknown): JijiaModuleOption | null {
  const o = asObj(v)
  if (!o || typeof o.id !== 'string' || o.id.trim() === '' || typeof o.label !== 'string') {
    return null
  }
  return { id: o.id, label: o.label }
}

export function parseInternalDataOptions(raw: unknown): InternalDataOptions | null {
  const root = asObj(raw)
  const jijiaObj = asObj(root?.jijia)
  if (!root || !Array.isArray(root.internal) || !jijiaObj) return null
  const state =
    typeof jijiaObj.state === 'string' && VALID_JIJIA_STATES.has(jijiaObj.state as JijiaState)
      ? (jijiaObj.state as JijiaState)
      : null
  if (!state) return null
  const internal = root.internal
    .map(parseCapability)
    .filter((item): item is InternalCapability => item !== null)
  const capabilities = Array.isArray(jijiaObj.capabilities)
    ? jijiaObj.capabilities
        .map(parseCapability)
        .filter((item): item is InternalCapability => item !== null)
    : []
  const modules = Array.isArray(jijiaObj.modules)
    ? jijiaObj.modules
        .map(parseModuleOption)
        .filter((item): item is JijiaModuleOption => item !== null)
    : []
  const jijia: JijiaOptionsState = {
    state,
    capabilities,
    modules,
  }
  if (jijiaObj.preview === true) jijia.preview = true
  else if (jijiaObj.preview === false) jijia.preview = false
  return { internal, jijia }
}

export function parseDiscoverResult(raw: unknown): InternalDataDiscoverResult | null {
  const root = asObj(raw)
  if (!root || !Array.isArray(root.tools)) return null
  const tools: DiscoveredJijiaTool[] = root.tools
    .map((item) => {
      const o = asObj(item)
      if (!o || typeof o.name !== 'string' || o.name.trim() === '') return null
      const tool: DiscoveredJijiaTool = {
        name: o.name,
        description: asStr(o.description) ?? '',
        approved: Boolean(o.approved),
      }
      if (typeof o.revision === 'string' && o.revision.trim() !== '') {
        tool.revision = o.revision
      }
      if (Array.isArray(o.inputs)) {
        tool.inputs = o.inputs
          .map(parseInputSpec)
          .filter((spec): spec is InternalInputSpec => spec !== null)
      }
      return tool
    })
    .filter((item): item is DiscoveredJijiaTool => item !== null)
  return {
    tools,
    truncated: Boolean(root.truncated),
  }
}

function parseCellValue(v: unknown): InternalCellValue {
  if (v === null || v === undefined) return null
  if (typeof v === 'boolean' || typeof v === 'string') return v
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  return JSON.stringify(v)
}

export function parseQueryResult(raw: unknown): InternalQueryResult | null {
  const root = asObj(raw)
  if (!root) return null
  const source: InternalDataSource | null =
    root.source === 'internal' || root.source === 'jijia' ? root.source : null
  const state: InternalQueryState | null =
    root.state === 'ok' || root.state === 'empty' || root.state === 'incomplete' ? root.state : null
  if (!source || !state || !Array.isArray(root.columns) || !Array.isArray(root.rows)) return null
  const columns: InternalQueryColumn[] = root.columns
    .map((col) => {
      const o = asObj(col)
      if (!o || typeof o.id !== 'string' || typeof o.label !== 'string') return null
      return { id: o.id, label: o.label }
    })
    .filter((col): col is InternalQueryColumn => col !== null)
  const rows: Record<string, InternalCellValue>[] = root.rows
    .map((row) => {
      const o = asObj(row)
      if (!o) return null
      const out: Record<string, InternalCellValue> = {}
      for (const [k, val] of Object.entries(o)) {
        out[k] = parseCellValue(val)
      }
      return out
    })
    .filter((row): row is Record<string, InternalCellValue> => row !== null)
  const gaps = Array.isArray(root.gaps)
    ? root.gaps.filter((g): g is string => typeof g === 'string' && g.trim() !== '')
    : []
  const asOfRaw = root.asOf
  const asOf = typeof asOfRaw === 'string' && asOfRaw.trim() !== '' ? asOfRaw : null
  return {
    source,
    state,
    scope: asStr(root.scope) ?? '',
    fetchedAt: asStr(root.fetchedAt) ?? '',
    asOf,
    columns,
    rows,
    truncated: Boolean(root.truncated),
    gaps,
  }
}

export function describeInternalDataError(
  status: number | null,
  code: string | null,
  message: string,
  fallback: string,
): string {
  if (status === 401 || code === 'loginRequired') {
    return '当前登录已过期或已被撤销，正在返回登录页'
  }
  if (status === 403 && code === 'originRejected') {
    return '请求来源校验未通过，请通过站点同源地址访问'
  }
  if (status === 403) {
    return message || '当前工具或数据源未获只读授权，无法查询'
  }
  if (status === 409) {
    return message || '数据源版本或工具定义已更新，请先刷新目录后再查询'
  }
  if (status === 400) {
    return message || '查询参数无效，请核对已填写条件后重试'
  }
  if (status === 429) {
    return message || '查询过于频繁（积加全 ERP 共 60 次/分，或当前排队已满），请稍后再试'
  }
  if (status === 502) {
    return message || '上游数据服务返回异常，请稍后重试'
  }
  if (status === 503) {
    return message || '数据服务暂不可用或尚未就绪，请稍后重试'
  }
  if (status === null) {
    return '无法连接服务端，请检查网络后重试'
  }
  return message || fallback
}

function splitListTokens(raw: string): string[] {
  return raw
    .split(/[\n,，;；]+/)
    .map((part) => part.trim())
    .filter((part) => part !== '')
}

function isValidCalendarDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const ms = Date.parse(`${text}T00:00:00Z`)
  if (!Number.isFinite(ms)) return false
  return new Date(ms).toISOString().slice(0, 10) === text
}

export function buildDefaultFormValues(
  inputs: readonly InternalInputSpec[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const field of inputs) {
    if (field.type === 'boolean') {
      if (typeof field.default === 'boolean') out[field.id] = field.default
      else out[field.id] = field.required ? false : ''
      continue
    }
    if (field.type === 'enum') {
      const opts = field.options ?? []
      if (field.default !== undefined) {
        const matched =
          opts.find((opt) => opt === field.default) ??
          opts.find((opt) => String(opt) === String(field.default))
        if (matched !== undefined) {
          out[field.id] = matched
          continue
        }
      }
      out[field.id] = field.required && opts.length > 0 ? opts[0]! : ''
      continue
    }
    if (field.type === 'string[]' || field.type === 'integer[]') {
      if (Array.isArray(field.default)) {
        out[field.id] = field.default.map((item) => String(item)).join(', ')
      } else if (typeof field.default === 'string') {
        out[field.id] = field.default
      } else {
        out[field.id] = ''
      }
      continue
    }
    if (field.type === 'integer' || field.type === 'number') {
      if (typeof field.default === 'number' && Number.isFinite(field.default)) {
        out[field.id] = field.default
      } else if (typeof field.default === 'string' && field.default.trim() !== '') {
        out[field.id] = field.default.trim()
      } else {
        out[field.id] = ''
      }
      continue
    }
    out[field.id] = typeof field.default === 'string' ? field.default : ''
  }
  return out
}

export function normalizeFormParams(
  inputs: readonly InternalInputSpec[],
  rawValues: Record<string, unknown>,
): { ok: true; params: Record<string, unknown> } | { ok: false; errors: Record<string, string> } {
  const params: Record<string, unknown> = {}
  const errors: Record<string, string> = {}

  for (const field of inputs) {
    const raw = rawValues[field.id]

    if (field.type === 'boolean') {
      if (raw === '' || raw === null || raw === undefined) {
        if (field.required) errors[field.id] = `请选择“${field.label}”`
        continue
      }
      if (typeof raw === 'boolean') {
        params[field.id] = raw
      } else if (raw === 'true') {
        params[field.id] = true
      } else if (raw === 'false') {
        params[field.id] = false
      } else {
        errors[field.id] = `“${field.label}”仅支持是/否`
      }
      continue
    }

    if (field.type === 'enum') {
      const opts = field.options ?? []
      if (raw === '' || raw === null || raw === undefined) {
        if (field.required) errors[field.id] = `请选择“${field.label}”`
        continue
      }
      const matched =
        opts.find((opt) => opt === raw) ??
        opts.find((opt) => typeof opt === 'number' && typeof raw === 'string' && raw.trim() !== '' && Number(raw) === opt) ??
        opts.find((opt) => String(opt) === String(raw))
      if (matched === undefined) {
        errors[field.id] = `“${field.label}”不在可选范围内`
      } else {
        params[field.id] = matched
      }
      continue
    }

    if (field.type === 'integer') {
      if (raw === '' || raw === null || raw === undefined) {
        if (field.required) errors[field.id] = `请填写“${field.label}”`
        continue
      }
      const parsed =
        typeof raw === 'number'
          ? raw
          : typeof raw === 'string' && /^-?\d+$/.test(raw.trim())
            ? Number(raw.trim())
            : Number.NaN
      if (!Number.isSafeInteger(parsed)) {
        errors[field.id] = `“${field.label}”需填写整数`
      } else {
        params[field.id] = parsed
      }
      continue
    }

    if (field.type === 'number') {
      if (raw === '' || raw === null || raw === undefined) {
        if (field.required) errors[field.id] = `请填写“${field.label}”`
        continue
      }
      const parsed =
        typeof raw === 'number'
          ? raw
          : typeof raw === 'string' && raw.trim() !== ''
            ? Number(raw.trim())
            : Number.NaN
      if (!Number.isFinite(parsed)) {
        errors[field.id] = `“${field.label}”需填写有效数字`
      } else {
        params[field.id] = parsed
      }
      continue
    }

    if (field.type === 'date') {
      const text = typeof raw === 'string' ? raw.trim() : ''
      if (!text) {
        if (field.required) errors[field.id] = `请选择“${field.label}”`
        continue
      }
      if (!isValidCalendarDate(text)) {
        errors[field.id] = `“${field.label}”需使用有效日期（YYYY-MM-DD）`
      } else {
        params[field.id] = text
      }
      continue
    }

    if (field.type === 'string[]') {
      const list = Array.isArray(raw)
        ? raw.map((item) => String(item).trim()).filter((item) => item !== '')
        : typeof raw === 'string'
          ? splitListTokens(raw)
          : []
      if (list.length === 0) {
        if (field.required) errors[field.id] = `请填写“${field.label}”（多项用逗号或换行分隔）`
        continue
      }
      params[field.id] = list
      continue
    }

    if (field.type === 'integer[]') {
      const tokens = Array.isArray(raw)
        ? raw.map((item) => String(item).trim()).filter((item) => item !== '')
        : typeof raw === 'string'
          ? splitListTokens(raw)
          : []
      if (tokens.length === 0) {
        if (field.required) errors[field.id] = `请填写“${field.label}”（多个整数用逗号分隔）`
        continue
      }
      const nums: number[] = []
      let badToken = ''
      for (const token of tokens) {
        if (!/^-?\d+$/.test(token)) {
          badToken = token
          break
        }
        const n = Number(token)
        if (!Number.isSafeInteger(n)) {
          badToken = token
          break
        }
        nums.push(n)
      }
      if (badToken) {
        errors[field.id] = `“${field.label}”包含无效整数：${badToken}`
      } else {
        params[field.id] = nums
      }
      continue
    }

    // string
    const text = typeof raw === 'string' ? raw.trim() : raw === null || raw === undefined ? '' : String(raw).trim()
    if (!text) {
      if (field.required) errors[field.id] = `请填写“${field.label}”`
      continue
    }
    params[field.id] = text
  }

  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, params }
}

function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableSerialize(v)}`).join(',')}}`
}

export function computeQuerySignature(
  source: InternalDataSource,
  capabilityId: string,
  revision: string,
  params: Record<string, unknown>,
): string {
  return `${source}|${capabilityId}|${revision}|${stableSerialize(params)}`
}

const ENUM_OPTION_ZH_LABELS: Record<string, string> = {
  all: '全部',
  week: '按周',
  month: '按月',
  year: '按年',
  previous: '上一周期',
  lastYear: '去年同期',
  salesAnalysis: 'ASIN 维度',
  productAnalyzeMultiIndex: '来源维度',
  asin: 'ASIN',
  sku: 'SKU',
  msku: 'MSKU',
  fnsku: 'FNSKU',
}

export function formatEnumOptionLabel(opt: string | number): string {
  if (typeof opt === 'string') {
    if (Object.hasOwn(ENUM_OPTION_ZH_LABELS, opt)) return ENUM_OPTION_ZH_LABELS[opt]!
    return opt
  }
  return String(opt)
}

export function hasMatchingEnumDefault(field: InternalInputSpec): boolean {
  if (field.type !== 'enum' || field.default === undefined) return false
  const opts = field.options ?? []
  return opts.some((opt) => opt === field.default || String(opt) === String(field.default))
}

export function shouldShowEmptyEnumOption(field: InternalInputSpec): boolean {
  if (field.type !== 'enum') return false
  if (field.required) return false
  return !hasMatchingEnumDefault(field)
}

export function formatCapabilityOptionLabel(
  cap: Pick<InternalCapability, 'id' | 'label'>,
  allCaps: readonly Pick<InternalCapability, 'id' | 'label'>[],
): string {
  const duplicateCount = allCaps.filter((item) => item.label === cap.label).length
  return duplicateCount > 1 ? `${cap.label}（${cap.id}）` : cap.label
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

export function formatDisplayTime(raw: string | null | undefined): string {
  if (raw === null || raw === undefined) return '未知'
  const text = raw.trim()
  if (!text) return '未知'
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(text) && /^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(text)) {
    const ms = Date.parse(text)
    if (Number.isFinite(ms)) {
      const bj = new Date(ms + 8 * 60 * 60 * 1000)
      const y = bj.getUTCFullYear()
      const m = pad2(bj.getUTCMonth() + 1)
      const d = pad2(bj.getUTCDate())
      const hh = pad2(bj.getUTCHours())
      const mm = pad2(bj.getUTCMinutes())
      const ss = pad2(bj.getUTCSeconds())
      return `${y}-${m}-${d} ${hh}:${mm}:${ss}（北京时间）`
    }
  }
  return text
}

export function buildOutboundParamPreview(
  inputs: readonly InternalInputSpec[],
  rawValues: Record<string, unknown>,
): OutboundParamItem[] {
  const items: OutboundParamItem[] = []
  for (const field of inputs) {
    const raw = rawValues[field.id]
    if (raw === '' || raw === null || raw === undefined) continue
    if (field.type === 'boolean') {
      const boolVal = raw === true || raw === 'true'
      items.push({ id: field.id, label: field.label, valueText: boolVal ? '是' : '否' })
      continue
    }
    if (field.type === 'enum') {
      const opts = field.options ?? []
      const matched = opts.find((opt) => opt === raw || String(opt) === String(raw))
      items.push({
        id: field.id,
        label: field.label,
        valueText: matched !== undefined ? formatEnumOptionLabel(matched) : String(raw),
      })
      continue
    }
    if (field.type === 'string[]' || field.type === 'integer[]') {
      const list = Array.isArray(raw)
        ? raw.map((x) => String(x).trim()).filter(Boolean)
        : typeof raw === 'string'
          ? splitListTokens(raw)
          : []
      if (list.length > 0) {
        items.push({ id: field.id, label: field.label, valueText: list.join('、') })
      }
      continue
    }
    const text = String(raw).trim()
    if (text !== '') {
      items.push({ id: field.id, label: field.label, valueText: text })
    }
  }
  return items
}

export function describeZeroRowsNotice(
  result: Pick<InternalQueryResult, 'source' | 'state' | 'truncated'>,
): ZeroRowsNotice {
  const sourceLabel = result.source === 'internal' ? '内部库' : '积加'
  if (result.state === 'incomplete' || result.truncated) {
    return {
      text: `${sourceLabel}本次返回不完整，未获取到可展示明细，不能判定为无匹配记录；请查看上方提示或调整条件后重试。`,
      isWarning: true,
    }
  }
  if (result.state === 'empty') {
    return {
      text: `当前条件下${sourceLabel}无匹配记录。`,
      isWarning: false,
    }
  }
  return {
    text: `当前查询未返回${sourceLabel}明细行。`,
    isWarning: false,
  }
}

export function formatCellValue(value: InternalCellValue | undefined): FormattedCell {
  if (value === null || value === undefined) {
    return { text: '—', isEmpty: true, isNumeric: false }
  }
  if (typeof value === 'boolean') {
    return { text: value ? '是' : '否', isEmpty: false, isNumeric: false }
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return { text: '—', isEmpty: true, isNumeric: false }
    const text = Number.isInteger(value)
      ? value.toLocaleString('zh-CN')
      : value.toLocaleString('zh-CN', { maximumFractionDigits: 4 })
    return { text, isEmpty: false, isNumeric: true }
  }
  const trimmed = value.trim()
  if (trimmed === '') {
    return { text: '—', isEmpty: true, isNumeric: false }
  }
  return { text: value, isEmpty: false, isNumeric: false }
}

function readServerError(body: unknown): { code: string | null; message: string } {
  const root = asObj(body)
  const errObj = asObj(root?.error) ?? root
  return {
    code: typeof errObj?.code === 'string' ? errObj.code : null,
    message: typeof errObj?.message === 'string' ? errObj.message : '',
  }
}

async function readSafeJson(res: Response): Promise<unknown> {
  try {
    return (await res.json()) as unknown
  } catch {
    return null
  }
}

function emptySlot(): SourceQuerySlot {
  return {
    loading: false,
    error: '',
    errorCode: null,
    result: null,
    signature: null,
    capabilityId: null,
    capabilityRevision: null,
    capabilityLabel: null,
    reused: false,
  }
}

const activeInternalDataReloaders = new Set<() => Promise<InternalDataOptions | null>>()

export async function reloadActiveInternalDataOptions(): Promise<void> {
  if (activeInternalDataReloaders.size === 0) return
  await Promise.allSettled(Array.from(activeInternalDataReloaders, (fn) => fn()))
}

export function useInternalData(fetchImpl: typeof fetch = fetch) {
  const options = shallowRef<InternalDataOptions | null>(null)
  const optionsLoaded = ref(false)
  const optionsLoading = ref(false)
  const optionsError = ref('')

  const discoverLoading = ref(false)
  const discoverError = ref('')
  const discoverModule = ref('')
  const discoverResult = shallowRef<InternalDataDiscoverResult | null>(null)

  const slots = reactive<Record<InternalDataSource, SourceQuerySlot>>({
    internal: emptySlot(),
    jijia: emptySlot(),
  })

  let disposed = false
  let optionsController: AbortController | null = null
  let discoverController: AbortController | null = null
  const queryControllers: Record<InternalDataSource, AbortController | null> = {
    internal: null,
    jijia: null,
  }
  let optionsSeq = 0
  let discoverSeq = 0
  const querySeq: Record<InternalDataSource, number> = {
    internal: 0,
    jijia: 0,
  }

  async function requestJson<T>(
    subpath: string,
    opts: {
      method: 'GET' | 'POST'
      body?: unknown
      signal: AbortSignal
      fallbackError: string
      parse: (raw: unknown) => T | null
    },
  ): Promise<InternalDataApiResult<{ data: T }>> {
    try {
      const path = `${INTERNAL_DATA_API_BASE}${subpath}`
      noteFirstPageRequestDispatched(`/api${path}`)
      const headers: Record<string, string> = { Accept: 'application/json' }
      if (opts.method === 'POST') headers['Content-Type'] = 'application/json'
      const res = await fetchImpl(buildUrl(path), {
        method: opts.method,
        headers,
        body: opts.method === 'POST' ? JSON.stringify(opts.body ?? {}) : undefined,
        signal: opts.signal,
        credentials: 'same-origin',
        cache: 'no-store',
      })
      const raw = await readSafeJson(res)
      if (opts.signal.aborted || disposed) {
        return { ok: false, status: null, code: 'aborted', message: '' }
      }
      if (!res.ok) {
        const parsed = readServerError(raw)
        const expired = reportUnauthorized(res.status, parsed.code ? { code: parsed.code } : raw)
        const code = expired ? 'loginRequired' : parsed.code
        return {
          ok: false,
          status: res.status,
          code,
          message: describeInternalDataError(res.status, code, parsed.message, opts.fallbackError),
        }
      }
      const data = opts.parse(raw)
      if (data === null) {
        return {
          ok: false,
          status: res.status,
          code: 'invalidResponse',
          message: '服务端返回数据格式异常，请稍后重试',
        }
      }
      return { ok: true, data }
    } catch (err) {
      if (opts.signal.aborted || disposed || (err instanceof DOMException && err.name === 'AbortError')) {
        return { ok: false, status: null, code: 'aborted', message: '' }
      }
      return {
        ok: false,
        status: null,
        code: null,
        message: describeInternalDataError(null, null, '', opts.fallbackError),
      }
    }
  }

  function findActiveCapability(
    opts: InternalDataOptions | null,
    source: InternalDataSource,
    capabilityId: string,
  ): InternalCapability | null {
    if (!opts) return null
    if (source === 'internal') {
      return opts.internal.find((item) => item.id === capabilityId) ?? null
    }
    if (opts.jijia.state !== 'ready') return null
    return opts.jijia.capabilities.find((item) => item.id === capabilityId) ?? null
  }

  function reconcileOptionsWithSlots(nextOptions: InternalDataOptions): void {
    for (const source of ['internal', 'jijia'] as const) {
      const slot = slots[source]
      if (!slot.capabilityId) continue
      const matched = findActiveCapability(nextOptions, source, slot.capabilityId)
      if (!matched || matched.revision !== slot.capabilityRevision) {
        invalidateSource(source)
      }
    }
  }

  async function loadOptions(): Promise<InternalDataOptions | null> {
    optionsController?.abort()
    const controller = new AbortController()
    optionsController = controller
    const seq = ++optionsSeq
    optionsLoading.value = true
    optionsError.value = ''
    try {
      const res = await requestJson('/options', {
        method: 'GET',
        signal: controller.signal,
        fallbackError: '加载内部数据与积加能力列表失败，请稍后重试',
        parse: parseInternalDataOptions,
      })
      if (disposed || seq !== optionsSeq) return options.value
      if (!res.ok) {
        if (res.code === 'aborted') return options.value
        optionsError.value = res.message
        return null
      }
      options.value = res.data
      optionsLoaded.value = true
      reconcileOptionsWithSlots(res.data)
      return res.data
    } finally {
      if (!disposed && seq === optionsSeq) optionsLoading.value = false
    }
  }

  async function discoverTools(moduleId: string): Promise<InternalDataDiscoverResult | null> {
    const trimmed = moduleId.trim()
    if (!trimmed) {
      discoverError.value = '请先选择要发现工具的积加模块'
      return null
    }
    discoverController?.abort()
    const controller = new AbortController()
    discoverController = controller
    const seq = ++discoverSeq
    discoverLoading.value = true
    discoverError.value = ''
    discoverModule.value = trimmed
    discoverResult.value = null
    try {
      const res = await requestJson('/discover', {
        method: 'POST',
        body: { module: trimmed },
        signal: controller.signal,
        fallbackError: '发现积加模块工具失败，请稍后重试',
        parse: parseDiscoverResult,
      })
      if (disposed || seq !== discoverSeq) return null
      if (!res.ok) {
        if (res.code === 'aborted') return null
        discoverError.value = res.message
        return null
      }
      discoverResult.value = res.data
      return res.data
    } finally {
      if (!disposed && seq === discoverSeq) discoverLoading.value = false
    }
  }

  function clearDiscover(): void {
    discoverSeq += 1
    discoverController?.abort()
    discoverController = null
    discoverLoading.value = false
    discoverError.value = ''
    discoverResult.value = null
  }

  function invalidateSource(source: InternalDataSource): void {
    querySeq[source] += 1
    queryControllers[source]?.abort()
    queryControllers[source] = null
    const slot = slots[source]
    slot.loading = false
    slot.error = ''
    slot.errorCode = null
    slot.result = null
    slot.signature = null
    slot.capabilityId = null
    slot.capabilityRevision = null
    slot.capabilityLabel = null
    slot.reused = false
  }

  function isSlotReusable(
    source: InternalDataSource,
    capability: InternalCapability | null,
    params: Record<string, unknown>,
  ): boolean {
    if (!capability) return false
    const slot = slots[source]
    if (slot.loading || slot.error !== '' || slot.result === null || !slot.signature) return false
    const sig = computeQuerySignature(source, capability.id, capability.revision, params)
    return slot.signature === sig
  }

  async function runSingleQuery(
    source: InternalDataSource,
    target: QueryExecutionTarget,
  ): Promise<InternalQueryResult | null> {
    queryControllers[source]?.abort()
    const controller = new AbortController()
    queryControllers[source] = controller
    const seq = ++querySeq[source]
    const slot = slots[source]
    const sig = computeQuerySignature(
      source,
      target.capability.id,
      target.capability.revision,
      target.params,
    )

    slot.loading = true
    slot.error = ''
    slot.errorCode = null
    slot.result = null
    slot.signature = null
    slot.capabilityId = target.capability.id
    slot.capabilityRevision = target.capability.revision
    slot.capabilityLabel = target.capability.label
    slot.reused = false

    try {
      const res = await requestJson('/query', {
        method: 'POST',
        body: {
          source,
          capabilityId: target.capability.id,
          revision: target.capability.revision,
          params: target.params,
        },
        signal: controller.signal,
        fallbackError: source === 'internal' ? '内部库查询失败，请稍后重试' : '积加只读查询失败，请稍后重试',
        parse: parseQueryResult,
      })
      if (disposed || seq !== querySeq[source]) return null
      if (!res.ok) {
        if (res.code === 'aborted') return null
        slot.error = res.message
        slot.errorCode = res.code
        slot.result = null
        slot.signature = null
        return null
      }
      if (options.value !== null) {
        const latestCap = findActiveCapability(options.value, source, target.capability.id)
        if (!latestCap || latestCap.revision !== target.capability.revision) {
          return null
        }
      }
      if (res.data.source !== source) {
        slot.error = '返回结果来源与请求不一致，已拦截展示'
        slot.errorCode = 'sourceMismatch'
        slot.result = null
        slot.signature = null
        return null
      }
      slot.result = res.data
      slot.signature = sig
      slot.reused = false
      return res.data
    } finally {
      if (!disposed && seq === querySeq[source]) {
        slot.loading = false
      }
    }
  }

  async function runComboQuery(
    internalTarget: QueryExecutionTarget,
    jijiaTarget: QueryExecutionTarget,
    opts?: { reuseInternal?: boolean },
  ): Promise<{ internal: InternalQueryResult | null; jijia: InternalQueryResult | null }> {
    const canReuse =
      Boolean(opts?.reuseInternal) &&
      isSlotReusable('internal', internalTarget.capability, internalTarget.params)
    if (canReuse) {
      slots.internal.reused = true
      const jijiaRes = await runSingleQuery('jijia', jijiaTarget)
      return { internal: slots.internal.result, jijia: jijiaRes }
    }
    const [intSettled, jjSettled] = await Promise.allSettled([
      runSingleQuery('internal', internalTarget),
      runSingleQuery('jijia', jijiaTarget),
    ])
    return {
      internal: intSettled.status === 'fulfilled' ? intSettled.value : null,
      jijia: jjSettled.status === 'fulfilled' ? jjSettled.value : null,
    }
  }

  function abortAll(): void {
    optionsController?.abort()
    discoverController?.abort()
    queryControllers.internal?.abort()
    queryControllers.jijia?.abort()
  }

  activeInternalDataReloaders.add(loadOptions)

  onBeforeUnmount(() => {
    activeInternalDataReloaders.delete(loadOptions)
    disposed = true
    abortAll()
  })

  return {
    options,
    optionsLoaded,
    optionsLoading,
    optionsError,
    discoverLoading,
    discoverError,
    discoverModule,
    discoverResult,
    slots,
    loadOptions,
    discoverTools,
    clearDiscover,
    invalidateSource,
    isSlotReusable,
    runSingleQuery,
    runComboQuery,
    abortAll,
  }
}

export function useJijiaSettings(fetchImpl: typeof fetch = fetch) {
  const settings = shallowRef<JijiaSettingsView | null>(null)
  const loading = ref(false)
  const saving = ref(false)
  const checking = ref(false)
  const clearing = ref(false)
  const error = ref('')
  const errorCode = ref<string | null>(null)
  const conflict = ref(false)

  const appId = ref('')
  const appKey = ref('')
  const editingCredentials = ref(false)
  const confirmingClear = ref(false)

  const busy = computed(() => loading.value || saving.value || checking.value || clearing.value)

  let disposed = false
  let activeController: AbortController | null = null
  let requestSeq = 0

  async function requestSettings(opts: {
    method: 'GET' | 'POST'
    body?: JijiaSettingsMutation
    fallbackError: string
  }): Promise<InternalDataApiResult<{ data: JijiaSettingsView }>> {
    activeController?.abort()
    const controller = new AbortController()
    activeController = controller
    const seq = ++requestSeq
    try {
      noteFirstPageRequestDispatched(`/api${JIJIA_SETTINGS_API_PATH}`)
      const headers: Record<string, string> = { Accept: 'application/json' }
      if (opts.method === 'POST') headers['Content-Type'] = 'application/json'
      const res = await fetchImpl(buildUrl(JIJIA_SETTINGS_API_PATH), {
        method: opts.method,
        headers,
        body: opts.method === 'POST' ? JSON.stringify(opts.body) : undefined,
        signal: controller.signal,
        credentials: 'same-origin',
        cache: 'no-store',
      })
      const raw = await readSafeJson(res)
      if (controller.signal.aborted || disposed || seq !== requestSeq) {
        return { ok: false, status: null, code: 'aborted', message: '' }
      }
      if (!res.ok) {
        const parsed = readServerError(raw)
        const expired = reportUnauthorized(res.status, parsed.code ? { code: parsed.code } : raw)
        const code = expired ? 'loginRequired' : parsed.code
        return {
          ok: false,
          status: res.status,
          code,
          message: describeJijiaSettingsError(res.status, code, parsed.message, opts.fallbackError),
        }
      }
      const parsedView = parseJijiaSettings(raw)
      if (!parsedView) {
        return {
          ok: false,
          status: res.status,
          code: 'invalidResponse',
          message: '服务端返回的积加配置格式异常，请稍后重试',
        }
      }
      return { ok: true, data: parsedView }
    } catch (err) {
      if (controller.signal.aborted || disposed || (err instanceof DOMException && err.name === 'AbortError')) {
        return { ok: false, status: null, code: 'aborted', message: '' }
      }
      return {
        ok: false,
        status: null,
        code: null,
        message: describeJijiaSettingsError(null, null, '', opts.fallbackError),
      }
    } finally {
      if (activeController === controller) activeController = null
    }
  }

  async function loadSettings(): Promise<JijiaSettingsView | null> {
    if (saving.value || checking.value || clearing.value) return null
    loading.value = true
    error.value = ''
    errorCode.value = null
    try {
      const res = await requestSettings({
        method: 'GET',
        fallbackError: '读取积加配置失败，请稍后重试',
      })
      if (disposed) return null
      if (!res.ok) {
        if (res.code === 'aborted') return settings.value
        error.value = res.message
        errorCode.value = res.code
        return null
      }
      settings.value = res.data
      conflict.value = false
      error.value = ''
      errorCode.value = null
      return res.data
    } finally {
      if (!disposed) loading.value = false
    }
  }

  async function saveCredentials(): Promise<JijiaSettingsView | null> {
    if (busy.value) return null
    const current = settings.value
    if (!current) {
      error.value = '尚未加载积加配置，请先刷新后重试'
      return null
    }
    const nextId = appId.value.trim()
    const nextKey = appKey.value.trim()
    if (!nextId || !nextKey) {
      error.value = '请填写完整的 X-App-Id 和 X-App-Key'
      errorCode.value = 'invalidRequest'
      conflict.value = false
      return null
    }
    saving.value = true
    error.value = ''
    errorCode.value = null
    conflict.value = false
    confirmingClear.value = false
    try {
      const res = await requestSettings({
        method: 'POST',
        body: {
          op: 'save',
          revision: current.revision,
          appId: nextId,
          appKey: nextKey,
        },
        fallbackError: '保存并连接积加账号失败，请稍后重试',
      })
      if (disposed) return null
      if (!res.ok) {
        if (res.code === 'aborted') return null
        if (res.status === 409 || res.code === 'settingsConflict') {
          conflict.value = true
        }
        error.value = res.message
        errorCode.value = res.code
        return null
      }
      settings.value = res.data
      appId.value = ''
      appKey.value = ''
      editingCredentials.value = false
      confirmingClear.value = false
      conflict.value = false
      error.value = ''
      errorCode.value = null
      void reloadActiveInternalDataOptions()
      return res.data
    } finally {
      if (!disposed) saving.value = false
    }
  }

  async function recheck(): Promise<JijiaSettingsView | null> {
    if (busy.value) return null
    const current = settings.value
    if (!current) return null
    checking.value = true
    error.value = ''
    errorCode.value = null
    conflict.value = false
    confirmingClear.value = false
    try {
      const res = await requestSettings({
        method: 'POST',
        body: {
          op: 'check',
          revision: current.revision,
        },
        fallbackError: '重新检查积加连接失败，请稍后重试',
      })
      if (disposed) return null
      if (!res.ok) {
        if (res.code === 'aborted') return null
        if (res.status === 409 || res.code === 'settingsConflict') {
          conflict.value = true
        }
        error.value = res.message
        errorCode.value = res.code
        return null
      }
      settings.value = res.data
      conflict.value = false
      error.value = ''
      errorCode.value = null
      void reloadActiveInternalDataOptions()
      return res.data
    } finally {
      if (!disposed) checking.value = false
    }
  }

  function requestClear(): void {
    if (busy.value) return
    confirmingClear.value = true
    error.value = ''
    errorCode.value = null
    conflict.value = false
  }

  function cancelClear(): void {
    if (clearing.value) return
    confirmingClear.value = false
  }

  async function confirmClear(): Promise<JijiaSettingsView | null> {
    if (busy.value || !confirmingClear.value) return null
    const current = settings.value
    if (!current) return null
    clearing.value = true
    error.value = ''
    errorCode.value = null
    conflict.value = false
    try {
      const res = await requestSettings({
        method: 'POST',
        body: {
          op: 'clear',
          revision: current.revision,
        },
        fallbackError: '清除积加账号失败，请稍后重试',
      })
      if (disposed) return null
      if (!res.ok) {
        if (res.code === 'aborted') return null
        confirmingClear.value = false
        if (res.status === 409 || res.code === 'settingsConflict') {
          conflict.value = true
        }
        error.value = res.message
        errorCode.value = res.code
        return null
      }
      settings.value = res.data
      confirmingClear.value = false
      editingCredentials.value = false
      appId.value = ''
      appKey.value = ''
      conflict.value = false
      error.value = ''
      errorCode.value = null
      void reloadActiveInternalDataOptions()
      return res.data
    } finally {
      if (!disposed) clearing.value = false
    }
  }

  function startReplaceCredentials(): void {
    if (busy.value) return
    editingCredentials.value = true
    confirmingClear.value = false
    error.value = ''
    errorCode.value = null
    conflict.value = false
  }

  function cancelReplaceCredentials(): void {
    if (busy.value) return
    editingCredentials.value = false
    appId.value = ''
    appKey.value = ''
    error.value = ''
    errorCode.value = null
    conflict.value = false
  }

  async function refreshAfterConflict(): Promise<JijiaSettingsView | null> {
    return loadSettings()
  }

  function abortAll(): void {
    activeController?.abort()
    activeController = null
  }

  onBeforeUnmount(() => {
    disposed = true
    abortAll()
  })

  return {
    settings,
    loading,
    saving,
    checking,
    clearing,
    busy,
    error,
    errorCode,
    conflict,
    appId,
    appKey,
    editingCredentials,
    confirmingClear,
    loadSettings,
    saveCredentials,
    recheck,
    requestClear,
    cancelClear,
    confirmClear,
    startReplaceCredentials,
    cancelReplaceCredentials,
    refreshAfterConflict,
    abortAll,
  }
}
