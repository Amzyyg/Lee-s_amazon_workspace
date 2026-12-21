// FBA inventory URL codecs. One independent key space per tab (`c.`, `d.`, `m.`) so switching tabs
// never leaks a filter: applying one tab preserves the other tabs' keys and unrelated route keys.
//
// Region (EU/UK, warehouse) and country (CZ, DE, ..., ledger) are different domains and never share
// a key, a control or a chip. Carried exact scope lives in `<mode>.x*` keys and is sent as an
// `exactIdentity` object, never as search text.
import type { LocationQuery, LocationQueryRaw } from 'vue-router'
import type { ScopeChip } from '../../components/layout/scope'
import type { QueryCodec, QueryIssue } from '../../composables/useQueryState'
import { t } from '../../i18n'
import { DATE_PRESETS, DEFAULT_PAGE_SIZE, PAGE_SIZES } from '../../types/common'
import type { SortDirection, SortSpec } from '../../types/common'
import type {
  FbaCurrentOptions,
  FbaCurrentQuery,
  FbaDateLimits,
  FbaExactIdentity,
  FbaLedgerQuery,
  FbaMode,
  FbaOptions,
  FbaQueryBody,
  FbaReconciliation,
  FbaStockPresence,
} from '../../types/inventory'
import { isIsoDate } from '../../utils/dates'
import { readEnum, readInt, readList, readString, writeInt, writeList, writeString } from '../../utils/queryCodec'

export const FBA_STOCK_PRESENCE: readonly FbaStockPresence[] = ['all', 'hasStock', 'zeroOrMissing']
export const FBA_RECONCILIATION: readonly FbaReconciliation[] = ['all', 'unreconciled']

const DAY_MS = 86_400_000

/** Inspector deep-link key of a tab (`<prefix>row`). */
export function rowKeyOf(mode: FbaMode): string {
  return `${prefixOf(mode)}row`
}

export function prefixOf(mode: FbaMode): string {
  return mode === 'current' ? 'c.' : mode === 'daily' ? 'd.' : 'm.'
}

export const FBA_CURRENT_KEYS: readonly string[] = [
  'c.q', 'c.region', 'c.wh', 'c.cat', 'c.owner', 'c.stock', 'c.sort', 'c.dir', 'c.page', 'c.size', 'c.row',
]

export const FBA_LEDGER_SHARED_KEYS: readonly string[] = [
  'preset', 'from', 'to', 'country', 'wh', 'disp', 'q', 'sort', 'dir', 'page', 'size', 'row',
  'xa', 'xw', 'xsku', 'xmsku', 'xasin', 'xfnsku', 'xc', 'xd', 'xr',
]

export const FBA_DAILY_KEYS: readonly string[] = FBA_LEDGER_SHARED_KEYS.map((key) => `d.${key}`)

export const FBA_MOVEMENTS_KEYS: readonly string[] = [
  ...FBA_LEDGER_SHARED_KEYS.map((key) => `m.${key}`),
  'm.evt', 'm.ref', 'm.rec',
]

export function keysOf(mode: FbaMode): readonly string[] {
  if (mode === 'current') return FBA_CURRENT_KEYS
  return mode === 'daily' ? FBA_DAILY_KEYS : FBA_MOVEMENTS_KEYS
}

/** Drops one tab's keys (used when a drill replaces the target tab's scope). */
export function withoutModeKeys(query: LocationQueryRaw, mode: FbaMode): LocationQueryRaw {
  const keys = keysOf(mode)
  const out: LocationQueryRaw = {}
  for (const [key, value] of Object.entries(query)) {
    if (!keys.includes(key)) out[key] = value
  }
  return out
}

export function emptyExactIdentity(): FbaExactIdentity {
  return { sourceAccount: null, warehouseId: null, sku: null, msku: null, asin: null, fnsku: null, country: null, disposition: null }
}

export function hasExactIdentity(identity: FbaExactIdentity): boolean {
  return Object.values(identity).some((value) => value !== null && value !== '')
}

/** One reference ID per line; blank lines are ignored. Exact match only — never a fuzzy search. */
export function parseReferenceIds(text: string): string[] {
  return [...new Set(text.split(/[\r\n]+/).map((value) => value.trim()).filter((value) => value.length > 0))]
}

const SORT_DIRECTIONS: readonly SortDirection[] = ['asc', 'desc']

/**
 * A URL sort pair. A field the server no longer declares as sortable is dropped, so a stale link falls
 * back to the source default order instead of sending a field the server would reject.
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

// ---------------------------------------------------------------- current stock

export function currentDefaults(pageSize: number = DEFAULT_PAGE_SIZE): FbaCurrentQuery {
  return {
    text: '',
    regionIds: [],
    warehouseIds: [],
    categoryIds: [],
    ownerIds: [],
    stockPresence: 'all',
    sort: null,
    page: 1,
    pageSize,
  }
}

export function currentCodec(pageSize: number = DEFAULT_PAGE_SIZE, sortableFields: readonly string[] = []): QueryCodec<FbaCurrentQuery> {
  const defaults = () => currentDefaults(pageSize)
  return {
    keys: FBA_CURRENT_KEYS,
    defaults,
    decode: (q: LocationQuery) => {
      const d = defaults()
      return {
        text: readString(q, 'c.q'),
        regionIds: readList(q, 'c.region'),
        warehouseIds: readList(q, 'c.wh'),
        categoryIds: readList(q, 'c.cat'),
        ownerIds: readList(q, 'c.owner'),
        stockPresence: readEnum<FbaStockPresence>(q, 'c.stock', FBA_STOCK_PRESENCE, d.stockPresence),
        sort: readSort(q, 'c.', sortableFields),
        page: readInt(q, 'c.page', 1),
        pageSize: readInt(q, 'c.size', d.pageSize, 1, PAGE_SIZES),
      }
    },
    encode: (v) => ({
      'c.q': writeString(v.text),
      'c.region': writeList(v.regionIds),
      'c.wh': writeList(v.warehouseIds),
      'c.cat': writeList(v.categoryIds),
      'c.owner': writeList(v.ownerIds),
      'c.stock': writeString(v.stockPresence, 'all'),
      ...writeSort('c.', v.sort),
      'c.page': writeInt(v.page, 1),
      'c.size': writeInt(v.pageSize, pageSize),
    }),
    validate: () => [],
    onApply: (v) => ({ ...v, page: 1 }),
  }
}

export function currentBody(query: FbaCurrentQuery): FbaQueryBody {
  return {
    exactIdentity: emptyExactIdentity(),
    sourceAccount: null,
    regionIds: query.regionIds,
    countryIds: [],
    warehouseIds: query.warehouseIds,
    categoryIds: query.categoryIds,
    ownerIds: query.ownerIds,
    dispositionIds: [],
    text: query.text,
    stockPresence: query.stockPresence,
    startDate: '',
    endDate: '',
    preset: 'custom',
    eventTypes: [],
    referenceIds: [],
    reconciliation: 'all',
    sort: query.sort,
    page: query.page,
    pageSize: query.pageSize,
  }
}

// ---------------------------------------------------------------- ledger modes

export function ledgerDefaults(limits: FbaDateLimits, pageSize: number = DEFAULT_PAGE_SIZE): FbaLedgerQuery {
  return {
    preset: 'custom',
    startDate: limits.defaultStartDate,
    endDate: limits.defaultEndDate,
    countryIds: [],
    warehouseIds: [],
    dispositionIds: [],
    eventTypes: [],
    referenceIds: [],
    reconciliation: 'all',
    exactIdentity: emptyExactIdentity(),
    carryRegion: '',
    text: '',
    sort: null,
    page: 1,
    pageSize,
  }
}

function readExact(q: LocationQuery, prefix: string): FbaExactIdentity {
  const read = (key: string): string | null => readString(q, `${prefix}${key}`) || null
  return {
    sourceAccount: read('xa'),
    warehouseId: read('xw'),
    sku: read('xsku'),
    msku: read('xmsku'),
    asin: read('xasin'),
    fnsku: read('xfnsku'),
    country: read('xc'),
    disposition: read('xd'),
  }
}

function writeExact(prefix: string, identity: FbaExactIdentity): LocationQueryRaw {
  return {
    [`${prefix}xa`]: identity.sourceAccount ?? undefined,
    [`${prefix}xw`]: identity.warehouseId ?? undefined,
    [`${prefix}xsku`]: identity.sku ?? undefined,
    [`${prefix}xmsku`]: identity.msku ?? undefined,
    [`${prefix}xasin`]: identity.asin ?? undefined,
    [`${prefix}xfnsku`]: identity.fnsku ?? undefined,
    [`${prefix}xc`]: identity.country ?? undefined,
    [`${prefix}xd`]: identity.disposition ?? undefined,
  }
}

function ledgerValidate(v: FbaLedgerQuery, limits: FbaDateLimits): QueryIssue[] {
  const issues: QueryIssue[] = []
  if (!v.startDate || !v.endDate) {
    issues.push({ field: 'date', messageKey: 'validation.dateRequired' })
    return issues
  }
  if (!isIsoDate(v.startDate) || !isIsoDate(v.endDate)) {
    issues.push({ field: 'date', messageKey: 'validation.dateInvalid' })
    return issues
  }
  if (v.startDate > v.endDate) issues.push({ field: 'date', messageKey: 'validation.dateOrder' })
  // The server owns both limits: the end date stays before the business today, and the span is bounded.
  if (v.endDate >= limits.endExclusiveDate) issues.push({ field: 'date', messageKey: 'validation.fbaEndBeforeToday' })
  const span = Math.round((Date.parse(v.endDate) - Date.parse(v.startDate)) / DAY_MS) + 1
  if (span > limits.maxSpanDays) issues.push({ field: 'date', messageKey: 'validation.fbaSpanLimit' })
  return issues
}

export function ledgerCodec(mode: 'daily' | 'movements', limits: FbaDateLimits, pageSize: number = DEFAULT_PAGE_SIZE, sortableFields: readonly string[] = []): QueryCodec<FbaLedgerQuery> {
  const prefix = prefixOf(mode)
  const defaults = () => ledgerDefaults(limits, pageSize)
  return {
    keys: keysOf(mode),
    defaults,
    decode: (q: LocationQuery) => {
      const d = defaults()
      return {
        preset: readEnum(q, `${prefix}preset`, DATE_PRESETS, d.preset),
        startDate: readString(q, `${prefix}from`, d.startDate),
        endDate: readString(q, `${prefix}to`, d.endDate),
        countryIds: readList(q, `${prefix}country`),
        warehouseIds: readList(q, `${prefix}wh`),
        dispositionIds: readList(q, `${prefix}disp`),
        eventTypes: mode === 'movements' ? readList(q, `${prefix}evt`) : [],
        referenceIds: mode === 'movements' ? parseReferenceIds(readString(q, `${prefix}ref`)) : [],
        reconciliation: mode === 'movements' ? readEnum<FbaReconciliation>(q, `${prefix}rec`, FBA_RECONCILIATION, 'all') : 'all',
        exactIdentity: readExact(q, prefix),
        carryRegion: readString(q, `${prefix}xr`),
        text: readString(q, `${prefix}q`),
        sort: readSort(q, prefix, sortableFields),
        page: readInt(q, `${prefix}page`, 1),
        pageSize: readInt(q, `${prefix}size`, d.pageSize, 1, PAGE_SIZES),
      }
    },
    encode: (v) => ({
      [`${prefix}preset`]: writeString(v.preset, 'custom'),
      [`${prefix}from`]: writeString(v.startDate, defaults().startDate),
      [`${prefix}to`]: writeString(v.endDate, defaults().endDate),
      [`${prefix}country`]: writeList(v.countryIds),
      [`${prefix}wh`]: writeList(v.warehouseIds),
      [`${prefix}disp`]: writeList(v.dispositionIds),
      ...(mode === 'movements'
        ? {
            [`${prefix}evt`]: writeList(v.eventTypes),
            [`${prefix}ref`]: v.referenceIds.length > 0 ? v.referenceIds.join('\n') : undefined,
            [`${prefix}rec`]: writeString(v.reconciliation, 'all'),
          }
        : {}),
      ...writeExact(prefix, v.exactIdentity),
      [`${prefix}xr`]: writeString(v.carryRegion),
      [`${prefix}q`]: writeString(v.text),
      ...writeSort(prefix, v.sort),
      [`${prefix}page`]: writeInt(v.page, 1),
      [`${prefix}size`]: writeInt(v.pageSize, pageSize),
    }),
    validate: (v) => ledgerValidate(v, limits),
    onApply: (v) => ({ ...v, page: 1 }),
  }
}

export function ledgerBody(mode: 'daily' | 'movements', query: FbaLedgerQuery): FbaQueryBody {
  const movements = mode === 'movements'
  return {
    exactIdentity: query.exactIdentity,
    // Kept consistent with exactIdentity.sourceAccount (the server rejects disagreement).
    sourceAccount: query.exactIdentity.sourceAccount,
    regionIds: [],
    countryIds: query.countryIds,
    warehouseIds: query.warehouseIds,
    categoryIds: [],
    ownerIds: [],
    dispositionIds: query.dispositionIds,
    text: query.text,
    stockPresence: 'all',
    startDate: query.startDate,
    endDate: query.endDate,
    preset: query.preset,
    eventTypes: movements ? query.eventTypes : [],
    referenceIds: movements ? query.referenceIds : [],
    reconciliation: movements ? query.reconciliation : 'all',
    sort: query.sort,
    page: query.page,
    pageSize: query.pageSize,
  }
}

/**
 * Identity of the scope a response belongs to, with pagination removed: two responses with the same
 * scope key describe the same result and must share a `dataVersion`.
 */
export function scopeKey(body: FbaQueryBody): string {
  return JSON.stringify({ ...body, page: 0, pageSize: 0 })
}

// ---------------------------------------------------------------- applied-scope chips

function optionLabel(options: { options: { id: string; label: string }[] } | undefined, ids: string[]): string {
  if (!options) return String(ids.length)
  const labels = ids.map((id) => options.options.find((option) => option.id === id)?.label ?? id)
  return labels.join(', ')
}

function countOrList(options: { options: { id: string; label: string }[] } | undefined, ids: string[]): string {
  return ids.length <= 2 ? optionLabel(options, ids) : t('scope.selectedCount', { count: ids.length })
}

export function currentChips(a: FbaCurrentQuery, options: FbaCurrentOptions): ScopeChip[] {
  const mode = options.modes.current
  const chips: ScopeChip[] = []
  if (a.text) chips.push({ label: t('filter.text'), value: a.text })
  if (a.regionIds.length > 0) chips.push({ label: t('fba.filter.region'), value: countOrList(mode.regions, a.regionIds) })
  if (a.warehouseIds.length > 0) chips.push({ label: t('fba.filter.warehouse'), value: countOrList(mode.warehouses, a.warehouseIds) })
  if (a.categoryIds.length > 0) {
    chips.push({ label: t('fba.filter.category'), value: t('fba.chip.categoryFiltered', { count: a.categoryIds.length }) })
  }
  if (a.ownerIds.length > 0) chips.push({ label: t('fba.filter.productManager'), value: countOrList(mode.owners, a.ownerIds) })
  chips.push({ label: t('fba.filter.stockPresence'), value: t(`fba.stock.${a.stockPresence}`) })
  return chips
}

export function ledgerChips(mode: 'daily' | 'movements', a: FbaLedgerQuery, options: FbaOptions): ScopeChip[] {
  const sets = options.modes[mode]
  const chips: ScopeChip[] = [{ label: t('filter.dateRange'), value: `${a.startDate} - ${a.endDate}` }]
  if (a.text) chips.push({ label: t('filter.text'), value: a.text })
  if (a.countryIds.length > 0) chips.push({ label: t('fba.filter.country'), value: countOrList(sets.countries, a.countryIds) })
  if (a.warehouseIds.length > 0) chips.push({ label: t('fba.filter.warehouse'), value: countOrList(sets.warehouses, a.warehouseIds) })
  if (a.dispositionIds.length > 0) {
    chips.push({ label: t('fba.filter.disposition'), value: countOrList(sets.dispositions, a.dispositionIds) })
  }
  if (a.eventTypes.length > 0) chips.push({ label: t('fba.filter.eventType'), value: countOrList(sets.eventTypes, a.eventTypes) })
  if (a.referenceIds.length > 0) {
    chips.push({ label: t('fba.filter.referenceId'), value: t('scope.selectedCount', { count: a.referenceIds.length }) })
  }
  if (mode === 'movements' && a.reconciliation !== 'all') {
    chips.push({ label: t('fba.filter.reconciliation'), value: t(`fba.reconciliation.${a.reconciliation}`) })
  }
  return chips
}

/** Carried exact scope shown as its own chip with a one-click clear (never a normal filter). */
export function carriedScope(a: FbaLedgerQuery, options: FbaOptions, mode: 'daily' | 'movements'): ScopeChip | null {
  if (!hasExactIdentity(a.exactIdentity)) return null
  const warehouseId = a.exactIdentity.warehouseId
  const label = warehouseId ? optionLabel(options.modes[mode].warehouses, [warehouseId]) : t('fba.carry.noWarehouse')
  return {
    label: mode === 'daily' ? t('fba.carry.fromCurrent') : t('fba.carry.fromDaily'),
    value: label,
  }
}
