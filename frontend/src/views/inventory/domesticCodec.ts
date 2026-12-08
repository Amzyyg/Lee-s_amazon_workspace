// Domestic stock URL codec. Its own key space (`t.`) so a view never leaks a filter into another module:
// applying this view preserves unrelated route keys.
//
// There is no region and no country here. A domestic warehouse has no EU/UK region, and a ledger country
// belongs to another source, so neither is a control, a key or a request field.
import type { LocationQuery, LocationQueryRaw } from 'vue-router'
import type { ScopeChip } from '../../components/layout/scope'
import type { QueryCodec } from '../../composables/useQueryState'
import { t } from '../../i18n'
import { DEFAULT_PAGE_SIZE, PAGE_SIZES } from '../../types/common'
import type { SortDirection, SortSpec } from '../../types/common'
import type { DomesticOptions, DomesticQuery, DomesticQueryBody, DomesticStockPresence } from '../../types/domesticInventory'
import { readEnum, readInt, readList, readString, writeInt, writeList, writeString } from '../../utils/queryCodec'

export const DOMESTIC_STOCK_PRESENCE: readonly DomesticStockPresence[] = ['all', 'hasStock', 'zeroOrMissing']

/**
 * The two presentations of the same snapshot. The route param carries these names, so a link always says
 * which view it opens; the SKU view is the default because a SKU inside several warehouses is the case the
 * consolidated view exists for.
 */
export const DOMESTIC_VIEWS = ['sku', 'warehouse'] as const
export type DomesticView = (typeof DOMESTIC_VIEWS)[number]

export const DOMESTIC_KEYS: readonly string[] = [
  't.q', 't.wh', 't.cat', 't.owner', 't.stock', 't.sort', 't.dir', 't.page', 't.size', 't.row',
]

/** Inspector deep-link key of this view. */
export const DOMESTIC_ROW_KEY = 't.row'

const SORT_DIRECTIONS: readonly SortDirection[] = ['asc', 'desc']

/**
 * A URL sort pair. A field the server no longer declares as sortable is dropped, so a stale link falls
 * back to the source default order instead of sending a field the server would reject. Each view passes the
 * whitelist it was given, because the row fields and the group fields differ.
 */
function readSort(q: LocationQuery, sortableFields: readonly string[]): SortSpec | null {
  const field = readString(q, 't.sort')
  if (field === '' || !sortableFields.includes(field)) return null
  return { field, direction: readEnum(q, 't.dir', SORT_DIRECTIONS, 'asc') }
}

function writeSort(sort: SortSpec | null): LocationQueryRaw {
  return {
    't.sort': sort === null ? undefined : sort.field,
    't.dir': sort === null ? undefined : sort.direction,
  }
}

export function domesticDefaults(pageSize: number = DEFAULT_PAGE_SIZE): DomesticQuery {
  return {
    text: '',
    warehouseIds: [],
    categoryIds: [],
    ownerIds: [],
    stockPresence: 'all',
    sort: null,
    page: 1,
    pageSize,
  }
}

export function domesticCodec(pageSize: number = DEFAULT_PAGE_SIZE, sortableFields: readonly string[] = []): QueryCodec<DomesticQuery> {
  const defaults = () => domesticDefaults(pageSize)
  return {
    keys: DOMESTIC_KEYS,
    defaults,
    decode: (q: LocationQuery) => {
      const d = defaults()
      return {
        text: readString(q, 't.q'),
        warehouseIds: readList(q, 't.wh'),
        categoryIds: readList(q, 't.cat'),
        ownerIds: readList(q, 't.owner'),
        stockPresence: readEnum<DomesticStockPresence>(q, 't.stock', DOMESTIC_STOCK_PRESENCE, d.stockPresence),
        sort: readSort(q, sortableFields),
        page: readInt(q, 't.page', 1),
        pageSize: readInt(q, 't.size', d.pageSize, 1, PAGE_SIZES),
      }
    },
    encode: (v) => ({
      't.q': writeString(v.text),
      't.wh': writeList(v.warehouseIds),
      't.cat': writeList(v.categoryIds),
      't.owner': writeList(v.ownerIds),
      't.stock': writeString(v.stockPresence, 'all'),
      ...writeSort(v.sort),
      't.page': writeInt(v.page, 1),
      't.size': writeInt(v.pageSize, pageSize),
    }),
    validate: () => [],
    onApply: (v) => ({ ...v, page: 1 }),
  }
}

export function domesticBody(query: DomesticQuery): DomesticQueryBody {
  return {
    // No drill target exists in this contract: every exact-identity member imposes no constraint.
    exactIdentity: { sourceAccount: null, warehouseId: null, sku: null, msku: null, asin: null, fnsku: null },
    sourceAccount: null,
    warehouseIds: query.warehouseIds,
    categoryIds: query.categoryIds,
    ownerIds: query.ownerIds,
    text: query.text,
    stockPresence: query.stockPresence,
    sort: query.sort,
    page: query.page,
    pageSize: query.pageSize,
  }
}

/**
 * Identity of the scope a response belongs to, with pagination removed: two responses with the same
 * scope key describe the same result and must share a `dataVersion`.
 */
export function domesticScopeKey(body: DomesticQueryBody): string {
  return JSON.stringify({ ...body, page: 0, pageSize: 0 })
}

function optionLabel(options: { options: { id: string; label: string }[] } | undefined, ids: string[]): string {
  if (!options) return String(ids.length)
  const labels = ids.map((id) => options.options.find((option) => option.id === id)?.label ?? id)
  return labels.join(', ')
}

function countOrList(options: { options: { id: string; label: string }[] } | undefined, ids: string[]): string {
  return ids.length <= 2 ? optionLabel(options, ids) : t('scope.selectedCount', { count: ids.length })
}

export function domesticChips(a: DomesticQuery, options: DomesticOptions): ScopeChip[] {
  const chips: ScopeChip[] = []
  if (a.text) chips.push({ label: t('filter.text'), value: a.text })
  if (a.warehouseIds.length > 0) chips.push({ label: t('fba.filter.warehouse'), value: countOrList(options.warehouses, a.warehouseIds) })
  if (a.categoryIds.length > 0) {
    chips.push({ label: t('fba.filter.category'), value: t('fba.chip.categoryFiltered', { count: a.categoryIds.length }) })
  }
  if (a.ownerIds.length > 0) chips.push({ label: t('fba.filter.productManager'), value: countOrList(options.owners, a.ownerIds) })
  chips.push({ label: t('fba.filter.stockPresence'), value: t(`fba.stock.${a.stockPresence}`) })
  return chips
}
