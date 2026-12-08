// Pure display/derivation helpers of the Top100 tab. No request, no router, no DOM.
// Null semantics: null = unknown and is shown as a dash; 0 is a real value and is preserved; a missing boolean is never "false".
import { t, type MessageKey } from '../../../i18n'
import type {
  DispatchBlock,
  Top100Config,
  Top100Product,
  Top100ProviderId,
  Top100Run,
  Top100RunState,
  Top100Snapshot,
  Top100SnapshotQuery,
} from '../../../types/operations'
import { addDaysIso } from '../operationsFormat'

export const DASH = '-'

/** A category that occurs in the loaded history of a scope (taken from snapshot provenance, not from the current setting). */
export interface CategoryChoice {
  configId: string
  label: string
}

/** Provider order: SellerSprite first (preferred and default), Sorftime stays an explicit selection. */
export const TOP100_PROVIDERS: ReadonlyArray<{ providerId: Top100ProviderId; name: string }> = [
  { providerId: 'sellersprite', name: '卖家精灵' },
  { providerId: 'sorftime-legacy', name: 'Sorftime' },
]
export const DEFAULT_TOP100_PROVIDER: Top100ProviderId = 'sellersprite'
export const SNAPSHOT_PAGE_SIZE = 20
export const MAX_RANGE_DAYS = 366

export function providerName(providerId: string, serverName?: string | null): string {
  return serverName ?? TOP100_PROVIDERS.find((item) => item.providerId === providerId)?.name ?? providerId
}

export function isTop100Provider(value: string): value is Top100ProviderId {
  return TOP100_PROVIDERS.some((item) => item.providerId === value)
}

/** Non-negative integer with thousands separators; null (unknown) is a dash and 0 stays "0". */
export function formatCount(value: number | null): string {
  if (value === null) return DASH
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** Exact decimal text with at most the given fraction digits kept as received; null = dash, "0.00" stays "0.00". */
export function formatDecimal(value: string | null): string {
  if (value === null) return DASH
  const negative = value.startsWith('-')
  const body = negative ? value.slice(1) : value
  const [whole, fraction] = body.split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${negative ? '-' : ''}${grouped}${fraction !== undefined ? `.${fraction}` : ''}`
}

const CURRENCY_SYMBOL: Readonly<Record<string, string>> = { GBP: '£', EUR: '€' }

/**
 * Exactly two decimals, rounded half-up (away from zero) on the decimal TEXT with BigInt; a number is never involved, so
 * large or long prices lose nothing. "21.9" -> "21.90", "21.995" -> "22.00", "0" -> "0.00".
 */
export function roundPrice2(value: string): string {
  const negative = value.startsWith('-')
  const body = negative ? value.slice(1) : value
  const [whole, fraction = ''] = body.split('.')
  const cents = BigInt(whole + (fraction + '00').slice(0, 2))
  const total = cents + BigInt(fraction.length > 2 && fraction.charCodeAt(2) >= 53 ? 1 : 0)
  const digits = total.toString().padStart(3, '0')
  const text = `${digits.slice(0, -2)}.${digits.slice(-2)}`
  return negative && total !== BigInt(0) ? `-${text}` : text
}

/** Price with its marketplace currency. Unknown price = dash (no currency); zero is shown as a real price "0.00". */
export function formatPrice(price: string | null, currency: string | null): string {
  if (price === null) return DASH
  const text = formatDecimal(roundPrice2(price))
  if (currency === null) return text
  const symbol = CURRENCY_SYMBOL[currency]
  return symbol ? `${symbol}${text}` : `${currency} ${text}`
}

/** Accessible/tooltip text of a price: always names the ISO currency, never a bare number. */
export function priceTitle(price: string | null, currency: string | null): string {
  if (price === null) return t('ops.t100.unknownValue')
  const text = formatDecimal(roundPrice2(price))
  return currency ? `${text} ${currency}` : text
}

export function formatRating(value: string | null): string {
  return value === null ? DASH : value
}

/**
 * Fill percentage (0..100) of each of the five stars for an Amazon-style display: 4.3 -> 100,100,100,100,30. The value is
 * clamped to 0..5 only for the drawing; the numeric text next to it stays the received value. Unknown/unparsable = null.
 */
export function ratingFills(value: string | null): number[] | null {
  if (value === null) return null
  const rating = Number(value)
  if (!Number.isFinite(rating)) return null
  const clamped = Math.min(5, Math.max(0, rating))
  return [0, 1, 2, 3, 4].map((index) => Math.round(Math.min(1, Math.max(0, clamped - index)) * 1000) / 10)
}

export function ratingLabel(value: string): string {
  return t('ops.t100.rating.aria', { n: value })
}

// ---------------------------------------------------------------- sales (units, never revenue)

const UNITS_PATTERN = /^\d+$/

function groupDigits(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** Integral unit count text with thousands separators (BigInt-safe: no Number conversion); unknown = dash, "0" stays "0". */
export function formatUnits(value: string | null): string {
  return value !== null && UNITS_PATTERN.test(value) ? groupDigits(BigInt(value).toString()) : DASH
}

/**
 * ESTIMATED daily average = units / 30, one decimal, half-up, exact on the integer text. It is an estimate of the stated
 * period (parent monthly units or child last-30-day units), never an observed daily sale. Unknown units = null.
 */
export function dailyEstimate(units: string | null): string | null {
  if (units === null || !UNITS_PATTERN.test(units)) return null
  const tenths = (BigInt(units) * BigInt(20) + BigInt(30)) / BigInt(60)
  const digits = tenths.toString().padStart(2, '0')
  return `${groupDigits(digits.slice(0, -1))}.${digits.slice(-1)}`
}

export type SalesScope = 'parent' | 'child'

export interface SalesView {
  /** parent = parent MONTHLY units; child = this child's LAST-30-DAY units. */
  scope: SalesScope
  /** value = units known; unknown = no evidence; uncertain = the family evidence disagrees or is incomplete (no total claimed). */
  state: 'value' | 'unknown' | 'uncertain'
  units: string | null
  uncertainReason: 'conflict' | 'partial' | null
}

/** Parent monthly units of one family. Repeated parent units are never summed; disagreement or a gap is uncertainty. */
export function parentSalesView(products: readonly Top100Product[]): SalesView {
  const values = products.map((product) => product.parentMonthlySales)
  const known = values.filter((value): value is string => value !== null)
  if (known.length === 0) return { scope: 'parent', state: 'unknown', units: null, uncertainReason: null }
  if (new Set(known).size > 1) return { scope: 'parent', state: 'uncertain', units: null, uncertainReason: 'conflict' }
  if (known.length < values.length) return { scope: 'parent', state: 'uncertain', units: null, uncertainReason: 'partial' }
  return { scope: 'parent', state: 'value', units: known[0], uncertainReason: null }
}

/** Child last-30-day units of one expanded child; a missing figure stays unknown (no fallback to the parent). */
export function childSalesView(product: Top100Product): SalesView {
  return product.childSales30d === null
    ? { scope: 'child', state: 'unknown', units: null, uncertainReason: null }
    : { scope: 'child', state: 'value', units: product.childSales30d, uncertainReason: null }
}

export function salesText(view: SalesView): string {
  return view.state === 'uncertain' ? '?' : formatUnits(view.units)
}

export function salesDailyText(view: SalesView): string {
  return view.state === 'uncertain' ? '?' : (dailyEstimate(view.units) ?? DASH)
}

export function salesTitle(view: SalesView): string {
  if (view.state === 'uncertain') return t(view.uncertainReason === 'partial' ? 'ops.t100.sales.partial' : 'ops.t100.sales.conflict')
  const scope = t(view.scope === 'parent' ? 'ops.t100.sales.scopeParent' : 'ops.t100.sales.scopeChild')
  return view.state === 'unknown' ? t('ops.t100.sales.unknownTitle', { scope }) : scope
}

export function salesDailyTitle(view: SalesView): string {
  if (view.state !== 'value' || view.units === null) return salesTitle(view)
  return t('ops.t100.sales.dailyTitle', { units: formatUnits(view.units), scope: t(view.scope === 'parent' ? 'ops.t100.sales.scopeParent' : 'ops.t100.sales.scopeChild') })
}

// ---------------------------------------------------------------- order, families, display rows

/** Copy sorted by minor-category rank ascending, null rank last; ties by stored position, then ASIN. The input is not mutated. */
export function sortByMinorRank(products: readonly Top100Product[]): Top100Product[] {
  return [...products].sort((a, b) => {
    const ra = a.minorCategoryRank
    const rb = b.minorCategoryRank
    if (ra !== rb) {
      if (ra === null) return 1
      if (rb === null) return -1
      return ra - rb
    }
    if (a.position !== b.position) return a.position - b.position
    const aa = a.asin ?? ''
    const ab = b.asin ?? ''
    return aa < ab ? -1 : aa > ab ? 1 : 0
  })
}

const PARENT_ASIN_PATTERN = /^[A-Z0-9]{10}$/

export interface Top100Family {
  /** Unique within a snapshot: "<parent>|<minor rank>" for a foldable family, a position key for any other row. */
  key: string
  /** Set only for a real family identity (valid parent AND non-null minor rank). */
  parentAsin: string | null
  minorCategoryRank: number | null
  /** Members in table order; the first is the representative shown while collapsed. */
  products: Top100Product[]
}

/**
 * Families = SAME valid parentAsin AND SAME non-null minorCategoryRank. Rank alone is never an identity; a missing parent or
 * rank stays a single row. Members are never dropped or duplicated. Input must already be in table order.
 */
export function groupFamilies(sorted: readonly Top100Product[]): Top100Family[] {
  const families: Top100Family[] = []
  const byKey = new Map<string, Top100Family>()
  for (const product of sorted) {
    const parent = product.parentAsin !== null && PARENT_ASIN_PATTERN.test(product.parentAsin) ? product.parentAsin : null
    const rank = product.minorCategoryRank
    if (parent === null || rank === null) {
      families.push({ key: `row|${product.position}|${product.asin ?? ''}`, parentAsin: null, minorCategoryRank: rank, products: [product] })
      continue
    }
    const key = `${parent}|${rank}`
    const held = byKey.get(key)
    if (held) held.products.push(product)
    else {
      const family: Top100Family = { key, parentAsin: parent, minorCategoryRank: rank, products: [product] }
      byKey.set(key, family)
      families.push(family)
    }
  }
  return families
}

export type Top100DisplayRow =
  | { kind: 'single'; key: string; family: Top100Family; product: Top100Product }
  | { kind: 'collapsed'; key: string; family: Top100Family; product: Top100Product }
  | { kind: 'header'; key: string; family: Top100Family }
  | { kind: 'child'; key: string; family: Top100Family; product: Top100Product }

/** Flat row list: a one-member family is a single row; a larger one is a representative (collapsed) or header + every child (expanded). */
export function buildDisplayRows(families: readonly Top100Family[], expanded: ReadonlySet<string>): Top100DisplayRow[] {
  const rows: Top100DisplayRow[] = []
  for (const family of families) {
    if (family.products.length === 1) {
      rows.push({ kind: 'single', key: family.key, family, product: family.products[0] })
    } else if (expanded.has(family.key)) {
      rows.push({ kind: 'header', key: `${family.key}#header`, family })
      for (const product of family.products) rows.push({ kind: 'child', key: `${family.key}#${product.position}|${product.asin ?? ''}`, family, product })
    } else {
      rows.push({ kind: 'collapsed', key: family.key, family, product: family.products[0] })
    }
  }
  return rows
}

export function formatDay(value: string | null): string {
  return value === null ? DASH : value
}

export function formatListingDays(value: number | null): string {
  return value === null ? DASH : t('ops.t100.days', { n: formatCount(value) })
}

export type FlagView = { kind: 'yes' | 'no' | 'unknown'; text: string; label: string }

/** A+ / video: true = check mark, false = dash, unknown = dash with an explicit "not provided" accessible label. */
export function flagView(value: boolean | null, nameKey: 'ops.t100.col.aplus' | 'ops.t100.col.video'): FlagView {
  const name = t(nameKey)
  if (value === true) return { kind: 'yes', text: '✓', label: t('ops.t100.flag.yes', { name }) }
  if (value === false) return { kind: 'no', text: DASH, label: t('ops.t100.flag.no', { name }) }
  return { kind: 'unknown', text: DASH, label: t('ops.t100.flag.unknown', { name }) }
}

export interface RankView {
  /** Overall list rank when stated; otherwise null (never derived from the row position). */
  rank: number | null
  major: number | null
  minor: number | null
  minorName: string | null
  /** Row position in the stored list; shown only as a quiet hint when the rank is unknown. */
  position: number
}

export function rankView(product: Top100Product): RankView {
  return {
    rank: product.rank,
    major: product.majorCategoryRank,
    minor: product.minorCategoryRank,
    minorName: product.minorCategoryName,
    position: product.position,
  }
}

export function rankTitle(view: RankView): string {
  const parts: string[] = []
  if (view.rank !== null) parts.push(t('ops.t100.rank.list', { n: formatCount(view.rank) }))
  if (view.major !== null) parts.push(t('ops.t100.rank.major', { n: formatCount(view.major) }))
  if (view.minor !== null) {
    parts.push(
      view.minorName
        ? t('ops.t100.rank.minorNamed', { name: view.minorName, n: formatCount(view.minor) })
        : t('ops.t100.rank.minor', { n: formatCount(view.minor) }),
    )
  }
  return parts.length > 0 ? parts.join(' · ') : t('ops.t100.rank.unknown')
}

// ---------------------------------------------------------------- date filter

export type DateMode = 'today' | 'date' | 'range'

export interface DateFilter {
  mode: DateMode
  /** yyyy-MM-dd when mode = date. */
  date: string | null
  from: string | null
  to: string | null
}

export const TODAY_FILTER: DateFilter = { mode: 'today', date: null, from: null, to: null }

export function isIsoDate(value: string | null): value is string {
  return value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value) && addDaysIso(value, 0) === value
}

/** Inclusive number of days of a range; caller guarantees both are valid ISO dates. */
export function rangeDays(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number)
  const [ty, tm, td] = to.split('-').map(Number)
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000) + 1
}

export type FilterError = 'dateMissing' | 'rangeMissing' | 'rangeOrder' | 'rangeTooLong'

/** Validates a draft filter before any request; null = valid. A today filter is always valid. */
export function validateDateFilter(filter: DateFilter): FilterError | null {
  if (filter.mode === 'today') return null
  if (filter.mode === 'date') return isIsoDate(filter.date) ? null : 'dateMissing'
  if (!isIsoDate(filter.from) || !isIsoDate(filter.to)) return 'rangeMissing'
  if (filter.to < filter.from) return 'rangeOrder'
  return rangeDays(filter.from, filter.to) > MAX_RANGE_DAYS ? 'rangeTooLong' : null
}

/**
 * Query for the snapshot list. `today` and an explicit single date both send `date` (the explicit business date of TODAY is
 * resolved by the server when the filter is `today`, so the browser time zone never decides it); a range sends from + to only.
 */
export function buildSnapshotQuery(
  scope: { projectId: string; siteCode: Top100SnapshotQuery['siteCode'] },
  filter: DateFilter,
  businessDate: string | null,
  categoryConfigId: string | null,
  providerId: Top100ProviderId | null,
  offset: number,
): Top100SnapshotQuery {
  const date = filter.mode === 'today' ? businessDate : filter.mode === 'date' ? filter.date : null
  return {
    projectId: scope.projectId,
    siteCode: scope.siteCode,
    date: filter.mode === 'range' ? null : date,
    from: filter.mode === 'range' ? filter.from : null,
    to: filter.mode === 'range' ? filter.to : null,
    categoryConfigId,
    providerId,
    limit: SNAPSHOT_PAGE_SIZE,
    offset,
  }
}

/** Stable signature of the inputs of a snapshot list read; a late response for an older signature is never shown. */
export function querySignature(key: string, query: Top100SnapshotQuery): string {
  return [key, query.date ?? '', query.from ?? '', query.to ?? '', query.categoryConfigId ?? '', query.providerId ?? '', query.offset].join('|')
}

export function dayBefore(iso: string): string {
  return addDaysIso(iso, -1)
}

// ---------------------------------------------------------------- run and config state

const OPEN_STATES: readonly Top100RunState[] = ['pending', 'processing']

export function isOpenTop100Run(run: Top100Run | null | undefined): boolean {
  return run !== null && run !== undefined && OPEN_STATES.includes(run.state)
}

export function runStateText(state: Top100RunState): string {
  return t(`ops.t100.runState.${state}` as MessageKey)
}

export function runTone(state: Top100RunState): 'neutral' | 'info' | 'success' | 'danger' | 'warning' {
  if (state === 'processing') return 'info'
  if (state === 'completed') return 'success'
  if (state === 'failed') return 'danger'
  if (state === 'stopped') return 'warning'
  return 'neutral'
}

const BLOCK_KNOWN = [
  'top100Paused',
  'noTop100Config',
  'invalidProviderForTop100',
  'categoryUnconfirmed',
  'credentialsMissing',
  'activeRun',
  'schedulerUnreachable',
  'timezoneUnverified',
  'notConfigured',
  'other',
] as const

/** Readable text of a refresh block; the server reason is always appended so a vendor-contract problem is never hidden. */
export function blockText(block: DispatchBlock | { blockCode: string | null; unavailableReason: string | null }): string {
  const code = block.blockCode
  const label =
    code !== null && (BLOCK_KNOWN as readonly string[]).includes(code)
      ? t(`ops.t100.block.${code}` as MessageKey)
      : t('ops.t100.block.unknown', { code: code ?? '?' })
  return block.unavailableReason ? `${label}：${block.unavailableReason}` : label
}

/**
 * `none`        no setting.
 * `paused`      setting disabled by the user.
 * `busy`        TRANSIENT: a collection is running right now; the schedule itself is not broken.
 * `unavailable` enabled in config but the server reports it cannot collect (category contract unconfirmed, scheduler
 *               unreachable / time zone unverified / task not configured, data layer missing, credentials missing, ...).
 *               No daily update is claimed; the real reason is shown next to it.
 * `ready`       enabled and the server reports no block: the daily 09:00 (Asia/Shanghai) specification applies. This is the
 *               configured schedule, not proof that a run happened.
 */
export type ScheduleState = 'none' | 'paused' | 'busy' | 'unavailable' | 'ready'

export interface ScheduleView {
  state: ScheduleState
  /** Server block code that makes the schedule unavailable (null unless state = unavailable). */
  blockCode: string | null
  /** Readable reason (label + server text) for `unavailable`; null otherwise. */
  reason: string | null
}

/** Transient blocks: they clear on their own and say nothing about whether the schedule can work. */
const TRANSIENT_BLOCKS: readonly string[] = ['activeRun']

export function scheduleView(config: Top100Config | null): ScheduleView {
  if (!config) return { state: 'none', blockCode: null, reason: null }
  if (!config.enabled) return { state: 'paused', blockCode: null, reason: null }
  if (config.dataLayer === 'unavailable') {
    return { state: 'unavailable', blockCode: 'dataLayerUnavailable', reason: t('ops.t100.snap.unavailable') }
  }
  const block = config.dispatchBlock
  // The category contract has its own field; honour it even if the dispatch block is absent or names something else.
  if (config.categoryConfirmation.state === 'unconfirmed' && block?.blockCode !== 'categoryUnconfirmed') {
    return {
      state: 'unavailable',
      blockCode: 'categoryUnconfirmed',
      reason: blockText({ blockCode: 'categoryUnconfirmed', unavailableReason: config.categoryConfirmation.unavailableReason }),
    }
  }
  if (block) {
    if (TRANSIENT_BLOCKS.includes(block.blockCode)) return { state: 'busy', blockCode: block.blockCode, reason: null }
    return { state: 'unavailable', blockCode: block.blockCode, reason: blockText(block) }
  }
  if (isOpenTop100Run(config.openRun)) return { state: 'busy', blockCode: 'activeRun', reason: null }
  return { state: 'ready', blockCode: null, reason: null }
}

export function snapshotLabel(snapshot: Top100Snapshot): string {
  return `${snapshot.businessDate} · ${snapshot.categoryLabel}`
}

/** Category identity at collection time: node id, with the path when present. */
export function categoryText(nodeId: string, path: string | null): string {
  return path ? `${nodeId}（${path}）` : nodeId
}
