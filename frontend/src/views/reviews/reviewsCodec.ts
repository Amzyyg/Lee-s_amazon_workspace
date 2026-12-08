// Product Reviews URL state. The shared scope (`q` terms, `mk` markets) is carried by every tab, so a search
// survives a tab switch; each tab keeps its own `<prefix>` keys (`rv.`, `rt.`, `vc.`) so one tab's filter can
// never leak into another. Customer voice is a snapshot and owns no date key at all.
import { returnReasonLabel } from './reviewsFormat'
import type { LocationQuery, LocationQueryRaw } from 'vue-router'
import type { ScopeChip } from '../../components/layout/scope'
import type { QueryCodec, QueryIssue } from '../../composables/useQueryState'
import { t, type MessageKey } from '../../i18n'
import { DEFAULT_PAGE_SIZE, type SortDirection, type SortSpec } from '../../types/common'
import type {
  ReviewsProductKey,
  ReviewSource,
  ReviewsOptions,
  ReviewsQuery,
  ReviewsQueryBody,
  ReturnsQuery,
  VocQuery,
} from '../../types/reviews'
import { isIsoDate } from '../../utils/dates'
import { readEnum, readInt, readList, readString, writeInt, writeList, writeString } from '../../utils/queryCodec'

/** Server limits: at most 50 terms, each at most 100 characters. */
export const MAX_TERMS = 50
export const MAX_TERM_LENGTH = 100

/** The five documented pcxHealth values, used only when the server sends no option set. */
export const VOC_HEALTH_VALUES: readonly string[] = ['Excellent', 'Good', 'Fair', 'Poor', 'Verypoor']

export const REVIEW_STARS: readonly string[] = ['5', '4', '3', '2', '1']

const SORT_DIRECTIONS: readonly SortDirection[] = ['asc', 'desc']

export const SHARED_KEYS: readonly string[] = ['q', 'mk', 'pk']

/** Server limit: at most 20 exact product keys per request. */
export const MAX_PRODUCT_KEYS = 20

/** The stable identity of one product key, for selection and de-duplication. */
export function productKeyId(key: ReviewsProductKey): string {
  return JSON.stringify([key.sourceAccount, key.marketId, key.asin])
}

/** One product key as a readable label: ASIN, market (or "no market") and the source account. */
export function productKeyLabel(key: ReviewsProductKey): string {
  const market = key.marketId === null ? t('reviews.product.noMarket') : key.marketId
  return `${key.asin} · ${market} · ${key.sourceAccount}`
}

/** The value of the applied Product chip: one key by name, several as a count. */
export function productKeysLabel(keys: readonly ReviewsProductKey[]): string {
  if (keys.length === 0) return ''
  if (keys.length > 1) return t('scope.selectedCount', { count: keys.length })
  return productKeyLabel(keys[0])
}

/**
 * A `pk` URL value: a JSON array `[account, market|null, asin]`. A value that is not exactly that shape is dropped
 * instead of being guessed at, and the list is capped at the server's 20 keys so a pasted link can never send a
 * request the server would reject.
 */
function parseProductKey(raw: string): ReviewsProductKey | null {
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  if (!Array.isArray(value) || value.length !== 3) return null
  const [account, market, asin] = value as unknown[]
  if (typeof account !== 'string' || account === '' || account.length > MAX_TERM_LENGTH) return null
  if (typeof asin !== 'string' || asin === '' || asin.length > MAX_TERM_LENGTH) return null
  if (market !== null && (typeof market !== 'string' || market.length > MAX_TERM_LENGTH)) return null
  return { sourceAccount: account, marketId: market, asin }
}

export function readProductKeys(q: LocationQuery): ReviewsProductKey[] {
  const keys: ReviewsProductKey[] = []
  const seen = new Set<string>()
  for (const raw of readList(q, 'pk')) {
    const key = parseProductKey(raw)
    if (key === null) continue
    const id = productKeyId(key)
    if (seen.has(id)) continue
    seen.add(id)
    keys.push(key)
    if (keys.length >= MAX_PRODUCT_KEYS) break
  }
  return keys
}

export function writeProductKeys(keys: readonly ReviewsProductKey[]): string[] | undefined {
  if (keys.length === 0) return undefined
  return keys.map((key) => JSON.stringify([key.sourceAccount, key.marketId, key.asin]))
}

export const REVIEWS_KEYS: readonly string[] = [
  ...SHARED_KEYS,
  'rv.star',
  'rv.from',
  'rv.to',
  'rv.sort',
  'rv.dir',
  'rv.page',
  'rv.size',
  'rv.row',
]

export const RETURNS_KEYS: readonly string[] = [
  ...SHARED_KEYS,
  'rt.reason',
  'rt.from',
  'rt.to',
  'rt.sort',
  'rt.dir',
  'rt.page',
  'rt.size',
  'rt.row',
]

export const VOC_KEYS: readonly string[] = [
  ...SHARED_KEYS,
  'vc.health',
  'vc.sort',
  'vc.dir',
  'vc.page',
  'vc.size',
  'vc.row',
]

export function prefixOf(source: ReviewSource): string {
  return source === 'reviews' ? 'rv.' : source === 'returns' ? 'rt.' : 'vc.'
}


/** Inspector deep-link key of a tab (`<prefix>row`), holding the opaque rowKey. */
export function rowKeyOf(source: ReviewSource): string {
  return `${prefixOf(source)}row`
}

/** One term per line, or comma / semicolon / tab separated; trimmed and de-duplicated case-insensitively. */
export function parseTerms(text: string): string[] {
  const seen = new Set<string>()
  const terms: string[] = []
  for (const raw of text.split(/[\r\n,;\t\uff0c\uff1b]+/)) {
    const term = raw.trim()
    if (term.length === 0) continue
    const key = term.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    terms.push(term)
  }
  return terms
}

export function termsText(terms: readonly string[]): string {
  return terms.join('\n')
}

/**
 * A URL sort pair. A field the server no longer declares as sortable is dropped, so a stale link falls back
 * to the source default order instead of sending a field the server would reject.
 */
function readSort(q: LocationQuery, prefix: string, sortableFields: readonly string[]): SortSpec | null {
  const field = readString(q, `${prefix}sort`)
  if (field === '' || !sortableFields.includes(field)) return null
  return { field, direction: readEnum(q, `${prefix}dir`, SORT_DIRECTIONS, 'asc') }
}

function writeSort(prefix: string, sort: SortSpec | null): LocationQueryRaw {
  return {
    [`${prefix}sort`]: sort === null ? undefined : sort.field,
    [`${prefix}dir`]: sort === null ? undefined : sort.direction,
  }
}

/**
 * Header sort cycle (server-side only): the natural direction for the column, then the opposite direction,
 * then back to no sort. Nothing is ever sorted in the browser.
 */
export function nextSort(current: SortSpec | null, field: string, textual: boolean): SortSpec | null {
  const first: SortDirection = textual ? 'asc' : 'desc'
  if (current === null || current.field !== field) return { field, direction: first }
  if (current.direction === first) return { field, direction: first === 'asc' ? 'desc' : 'asc' }
  return null
}

export function dateIssues(startDate: string, endDate: string): QueryIssue[] {
  // Both empty is the documented default: unrestricted stored history, no invented recent window.
  if (startDate === '' && endDate === '') return []
  if (startDate === '' || endDate === '') return [{ field: 'date', messageKey: 'validation.dateRequired' }]
  if (!isIsoDate(startDate) || !isIsoDate(endDate)) return [{ field: 'date', messageKey: 'validation.dateInvalid' }]
  if (startDate > endDate) return [{ field: 'date', messageKey: 'validation.dateOrder' }]
  // A future end date is allowed here: this filters stored history, it is not a collection window.
  return []
}

export function termIssues(terms: readonly string[]): QueryIssue[] {
  const issues: QueryIssue[] = []
  if (terms.length > MAX_TERMS) issues.push({ field: 'terms', messageKey: 'validation.tooManyTerms' })
  if (terms.some((term) => term.length > MAX_TERM_LENGTH)) {
    issues.push({ field: 'terms', messageKey: 'reviews.validation.termTooLong' })
  }
  return issues
}

// ---------------------------------------------------------------- reviews (059)

export function reviewsDefaults(pageSize: number = DEFAULT_PAGE_SIZE): ReviewsQuery {
  return { terms: [], marketIds: [], productKeys: [], startDate: '', endDate: '', stars: [], sort: null, page: 1, pageSize }
}

export function reviewsCodec(
  pageSize: number = DEFAULT_PAGE_SIZE,
  sortableFields: readonly string[] = [],
  pageSizes: readonly number[] = [],
): QueryCodec<ReviewsQuery> {
  const defaults = (): ReviewsQuery => reviewsDefaults(pageSize)
  return {
    keys: REVIEWS_KEYS,
    defaults,
    decode: (q) => {
      const d = defaults()
      return {
        terms: parseTerms(readString(q, 'q')),
        marketIds: readList(q, 'mk'),
        productKeys: readProductKeys(q),
        startDate: readString(q, 'rv.from'),
        endDate: readString(q, 'rv.to'),
        // A star value outside the five source values is dropped instead of being sent to the server.
        stars: readList(q, 'rv.star').filter((star) => REVIEW_STARS.includes(star)),
        sort: readSort(q, 'rv.', sortableFields),
        page: readInt(q, 'rv.page', 1),
        pageSize: readInt(q, 'rv.size', d.pageSize, 1, pageSizes),
      }
    },
    encode: (v) => ({
      q: writeList(v.terms),
      mk: writeList(v.marketIds),
      pk: writeProductKeys(v.productKeys),
      'rv.from': writeString(v.startDate),
      'rv.to': writeString(v.endDate),
      'rv.star': writeList(v.stars),
      ...writeSort('rv.', v.sort),
      'rv.page': writeInt(v.page, 1),
      'rv.size': writeInt(v.pageSize, pageSize),
    }),
    validate: (v) => [...termIssues(v.terms), ...dateIssues(v.startDate, v.endDate)],
    onApply: (v) => ({ ...v, page: 1 }),
  }
}


export function reviewsBody(q: ReviewsQuery): ReviewsQueryBody {
  return {
    terms: q.terms,
    marketIds: q.marketIds,
    productKeys: q.productKeys,
    startDate: q.startDate,
    endDate: q.endDate,
    stars: q.stars,
    returnReasons: [],
    healths: [],
    sort: q.sort,
    page: q.page,
    pageSize: q.pageSize,
  }
}

// ---------------------------------------------------------------- customer returns (027)

export function returnsDefaults(pageSize: number = DEFAULT_PAGE_SIZE): ReturnsQuery {
  return {
    terms: [],
    marketIds: [],
    productKeys: [],
    startDate: '',
    endDate: '',
    returnReasons: [],
    sort: null,
    page: 1,
    pageSize,
  }
}

export function returnsCodec(
  pageSize: number = DEFAULT_PAGE_SIZE,
  sortableFields: readonly string[] = [],
  pageSizes: readonly number[] = [],
): QueryCodec<ReturnsQuery> {
  const defaults = (): ReturnsQuery => returnsDefaults(pageSize)
  return {
    keys: RETURNS_KEYS,
    defaults,
    decode: (q) => {
      const d = defaults()
      return {
        terms: parseTerms(readString(q, 'q')),
        marketIds: readList(q, 'mk'),
        productKeys: readProductKeys(q),
        startDate: readString(q, 'rt.from'),
        endDate: readString(q, 'rt.to'),
        returnReasons: readList(q, 'rt.reason'),
        sort: readSort(q, 'rt.', sortableFields),
        page: readInt(q, 'rt.page', 1),
        pageSize: readInt(q, 'rt.size', d.pageSize, 1, pageSizes),
      }
    },
    encode: (v) => ({
      q: writeList(v.terms),
      mk: writeList(v.marketIds),
      pk: writeProductKeys(v.productKeys),
      'rt.from': writeString(v.startDate),
      'rt.to': writeString(v.endDate),
      'rt.reason': writeList(v.returnReasons),
      ...writeSort('rt.', v.sort),
      'rt.page': writeInt(v.page, 1),
      'rt.size': writeInt(v.pageSize, pageSize),
    }),
    validate: (v) => [...termIssues(v.terms), ...dateIssues(v.startDate, v.endDate)],
    onApply: (v) => ({ ...v, page: 1 }),
  }
}

export function returnsBody(q: ReturnsQuery): ReviewsQueryBody {
  return {
    terms: q.terms,
    marketIds: q.marketIds,
    productKeys: q.productKeys,
    startDate: q.startDate,
    endDate: q.endDate,
    stars: [],
    returnReasons: q.returnReasons,
    healths: [],
    sort: q.sort,
    page: q.page,
    pageSize: q.pageSize,
  }
}

// ---------------------------------------------------------------- customer voice (057)

export function vocDefaults(pageSize: number = DEFAULT_PAGE_SIZE): VocQuery {
  return { terms: [], marketIds: [], productKeys: [], healths: [], sort: null, page: 1, pageSize }
}

export function vocCodec(
  pageSize: number = DEFAULT_PAGE_SIZE,
  sortableFields: readonly string[] = [],
  pageSizes: readonly number[] = [],
): QueryCodec<VocQuery> {
  const defaults = (): VocQuery => vocDefaults(pageSize)
  return {
    keys: VOC_KEYS,
    defaults,
    decode: (q) => {
      const d = defaults()
      return {
        terms: parseTerms(readString(q, 'q')),
        marketIds: readList(q, 'mk'),
        productKeys: readProductKeys(q),
        healths: readList(q, 'vc.health'),
        sort: readSort(q, 'vc.', sortableFields),
        page: readInt(q, 'vc.page', 1),
        pageSize: readInt(q, 'vc.size', d.pageSize, 1, pageSizes),
      }
    },
    encode: (v) => ({
      q: writeList(v.terms),
      mk: writeList(v.marketIds),
      pk: writeProductKeys(v.productKeys),
      'vc.health': writeList(v.healths),
      ...writeSort('vc.', v.sort),
      'vc.page': writeInt(v.page, 1),
      'vc.size': writeInt(v.pageSize, pageSize),
    }),
    validate: (v) => termIssues(v.terms),
    onApply: (v) => ({ ...v, page: 1 }),
  }
}

export function vocBody(q: VocQuery): ReviewsQueryBody {
  return {
    terms: q.terms,
    marketIds: q.marketIds,
    productKeys: q.productKeys,
    // A snapshot takes no date range and no star or return-reason filter.
    startDate: '',
    endDate: '',
    stars: [],
    returnReasons: [],
    healths: q.healths,
    sort: q.sort,
    page: q.page,
    pageSize: q.pageSize,
  }
}

/**
 * Body of a tab count probe: the shared scope only (terms, markets and exact product keys), no tab filter, page 1
 * and the smallest declared page size. A tab count therefore means "matches for this scope, before this tab's own
 * filters".
 */
export function probeBody(
  terms: readonly string[],
  marketIds: readonly string[],
  productKeys: readonly ReviewsProductKey[],
  pageSize: number,
): ReviewsQueryBody {
  return {
    terms: [...terms],
    marketIds: [...marketIds],
    productKeys: [...productKeys],
    startDate: '',
    endDate: '',
    stars: [],
    returnReasons: [],
    healths: [],
    sort: null,
    page: 1,
    pageSize,
  }
}

// ---------------------------------------------------------------- applied-scope chips

function labelOf(set: { options: { id: string; label: string }[] } | undefined, ids: readonly string[]): string {
  if (ids.length > 2) return t('scope.selectedCount', { count: ids.length })
  return ids.map((id) => set?.options.find((option) => option.id === id)?.label ?? id).join(', ')
}

function dateLabel(source: ReviewSource): string {
  return source === 'reviews' ? t('reviews.filter.reviewDate') : t('reviews.filter.returnDate')
}

/** Chips of the scope the server actually applied (`queryEcho`), never of a draft. */
export function chipsOf(source: ReviewSource, echo: ReviewsQueryBody, options: ReviewsOptions): ScopeChip[] {
  const chips: ScopeChip[] = []
  if (echo.terms.length > 0) chips.push({ label: t('reviews.filter.terms'), value: labelOf(undefined, echo.terms) })
  if (echo.marketIds.length > 0) chips.push({ label: t('reviews.filter.market'), value: labelOf(options.markets, echo.marketIds) })
  if (echo.productKeys.length > 0) {
    chips.push({ label: t('reviews.product.chip'), value: productKeysLabel(echo.productKeys) })
  }
  if (echo.startDate !== '' || echo.endDate !== '') {
    chips.push({ label: dateLabel(source), value: `${echo.startDate} - ${echo.endDate}` })
  }
  if (echo.stars.length > 0) chips.push({ label: t('reviews.filter.star'), value: echo.stars.join(', ') })
  if (echo.returnReasons.length > 0) {
    chips.push({ label: t('reviews.filter.returnReason'), value: echo.returnReasons.map((value) => returnReasonLabel(value) ?? value).join(', ') })
  }
  if (echo.healths.length > 0) chips.push({ label: t('reviews.filter.health'), value: labelOf(options.healths, echo.healths) })
  return chips
}

/** One label per source, shared by the tabs, the product rail and the lane headers. */
export const SOURCE_LABEL: Record<ReviewSource, MessageKey> = {
  reviews: 'reviews.tab.reviews',
  returns: 'reviews.tab.returns',
  voc: 'reviews.tab.voc',
}