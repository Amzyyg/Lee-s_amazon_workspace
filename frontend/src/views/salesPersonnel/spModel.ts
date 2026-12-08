// Pure model of the sales personnel allocation page: revision ordering, error classification, grouping (sequence / SKU /
// ASIN), conflict and anomaly marking, filters, complete-month pagination by whole groups, exact selection, import gating
// and row-form validation. No Vue, no network. Grouping is presentational only: it never merges or rewrites records.
import { ApiError } from '../../api/http'
import { t } from '../../i18n'
import {
  SP_FIELDS,
  SP_OPTIONAL_FIELDS,
  type SpColumn,
  type SpField,
  type SpImportMode,
  type SpMapping,
  type SpPreview,
  type SpPreviewMonth,
  type SpPreviousStatus,
  type SpRow,
} from '../../types/salesPersonnel'

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024
/** Filter sentinel for rows without an operator name. */
export const UNASSIGNED = '\u0000unassigned'

// ---------------------------------------------------------------- revision
function stripZeros(value: string): string {
  const stripped = value.replace(/^0+/, '')
  return stripped === '' ? '0' : stripped
}

/** Compares two decimal revision strings numerically (no precision loss for long values). */
export function compareRevision(a: string, b: string): number {
  const x = stripZeros(a)
  const y = stripZeros(b)
  if (x.length !== y.length) return x.length < y.length ? -1 : 1
  return x === y ? 0 : x < y ? -1 : 1
}

/** The newest of the held revision and an incoming one: an older response never lowers the revision. */
export function newerRevision(current: string | null, incoming: string): string {
  return current === null || compareRevision(incoming, current) > 0 ? incoming : current
}

// ---------------------------------------------------------------- errors
export type SpErrorKind =
  | 'stale'
  | 'duplicateMonths'
  | 'unavailable'
  | 'timeout'
  | 'network'
  | 'invalid'
  | 'aborted'
  | 'conflict'
  | 'rejected'
  | 'server'

export interface SpErrorView {
  kind: SpErrorKind
  status: number | null
  title: string
  detail: string | null
  /** From a staleRevision 409 `context.currentRevision`. */
  currentRevision: string | null
  /** From a duplicateMonths 409 `context.months`. */
  months: string[]
  /** A write whose result cannot be known (timeout, lost connection, unreadable answer): never replayed automatically. */
  outcomeUnknown: boolean
}

function contextRecord(context: unknown): Record<string, unknown> {
  return context !== null && typeof context === 'object' && !Array.isArray(context) ? (context as Record<string, unknown>) : {}
}

function contextMonths(context: unknown): string[] {
  const value = contextRecord(context).months
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const item of value) {
    if (typeof item === 'string') out.push(item)
    else if (item !== null && typeof item === 'object' && typeof (item as Record<string, unknown>).month === 'string') out.push((item as { month: string }).month)
  }
  return out
}

function contextRevision(context: unknown): string | null {
  const value = contextRecord(context).currentRevision
  if (typeof value === 'string' && /^\d+$/.test(value)) return value
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) return String(value)
  return null
}

export function describeSpError(caught: unknown, options: { write?: boolean } = {}): SpErrorView {
  const write = options.write === true
  const error = caught instanceof ApiError ? caught : new ApiError('invalid', caught instanceof Error ? caught.message : 'Unexpected client error')
  const base = { status: error.status, detail: error.detail ?? null, currentRevision: null as string | null, months: [] as string[], outcomeUnknown: false }
  if (error.kind === 'aborted') return { ...base, kind: 'aborted', title: t('sp.err.aborted'), detail: null }
  if (error.kind === 'timeout') return { ...base, kind: 'timeout', title: write ? t('sp.err.timeoutWrite') : t('sp.err.timeoutRead'), detail: write ? t('sp.err.unknownOutcome') : null, outcomeUnknown: write }
  if (error.kind === 'network') return { ...base, kind: 'network', title: write ? t('sp.err.networkWrite') : t('sp.err.networkRead'), detail: write ? t('sp.err.unknownOutcome') : error.message, outcomeUnknown: write }
  if (error.kind === 'invalid') {
    // An unreadable 2xx answer to a write means the server may have applied it.
    const applied = write && error.status !== null
    return { ...base, kind: 'invalid', title: applied ? t('sp.err.invalidWrite') : t('sp.err.invalid'), detail: applied ? t('sp.err.unknownOutcome') : error.message, outcomeUnknown: applied }
  }
  if (error.kind === 'unavailable') {
    // 503 databaseUnavailable on a WRITE means the database outcome is uncertain; a missing module / migration 503 is just unavailable.
    const uncertain = write && error.code === 'databaseUnavailable'
    const reason = error.detail ?? error.reason ?? t('sp.err.unavailableNoDetail')
    return { ...base, kind: 'unavailable', title: t('sp.err.unavailable'), detail: uncertain ? `${reason} ${t('sp.err.unknownOutcome')}` : reason, outcomeUnknown: uncertain }
  }
  if (error.status === 409 && error.code === 'staleRevision') {
    return { ...base, kind: 'stale', title: t('sp.err.stale'), currentRevision: contextRevision(error.context) }
  }
  if (error.status === 409 && error.code === 'duplicateMonths') {
    return { ...base, kind: 'duplicateMonths', title: t('sp.err.duplicateMonths'), months: contextMonths(error.context) }
  }
  if (error.status === 409) return { ...base, kind: 'conflict', title: error.code ?? t('sp.err.conflict'), detail: error.detail ?? error.reason }
  if (error.status !== null && error.status >= 400 && error.status < 500) {
    return { ...base, kind: 'rejected', title: error.code ?? t('sp.err.http', { status: error.status }), detail: error.detail ?? error.reason }
  }
  return { ...base, kind: 'server', title: t('sp.err.http', { status: error.status ?? '?' }), detail: error.detail ?? error.reason }
}

// ---------------------------------------------------------------- grouping
export type SpGroupMode = 'sequence' | 'sku' | 'asin'
export const GROUP_MODES: readonly SpGroupMode[] = ['sequence', 'sku', 'asin']

export interface SpGroup {
  /** Stable key within the month and mode; blank keys never form a group (each such row is its own entry). */
  id: string
  key: string
  rows: SpRow[]
  rowIds: string[]
  /** Distinct non-empty sites, in first-seen order. */
  sites: string[]
  /** Distinct non-empty operator names, in first-seen order. */
  operators: string[]
  unassigned: number
  /** At least one row carries the backend anomaly flag of the grouping mode (rowAnomaly): the sole authority, blank operator names included. */
  anomaly: boolean
  /** A real multi-row group (shown with a header); a single row is just a row. */
  multi: boolean
}

function keyOf(row: SpRow, mode: SpGroupMode): string {
  return (mode === 'sequence' ? row.sequence : mode === 'sku' ? row.sku : row.asin).trim()
}

/** Sequence mode: either conflict flag. Grouped mode: only the flag of that identity. */
export function rowAnomaly(row: SpRow, mode: SpGroupMode): boolean {
  if (mode === 'sequence') return row.skuConflict || row.asinConflict
  return mode === 'sku' ? row.skuConflict : row.asinConflict
}

function finishGroup(id: string, key: string, rows: SpRow[], mode: SpGroupMode): SpGroup {
  const sites: string[] = []
  const operators: string[] = []
  let unassigned = 0
  let anomaly = false
  for (const row of rows) {
    const site = row.site.trim()
    if (site !== '' && !sites.includes(site)) sites.push(site)
    const operator = row.operatorName.trim()
    if (operator === '') unassigned++
    else if (!operators.includes(operator)) operators.push(operator)
    if (rowAnomaly(row, mode)) anomaly = true
  }
  return { id, key, rows, rowIds: rows.map((row) => row.rowId), sites, operators, unassigned, anomaly, multi: rows.length > 1 }
}

/**
 * Builds groups from the COMPLETE month. Sequence mode keeps the server order (numeric sequence, stable source order);
 * SKU / ASIN modes are sorted by key, with blank-key rows last in server order. Rows of one group keep server order.
 */
export function buildGroups(rows: readonly SpRow[], mode: SpGroupMode): SpGroup[] {
  const byKey = new Map<string, SpRow[]>()
  const blanks: SpRow[] = []
  const order: string[] = []
  for (const row of rows) {
    const key = keyOf(row, mode)
    if (key === '') {
      blanks.push(row)
      continue
    }
    const list = byKey.get(key)
    if (list) list.push(row)
    else {
      byKey.set(key, [row])
      order.push(key)
    }
  }
  const keys = mode === 'sequence' ? order : [...order].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  const groups: SpGroup[] = keys.map((key) => finishGroup(`${mode}:${key}`, key, byKey.get(key) ?? [], mode))
  if (mode === 'sequence') {
    // Sequence order is the server order, so blank-sequence rows keep their place among the groups.
    const position = new Map<string, number>()
    rows.forEach((row, index) => position.set(row.rowId, index))
    const singles = blanks.map((row) => finishGroup(`${mode}:#${row.rowId}`, '', [row], mode))
    return [...groups, ...singles].sort((a, b) => (position.get(a.rows[0]!.rowId) ?? 0) - (position.get(b.rows[0]!.rowId) ?? 0))
  }
  return [...groups, ...blanks.map((row) => finishGroup(`${mode}:#${row.rowId}`, '', [row], mode))]
}

// ---------------------------------------------------------------- filters
export interface SpFilter {
  /** '' = all, UNASSIGNED = no operator, otherwise an exact operator name. */
  operator: string
  shop: string
  site: string
  previous: '' | SpPreviousStatus
  text: string
}

export const EMPTY_FILTER: Readonly<SpFilter> = { operator: '', shop: '', site: '', previous: '', text: '' }

/** A cleared Element Plus select may emit undefined / null instead of '': every empty value means "no filter". */
export function filterActive(filter: SpFilter): boolean {
  return Boolean(filter.operator) || Boolean(filter.shop) || Boolean(filter.site) || Boolean(filter.previous) || (filter.text ?? '').trim() !== ''
}

export function rowMatches(row: SpRow, filter: SpFilter): boolean {
  if (filter.operator === UNASSIGNED) {
    if (row.operatorName.trim() !== '') return false
  } else if (filter.operator && row.operatorName !== filter.operator) return false
  if (filter.shop && row.shop !== filter.shop) return false
  if (filter.site && row.site !== filter.site) return false
  if (filter.previous && row.previousStatus !== filter.previous) return false
  const needle = (filter.text ?? '').trim().toLowerCase()
  if (needle !== '') {
    const hay = `${row.sequence}\n${row.sku}\n${row.asin}\n${row.parentAsin}\n${row.shop}\n${row.operatorName}`.toLowerCase()
    if (!hay.includes(needle)) return false
  }
  return true
}

/** A group with the rows that pass the filters. `group.rows` stays the COMPLETE group. */
export interface SpViewGroup {
  group: SpGroup
  rows: SpRow[]
}

export function viewGroups(groups: readonly SpGroup[], filter: SpFilter, anomaliesOnly: boolean): SpViewGroup[] {
  const out: SpViewGroup[] = []
  for (const group of groups) {
    if (anomaliesOnly && !group.anomaly) continue
    const rows = filterActive(filter) ? group.rows.filter((row) => rowMatches(row, filter)) : group.rows
    if (rows.length > 0) out.push({ group, rows })
  }
  return out
}

/** Pages made of WHOLE groups (a group is never split); a page closes once it holds at least `pageRows` visible rows. */
export function pageGroups(view: readonly SpViewGroup[], pageRows: number): SpViewGroup[][] {
  const pages: SpViewGroup[][] = []
  let current: SpViewGroup[] = []
  let count = 0
  for (const entry of view) {
    current.push(entry)
    count += entry.rows.length
    if (count >= pageRows) {
      pages.push(current)
      current = []
      count = 0
    }
  }
  if (current.length > 0) pages.push(current)
  return pages
}

export function visibleRowIds(view: readonly SpViewGroup[]): string[] {
  return view.flatMap((entry) => entry.rows.map((row) => row.rowId))
}

export function visibleRowCount(view: readonly SpViewGroup[]): number {
  return view.reduce((sum, entry) => sum + entry.rows.length, 0)
}

export function distinct(rows: readonly SpRow[], pick: (row: SpRow) => string): string[] {
  const set = new Set<string>()
  for (const row of rows) {
    const value = pick(row).trim()
    if (value !== '') set.add(value)
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
}

/** Sites that actually occur with the chosen shop (all sites when no shop is chosen); nothing is invented from names. */
export function sitesOfShop(rows: readonly SpRow[], shop: string): string[] {
  return distinct(shop === '' ? rows : rows.filter((row) => row.shop.trim() === shop), (row) => row.site)
}

// ---------------------------------------------------------------- selection (exact row ids, immutable sets)
export type SelectionState = 'none' | 'some' | 'all'

export function setIds(selection: ReadonlySet<string>, ids: readonly string[], on: boolean): Set<string> {
  const next = new Set(selection)
  for (const id of ids) {
    if (on) next.add(id)
    else next.delete(id)
  }
  return next
}

export function selectionState(selection: ReadonlySet<string>, ids: readonly string[]): SelectionState {
  if (ids.length === 0) return 'none'
  let hit = 0
  for (const id of ids) if (selection.has(id)) hit++
  return hit === 0 ? 'none' : hit === ids.length ? 'all' : 'some'
}

/** Row ids of one site inside the COMPLETE group (an empty site name selects the rows without a site). */
export function siteRowIds(rows: readonly SpRow[], site: string): string[] {
  return rows.filter((row) => row.site.trim() === site).map((row) => row.rowId)
}

/** Keeps only ids that still exist in the loaded month. */
export function pruneSelection(selection: ReadonlySet<string>, rows: readonly SpRow[]): Set<string> {
  const live = new Set(rows.map((row) => row.rowId))
  const next = new Set<string>()
  for (const id of selection) if (live.has(id)) next.add(id)
  return next
}

/** Selected rows that the current filters / anomaly switch hide (they would still be changed by a bulk action). */
export function hiddenSelectedCount(selection: ReadonlySet<string>, view: readonly SpViewGroup[]): number {
  const visible = new Set(visibleRowIds(view))
  let hidden = 0
  for (const id of selection) if (!visible.has(id)) hidden++
  return hidden
}

// ---------------------------------------------------------------- import
export function fileIssue(file: { name: string; size: number }): 'extension' | 'tooLarge' | 'empty' | null {
  if (!/\.xlsx$/i.test(file.name)) return 'extension'
  if (file.size === 0) return 'empty'
  if (file.size > MAX_UPLOAD_BYTES) return 'tooLarge'
  return null
}

export function isRequiredField(field: SpField): boolean {
  return !SP_OPTIONAL_FIELDS.includes(field)
}

export function unmappedRequired(mapping: SpMapping): SpField[] {
  return SP_FIELDS.filter((field) => isRequiredField(field) && mapping[field] === undefined)
}

/** Column indices that are assigned to more than one field. */
export function duplicateMappedColumns(mapping: SpMapping): number[] {
  const seen = new Map<number, number>()
  for (const field of SP_FIELDS) {
    const index = mapping[field]
    if (index !== undefined) seen.set(index, (seen.get(index) ?? 0) + 1)
  }
  return [...seen.entries()].filter(([, count]) => count > 1).map(([index]) => index)
}

export function duplicateMonthsOf(preview: SpPreview): SpPreviewMonth[] {
  return preview.months.filter((month) => month.existingRows > 0)
}

export type ImportChoice = 'replace' | 'append' | null
export type ImportGate = 'noPreview' | 'stale' | 'outdated' | 'errors' | 'missingFields' | 'nothingToImport' | 'chooseMode' | 'ready'

/**
 * Whether the dialog may commit. The preview must describe exactly the current file / sheet / header row / mapping, must be
 * as new as the latest known revision, and every existing month needs an EXPLICIT replace or append choice.
 */
export function importGate(args: { preview: SpPreview | null; previewStale: boolean; revision: string | null; choice: ImportChoice }): ImportGate {
  const { preview, previewStale, revision, choice } = args
  if (preview === null) return 'noPreview'
  if (previewStale) return 'stale'
  if (revision === null || compareRevision(preview.revision, revision) !== 0) return 'outdated'
  if (preview.errors.length > 0) return 'errors'
  if (preview.missingFields.length > 0 || unmappedRequired(preview.mapping).length > 0) return 'missingFields'
  if (preview.retainedRows === 0 || preview.months.length === 0) return 'nothingToImport'
  if (duplicateMonthsOf(preview).length > 0 && choice === null) return 'chooseMode'
  return 'ready'
}

/** `reject` is the default and only valid when no incoming month exists yet; an existing month needs the explicit choice. */
export function importModeFor(preview: SpPreview, choice: ImportChoice): SpImportMode {
  return duplicateMonthsOf(preview).length > 0 && choice !== null ? choice : 'reject'
}

// ---------------------------------------------------------------- row form (edit / add)
/** Zero-based cell index of a mapped field, or null when unmapped / out of range. */
export function cellIndexOf(mapping: SpMapping, field: SpField, columnCount: number): number | null {
  const one = mapping[field]
  if (one === undefined || one < 1 || one > columnCount) return null
  return one - 1
}

export type CellIssue = 'dateRequired' | 'operatorRequired' | 'operatorNotSelected'

/**
 * Light client checks only (the server stays authoritative): a date is needed because it decides the month, and the
 * operator must be one of the selected names. An edit may keep the operator text it already had.
 */
export function validateCells(args: { cells: readonly string[]; columns: readonly SpColumn[]; mapping: SpMapping; selectedOperators: readonly string[]; original: readonly string[] | null }): CellIssue[] {
  const { cells, columns, mapping, selectedOperators, original } = args
  const issues: CellIssue[] = []
  const date = cellIndexOf(mapping, 'date', columns.length)
  if (date !== null && (cells[date] ?? '').trim() === '') issues.push('dateRequired')
  const operator = cellIndexOf(mapping, 'operatorName', columns.length)
  if (operator !== null) {
    const value = (cells[operator] ?? '').trim()
    if (value === '') issues.push('operatorRequired')
    else if (!selectedOperators.includes(value) && !(original !== null && (original[operator] ?? '').trim() === value)) issues.push('operatorNotSelected')
  }
  return issues
}

export function changedCellCount(cells: readonly string[], original: readonly string[]): number {
  let changed = 0
  for (let index = 0; index < cells.length; index++) if (cells[index] !== original[index]) changed++
  return changed
}

// ---------------------------------------------------------------- export
export function defaultExportMonths(selected: string | null, available: readonly string[]): string[] {
  if (selected !== null && available.includes(selected)) return [selected]
  return available.length > 0 ? [available[0]!] : []
}

/** Server file name wins; otherwise a neutral name with the extension implied by the content type. */
export function exportFileName(filename: string | null, contentType: string | null, months: readonly string[]): string {
  if (filename !== null && filename.trim() !== '') return filename.trim().replace(/[\\/:*?"<>|]/g, '_')
  const zip = contentType !== null && /zip/i.test(contentType)
  return `sales-personnel-${months.join('_')}.${zip ? 'zip' : 'xlsx'}`
}

export function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KiB`
  return `${(size / 1024 / 1024).toFixed(1)} MiB`
}

// ---------------------------------------------------------------- write contract shared by the page and its dialogs
export type SpWriteOutcome<T> = { ok: true; value: T } | { ok: false; error: SpErrorView }
/**
 * Runs ONE write with the latest known revision. The page owns the lock (scope changes are disabled while it runs), never
 * replays a failed write and, after a stale revision or an unknown outcome, blocks further writes until the data is reloaded.
 * `inline` keeps the error in the calling dialog instead of the page banner.
 */
export type SpWriter = <T>(call: (revision: string, signal: AbortSignal) => Promise<T>, options?: { inline?: boolean }) => Promise<SpWriteOutcome<T>>

export function columnLetter(index: number): string {
  let n = index
  let out = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    out = String.fromCharCode(65 + rem) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}
