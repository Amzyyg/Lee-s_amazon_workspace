// Integrated overview tab: URL state and the scope its requests share. The overview uses the same shared keys as
// the detail tabs — search terms (`q`), markets (`mk`) and the exact product keys (`pk`) — so a search or a focused
// product survives a tab switch, and a drill describes exactly the rows the panel described. It owns its own date
// keys (`ov.`) because customer voice has no date filter, and the bucket unit (`ov.unit`) because the timeline is
// the only place that chooses a granularity. Customer voice keeps its own keys in its detail tab.
import type { LocationQuery } from 'vue-router'
import type { QueryCodec } from '../../composables/useQueryState'
import type {
  ReviewsBucketUnit,
  ReviewsProductKey,
  ReviewsProductsQuery,
  ReviewsQueryBody,
  ReviewsScopeEcho,
  ReviewsVisualizationQuery,
} from '../../types/reviews'
import { readInt, readList, readString, writeInt, writeList, writeString } from '../../utils/queryCodec'
import { SHARED_KEYS, dateIssues, parseTerms, readProductKeys, termIssues, writeProductKeys } from './reviewsCodec'

export const OVERVIEW_KEYS: readonly string[] = [...SHARED_KEYS, 'ov.from', 'ov.to', 'ov.unit', 'ov.page', 'ov.size']

/** Day buckets are only offered for a short window; the server buckets whatever it is given. */
export const MAX_DAY_SPAN = 92

/** A hard ceiling on a filled axis, so a malformed range can never build an endless label list. */
const MAX_BUCKETS = 1500

export const BUCKET_UNITS: readonly ReviewsBucketUnit[] = ['month', 'week', 'day']

/** The filter scope every canvas request carries: the searched scope plus the exact focused product keys. */
export interface OverviewQuery {
  terms: string[]
  marketIds: string[]
  productKeys: ReviewsProductKey[]
  startDate: string
  endDate: string
  unit: ReviewsBucketUnit
  /** Page of the product ledger, not of an aggregate. */
  page: number
  pageSize: number
}

/** The scope one request can carry. A focused product is a key list, never an ASIN turned into a search term. */
export interface OverviewScope {
  terms: string[]
  marketIds: string[]
  productKeys: ReviewsProductKey[]
  startDate: string
  endDate: string
}

export function unitOf(value: unknown): ReviewsBucketUnit {
  return value === 'day' || value === 'week' || value === 'month' ? value : 'month'
}

export function overviewDefaults(): OverviewQuery {
  return {
    terms: [],
    marketIds: [],
    productKeys: [],
    startDate: '',
    endDate: '',
    unit: 'month',
    page: 1,
    pageSize: 25,
  }
}

export function overviewCodec(pageSizes: readonly number[], defaultSize: number): QueryCodec<OverviewQuery> {
  return {
    keys: OVERVIEW_KEYS,
    defaults: () => ({ ...overviewDefaults(), pageSize: defaultSize }),
    decode: (q: LocationQuery) => {
      const startDate = readString(q, 'ov.from')
      const endDate = readString(q, 'ov.to')
      const unit = unitOf(readString(q, 'ov.unit'))
      return {
        terms: parseTerms(readString(q, 'q')),
        marketIds: readList(q, 'mk'),
        // A key whose URL value is not exactly [account, market|null, asin] is dropped, never guessed at.
        productKeys: readProductKeys(q),
        startDate,
        endDate,
        // A day axis is only offered inside a short applied window, so a stale link falls back to month rather than
        // showing a control that says day while the view refuses to use it.
        unit: unit === 'day' && !daySpanAllowed(startDate, endDate) ? 'month' : unit,
        page: readInt(q, 'ov.page', 1),
        pageSize: readInt(q, 'ov.size', defaultSize, 1, pageSizes),
      }
    },
    encode: (v) => ({
      q: writeList(v.terms),
      mk: writeList(v.marketIds),
      pk: writeProductKeys(v.productKeys),
      'ov.from': writeString(v.startDate),
      'ov.to': writeString(v.endDate),
      'ov.unit': writeString(v.unit, 'month'),
      'ov.page': writeInt(v.page, 1),
      'ov.size': writeInt(v.pageSize, defaultSize),
    }),
    validate: (v) => [...termIssues(v.terms), ...dateIssues(v.startDate, v.endDate)],
    onApply: (v) => ({ ...v, page: 1 }),
  }
}

/** The canvas scope: the searched scope and the focused product keys, exactly as applied. */
export function overviewScope(q: OverviewQuery): OverviewScope {
  return {
    terms: [...q.terms],
    marketIds: [...q.marketIds],
    productKeys: q.productKeys.map((key) => ({ ...key })),
    startDate: q.startDate,
    endDate: q.endDate,
  }
}

/** Empty filter keys are sent for the filters a request does not offer, so no source rejects a shared body. */
function scopeEcho(scope: OverviewScope, productKeys: ReviewsProductKey[]): ReviewsScopeEcho {
  return {
    terms: [...scope.terms],
    marketIds: [...scope.marketIds],
    productKeys,
    startDate: scope.startDate,
    endDate: scope.endDate,
    stars: [],
    returnReasons: [],
    healths: [],
  }
}

export function visualizationBody(scope: OverviewScope, unit: ReviewsBucketUnit): ReviewsVisualizationQuery {
  return { ...scopeEcho(scope, scope.productKeys.map((key) => ({ ...key }))), bucket: unit }
}

/**
 * The product ledger always lists the searched scope, so it never receives the focused keys: a key is a selection
 * over that list, and sending it back would only narrow the list to the row that is already selected.
 */
export function productsBody(scope: OverviewScope, page: number, pageSize: number): ReviewsProductsQuery {
  return { ...scopeEcho(scope, []), page, pageSize }
}

/** A detail request carries only the keys customer voice has: a snapshot takes no date range and no star filter. */
export function vocSnapshotBody(scope: OverviewScope, pageSize: number): ReviewsQueryBody {
  return {
    ...scopeEcho(scope, scope.productKeys.map((key) => ({ ...key }))),
    sort: null,
    page: 1,
    pageSize,
  }
}

/** Day buckets need an applied window short enough to stay readable. */
export function daySpanAllowed(startDate: string, endDate: string, maxDays: number = MAX_DAY_SPAN): boolean {
  if (startDate === '' || endDate === '') return false
  const start = Date.parse(`${startDate}T00:00:00.000Z`)
  const end = Date.parse(`${endDate}T00:00:00.000Z`)
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return false
  return (end - start) / 86_400_000 + 1 <= maxDays
}


/**
 * The calendar range a bucket label covers. The label formats are fixed by the server for the unit it states
 * (`day` yyyy-MM-dd, `week` ISO week, `month` yyyy-MM); an unrecognised label has no range and offers no drill.
 */
export function bucketRange(label: string | null, unit: ReviewsBucketUnit): { start: string; end: string } | null {
  if (label === null) return null
  if (unit === 'day') {
    return /^\d{4}-\d{2}-\d{2}$/.test(label) ? { start: label, end: label } : null
  }
  if (unit === 'month') {
    const parts = /^(\d{4})-(\d{2})$/.exec(label)
    if (parts === null) return null
    const year = Number(parts[1])
    const month = Number(parts[2])
    if (month < 1 || month > 12) return null
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
    return { start: `${parts[1]}-${parts[2]}-01`, end: `${parts[1]}-${parts[2]}-${String(lastDay).padStart(2, '0')}` }
  }
  const parts = /^(\d{4})-W(\d{2})$/.exec(label)
  if (parts === null) return null
  const monday = isoWeekStart(Number(parts[1]), Number(parts[2]))
  if (monday === null) return null
  return { start: isoDate(monday), end: isoDate(new Date(monday.getTime() + 6 * 86_400_000)) }
}


/**
 * The continuous axis from the first to the last response bucket, so an empty month can never be hidden by a sparse
 * category axis. A label that cannot be parsed — or a range longer than `MAX_BUCKETS` — returns null: the caller
 * then falls back to the response's own labels instead of inventing an axis.
 */
export function fillBuckets(
  from: string | null,
  to: string | null,
  unit: ReviewsBucketUnit,
): string[] | null {
  const firstRange = bucketRange(from, unit)
  const lastRange = bucketRange(to, unit)
  if (firstRange === null || lastRange === null) return null
  const first = new Date(`${firstRange.start}T00:00:00.000Z`)
  const last = new Date(`${lastRange.start}T00:00:00.000Z`)
  if (Number.isNaN(first.getTime()) || Number.isNaN(last.getTime()) || first > last) return null
  const labels: string[] = []
  let cursor = first
  while (labels.length < MAX_BUCKETS) {
    labels.push(bucketLabel(cursor, unit))
    if (cursor.getTime() === last.getTime()) return labels
    const next = nextBucket(cursor, unit)
    if (next > last) return labels
    cursor = next
  }
  return null
}

function nextBucket(date: Date, unit: ReviewsBucketUnit): Date {
  if (unit === 'day') return new Date(date.getTime() + 86_400_000)
  if (unit === 'week') return new Date(date.getTime() + 7 * 86_400_000)
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1))
}

function bucketLabel(date: Date, unit: ReviewsBucketUnit): string {
  const iso = isoDate(date)
  if (unit === 'day') return iso
  if (unit === 'month') return iso.slice(0, 7)
  const week = isoWeekOf(date)
  return `${week.year}-W${String(week.week).padStart(2, '0')}`
}

/** The ISO week label parts of a date (week 1 is the week holding 4 January). */
function isoWeekOf(date: Date): { year: number; week: number } {
  const thursday = new Date(date.getTime())
  const weekday = thursday.getUTCDay() === 0 ? 7 : thursday.getUTCDay()
  thursday.setUTCDate(thursday.getUTCDate() + 4 - weekday)
  const year = thursday.getUTCFullYear()
  const yearStart = Date.UTC(year, 0, 1)
  const week = Math.ceil(((thursday.getTime() - yearStart) / 86_400_000 + 1) / 7)
  return { year, week }
}

/** ISO week 1 is the week holding 4 January and it starts on Monday. */
function isoWeekStart(year: number, week: number): Date | null {
  if (week < 1 || week > 53) return null
  const fourthOfJanuary = new Date(Date.UTC(year, 0, 4))
  const weekday = fourthOfJanuary.getUTCDay() === 0 ? 7 : fourthOfJanuary.getUTCDay()
  const monday = new Date(fourthOfJanuary.getTime() - (weekday - 1) * 86_400_000 + (week - 1) * 7 * 86_400_000)
  return Number.isNaN(monday.getTime()) ? null : monday
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}
