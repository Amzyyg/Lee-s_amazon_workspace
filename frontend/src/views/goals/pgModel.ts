// Pure deterministic view-model helpers for 目标管理 › 业绩管理 (Performance Management).
// Zero DOM, zero network, zero float arithmetic on displayed monetary values.
import type { ApiError } from '../../api/http'
import { isRecord } from '../../api/validate'
import { t, type MessageKey } from '../../i18n'
import {
  PG_UNASSIGNED_OPERATOR,
  type PgAuditRow,
  type PgConflictInfo,
  type PgContext,
  type PgListingRow,
  type PgOperatorRow,
  type PgPeriodMode,
  type PgPrevActual,
  type PgQuarter,
  type PgQuarterRoster,
  type PgQuarterSheet,
  type PgSheetRow,
  type PgSheetSaveBody,
  type PgSheetSaveCell,
  type PgSheetSaveRoster,
  type PgSheetSaveRow,
  type PgTargetState,
} from '../../types/performanceGoals'
import {
  addDecimals,
  compareDecimals,
  divideDecimals,
  formatPercent,
  parseWanTargetInput,
  subtractDecimals,
  yuanTargetToWanInput,
  type WanTargetParseResult,
} from './pgDecimal'

export const QUARTERS: readonly PgQuarter[] = [1, 2, 3, 4]
export const ALL_MONTHS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
export const MAX_OPERATOR_NAME_LENGTH = 80
export const MAX_NOTE_LENGTH = 500

const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/

// ---------------------------------------------------------------- period & quarter navigation
export function quarterOfMonth(month: number): PgQuarter {
  if (month <= 3) return 1
  if (month <= 6) return 2
  if (month <= 9) return 3
  return 4
}

export function monthsOfQuarter(quarter: PgQuarter): [number, number, number] {
  const start = (quarter - 1) * 3 + 1
  return [start, start + 1, start + 2]
}

/** In quarter-closing months (3, 6, 9, 12), default target entry to the upcoming quarter when within maxYear. */
export function defaultSheetQuarter(
  ctx: Pick<PgContext, 'defaultYear' | 'defaultQuarter' | 'defaultMonth' | 'minYear' | 'maxYear'>,
): { year: number; quarter: PgQuarter } {
  if (ctx.defaultMonth % 3 === 0) {
    const next = stepQuarter(ctx.defaultYear, ctx.defaultQuarter, 1, ctx.minYear, ctx.maxYear)
    if (next !== null) return next
  }
  return { year: ctx.defaultYear, quarter: ctx.defaultQuarter }
}

export function stepQuarter(
  year: number,
  quarter: PgQuarter,
  delta: -1 | 1,
  minYear: number,
  maxYear: number,
): { year: number; quarter: PgQuarter } | null {
  let nextYear = year
  let nextQuarter = quarter + delta
  if (nextQuarter < 1) {
    nextYear -= 1
    nextQuarter = 4
  } else if (nextQuarter > 4) {
    nextYear += 1
    nextQuarter = 1
  }
  if (nextYear < minYear || nextYear > maxYear) return null
  return { year: nextYear, quarter: nextQuarter as PgQuarter }
}

export function stepPeriod(
  state: { mode: PgPeriodMode; year: number; quarter: PgQuarter; month: number },
  delta: -1 | 1,
  minYear: number,
  maxYear: number,
): { year: number; quarter: PgQuarter; month: number } | null {
  if (state.mode === 'year') {
    const nextYear = state.year + delta
    if (nextYear < minYear || nextYear > maxYear) return null
    return { year: nextYear, quarter: state.quarter, month: state.month }
  }
  if (state.mode === 'quarter') {
    const stepped = stepQuarter(state.year, state.quarter, delta, minYear, maxYear)
    if (!stepped) return null
    return { year: stepped.year, quarter: stepped.quarter, month: monthsOfQuarter(stepped.quarter)[0] }
  }
  let nextYear = state.year
  let nextMonth = state.month + delta
  if (nextMonth < 1) {
    nextYear -= 1
    nextMonth = 12
  } else if (nextMonth > 12) {
    nextYear += 1
    nextMonth = 1
  }
  if (nextYear < minYear || nextYear > maxYear) return null
  return { year: nextYear, quarter: quarterOfMonth(nextMonth), month: nextMonth }
}

export function yearOptions(
  ctx: Pick<PgContext, 'defaultYear' | 'minYear' | 'maxYear' | 'availableYears'>,
  selectedYear?: number,
): number[] {
  const set = new Set<number>([ctx.defaultYear - 1, ctx.defaultYear, ctx.defaultYear + 1, ...ctx.availableYears])
  if (selectedYear !== undefined) set.add(selectedYear)
  return [...set].filter((y) => y >= ctx.minYear && y <= ctx.maxYear).sort((a, b) => b - a)
}

// ---------------------------------------------------------------- operator name validation (+ 新增人员)
export type NewOperatorErrorCode = 'empty' | 'tooLong' | 'control' | 'reserved' | 'duplicate'

export type NewOperatorValidation =
  | { ok: true; operator: string }
  | { ok: false; reason: NewOperatorErrorCode; normalized: string }

/** Backend trims ONLY ASCII space `' '` (`Trim(' ')`); Unicode spaces like `\u00A0` stay distinct. */
export function normalizeNewOperatorName(raw: string): string {
  return raw.replace(/^ +| +$/g, '')
}

export function validateNewOperatorName(raw: string, existingOperators: readonly string[]): NewOperatorValidation {
  const operator = normalizeNewOperatorName(raw)
  if (operator.length === 0) return { ok: false, reason: 'empty', normalized: operator }
  if (operator.length > MAX_OPERATOR_NAME_LENGTH) return { ok: false, reason: 'tooLong', normalized: operator }
  if (CONTROL_CHARS.test(operator)) return { ok: false, reason: 'control', normalized: operator }
  if (operator === PG_UNASSIGNED_OPERATOR) return { ok: false, reason: 'reserved', normalized: operator }
  if (existingOperators.includes(operator)) return { ok: false, reason: 'duplicate', normalized: operator }
  return { ok: true, operator }
}

// ---------------------------------------------------------------- quarter sheet drafts & Excel TSV paste
export type SheetField = 'sales' | 'profit'

export interface SheetColSpec {
  colIndex: number
  month: number
  field: SheetField
}

export interface SheetCellDraft {
  month: number
  baseSales: string | null
  baseProfit: string | null
  baseConflicted: boolean
  salesInput: string
  profitInput: string
}

export interface SheetRowDraft {
  operator: string
  personId: string | null
  planRevision: string
  listingCount: number
  prevActual: PgPrevActual
  isNew: boolean
  removed?: boolean
  cells: SheetCellDraft[]
}

export function sheetColumns(months: readonly number[]): SheetColSpec[] {
  const out: SheetColSpec[] = []
  months.forEach((month, idx) => {
    out.push({ colIndex: idx * 2, month, field: 'sales' })
    out.push({ colIndex: idx * 2 + 1, month, field: 'profit' })
  })
  return out
}

function sheetRowToDraft(row: PgSheetRow, months: readonly number[]): SheetRowDraft {
  return {
    operator: row.operator,
    personId: row.personId,
    planRevision: row.planRevision,
    listingCount: row.listingCount,
    prevActual: row.prevActual,
    isNew: false,
    removed: false,
    cells: months.map((month) => {
      const cell = row.months.find((c) => c.month === month)
      const baseSales = cell?.salesTarget ?? null
      const baseProfit = cell?.profitTarget ?? null
      return {
        month,
        baseSales,
        baseProfit,
        baseConflicted: cell?.conflicted ?? false,
        salesInput: yuanTargetToWanInput(baseSales),
        profitInput: yuanTargetToWanInput(baseProfit),
      }
    }),
  }
}

export function indexSheetRows(
  sheet: Partial<Pick<PgQuarterSheet, 'rows' | 'availableRows'>>,
): Map<string, PgSheetRow> {
  const index = new Map<string, PgSheetRow>()
  for (const row of sheet.rows ?? []) {
    if (!index.has(row.operator)) index.set(row.operator, row)
  }
  for (const row of sheet.availableRows ?? []) {
    if (!index.has(row.operator)) index.set(row.operator, row)
  }
  return index
}

export function createSheetDrafts(sheet: PgQuarterSheet): SheetRowDraft[] {
  return sheet.rows.map((row) => sheetRowToDraft(row, sheet.months))
}

export function createNewOperatorDraft(
  operator: string,
  sheet: Pick<PgQuarterSheet, 'prevYear' | 'prevQuarter' | 'months'> &
    Partial<Pick<PgQuarterSheet, 'rows' | 'availableRows'>>,
  indexedRows?: ReadonlyMap<string, PgSheetRow>,
): SheetRowDraft {
  const existing = (indexedRows ?? indexSheetRows(sheet)).get(operator)
  if (existing) {
    return sheetRowToDraft(existing, sheet.months)
  }
  return {
    operator,
    personId: null,
    planRevision: '0',
    listingCount: 0,
    prevActual: {
      year: sheet.prevYear,
      quarter: sheet.prevQuarter,
      sales: null,
      profit: null,
      knownSales: null,
      knownProfit: null,
      netProfitRate: null,
      actualState: 'unknown',
    },
    isNew: true,
    removed: false,
    cells: sheet.months.map((month) => ({
      month,
      baseSales: null,
      baseProfit: null,
      baseConflicted: false,
      salesInput: '',
      profitInput: '',
    })),
  }
}

/** Strips `,`, leading `¥`/`￥`, trailing `万`/`w`/`W` and surrounding whitespace from one pasted cell. */
export function cleanPastedWanCell(raw: string): string {
  let s = raw.trim()
  if (s === '') return ''
  s = s.replace(/^([+-]?)\s*[¥￥]\s*/, '$1')
  s = s.replace(/\s*[万wW]$/, '')
  s = s.replace(/,/g, '').trim()
  return s
}

/** Parses clipboard TSV text (from Excel / Numbers / Google Sheets) into a 2D array of cleaned cell strings. */
export function parseExcelTsvPaste(text: string): string[][] {
  if (text === '') return []
  const lines = text.split(/\r?\n/)
  if (lines.length > 1 && lines[lines.length - 1] === '') {
    lines.pop()
  }
  return lines.map((line) => line.split('\t').map(cleanPastedWanCell))
}

export interface SheetPasteResult {
  appliedCells: number
  suspectCells: number
  overflowRows: number
  overflowCols: number
  matrix: string[][]
}

export function applySheetPaste(
  rows: SheetRowDraft[],
  months: readonly number[],
  startRowIndex: number,
  startColIndex: number,
  text: string,
): SheetPasteResult {
  const matrix = parseExcelTsvPaste(text)
  const cols = sheetColumns(months)
  const visibleRows = rows.filter((r) => !r.removed)
  let appliedCells = 0
  let suspectCells = 0
  let overflowRows = 0
  let overflowCols = 0

  for (let rOffset = 0; rOffset < matrix.length; rOffset += 1) {
    const targetRow = startRowIndex + rOffset
    const line = matrix[rOffset]!
    const rowExtraCols = Math.max(0, startColIndex + line.length - cols.length)
    if (rowExtraCols > overflowCols) overflowCols = rowExtraCols
    if (targetRow < 0 || targetRow >= visibleRows.length) {
      overflowRows += 1
      continue
    }
    const row = visibleRows[targetRow]!
    for (let cOffset = 0; cOffset < line.length; cOffset += 1) {
      const targetCol = startColIndex + cOffset
      if (targetCol < 0 || targetCol >= cols.length) continue
      const spec = cols[targetCol]!
      const cell = row.cells.find((c) => c.month === spec.month)
      if (!cell) continue
      const cleaned = line[cOffset]!
      const parsed = parseWanTargetInput(cleaned)
      const valueToSet = parsed.valid ? parsed.normalized : cleaned
      if (spec.field === 'sales') cell.salesInput = valueToSet
      else cell.profitInput = valueToSet
      appliedCells += 1
      if (parsed.suspectYuan) suspectCells += 1
    }
  }

  return { appliedCells, suspectCells, overflowRows, overflowCols, matrix }
}

// ---------------------------------------------------------------- live sheet math & save payload
export interface EvaluatedSheetCell {
  month: number
  sales: WanTargetParseResult
  profit: WanTargetParseResult
  salesDirty: boolean
  profitDirty: boolean
  dirty: boolean
  invalid: boolean
  conflicted: boolean
  suspect: boolean
  marginRate: string | null
}

export interface SheetRowSummary {
  cells: EvaluatedSheetCell[]
  salesSum: string | null
  salesState: PgTargetState
  profitSum: string | null
  profitState: PgTargetState
  marginRate: string | null
  vsPrevSalesRate: string | null
  dirtyCells: number
  invalidCells: number
  conflictCells: number
  suspectCells: number
  rowDirty: boolean
}

export interface SheetMonthTeamSummary {
  month: number
  salesSum: string | null
  salesState: PgTargetState
  profitSum: string | null
  profitState: PgTargetState
  marginRate: string | null
}

export interface SheetTeamSummary {
  months: SheetMonthTeamSummary[]
  prevSalesSum: string | null
  prevProfitSum: string | null
  prevMarginRate: string | null
  prevListingsSum: number
  salesSum: string | null
  salesState: PgTargetState
  profitSum: string | null
  profitState: PgTargetState
  marginRate: string | null
  vsPrevSalesRate: string | null
  dirtyRows: number
  dirtyCells: number
  rosterAdded: number
  rosterRemoved: number
  rosterChanges: number
  hasPendingChanges: boolean
  invalidCells: number
  conflictCells: number
  suspectCells: number
  canSave: boolean
}

export function cellMarginRate(salesYuan: string | null, profitYuan: string | null): string | null {
  if (salesYuan === null || profitYuan === null) return null
  if (compareDecimals(salesYuan, '0') <= 0) return null
  return divideDecimals(profitYuan, salesYuan, 6)
}

export function vsPreviousRate(planYuan: string | null, prevYuan: string | null): string | null {
  if (planYuan === null || prevYuan === null) return null
  if (compareDecimals(prevYuan, '0') <= 0) return null
  const delta = subtractDecimals(planYuan, prevYuan)
  return divideDecimals(delta, prevYuan, 6)
}

export function formatSignedPercent(rate: string | null, empty = '—'): string {
  if (rate === null) return empty
  const formatted = formatPercent(rate, empty)
  if (formatted === empty || formatted.startsWith('-') || formatted === '0.00%') return formatted
  return `+${formatted}`
}

export function evaluateCellDraft(cell: SheetCellDraft): EvaluatedSheetCell {
  const sales = parseWanTargetInput(cell.salesInput)
  const profit = parseWanTargetInput(cell.profitInput)
  const salesDirty = !sales.valid || sales.yuan !== cell.baseSales
  const profitDirty = !profit.valid || profit.yuan !== cell.baseProfit
  const dirty = salesDirty || profitDirty
  const invalid = !sales.valid || !profit.valid
  const suspect = sales.suspectYuan || profit.suspectYuan
  const effectiveSales = sales.valid ? sales.yuan : cell.baseSales
  const effectiveProfit = profit.valid ? profit.yuan : cell.baseProfit
  return {
    month: cell.month,
    sales,
    profit,
    salesDirty,
    profitDirty,
    dirty,
    invalid,
    conflicted: cell.baseConflicted,
    suspect,
    marginRate: cellMarginRate(effectiveSales, effectiveProfit),
  }
}

function aggregateTargets(
  values: ReadonlyArray<string | null>,
  hasConflict: boolean,
): { sum: string | null; state: PgTargetState } {
  const filled = values.filter((v): v is string => v !== null)
  if (hasConflict) {
    return { sum: filled.length > 0 ? addDecimals(filled) : null, state: 'conflict' }
  }
  if (filled.length === 0) {
    return { sum: null, state: 'unset' }
  }
  if (filled.length < values.length) {
    return { sum: addDecimals(filled), state: 'partial' }
  }
  return { sum: addDecimals(filled), state: 'complete' }
}

export function computeSheetRowSummary(row: SheetRowDraft): SheetRowSummary {
  const cells = row.cells.map(evaluateCellDraft)
  const salesValues = cells.map((c) => (c.sales.valid ? c.sales.yuan : null))
  const profitValues = cells.map((c) => (c.profit.valid ? c.profit.yuan : null))
  const hasConflict = cells.some((c) => c.conflicted)
  const salesAgg = aggregateTargets(salesValues, hasConflict)
  const profitAgg = aggregateTargets(profitValues, hasConflict)

  let dirtyCells = 0
  let invalidCells = 0
  let conflictCells = 0
  let suspectCells = 0
  for (const c of cells) {
    if (c.salesDirty) dirtyCells += 1
    if (c.profitDirty) dirtyCells += 1
    if (!c.sales.valid) invalidCells += 1
    if (!c.profit.valid) invalidCells += 1
    if (c.conflicted) conflictCells += 1
    if (c.sales.suspectYuan) suspectCells += 1
    if (c.profit.suspectYuan) suspectCells += 1
  }

  return {
    cells,
    salesSum: salesAgg.sum,
    salesState: salesAgg.state,
    profitSum: profitAgg.sum,
    profitState: profitAgg.state,
    marginRate: cellMarginRate(salesAgg.sum, profitAgg.sum),
    vsPrevSalesRate: vsPreviousRate(salesAgg.sum, row.prevActual.sales),
    dirtyCells,
    invalidCells,
    conflictCells,
    suspectCells,
    rowDirty: dirtyCells > 0,
  }
}

function compareOrdinal(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

export function computeRosterDiff(
  rows: readonly SheetRowDraft[],
  roster: PgQuarterRoster,
): PgSheetSaveRoster {
  const baselineActive = new Set(roster.active.map((entry) => entry.operator))
  const currentActive = new Set(rows.filter((r) => !r.removed).map((r) => r.operator))
  const add = [...currentActive].filter((op) => !baselineActive.has(op)).sort(compareOrdinal)
  const remove = [...baselineActive].filter((op) => !currentActive.has(op)).sort(compareOrdinal)
  return {
    rosterRevision: roster.rosterRevision,
    add,
    remove,
  }
}

export function computeSheetTeamSummary(
  rows: readonly SheetRowDraft[],
  months: readonly number[],
  roster?: PgQuarterRoster | null,
): SheetTeamSummary {
  const visibleRows = rows.filter((r) => !r.removed)
  const visibleSummaries = visibleRows.map(computeSheetRowSummary)

  const monthSummaries: SheetMonthTeamSummary[] = months.map((month, mIdx) => {
    const salesVals = visibleSummaries.map((rs) => {
      const c = rs.cells[mIdx]
      return c && c.sales.valid ? c.sales.yuan : null
    })
    const profitVals = visibleSummaries.map((rs) => {
      const c = rs.cells[mIdx]
      return c && c.profit.valid ? c.profit.yuan : null
    })
    const conflicted = visibleSummaries.some((rs) => rs.cells[mIdx]?.conflicted === true)
    const sAgg = visibleRows.length === 0 ? { sum: null, state: 'unset' as const } : aggregateTargets(salesVals, conflicted)
    const pAgg = visibleRows.length === 0 ? { sum: null, state: 'unset' as const } : aggregateTargets(profitVals, conflicted)
    return {
      month,
      salesSum: sAgg.sum,
      salesState: sAgg.state,
      profitSum: pAgg.sum,
      profitState: pAgg.state,
      marginRate: cellMarginRate(sAgg.sum, pAgg.sum),
    }
  })

  const prevSalesKnown = visibleRows.map((r) => r.prevActual.sales).filter((v): v is string => v !== null)
  const prevProfitKnown = visibleRows.map((r) => r.prevActual.profit).filter((v): v is string => v !== null)
  const prevSalesSum = prevSalesKnown.length > 0 ? addDecimals(prevSalesKnown) : null
  const prevProfitSum = prevProfitKnown.length > 0 ? addDecimals(prevProfitKnown) : null
  const prevListingsSum = visibleRows.reduce((sum, r) => sum + r.listingCount, 0)

  const quarterConflict = monthSummaries.some((m) => m.salesState === 'conflict' || m.profitState === 'conflict')
  const qSalesVals = monthSummaries.map((m) => m.salesSum)
  const qProfitVals = monthSummaries.map((m) => m.profitSum)
  const qSalesAgg = aggregateTargets(qSalesVals, quarterConflict)
  const qProfitAgg = aggregateTargets(qProfitVals, quarterConflict)
  const salesPartial =
    qSalesAgg.state === 'complete' && monthSummaries.some((m) => m.salesState === 'partial') ? 'partial' : qSalesAgg.state
  const profitPartial =
    qProfitAgg.state === 'complete' && monthSummaries.some((m) => m.profitState === 'partial') ? 'partial' : qProfitAgg.state

  const baselineActive = roster ? new Set(roster.active.map((entry) => entry.operator)) : null
  const submittableSummaries = baselineActive
    ? rows.filter((r) => !r.removed || baselineActive.has(r.operator)).map(computeSheetRowSummary)
    : visibleSummaries

  let dirtyRows = 0
  let dirtyCells = 0
  let invalidCells = 0
  for (const rs of submittableSummaries) {
    if (rs.rowDirty) dirtyRows += 1
    dirtyCells += rs.dirtyCells
    invalidCells += rs.invalidCells
  }

  let conflictCells = 0
  let suspectCells = 0
  for (const rs of visibleSummaries) {
    conflictCells += rs.conflictCells
    suspectCells += rs.suspectCells
  }

  const rosterDiff = roster ? computeRosterDiff(rows, roster) : null
  const rosterAdded = rosterDiff ? rosterDiff.add.length : 0
  const rosterRemoved = rosterDiff ? rosterDiff.remove.length : 0
  const rosterChanges = rosterAdded + rosterRemoved
  const hasPendingChanges = dirtyRows > 0 || rosterChanges > 0

  return {
    months: monthSummaries,
    prevSalesSum,
    prevProfitSum,
    prevMarginRate: cellMarginRate(prevSalesSum, prevProfitSum),
    prevListingsSum,
    salesSum: qSalesAgg.sum,
    salesState: salesPartial,
    profitSum: qProfitAgg.sum,
    profitState: profitPartial,
    marginRate: cellMarginRate(qSalesAgg.sum, qProfitAgg.sum),
    vsPrevSalesRate: vsPreviousRate(qSalesAgg.sum, prevSalesSum),
    dirtyRows,
    dirtyCells,
    rosterAdded,
    rosterRemoved,
    rosterChanges,
    hasPendingChanges,
    invalidCells,
    conflictCells,
    suspectCells,
    canSave: hasPendingChanges && invalidCells === 0,
  }
}

/**
 * Builds the strict `PUT /api/performance-goals/quarter-sheet/{year}/{quarter}` payload:
 * - Includes ONLY dirty submittable rows (active in baseline or active in submitted result).
 * - Sends ONLY dirty cells within each dirty row, with explicit `salesTarget` & `profitTarget` (`string | null`).
 * - Preserves `row.operator` verbatim and uses its real `planRevision` (`"0"` for genuinely new names).
 * - When `roster` is supplied, always includes the versioned `{ rosterRevision, add, remove }` delta.
 */
export function buildQuarterSheetSaveBody(
  rows: readonly SheetRowDraft[],
  note: string,
  roster?: PgQuarterRoster | null,
): PgSheetSaveBody {
  const trimmedNote = note.trim()
  const baselineActive = roster ? new Set(roster.active.map((entry) => entry.operator)) : null
  const submittableRows = baselineActive
    ? rows.filter((r) => !r.removed || baselineActive.has(r.operator))
    : rows.filter((r) => !r.removed)
  const outRows: PgSheetSaveRow[] = []

  for (const row of submittableRows) {
    const months: PgSheetSaveCell[] = []
    for (const cell of row.cells) {
      const ev = evaluateCellDraft(cell)
      if (ev.invalid) {
        throw new Error(`Cannot build save payload with invalid cell (${row.operator} M${cell.month})`)
      }
      if (!ev.dirty) continue
      months.push({
        month: cell.month,
        salesTarget: ev.sales.yuan,
        profitTarget: ev.profit.yuan,
      })
    }
    if (months.length === 0) continue
    outRows.push({
      operator: row.operator,
      planRevision: row.planRevision,
      months,
    })
  }

  const body: PgSheetSaveBody = {
    note: trimmedNote === '' ? null : trimmedNote,
    rows: outRows,
  }
  if (roster) {
    body.roster = computeRosterDiff(rows, roster)
  }
  return body
}

// ---------------------------------------------------------------- dashboard leaderboard & listing sorting
export type SortDir = 'asc' | 'desc'

export type LeaderboardSortKey =
  | 'salesActual'
  | 'salesTarget'
  | 'salesCompletion'
  | 'salesGap'
  | 'profitActual'
  | 'profitTarget'
  | 'profitCompletion'
  | 'margin'
  | 'listings'

export interface SortState<K extends string> {
  key: K
  dir: SortDir
}

export function nextSortState<K extends string>(current: SortState<K>, key: K): SortState<K> {
  if (current.key === key) {
    return { key, dir: current.dir === 'desc' ? 'asc' : 'desc' }
  }
  return { key, dir: 'desc' }
}

export function splitOverviewOperators(operators: readonly PgOperatorRow[]): {
  regular: PgOperatorRow[]
  unassigned: PgOperatorRow | null
} {
  const regular: PgOperatorRow[] = []
  let unassigned: PgOperatorRow | null = null
  for (const row of operators) {
    if (row.isUnassigned || row.operator === PG_UNASSIGNED_OPERATOR) {
      unassigned = row
    } else {
      regular.push(row)
    }
  }
  return { regular, unassigned }
}

function compareNullableDecimal(a: string | null, b: string | null, dir: SortDir): number {
  if (a === null && b === null) return 0
  if (a === null) return 1
  if (b === null) return -1
  const cmp = compareDecimals(a, b)
  if (Number.isNaN(cmp) || cmp === 0) return 0
  return dir === 'desc' ? -cmp : cmp
}

function compareNullableInt(a: number | null, b: number | null, dir: SortDir): number {
  if (a === null && b === null) return 0
  if (a === null) return 1
  if (b === null) return -1
  const cmp = a === b ? 0 : a > b ? 1 : -1
  return dir === 'desc' ? -cmp : cmp
}

export function leaderboardSalesGap(row: PgOperatorRow): string | null {
  const sales = row.totals.sales
  if (sales.targetState !== 'complete' || sales.actualState !== 'complete') return null
  if (sales.target === null || sales.actual === null) return null
  return subtractDecimals(sales.actual, sales.target)
}

function leaderboardDecimal(row: PgOperatorRow, key: Exclude<LeaderboardSortKey, 'listings'>): string | null {
  switch (key) {
    case 'salesActual':
      return row.totals.sales.actual
    case 'salesTarget':
      return row.totals.sales.target
    case 'salesCompletion':
      return row.totals.sales.completionRate
    case 'salesGap':
      return leaderboardSalesGap(row)
    case 'profitActual':
      return row.totals.profit.actual
    case 'profitTarget':
      return row.totals.profit.target
    case 'profitCompletion':
      return row.totals.profit.completionRate
    case 'margin':
      return row.totals.netProfitRate
  }
}

export function sortLeaderboardRows(
  rows: readonly PgOperatorRow[],
  sort: SortState<LeaderboardSortKey>,
): PgOperatorRow[] {
  return [...rows].sort((a, b) => {
    const primary =
      sort.key === 'listings'
        ? compareNullableInt(a.listingCount, b.listingCount, sort.dir)
        : compareNullableDecimal(leaderboardDecimal(a, sort.key), leaderboardDecimal(b, sort.key), sort.dir)
    if (primary !== 0) return primary
    return a.operator < b.operator ? -1 : a.operator > b.operator ? 1 : 0
  })
}

export type ListingSortKey = 'sales' | 'profit' | 'margin' | 'units'

export function filterAndSortListings(
  rows: readonly PgListingRow[],
  keyword: string,
  sort: SortState<ListingSortKey>,
): PgListingRow[] {
  const q = keyword.trim().toLowerCase()
  const filtered =
    q === ''
      ? [...rows]
      : rows.filter((r) => {
          const hay = [r.asin, r.sku, r.title, r.storeName, r.sourceAccount, r.site, r.listingId]
            .filter((x): x is string => x !== null && x !== '')
            .join(' ')
            .toLowerCase()
          return hay.includes(q)
        })

  return filtered.sort((a, b) => {
    let primary = 0
    if (sort.key === 'units') {
      primary = compareNullableInt(a.units, b.units, sort.dir)
    } else if (sort.key === 'sales') {
      primary = compareNullableDecimal(a.sales ?? a.knownSales, b.sales ?? b.knownSales, sort.dir)
    } else if (sort.key === 'profit') {
      primary = compareNullableDecimal(a.profit ?? a.knownProfit, b.profit ?? b.knownProfit, sort.dir)
    } else {
      primary = compareNullableDecimal(a.netProfitRate, b.netProfitRate, sort.dir)
    }
    if (primary !== 0) return primary
    const ka = `${a.sourceAccount}|${a.listingId ?? ''}|${a.sku ?? ''}|${a.asin ?? ''}`
    const kb = `${b.sourceAccount}|${b.listingId ?? ''}|${b.sku ?? ''}|${b.asin ?? ''}`
    return ka < kb ? -1 : ka > kb ? 1 : 0
  })
}

// ---------------------------------------------------------------- audit decoding & timeline grouping
export interface AuditMonthCell {
  sales: string | null
  profit: string | null
}

export interface AuditTargetRow {
  month: number
  before: AuditMonthCell | null
  after: AuditMonthCell | null
}

export interface AuditClaim {
  mappingId: string
  sourceAccount: string
  ownerName: string
  fromMonth: string
  toMonth: string | null
}

export type AuditDetail =
  | { kind: 'targets'; rows: AuditTargetRow[] }
  | { kind: 'roster'; before: number[] | null; after: number[] | null; added: number[]; removed: number[] }
  | {
      kind: 'quarterRoster'
      quarter: number | null
      operator: string | null
      beforeStatus: string | null
      afterStatus: string | null
      entries: Array<[string, string]>
    }
  | { kind: 'claims'; before: AuditClaim[]; after: AuditClaim[] }
  | { kind: 'person'; before: { displayName: string | null; state: string | null } | null; after: { displayName: string | null; state: string | null } | null }
  | { kind: 'transfer'; transferId: string | null; fromMonth: string | null; throughMonth: string | null; cells: Array<{ month: number; sales: string | null; profit: string | null }>; before: AuditTargetRow[] }
  | { kind: 'raw'; entries: Array<[string, string]> }

function auditAmount(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value.toFixed(2) : null
  if (typeof value === 'string') return /^-?\d+(\.\d+)?$/.test(value) ? value : null
  return null
}

function auditInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null
}

function readTargetMap(snapshot: unknown): Map<number, AuditMonthCell | null> | null {
  if (!isRecord(snapshot)) return null
  const out = new Map<number, AuditMonthCell | null>()

  // New quarter-sheet shape: `cells: [{ month, cell: { SalesTarget, ProfitTarget } | null }]`
  // or `cells: [{ Month, SalesTarget, ProfitTarget }]`
  if (Array.isArray(snapshot.cells)) {
    for (const item of snapshot.cells) {
      if (!isRecord(item)) continue
      const m = auditInt(item.month ?? item.Month)
      if (m === null) continue
      if ('cell' in item) {
        const inner = item.cell
        if (inner === null || inner === undefined) {
          out.set(m, null)
        } else if (isRecord(inner)) {
          const sales = auditAmount(inner.salesTarget ?? inner.SalesTarget)
          const profit = auditAmount(inner.profitTarget ?? inner.ProfitTarget)
          out.set(m, sales === null && profit === null ? null : { sales, profit })
        }
      } else {
        const sales = auditAmount(item.salesTarget ?? item.SalesTarget)
        const profit = auditAmount(item.profitTarget ?? item.ProfitTarget)
        out.set(m, sales === null && profit === null ? null : { sales, profit })
      }
    }
    return out
  }

  // Legacy shape: `months: [{ month, salesTarget, profitTarget }]`
  if (Array.isArray(snapshot.months) && snapshot.months.every((x) => isRecord(x))) {
    for (const item of snapshot.months) {
      if (!isRecord(item)) continue
      const m = auditInt(item.month ?? item.Month)
      if (m === null) continue
      const sales = auditAmount(item.salesTarget ?? item.SalesTarget)
      const profit = auditAmount(item.profitTarget ?? item.ProfitTarget)
      out.set(m, sales === null && profit === null ? null : { sales, profit })
    }
    return out
  }

  return null
}

function readIntArray(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null
  const nums = value.map(auditInt)
  if (nums.some((n) => n === null)) return null
  return (nums as number[]).slice().sort((a, b) => a - b)
}

function readClaims(snapshot: unknown): AuditClaim[] | null {
  const list = isRecord(snapshot) && Array.isArray(snapshot.claims) ? snapshot.claims : Array.isArray(snapshot) ? snapshot : null
  if (!list) return null
  const out: AuditClaim[] = []
  for (const item of list) {
    if (!isRecord(item)) continue
    const sourceAccount = typeof item.sourceAccount === 'string' ? item.sourceAccount : typeof item.SourceAccount === 'string' ? item.SourceAccount : null
    const ownerName = typeof item.ownerName === 'string' ? item.ownerName : typeof item.OwnerName === 'string' ? item.OwnerName : null
    const fromMonth = typeof item.fromMonth === 'string' ? item.fromMonth : typeof item.FromMonth === 'string' ? item.FromMonth : null
    if (!sourceAccount || !ownerName || !fromMonth) continue
    out.push({
      mappingId: String(item.mappingId ?? item.MappingId ?? `${sourceAccount}:${ownerName}:${fromMonth}`),
      sourceAccount,
      ownerName,
      fromMonth,
      toMonth: typeof item.toMonth === 'string' ? item.toMonth : typeof item.ToMonth === 'string' ? item.ToMonth : null,
    })
  }
  return out
}

export function describeAudit(action: string, before: unknown, after: unknown): AuditDetail {
  if (action === 'targetsSaved') {
    const bMap = readTargetMap(before)
    const aMap = readTargetMap(after)
    if (bMap || aMap) {
      const monthSet = new Set<number>([...(bMap?.keys() ?? []), ...(aMap?.keys() ?? [])])
      const rows: AuditTargetRow[] = [...monthSet]
        .sort((a, b) => a - b)
        .map((month) => ({
          month,
          before: bMap?.get(month) ?? null,
          after: aMap?.get(month) ?? null,
        }))
      if (rows.length > 0) return { kind: 'targets', rows }
    }
  }

  if (
    action === 'quarterRosterAdded' ||
    action === 'quarterRosterRemoved' ||
    action === 'quarterRosterRestored'
  ) {
    const pick = (
      v: unknown,
    ): { quarter: number | null; operator: string | null; status: string | null } | null => {
      if (!isRecord(v)) return null
      const quarter = auditInt(v.quarter ?? v.Quarter)
      const operator =
        typeof v.operator === 'string' ? v.operator : typeof v.Operator === 'string' ? v.Operator : null
      const status = typeof v.status === 'string' ? v.status : typeof v.Status === 'string' ? v.Status : null
      if (quarter === null && operator === null && status === null) return null
      return { quarter, operator, status }
    }
    const b = pick(before)
    const a = pick(after)
    if (b || a) {
      const quarter = a?.quarter ?? b?.quarter ?? null
      const operator = a?.operator ?? b?.operator ?? null
      const beforeStatus = b?.status ?? null
      const afterStatus = a?.status ?? null
      const entries: Array<[string, string]> = []
      if (quarter !== null) entries.push([t('pg.quarter'), `Q${quarter}`])
      if (beforeStatus !== null || afterStatus !== null) {
        const statusLabel = (s: string | null): string => {
          if (s === 'active') return t('pg.audit.status.active')
          if (s === 'removed') return t('pg.audit.status.removed')
          if (s === 'outside') return t('pg.audit.status.outside')
          return s ?? '—'
        }
        entries.push([operator ?? t('pg.operator'), `${statusLabel(beforeStatus)} → ${statusLabel(afterStatus)}`])
      }
      return { kind: 'quarterRoster', quarter, operator, beforeStatus, afterStatus, entries }
    }
  }

  if (action === 'rosterChanged') {
    const b = isRecord(before) ? readIntArray(before.months ?? before.Months) : readIntArray(before)
    const a = isRecord(after) ? readIntArray(after.months ?? after.Months) : readIntArray(after)
    if (b !== null || a !== null) {
      const bSet = new Set(b ?? [])
      const aSet = new Set(a ?? [])
      return {
        kind: 'roster',
        before: b,
        after: a,
        added: [...aSet].filter((m) => !bSet.has(m)),
        removed: [...bSet].filter((m) => !aSet.has(m)),
      }
    }
  }

  if (action === 'sourceIdentityAdded' || action === 'sourceIdentityEnded') {
    const b = readClaims(before) ?? []
    const a = readClaims(after) ?? []
    if (b.length > 0 || a.length > 0) return { kind: 'claims', before: b, after: a }
  }

  if (action === 'personCreated' || action === 'personUpdated') {
    const pick = (v: unknown): { displayName: string | null; state: string | null } | null => {
      if (!isRecord(v)) return null
      return {
        displayName: typeof v.displayName === 'string' ? v.displayName : typeof v.DisplayName === 'string' ? v.DisplayName : null,
        state: typeof v.state === 'string' ? v.state : typeof v.State === 'string' ? v.State : null,
      }
    }
    const b = pick(before)
    const a = pick(after)
    if (b || a) return { kind: 'person', before: b, after: a }
  }

  if (action === 'transferOut' || action === 'transferIn') {
    const aRec = isRecord(after) ? after : null
    const bMap = readTargetMap(before)
    if (aRec) {
      const rawCells = Array.isArray(aRec.cells) ? aRec.cells : []
      const cells: Array<{ month: number; sales: string | null; profit: string | null }> = []
      for (const c of rawCells) {
        if (!isRecord(c)) continue
        const m = auditInt(c.month ?? c.Month)
        if (m === null) continue
        cells.push({
          month: m,
          sales: auditAmount(c.salesTarget ?? c.SalesTarget),
          profit: auditAmount(c.profitTarget ?? c.ProfitTarget),
        })
      }
      const beforeRows: AuditTargetRow[] = [...(bMap?.entries() ?? [])].map(([month, cell]) => ({
        month,
        before: cell,
        after: null,
      }))
      return {
        kind: 'transfer',
        transferId: typeof aRec.transferId === 'string' ? aRec.transferId : null,
        fromMonth: typeof aRec.fromMonth === 'string' ? aRec.fromMonth : null,
        throughMonth: typeof aRec.throughMonth === 'string' ? aRec.throughMonth : null,
        cells,
        before: beforeRows,
      }
    }
  }

  const entries: Array<[string, string]> = []
  if (before !== null && before !== undefined) entries.push(['before', JSON.stringify(before)])
  if (after !== null && after !== undefined) entries.push(['after', JSON.stringify(after)])
  return { kind: 'raw', entries }
}

const AUDIT_ACTION_KEYS: Record<string, MessageKey> = {
  personCreated: 'pg.audit.action.personCreated',
  personUpdated: 'pg.audit.action.personUpdated',
  sourceIdentityAdded: 'pg.audit.action.sourceIdentityAdded',
  sourceIdentityEnded: 'pg.audit.action.sourceIdentityEnded',
  rosterChanged: 'pg.audit.action.rosterChanged',
  quarterRosterAdded: 'pg.audit.action.quarterRosterAdded',
  quarterRosterRemoved: 'pg.audit.action.quarterRosterRemoved',
  quarterRosterRestored: 'pg.audit.action.quarterRosterRestored',
  targetsSaved: 'pg.audit.action.targetsSaved',
  transferOut: 'pg.audit.action.transferOut',
  transferIn: 'pg.audit.action.transferIn',
}

export function auditActionLabel(action: string): string {
  const key = AUDIT_ACTION_KEYS[action]
  return key ? t(key) : action
}

export function auditOperatorName(row: PgAuditRow): string {
  const isQuarterRoster =
    row.action === 'quarterRosterAdded' ||
    row.action === 'quarterRosterRemoved' ||
    row.action === 'quarterRosterRestored'
  if (isQuarterRoster) {
    for (const snap of [row.after, row.before]) {
      if (!isRecord(snap)) continue
      if (typeof snap.operator === 'string' && snap.operator !== '') return snap.operator
      if (typeof snap.Operator === 'string' && snap.Operator !== '') return snap.Operator
    }
  }
  if (row.personDisplayName && row.personDisplayName.trim() !== '') return row.personDisplayName
  for (const snap of [row.after, row.before]) {
    if (!isRecord(snap)) continue
    if (typeof snap.operator === 'string' && snap.operator !== '') return snap.operator
    if (typeof snap.displayName === 'string' && snap.displayName !== '') return snap.displayName
  }
  return row.personId ?? '—'
}

export function formatAuditTime(occurredAt: string): string {
  const match = /T(\d{2}:\d{2})/.exec(occurredAt)
  return match ? match[1]! : occurredAt
}

export function groupAuditByDate(rows: readonly PgAuditRow[]): Array<{ date: string; rows: PgAuditRow[] }> {
  const groups: Array<{ date: string; rows: PgAuditRow[] }> = []
  for (const row of rows) {
    const date = row.occurredAt.slice(0, 10)
    const last = groups[groups.length - 1]
    if (last && last.date === date) {
      last.rows.push(row)
    } else {
      groups.push({ date, rows: [row] })
    }
  }
  return groups
}

// ---------------------------------------------------------------- error & 409 conflict formatting
export function extractPgConflict(error: ApiError | null): PgConflictInfo | null {
  if (error === null || error.status !== 409) return null
  if (
    error.code !== 'staleRevision' &&
    error.code !== 'staleRosterRevision' &&
    error.code !== 'duplicateTargetIdentity'
  ) {
    return null
  }
  const ctx = isRecord(error.context) ? error.context : null
  if (error.code === 'staleRosterRevision') {
    const year = typeof ctx?.year === 'number' && Number.isInteger(ctx.year) ? ctx.year : null
    const qRaw = ctx?.quarter
    const quarter = qRaw === 1 || qRaw === 2 || qRaw === 3 || qRaw === 4 ? qRaw : null
    const currentRosterRevision =
      typeof ctx?.currentRosterRevision === 'string' ? ctx.currentRosterRevision : null
    return {
      code: 'staleRosterRevision',
      operator: null,
      currentRevision: null,
      year,
      quarter,
      currentRosterRevision,
      detail: error.detail ?? error.reason ?? null,
    }
  }
  const operator = ctx && typeof ctx.operator === 'string' ? ctx.operator : null
  const revRaw = ctx?.currentRevision
  const currentRevision =
    typeof revRaw === 'string' ? revRaw : typeof revRaw === 'number' && Number.isFinite(revRaw) ? String(revRaw) : null
  return {
    code: error.code,
    operator,
    currentRevision,
    detail: error.detail ?? error.reason ?? null,
  }
}

export function describePgError(error: ApiError | null): string {
  if (error === null) return t('pg.err.generic')
  const conflict = extractPgConflict(error)
  if (conflict) {
    if (conflict.code === 'staleRevision' && conflict.operator) {
      return t('pg.sheet.conflictBanner.stale', {
        operator: conflict.operator,
        revision: conflict.currentRevision ?? '?',
      })
    }
    if (
      conflict.code === 'staleRosterRevision' &&
      conflict.year !== null &&
      conflict.year !== undefined &&
      conflict.quarter !== null &&
      conflict.quarter !== undefined
    ) {
      return t('pg.sheet.conflictBanner.staleRoster', {
        year: conflict.year,
        quarter: conflict.quarter,
      })
    }
    if (conflict.code === 'duplicateTargetIdentity' && conflict.operator) {
      return t('pg.sheet.conflictBanner.duplicate', { operator: conflict.operator })
    }
    if (conflict.detail) return conflict.detail
  }
  if (error.kind === 'unavailable') {
    return error.reason ?? error.detail ?? t('pg.err.unavailable')
  }
  if (error.kind === 'network') return t('pg.err.network')
  if (error.kind === 'timeout') return t('pg.err.timeout')
  if (error.kind === 'invalid') return t('pg.err.invalid')
  if (error.detail) return error.detail
  if (error.reason) return error.reason
  if (error.status !== null) return t('pg.err.http', { status: error.status })
  return t('pg.err.generic')
}
