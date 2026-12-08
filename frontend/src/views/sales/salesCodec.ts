// Sales URL scheme (DESIGN_APPROVAL 1.2). Opus-owned.
import type { LocationQuery } from 'vue-router'
import type { ScopeChip } from '../../components/layout/scope'
import type { QueryCodec, QueryIssue } from '../../composables/useQueryState'
import { t } from '../../i18n'
import { DATE_PRESETS, DEFAULT_PAGE_SIZE, PAGE_SIZES, type SortDirection } from '../../types/common'
import {
  SALES_DISPLAY_CURRENCIES,
  type SalesQuery,
  type SalesSortField,
  type SalesSourceKey,
  type SalesTermField,
} from '../../types/sales'
import { localTodayIso, resolvePreset, validateDateRange } from '../../utils/dates'
import {
  readBool,
  readEnum,
  readInt,
  readList,
  readString,
  writeBool,
  writeInt,
  writeList,
  writeString,
} from '../../utils/queryCodec'

const SOURCES: readonly SalesSourceKey[] = ['salesAnalysis', 'productAnalyzeMultiIndex']
const SORT_FIELDS: readonly SalesSortField[] = [
  'asin', 'sku', 'netProfit', 'netMargin', 'units', 'sales', 'actualSales', 'orders', 'organicOrders', 'adOrders', 'impressions',
  'clicks', 'ctr', 'cvr', 'adSpend', 'cpc', 'acos', 'acoas', 'refunds', 'refundRate', 'refundAmount', 'returns', 'returnRate',
]
const DIRECTIONS: readonly SortDirection[] = ['asc', 'desc']
const TERM_FIELDS: readonly SalesTermField[] = ['asin', 'sku']

/** Maximum ASIN/SKU lines accepted in one query (design limit; server may enforce its own). */
export const MAX_TERMS = 200

export function salesDefaults(): SalesQuery {
  const range = resolvePreset('last30', false)
  return {
    source: 'salesAnalysis',
    preset: 'last30',
    startDate: range?.start ?? '',
    endDate: range?.end ?? '',
    includeToday: false,
    siteIds: [],
    shopIds: [],
    ownerIds: [],
    categoryIds: [],
    termField: 'asin',
    asinSkuTerms: [],
    displayCurrency: 'CNY',
    comparisonEnabled: false,
    sort: { field: 'sales', direction: 'desc' },
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
  }
}

/** Splits the input (one term per line, or separated by commas / semicolons / tabs) into trimmed, de-duplicated terms. */
export function parseTerms(text: string): string[] {
  return [...new Set(text.split(/[\r\n,;\t\uff0c\uff1b]+/).map((term) => term.trim()).filter((term) => term.length > 0))]
}

function decode(q: LocationQuery): SalesQuery {
  const d = salesDefaults()
  const preset = readEnum(q, 'preset', DATE_PRESETS, d.preset)
  const includeToday = readBool(q, 'today', d.includeToday)
  const resolved = preset === 'custom' ? null : resolvePreset(preset, includeToday)
  const sortField = readEnum<SalesSortField | ''>(q, 'sort', [...SORT_FIELDS, ''], 'sales')
  return {
    source: readEnum(q, 'source', SOURCES, d.source),
    preset,
    startDate: readString(q, 'from', resolved?.start ?? d.startDate),
    endDate: readString(q, 'to', resolved?.end ?? d.endDate),
    includeToday,
    siteIds: readList(q, 'sites'),
    shopIds: readList(q, 'shops'),
    ownerIds: readList(q, 'owners'),
    categoryIds: readList(q, 'cats'),
    termField: readEnum(q, 'tf', TERM_FIELDS, d.termField),
    asinSkuTerms: parseTerms(readString(q, 'terms')),
    displayCurrency: readEnum(q, 'cur', SALES_DISPLAY_CURRENCIES, d.displayCurrency),
    comparisonEnabled: readBool(q, 'cmp', d.comparisonEnabled),
    sort: sortField === '' ? null : { field: sortField, direction: readEnum(q, 'dir', DIRECTIONS, 'desc') },
    page: readInt(q, 'page', 1),
    pageSize: readInt(q, 'size', d.pageSize, 1, PAGE_SIZES),
  }
}

function encode(v: SalesQuery) {
  const d = salesDefaults()
  return {
    source: writeString(v.source, d.source),
    preset: writeString(v.preset, d.preset),
    from: v.startDate,
    to: v.endDate,
    today: writeBool(v.includeToday, d.includeToday),
    sites: writeList(v.siteIds),
    shops: writeList(v.shopIds),
    owners: writeList(v.ownerIds),
    cats: writeList(v.categoryIds),
    tf: writeString(v.termField, d.termField),
    cur: writeString(v.displayCurrency, d.displayCurrency),
    terms: v.asinSkuTerms.length > 0 ? v.asinSkuTerms.join('\n') : undefined,
    cmp: writeBool(v.comparisonEnabled, d.comparisonEnabled),
    sort: v.sort ? v.sort.field : '',
    dir: v.sort ? v.sort.direction : undefined,
    page: writeInt(v.page, 1),
    size: writeInt(v.pageSize, d.pageSize),
  }
}

function validate(v: SalesQuery): QueryIssue[] {
  const issues: QueryIssue[] = validateDateRange(v.startDate, v.endDate).map((messageKey) => ({ field: 'date', messageKey }))
  if (!v.includeToday && v.preset === 'custom' && v.endDate >= localTodayIso()) {
    // Custom ranges that reach today must opt in explicitly (AC-SAL-02).
    issues.push({ field: 'date', messageKey: 'validation.todayNotIncluded' })
  }
  if (v.asinSkuTerms.length > MAX_TERMS) issues.push({ field: 'terms', messageKey: 'validation.tooManyTerms' })
  return issues
}

/** Scope chips for an applied sales query or a server queryEcho of it (same shape). */
export function salesScopeChips(a: SalesQuery): ScopeChip[] {
  const out: ScopeChip[] = [
    { label: t('sales.sourceLabel'), value: t(`sales.source.${a.source}`) },
    { label: t('filter.dateRange'), value: `${a.startDate} - ${a.endDate}` },
    { label: t('date.includeToday'), value: a.includeToday ? t('common.yes') : t('common.no') },
  ]
  if (a.siteIds.length) out.push({ label: t('filter.site'), value: t('scope.selectedCount', { count: a.siteIds.length }) })
  if (a.shopIds.length) out.push({ label: t('filter.shop'), value: t('scope.selectedCount', { count: a.shopIds.length }) })
  if (a.ownerIds.length) out.push({ label: t('filter.owner'), value: t('scope.selectedCount', { count: a.ownerIds.length }) })
  if (a.categoryIds?.length) out.push({ label: t('filter.category'), value: t('scope.selectedCount', { count: a.categoryIds.length }) })
  if (a.asinSkuTerms.length) {
    out.push({ label: a.termField === 'sku' ? t('listing.sku') : t('listing.asin'), value: t('scope.selectedCount', { count: a.asinSkuTerms.length }) })
  }
  return out
}

export const salesCodec: QueryCodec<SalesQuery> = {
  keys: ['source', 'preset', 'from', 'to', 'today', 'sites', 'shops', 'owners', 'cats', 'tf', 'terms', 'cur', 'cmp', 'sort', 'dir', 'page', 'size'],
  defaults: salesDefaults,
  decode,
  encode,
  validate,
  onApply: (v) => ({ ...v, page: 1 }),
}
