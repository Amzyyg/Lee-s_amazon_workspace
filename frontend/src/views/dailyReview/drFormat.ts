// Display helpers of the Daily Operating Review. Formatting only: unknown stays "—" (never 0), ratios are fractions,
// server text is shown as plain text, stable codes go through the en/zh-CN dictionaries with the code as fallback.
import { t, type MessageKey, type MessageParams } from '../../i18n'
import { enDailyReview } from '../../i18n/en.dailyReview'
import type { DrColumn, DrNodeState, DrTable, DrTableRow } from '../../types/dailyReview'
import { DASH, fmt, toNum } from '../diagnostics/diagnosticsFormat'

function isKey(key: string): key is MessageKey {
  return Object.prototype.hasOwnProperty.call(enDailyReview, key)
}

/** Dictionary text of a dynamic key, or the fallback (normally the stable code itself). */
export function drTx(key: string, fallback: string, params?: MessageParams): string {
  return isKey(key) ? t(key, params) : fallback
}

export const nodeStateText = (state: string): string => drTx(`dr.node.${state}`, state)
export const salesStateText = (state: string): string => drTx(`dr.sales.${state}`, state)
export const profitStateText = (state: string): string => drTx(`dr.profit.${state}`, state)
export const comparisonText = (state: string): string => drTx(`dr.cmp.${state}`, state)
export const lossStateText = (state: string): string => drTx(`dr.loss.${state}`, state)
export const laneText = (lane: string): string => drTx(`dr.lane.${lane}`, lane)
export const rowStateText = (state: string): string => drTx(`dr.row.${state}`, drTx(`dr.node.${state}`, state))
export const associationText = (value: string): string => drTx(`dr.assoc.${value}`, value)
export const coverageText = (value: string): string => drTx(`dr.cov.${value}`, value)
export const planStateText = (value: string): string => drTx(`dr.planstate.${value}`, value)

/**
 * Server enum codes that appear as plain-text CELLS of evidence tables, by column key. Only these columns are translated
 * (free text such as a search term is never touched); an unknown code stays as sent.
 */
const ENUM_CELL: ReadonlyArray<{ test: (key: string) => boolean; text: (value: string) => string }> = [
  { test: (key) => /^coverage(\d+)?$/.test(key), text: coverageText },
  { test: (key) => key === 'association', text: associationText },
  { test: (key) => key === 'searchApplicability', text: (value) => drTx(`dr.applic.${value}`, value) },
  { test: (key) => key === 'match', text: (value) => drTx(`dr.match.${value}`, value) },
]
export function enumCellText(columnKey: string, value: string): string {
  const rule = ENUM_CELL.find((entry) => entry.test(columnKey))
  return rule ? rule.text(value) : value
}

/** Visual tone of a node / row state (CSS modifier). Unknown codes stay neutral. */
export function stateTone(state: string): 'hit' | 'clear' | 'candidate' | 'insufficient' | 'na' | 'pending' | 'neutral' {
  switch (state as DrNodeState) {
    case 'triggered': return 'hit'
    case 'clear': return 'clear'
    case 'candidate': return 'candidate'
    case 'insufficient': return 'insufficient'
    case 'notApplicable': return 'na'
    case 'notLoaded': return 'pending'
    default: return 'neutral'
  }
}

export function comparisonTone(value: string, higherIsGood = true): 'good' | 'bad' | 'neutral' | 'muted' {
  if (value === 'unknown') return 'muted'
  if (value === 'equal') return 'neutral'
  if (value === 'higher') return higherIsGood ? 'good' : 'bad'
  if (value === 'lower') return higherIsGood ? 'bad' : 'good'
  return 'muted'
}

export const COMPARISON_ARROW: Record<string, string> = { higher: '▲', lower: '▼', equal: '=', unknown: '?' }

/** One value in its declared unit. Unknown units and non-numeric text are shown verbatim (plain text). */
export function fmtUnit(value: string | null | undefined, unit: string): string {
  if (value === null || value === undefined) return DASH
  switch (unit) {
    case 'money':
    case 'count':
    case 'ratio':
    case 'days':
      return toNum(value) === null ? value : fmt(value, unit)
    default:
      return value
  }
}

/** A table cell: numeric units by unit; plain-text units go through the enum dictionary of known enum columns. */
export function fmtCell(columnKey: string, value: string | null | undefined, unit: string): string {
  const text = fmtUnit(value, unit)
  return value === null || value === undefined || isNumericUnit(unit) ? text : enumCellText(columnKey, text)
}

export const isNumericUnit = (unit: string): boolean => unit === 'money' || unit === 'count' || unit === 'ratio' || unit === 'days'

/** Width (0..100 %) of a ratio-string bar; null when unknown. Values above 1 are clamped and flagged by the caller. */
export function ratioWidth(value: string | null | undefined): number | null {
  const n = toNum(value)
  if (n === null) return null
  return Math.max(0, Math.min(1, n)) * 100
}

/** Sort key of a decimal string (null last via undefined handling in the caller). */
export const sortNum = (value: string | null | undefined): number | null => toNum(value)

export function findColumn(table: DrTable | null | undefined, ...keys: string[]): DrColumn | null {
  if (!table) return null
  for (const key of keys) {
    const column = table.columns.find((candidate) => candidate.key === key)
    if (column) return column
  }
  return null
}

export function cell(row: DrTableRow, key: string): string | null {
  return Object.prototype.hasOwnProperty.call(row.values, key) ? row.values[key] ?? null : null
}

/** Columns of one unit (e.g. every ratio column gets an inline bar). */
export function columnsOfUnit(table: DrTable, unit: string): DrColumn[] {
  return table.columns.filter((column) => column.unit === unit)
}

export function idShort(value: string | null | undefined, max = 14): string {
  if (value === null || value === undefined || value === '') return DASH
  return value.length > max ? `${value.slice(0, max - 1)}…` : value
}

/** Tables that a purpose-specific panel renders (a node links to them instead of repeating them inline). */
export const PANEL_TABLES: readonly string[] = ['daily', 'price-matrix', 'reviews', 'ratings', 'budget', 'targets', 'target-daily', 'placements', 'campaign-search-terms', 'search-terms', 'cross-campaign']

/**
 * The campaign spend not matched by the listed target rows (backend key `campaign-remainder`, identity null). It is shown
 * as its own emphasised row: never a drill, never split, never assigned to a target.
 */
export function isRemainderRow(row: DrTableRow): boolean {
  return row.identity === null && (row.key === 'campaign-remainder' || /unallocated|remainder/i.test(row.key) || row.state === 'unallocated')
}

/** Associations that do NOT need a "shared with other ASINs" warning (`single` = backend campaign-term aggregate). */
export function isSharedAssociation(value: string | null | undefined): boolean {
  return value !== null && value !== undefined && value !== '' && value !== 'exclusive' && value !== 'single'
}

/** DOM id of one table of one reply (bundle keys contain JSON punctuation, so they are reduced to safe characters). */
export function tableAnchor(bundleKey: string, tableId: string): string {
  return `dr-t-${`${bundleKey}-${tableId}`.replace(/[^A-Za-z0-9_-]+/g, '-')}`
}

export { DASH, fmt, toNum }
