// Overview anomalies URL codec. Keys: tab, region, asin, rule, page, size. Defaults never appear in the URL.
// The ASIN filter is a trimmed UPPER-CASE literal substring (max 50), exactly what the request carries, so the server
// echo can mirror it. The rule is validated against the selected tab (an inapplicable rule falls back to "all").
import type { QueryCodec, QueryIssue } from '../../composables/useQueryState'
import {
  ANOMALY_ASIN_MAX,
  ANOMALY_DEFAULT_PAGE_SIZE,
  ANOMALY_PAGE_SIZES,
  ANOMALY_REGION_FILTERS,
  ANOMALY_RULES,
  ANOMALY_SECTIONS,
  type AnomalyQuery,
  type AnomalySection,
} from '../../types/anomalies'
import { readEnum, readInt, readString, writeInt, writeString } from '../../utils/queryCodec'

/** Contract bound: page is >= 1; the UI caps the URL value like the other paged pages. */
const MAX_PAGE = 100000

export function normalizeAsin(value: string): string {
  return value.trim().toUpperCase()
}

/** 'all' followed by the rule codes that apply to the section, in contract order. */
export function ruleFilters(section: AnomalySection): readonly string[] {
  return ['all', ...ANOMALY_RULES[section]]
}

export const anomaliesCodec: QueryCodec<AnomalyQuery> = {
  keys: ['tab', 'region', 'asin', 'rule', 'page', 'size'],
  defaults: () => ({ section: 'turnover', region: 'all', asin: '', rule: 'all', page: 1, pageSize: ANOMALY_DEFAULT_PAGE_SIZE }),
  decode: (query) => {
    const section = readEnum(query, 'tab', ANOMALY_SECTIONS, 'turnover')
    return {
      section,
      region: readEnum(query, 'region', ANOMALY_REGION_FILTERS, 'all'),
      asin: normalizeAsin(readString(query, 'asin')).slice(0, ANOMALY_ASIN_MAX),
      rule: readEnum(query, 'rule', ruleFilters(section), 'all'),
      page: Math.min(readInt(query, 'page', 1), MAX_PAGE),
      pageSize: readInt(query, 'size', ANOMALY_DEFAULT_PAGE_SIZE, 1, ANOMALY_PAGE_SIZES),
    }
  },
  encode: (value) => ({
    tab: writeString(value.section, 'turnover'),
    region: writeString(value.region, 'all'),
    asin: writeString(value.asin, ''),
    rule: writeString(value.rule, 'all'),
    page: writeInt(value.page, 1),
    size: writeInt(value.pageSize, ANOMALY_DEFAULT_PAGE_SIZE),
  }),
  validate: (value) => {
    const issues: QueryIssue[] = []
    if (normalizeAsin(value.asin).length > ANOMALY_ASIN_MAX) issues.push({ field: 'asin', messageKey: 'anomalies.validation.asinTooLong' })
    return issues
  },
  // Any change of the scope starts again at page 1; paging itself is applied with patchApplied.
  onApply: (value) => ({ ...value, asin: normalizeAsin(value.asin), page: 1 }),
}
