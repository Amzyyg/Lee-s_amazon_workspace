// Campaign list URL scheme (frontend design owner). Draft = filter form, applied = URL.
// Defaults are the legacy defaults: last 7 days ending yesterday (Beijing), Enabled campaigns, all ad types, Flat view.
import type { LocationQuery } from 'vue-router'
import type { QueryCodec, QueryIssue } from '../../composables/useQueryState'
import type {
  AdTypeFilter,
  AdsCampaignListRequest,
  AdsScope,
  CampaignSortField,
  CampaignStateFilter,
  TargetingModeFilter,
} from '../../types/advertising'
import { DATE_PRESETS, type DatePreset, type SortDirection } from '../../types/common'
import { DEFAULT_DISPLAY_CURRENCY, DISPLAY_CURRENCIES, type DisplayCurrency } from '../../types/currency'
import { localTodayIso, validateDateRange } from '../../utils/dates'
import { readBool, readEnum, readInt, readList, readString, writeBool, writeInt, writeList, writeString } from '../../utils/queryCodec'
import { matchPreset, presetRange, wirePreset } from './adsDates'

export type CampaignView = 'flat' | 'classified'
export const LEDGER_PAGE_SIZES: readonly number[] = [25, 50, 100]
export const LEDGER_DEFAULT_PAGE_SIZE = 50

export interface CampaignsUrlState extends AdsCampaignListRequest {
  view: CampaignView
}

const AD_TYPES: readonly AdTypeFilter[] = ['all', 'SP', 'SB', 'SD']
const STATES: readonly CampaignStateFilter[] = ['enabled', 'paused', 'archived', 'all']
const TARGETING: readonly TargetingModeFilter[] = ['all', 'manual', 'automatic']
export const LEDGER_SORT_FIELDS: readonly CampaignSortField[] = [
  'name', 'state', 'servingStatus', 'dailyBudget', 'cost', 'cvr', 'impressions', 'clicks', 'adOrders', 'adSales', 'acos', 'cpc', 'cpa',
  'costShare', 'clicksShare', 'ordersShare',
]
const DIRECTIONS: readonly SortDirection[] = ['asc', 'desc']

export function campaignDefaults(): CampaignsUrlState {
  const range = presetRange('last7', localTodayIso())
  return {
    adType: 'all',
    campaignState: 'enabled',
    targetingMode: 'all',
    preset: 'last7',
    startDate: range.start,
    endDate: range.end,
    shopIds: [],
    siteIds: [],
    campaignText: '',
    campaignIds: [],
    portfolioIds: [],
    ownerIds: [],
    asinText: '',
    skuText: '',
    comparisonEnabled: false,
    displayCurrency: DEFAULT_DISPLAY_CURRENCY,
    sort: { field: 'cost', direction: 'desc' },
    page: 1,
    pageSize: LEDGER_DEFAULT_PAGE_SIZE,
    view: 'flat',
  }
}

function decode(q: LocationQuery): CampaignsUrlState {
  const d = campaignDefaults()
  const startDate = readString(q, 'from', d.startDate)
  const endDate = readString(q, 'to', d.endDate)
  const today = localTodayIso()
  const sortField = readEnum<CampaignSortField | ''>(q, 'sort', [...LEDGER_SORT_FIELDS, ''], d.sort?.field ?? '')
  return {
    adType: readEnum(q, 'type', AD_TYPES, d.adType),
    campaignState: readEnum(q, 'state', STATES, d.campaignState),
    targetingMode: readEnum(q, 'targeting', TARGETING, d.targetingMode),
    preset: readEnum<DatePreset>(q, 'preset', DATE_PRESETS, wirePreset(matchPreset({ start: startDate, end: endDate }, today))),
    startDate,
    endDate,
    shopIds: readList(q, 'shops'),
    siteIds: readList(q, 'sites'),
    campaignText: readString(q, 'q'),
    campaignIds: [],
    portfolioIds: readList(q, 'portfolios'),
    ownerIds: [],
    asinText: readString(q, 'asin'),
    skuText: readString(q, 'sku'),
    comparisonEnabled: readBool(q, 'cmp', d.comparisonEnabled),
    displayCurrency: readEnum<DisplayCurrency>(q, 'cur', DISPLAY_CURRENCIES, d.displayCurrency),
    sort: sortField === '' ? null : { field: sortField, direction: readEnum(q, 'dir', DIRECTIONS, 'desc') },
    page: readInt(q, 'page', 1),
    pageSize: readInt(q, 'size', d.pageSize, 1, LEDGER_PAGE_SIZES),
    view: readEnum<CampaignView>(q, 'view', ['flat', 'classified'], d.view),
  }
}

function encode(v: CampaignsUrlState) {
  const d = campaignDefaults()
  return {
    type: writeString(v.adType, d.adType),
    state: writeString(v.campaignState, d.campaignState),
    targeting: writeString(v.targetingMode, d.targetingMode),
    // Dates are always written so that a shared URL pins the exact scope.
    from: v.startDate,
    to: v.endDate,
    shops: writeList(v.shopIds),
    sites: writeList(v.siteIds),
    q: writeString(v.campaignText),
    portfolios: writeList(v.portfolioIds),
    asin: writeString(v.asinText),
    sku: writeString(v.skuText),
    cmp: writeBool(v.comparisonEnabled, d.comparisonEnabled),
    cur: writeString(v.displayCurrency, d.displayCurrency),
    sort: v.sort ? v.sort.field : '',
    dir: v.sort ? v.sort.direction : undefined,
    page: writeInt(v.page, 1),
    size: writeInt(v.pageSize, d.pageSize),
    view: writeString(v.view, d.view),
  }
}

function validate(v: CampaignsUrlState): QueryIssue[] {
  return validateDateRange(v.startDate, v.endDate).map((messageKey) => ({ field: 'date', messageKey }))
}

/** Text filters are trimmed and capped (legacy: 200 characters) before they become the applied query. */
const MAX_TEXT = 200
const clean = (value: string): string => value.trim().slice(0, MAX_TEXT)

export const campaignCodec: QueryCodec<CampaignsUrlState> = {
  keys: ['type', 'state', 'targeting', 'preset', 'from', 'to', 'shops', 'sites', 'q', 'portfolios', 'asin', 'sku', 'cmp', 'cur', 'sort', 'dir', 'page', 'size', 'view'],
  defaults: campaignDefaults,
  decode,
  encode,
  validate,
  onApply: (v) => ({
    ...v,
    campaignText: clean(v.campaignText),
    asinText: clean(v.asinText),
    skuText: clean(v.skuText),
    preset: wirePreset(matchPreset({ start: v.startDate, end: v.endDate }, localTodayIso())),
    page: 1,
  }),
}

export function toScope(v: CampaignsUrlState): AdsScope {
  return {
    adType: v.adType,
    campaignState: v.campaignState,
    targetingMode: v.targetingMode,
    preset: v.preset,
    startDate: v.startDate,
    endDate: v.endDate,
    shopIds: v.shopIds,
    siteIds: v.siteIds,
    campaignText: v.campaignText,
    campaignIds: v.campaignIds,
    portfolioIds: v.portfolioIds,
    ownerIds: v.ownerIds,
    asinText: v.asinText,
    skuText: v.skuText,
    comparisonEnabled: v.comparisonEnabled,
    displayCurrency: v.displayCurrency,
  }
}

export function toListRequest(v: CampaignsUrlState): AdsCampaignListRequest {
  return { ...toScope(v), sort: v.sort, page: v.page, pageSize: v.pageSize }
}

/** Stable string of the data scope (excludes view/page/sort) for stale detection. */
export function scopeKey(v: CampaignsUrlState): string {
  return JSON.stringify(toScope(v))
}
