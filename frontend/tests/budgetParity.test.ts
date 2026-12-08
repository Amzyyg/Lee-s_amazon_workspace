// Focused checks for the F-ADV-53 budget-usage binding (DESIGN_APPROVAL_V1_2 4.3, B2 BudgetUsageQueries.BuildPeriod).
// The fixtures model the ACTUAL backend output: the day list is the fixed calendar range, paired days are only
// `ratio` and `zeroBudget`, a conflicting day is `invalidInput` with both operands unknown and no missing entry, a
// cost-missing/budget-zero day is both a missing-cost and a zero-budget date, and a negative operand keeps its day in
// the missing list while the day is `invalidInput`. These fixtures prove only these fixtures; no real HTTP ran.
import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { fetchBudgetUsage } from '../src/api/advertising'
import { ApiError } from '../src/api/http'
import type { BudgetUsageQuery } from '../src/types/adsParity'
import { itemBody, jsonResponse, missing, present, stubFetch, zero } from './helpers'

let restore: (() => void) | null = null
afterEach(() => {
  restore?.()
  restore = null
})

const signal = (): AbortSignal => new AbortController().signal

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise
  } catch (caught) {
    assert.ok(caught instanceof ApiError)
    return caught
  }
  throw new Error('expected failure')
}

const request: BudgetUsageQuery = {
  displayCurrency: 'original',
  marketId: 'SYN-M1',
  campaignId: 'SYN-C1',
  startDate: '2026-01-01',
  endDate: '2026-01-03',
  comparison: true,
}

// B2 always echoes the full query, including the path identity.
const fullEcho = { marketId: request.marketId, campaignId: request.campaignId, startDate: request.startDate, endDate: request.endDate, comparison: request.comparison }

/** One B2 day row: `cost`/`budget` are MetricValue, `usage.value` exists only for a ratio. */
const day = (
  date: string,
  cost: { value: string | null; state: string },
  budget: { value: string | null; state: string },
  usage: { value: string | null; state: string },
) => ({ date, cost, budget, budgetSourceDate: budget.state === 'missing' ? null : date, usage })

const ratioDay = (date: string) => day(date, present('10.00'), present('100.00'), { value: '0.1000', state: 'ratio' })

const period = (overrides: Record<string, unknown> = {}) => ({
  period: { start: '2026-01-01', end: '2026-01-03' },
  expectedDays: 3,
  pairedDays: 3,
  missingCostDates: [],
  missingBudgetDates: [],
  zeroBudgetDates: [],
  invalidDates: [],
  sumCost: present('30.00'),
  sumBudget: present('300.00'),
  usage: { value: '0.1000', state: 'ratio' },
  days: [ratioDay('2026-01-01'), ratioDay('2026-01-02'), ratioDay('2026-01-03')],
  ...overrides,
})

const previousPeriod = () =>
  period({
    period: { start: '2025-12-29', end: '2025-12-31' },
    days: [ratioDay('2025-12-29'), ratioDay('2025-12-30'), ratioDay('2025-12-31')],
  })

const item = (overrides: Record<string, unknown> = {}) => ({
  marketId: request.marketId,
  campaignId: request.campaignId,
  currency: 'USD',
  timezone: 'Asia/Shanghai',
  current: period(),
  previous: previousPeriod(),
  periodUsageComparison: { current: '0.1000', previous: '0.0800', baselineState: 'present', absoluteChange: '0.0200', relativeChange: '0.25' },
  // The last known daily budget is a separate reference value; it may predate both periods.
  lastKnownDailyBudget: { value: '50.00', state: 'present', asOfDate: '2025-06-01' },
  ...overrides,
})

const body = (overrides: Record<string, unknown> = {}, echo: Record<string, unknown> = fullEcho) =>
  itemBody(item(overrides), echo)

describe('budget usage adapter vs actual B2 output (BIND F-ADV-53)', () => {
  it('uses the durable address, requires the full echo identity and the aligned previous period, and keeps the old budget separate', async () => {
    const stub = stubFetch(() => jsonResponse(body()))
    restore = stub.restore
    const response = await fetchBudgetUsage(request, signal())
    const url = stub.calls[0]?.url ?? ''
    assert.ok(url.includes('/ads/campaigns/SYN-M1/SYN-C1/budget-usage'))
    assert.ok(url.includes('startDate=2026-01-01'))
    assert.ok(url.includes('endDate=2026-01-03'))
    assert.ok(url.includes('comparison=true'))
    assert.equal(response.item?.current.period.start, '2026-01-01')
    // The last known budget predates both periods and never feeds usage.
    assert.equal(response.item?.lastKnownDailyBudget.value, '50.00')
    assert.equal(response.item?.lastKnownDailyBudget.asOfDate, '2025-06-01')
    assert.equal(response.item?.current.usage.value, '0.1000')
    stub.restore()

    // B2 always echoes marketId/campaignId: a missing echo identity is not accepted.
    let missingEcho = stubFetch(() => jsonResponse(body({}, { startDate: request.startDate, endDate: request.endDate, comparison: true })))
    assert.equal((await failure(fetchBudgetUsage(request, signal()))).kind, 'invalid')
    missingEcho.restore()
    // A requested comparison either returns the aligned previous period or is rejected before the 200.
    missingEcho = stubFetch(() => jsonResponse(body({ previous: null, periodUsageComparison: null })))
    restore = missingEcho.restore
    assert.equal((await failure(fetchBudgetUsage(request, signal()))).kind, 'invalid')
  })

  it('treats a conflicting duplicate day as invalidInput with no operands, no missing entry and no paired day', async () => {
    // 2026-01-01 and 2026-01-02 are conflicting duplicates; 2026-01-03 has a real ratio.
    const current = period({
      pairedDays: 1,
      invalidDates: ['2026-01-01', '2026-01-02'],
      missingCostDates: [],
      missingBudgetDates: [],
      days: [
        day('2026-01-01', missing(), missing(), { value: null, state: 'invalidInput' }),
        day('2026-01-02', missing(), missing(), { value: null, state: 'invalidInput' }),
        ratioDay('2026-01-03'),
      ],
      sumCost: present('10.00'),
      sumBudget: present('100.00'),
    })
    let stub = stubFetch(() => jsonResponse(body({ current })))
    restore = stub.restore
    const response = await fetchBudgetUsage(request, signal())
    assert.equal(response.item?.current.days[0]?.usage.state, 'invalidInput')
    assert.equal(response.item?.current.days[0]?.cost.value, null)
    assert.equal(response.item?.current.days[0]?.budget.value, null)
    assert.equal(response.item?.current.pairedDays, 1)
    assert.deepEqual(response.item?.current.invalidDates, ['2026-01-01', '2026-01-02'])
    assert.deepEqual(response.item?.current.missingCostDates, [])
    assert.deepEqual(response.item?.current.missingBudgetDates, [])
    stub.restore()

    // A conflict day must not also appear in a missing list.
    stub = stubFetch(() => jsonResponse(body({ current: { ...current, missingCostDates: ['2026-01-01'] } })))
    restore = stub.restore
    assert.equal((await failure(fetchBudgetUsage(request, signal()))).kind, 'invalid')
  })

  it('accepts the real overlap shapes: cost-missing with a zero budget, and a negative budget with a missing cost', async () => {
    // 2026-01-01: cost missing, budget zero -> missingCost state, listed in both missingCostDates and zeroBudgetDates.
    // 2026-01-02: cost missing, budget negative -> invalidInput, listed in invalidDates and missingCostDates.
    // 2026-01-03: a real ratio, the only paired day.
    const current = period({
      pairedDays: 1,
      missingCostDates: ['2026-01-01', '2026-01-02'],
      missingBudgetDates: [],
      zeroBudgetDates: ['2026-01-01'],
      invalidDates: ['2026-01-02'],
      days: [
        day('2026-01-01', missing(), zero(), { value: null, state: 'missingCost' }),
        day('2026-01-02', missing(), present('-100.00'), { value: null, state: 'invalidInput' }),
        ratioDay('2026-01-03'),
      ],
      sumCost: present('10.00'),
      sumBudget: present('100.00'),
    })
    const stub = stubFetch(() => jsonResponse(body({ current })))
    restore = stub.restore
    const response = await fetchBudgetUsage(request, signal())
    const current_ = response.item?.current
    assert.equal(current_?.days[0]?.usage.state, 'missingCost')
    assert.deepEqual(current_?.zeroBudgetDates, ['2026-01-01'])
    assert.deepEqual(current_?.missingCostDates, ['2026-01-01', '2026-01-02'])
    assert.equal(current_?.days[1]?.usage.state, 'invalidInput')
    assert.deepEqual(current_?.invalidDates, ['2026-01-02'])
    assert.deepEqual(current_?.missingBudgetDates, [])
    // Only the ratio day is paired; neither overlap day contributes a ratio or a sum.
    assert.equal(current_?.pairedDays, 1)
    assert.equal(current_?.days[0]?.usage.value, null)
    assert.equal(current_?.days[1]?.usage.value, null)
  })
})
