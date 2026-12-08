// Sales personnel allocation API adapter (docs/sales-personnel-contract.md). Endpoints live under /api/sales-personnel.
// - The module revision is a decimal STRING; every mutation sends the revision of the latest response and is never replayed.
// - Parsers are strict about the documented shape (an undocumented shape is an `invalid` error, never silently patched).
// - No user identity is ever sent: the server records its own audit actor.
import { deleteJson, getBlob, getJson, patchJson, postJson, putJson } from './http'
import { arr, bool, int, intOrNull, oneOf, rec, str, strOrNull, ValidationError, type Rec } from './validate'
import {
  SP_FIELDS,
  type SpAssignResult,
  type SpColumn,
  type SpDeleteRowsResult,
  type SpExportFile,
  type SpImportInput,
  type SpImportMode,
  type SpImportRef,
  type SpImportResult,
  type SpMapping,
  type SpMonth,
  type SpMonths,
  type SpPreview,
  type SpPreviewMonth,
  type SpRow,
  type SpRowDetail,
  type SpRows,
  type SpRowWriteResult,
  type SpSampleRow,
  type SpSettings,
  type SpSettingsBody,
} from '../types/salesPersonnel'

const BASE = '/sales-personnel'
const seg = (value: string): string => encodeURIComponent(value)

/** Client time limits. A timeout never proves the server did not apply a write: writes are never replayed. */
export const SP_WRITE_TIMEOUT_MS = 90_000
export const SP_IMPORT_TIMEOUT_MS = 300_000
export const SP_EXPORT_TIMEOUT_MS = 300_000

// ---------------------------------------------------------------- parsers
/** Global revision: a decimal string (never a JSON number). */
export function revision(value: unknown, path: string): string {
  const text = str(value, path)
  if (!/^\d+$/.test(text)) throw new ValidationError(path, 'decimal revision string')
  return text
}

const strings = (value: unknown, path: string): string[] => arr(value, path, str)

export function parseSettings(raw: unknown): SpSettings {
  const r = rec(raw, '$')
  return {
    revision: revision(r.revision, '$.revision'),
    targetGroup: str(r.targetGroup, '$.targetGroup'),
    knownOperators: strings(r.knownOperators, '$.knownOperators'),
    selectedOperators: strings(r.selectedOperators, '$.selectedOperators'),
    pendingOperators: strings(r.pendingOperators, '$.pendingOperators'),
  }
}

function parseColumn(raw: unknown, path: string): SpColumn {
  const r = rec(raw, path)
  return { index: int(r.index, `${path}.index`), name: str(r.name, `${path}.name`) }
}

export function parseMapping(raw: unknown, path: string): SpMapping {
  if (raw === undefined || raw === null) return {}
  const r = rec(raw, path)
  const out: SpMapping = {}
  for (const field of SP_FIELDS) {
    const value = r[field]
    if (value === undefined || value === null) continue
    out[field] = int(value, `${path}.${field}`)
  }
  return out
}

function parsePreviewMonth(raw: unknown, path: string): SpPreviewMonth {
  const r = rec(raw, path)
  return { month: str(r.month, `${path}.month`), incomingRows: int(r.incomingRows, `${path}.incomingRows`), existingRows: int(r.existingRows, `${path}.existingRows`) }
}

function parseSample(raw: unknown, path: string): SpSampleRow {
  const r = rec(raw, path)
  return {
    sourceRow: int(r.sourceRow, `${path}.sourceRow`),
    month: str(r.month, `${path}.month`),
    sequence: str(r.sequence, `${path}.sequence`),
    sku: str(r.sku, `${path}.sku`),
    asin: str(r.asin, `${path}.asin`),
    parentAsin: str(r.parentAsin, `${path}.parentAsin`),
    shop: str(r.shop, `${path}.shop`),
    site: str(r.site, `${path}.site`),
    operatorName: str(r.operatorName, `${path}.operatorName`),
    operatorGroup: str(r.operatorGroup, `${path}.operatorGroup`),
  }
}

export function parsePreview(raw: unknown): SpPreview {
  const r = rec(raw, '$')
  return {
    revision: revision(r.revision, '$.revision'),
    targetGroup: str(r.targetGroup, '$.targetGroup'),
    fileName: str(r.fileName, '$.fileName'),
    sheets: strings(r.sheets, '$.sheets'),
    sheetName: str(r.sheetName, '$.sheetName'),
    headerRow: int(r.headerRow, '$.headerRow'),
    columns: arr(r.columns, '$.columns', parseColumn),
    mapping: parseMapping(r.mapping, '$.mapping'),
    missingFields: strings(r.missingFields, '$.missingFields'),
    totalRows: int(r.totalRows, '$.totalRows'),
    retainedRows: int(r.retainedRows, '$.retainedRows'),
    filteredRows: int(r.filteredRows, '$.filteredRows'),
    months: arr(r.months, '$.months', parsePreviewMonth),
    discoveredOperators: strings(r.discoveredOperators, '$.discoveredOperators'),
    newOperators: strings(r.newOperators, '$.newOperators'),
    sampleRows: arr(r.sampleRows, '$.sampleRows', parseSample),
    errors: strings(r.errors, '$.errors'),
  }
}

export function parseImportResult(raw: unknown): SpImportResult {
  const r = rec(raw, '$')
  return {
    revision: revision(r.revision, '$.revision'),
    importId: str(r.importId, '$.importId'),
    months: strings(r.months, '$.months'),
    importedRows: int(r.importedRows, '$.importedRows'),
    filteredRows: int(r.filteredRows, '$.filteredRows'),
    newOperators: strings(r.newOperators, '$.newOperators'),
  }
}

function parseMonth(raw: unknown, path: string): SpMonth {
  const r = rec(raw, path)
  return { month: str(r.month, `${path}.month`), rowCount: int(r.rowCount, `${path}.rowCount`) }
}

export function parseMonths(raw: unknown): SpMonths {
  const r = rec(raw, '$')
  return { revision: revision(r.revision, '$.revision'), targetGroup: str(r.targetGroup, '$.targetGroup'), months: arr(r.months, '$.months', parseMonth) }
}

const PREVIOUS_STATUSES = ['matched', 'missing', 'conflict'] as const

export function parseRow(raw: unknown, path: string): SpRow {
  const r: Rec = rec(raw, path)
  return {
    rowId: str(r.rowId, `${path}.rowId`),
    importId: str(r.importId, `${path}.importId`),
    sourceRow: intOrNull(r.sourceRow, `${path}.sourceRow`),
    month: str(r.month, `${path}.month`),
    sequence: str(r.sequence, `${path}.sequence`),
    sku: str(r.sku, `${path}.sku`),
    asin: str(r.asin, `${path}.asin`),
    parentAsin: str(r.parentAsin, `${path}.parentAsin`),
    shop: str(r.shop, `${path}.shop`),
    site: str(r.site, `${path}.site`),
    operatorName: str(r.operatorName, `${path}.operatorName`),
    operatorGroup: str(r.operatorGroup, `${path}.operatorGroup`),
    previousOperator: strOrNull(r.previousOperator, `${path}.previousOperator`),
    previousStatus: oneOf(r.previousStatus, `${path}.previousStatus`, PREVIOUS_STATUSES),
    previousCandidates: strings(r.previousCandidates, `${path}.previousCandidates`),
    skuConflict: bool(r.skuConflict, `${path}.skuConflict`),
    asinConflict: bool(r.asinConflict, `${path}.asinConflict`),
  }
}

function parseImportRef(raw: unknown, path: string): SpImportRef {
  const r = rec(raw, path)
  return { importId: str(r.importId, `${path}.importId`), fileName: str(r.fileName, `${path}.fileName`), rowCount: int(r.rowCount, `${path}.rowCount`) }
}

export function parseRows(raw: unknown): SpRows {
  const r = rec(raw, '$')
  return {
    revision: revision(r.revision, '$.revision'),
    targetGroup: str(r.targetGroup, '$.targetGroup'),
    month: str(r.month, '$.month'),
    previousMonth: strOrNull(r.previousMonth, '$.previousMonth'),
    rows: arr(r.rows, '$.rows', parseRow),
    imports: arr(r.imports, '$.imports', parseImportRef),
    totalRows: int(r.totalRows, '$.totalRows'),
  }
}

export function parseRowDetail(raw: unknown): SpRowDetail {
  const r = rec(raw, '$')
  const columns = arr(r.columns, '$.columns', parseColumn)
  const cells = strings(r.cells, '$.cells')
  if (cells.length !== columns.length) throw new ValidationError('$.cells', `one cell per column (${columns.length})`)
  return { revision: revision(r.revision, '$.revision'), row: parseRow(r.row, '$.row'), columns, mapping: parseMapping(r.mapping, '$.mapping'), cells }
}

export function parseAssign(raw: unknown): SpAssignResult {
  const r = rec(raw, '$')
  return { revision: revision(r.revision, '$.revision'), changedRows: int(r.changedRows, '$.changedRows') }
}

export function parseDeleteRows(raw: unknown): SpDeleteRowsResult {
  const r = rec(raw, '$')
  return { revision: revision(r.revision, '$.revision'), deletedRows: int(r.deletedRows, '$.deletedRows') }
}

export function parseRowWrite(raw: unknown): SpRowWriteResult {
  const r = rec(raw, '$')
  return { revision: revision(r.revision, '$.revision'), rowId: str(r.rowId, '$.rowId'), month: str(r.month, '$.month') }
}

// ---------------------------------------------------------------- request bodies
/** The `mapping` multipart field: only mapped fields, 1-based column indices. */
export function mappingToJson(mapping: SpMapping): string {
  const out: Record<string, number> = {}
  for (const field of SP_FIELDS) {
    const value = mapping[field]
    if (value !== undefined) out[field] = value
  }
  return JSON.stringify(out)
}

/** Multipart body of POST /imports/preview (revision/mode only for POST /imports). Undefined parts are omitted. */
export function buildImportForm(input: SpImportInput, extra?: { revision: string; mode: SpImportMode }): FormData {
  const form = new FormData()
  form.append('file', input.file, input.file.name)
  if (input.sheetName !== undefined && input.sheetName !== '') form.append('sheetName', input.sheetName)
  if (input.headerRow !== undefined) form.append('headerRow', String(input.headerRow))
  if (input.mapping !== undefined) form.append('mapping', mappingToJson(input.mapping))
  if (extra) {
    form.append('revision', extra.revision)
    form.append('mode', extra.mode)
  }
  return form
}

// ---------------------------------------------------------------- calls
export const fetchSpSettings = (_: null, signal: AbortSignal) => getJson(`${BASE}/settings`, { signal }, parseSettings)
export const saveSpSettings = (body: SpSettingsBody, signal: AbortSignal) =>
  putJson(`${BASE}/settings`, { body, signal, timeoutMs: SP_WRITE_TIMEOUT_MS }, parseSettings)

export const previewSpImport = (input: SpImportInput, signal: AbortSignal) =>
  postJson(`${BASE}/imports/preview`, { body: buildImportForm(input), signal, timeoutMs: SP_IMPORT_TIMEOUT_MS }, parsePreview)
export const commitSpImport = (input: SpImportInput, extra: { revision: string; mode: SpImportMode }, signal: AbortSignal) =>
  postJson(`${BASE}/imports`, { body: buildImportForm(input, extra), signal, timeoutMs: SP_IMPORT_TIMEOUT_MS }, parseImportResult)

export const fetchSpMonths = (_: null, signal: AbortSignal) => getJson(`${BASE}/months`, { signal }, parseMonths)
export const fetchSpRows = (month: string, signal: AbortSignal) => getJson(`${BASE}/rows`, { query: { month }, signal }, parseRows)

export const assignSpOperator = (body: { revision: string; month: string; rowIds: string[]; operatorName: string }, signal: AbortSignal) =>
  patchJson(`${BASE}/operators`, { body, signal, timeoutMs: SP_WRITE_TIMEOUT_MS }, parseAssign)
export const deleteSpRows = (body: { revision: string; month: string; rowIds: string[] }, signal: AbortSignal) =>
  deleteJson(`${BASE}/rows`, { body, signal, timeoutMs: SP_WRITE_TIMEOUT_MS }, parseDeleteRows)
export const deleteSpMonth = (month: string, rev: string, signal: AbortSignal) =>
  deleteJson(`${BASE}/months/${seg(month)}`, { query: { revision: rev }, signal, timeoutMs: SP_WRITE_TIMEOUT_MS }, parseDeleteRows)

export const fetchSpRowDetail = (rowId: string, signal: AbortSignal) => getJson(`${BASE}/rows/${seg(rowId)}`, { signal }, parseRowDetail)
export const updateSpRow = (rowId: string, body: { revision: string; cells: string[] }, signal: AbortSignal) =>
  putJson(`${BASE}/rows/${seg(rowId)}`, { body, signal, timeoutMs: SP_WRITE_TIMEOUT_MS }, parseRowWrite)
export const createSpRow = (body: { revision: string; templateImportId: string; cells: string[] }, signal: AbortSignal) =>
  postJson(`${BASE}/rows`, { body, signal, timeoutMs: SP_WRITE_TIMEOUT_MS }, parseRowWrite)

/**
 * Edit / add submit bound to the editor snapshot: the revision sent is the one of the loaded row detail (`detail.revision`),
 * never the page's latest revision, so a later read cannot authorize overwriting an older editor snapshot. A newer
 * server state answers 409 staleRevision, which the page handles by blocking writes until a reload (no replay).
 */
export function submitSpRowSnapshot(
  args: { mode: 'edit' | 'add'; detail: SpRowDetail; templateImportId: string; cells: readonly string[] },
  signal: AbortSignal,
): Promise<SpRowWriteResult> {
  const { mode, detail, templateImportId } = args
  const cells = [...args.cells]
  return mode === 'edit'
    ? updateSpRow(detail.row.rowId, { revision: detail.revision, cells }, signal)
    : createSpRow({ revision: detail.revision, templateImportId, cells }, signal)
}

/** GET /export?months=YYYY-MM,YYYY-MM&revision=... (read-only; `months` is one comma separated parameter). */
export function exportSpMonths(months: readonly string[], rev: string, signal: AbortSignal): Promise<SpExportFile> {
  return getBlob(`${BASE}/export`, { query: { months: months.join(','), revision: rev }, signal, timeoutMs: SP_EXPORT_TIMEOUT_MS })
}
