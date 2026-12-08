import { computed, ref, watch } from 'vue'
import { postJson } from '../../../api/http'
import { arr, int, oneOf, parseMetricMap, rec, str, ValidationError } from '../../../api/validate'
import { useRequest } from '../../../composables/useRequest'
import type { CampaignAddress } from '../../../types/adsWorkflow'
import type { MetricMap } from '../../../types/common'
import { addDays } from '../../../utils/dates'
import { sameQuery } from '../../../utils/stale'

export const CUMULATIVE_METRICS = ['clicks', 'cost', 'cpc', 'adOrders', 'cvr', 'cpa'] as const
export type CumulativeMetric = typeof CUMULATIVE_METRICS[number]
export type CumulativePeriod = 'selected' | 'plus7' | 'plus14' | 'plus21'
export type ExtraPeriod = Exclude<CumulativePeriod, 'selected'>
export interface CumulativeCell { state: 'present' | 'noRecord' | 'uncovered'; metrics: MetricMap<CumulativeMetric> | null }
export interface CumulativePair { current: CumulativeCell; global: CumulativeCell }
export interface CumulativeScope {
  kind: 'adGroups' | 'targets' | 'globalTerms'
  address: CampaignAddress
  appliedCurrency: string
  adGroupId: string | null
  asin: string | null
  aggregate: boolean
  rowKeys: string[]
  relatedCampaignIds: string[]
  revision: number
}
interface CumulativeRequest { scope: CumulativeScope; offsets: number[] }
interface CumulativeResponse {
  periods: Array<{ offset: number; start: string; end: string; coverage: 'complete' | 'partial' | 'unavailable' }>
  rows: Record<string, Partial<Record<ExtraPeriod, CumulativeCell | CumulativePair>>>
}

export function cumulativeRange(start: string, end: string, period: CumulativePeriod): { start: string; end: string } {
  const offset = period === 'selected' ? 0 : period === 'plus7' ? 7 : period === 'plus14' ? 14 : 21
  return { start: addDays(start, -offset), end }
}

function parseCell(raw: unknown, path: string): CumulativeCell {
  const value = rec(raw, path)
  const state = oneOf(value.state, `${path}.state`, ['present', 'noRecord', 'uncovered'] as const)
  if (state === 'present') {
    if (value.metrics == null) throw new ValidationError(`${path}.metrics`, 'metrics when present')
    return { state, metrics: parseMetricMap(value.metrics, `${path}.metrics`, CUMULATIVE_METRICS) }
  }
  if (value.metrics != null) throw new ValidationError(`${path}.metrics`, 'null when not present')
  return { state, metrics: null }
}

export function parseCumulative(raw: unknown, request: CumulativeRequest): CumulativeResponse {
  const value = rec(raw, '$')
  if (str(value.appliedCurrency, '$.appliedCurrency') !== request.scope.appliedCurrency) throw new ValidationError('$.appliedCurrency', 'the current report currency')
  const periods = arr(value.periods, '$.periods', (entry, path) => {
    const period = rec(entry, path)
    return { offset: int(period.offset, `${path}.offset`), start: str(period.start, `${path}.start`), end: str(period.end, `${path}.end`), coverage: oneOf(period.coverage, `${path}.coverage`, ['complete', 'partial', 'unavailable'] as const) }
  })
  if (periods.length !== request.offsets.length || request.offsets.some(offset => !periods.some(period => period.offset === offset && period.start === addDays(request.scope.address.startDate, -offset) && period.end === request.scope.address.endDate))) {
    throw new ValidationError('$.periods', 'the requested cumulative periods')
  }
  const source = rec(value.rows, '$.rows')
  const rows: CumulativeResponse['rows'] = {}
  for (const key of request.scope.rowKeys) {
    const row = rec(source[key], `$.rows[${key}]`)
    const cells: Partial<Record<ExtraPeriod, CumulativeCell | CumulativePair>> = {}
    for (const offset of request.offsets) {
      const id = `plus${offset}` as ExtraPeriod
      if (request.scope.kind === 'globalTerms') {
        const pair = rec(row[id], `$.rows[${key}].${id}`)
        cells[id] = { current: parseCell(pair.current, `${id}.current`), global: parseCell(pair.global, `${id}.global`) }
      } else cells[id] = parseCell(row[id], `$.rows[${key}].${id}`)
    }
    rows[key] = cells
  }
  return { periods, rows }
}

async function fetchCumulative(request: CumulativeRequest, signal: AbortSignal): Promise<CumulativeResponse> {
  const { scope, offsets } = request
  return postJson(`/ads/campaigns/${encodeURIComponent(scope.address.marketId)}/${encodeURIComponent(scope.address.campaignId)}/cumulative-comparison/query`, {
    signal,
    body: { kind: scope.kind, startDate: scope.address.startDate, endDate: scope.address.endDate, displayCurrency: scope.appliedCurrency,
      adGroupId: scope.adGroupId, asin: scope.asin, aggregate: scope.aggregate, rowKeys: scope.rowKeys, offsets, relatedCampaignIds: scope.relatedCampaignIds },
  }, raw => parseCumulative(raw, request))
}

export function useCumulativeComparison(source: () => CumulativeScope | null) {
  const enabled = ref(false)
  const plus14 = ref(true)
  const plus21 = ref(false)
  const shown = computed<CumulativePeriod[]>(() => ['selected', 'plus7', ...(plus14.value ? ['plus14' as const] : []), ...(plus21.value ? ['plus21' as const] : [])])
  const query = computed<CumulativeRequest | null>(() => {
    const scope = source()
    return enabled.value && scope && scope.rowKeys.length > 0 ? { scope, offsets: [7, ...(plus14.value ? [14] : []), ...(plus21.value ? [21] : [])] } : null
  })
  const request = useRequest(fetchCumulative)
  watch(() => JSON.stringify(query.value), () => {
    if (query.value) void request.run(query.value)
    else request.reset()
  }, { immediate: true })
  const data = computed(() => request.phase.value === 'success' && sameQuery(request.dataParams.value, query.value) ? request.data.value : null)
  function toggle(value: boolean): void {
    if (value && !enabled.value) { plus14.value = true; plus21.value = false }
    enabled.value = value
  }
  function cell(key: string, period: ExtraPeriod, population?: 'current' | 'global'): CumulativeCell | null {
    const value = data.value?.rows[key]?.[period]
    if (!value) return null
    return 'state' in value ? value : population ? value[population] : null
  }
  return { enabled, plus14, plus21, shown, request, data, toggle, cell }
}
