// Term analysis URL scheme (DESIGN_APPROVAL 1.2). Opus-owned.
import type { LocationQuery } from 'vue-router'
import type { ScopeChip } from '../../components/layout/scope'
import type { QueryCodec, QueryIssue } from '../../composables/useQueryState'
import { t } from '../../i18n'
import type { CampaignMetricKey, TermItem, TermScope, TermSortField, TermTab, SelectionItem } from '../../types/advertising'
import {
  DEFAULT_WINDOW_METRICS,
  IDENTITY_MODES,
  MAX_WINDOW_METRICS,
  TERM_WINDOW_KEYS,
  WINDOW_METRIC_KEYS,
  type AsinScopeOptions,
  type IdentityMode,
} from '../../types/adsParity'
import { DEFAULT_DISPLAY_CURRENCY, DISPLAY_CURRENCIES, type DisplayCurrency } from '../../types/currency'
import { DATE_PRESETS, DEFAULT_PAGE_SIZE, PAGE_SIZES, type SortDirection, type SortSpec } from '../../types/common'
import { resolvePreset, validateDateRange } from '../../utils/dates'
import {
  readBool,
  readEnum,
  readInt,
  readList,
  readNullableString,
  readString,
  writeBool,
  writeInt,
  writeList,
  writeString,
} from '../../utils/queryCodec'

export interface TermUrlState extends TermScope {
  tab: TermTab
  groupKey: string | null
  sort: SortSpec<TermSortField> | null
  page: number
  pageSize: number
  /** v1.2 `asin` (draft scope; Apply writes it). null = none chosen; a single advertised ASIN resolves on the server. */
  selectedAsin: string | null
  /** v1.2 `ident` (view selector, applies at once; search terms only). */
  identityMode: IdentityMode
  /** v1.2 `win` (view selector, applies at once; search terms only). */
  windowsOn: boolean
  /** v1.2 `wm` (1..3 metrics shown per window). */
  windowMetrics: CampaignMetricKey[]
  /** `cur`: requested money presentation of the items (draft scope; Apply writes it). */
  currency: DisplayCurrency
}

const TABS: readonly TermTab[] = ['targets', 'searchTerms', 'queryCompare']
const BASE_SORT_FIELDS: ReadonlyArray<CampaignMetricKey | 'text'> = ['text', 'impressions', 'clicks', 'cost', 'adOrders', 'adSales', 'ctr', 'cvr', 'acos', 'cpc']
/** v1.2: `<window>.<metric>` sorts, accepted only while windows are on. */
export const WINDOW_SORT_FIELDS: readonly TermSortField[] = TERM_WINDOW_KEYS.flatMap((w) =>
  WINDOW_METRIC_KEYS.map((m) => `${w}.${m}` as TermSortField),
)
const SORT_FIELDS: readonly TermSortField[] = [...BASE_SORT_FIELDS, ...WINDOW_SORT_FIELDS]
const DIRECTIONS: readonly SortDirection[] = ['asc', 'desc']
const DEFAULT_SORT: SortSpec<TermSortField> = { field: 'cost', direction: 'desc' }

export function isWindowSort(sort: SortSpec<TermSortField> | null): boolean {
  return sort !== null && sort.field.includes('.')
}

function readWindowMetrics(q: LocationQuery): CampaignMetricKey[] {
  const picked = readList(q, 'wm').filter((v): v is CampaignMetricKey => (WINDOW_METRIC_KEYS as readonly string[]).includes(v))
  const unique = [...new Set(picked)].slice(0, MAX_WINDOW_METRICS)
  return unique.length > 0 ? unique : [...DEFAULT_WINDOW_METRICS]
}

export function termDefaults(): TermUrlState {
  const range = resolvePreset('last30', false)
  return {
    preset: 'last30',
    startDate: range?.start ?? '',
    endDate: range?.end ?? '',
    shopIds: [],
    siteIds: [],
    marketId: null,
    campaignId: null,
    keywordText: '',
    tab: 'targets',
    groupKey: null,
    sort: { ...DEFAULT_SORT },
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    selectedAsin: null,
    identityMode: 'separate',
    windowsOn: false,
    windowMetrics: [...DEFAULT_WINDOW_METRICS],
    currency: DEFAULT_DISPLAY_CURRENCY,
  }
}

function decode(q: LocationQuery): TermUrlState {
  const d = termDefaults()
  const preset = readEnum(q, 'preset', DATE_PRESETS, d.preset)
  const resolved = preset === 'custom' ? null : resolvePreset(preset, false)
  const tab = readEnum(q, 'tab', TABS, d.tab)
  // `win` is kept across tabs (it only renders on Search terms), so switching tabs never rewrites it.
  const windowsOn = readBool(q, 'win', false)
  const windowMetrics = readWindowMetrics(q)
  const rawSort = readEnum<TermSortField | ''>(q, 'sort', [...SORT_FIELDS, ''], 'cost')
  // A window sort is valid only while windows are on and its metric is one of the shown window metrics.
  const windowSortValid =
    rawSort.includes('.') && windowsOn && tab === 'searchTerms' && windowMetrics.includes(rawSort.split('.')[1] as CampaignMetricKey)
  const sortField: TermSortField | '' = rawSort.includes('.') && !windowSortValid ? DEFAULT_SORT.field : rawSort
  return {
    preset,
    startDate: readString(q, 'from', resolved?.start ?? d.startDate),
    endDate: readString(q, 'to', resolved?.end ?? d.endDate),
    shopIds: readList(q, 'shops'),
    siteIds: readList(q, 'sites'),
    marketId: readNullableString(q, 'market'),
    campaignId: readNullableString(q, 'campaign'),
    keywordText: readString(q, 'kw'),
    tab,
    groupKey: readNullableString(q, 'group'),
    sort: sortField === '' ? null : { field: sortField, direction: readEnum(q, 'dir', DIRECTIONS, 'desc') },
    page: readInt(q, 'page', 1),
    pageSize: readInt(q, 'size', d.pageSize, 1, PAGE_SIZES),
    selectedAsin: readNullableString(q, 'asin'),
    identityMode: readEnum(q, 'ident', IDENTITY_MODES, d.identityMode),
    windowsOn,
    windowMetrics,
    currency: readEnum<DisplayCurrency>(q, 'cur', DISPLAY_CURRENCIES, d.currency),
  }
}

function encode(v: TermUrlState) {
  const d = termDefaults()
  return {
    preset: writeString(v.preset, d.preset),
    from: v.startDate,
    to: v.endDate,
    shops: writeList(v.shopIds),
    sites: writeList(v.siteIds),
    market: writeString(v.marketId),
    campaign: writeString(v.campaignId),
    kw: writeString(v.keywordText),
    tab: writeString(v.tab, d.tab),
    group: writeString(v.groupKey),
    sort: v.sort ? v.sort.field : '',
    dir: v.sort ? v.sort.direction : undefined,
    page: writeInt(v.page, 1),
    size: writeInt(v.pageSize, d.pageSize),
    asin: writeString(v.selectedAsin),
    ident: writeString(v.identityMode, d.identityMode),
    win: writeBool(v.windowsOn, d.windowsOn),
    wm: v.windowMetrics.join(',') !== d.windowMetrics.join(',') ? writeList(v.windowMetrics) : undefined,
    cur: writeString(v.currency, d.currency),
  }
}

function validate(v: TermUrlState): QueryIssue[] {
  const issues: QueryIssue[] = validateDateRange(v.startDate, v.endDate).map((messageKey) => ({ field: 'date', messageKey }))
  if (!v.campaignId && !v.keywordText.trim()) issues.push({ field: 'campaign', messageKey: 'validation.termScopeRequired' })
  // v1.2: an ASIN scopes related campaigns of ONE current campaign. Whether it is offered by that campaign is
  // checked against the loaded ASIN options in the view (asynchronous), never by guessing here.
  if (v.selectedAsin !== null && !v.campaignId) issues.push({ field: 'asin', messageKey: 'validation.asinNeedsCampaign' })
  return issues
}

export const termCodec: QueryCodec<TermUrlState> = {
  keys: ['preset', 'from', 'to', 'shops', 'sites', 'market', 'campaign', 'kw', 'tab', 'group', 'sort', 'dir', 'page', 'size', 'asin', 'ident', 'win', 'wm', 'cur'],
  defaults: termDefaults,
  decode,
  encode,
  validate,
  onApply: (v) => ({ ...v, page: 1, groupKey: null }),
}

export function toTermScope(v: TermUrlState): TermScope {
  return {
    preset: v.preset,
    startDate: v.startDate,
    endDate: v.endDate,
    shopIds: v.shopIds,
    siteIds: v.siteIds,
    marketId: v.marketId,
    campaignId: v.campaignId,
    keywordText: v.keywordText,
  }
}

/** Scope chips for an applied term scope or a server queryEcho of it (same shape). */
export function termScopeChips(a: TermScope): ScopeChip[] {
  const out: ScopeChip[] = [{ label: t('filter.dateRange'), value: `${a.startDate} - ${a.endDate}` }]
  if (a.campaignId) out.push({ label: t('terms.currentCampaign'), value: `${a.marketId ?? '?'} / ${a.campaignId}` })
  if (a.keywordText) out.push({ label: t('terms.keyword'), value: a.keywordText })
  if (a.shopIds.length) out.push({ label: t('filter.shop'), value: t('scope.selectedCount', { count: a.shopIds.length }) })
  if (a.siteIds.length) out.push({ label: t('filter.site'), value: t('scope.selectedCount', { count: a.siteIds.length }) })
  return out
}

/**
 * Selection is valid only within one applied scope (DESIGN_APPROVAL 4.3).
 * v1.2: the chosen ASIN changes which related items exist, and the identity mode changes what an item is,
 * so both are part of the key (selection clears and `terms.selection.clearedScope` shows).
 */
export function termScopeKey(v: TermUrlState): string {
  return JSON.stringify({ ...toTermScope(v), selectedAsin: v.selectedAsin, identityMode: v.identityMode })
}

/** v1.2 scope chips for the ASIN and a non-default identity mode (shown after termScopeChips). */
export function termParityChips(
  v: Pick<TermUrlState, 'selectedAsin' | 'identityMode' | 'tab'>,
  server: { selectedAsin: string | null; resolution: 'auto' | 'explicit' | null } | null,
): ScopeChip[] {
  const out: ScopeChip[] = []
  const asin = server?.selectedAsin ?? v.selectedAsin
  if (asin) {
    out.push({ label: t('asin.chip'), value: server?.resolution === 'auto' ? t('asin.chipAuto', { asin }) : asin })
  }
  if (v.tab === 'searchTerms' && v.identityMode === 'merged') out.push({ label: t('identity.chip'), value: t('identity.merged') })
  return out
}

/**
 * True only when a RESOLVED option answer says the campaign does not advertise the chosen ASIN: `single` or
 * `multiple` lists it without the ASIN, or the campaign advertises none (`none`). `unavailable`, a missing item or
 * an unanswered request establish nothing, so a rejected ASIN is never inferred from them.
 */
export function asinNotOfferedBy(set: Pick<AsinScopeOptions, 'state' | 'options'> | null, asin: string | null): boolean {
  if (set === null || asin === null) return false
  if (set.state === 'unavailable') return false
  if (set.state === 'none') return true
  return !set.options.some((option) => option.asin === asin)
}

export function toSelectionItem(item: TermItem): SelectionItem {
  return {
    itemKey: item.itemKey,
    kind: item.kind,
    text: item.text,
    targetId: item.targetId,
    campaignId: item.campaignId,
    adGroupId: item.adGroupId,
    groupKey: item.groupKey,
    sourceFamily: item.sourceFamily,
    origin: item.origin,
  }
}
