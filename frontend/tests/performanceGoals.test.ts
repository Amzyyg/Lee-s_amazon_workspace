// Performance Management (`目标管理 › 业绩管理`) & Home Monthly `万元` sync tests (offline, synthetic data only).
// Exercises strict wire parsers, query builders, BigInt `万`/`¥` helpers, Excel TSV paste, quarter-sheet drafts &
// save payloads, 409 conflict extraction, operator leaderboard & listing sorting, audit snapshot decoding, route guard,
// SSR rendering, and source guardrails.
import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { createSSRApp, defineComponent, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { ApiError } from '../src/api/http'
import {
  auditQueryParams,
  fetchPgContext,
  fetchPgOperatorListings,
  fetchPgOverview,
  fetchPgQuarterSheet,
  operatorListingsQueryParams,
  overviewQueryParams,
  parseAudit,
  parsePgContext,
  parsePgOperatorListings,
  parsePgOverview,
  parsePgQuarterSheet,
  parsePgSaveResponse,
  quarterSheetQueryParams,
  savePgQuarterSheet,
} from '../src/api/performanceGoals'
import { NAVIGATION } from '../src/config/navigation'
import { t } from '../src/i18n'
import { enGoals } from '../src/i18n/en.goals'
import { zhCNGoals } from '../src/i18n/zh-CN.goals'
import { PG_UNASSIGNED_OPERATOR, type PgAuditRow, type PgMetric, type PgQuarterSheet } from '../src/types/performanceGoals'
import type { OpsMonthlyResponse } from '../src/types/operationsOverview'
import PerformanceGoalsView from '../src/views/goals/PerformanceGoalsView.vue'
import PgAuditChange from '../src/views/goals/PgAuditChange.vue'
import { monthBreakdownChartOption } from '../src/views/goals/pgCharts'
import {
  WAN_PLACES,
  addDecimals,
  barWidth,
  compareDecimals,
  divideDecimals,
  formatMoney,
  formatMoneyExact,
  formatPercent,
  formatPlain,
  formatWan,
  formatWanFixed,
  formatWanSmart,
  groupDigits,
  isNegativeDecimal,
  parseWanTargetInput,
  roundDecimal,
  shiftDecimal,
  subtractDecimals,
  wanInputText,
  yuanTargetToWanInput,
  yuanToWan,
} from '../src/views/goals/pgDecimal'
import { decideRouteLeave } from '../src/views/goals/pgGuard'
import {
  applySheetPaste,
  auditActionLabel,
  auditOperatorName,
  buildQuarterSheetSaveBody,
  cleanPastedWanCell,
  computeRosterDiff,
  computeSheetRowSummary,
  computeSheetTeamSummary,
  createNewOperatorDraft,
  createSheetDrafts,
  defaultSheetQuarter,
  describeAudit,
  describePgError,
  extractPgConflict,
  filterAndSortListings,
  formatSignedPercent,
  groupAuditByDate,
  indexSheetRows,
  leaderboardSalesGap,
  nextSortState,
  parseExcelTsvPaste,
  sortLeaderboardRows,
  splitOverviewOperators,
  stepPeriod,
  stepQuarter,
  validateNewOperatorName,
} from '../src/views/goals/pgModel'
import OpsMonthlyProgress from '../src/views/overview/operations/OpsMonthlyProgress.vue'
import { jsonResponse, stubFetch } from './helpers'

const goalSources = import.meta.glob(
  ['../src/views/goals/*', './*.test.ts'],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>

let restoreFetch: (() => void) | null = null
afterEach(() => {
  restoreFetch?.()
  restoreFetch = null
})

// ---------------------------------------------------------------- synthetic wire fixtures
function synMetric(over: Partial<PgMetric> = {}): PgMetric {
  return {
    target: '200000.00',
    targetState: 'complete',
    actual: '150000.00',
    knownActual: '150000.00',
    actualState: 'complete',
    completionRate: '0.750000',
    paceState: 'ahead',
    dailyRequired: '2500.00',
    ...over,
  }
}

function synContext(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    currency: 'CNY',
    timeZone: 'Asia/Shanghai',
    today: '2026-11-15',
    lastElapsedDay: '2026-11-14',
    defaultYear: 2026,
    defaultQuarter: 4,
    defaultMonth: 11,
    minYear: 2020,
    maxYear: 2030,
    availableYears: [2025, 2026],
    ...over,
  }
}

function synPeriod(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    mode: 'quarter',
    year: 2026,
    quarter: 4,
    month: null,
    startDate: '2026-10-01',
    endDate: '2026-12-31',
    lastElapsedDay: '2026-11-14',
    actualFrom: '2026-10-01',
    actualTo: '2026-11-14',
    elapsedDays: 45,
    totalDays: 92,
    remainingDays: 47,
    timeProgressRate: '0.489130',
    ...over,
  }
}

function synTotals(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    sales: synMetric(),
    profit: synMetric({ target: '30000.00', actual: '24000.00', knownActual: '24000.00', completionRate: '0.800000' }),
    netProfitRate: '0.160000',
    targetProfitRate: '0.150000',
    dailyRequiredSales: '1063.83',
    dailyRequiredProfit: '127.66',
    ...over,
  }
}

function synQuarterRoster(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    year: 2026,
    quarter: 4,
    rosterRevision: 'saved/2026/4/2',
    active: [
      { operator: 'SYN-Alice', listingCount: 18, isNew: false },
      { operator: 'SYN-Bob', listingCount: 6, isNew: false },
    ],
    removed: [{ operator: 'SYN-Former', listingCount: 2, isNew: false }],
    candidates: [{ operator: 'SYN-Cara', listingCount: 4, isNew: true }],
    ...over,
  }
}

function synOverview(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    currency: 'CNY',
    period: synPeriod(),
    team: synTotals(),
    listingCount: 21,
    rosters: [synQuarterRoster()],
    months: [
      { month: 10, sales: synMetric({ target: '60000.00', actual: '65000.00' }), profit: synMetric({ target: '9000.00', actual: '10000.00' }) },
      { month: 11, sales: synMetric({ target: '70000.00', actual: '85000.00' }), profit: synMetric({ target: '10000.00', actual: '14000.00' }) },
      { month: 12, sales: synMetric({ target: '70000.00', actual: null, actualState: 'notStarted', completionRate: null, paceState: 'notStarted' }), profit: synMetric({ target: '11000.00', actual: null, actualState: 'notStarted', completionRate: null, paceState: 'notStarted' }) },
    ],
    operators: [
      {
        operator: 'SYN-Alice',
        displayName: 'SYN-Alice',
        personId: 'pgp_11111111111111111111111111111111',
        isUnassigned: false,
        listingCount: 18,
        totals: synTotals(),
      },
      {
        operator: PG_UNASSIGNED_OPERATOR,
        displayName: '未分配负责人',
        personId: null,
        isUnassigned: true,
        listingCount: 3,
        totals: synTotals({
          sales: synMetric({ target: null, targetState: 'unset', actual: '12000.00', completionRate: null, paceState: 'noTarget', dailyRequired: null }),
          profit: synMetric({ target: null, targetState: 'unset', actual: '-800.00', completionRate: null, paceState: 'noTarget', dailyRequired: null }),
          targetProfitRate: null,
          dailyRequiredSales: null,
          dailyRequiredProfit: null,
        }),
      },
    ],
    warnings: ['SYN汇率提示'],
    ...over,
  }
}

function synQuarterSheet(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    year: 2026,
    quarter: 4,
    prevYear: 2026,
    prevQuarter: 3,
    currency: 'CNY',
    months: [10, 11, 12],
    roster: synQuarterRoster(),
    rows: [
      {
        operator: 'SYN-Alice',
        personId: 'pgp_11111111111111111111111111111111',
        planRevision: '4',
        listingCount: 18,
        prevActual: {
          year: 2026,
          quarter: 3,
          sales: '300000.00',
          profit: '45000.00',
          knownSales: '300000.00',
          knownProfit: '45000.00',
          netProfitRate: '0.150000',
          actualState: 'complete',
        },
        months: [
          { month: 10, salesTarget: '100000.00', profitTarget: '15000.00', conflicted: false },
          { month: 11, salesTarget: '125000.00', profitTarget: null, conflicted: false },
          { month: 12, salesTarget: null, profitTarget: null, conflicted: false },
        ],
      },
      {
        operator: 'SYN-Bob',
        personId: null,
        planRevision: '1',
        listingCount: 6,
        prevActual: {
          year: 2026,
          quarter: 3,
          sales: null,
          profit: null,
          knownSales: '50000.00',
          knownProfit: '-2000.00',
          netProfitRate: null,
          actualState: 'partialCoverage',
        },
        months: [
          { month: 10, salesTarget: '0.00', profitTarget: '0.00', conflicted: false },
          { month: 11, salesTarget: null, profitTarget: null, conflicted: true },
          { month: 12, salesTarget: null, profitTarget: null, conflicted: false },
        ],
      },
    ],
    availableRows: [
      {
        operator: 'SYN-Former',
        personId: 'pgp_22222222222222222222222222222222',
        planRevision: '3',
        listingCount: 2,
        prevActual: {
          year: 2026,
          quarter: 3,
          sales: '40000.00',
          profit: '6000.00',
          knownSales: '40000.00',
          knownProfit: '6000.00',
          netProfitRate: '0.150000',
          actualState: 'complete',
        },
        months: [
          { month: 10, salesTarget: '50000.00', profitTarget: '7500.00', conflicted: false },
          { month: 11, salesTarget: null, profitTarget: null, conflicted: false },
          { month: 12, salesTarget: null, profitTarget: null, conflicted: false },
        ],
      },
    ],
    warnings: [],
    ...over,
  }
}

// ---------------------------------------------------------------- 1. pgDecimal frozen exports & new 万/¥ helpers
describe('pgDecimal frozen exports and exact BigInt 万/¥ helpers', () => {
  it('preserves all 15 frozen cross-module exports with zero float drift', () => {
    assert.equal(WAN_PLACES, 4)
    assert.equal(addDecimals(['9999999999999999.99', '0.01']), '10000000000000000.00')
    assert.equal(subtractDecimals('125500.00', '100000.00'), '25500.00')
    assert.equal(compareDecimals('0.10', '0.1'), 0)
    assert.equal(isNegativeDecimal('-0.00'), false)
    assert.equal(isNegativeDecimal('-0.01'), true)
    assert.equal(roundDecimal('-1200.555', 2), '-1200.56')
    assert.equal(groupDigits('1234567'), '1,234,567')
    assert.equal(formatMoney('9999999999999999.99'), '¥9,999,999,999,999,999.99')
    assert.equal(formatPlain('1234.5'), '1,234.50')
    assert.equal(shiftDecimal('1000000.00', -4), '100.000000')
    assert.equal(yuanToWan('15000.00'), '1.5')
    assert.equal(wanInputText(null), '')
    assert.equal(wanInputText('0.00'), '0')
    assert.equal(formatWan('125000.00'), '12.50 W')
    assert.equal(formatPercent('1.255'), '125.50%')
    assert.equal(barWidth('1.255'), 100)
    assert.equal(barWidth('-0.2'), 0)
  })

  it('formats 万 (formatWanFixed, formatWanSmart) and exact ¥ tooltips without -0万 drift', () => {
    assert.equal(formatWanFixed('125000.00'), '12.50')
    assert.equal(formatWanFixed('1200000.00'), '120.00')
    assert.equal(formatWanFixed('-3500.00'), '-0.35')
    assert.equal(formatWanFixed('-0.01'), '0.00', 'rounds to zero without negative sign')
    assert.equal(formatWanFixed(null), '—')

    assert.equal(formatWanSmart('1200000.00'), '120 万')
    assert.equal(formatWanSmart('864200.00'), '86.42 万')
    assert.equal(formatWanSmart('125000.00'), '12.5 万')
    assert.equal(formatWanSmart('-52000.00'), '-5.2 万')
    assert.equal(formatWanSmart('-0.01'), '0 万')
    assert.equal(formatWanSmart('0.00'), '0 万')
    assert.equal(formatWanSmart(null), '—')

    assert.equal(formatMoneyExact('9999999999999999.99'), '¥9,999,999,999,999,999.99')
    assert.equal(formatMoneyExact('-1200.5'), '-¥1,200.50')
    assert.equal(formatMoneyExact('12.345'), '¥12.345')
    assert.equal(formatMoneyExact(null), '')
  })

  it('divides decimals exactly via BigInt half-away-from-zero and round-trips 万 inputs up to 9,999,999,999,999,999.99 yuan', () => {
    assert.equal(divideDecimals('15000.00', '100000.00', 6), '0.150000')
    assert.equal(divideDecimals('-1', '3', 6), '-0.333333')
    assert.equal(divideDecimals('5', '8', 2), '0.63')
    assert.equal(divideDecimals('100', '0', 6), null)
    assert.equal(divideDecimals('-0.00', '100', 4), '0.0000')

    assert.equal(yuanTargetToWanInput(null), '')
    assert.equal(yuanTargetToWanInput('0.00'), '0')
    assert.equal(yuanTargetToWanInput('125000.00'), '12.5')
    assert.equal(yuanTargetToWanInput('123456.78'), '12.345678')

    assert.deepEqual(parseWanTargetInput('   '), {
      valid: true,
      empty: true,
      yuan: null,
      suspectYuan: false,
      normalized: '',
    })
    assert.deepEqual(parseWanTargetInput('0.000'), {
      valid: true,
      empty: false,
      yuan: '0.00',
      suspectYuan: false,
      normalized: '0',
    })
    assert.deepEqual(parseWanTargetInput('4.35'), {
      valid: true,
      empty: false,
      yuan: '43500.00',
      suspectYuan: false,
      normalized: '4.35',
    })
    assert.deepEqual(parseWanTargetInput('999999999999.999999'), {
      valid: true,
      empty: false,
      yuan: '9999999999999999.99',
      suspectYuan: true,
      normalized: '999999999999.999999',
    })
    assert.equal(parseWanTargetInput('99999.99').suspectYuan, false)
    assert.equal(parseWanTargetInput('100000').suspectYuan, true, '>= 100,000 万 flags suspect yuan entry')

    assert.equal(parseWanTargetInput('-1').valid, false)
    assert.equal(parseWanTargetInput('0.0000001').valid, false)
    assert.equal(parseWanTargetInput('1000000000000').valid, false)
    assert.equal(parseWanTargetInput('1e4').valid, false)
  })
})

// ---------------------------------------------------------------- 2. Quarter sheet model, TSV paste, validation & save payload
describe('pgModel quarter navigation, operator validation, Excel TSV paste and save payload', () => {
  it('defaults quarter sheet to upcoming quarter in closing months (3, 6, 9, 12) within maxYear', () => {
    assert.deepEqual(
      defaultSheetQuarter({ defaultYear: 2026, defaultQuarter: 1, defaultMonth: 2, minYear: 2020, maxYear: 2030 }),
      { year: 2026, quarter: 1 },
    )
    assert.deepEqual(
      defaultSheetQuarter({ defaultYear: 2026, defaultQuarter: 1, defaultMonth: 3, minYear: 2020, maxYear: 2030 }),
      { year: 2026, quarter: 2 },
    )
    assert.deepEqual(
      defaultSheetQuarter({ defaultYear: 2026, defaultQuarter: 4, defaultMonth: 12, minYear: 2020, maxYear: 2030 }),
      { year: 2027, quarter: 1 },
    )
    assert.deepEqual(
      defaultSheetQuarter({ defaultYear: 2030, defaultQuarter: 4, defaultMonth: 12, minYear: 2020, maxYear: 2030 }),
      { year: 2030, quarter: 4 },
      'clamped at maxYear',
    )
    assert.deepEqual(stepQuarter(2026, 1, -1, 2020, 2030), { year: 2025, quarter: 4 })
    assert.equal(stepPeriod({ mode: 'month', year: 2020, quarter: 1, month: 1 }, -1, 2020, 2030), null)
  })

  it('validates + 新增人员 using exact ASCII-space trimming and backend rules', () => {
    assert.deepEqual(validateNewOperatorName('  SYN-Cara  ', ['SYN-Alice']), { ok: true, operator: 'SYN-Cara' })
    assert.deepEqual(validateNewOperatorName('\u00A0SYN-Alice', ['SYN-Alice']), {
      ok: true,
      operator: '\u00A0SYN-Alice',
    })
    assert.deepEqual(validateNewOperatorName('   ', []), { ok: false, reason: 'empty', normalized: '' })
    assert.equal(validateNewOperatorName('a'.repeat(81), []).ok, false)
    assert.equal(validateNewOperatorName('SYN\nLine', []).ok, false)
    assert.equal(validateNewOperatorName('__unassigned__', []).ok, false)
    assert.deepEqual(validateNewOperatorName(' SYN-Alice ', ['SYN-Alice']), {
      ok: false,
      reason: 'duplicate',
      normalized: 'SYN-Alice',
    })
  })

  it('cleans Excel TSV paste cells, updates multi-row/col drafts, and builds dirty-only PUT payloads', () => {
    assert.equal(cleanPastedWanCell(' ¥ 1,234.50 万 '), '1234.50')
    assert.equal(cleanPastedWanCell('￥80w'), '80')
    assert.equal(cleanPastedWanCell('   '), '')
    assert.deepEqual(parseExcelTsvPaste('12.5\t¥3.2万\r\n\t0\r\n'), [
      ['12.5', '3.2'],
      ['', '0'],
    ])

    const sheet: PgQuarterSheet = parsePgQuarterSheet(synQuarterSheet())
    const drafts = createSheetDrafts(sheet)
    assert.equal(drafts[0]!.cells[0]!.salesInput, '10')
    assert.equal(drafts[0]!.cells[1]!.salesInput, '12.5')
    assert.equal(drafts[0]!.cells[1]!.profitInput, '')

    // First verify column overflow detection at col 5 (last column M12 profit)
    const colOverflowCheck = applySheetPaste(createSheetDrafts(sheet), sheet.months, 0, 5, '4\textraCol')
    assert.equal(colOverflowCheck.overflowCols, 1)

    // Paste 2x3 starting at row 0, col 1 (M10 profit, M11 sales, M11 profit) + 1 overflow row, keeping M12 untouched
    const pasteRes = applySheetPaste(
      drafts,
      sheet.months,
      0,
      1,
      '2\t15\t3\r\n0\t120000\t0.5\r\nextra\r\n',
    )
    assert.equal(pasteRes.overflowRows, 1)
    assert.equal(pasteRes.overflowCols, 0)
    assert.equal(pasteRes.suspectCells, 1, '120000 万 triggers suspectYuan')

    // Clear M10 sales on Bob (row 1, col 0) -> explicit null in payload; add a new operator with one cell
    drafts[1]!.cells[0]!.salesInput = ''
    // Keep M10 profit on Bob untouched ('0') -> still sent as '0.00' because M10 cell is dirty!
    const newRow = createNewOperatorDraft('SYN-New', sheet)
    newRow.cells[2]!.salesInput = '20'
    newRow.cells[2]!.profitInput = '4'
    drafts.push(newRow)

    const row0Sum = computeSheetRowSummary(drafts[0]!)
    assert.equal(row0Sum.salesState, 'partial', 'M12 sales still unset')
    assert.equal(row0Sum.salesSum, '250000.00')
    const teamSum = computeSheetTeamSummary(drafts, sheet.months)
    assert.equal(teamSum.canSave, true)
    assert.equal(teamSum.dirtyRows, 3)

    const payload = buildQuarterSheetSaveBody(drafts, '  Q4 调整  ')
    assert.equal(payload.note, 'Q4 调整')
    assert.equal(payload.rows.length, 3)
    assert.deepEqual(payload.rows[0], {
      operator: 'SYN-Alice',
      planRevision: '4',
      months: [
        { month: 10, salesTarget: '100000.00', profitTarget: '20000.00' },
        { month: 11, salesTarget: '150000.00', profitTarget: '30000.00' },
      ],
    })
    assert.deepEqual(payload.rows[1], {
      operator: 'SYN-Bob',
      planRevision: '1',
      months: [
        { month: 10, salesTarget: null, profitTarget: '0.00' },
        { month: 11, salesTarget: '1200000000.00', profitTarget: '5000.00' },
      ],
    })
    assert.deepEqual(payload.rows[2], {
      operator: 'SYN-New',
      planRevision: '0',
      months: [{ month: 12, salesTarget: '200000.00', profitTarget: '40000.00' }],
    })
  })

  it('sorts leaderboard & listings with nulls last in both directions and extracts 409 conflicts', () => {
    const overview = parsePgOverview(
      synOverview({
        operators: [
          { operator: 'B', displayName: 'B', personId: null, isUnassigned: false, listingCount: 2, totals: synTotals({ sales: synMetric({ actual: null }) }) },
          { operator: 'A', displayName: 'A', personId: null, isUnassigned: false, listingCount: 5, totals: synTotals({ sales: synMetric({ actual: '80000.00' }) }) },
          { operator: 'C', displayName: 'C', personId: null, isUnassigned: false, listingCount: 9, totals: synTotals({ sales: synMetric({ actual: '200000.00' }) }) },
          { operator: PG_UNASSIGNED_OPERATOR, displayName: '未分配', personId: null, isUnassigned: true, listingCount: 1, totals: synTotals() },
        ],
      }),
    )
    const split = splitOverviewOperators(overview.operators)
    assert.equal(split.unassigned?.operator, PG_UNASSIGNED_OPERATOR)
    assert.deepEqual(
      sortLeaderboardRows(split.regular, { key: 'salesActual', dir: 'desc' }).map((r) => r.operator),
      ['C', 'A', 'B'],
    )
    assert.deepEqual(
      sortLeaderboardRows(split.regular, nextSortState({ key: 'salesActual', dir: 'desc' }, 'salesActual')).map((r) => r.operator),
      ['A', 'C', 'B'],
      'null stays last in ascending sort too',
    )

    assert.equal(formatSignedPercent('0.25'), '+25.00%')
    assert.equal(formatSignedPercent('-0.1'), '-10.00%')

    const staleErr = new ApiError(
      'http',
      'HTTP 409',
      409,
      'revision mismatch',
      'staleRevision',
      'revision mismatch',
      { operator: 'SYN-Alice', currentRevision: '7' },
    )
    assert.deepEqual(extractPgConflict(staleErr), {
      code: 'staleRevision',
      operator: 'SYN-Alice',
      currentRevision: '7',
      detail: 'revision mismatch',
    })
    assert.ok(describePgError(staleErr).includes('SYN-Alice') && describePgError(staleErr).includes('r7'))

    const dupErr = new ApiError(
      'http',
      'HTTP 409',
      409,
      'duplicate target',
      'duplicateTargetIdentity',
      'duplicate target',
      { operator: 'SYN-Bob' },
    )
    assert.equal(extractPgConflict(dupErr)?.code, 'duplicateTargetIdentity')
  })

  it('decodes both quarter-sheet cells and legacy months audit snapshots and guards unsaved route leave', async () => {
    const newAudit: PgAuditRow = {
      auditId: 10,
      occurredAt: '2026-11-15T14:30:00+08:00',
      actor: 'admin',
      action: 'targetsSaved',
      year: 2026,
      month: null,
      personId: 'pgp_1',
      personDisplayName: 'SYN-Alice',
      relatedPersonId: null,
      relatedPersonDisplayName: null,
      revision: 5,
      reason: 'Q4 调整',
      before: { cells: [{ month: 10, cell: null }, { month: 11, cell: { SalesTarget: '100000.00', ProfitTarget: '10000.00' } }] },
      after: { cells: [{ month: 10, cell: { SalesTarget: '120000.00', ProfitTarget: '18000.00' } }, { month: 11, cell: { SalesTarget: '100000.00', ProfitTarget: '15000.00' } }] },
    }
    const detail = describeAudit(newAudit.action, newAudit.before, newAudit.after)
    assert.equal(detail.kind, 'targets')
    if (detail.kind === 'targets') {
      assert.equal(detail.rows.length, 2)
      assert.deepEqual(detail.rows[0], { month: 10, before: null, after: { sales: '120000.00', profit: '18000.00' } })
    }
    assert.equal(groupAuditByDate([newAudit])[0]!.date, '2026-11-15')

    assert.equal(await decideRouteLeave(false, false, async () => false), true)
    assert.equal(await decideRouteLeave(true, true, async () => true), false, 'never leaves while saving')
    assert.equal(await decideRouteLeave(true, false, async () => false), false)
    assert.equal(await decideRouteLeave(true, false, async () => true), true)
  })

  it('handles roster drafts, pre/post-reload remove/restore, candidate/typed add/undo, zero vs null, conflict retention, hidden totals, visible paste and roster-only saves', () => {
    const sheet = parsePgQuarterSheet(
      synQuarterSheet({
        availableRows: [
          {
            operator: 'SYN-Former',
            personId: 'pgp_22222222222222222222222222222222',
            planRevision: '3',
            listingCount: 2,
            prevActual: {
              year: 2026,
              quarter: 3,
              sales: '40000.00',
              profit: '6000.00',
              knownSales: '40000.00',
              knownProfit: '6000.00',
              netProfitRate: '0.150000',
              actualState: 'complete',
            },
            months: [
              { month: 10, salesTarget: '50000.00', profitTarget: '0.00', conflicted: true },
              { month: 11, salesTarget: null, profitTarget: null, conflicted: false },
              { month: 12, salesTarget: null, profitTarget: null, conflicted: false },
            ],
          },
          {
            operator: 'SYN-Cara',
            personId: 'pgp_33333333333333333333333333333333',
            planRevision: '2',
            listingCount: 4,
            prevActual: {
              year: 2026,
              quarter: 3,
              sales: null,
              profit: null,
              knownSales: null,
              knownProfit: null,
              netProfitRate: null,
              actualState: 'unknown',
            },
            months: [
              { month: 10, salesTarget: '0.00', profitTarget: null, conflicted: false },
              { month: 11, salesTarget: null, profitTarget: null, conflicted: false },
              { month: 12, salesTarget: null, profitTarget: null, conflicted: false },
            ],
          },
        ],
      }),
    )

    // 1. Index loaded active + available rows; restore post-reload removed member & typed match retaining bases, planRevision and conflicts
    const indexed = indexSheetRows(sheet)
    assert.equal(indexed.size, 4)

    const restoredFormer = createNewOperatorDraft('SYN-Former', sheet, indexed)
    assert.equal(restoredFormer.planRevision, '3')
    assert.equal(restoredFormer.isNew, false)
    assert.equal(restoredFormer.cells[0]!.baseSales, '50000.00')
    assert.equal(restoredFormer.cells[0]!.baseProfit, '0.00')
    assert.equal(restoredFormer.cells[0]!.baseConflicted, true)
    assert.equal(restoredFormer.cells[0]!.salesInput, '5')
    assert.equal(restoredFormer.cells[0]!.profitInput, '0')
    assert.equal(computeSheetRowSummary(restoredFormer).rowDirty, false, 'restored row starts clean')

    // Candidate match preserves real planRevision and explicit zero vs null
    const addedCara = createNewOperatorDraft('SYN-Cara', sheet, indexed)
    assert.equal(addedCara.planRevision, '2')
    assert.equal(addedCara.cells[0]!.baseSales, '0.00')
    assert.equal(addedCara.cells[0]!.salesInput, '0')
    assert.equal(addedCara.cells[0]!.baseProfit, null)
    assert.equal(addedCara.cells[0]!.profitInput, '')

    // Genuinely new typed name gets blank cells and planRevision '0'
    const brandNew = createNewOperatorDraft('SYN-Fresh', sheet, indexed)
    assert.equal(brandNew.planRevision, '0')
    assert.equal(brandNew.isNew, true)
    assert.equal(brandNew.cells[0]!.baseSales, null)
    assert.equal(brandNew.cells[0]!.salesInput, '')

    // 2. Roster-only save (remove Bob without target edits -> rows: [], canSave: true)
    const drafts = createSheetDrafts(sheet)
    drafts[1]!.removed = true
    const removedSum = computeSheetTeamSummary(drafts, sheet.months, sheet.roster)
    assert.equal(removedSum.dirtyRows, 0)
    assert.equal(removedSum.rosterRemoved, 1)
    assert.equal(removedSum.rosterChanges, 1)
    assert.equal(removedSum.canSave, true)
    assert.equal(removedSum.prevListingsSum, 18, 'excluded Bob listings hidden from team total')
    assert.equal(removedSum.conflictCells, 0, 'excluded Bob conflict cell hidden from visible summary')
    assert.equal(removedSum.salesSum, '225000.00', 'only visible Alice targets summed')
    assert.deepEqual(buildQuarterSheetSaveBody(drafts, '', sheet.roster), {
      note: null,
      rows: [],
      roster: { rosterRevision: 'saved/2026/4/2', add: [], remove: ['SYN-Bob'] },
    })

    // 3. Remove -> restore before save cancels out cleanly
    drafts[1]!.removed = false
    const restoredPreReload = computeSheetTeamSummary(drafts, sheet.months, sheet.roster)
    assert.equal(restoredPreReload.rosterChanges, 0)
    assert.equal(restoredPreReload.canSave, false)

    // 4. Edit Bob before removing -> pre-removal edit retained in payload, hidden from totals
    drafts[1]!.cells[0]!.salesInput = '' // explicit zero '0.00' -> null
    drafts[1]!.cells[0]!.profitInput = '0' // unchanged '0.00'
    drafts[1]!.removed = true
    const preEditRemoveSum = computeSheetTeamSummary(drafts, sheet.months, sheet.roster)
    assert.equal(preEditRemoveSum.dirtyRows, 1)
    assert.equal(preEditRemoveSum.rosterRemoved, 1)
    const preEditPayload = buildQuarterSheetSaveBody(drafts, 'remove Bob', sheet.roster)
    assert.deepEqual(preEditPayload.rows, [
      { operator: 'SYN-Bob', planRevision: '1', months: [{ month: 10, salesTarget: null, profitTarget: '0.00' }] },
    ])
    assert.deepEqual(preEditPayload.roster, { rosterRevision: 'saved/2026/4/2', add: [], remove: ['SYN-Bob'] })

    // 5. Add candidate Cara + typed Fresh, then undo Fresh after editing -> Fresh must NOT appear in payload.rows
    drafts.push(addedCara, brandNew)
    brandNew.cells[0]!.salesInput = '10'
    brandNew.removed = true
    const afterUndoPayload = buildQuarterSheetSaveBody(drafts, '', sheet.roster)
    assert.deepEqual(afterUndoPayload.roster, { rosterRevision: 'saved/2026/4/2', add: ['SYN-Cara'], remove: ['SYN-Bob'] })
    assert.equal(afterUndoPayload.rows.some((r) => r.operator === 'SYN-Fresh'), false)
    assert.deepEqual(computeRosterDiff(drafts, sheet.roster), afterUndoPayload.roster)

    // 6. Paste by visible row order skips hidden removed rows (visible order is [SYN-Alice, SYN-Cara])
    const paste = applySheetPaste(drafts, sheet.months, 0, 0, '11\r\n22\r\n')
    assert.equal(paste.appliedCells, 2)
    assert.equal(drafts[0]!.cells[0]!.salesInput, '11')
    assert.equal(drafts[1]!.cells[0]!.salesInput, '', 'hidden Bob untouched by visible paste')
    assert.equal(addedCara.cells[0]!.salesInput, '22', 'second visible row Cara receives row 1 paste')
  })

  it('sorts leaderboard by exact salesGap with null last and decodes staleRosterRevision and quarter roster audit actions', () => {
    const overview = parsePgOverview(
      synOverview({
        operators: [
          {
            operator: 'Gap-Ahead',
            displayName: 'Gap-Ahead',
            personId: null,
            isUnassigned: false,
            listingCount: 4,
            totals: synTotals({ sales: synMetric({ target: '100000.00', actual: '125000.00', targetState: 'complete', actualState: 'complete' }) }),
          },
          {
            operator: 'Gap-Behind',
            displayName: 'Gap-Behind',
            personId: null,
            isUnassigned: false,
            listingCount: 4,
            totals: synTotals({ sales: synMetric({ target: '200000.00', actual: '150000.00', targetState: 'complete', actualState: 'complete' }) }),
          },
          {
            operator: 'Gap-PartialActual',
            displayName: 'Gap-PartialActual',
            personId: null,
            isUnassigned: false,
            listingCount: 4,
            totals: synTotals({ sales: synMetric({ target: '100000.00', actual: null, targetState: 'complete', actualState: 'partialCoverage' }) }),
          },
          {
            operator: 'Gap-PartialTarget',
            displayName: 'Gap-PartialTarget',
            personId: null,
            isUnassigned: false,
            listingCount: 4,
            totals: synTotals({ sales: synMetric({ target: '100000.00', actual: '90000.00', targetState: 'partial', actualState: 'complete' }) }),
          },
        ],
      }),
    )
    assert.equal(leaderboardSalesGap(overview.operators[0]!), '25000.00')
    assert.equal(leaderboardSalesGap(overview.operators[1]!), '-50000.00')
    assert.equal(leaderboardSalesGap(overview.operators[2]!), null)
    assert.equal(leaderboardSalesGap(overview.operators[3]!), null)
    assert.deepEqual(
      sortLeaderboardRows(overview.operators, { key: 'salesGap', dir: 'desc' }).map((r) => r.operator),
      ['Gap-Ahead', 'Gap-Behind', 'Gap-PartialActual', 'Gap-PartialTarget'],
    )
    assert.deepEqual(
      sortLeaderboardRows(overview.operators, { key: 'salesGap', dir: 'asc' }).map((r) => r.operator),
      ['Gap-Behind', 'Gap-Ahead', 'Gap-PartialActual', 'Gap-PartialTarget'],
    )

    const rosterErr = new ApiError(
      'http',
      'HTTP 409',
      409,
      'roster stale',
      'staleRosterRevision',
      'roster stale',
      { year: 2026, quarter: 4, currentRosterRevision: 'saved/2026/4/3' },
    )
    assert.deepEqual(extractPgConflict(rosterErr), {
      code: 'staleRosterRevision',
      operator: null,
      currentRevision: null,
      year: 2026,
      quarter: 4,
      currentRosterRevision: 'saved/2026/4/3',
      detail: 'roster stale',
    })
    assert.ok(describePgError(rosterErr).includes('2026 Q4'))

    const qAudit: PgAuditRow = {
      auditId: 11,
      occurredAt: '2026-11-16T09:00:00+08:00',
      actor: 'admin',
      action: 'quarterRosterRemoved',
      year: 2026,
      month: null,
      personId: 'pgp_renamed',
      personDisplayName: 'Renamed-Name',
      relatedPersonId: null,
      relatedPersonDisplayName: null,
      revision: 2,
      reason: '离职移出',
      before: { quarter: 4, operator: 'SYN-Original', status: 'active' },
      after: { quarter: 4, operator: 'SYN-Original', status: 'removed' },
    }
    assert.equal(auditActionLabel('quarterRosterAdded'), '加入本组名单')
    assert.equal(auditActionLabel('quarterRosterRemoved'), '移出本组名单')
    assert.equal(auditActionLabel('quarterRosterRestored'), '恢复本组名单')
    assert.equal(auditOperatorName(qAudit), 'SYN-Original', 'uses stored snapshot operator even when person was renamed')
    const qDetail = describeAudit(qAudit.action, qAudit.before, qAudit.after)
    assert.equal(qDetail.kind, 'quarterRoster')
    if (qDetail.kind === 'quarterRoster') {
      assert.equal(qDetail.quarter, 4)
      assert.equal(qDetail.operator, 'SYN-Original')
      assert.equal(qDetail.beforeStatus, 'active')
      assert.equal(qDetail.afterStatus, 'removed')
    }
  })
})

// ---------------------------------------------------------------- 3. Strict API wire contracts & query parameter builders
describe('api/performanceGoals strict query builders and wire parsers', () => {
  it('omits forbidden query keys per mode and preserves __unassigned__ verbatim', () => {
    const qMonth = overviewQueryParams({ mode: 'month', year: 2026, month: 11 })
    assert.deepEqual(Object.keys(qMonth).sort(), ['mode', 'month', 'year'])

    const qQuarter = overviewQueryParams({ mode: 'quarter', year: 2026, quarter: 4 })
    assert.deepEqual(Object.keys(qQuarter).sort(), ['mode', 'quarter', 'year'])

    const qYear = overviewQueryParams({ mode: 'year', year: 2026 })
    assert.deepEqual(Object.keys(qYear).sort(), ['mode', 'year'])

    const qListings = operatorListingsQueryParams({
      mode: 'quarter',
      year: 2026,
      quarter: 4,
      operator: PG_UNASSIGNED_OPERATOR,
      limit: 200,
      offset: 0,
    })
    assert.equal(qListings.operator, '__unassigned__')
    assert.ok(!('month' in qListings))

    assert.deepEqual(quarterSheetQueryParams({ year: 2026, quarter: 4 }), { year: 2026, quarter: 4 })
    assert.deepEqual(auditQueryParams({ year: 2026, operator: '  SYN-Alice  ', limit: 50, offset: 0 }), {
      year: 2026,
      operator: 'SYN-Alice',
      personId: undefined,
      action: undefined,
      limit: 50,
      offset: 0,
    })
  })

  it('rejects JSON numbers on decimal fields, missing keys, and unexpected currencies across all 6 endpoints', async () => {
    assert.throws(() => parsePgContext(synContext({ currency: 'USD' })), /currency/)
    assert.throws(
      () => parsePgOverview(synOverview({ team: synTotals({ sales: { ...synMetric(), actual: 150000 } }) })),
      /expected string/,
    )
    assert.throws(() => parsePgQuarterSheet(synQuarterSheet({ months: [10, 11, 13] })), /months/)

    const listingsPayload = {
      currency: 'CNY',
      period: synPeriod(),
      operator: PG_UNASSIGNED_OPERATOR,
      displayName: '未分配负责人',
      listingCount: 2,
      totals: synTotals(),
      rows: [
        {
          sourceAccount: 'acc-01',
          storeName: 'US-01',
          site: 'US',
          marketId: 'ATVPDKIKX0DER',
          listingId: 'L1',
          sku: 'SKU-1',
          asin: 'B00SYN0001',
          title: 'Synthetic Hose',
          salesState: 'complete',
          matchKind: 'sku',
          units: 42,
          sales: '12500.00',
          profit: '2500.00',
          knownSales: '12500.00',
          knownProfit: '2500.00',
          netProfitRate: '0.200000',
        },
        {
          sourceAccount: 'acc-02',
          storeName: 'US-02',
          site: 'US',
          marketId: null,
          listingId: 'L2',
          sku: 'SKU-2',
          asin: 'B00SYN0002',
          title: 'Zero Sales Listing',
          salesState: 'complete',
          matchKind: 'listingOnly',
          units: null,
          sales: null,
          profit: null,
          knownSales: null,
          knownProfit: null,
          netProfitRate: null,
        },
      ],
      limit: 200,
      offset: 0,
      total: 2,
      warnings: [],
    }
    const parsedListings = parsePgOperatorListings(listingsPayload)
    assert.equal(filterAndSortListings(parsedListings.rows, 'b00syn0001', { key: 'sales', dir: 'desc' }).length, 1)
    assert.deepEqual(
      filterAndSortListings(parsedListings.rows, '', { key: 'sales', dir: 'asc' }).map((r) => r.sku),
      ['SKU-1', 'SKU-2'],
    )

    const saveNoOp = parsePgSaveResponse({
      year: 2026,
      quarter: 4,
      savedOperators: 0,
      savedMonths: 0,
      rosterRevision: 'seed/2026/4',
      savedRosterChanges: 0,
      revisions: [],
      warnings: ['无实质变更提示'],
    })
    assert.equal(saveNoOp.savedMonths, 0)
    assert.equal(saveNoOp.rosterRevision, 'seed/2026/4')
    assert.equal(saveNoOp.savedRosterChanges, 0)
    assert.deepEqual(saveNoOp.warnings, ['无实质变更提示'])

    const parsedAudit = parseAudit({
      page: 50,
      offset: 0,
      hasMore: false,
      filters: { year: 2026, personId: null, action: null },
      actions: ['targetsSaved'],
      notes: [],
      rows: [
        {
          auditId: 1,
          occurredAt: '2026-11-15T10:00:00Z',
          actor: 'admin',
          action: 'targetsSaved',
          year: 2026,
          month: null,
          personId: null,
          personDisplayName: 'SYN-Alice',
          relatedPersonId: null,
          relatedPersonDisplayName: null,
          revision: 1,
          reason: null,
          before: null,
          after: { cells: [] },
        },
      ],
    })
    assert.equal(parsedAudit.rows[0]!.personDisplayName, 'SYN-Alice')

    // Verify exact wire URLs (zero query params on GET /context and PUT /quarter-sheet/{y}/{q})
    const net = stubFetch((call) => {
      const url = new URL(call.url, 'http://test.invalid')
      if (url.pathname === '/api/performance-goals/context') return jsonResponse(synContext())
      if (url.pathname === '/api/performance-goals/overview') return jsonResponse(synOverview())
      if (url.pathname === '/api/performance-goals/operator-listings') return jsonResponse(listingsPayload)
      if (url.pathname === '/api/performance-goals/quarter-sheet') return jsonResponse(synQuarterSheet())
      if (url.pathname === '/api/performance-goals/quarter-sheet/2026/4' && call.method === 'PUT') {
        const body = (call.body ?? {}) as Record<string, unknown>
        if ('roster' in body && Array.isArray(body.rows) && body.rows.length === 0) {
          return jsonResponse({
            year: 2026,
            quarter: 4,
            savedOperators: 0,
            savedMonths: 0,
            rosterRevision: 'saved/2026/4/1',
            savedRosterChanges: 2,
            revisions: [],
            warnings: [],
          })
        }
        return jsonResponse({
          year: 2026,
          quarter: 4,
          savedOperators: 1,
          savedMonths: 1,
          rosterRevision: 'saved/2026/4/2',
          savedRosterChanges: 0,
          revisions: [{ operator: 'SYN-Alice', personId: 'pgp_1', planRevision: '5' }],
          warnings: [],
        })
      }
      return jsonResponse({}, 404)
    })
    restoreFetch = net.restore

    const ctrl = new AbortController()
    await fetchPgContext(ctrl.signal)
    await fetchPgOverview({ mode: 'quarter', year: 2026, quarter: 4 }, ctrl.signal)
    await fetchPgOperatorListings({ mode: 'quarter', year: 2026, quarter: 4, operator: PG_UNASSIGNED_OPERATOR, limit: 200, offset: 0 }, ctrl.signal)
    await fetchPgQuarterSheet({ year: 2026, quarter: 4 }, ctrl.signal)
    await savePgQuarterSheet(2026, 4, { note: null, rows: [{ operator: 'SYN-Alice', planRevision: '4', months: [{ month: 10, salesTarget: '100000.00', profitTarget: '15000.00' }] }] }, ctrl.signal)
    const rosterOnlySave = await savePgQuarterSheet(
      2026,
      4,
      { note: null, rows: [], roster: { rosterRevision: 'seed/2026/4', add: ['SYN-Cara'], remove: ['SYN-Bob'] } },
      ctrl.signal,
    )

    assert.equal(net.calls[0]!.url, '/api/performance-goals/context')
    assert.equal(net.calls[1]!.url, '/api/performance-goals/overview?mode=quarter&year=2026&quarter=4')
    assert.ok(net.calls[2]!.url.includes('operator=__unassigned__') && !net.calls[2]!.url.includes('month='))
    assert.equal(net.calls[3]!.url, '/api/performance-goals/quarter-sheet?year=2026&quarter=4')
    assert.equal(net.calls[4]!.url, '/api/performance-goals/quarter-sheet/2026/4')
    assert.deepEqual(Object.keys((net.calls[4]!.body ?? {}) as Record<string, unknown>).sort(), ['note', 'rows'])
    assert.deepEqual(Object.keys((net.calls[5]!.body ?? {}) as Record<string, unknown>).sort(), ['note', 'roster', 'rows'])
    assert.equal(rosterOnlySave.savedOperators, 0)
    assert.equal(rosterOnlySave.savedMonths, 0)
    assert.equal(rosterOnlySave.rosterRevision, 'saved/2026/4/1')
    assert.equal(rosterOnlySave.savedRosterChanges, 2)
  })

  it('decodes complete, empty and inherited rosters, rejects invalid roster fields, and keeps decimal-string checks', () => {
    const completeSheet = parsePgQuarterSheet(synQuarterSheet())
    assert.equal(completeSheet.roster.rosterRevision, 'saved/2026/4/2')
    assert.equal(completeSheet.roster.active.length, 2)
    assert.equal(completeSheet.roster.removed[0]!.operator, 'SYN-Former')
    assert.equal(completeSheet.roster.candidates[0]!.isNew, true)
    assert.equal(completeSheet.availableRows[0]!.planRevision, '3')

    const emptySheet = parsePgQuarterSheet(
      synQuarterSheet({
        roster: synQuarterRoster({ rosterRevision: 'saved/2026/4/3', active: [], removed: [], candidates: [] }),
        rows: [],
        availableRows: [],
      }),
    )
    assert.deepEqual(emptySheet.roster.active, [])
    assert.deepEqual(emptySheet.rows, [])
    assert.deepEqual(emptySheet.availableRows, [])

    const inheritedOverview = parsePgOverview(
      synOverview({
        period: synPeriod({ mode: 'year', quarter: null, month: null, startDate: '2026-01-01', endDate: '2026-12-31' }),
        listingCount: 19,
        rosters: [
          synQuarterRoster({ quarter: 1, rosterRevision: 'seed/2026/1', removed: [] }),
          synQuarterRoster({ quarter: 2, rosterRevision: 'saved/2026/2/1' }),
          synQuarterRoster({ quarter: 3, rosterRevision: 'inherited/2026/3/2026/2/1', removed: [] }),
          synQuarterRoster({ quarter: 4, rosterRevision: 'inherited/2026/4/2026/2/1', removed: [] }),
        ],
      }),
    )
    assert.equal(inheritedOverview.listingCount, 19)
    assert.equal(inheritedOverview.rosters.length, 4)
    assert.equal(inheritedOverview.rosters[2]!.rosterRevision, 'inherited/2026/3/2026/2/1')

    assert.throws(() => parsePgOverview(synOverview({ listingCount: -1 })), /listingCount/)
    assert.throws(() => parsePgOverview(synOverview({ rosters: 'bad' })), /rosters/)
    assert.throws(
      () => parsePgQuarterSheet(synQuarterSheet({ roster: synQuarterRoster({ rosterRevision: '  ' }) })),
      /rosterRevision/,
    )
    assert.throws(
      () => parsePgQuarterSheet(synQuarterSheet({ roster: synQuarterRoster({ quarter: 5 }) })),
      /quarter/,
    )
    assert.throws(
      () =>
        parsePgQuarterSheet(
          synQuarterSheet({ roster: synQuarterRoster({ active: [{ operator: 'SYN-Alice', listingCount: -2, isNew: false }] }) }),
        ),
      /listingCount/,
    )
    assert.throws(
      () =>
        parsePgQuarterSheet(
          synQuarterSheet({ roster: synQuarterRoster({ candidates: [{ operator: 'SYN-Cara', listingCount: 1, isNew: 'yes' }] }) }),
        ),
      /isNew/,
    )
    assert.throws(
      () =>
        parsePgQuarterSheet(
          synQuarterSheet({
            availableRows: [
              {
                ...(synQuarterSheet().availableRows as Record<string, unknown>[])[0],
                months: [{ month: 10, salesTarget: 50000, profitTarget: '7500.00', conflicted: false }],
              },
            ],
          }),
        ),
      /expected string/,
    )
    assert.throws(
      () =>
        parsePgSaveResponse({
          year: 2026,
          quarter: 4,
          savedOperators: 0,
          savedMonths: 0,
          rosterRevision: '',
          savedRosterChanges: 0,
          revisions: [],
          warnings: [],
        }),
      /rosterRevision/,
    )
    assert.throws(
      () =>
        parsePgSaveResponse({
          year: 2026,
          quarter: 4,
          savedOperators: 0,
          savedMonths: 0,
          rosterRevision: 'saved/2026/4/1',
          savedRosterChanges: -1,
          revisions: [],
          warnings: [],
        }),
      /savedRosterChanges/,
    )
  })
})

// ---------------------------------------------------------------- 4. i18n, SSR presentation, Home Monthly 万元 sync & guardrails
describe('i18n parity, SSR rendering, Home Monthly 万元 sync and source guardrails', () => {
  it('renames navigation & page title to 业绩管理 and keeps 100% en / zh-CN key parity', () => {
    assert.deepEqual(Object.keys(zhCNGoals).sort(), Object.keys(enGoals).sort())
    assert.equal(t('nav.performanceGoals'), '业绩管理')
    assert.equal(t('pg.title'), '业绩管理')
    assert.equal(t('opov.monthly.goalsLink'), '业绩管理')
    const goalsGroup = NAVIGATION.find((g) => g.labelKey === 'nav.group.goals')!
    assert.equal(goalsGroup.entries.length, 1)

    const chartOpt = monthBreakdownChartOption(parsePgOverview(synOverview()).months, 'sales')
    assert.ok(Array.isArray(chartOpt.series) && chartOpt.series.length === 2)
  })

  it('renders PgAuditChange in 万 with exact ¥ tooltips', async () => {
    const row: PgAuditRow = {
      auditId: 2,
      occurredAt: '2026-11-15T12:00:00Z',
      actor: 'admin',
      action: 'targetsSaved',
      year: 2026,
      month: null,
      personId: 'pgp_1',
      personDisplayName: 'SYN-Alice',
      relatedPersonId: null,
      relatedPersonDisplayName: null,
      revision: 2,
      reason: null,
      before: { cells: [{ month: 10, cell: { SalesTarget: '100000.00', ProfitTarget: '10000.00' } }] },
      after: { cells: [{ month: 10, cell: { SalesTarget: '125000.00', ProfitTarget: '18500.00' } }] },
    }
    const html = await renderToString(createSSRApp({ render: () => h(PgAuditChange, { row }) }))
    assert.ok(html.includes('10 万') && html.includes('12.5 万'), html)
    assert.ok(html.includes('¥100,000.00') && html.includes('¥125,000.00'), html)
  })

  it('renders OpsMonthlyProgress in 万元 with exact ¥ tooltips and hides internal opaque IDs', async () => {
    const monthlyData: OpsMonthlyResponse = {
      filters: { month: '2026-11', category: 'all', shop: 'all' },
      currency: 'CNY',
      actualRange: { startDate: '2026-11-01', endDate: '2026-11-14' },
      comparisonState: 'toDateProgress',
      dataStatus: 'available',
      overall: {
        sales: '125000.00',
        netProfit: '25000.00',
        netProfitRate: '0.200000',
        units: '500',
        adSpend: '8500.00',
        tacos: '0.068000',
        salesTarget: '200000.00',
        netProfitTarget: '40000.00',
        salesCompletionRate: '0.625000',
        netProfitCompletionRate: '0.625000',
      },
      operators: [
        {
          id: 'pgp_01abcdef1234567890abcdef12345678',
          name: 'SYN-Internal',
          assignmentStatus: 'assigned',
          hasMonthlyTarget: true,
          targetScopeMatches: true,
          actualState: 'complete',
          knownActuals: { sales: '125000.00', netProfit: '25000.00' },
          metrics: {
            sales: '125000.00',
            netProfit: '25000.00',
            netProfitRate: '0.200000',
            units: '500',
            adSpend: '8500.00',
            tacos: '0.068000',
            salesTarget: '200000.00',
            netProfitTarget: '40000.00',
            salesCompletionRate: '0.625000',
            netProfitCompletionRate: '0.625000',
          },
        },
        {
          id: 'op:zhangsan',
          name: '张三',
          assignmentStatus: 'assigned',
          hasMonthlyTarget: false,
          targetScopeMatches: true,
          actualState: 'partialCoverage',
          knownActuals: { sales: '45.00', netProfit: '-300.00' },
          metrics: {
            sales: null,
            netProfit: null,
            netProfitRate: null,
            units: '2',
            adSpend: null,
            tacos: null,
            salesTarget: null,
            netProfitTarget: null,
            salesCompletionRate: null,
            netProfitCompletionRate: null,
          },
        },
        {
          id: 'SYN-P1',
          name: 'Synthetic owner',
          assignmentStatus: 'assigned',
          hasMonthlyTarget: true,
          targetScopeMatches: true,
          actualState: 'notStarted',
          knownActuals: { sales: null, netProfit: null },
          metrics: {
            sales: null,
            netProfit: null,
            netProfitRate: null,
            units: null,
            adSpend: null,
            tacos: null,
            salesTarget: '0.00',
            netProfitTarget: null,
            salesCompletionRate: null,
            netProfitCompletionRate: null,
          },
        },
        {
          id: '__unassigned__',
          name: '',
          assignmentStatus: 'unassigned',
          hasMonthlyTarget: false,
          targetScopeMatches: false,
          actualState: 'unknown',
          knownActuals: { sales: null, netProfit: null },
          metrics: {
            sales: null,
            netProfit: null,
            netProfitRate: null,
            units: null,
            adSpend: null,
            tacos: null,
            salesTarget: null,
            netProfitTarget: null,
            salesCompletionRate: null,
            netProfitCompletionRate: null,
          },
        },
      ],
      targetsStatus: 'configured',
      personnelStatus: 'available',
      coverage: { startDate: '2026-11-01', endDate: '2026-11-14', missingDates: [] },
      warnings: [],
    }

    const app = createSSRApp({
      render: () =>
        h(OpsMonthlyProgress, {
          anchor: { month: '2026-11', independentOfPeriod: false },
          status: 'ok',
          data: monthlyData,
          errorText: null,
        }),
    })
    app.component(
      'RouterLink',
      defineComponent({
        props: ['to'],
        setup(_, { slots }) {
          return () => h('a', { href: '/goals/performance' }, slots.default?.())
        },
      }),
    )
    const html = await renderToString(app)

    assert.ok(html.includes('万元') && !html.includes('>CNY<') && !html.includes('· CNY ·'), 'unit badges show 万元')
    assert.ok(html.includes('业绩管理'), 'links to 业绩管理')
    assert.ok(html.includes('12.5 万') && html.includes('20 万') && html.includes('0.85 万') && html.includes('-0.03 万'), html)
    assert.ok(html.includes('title="¥125,000.00"') && html.includes('title="¥200,000.00"') && html.includes('title="¥45.00"'), 'exact ¥ tooltips kept')
    assert.ok(!html.includes('>pgp_01abcdef') && !html.includes('>op:zhangsan<') && !html.includes('>__unassigned__<'), 'internal opaque IDs hidden')
    assert.ok(html.includes('>SYN-P1<'), 'external non-opaque ID kept visible')
    assert.ok(html.includes('data-operator-id="__unassigned__"') && html.includes('data-operator-id="pgp_01abcdef1234567890abcdef12345678"'))
  })

  it('keeps PerformanceGoalsView on a single dense data PageFrame with zero polling/storage and retired files removed', () => {
    const retired = [
      'PgMonthlyPanel.vue',
      'PgPlanPanel.vue',
      'PgPeopleSection.vue',
      'PgRosterSection.vue',
      'PgTransferDialog.vue',
      'PgTransferredCell.vue',
      'PgAuditPanel.vue',
      'PgNameSelect.vue',
      'PgCompletionBar.vue',
      'pgPeriod.ts',
    ]
    for (const file of retired) {
      assert.equal(`../src/views/goals/${file}` in goalSources, false, `retired file must be deleted: ${file}`)
    }
    assert.equal('./performance-goals-monthly.test.ts' in goalSources, false)

    const goalFiles = Object.entries(goalSources).filter(([key]) => key.startsWith('../src/views/goals/'))
    assert.ok(goalFiles.length >= 10)
    for (const [path, text] of goalFiles) {
      assert.doesNotMatch(text, /\b(?:setInterval|localStorage|sessionStorage|indexedDB)\b/, `${path}: forbidden side-effect API`)
    }

    const viewSrc = goalSources['../src/views/goals/PerformanceGoalsView.vue']!
    assert.equal((viewSrc.match(/<PageFrame\b/g) ?? []).length, 1)
    assert.match(viewSrc, /<PageFrame\s+dense\s+layout="data"/)
    assert.ok(typeof PerformanceGoalsView === 'object')
  })
})
