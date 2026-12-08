// Data exploration adapter. Allowlisted datasets only; no SQL input exists (AC-DAT-09).
import { endpoints } from './endpoints'
import { getJson } from './http'
import {
  bool,
  echoMatching,
  intOrNull,
  isRecord,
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
  CatalogQuery,
  CatalogResponse,
  Dataset,
  DatasetField,
  DatasetResponse,
  PreviewCell,
  PreviewQuery,
  PreviewResponse,
  PreviewRow,
  SchemaResponse,
} from '../types/data'
import type { ValueState } from '../types/common'

const LAYERS = ['raw', 'core', 'mart'] as const
const VALUE_STATES: readonly ValueState[] = ['present', 'null', 'emptyString', 'unknown', 'redacted', 'zero']

export const parseDataset: Parser<Dataset> = (raw, path) => {
  const r = rec(raw, path)
  return {
    datasetId: str(r.datasetId, `${path}.datasetId`),
    displayName: str(r.displayName, `${path}.displayName`),
    layer: oneOf(r.layer, `${path}.layer`, LAYERS),
    description: strOrNull(r.description, `${path}.description`),
    isProtected: bool(r.isProtected, `${path}.isProtected`),
    protectionReason: strOrNull(r.protectionReason, `${path}.protectionReason`),
    rowCountEstimate: intOrNull(r.rowCountEstimate, `${path}.rowCountEstimate`),
    recordOrderingRule: strOrNull(r.recordOrderingRule, `${path}.recordOrderingRule`),
    freshnessAsOf: strOrNull(r.freshnessAsOf, `${path}.freshnessAsOf`),
    allowlisted: bool(r.allowlisted, `${path}.allowlisted`),
  }
}

const parseField: Parser<DatasetField> = (raw, path) => {
  const r = rec(raw, path)
  return {
    fieldName: str(r.fieldName, `${path}.fieldName`),
    dataType: str(r.dataType, `${path}.dataType`),
    explanation: strOrNull(r.explanation, `${path}.explanation`),
    isRedacted: bool(r.isRedacted, `${path}.isRedacted`),
    nullable: bool(r.nullable, `${path}.nullable`),
  }
}

/**
 * A cell keeps its value state and its full value consistent (AC-DAT-08, AC-DAT-11):
 * - null and redacted cells carry no full value (a redacted value must never reach the client);
 * - an empty-string cell has the full value "" (distinct from null);
 * - present and zero cells carry the full value;
 * - when the server declares a length (UTF-16 code units), the full value must have exactly that length,
 *   otherwise the value was shortened and the response is rejected instead of shown as complete.
 */
export const parseCell: Parser<PreviewCell> = (raw, path) => {
  const r = rec(raw, path)
  const cell: PreviewCell = {
    valueState: oneOf(r.valueState, `${path}.valueState`, VALUE_STATES),
    display: str(r.display, `${path}.display`),
    fullValue: strOrNull(r.fullValue, `${path}.fullValue`),
    isJson: bool(r.isJson, `${path}.isJson`),
    length: intOrNull(r.length, `${path}.length`),
  }
  const { valueState, fullValue } = cell
  if ((valueState === 'null' || valueState === 'redacted') && fullValue !== null) {
    throw new Error(`Invalid response at ${path}.fullValue: must be null when the value state is ${valueState}`)
  }
  if (valueState === 'emptyString' && fullValue !== '') {
    throw new Error(`Invalid response at ${path}.fullValue: must be an empty string when the value state is emptyString`)
  }
  if ((valueState === 'present' || valueState === 'zero') && fullValue === null) {
    throw new Error(`Invalid response at ${path}.fullValue: required when the value state is ${valueState}`)
  }
  if (fullValue !== null && cell.length !== null && fullValue.length !== cell.length) {
    throw new Error(`Invalid response at ${path}.fullValue: length differs from the declared length (value may be truncated)`)
  }
  return cell
}

export const parseRow: Parser<PreviewRow> = (raw, path) => {
  if (!isRecord(raw)) throw new Error(`Invalid response at ${path}: expected object`)
  const out: PreviewRow = {}
  for (const [field, cell] of Object.entries(raw)) out[field] = parseCell(cell, `${path}.${field}`)
  return out
}

export function fetchCatalog(query: CatalogQuery, signal: AbortSignal): Promise<CatalogResponse> {
  return getJson(
    endpoints.data.catalog,
    { query: { text: query.text, layer: query.layer === 'all' ? null : query.layer }, signal },
    (raw) => {
      const envelope = parseListEnvelope(raw, parseDataset, echoMatching(query))
      // Allowlist guard (AC-DAT-09): a non-allowlisted dataset in the catalog is a contract breach. The response is
      // rejected as invalid instead of being filtered, so the breach is visible rather than silently hidden.
      const rogue = envelope.rows.findIndex((row) => !row.allowlisted)
      if (rogue >= 0) throw new Error(`Invalid response at $.rows[${rogue}].allowlisted: dataset is not allowlisted`)
      return envelope
    },
  )
}

export function fetchDataset(datasetId: string, signal: AbortSignal): Promise<DatasetResponse> {
  return getJson(endpoints.data.dataset(datasetId), { signal }, (raw) => {
    const envelope = parseItemEnvelope(raw, parseDataset, echoMatching({ datasetId }))
    // Only allowlisted datasets are ever shown, even if the server sent another one.
    if (envelope.item !== null && !envelope.item.allowlisted) {
      throw new Error('Invalid response at $.item.allowlisted: dataset is not allowlisted')
    }
    return envelope
  })
}

export function fetchSchema(datasetId: string, signal: AbortSignal): Promise<SchemaResponse> {
  return getJson(endpoints.data.schema(datasetId), { signal }, (raw) => parseListEnvelope(raw, parseField, echoMatching({ datasetId })))
}

export function fetchPreview(query: PreviewQuery, signal: AbortSignal): Promise<PreviewResponse> {
  return getJson(
    endpoints.data.preview(query.datasetId),
    { query: { page: query.page, pageSize: query.pageSize }, signal },
    (raw) => {
      const envelope = parseListEnvelope(raw, parseRow, echoMatching(query))
      const r = rec(raw, '$')
      return {
        ...envelope,
        fields: strArr(r.fields, '$.fields'),
        recordOrderingRule: strOrNull(r.recordOrderingRule, '$.recordOrderingRule'),
      }
    },
  )
}
