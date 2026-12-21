<script setup lang="ts">
// Sales table: one scrolling sheet with a sticky two-level header (metric group > metric, server sort), a pinned ASIN column
// (small server-supplied product thumbnail + ASIN), compact identity columns (SKU, shop / site LABELS, owner) and the
// full-scope totals as sticky bottom lines (one per currency, aligned with the metric columns; the currency is named in the
// totals caption, so currencies are never silently combined). All cells are centered (approved sales-sheet decision) on
// the shared enterprise grid. Internal shop/site IDs are never
// displayed; they stay in the row identity (keys, requests, filters). Organic orders stay signed and absent returns stay
// "Unknown": MetricValue decides. The gross `sales` metric has no column (still in the data, totals and sort contract).
import { computed, ref } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import CopyButton from '../../components/value/CopyButton.vue'
import IdText from '../../components/value/IdText.vue'
import ValueText from '../../components/value/ValueText.vue'
import type { MetricDef } from '../../config/metrics'
import { formatShopSite } from '../../utils/format'
import { t, type MessageKey } from '../../i18n'
import type { SortSpec } from '../../types/common'
import type { SalesMetricKey, SalesRow, SalesSortField, SalesTotals } from '../../types/sales'
import SalesMetricCell from './SalesMetricCell.vue'
import { cellFlag, compactShopSite, diagnosticsLink, marginTierOf, rowIdentityKey, type CellFlag } from './salesFormat'
import { hasConciseLabel, salesColumnGroups, salesMetricLabelKey } from './salesDisplay'

const props = defineProps<{
  rows: SalesRow[]
  totals: SalesTotals | null
  visibleGroups: string[]
  comparisonEnabled: boolean
  sort: SortSpec<SalesSortField> | null
  /** Option labels by ID (already available from the options request). A missing label stays honestly unknown. */
  shopLabels: ReadonlyMap<string, string>
  siteLabels: ReadonlyMap<string, string>
  /** Opt-in: mark anomalous cells (display aid, off by default). */
  highlight: boolean
  /** Controlled selected row key for the linked detail pane / narrow drawer. */
  selectedKey?: string | null
}>()

const emit = defineEmits<{ sort: [value: SortSpec<SalesSortField> | null]; select: [key: string | null] }>()

const groups = computed(() => salesColumnGroups(props.visibleGroups))
const metricCount = computed(() => groups.value.reduce((sum, group) => sum + group.defs.length, 0))
// ASIN, SKU, site, owner (the currency has no column of its own).
const IDENTITY_COLUMNS = 4

const rowKey = rowIdentityKey

const localSelectedKey = ref<string | null>(null)
const activeRowKey = computed(() => (props.selectedKey !== undefined ? props.selectedKey : localSelectedKey.value))
function toggleSelectRow(key: string): void {
  const next = activeRowKey.value === key ? null : key
  localSelectedKey.value = next
  emit('select', next)
}
function onRowClick(event: MouseEvent, key: string): void {
  const target = event.target as Element | null
  if (target?.closest('a, button')) return
  toggleSelectRow(key)
}
function onRowKeydown(event: KeyboardEvent, key: string): void {
  if (event.target !== event.currentTarget) return
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    toggleSelectRow(key)
  }
}

// Sort cycle per column: first click starts at the natural direction (text ascending, numbers descending), the second flips,
// the third clears the sort (the server then applies its own order). Server-side sorting of the whole result is unchanged.
function nextSort(field: SalesSortField, textual: boolean): SortSpec<SalesSortField> | null {
  const current = props.sort
  if (current?.field !== field) return { field, direction: textual ? 'asc' : 'desc' }
  const first = textual ? 'asc' : 'desc'
  return current.direction === first ? { field, direction: current.direction === 'asc' ? 'desc' : 'asc' } : null
}
const ariaSort = (field: SalesSortField): 'ascending' | 'descending' | 'none' =>
  props.sort?.field === field ? (props.sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'
const arrow = (field: SalesSortField): string => (props.sort?.field === field ? (props.sort.direction === 'asc' ? '\u2191' : '\u2193') : '\u2195')
function sortTitle(label: string, field: SalesSortField, textual: boolean): string {
  const next = nextSort(field, textual)
  return next === null ? label : t('ads.sort.title', { label, direction: next.direction === 'asc' ? t('ads.sort.asc') : t('ads.sort.desc') })
}

const shopLabel = (row: SalesRow): string | null => props.shopLabels.get(row.identity.shopId) ?? null
const siteLabel = (row: SalesRow): string | null => props.siteLabels.get(row.identity.siteId) ?? null
// Full label such as "AZ01EU:IT": the shop is never repeated when the site label already carries it. It stays in the title.
const storeLabel = (row: SalesRow): string | null => formatShopSite(shopLabel(row), siteLabel(row))
// Compact single-line text of the same label ("01:IT"); presentation only, an unrecognised name is shown unchanged.
const compactStoreLabel = (row: SalesRow): string | null => compactShopSite(storeLabel(row))
const hintOf = (def: MetricDef<SalesMetricKey>): string | undefined => (def.hintKey ? t(def.hintKey) : undefined)

// ASIN -> business diagnostics, only with the row's real source account + marketplace + ASIN.
const diagLink = (row: SalesRow): RouteLocationRaw | null => diagnosticsLink(row.identity)
const asinTitle = (row: SalesRow): string | undefined =>
  row.identity.asin !== null && diagLink(row) === null ? t('sales.asin.noExactIdentity') : undefined

// Product thumbnail: only the server-supplied row.imageUrl. An image that fails to load is simply hidden (no placeholder
// image is invented and nothing is fetched again).
const failedImages = ref<ReadonlySet<string>>(new Set())
const showImage = (row: SalesRow): boolean => row.imageUrl !== null && !failedImages.value.has(row.imageUrl)
function onImageError(row: SalesRow): void {
  if (row.imageUrl !== null) failedImages.value = new Set(failedImages.value).add(row.imageUrl)
}

// Opt-in cell highlight: only the affected cell, never the row.
const flagOf = (row: SalesRow, key: SalesMetricKey): CellFlag | null => (props.highlight ? cellFlag(key, row.metrics[key]) : null)
const flagTitle = (row: SalesRow, key: SalesMetricKey): string | undefined => {
  const flag = flagOf(row, key)
  return flag === null ? undefined : t(flag.messageKey)
}
function cellClass(row: SalesRow, key: SalesMetricKey, groupStart: boolean): Record<string, boolean> {
  const flag = flagOf(row, key)
  return { 'sl-gstart': groupStart, 'sl-flag': flag !== null, 'sl-flag--severe': flag?.severity === 'severe', 'sl-flag--warn': flag?.severity === 'warn' }
}

// Concise headers (acronyms, short Orders-group labels) keep their full name in the tooltip and the accessible name.
const FULL_NAMES: Partial<Record<SalesMetricKey, MessageKey>> = {
  ctr: 'metric.fullName.ctr',
  cvr: 'metric.fullName.cvr',
  cpc: 'metric.fullName.cpc',
}
const labelOf = (def: MetricDef<SalesMetricKey>): string => t(salesMetricLabelKey(def))
const fullNameOf = (def: MetricDef<SalesMetricKey>): string | undefined => {
  if (hasConciseLabel(def)) return t(def.labelKey)
  const key = FULL_NAMES[def.key]
  return key ? t(key) : undefined
}
// No visible help marker: the metric note stays in the header tooltip next to the sort hint.
function headTitle(def: MetricDef<SalesMetricKey>): string {
  const sort = sortTitle(labelOf(def), def.key, false)
  const hint = hintOf(def)
  const base = hint ? `${hint} - ${sort}` : sort
  const full = fullNameOf(def)
  return full ? `${full} (${labelOf(def)}) - ${base}` : base
}
const headName = (def: MetricDef<SalesMetricKey>): string | undefined => {
  const full = fullNameOf(def)
  if (!full) return undefined
  return hasConciseLabel(def) ? `${labelOf(def)} (${full})` : `${full} ${labelOf(def)}`
}
</script>

<template>
  <div class="sl-scroll" tabindex="0" :aria-label="t('sales.results')">
    <table class="sl-table">
      <thead>
        <tr class="sl-h1">
          <th scope="col" rowspan="2" class="sl-pin" :aria-sort="ariaSort('asin')">
            <button type="button" class="sl-sort" :title="sortTitle(t('listing.asin'), 'asin', true)" @click="emit('sort', nextSort('asin', true))">
              {{ t('listing.asin') }}<span class="sl-sort__a" aria-hidden="true">{{ arrow('asin') }}</span>
            </button>
          </th>
          <th scope="col" rowspan="2" :aria-sort="ariaSort('sku')">
            <button type="button" class="sl-sort" :title="sortTitle(t('listing.sku'), 'sku', true)" @click="emit('sort', nextSort('sku', true))">
              {{ t('listing.sku') }}<span class="sl-sort__a" aria-hidden="true">{{ arrow('sku') }}</span>
            </button>
          </th>
          <th scope="col" rowspan="2">{{ t('filter.site') }}</th>
          <th scope="col" rowspan="2">{{ t('filter.owner') }}</th>
          <th v-for="group in groups" :key="group.key" scope="colgroup" :colspan="group.defs.length" class="sl-group">{{ t(group.labelKey) }}</th>
        </tr>
        <tr class="sl-h2">
          <template v-for="group in groups" :key="group.key">
            <th
              v-for="(def, index) in group.defs"
              :key="def.key"
              scope="col"
              class="sl-num"
              :class="{ 'sl-gstart': index === 0, 'sl-wide': comparisonEnabled }"
              :aria-sort="ariaSort(def.key)"
            >
              <button type="button" class="sl-sort" :title="headTitle(def)" :aria-label="headName(def)" @click="emit('sort', nextSort(def.key, false))">
                <span class="sl-sort__a" aria-hidden="true">{{ arrow(def.key) }}</span>{{ labelOf(def) }}
              </button>
            </th>
          </template>
        </tr>
      </thead>

      <tbody>
        <tr
          v-for="row in rows"
          :key="rowKey(row)"
          tabindex="0"
          :data-row-key="rowKey(row)"
          :aria-selected="activeRowKey === rowKey(row)"
          :class="{ 'sl-row--selected': activeRowKey === rowKey(row) }"
          @click="onRowClick($event, rowKey(row))"
          @keydown="onRowKeydown($event, rowKey(row))"
        >
          <td class="sl-pin sl-code" :title="asinTitle(row)">
            <span class="sl-idcell">
              <img
                v-if="showImage(row)"
                class="sl-thumb"
                :src="row.imageUrl ?? undefined"
                alt=""
                width="20"
                height="20"
                loading="lazy"
                decoding="async"
                @error="onImageError(row)"
              />
              <span v-if="diagLink(row) !== null" class="sl-asin">
                <RouterLink class="sl-asin__link yfn-mono" :to="diagLink(row) ?? ''" :title="t('sales.asin.openDiagnostics')">{{ row.identity.asin }}</RouterLink>
                <CopyButton :text="row.identity.asin ?? ''" :label="t('listing.asin')" icon />
              </span>
              <IdText v-else :value="row.identity.asin" :label="t('listing.asin')" :max="14" icon-copy />
            </span>
          </td>
          <td class="sl-code"><IdText :value="row.identity.sku" :label="t('listing.sku')" :max="20" icon-copy /></td>
          <td class="sl-store" :title="storeLabel(row) ?? undefined">
            <span v-if="storeLabel(row)" class="sl-clip sl-clip--store">{{ compactStoreLabel(row) }}</span><ValueText v-else state="unknown" />
          </td>
          <td>
            <span v-if="row.identity.owner" class="sl-clip" :title="row.identity.owner">{{ row.identity.owner }}</span>
            <ValueText v-else state="null" />
          </td>
          <template v-for="group in groups" :key="group.key">
            <td
              v-for="(def, index) in group.defs"
              :key="def.key"
              class="sl-num"
              :class="cellClass(row, def.key, index === 0)"
              :title="flagTitle(row, def.key)"
            >
              <span v-if="flagOf(row, def.key)" class="yfn-sr-only">{{ flagTitle(row, def.key) }}. </span>
              <span class="sl-cellwrap">
                <span v-if="flagOf(row, def.key)" class="sl-flag__mark" aria-hidden="true">{{
                  flagOf(row, def.key)?.severity === 'severe' ? '\u26a0' : '\u25be'
                }}</span>
                <span
                  v-if="def.key === 'netMargin' && marginTierOf(row.metrics.netMargin).tier !== 'null'"
                  class="sl-rate-pill"
                  :class="`sl-rate-pill--${marginTierOf(row.metrics.netMargin).tier}`"
                >
                  <span
                    v-if="!flagOf(row, def.key) && marginTierOf(row.metrics.netMargin).sign"
                    class="sl-rate-pill__sign"
                    aria-hidden="true"
                  >{{ marginTierOf(row.metrics.netMargin).sign }}</span>
                  <SalesMetricCell :def="def" :metric="row.metrics[def.key]" :comparison="row.comparison?.[def.key] ?? null" :compare="comparisonEnabled" />
                </span>
                <SalesMetricCell v-else :def="def" :metric="row.metrics[def.key]" :comparison="row.comparison?.[def.key] ?? null" :compare="comparisonEnabled" />
              </span>
            </td>
          </template>
        </tr>
      </tbody>

      <tfoot>
        <tr v-if="totals === null">
          <td :colspan="IDENTITY_COLUMNS + metricCount" class="sl-totmsg" role="status"><strong>{{ t('totals.label') }}</strong> {{ t('totals.notProvided') }}</td>
        </tr>
        <tr v-else-if="totals.length === 0">
          <td :colspan="IDENTITY_COLUMNS + metricCount" class="sl-totmsg" role="status"><strong>{{ t('totals.label') }}</strong> {{ t('totals.empty') }}</td>
        </tr>
        <template v-else>
          <tr v-for="(line, index) in totals" :key="line.currency ?? `none-${index}`">
            <!-- The currency is part of the totals caption (no currency column), so each currency keeps its own labelled line. -->
            <th scope="row" class="sl-pin">
              <span class="sl-totcap"><span>{{ t('totals.label') }}</span><span class="sl-cur">{{ line.currency ?? t('kpi.noCurrency') }}</span></span>
            </th>
            <td :colspan="IDENTITY_COLUMNS - 1" class="sl-tot-cur"></td>
            <template v-for="group in groups" :key="group.key">
              <td v-for="(def, i) in group.defs" :key="def.key" class="sl-num" :class="{ 'sl-gstart': i === 0 }">
                <SalesMetricCell :def="def" :metric="line.metrics[def.key]" :comparison="line.comparison?.[def.key] ?? null" :compare="comparisonEnabled" />
              </td>
            </template>
          </tr>
        </template>
      </tfoot>
    </table>
  </div>
</template>
