// FBA transit URL codec. Keys: end, region, mode, win, page, size. Defaults never appear in the URL.
// The default end date is yesterday (Asia/Shanghai); the request always carries it explicitly.
import type { QueryCodec, QueryIssue } from '../../composables/useQueryState'
import {
  TRANSIT_DEFAULT_PAGE_SIZE,
  TRANSIT_MODES,
  TRANSIT_PAGE_SIZES,
  TRANSIT_REGIONS,
  TRANSIT_WINDOWS,
  type TransitModeFilter,
  type TransitQuery,
  type TransitRegionFilter,
  type TransitWindow,
} from '../../types/fbaTransit'
import { addDays, isIsoDate, localTodayIso } from '../../utils/dates'
import { readEnum, readInt, readString, writeInt, writeString } from '../../utils/queryCodec'

export const TRANSIT_REGION_FILTERS: readonly TransitRegionFilter[] = ['all', ...TRANSIT_REGIONS]
export const TRANSIT_MODE_FILTERS: readonly TransitModeFilter[] = ['all', ...TRANSIT_MODES]

/** Contract bound: page is 1..100000. */
const MAX_PAGE = 100000

export function defaultEndDate(): string {
  return addDays(localTodayIso(), -1)
}

export const fbaTransitCodec: QueryCodec<TransitQuery> = {
  keys: ['end', 'region', 'mode', 'win', 'page', 'size'],
  defaults: () => ({
    endDate: defaultEndDate(),
    region: 'all',
    mode: 'all',
    windowDays: 30,
    page: 1,
    pageSize: TRANSIT_DEFAULT_PAGE_SIZE,
  }),
  decode: (query) => {
    const end = readString(query, 'end')
    return {
      endDate: isIsoDate(end) ? end : defaultEndDate(),
      region: readEnum(query, 'region', TRANSIT_REGION_FILTERS, 'all'),
      mode: readEnum(query, 'mode', TRANSIT_MODE_FILTERS, 'all'),
      windowDays: readInt(query, 'win', 30, 1, TRANSIT_WINDOWS) as TransitWindow,
      page: Math.min(readInt(query, 'page', 1), MAX_PAGE),
      pageSize: readInt(query, 'size', TRANSIT_DEFAULT_PAGE_SIZE, 1, TRANSIT_PAGE_SIZES),
    }
  },
  encode: (value) => ({
    end: writeString(value.endDate, defaultEndDate()),
    region: writeString(value.region, 'all'),
    mode: writeString(value.mode, 'all'),
    win: writeInt(value.windowDays, 30),
    page: writeInt(value.page, 1),
    size: writeInt(value.pageSize, TRANSIT_DEFAULT_PAGE_SIZE),
  }),
  validate: (value) => {
    const issues: QueryIssue[] = []
    if (!isIsoDate(value.endDate)) issues.push({ field: 'endDate', messageKey: 'validation.dateInvalid' })
    else if (value.endDate > defaultEndDate()) issues.push({ field: 'endDate', messageKey: 'validation.fbaEndBeforeToday' })
    return issues
  },
  // Any change of the scope starts again at page 1; paging itself is applied with patchApplied.
  onApply: (value) => ({ ...value, page: 1 }),
}

/** First day of the receipt-date window that ends on `endDate` (inclusive). */
export function windowStart(endDate: string, windowDays: number): string {
  return addDays(endDate, -(windowDays - 1))
}
